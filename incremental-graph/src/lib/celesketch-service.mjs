import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const HISTORY_LIMIT = 500;
const RECEIPT_LIMIT = 2000;
const VALID_THEMES = new Set(['paper', 'blueprint', 'midnight', 'sand', 'terminal']);
const VALID_DIRECTIONS = new Set(['forward', 'reverse', 'bidirectional']);

export class CelesketchError extends Error {
  constructor(code, message, issues = undefined) {
    super(message);
    this.name = 'CelesketchError';
    this.code = code;
    this.issues = issues;
  }
}

export function statusForError(error) {
  switch (error?.code) {
    case 'unauthorized': return 401;
    case 'not_found': return 404;
    case 'conflict': return 409;
    case 'nothing_to_undo': return 409;
    case 'no_changes': return 422;
    case 'invalid': return 400;
    default: return 400;
  }
}

function fail(message, ids = undefined) {
  throw new CelesketchError('invalid', message, [{ severity: 'error', code: 'invalid', message, ...(ids ? { ids } : {}) }]);
}

function uuidv7() {
  const time = Date.now().toString(16).padStart(12, '0');
  const random = crypto.randomUUID();
  return `${time.slice(0, 8)}-${time.slice(8)}-7${random.slice(15)}`;
}

function randomOpId(prefix = 'op') {
  return `${prefix}_${crypto.randomBytes(10).toString('hex')}`;
}

function deepEqual(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
    return true;
  }
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, key) || !deepEqual(a[key], b[key])) return false;
  }
  return true;
}

function isAttached(endpoint) {
  return Boolean(endpoint && typeof endpoint === 'object' && 'componentId' in endpoint && typeof endpoint.componentId === 'string');
}

function isVec3(value) {
  return Array.isArray(value) && value.length === 3 && value.every(n => typeof n === 'number' && Number.isInteger(n));
}

function emptyModel(name = 'Workspace Architecture') {
  return {
    name,
    theme: 'midnight',
    components: {},
    connections: {},
  };
}

export function fromDocument(doc) {
  if (!doc || typeof doc !== 'object') fail('Document must be an object');
  const components = {};
  const connections = {};
  for (const raw of Array.isArray(doc.components) ? doc.components : []) {
    if (!raw || typeof raw.id !== 'string') continue;
    const c = {
      id: raw.id,
      parent: raw.parent ?? null,
      type: String(raw.type || 'service'),
      name: String(raw.name || raw.id).trim(),
      position: isVec3(raw.position) ? [...raw.position] : [0, 0, 0],
    };
    if (raw.slug) c.slug = String(raw.slug);
    if (raw.color) c.color = String(raw.color);
    if (raw.replicaGroupId) c.replicaGroupId = String(raw.replicaGroupId);
    components[c.id] = c;
  }
  for (const raw of Array.isArray(doc.connections) ? doc.connections : []) {
    if (!raw || typeof raw.id !== 'string') continue;
    const from = typeof raw.from === 'string'
      ? { componentId: raw.from }
      : isAttached(raw.from)
        ? { componentId: raw.from.componentId }
        : { parent: raw.from?.parent ?? null, position: isVec3(raw.from?.position) ? [...raw.from.position] : [0, 0, 0] };
    const to = typeof raw.to === 'string'
      ? { componentId: raw.to }
      : isAttached(raw.to)
        ? { componentId: raw.to.componentId }
        : { parent: raw.to?.parent ?? null, position: isVec3(raw.to?.position) ? [...raw.to.position] : [0, 0, 0] };
    const conn = {
      id: raw.id,
      name: String(raw.name || ''),
      direction: VALID_DIRECTIONS.has(raw.direction) ? raw.direction : 'forward',
      from,
      to,
    };
    if (raw.slug) conn.slug = String(raw.slug);
    if (raw.color) conn.color = String(raw.color);
    if (raw.traffic && typeof raw.traffic === 'object') conn.traffic = structuredClone(raw.traffic);
    connections[conn.id] = conn;
  }
  const model = {
    name: typeof doc.name === 'string' && doc.name.trim() ? doc.name.trim() : 'Workspace Architecture',
    components,
    connections,
  };
  if (typeof doc.description === 'string' && doc.description.trim()) model.description = doc.description.trim();
  if (typeof doc.theme === 'string' && VALID_THEMES.has(doc.theme)) model.theme = doc.theme;
  return model;
}

export function toDocument(model) {
  const doc = {
    version: 1,
    name: model.name || 'Workspace Architecture',
    ...(model.description ? { description: model.description } : {}),
    ...(model.theme ? { theme: model.theme } : {}),
    components: Object.values(model.components).map(c => ({
      id: c.id,
      ...(c.slug ? { slug: c.slug } : {}),
      parent: c.parent ?? null,
      type: c.type,
      name: c.name,
      position: [...c.position],
      ...(c.color ? { color: c.color } : {}),
      ...(c.replicaGroupId ? { replicaGroupId: c.replicaGroupId } : {}),
    })),
    connections: Object.values(model.connections).map(conn => ({
      id: conn.id,
      ...(conn.slug ? { slug: conn.slug } : {}),
      name: conn.name,
      direction: conn.direction || 'forward',
      from: isAttached(conn.from) ? { componentId: conn.from.componentId } : { parent: conn.from.parent ?? null, position: [...conn.from.position] },
      to: isAttached(conn.to) ? { componentId: conn.to.componentId } : { parent: conn.to.parent ?? null, position: [...conn.to.position] },
      ...(conn.color ? { color: conn.color } : {}),
      ...(conn.traffic ? { traffic: structuredClone(conn.traffic) } : {}),
    })),
  };
  return doc;
}

function slugIndex(model) {
  const map = new Map();
  for (const c of Object.values(model.components)) if (c.slug) map.set(c.slug, c.id);
  for (const c of Object.values(model.connections)) if (c.slug) map.set(c.slug, c.id);
  return map;
}

function pathOf(model, id) {
  const chain = [];
  const seen = new Set();
  let cur = id;
  while (cur != null) {
    if (seen.has(cur)) break;
    seen.add(cur);
    chain.unshift(cur);
    cur = model.components[cur]?.parent ?? null;
  }
  return chain;
}

function descendantsOf(model, rootId) {
  const out = [];
  const queue = [rootId];
  while (queue.length) {
    const cur = queue.shift();
    for (const c of Object.values(model.components)) {
      if (c.parent === cur) {
        out.push(c.id);
        queue.push(c.id);
      }
    }
  }
  return out;
}

function occupies(component, pos) {
  return component.position[0] === pos[0] && component.position[1] === pos[1] && component.position[2] === pos[2];
}

function componentAt(model, parent, pos) {
  return Object.values(model.components).find(c => c.parent === parent && isVec3(c.position) && occupies(c, pos));
}

function findFreeCell(model, parent, near, ignore = new Set()) {
  const comps = Object.values(model.components).filter(c => c.parent === parent && !ignore.has(c.id) && isVec3(c.position));
  const free = p => !comps.some(c => occupies(c, p));
  if (free(near)) return [...near];
  for (let r = 1; r < 200; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const candidate = [near[0] + dx, near[1], near[2] + dz];
        if (free(candidate)) return candidate;
      }
    }
  }
  return [...near];
}

function nextNames(model, base, count) {
  const match = String(base).match(/^(.*?)(\s*)(\d+)$/);
  const stem = match ? match[1] : String(base);
  const sep = match ? match[2] || ' ' : ' ';
  let max = match ? Number(match[3]) : 1;
  const escaped = stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^${escaped}\\s*(\\d+)$`);
  for (const c of Object.values(model.components)) {
    const mm = String(c.name).match(re);
    if (mm) max = Math.max(max, Number(mm[1]));
  }
  return Array.from({ length: count }, (_, i) => `${stem}${sep}${max + i + 1}`);
}

function validateModel(model) {
  const issues = [];
  if (!model.name || typeof model.name !== 'string') {
    issues.push({ severity: 'error', code: 'invalid_name', message: 'Project name is required' });
  }
  for (const c of Object.values(model.components)) {
    if (!c.name || !String(c.name).trim()) {
      issues.push({ severity: 'error', code: 'empty_name', message: `Component "${c.id}" must have a name`, ids: [c.id] });
    }
    if (!isVec3(c.position)) {
      issues.push({ severity: 'error', code: 'bad_position', message: `Component "${c.name}" position must be 3 integers`, ids: [c.id] });
    }
    if (c.parent !== null && !model.components[c.parent]) {
      issues.push({ severity: 'error', code: 'missing_parent', message: `Parent "${c.parent}" does not exist`, ids: [c.id] });
    }
    const seen = new Set([c.id]);
    let cur = c.parent;
    while (cur != null) {
      if (seen.has(cur)) {
        issues.push({ severity: 'error', code: 'cycle', message: `Containment cycle involving "${c.name}"`, ids: [c.id] });
        break;
      }
      seen.add(cur);
      cur = model.components[cur]?.parent ?? null;
    }
  }
  for (const conn of Object.values(model.connections)) {
    for (const side of ['from', 'to']) {
      const end = conn[side];
      if (isAttached(end)) {
        if (!model.components[end.componentId]) {
          issues.push({ severity: 'error', code: 'missing_endpoint', message: `Connection "${conn.id}" references missing component "${end.componentId}"`, ids: [conn.id] });
        }
      } else {
        if (end?.parent !== null && !model.components[end?.parent]) {
          issues.push({ severity: 'error', code: 'missing_container', message: `Connection "${conn.id}" loose endpoint container "${end?.parent}" does not exist`, ids: [conn.id] });
        }
        if (!isVec3(end?.position)) {
          issues.push({ severity: 'error', code: 'bad_endpoint', message: `Connection "${conn.id}" loose endpoint must have integer [x, y, z]`, ids: [conn.id] });
        }
      }
    }
  }
  return issues;
}

function projectDetails(model) {
  return {
    name: model.name,
    ...(model.description !== undefined ? { description: model.description } : {}),
    ...(model.theme !== undefined ? { theme: model.theme } : {}),
  };
}

function setDetails(model, details) {
  model.name = details.name;
  if (details.description) model.description = details.description;
  else delete model.description;
  if (details.theme) model.theme = details.theme;
  else delete model.theme;
}

export function computeChanges(before, after) {
  const changes = { components: {}, connections: {} };
  for (const kind of ['components', 'connections']) {
    const b = before[kind];
    const a = after[kind];
    const keys = new Set([...Object.keys(b), ...Object.keys(a)]);
    for (const key of keys) {
      if (!deepEqual(b[key], a[key])) {
        changes[kind][key] = {
          ...(b[key] !== undefined ? { before: b[key] } : {}),
          ...(a[key] !== undefined ? { after: a[key] } : {}),
        };
      }
    }
  }
  if (before.name !== after.name || before.description !== after.description || before.theme !== after.theme) {
    changes.project = { before: projectDetails(before), after: projectDetails(after) };
  }
  return changes;
}

function changeCount(changes) {
  return Object.keys(changes.components).length + Object.keys(changes.connections).length + (changes.project ? 1 : 0);
}

function deletionScope(model, rawIds) {
  const ids = [...new Set(rawIds)];
  const requested = new Set(ids);
  const roots = ids.filter(id => model.components[id] && !pathOf(model, id).slice(0, -1).some(parent => requested.has(parent)));
  const deleted = new Set(roots.flatMap(root => [root, ...descendantsOf(model, root)]));
  const touches = end => (isAttached(end) ? deleted.has(end.componentId) : end.parent !== null && deleted.has(end.parent));
  const touching = Object.values(model.connections).filter(conn => touches(conn.from) || touches(conn.to)).map(conn => conn.id);
  return { roots, components: [...deleted], touching };
}

function resolveTarget(model, target) {
  if (target && 'ids' in target && Array.isArray(target.ids)) {
    if (!target.ids.length) fail('target.ids is empty');
    return target.ids.map(id => model.components[id] ?? fail(`Component "${id}" does not exist`, [id]));
  }
  const gid = target?.replicaGroupId;
  const members = Object.values(model.components).filter(c => c.replicaGroupId === gid);
  if (!members.length) fail(`No components belong to replica group "${gid}"`);
  return members;
}

function resolveEndpoint(model, endpoint) {
  if (typeof endpoint === 'string') {
    if (!model.components[endpoint]) fail(`Component "${endpoint}" does not exist`, [endpoint]);
    return { componentId: endpoint };
  }
  if (!endpoint || typeof endpoint !== 'object') fail('Endpoint must be {componentId} or {parent, position}');
  if (isAttached(endpoint)) {
    if (!model.components[endpoint.componentId]) fail(`Component "${endpoint.componentId}" does not exist`, [endpoint.componentId]);
    return { componentId: endpoint.componentId };
  }
  const parent = endpoint.parent ?? null;
  if (parent !== null && !model.components[parent]) fail(`Container "${parent}" does not exist`, [parent]);
  if (!isVec3(endpoint.position)) fail('Loose endpoint position must be three integers [x, y, z]');
  const hit = componentAt(model, parent, endpoint.position);
  if (hit) return { componentId: hit.id };
  return { parent, position: [...endpoint.position] };
}

function attachLooseEnds(model, placed) {
  if (!placed.length) return;
  for (const conn of Object.values(model.connections)) {
    let next = null;
    for (const side of ['from', 'to']) {
      const end = (next ?? conn)[side];
      if (!end || isAttached(end) || !isVec3(end.position)) continue;
      const hit = placed.find(c => c.parent === end.parent && isVec3(c.position) && occupies(c, end.position));
      if (hit) next = { ...(next ?? conn), [side]: { componentId: hit.id } };
    }
    if (next) model.connections[conn.id] = next;
  }
}

export function applyOperation(before, rawOp) {
  if (!rawOp || typeof rawOp !== 'object' || typeof rawOp.type !== 'string') {
    fail('Operation must be an object with a type');
  }
  const m = { ...before, components: { ...before.components }, connections: { ...before.connections } };
  const taken = new Set([...Object.keys(before.components), ...Object.keys(before.connections)]);
  for (const c of Object.values(before.components)) if (c.replicaGroupId) taken.add(c.replicaGroupId);
  const index = slugIndex(before);
  for (const key of index.keys()) taken.add(key);
  const claimId = () => {
    let id = uuidv7();
    while (taken.has(id)) id = uuidv7();
    taken.add(id);
    return id;
  };
  const lookup = id => index.get(id) ?? id;
  let op = { ...rawOp };
  if ('id' in op && typeof op.id === 'string') op.id = lookup(op.id);
  if ('ids' in op && Array.isArray(op.ids)) op.ids = op.ids.map(lookup);
  if ('target' in op && op.target && 'ids' in op.target && Array.isArray(op.target.ids)) {
    op.target = { ids: op.target.ids.map(lookup) };
  }
  const resolveParent = item => (item?.parent ? { ...item, parent: lookup(item.parent) } : item);
  if (op.type === 'placeComponent') op = resolveParent(op);
  if (op.type === 'placeComponents' && Array.isArray(op.moves)) {
    op.moves = op.moves.map(mv => ({ ...resolveParent(mv), id: lookup(mv.id) }));
  }
  if (op.type === 'duplicateComponent' && Array.isArray(op.copies)) {
    op.copies = op.copies.map(resolveParent);
  }
  const mapEndpoint = e => (typeof e === 'string'
    ? lookup(e)
    : isAttached(e)
      ? { componentId: lookup(e.componentId) }
      : { ...e, parent: e?.parent == null ? null : lookup(e.parent) });

  const created = [];
  const allocate = input => {
    if ('id' in input) fail('Entity ids are assigned by the server');
    const id = claimId();
    if (input.slug !== undefined) {
      if (taken.has(input.slug) || index.has(input.slug)) fail(`Slug "${input.slug}" is already in use`);
      index.set(input.slug, id);
      taken.add(input.slug);
    }
    return id;
  };

  const assignReplicaGroup = (targets, groupId = undefined) => {
    const previous = new Set(targets.map(c => c.replicaGroupId).filter(Boolean));
    const assign = (c, gid = undefined) => {
      const next = { ...c };
      if (gid) next.replicaGroupId = gid;
      else delete next.replicaGroupId;
      m.components[c.id] = next;
    };
    for (const c of targets) assign(c, groupId);
    const survivors = new Map();
    for (const c of Object.values(m.components)) {
      if (c.replicaGroupId && previous.has(c.replicaGroupId)) {
        survivors.set(c.replicaGroupId, survivors.has(c.replicaGroupId) ? null : c);
      }
    }
    for (const lone of survivors.values()) if (lone) assign(lone);
  };

  const createConnections = inputs => {
    for (const input of inputs) {
      const id = allocate(input);
      const conn = {
        id,
        name: String(input.name ?? ''),
        direction: input.direction ?? 'forward',
        from: resolveEndpoint(m, mapEndpoint(input.from)),
        to: resolveEndpoint(m, mapEndpoint(input.to)),
      };
      if (input.slug !== undefined) conn.slug = input.slug;
      if (input.color !== undefined) conn.color = input.color;
      if (input.traffic !== undefined) conn.traffic = structuredClone(input.traffic);
      m.connections[id] = conn;
      created.push(id);
    }
  };

  let summary = '';
  switch (op.type) {
    case 'createComponents': {
      if (!Array.isArray(op.components) || !op.components.length) fail('components must be a non-empty array');
      for (const input of op.components) {
        const parent = input.parent == null ? null : lookup(input.parent);
        const id = allocate(input);
        if (parent !== null && !m.components[parent]) fail(`Container "${parent}" does not exist`, [parent]);
        const c = {
          id,
          parent,
          type: input.type,
          name: typeof input.name === 'string' ? input.name.trim() : String(input.name),
          position: Array.isArray(input.position) ? [...input.position] : input.position,
        };
        if (input.slug !== undefined) c.slug = input.slug;
        if (input.color !== undefined) c.color = input.color;
        m.components[id] = c;
        created.push(id);
      }
      summary = created.length === 1
        ? `Created "${m.components[created[0]].name}"`
        : `Created ${created.length} components`;
      if (Array.isArray(op.connections) && op.connections.length) createConnections(op.connections);
      break;
    }
    case 'updateComponents': {
      const targets = resolveTarget(m, op.target);
      const p = op.patch ?? fail('patch is required');
      for (const t of targets) {
        const next = { ...t };
        if (p.name !== undefined) next.name = String(p.name).trim();
        if (p.type !== undefined) next.type = p.type;
        if (p.color === null) delete next.color;
        else if (p.color !== undefined) next.color = p.color;
        m.components[t.id] = next;
      }
      summary = `Updated ${targets.length === 1 ? `"${targets[0].name}"` : `${targets.length} components`}`;
      break;
    }
    case 'moveComponents': {
      const targets = resolveTarget(m, op.target);
      const o = op.offset;
      if (!isVec3(o)) fail('offset must be three integers [dx, dy, dz]');
      for (const t of targets) {
        m.components[t.id] = { ...t, position: [t.position[0] + o[0], t.position[1] + o[1], t.position[2] + o[2]] };
      }
      summary = `Moved ${targets.length === 1 ? `"${targets[0].name}"` : `${targets.length} components`}`;
      break;
    }
    case 'placeComponent': {
      const t = m.components[op.id] ?? fail(`Component "${op.id}" does not exist`, [op.id]);
      const next = { ...t };
      if (op.parent !== undefined) {
        if (op.parent !== null && !m.components[op.parent]) fail(`Container "${op.parent}" does not exist`, [op.parent]);
        if (op.parent === t.id || (op.parent !== null && descendantsOf(m, t.id).includes(op.parent))) {
          fail(`Cannot move "${t.name}" inside itself`, [t.id]);
        }
        next.parent = op.parent;
      }
      if (op.position !== undefined) next.position = [...op.position];
      m.components[t.id] = next;
      summary = `Placed "${t.name}"`;
      break;
    }
    case 'placeComponents': {
      if (!Array.isArray(op.moves) || !op.moves.length) fail('moves must be a non-empty array');
      const seen = new Set();
      for (const mv of op.moves) {
        const t = m.components[mv.id] ?? fail(`Component "${mv.id}" does not exist`, [mv.id]);
        if (seen.has(mv.id)) fail(`Component "${mv.id}" appears twice in moves`, [mv.id]);
        seen.add(mv.id);
        const next = { ...t };
        if (mv.parent !== undefined) {
          if (mv.parent !== null && !m.components[mv.parent]) fail(`Container "${mv.parent}" does not exist`, [mv.parent]);
          if (mv.parent === t.id) fail(`Cannot move "${t.name}" inside itself`, [t.id]);
          next.parent = mv.parent;
        }
        if (mv.position !== undefined) next.position = [...mv.position];
        m.components[t.id] = next;
      }
      summary = `Rearranged ${op.moves.length} component${op.moves.length === 1 ? '' : 's'}`;
      break;
    }
    case 'deleteComponents': {
      if (!Array.isArray(op.ids) || !op.ids.length) fail('ids must be a non-empty array');
      for (const id of op.ids) if (!m.components[id]) fail(`Component "${id}" does not exist`, [id]);
      const scope = deletionScope(m, op.ids);
      for (const id of scope.touching) delete m.connections[id];
      for (const id of scope.components) delete m.components[id];
      summary = `Deleted ${scope.roots.map(r => `"${before.components[r].name}"`).join(', ')}`;
      break;
    }
    case 'groupReplicas':
    case 'ungroupReplicas': {
      if (!Array.isArray(op.ids) || !op.ids.length) fail('ids must be a non-empty array');
      const targets = resolveTarget(m, { ids: [...new Set(op.ids)] });
      if (op.type === 'groupReplicas') {
        if (targets.length < 2 || targets.some(c => c.parent !== targets[0].parent)) {
          fail('Select at least two distinct components in the same parent');
        }
        assignReplicaGroup(targets, claimId());
        summary = `Grouped ${targets.length} replicas`;
      } else {
        assignReplicaGroup(targets);
        summary = `Ungrouped ${targets.length} components`;
      }
      break;
    }
    case 'makeReplicas': {
      const src = m.components[op.id] ?? fail(`Component "${op.id}" does not exist`);
      if (!Number.isInteger(op.count) || op.count < 1 || op.count > 20) fail('count must be an integer from 1 to 20');
      const gid = claimId();
      assignReplicaGroup([src], gid);
      for (const name of nextNames(m, src.name, op.count)) {
        const id = claimId();
        const position = findFreeCell(m, src.parent, src.position);
        const copy = { ...src, id, name, position, replicaGroupId: gid };
        delete copy.slug;
        m.components[id] = copy;
        created.push(id);
      }
      summary = `Made ${op.count} replicas of "${src.name}"`;
      break;
    }
    case 'cloneComponents': {
      const copies = new Map();
      const queue = [...(op.ids || [])];
      for (const id of queue) {
        if (copies.has(id)) fail('Clone roots must be distinct');
        const src = before.components[id] ?? fail(`Unknown component "${id}"`);
        const copyId = claimId();
        const mappedParent = src.parent && copies.get(src.parent);
        const position = mappedParent ? [...src.position] : [src.position[0] + op.offset[0], src.position[1] + op.offset[1], src.position[2] + op.offset[2]];
        const copy = { ...src, id: copyId, position, parent: mappedParent ?? src.parent };
        delete copy.slug;
        delete copy.replicaGroupId;
        m.components[copyId] = copy;
        created.push(copyId);
        copies.set(id, copyId);
        for (const child of Object.values(before.components)) if (child.parent === id) queue.push(child.id);
      }
      const copiedEnd = e => (isAttached(e)
        ? (copies.has(e.componentId) ? { componentId: copies.get(e.componentId) } : undefined)
        : (e.parent && copies.has(e.parent) ? { ...e, parent: copies.get(e.parent) } : undefined));
      for (const conn of Object.values(before.connections)) {
        const from = copiedEnd(conn.from);
        const to = copiedEnd(conn.to);
        if (from && to) {
          const id = claimId();
          const cloned = { ...conn, id, from, to };
          delete cloned.slug;
          m.connections[id] = cloned;
          created.push(id);
        }
      }
      summary = `Copied ${copies.size} components`;
      break;
    }
    case 'duplicateComponent': {
      const src = m.components[op.id] ?? fail(`Component "${op.id}" does not exist`, [op.id]);
      if (!Array.isArray(op.copies) || !op.copies.length) fail('copies must be a non-empty array');
      const subtree = [src.id, ...descendantsOf(m, src.id)];
      const inSubtree = new Set(subtree);
      let gid = src.replicaGroupId;
      if (op.group !== false && !gid) {
        gid = claimId();
        m.components[src.id] = { ...src, replicaGroupId: gid };
      }
      const names = nextNames(m, src.name, op.copies.length);
      const internalConns = Object.values(m.connections).filter(c =>
        [c.from, c.to].every(e => (isAttached(e) ? inSubtree.has(e.componentId) : e.parent !== null && inSubtree.has(e.parent))),
      );
      op.copies.forEach((copy, idx) => {
        const map = new Map();
        const interiorGroups = new Map();
        for (const id of subtree) map.set(id, claimId());
        for (const id of subtree) {
          const orig = before.components[id];
          const nid = map.get(id);
          const c = {
            ...orig,
            id: nid,
            parent: id === src.id ? (copy.parent === undefined ? src.parent : copy.parent) : map.get(orig.parent),
          };
          delete c.slug;
          if (id === src.id) {
            c.position = [...copy.position];
            c.name = copy.name ?? names[idx];
            if (op.group !== false) c.replicaGroupId = gid;
            else delete c.replicaGroupId;
          } else if (orig.replicaGroupId) {
            const mappedGroup = interiorGroups.get(orig.replicaGroupId) ?? claimId();
            interiorGroups.set(orig.replicaGroupId, mappedGroup);
            c.replicaGroupId = mappedGroup;
          }
          m.components[nid] = c;
          created.push(nid);
        }
        for (const conn of internalConns) {
          const pid = claimId();
          const remap = e => (isAttached(e) ? { componentId: map.get(e.componentId) } : { parent: map.get(e.parent), position: [...e.position] });
          const cloned = { ...conn, id: pid, from: remap(conn.from), to: remap(conn.to) };
          delete cloned.slug;
          m.connections[pid] = cloned;
          created.push(pid);
        }
      });
      summary = `Duplicated "${src.name}" ×${op.copies.length}`;
      break;
    }
    case 'createConnections': {
      if (!Array.isArray(op.connections) || !op.connections.length) fail('connections must be a non-empty array');
      createConnections(op.connections);
      summary = `Connected ${created.length} connection${created.length === 1 ? '' : 's'}`;
      break;
    }
    case 'updateConnections': {
      if (!Array.isArray(op.ids) || !op.ids.length) fail('ids must be a non-empty array');
      const p = op.patch ?? fail('patch is required');
      for (const id of op.ids) {
        const conn = m.connections[id] ?? fail(`Connection "${id}" does not exist`, [id]);
        const next = { ...conn };
        if (p.name !== undefined) next.name = p.name;
        if (p.direction !== undefined) next.direction = p.direction;
        if (p.from !== undefined) next.from = resolveEndpoint(m, mapEndpoint(p.from));
        if (p.to !== undefined) next.to = resolveEndpoint(m, mapEndpoint(p.to));
        if (p.color === null) delete next.color;
        else if (p.color !== undefined) next.color = p.color;
        if (p.traffic !== undefined) {
          const t = { ...(conn.traffic ?? {}) };
          for (const [k, v] of Object.entries(p.traffic)) {
            if (v === null) delete t[k];
            else if (v !== undefined) t[k] = v;
          }
          if (Object.keys(t).length) next.traffic = t;
          else delete next.traffic;
        }
        m.connections[id] = next;
      }
      summary = `Updated ${op.ids.length} connection${op.ids.length === 1 ? '' : 's'}`;
      break;
    }
    case 'deleteConnections': {
      if (!Array.isArray(op.ids) || !op.ids.length) fail('ids must be a non-empty array');
      const labels = [];
      for (const id of op.ids) {
        const conn = m.connections[id] ?? fail(`Connection "${id}" does not exist`, [id]);
        labels.push(`"${conn.name}"`);
        delete m.connections[id];
      }
      summary = `Removed connection${op.ids.length === 1 ? '' : 's'} ${labels.join(', ')}`;
      break;
    }
    case 'setProject': {
      if (op.theme !== undefined) m.theme = op.theme;
      if (op.name !== undefined) {
        if (typeof op.name !== 'string') fail('Project name must be a string');
        m.name = op.name.trim();
      }
      if (op.description === null || op.description === '') delete m.description;
      else if (op.description !== undefined) m.description = op.description;
      summary = 'Updated project details';
      break;
    }
    case 'replaceDocument': {
      const next = fromDocument(op.document);
      setDetails(m, next);
      m.components = next.components;
      m.connections = next.connections;
      attachLooseEnds(m, Object.values(m.components));
      summary = `Synced architecture (${Object.keys(m.components).length} components, ${Object.keys(m.connections).length} connections)`;
      break;
    }
    default:
      fail(`Unknown operation type "${op.type}"`);
  }

  const placed = Object.values(m.components).filter(c => {
    const prev = before.components[c.id];
    return !prev || prev.parent !== c.parent || prev.position.some((v, i) => v !== c.position[i]);
  });
  attachLooseEnds(m, placed);

  const errors = validateModel(m).filter(i => i.severity === 'error');
  if (errors.length) {
    throw new CelesketchError('invalid', errors.map(e => e.message).slice(0, 8).join('\n'), errors);
  }

  return {
    model: m,
    changes: computeChanges(before, m),
    summary,
    createdIds: created,
  };
}

function revertChanges(current, changes) {
  const conflicts = [];
  for (const kind of ['components', 'connections']) {
    for (const [id, ch] of Object.entries(changes[kind])) {
      if (!deepEqual(current[kind][id], ch.after)) conflicts.push(id);
    }
  }
  if (changes.project && !deepEqual(projectDetails(current), changes.project.after)) conflicts.push('project');
  if (conflicts.length) {
    throw new CelesketchError('conflict', `Cannot undo: ${conflicts.length} affected object(s) changed since.`);
  }
  const m = { ...current, components: { ...current.components }, connections: { ...current.connections } };
  for (const kind of ['components', 'connections']) {
    for (const [id, ch] of Object.entries(changes[kind])) {
      if (ch.before === undefined) delete m[kind][id];
      else m[kind][id] = structuredClone(ch.before);
    }
  }
  if (changes.project?.before) setDetails(m, changes.project.before);
  const errors = validateModel(m).filter(i => i.severity === 'error');
  if (errors.length) throw new CelesketchError('conflict', errors.map(e => e.message).join('\n'), errors);
  return m;
}

class ManagedProject {
  constructor({ id, storePath, initialDocument }) {
    this.id = id;
    this.storePath = storePath;
    this.listeners = new Set();
    this.pingTimer = null;
    this.receipts = new Map();
    this.historyEntries = [];
    this.agentAt = Date.now();
    this.agentDone = true;
    this.state = null;
    this.#load(initialDocument);
  }

  #load(initialDocument) {
    if (this.storePath && fs.existsSync(this.storePath)) {
      try {
        const persisted = JSON.parse(fs.readFileSync(this.storePath, 'utf8'));
        if (persisted?.state?.model) {
          this.state = persisted.state;
          this.historyEntries = Array.isArray(persisted.historyEntries) ? persisted.historyEntries : [];
          this.agentAt = persisted.agentAt || Date.now();
          this.agentDone = persisted.agentDone ?? true;
          return;
        }
      } catch {
        // Fall back to fresh initialization.
      }
    }
    const now = new Date().toISOString();
    const model = initialDocument ? fromDocument(initialDocument) : emptyModel();
    this.state = {
      id: this.id,
      ownerId: 'local-workspace',
      createdAt: now,
      updatedAt: now,
      revision: 0,
      isPublic: true,
      model,
    };
    this.#persist();
  }

  #persist() {
    if (!this.storePath) return;
    try {
      fs.mkdirSync(path.dirname(this.storePath), { recursive: true });
      const tmp = `${this.storePath}.tmp-${process.pid}`;
      fs.writeFileSync(tmp, JSON.stringify({
        state: this.state,
        historyEntries: this.historyEntries.slice(-HISTORY_LIMIT),
        agentAt: this.agentAt,
        agentDone: this.agentDone,
      }));
      fs.renameSync(tmp, this.storePath);
    } catch {
      // Keep in-memory operation resilient even if disk cache is contended.
    }
  }

  summary(baseUrl = '') {
    const cleanBase = String(baseUrl || '').replace(/\/+$/, '');
    return {
      id: this.state.id,
      name: this.state.model.name,
      ...(this.state.model.description ? { description: this.state.model.description } : {}),
      revision: this.state.revision,
      updatedAt: this.state.updatedAt,
      components: Object.keys(this.state.model.components).length,
      connections: Object.keys(this.state.model.connections).length,
      isPublic: this.state.isPublic,
      editorUrl: `${cleanBase}/view/celesketch-3d.html`,
      publicUrl: `${cleanBase}/view/celesketch-3d.html`,
    };
  }

  document() {
    return toDocument(this.state.model);
  }

  recentOps(limit = 200) {
    return this.historyEntries
      .slice(-limit)
      .reverse()
      .map(entry => ({ opId: entry.opId, createdIds: entry.createdIds || [] }));
  }

  syncFromCodeGraph(document, summaryText = undefined) {
    if (!document || typeof document !== 'object') return false;
    const incoming = fromDocument(document);
    const changes = computeChanges(this.state.model, incoming);
    if (!changeCount(changes)) return false;
    const seq = this.state.revision + 1;
    const nowIso = new Date().toISOString();
    const entry = {
      seq,
      opId: randomOpId('idx'),
      kind: 'op',
      actor: 'agent',
      at: nowIso,
      summary: summaryText || `Synced live code graph (${Object.keys(incoming.components).length} components, ${Object.keys(incoming.connections).length} connections)`,
      opType: 'replaceDocument',
      changes,
    };
    this.state = {
      ...this.state,
      model: incoming,
      revision: seq,
      updatedAt: nowIso,
    };
    this.historyEntries.push(entry);
    if (this.historyEntries.length > HISTORY_LIMIT) {
      this.historyEntries.splice(0, this.historyEntries.length - HISTORY_LIMIT);
    }
    this.agentAt = Date.now();
    this.agentDone = true;
    this.#persist();
    const { changes: entryChanges, ...entryMeta } = entry;
    this.#emit({ type: 'change', revision: seq, entry: entryMeta, changes: entryChanges });
    this.#emit({ type: 'agent', at: this.agentAt, done: true });
    return true;
  }

  apply(op, { opId = randomOpId('op'), actor = 'editor', expectedRevision } = {}) {
    const receiptKey = `op:${opId}`;
    if (this.receipts.has(receiptKey)) {
      return { ...this.receipts.get(receiptKey), duplicate: true };
    }
    if (expectedRevision !== undefined && expectedRevision !== this.state.revision) {
      throw new CelesketchError('conflict', `Stale edit: expected revision ${expectedRevision} but project is at ${this.state.revision}.`);
    }
    const res = applyOperation(this.state.model, op);
    const seq = this.state.revision + 1;
    const nowIso = new Date().toISOString();
    const entry = {
      seq,
      opId,
      kind: 'op',
      actor,
      at: nowIso,
      summary: res.summary,
      opType: op.type,
      changes: res.changes,
      ...(res.createdIds.length ? { createdIds: res.createdIds } : {}),
    };
    const outcome = {
      revision: seq,
      seq,
      summary: res.summary,
      createdIds: res.createdIds,
      duplicate: false,
    };
    this.state = {
      ...this.state,
      model: res.model,
      revision: seq,
      updatedAt: nowIso,
    };
    this.historyEntries.push(entry);
    if (this.historyEntries.length > HISTORY_LIMIT) {
      this.historyEntries.splice(0, this.historyEntries.length - HISTORY_LIMIT);
    }
    this.receipts.set(receiptKey, outcome);
    if (this.receipts.size > RECEIPT_LIMIT) {
      const oldest = this.receipts.keys().next().value;
      this.receipts.delete(oldest);
    }
    this.#persist();
    const { changes: entryChanges, ...entryMeta } = entry;
    this.#emit({ type: 'change', revision: seq, entry: entryMeta, changes: entryChanges });
    return outcome;
  }

  undo({ opId = randomOpId('undo'), actor = 'editor', expectedSeq } = {}) {
    const receiptKey = `undo:${opId}`;
    if (this.receipts.has(receiptKey)) {
      return { ...this.receipts.get(receiptKey), duplicate: true };
    }
    let target = null;
    for (let i = this.historyEntries.length - 1; i >= 0; i--) {
      const item = this.historyEntries[i];
      if (item.kind === 'op' && !item.undoneBy) {
        target = item;
        break;
      }
    }
    if (!target) throw new CelesketchError('nothing_to_undo', 'Nothing to undo');
    if (expectedSeq !== undefined && expectedSeq !== target.seq) {
      throw new CelesketchError('conflict', `Latest undoable operation is #${target.seq}, not #${expectedSeq}.`);
    }
    const revertedModel = revertChanges(this.state.model, target.changes);
    const reverseChanges = computeChanges(this.state.model, revertedModel);
    const seq = this.state.revision + 1;
    const nowIso = new Date().toISOString();
    target.undoneBy = seq;
    const entry = {
      seq,
      opId,
      kind: 'undo',
      actor,
      at: nowIso,
      summary: `Undid #${target.seq}: ${target.summary}`,
      opType: 'undo',
      changes: reverseChanges,
      undoes: target.seq,
    };
    const outcome = {
      revision: seq,
      seq,
      summary: entry.summary,
      createdIds: [],
      duplicate: false,
    };
    this.state = {
      ...this.state,
      model: revertedModel,
      revision: seq,
      updatedAt: nowIso,
    };
    this.historyEntries.push(entry);
    this.receipts.set(receiptKey, outcome);
    this.#persist();
    const { changes: entryChanges, ...entryMeta } = entry;
    this.#emit({ type: 'change', revision: seq, entry: entryMeta, changes: entryChanges });
    return outcome;
  }

  history(limit = 100) {
    const slice = this.historyEntries.slice(-limit).reverse().map(item => {
      const { changes, ...meta } = item;
      return {
        ...meta,
        changed: Object.keys(changes.components).length + Object.keys(changes.connections).length,
      };
    });
    const canUndo = this.historyEntries.some(item => item.kind === 'op' && !item.undoneBy);
    return {
      revision: this.state.revision,
      canUndo,
      history: slice,
    };
  }

  setVisibility(isPublic) {
    if (typeof isPublic !== 'boolean') fail('isPublic must be a boolean');
    this.state = { ...this.state, isPublic };
    this.#persist();
    this.#emit({ type: 'visibility', isPublic });
    return isPublic;
  }

  validate() {
    return { issues: validateModel(this.state.model) };
  }

  attachSse(req, res, scope = 'editor') {
    if (scope === 'public' && !this.state.isPublic) {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: { code: 'not_found', message: 'Project is private' } }));
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    const send = (event, payload) => {
      try {
        res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
      } catch {
        cleanup();
      }
    };
    const listener = { scope, send, close: () => cleanup() };
    const cleanup = () => {
      this.listeners.delete(listener);
      if (!this.listeners.size && this.pingTimer) {
        clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      try { res.end(); } catch {}
    };
    this.listeners.add(listener);
    req.on('close', cleanup);

    res.write(': connected\n\n');
    if (scope === 'editor') {
      send('snapshot', {
        revision: this.state.revision,
        document: this.document(),
        isPublic: this.state.isPublic,
        recentOps: this.recentOps(),
        agentAt: this.agentAt,
        agentDone: this.agentDone,
      });
    } else {
      send('revision', { revision: this.state.revision });
    }

    if (!this.pingTimer) {
      this.pingTimer = setInterval(() => {
        for (const l of this.listeners) l.send('ping', {});
      }, 20_000);
      this.pingTimer.unref?.();
    }
  }

  closeAll() {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    for (const l of [...this.listeners]) l.close();
  }

  #emit(event) {
    for (const l of this.listeners) {
      if (l.scope === 'editor') {
        l.send(event.type, event);
      } else if (event.type === 'change') {
        l.send('revision', { revision: event.revision });
      } else if (event.type === 'visibility' && !event.isPublic) {
        l.send('private', {});
        l.close();
      }
    }
  }
}

export class CelesketchWorkspaceService {
  constructor({ dataRoot }) {
    this.dataRoot = path.resolve(dataRoot);
    this.projectsDir = path.join(this.dataRoot, 'celesketch-projects');
    this.diagramFile = path.join(this.dataRoot, 'diagrams', 'celesketch-3d.json');
    this.projects = new Map();
  }

  #readWorkspaceDiagramDocument() {
    try {
      if (!fs.existsSync(this.diagramFile)) return null;
      const parsed = JSON.parse(fs.readFileSync(this.diagramFile, 'utf8'));
      return parsed?.document ?? parsed ?? null;
    } catch {
      return null;
    }
  }

  getOrCreateProject(id = 'workspace') {
    const cleanId = String(id || 'workspace').replace(/[^a-zA-Z0-9_-]/g, '') || 'workspace';
    if (this.projects.has(cleanId)) return this.projects.get(cleanId);
    const storePath = path.join(this.projectsDir, `${cleanId}.json`);
    const initialDoc = cleanId === 'workspace' ? this.#readWorkspaceDiagramDocument() : null;
    const project = new ManagedProject({
      id: cleanId,
      storePath,
      initialDocument: initialDoc,
    });
    if (cleanId === 'workspace' && initialDoc && project.state.revision === 0 && Object.keys(project.state.model.components).length === 0) {
      project.syncFromCodeGraph(initialDoc, 'Initialized workspace from code index');
    }
    this.projects.set(cleanId, project);
    return project;
  }

  syncWorkspaceFromDisk(summaryText = undefined) {
    const doc = this.#readWorkspaceDiagramDocument();
    if (!doc) return false;
    const project = this.getOrCreateProject('workspace');
    return project.syncFromCodeGraph(doc, summaryText);
  }

  syncWorkspaceDocument(diagramOrDoc, summaryText = undefined) {
    const doc = diagramOrDoc?.document ?? diagramOrDoc;
    if (!doc || typeof doc !== 'object') return false;
    const project = this.getOrCreateProject('workspace');
    return project.syncFromCodeGraph(doc, summaryText);
  }

  async handleApiRequest(req, res, { url, readBody, baseUrl = '' }) {
    const pathname = url.pathname;
    const sendJson = (status, payload, extraHeaders = {}) => {
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        ...extraHeaders,
      });
      res.end(JSON.stringify(payload));
    };

    try {
      if (pathname === '/api/me' && req.method === 'GET') {
        sendJson(200, { user: { id: 'local-workspace', email: 'workspace@archify.local' } });
        return true;
      }
      if (pathname === '/api/discover' && req.method === 'GET') {
        const ws = this.getOrCreateProject('workspace');
        sendJson(200, {
          projects: ws.state.isPublic ? [{ ...ws.summary(baseUrl), stars: 1 }] : [],
          nextCursor: null,
        });
        return true;
      }
      if (pathname === '/api/projects' && req.method === 'GET') {
        const ws = this.getOrCreateProject('workspace');
        const items = [ws.summary(baseUrl)];
        for (const [id, proj] of this.projects) {
          if (id !== 'workspace') items.push(proj.summary(baseUrl));
        }
        sendJson(200, { projects: items });
        return true;
      }
      if (pathname === '/api/projects' && req.method === 'POST') {
        const body = JSON.parse((await readBody(req)) || '{}');
        const id = `proj-${Date.now().toString(36)}`;
        const proj = this.getOrCreateProject(id);
        if (body?.name) proj.apply({ type: 'setProject', name: String(body.name) });
        sendJson(200, proj.summary(baseUrl));
        return true;
      }
      if (pathname === '/api/projects/import' && req.method === 'POST') {
        const body = JSON.parse((await readBody(req)) || '{}');
        const targetId = body?.id || 'workspace';
        const proj = this.getOrCreateProject(targetId);
        proj.apply({ type: 'replaceDocument', document: body.document });
        if (body?.name) proj.apply({ type: 'setProject', name: String(body.name) });
        sendJson(200, proj.summary(baseUrl));
        return true;
      }

      const publicMatch = /^\/api\/public\/([a-zA-Z0-9_-]+)(?:\/(events))?$/.exec(pathname);
      if (publicMatch) {
        const proj = this.getOrCreateProject(publicMatch[1]);
        if (publicMatch[2] === 'events' && req.method === 'GET') {
          proj.attachSse(req, res, 'public');
          return true;
        }
        if (!publicMatch[2] && req.method === 'GET') {
          if (!proj.state.isPublic) throw new CelesketchError('not_found', 'Project is private');
          sendJson(200, {
            id: proj.id,
            revision: proj.state.revision,
            updatedAt: proj.state.updatedAt,
            document: proj.document(),
            isOwner: true,
            stars: 1,
            starred: false,
          });
          return true;
        }
      }

      const projMatch = /^\/api\/projects\/([a-zA-Z0-9_-]+)(?:\/(events|ops|undo|history|export|visibility|agent|validate|star|preview)(?:\/([0-9]+))?)?$/.exec(pathname);
      if (!projMatch) return false;

      const projectId = projMatch[1];
      const subroute = projMatch[2] || '';
      const proj = this.getOrCreateProject(projectId);

      if (!subroute) {
        if (req.method === 'GET') {
          sendJson(200, { project: proj.summary(baseUrl), document: proj.document() });
          return true;
        }
        if (req.method === 'DELETE') {
          if (projectId !== 'workspace') {
            proj.closeAll();
            this.projects.delete(projectId);
          }
          sendJson(200, { ok: true });
          return true;
        }
      }

      if (subroute === 'events' && req.method === 'GET') {
        proj.attachSse(req, res, 'editor');
        return true;
      }
      if (subroute === 'ops' && req.method === 'POST') {
        const body = JSON.parse((await readBody(req)) || '{}');
        const outcome = proj.apply(body.op, {
          opId: body.opId,
          actor: 'editor',
          expectedRevision: body.expectedRevision,
        });
        sendJson(200, outcome);
        return true;
      }
      if (subroute === 'undo' && req.method === 'POST') {
        const body = JSON.parse((await readBody(req)) || '{}');
        const outcome = proj.undo({
          opId: body.opId,
          actor: 'editor',
          expectedSeq: body.expectedSeq,
        });
        sendJson(200, outcome);
        return true;
      }
      if (subroute === 'history' && req.method === 'GET') {
        const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 100)));
        sendJson(200, proj.history(limit));
        return true;
      }
      if (subroute === 'export' && req.method === 'GET') {
        const doc = proj.document();
        const slug = String(doc.name || 'architecture').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'architecture';
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': `attachment; filename="${slug}.json"`,
          'Cache-Control': 'no-store',
        });
        res.end(JSON.stringify(doc, null, 2));
        return true;
      }
      if (subroute === 'visibility' && req.method === 'PUT') {
        const body = JSON.parse((await readBody(req)) || '{}');
        sendJson(200, { isPublic: proj.setVisibility(body.isPublic) });
        return true;
      }
      if (subroute === 'agent' && req.method === 'GET') {
        sendJson(200, { authorizedAt: proj.agentAt, agentAt: proj.agentAt });
        return true;
      }
      if (subroute === 'validate' && req.method === 'GET') {
        sendJson(200, proj.validate());
        return true;
      }
      if (subroute === 'star' && (req.method === 'PUT' || req.method === 'DELETE')) {
        sendJson(200, { stars: 1, starred: req.method === 'PUT' });
        return true;
      }
      if (subroute === 'preview' && req.method === 'PUT') {
        await readBody(req);
        sendJson(200, { ok: true });
        return true;
      }

      return false;
    } catch (error) {
      if (error instanceof CelesketchError) {
        sendJson(statusForError(error), {
          error: {
            code: error.code,
            message: error.message,
            ...(error.issues ? { issues: error.issues } : {}),
          },
        });
        return true;
      }
      sendJson(500, {
        error: {
          code: 'internal_error',
          message: error?.message || 'Unexpected Celesketch service failure',
        },
      });
      return true;
    }
  }

  close() {
    for (const proj of this.projects.values()) proj.closeAll();
  }
}

const STATIC_MIME = {
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

export async function serveCelesketchStaticAsset(pathname, req, res, distDir) {
  if (!distDir) return false;
  let relPath = null;
  if (pathname.startsWith('/celesketch-app/')) {
    relPath = pathname.slice('/celesketch-app/'.length);
  } else if (pathname.startsWith('/assets/')) {
    relPath = `assets/${pathname.slice('/assets/'.length)}`;
  } else if (pathname.startsWith('/fonts/')) {
    relPath = `fonts/${pathname.slice('/fonts/'.length)}`;
  } else {
    return false;
  }
  if (!relPath || relPath.includes('..') || relPath.includes('\\')) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Invalid asset path');
    return true;
  }
  const root = path.resolve(distDir);
  const target = path.resolve(root, relPath);
  if (target !== root && !target.startsWith(root + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return true;
  }
  try {
    const data = await fs.promises.readFile(target);
    const ext = path.extname(target).toLowerCase();
    const immutable = relPath.startsWith('assets/') || relPath.startsWith('fonts/');
    res.writeHead(200, {
      'Content-Type': STATIC_MIME[ext] || 'application/octet-stream',
      'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'public, max-age=300',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Celesketch asset not found');
  }
  return true;
}
