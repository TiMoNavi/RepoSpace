import path from 'node:path';
import { randomUUID } from 'node:crypto';

const DEFAULT_POSE = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, scale: 1 };

function normalizePose(pose) {
  if (!pose || typeof pose !== 'object') return { ...DEFAULT_POSE };
  const num = (v, fallback) => Number.isFinite(Number(v)) ? Number(v) : fallback;
  return {
    x: num(pose.x, 0),
    y: num(pose.y, 0),
    z: num(pose.z, 0),
    rx: num(pose.rx, 0),
    ry: num(pose.ry, 0),
    rz: num(pose.rz, 0),
    scale: Math.max(0.2, Math.min(5, num(pose.scale, 1))),
  };
}

// Slot diagram ids use the catalog form ("custom:<id>"); history stores authored diagrams as "custom-<id>".
export function historyIdForDiagram(diagramId) {
  const id = String(diagramId || '');
  return id.startsWith('custom:') ? 'custom-' + id.slice('custom:'.length) : id;
}

function frozenUrlFor(slot) {
  if (slot?.mode !== 'frozen' || !slot.frozenEventId || !slot.diagramId) return null;
  return `/history/view/${encodeURIComponent(slot.frozenEventId)}/${encodeURIComponent(historyIdForDiagram(slot.diagramId))}/after`;
}

function normalizeClientId(clientId) {
  const clean = String(clientId || 'default').trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').slice(0, 48);
  return clean || 'default';
}

export class WorkbenchStore {
  constructor({ workspaceStore, diagramHistory = null, onChange = () => {} } = {}) {
    this.workspaceStore = workspaceStore;
    this.diagramHistory = diagramHistory;
    this.onChange = onChange;
  }

  #filePath() {
    return path.join(this.workspaceStore.localRoot, 'workbench.json');
  }

  #load() {
    const raw = this.workspaceStore.readJson(this.#filePath(), { version: 1, clients: {} });
    return raw && typeof raw === 'object' && raw.clients && typeof raw.clients === 'object'
      ? raw
      : { version: 1, clients: {} };
  }

  #save(data) {
    this.workspaceStore.writeJson(this.#filePath(), {
      version: 1,
      updatedAt: new Date().toISOString(),
      clients: data.clients || {},
    });
  }

  getState(clientId = 'default', catalogDiagrams = null) {
    const cid = normalizeClientId(clientId);
    const data = this.#load();
    const client = data.clients[cid] || { clientId: cid, slots: [], updatedAt: null };
    const placedIds = new Set((client.slots || []).map(s => s.diagramId));
    const dock = Array.isArray(catalogDiagrams)
      ? catalogDiagrams.map(d => ({
        diagramId: d.id,
        title: d.title,
        type: d.type,
        placed: placedIds.has(d.id),
      }))
      : [];
    return {
      clientId: cid,
      updatedAt: client.updatedAt || null,
      slots: (client.slots || []).map(slot => ({ ...slot, frozenUrl: frozenUrlFor(slot) })),
      dock,
    };
  }

  placeSlot(clientId = 'default', { slotId = null, diagramId, title = '', pose = null } = {}) {
    const cleanDiagramId = String(diagramId || '').trim();
    if (!cleanDiagramId) throw new Error('diagramId is required to place a slot');
    const cid = normalizeClientId(clientId);
    const data = this.#load();
    const client = data.clients[cid] || { clientId: cid, slots: [] };
    const id = slotId && /^[a-z0-9][a-z0-9-]{0,63}$/.test(String(slotId))
      ? String(slotId)
      : ('slot-' + randomUUID().slice(0, 8));
    const now = new Date().toISOString();
    const existing = client.slots.find(s => s.slotId === id);
    // Re-pointing a frozen slot at another diagram would leave it showing the old diagram's snapshot.
    const changedDiagram = Boolean(existing && existing.diagramId !== cleanDiagramId);
    if (changedDiagram && existing.frozenEventId && this.diagramHistory?.unpinSlot) {
      this.diagramHistory.unpinSlot(existing.frozenEventId, `${cid}:${id}`);
    }
    const keepFrozen = Boolean(existing && !changedDiagram);
    const slot = {
      slotId: id,
      diagramId: cleanDiagramId,
      title: String(title || existing?.title || cleanDiagramId).trim(),
      pose: normalizePose(pose || existing?.pose),
      mode: keepFrozen ? (existing.mode || 'live') : 'live',
      frozenEventId: keepFrozen ? (existing.frozenEventId || null) : null,
      frozenCursor: keepFrozen ? (existing.frozenCursor ?? null) : null,
      frozenAt: keepFrozen ? (existing.frozenAt || null) : null,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    client.slots = [...client.slots.filter(s => s.slotId !== id), slot];
    client.updatedAt = now;
    data.clients[cid] = client;
    this.#save(data);
    this.onChange({ action: existing ? 'slot-updated' : 'slot-placed', clientId: cid, slot, slots: client.slots });
    return slot;
  }

  moveSlot(clientId = 'default', slotId, { pose, title } = {}) {
    const cid = normalizeClientId(clientId);
    const data = this.#load();
    const client = data.clients[cid];
    const slot = client?.slots?.find(s => s.slotId === slotId);
    if (!slot) throw new Error('Workbench slot not found: ' + slotId);
    if (pose) slot.pose = normalizePose({ ...slot.pose, ...pose });
    if (typeof title === 'string' && title.trim()) slot.title = title.trim();
    slot.updatedAt = new Date().toISOString();
    client.updatedAt = slot.updatedAt;
    this.#save(data);
    this.onChange({ action: 'slot-moved', clientId: cid, slot, slots: client.slots });
    return slot;
  }

  removeSlot(clientId = 'default', slotId) {
    const cid = normalizeClientId(clientId);
    const data = this.#load();
    const client = data.clients[cid];
    const slot = client?.slots?.find(s => s.slotId === slotId);
    if (!slot) throw new Error('Workbench slot not found: ' + slotId);
    if (slot.frozenEventId && this.diagramHistory?.unpinSlot) {
      this.diagramHistory.unpinSlot(slot.frozenEventId, `${cid}:${slotId}`);
    }
    client.slots = client.slots.filter(s => s.slotId !== slotId);
    client.updatedAt = new Date().toISOString();
    this.#save(data);
    this.onChange({ action: 'slot-removed', clientId: cid, slotId, slots: client.slots });
    return { removed: true, slotId };
  }

  freezeSlot(clientId = 'default', slotId, { eventId = null } = {}) {
    const cid = normalizeClientId(clientId);
    const data = this.#load();
    const client = data.clients[cid];
    const slot = client?.slots?.find(s => s.slotId === slotId);
    if (!slot) throw new Error('Workbench slot not found: ' + slotId);

    let targetEvent = null;
    if (this.diagramHistory) {
      const historyDiagramId = historyIdForDiagram(slot.diagramId);
      if (eventId) {
        targetEvent = this.diagramHistory.read(eventId);
        if (!targetEvent) throw new Error('History event not found: ' + eventId);
        if (!targetEvent.diagrams?.some(item => item.id === historyDiagramId && item.afterDigest)) {
          throw new Error(`History event ${eventId} has no snapshot of ${slot.diagramId}`);
        }
      } else {
        // The newest event of ANY diagram is not necessarily one that holds this slot's diagram.
        targetEvent = this.diagramHistory.latestEventWithDiagram(historyDiagramId);
        if (!targetEvent) throw new Error('No history snapshot available to freeze for ' + slot.diagramId);
      }
      if (slot.frozenEventId && slot.frozenEventId !== targetEvent.id && this.diagramHistory.unpinSlot) {
        this.diagramHistory.unpinSlot(slot.frozenEventId, `${cid}:${slotId}`);
      }
      if (this.diagramHistory.pinSlot) {
        this.diagramHistory.pinSlot(targetEvent.id, `${cid}:${slotId}`);
      }
    }

    slot.mode = 'frozen';
    slot.frozenEventId = targetEvent?.id || eventId || 'baseline';
    slot.frozenCursor = targetEvent?.cursor ?? 0;
    slot.frozenAt = new Date().toISOString();
    slot.updatedAt = slot.frozenAt;
    client.updatedAt = slot.frozenAt;
    this.#save(data);
    this.onChange({ action: 'slot-frozen', clientId: cid, slot, slots: client.slots });
    return slot;
  }

  unfreezeSlot(clientId = 'default', slotId) {
    const cid = normalizeClientId(clientId);
    const data = this.#load();
    const client = data.clients[cid];
    const slot = client?.slots?.find(s => s.slotId === slotId);
    if (!slot) throw new Error('Workbench slot not found: ' + slotId);
    if (slot.frozenEventId && this.diagramHistory?.unpinSlot) {
      this.diagramHistory.unpinSlot(slot.frozenEventId, `${cid}:${slotId}`);
    }
    slot.mode = 'live';
    slot.frozenEventId = null;
    slot.frozenCursor = null;
    slot.frozenAt = null;
    slot.updatedAt = new Date().toISOString();
    client.updatedAt = slot.updatedAt;
    this.#save(data);
    this.onChange({ action: 'slot-unfrozen', clientId: cid, slot, slots: client.slots });
    return slot;
  }
}
