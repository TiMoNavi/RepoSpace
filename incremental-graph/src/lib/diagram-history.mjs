import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';

const hash = value => createHash('sha256').update(value).digest('hex');
const stable = value => JSON.stringify(value, null, 2) + '\n';
const MAX_ENTRIES = 100;
const MAX_BLOB_BYTES = 200 * 1024 * 1024;

function atomicWrite(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = file + '.next-' + randomUUID();
  fs.writeFileSync(temporary, content);
  fs.renameSync(temporary, file);
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return null;
    throw error;
  }
}

function collections(diagram) {
  if (!diagram || typeof diagram !== 'object') return [];
  const result = [];
  const add = (name, value) => {
    if (Array.isArray(value)) result.push([name, value]);
  };
  if (diagram.graph) {
    add('模块', diagram.graph.modules);
    add('文件映射', Object.entries(diagram.graph.fileModules || {}).map(([file, module]) => ({ id: file, label: file, module })));
    add('文件', diagram.facts?.files);
    add('导入关系', diagram.facts?.imports);
    add('函数', diagram.facts?.functions);
  }
  add('节点', diagram.nodes);
  add('组件', diagram.components);
  add('连接', diagram.connections);
  add('参与者', diagram.participants);
  add('消息', diagram.messages);
  add('步骤', diagram.steps);
  add('边', diagram.edges);
  return result;
}

function entityKey(item, index, collection) {
  if (collection === '消息') return JSON.stringify([item?.from, item?.to, item?.label, item?.variant || 'default']);
  if (item?.id != null) return String(item.id);
  if (collection === '文件') return String(item?.path || index);
  if (collection === '函数') return [item?.file, item?.name, item?.nesting || 0].join(':');
  if (collection === '导入关系') return [item?.from, item?.specifier, item?.kind, stable(item?.bindings || [])].join(':');
  if (item?.name != null) return String(item.name);
  if (item?.label != null) return String(item.label);
  return String(index);
}

function preview(item, key) {
  const fields = ['label', 'sublabel', 'name', 'path', 'from', 'to', 'specifier', 'module', 'files', 'loc', 'line', 'endLine', 'fanIn', 'fanOut', 'complexity', 'variant'];
  const value = { key };
  for (const field of fields) if (item?.[field] !== undefined) value[field] = item[field];
  if (item?.fingerprint) value.fingerprint = String(item.fingerprint).slice(0, 12);
  return value;
}

function chartDiff(before, after) {
  const oldCollections = new Map(collections(before));
  const newCollections = new Map(collections(after));
  const changes = [];
  for (const name of new Set([...oldCollections.keys(), ...newCollections.keys()])) {
    const oldItems = oldCollections.get(name) || [];
    const newItems = newCollections.get(name) || [];
    const mapByKey = items => {
      const occurrences = new Map();
      return new Map(items.map((item, index) => {
        const base = entityKey(item, index, name);
        const occurrence = occurrences.get(base) || 0;
        occurrences.set(base, occurrence + 1);
        return [occurrence ? base + '#' + occurrence : base, item];
      }));
    };
    const oldMap = mapByKey(oldItems);
    const newMap = mapByKey(newItems);
    const added = [];
    const removed = [];
    const modified = [];
    for (const [key, item] of newMap) {
      if (!oldMap.has(key)) added.push(preview(item, key));
      else {
        const oldValue = oldMap.get(key);
        const comparable = value => {
          if (name !== '消息') return stable(value);
          const { id: _id, y: _y, ...semantic } = value;
          return stable(semantic);
        };
        if (comparable(oldValue) !== comparable(item)) modified.push({ key, before: preview(oldValue, key), after: preview(item, key) });
      }
    }
    for (const [key, item] of oldMap) if (!newMap.has(key)) removed.push(preview(item, key));
    if (added.length || removed.length || modified.length) changes.push({
      collection: name,
      addedCount: added.length, removedCount: removed.length, modifiedCount: modified.length,
      added: added.slice(0, 30), removed: removed.slice(0, 30), modified: modified.slice(0, 30),
      truncated: Math.max(0, added.length - 30) + Math.max(0, removed.length - 30) + Math.max(0, modified.length - 30),
    });
  }
  const beforeMeta = before?.meta || {};
  const afterMeta = after?.meta || {};
  if (stable(beforeMeta) !== stable(afterMeta)) changes.push({
    collection: '图表信息', addedCount: 0, removedCount: 0, modifiedCount: 1,
    added: [], removed: [], modified: [{ key: 'meta', before: { title: beforeMeta.title, subtitle: beforeMeta.subtitle }, after: { title: afterMeta.title, subtitle: afterMeta.subtitle } }], truncated: 0,
  });
  return changes;
}

function changeSummary(change) {
  const collections = change.diff || [];
  return {
    id: change.id, title: change.title, type: change.type,
    beforeDigest: change.beforeDigest, afterDigest: change.afterDigest,
    added: collections.reduce((sum, item) => sum + item.addedCount, 0),
    removed: collections.reduce((sum, item) => sum + item.removedCount, 0),
    modified: collections.reduce((sum, item) => sum + item.modifiedCount, 0),
    changes: collections.map(({ collection, addedCount, removedCount, modifiedCount, truncated }) => ({ collection, addedCount, removedCount, modifiedCount, truncated })),
  };
}

export class DiagramHistory {
  constructor({ dataRoot, maxEntries = MAX_ENTRIES, maxBlobBytes = MAX_BLOB_BYTES, onRecord = () => {} } = {}) {
    this.root = path.join(path.resolve(dataRoot), 'history');
    this.indexFile = path.join(this.root, 'index.json');
    this.eventsRoot = path.join(this.root, 'events');
    this.blobsRoot = path.join(this.root, 'blobs');
    this.maxEntries = Math.max(1, Number(maxEntries) || MAX_ENTRIES);
    this.maxBlobBytes = Math.max(1024, Number(maxBlobBytes) || MAX_BLOB_BYTES);
    this.onRecord = onRecord;
  }

  index() {
    const value = readJson(this.indexFile);
    return value && Array.isArray(value.events) ? { ...value, cursor: Number(value.cursor) || 0 } : { version: 1, cursor: 0, events: [] };
  }

  writeSnapshot(value) {
    if (value == null) return null;
    const content = Buffer.from(stable(value));
    const digest = hash(content);
    const file = path.join(this.blobsRoot, digest + '.json.gz');
    if (!fs.existsSync(file)) atomicWrite(file, gzipSync(content, { level: 6 }));
    return digest;
  }

  readSnapshot(digest) {
    if (!/^[a-f0-9]{64}$/.test(String(digest || ''))) return null;
    const file = path.join(this.blobsRoot, digest + '.json.gz');
    try { return JSON.parse(gunzipSync(fs.readFileSync(file)).toString('utf8')); }
    catch (error) {
      if (error.code === 'ENOENT' || error instanceof SyntaxError) return null;
      throw error;
    }
  }

  record({ changeId = null, sequence = null, at = new Date().toISOString(), source = 'code-index', files = [], diagrams = [] } = {}) {
    if (!diagrams.length) return null;
    const index = this.index();
    const matched = changeId ? index.events.find(event => event.changeId === changeId) : null;
    const id = matched?.id || 'history-' + Date.now().toString(36) + '-' + randomUUID().slice(0, 8);
    const eventFile = path.join(this.eventsRoot, id + '.json');
    const event = matched ? (readJson(eventFile) || { ...matched, diagrams: [] }) : {
      id, sequence, changeId, at, source, files: [], diagrams: [],
    };
    event.at = at || event.at;
    event.sequence = sequence ?? event.sequence;
    event.changeId = changeId || event.changeId;
    event.source = [...new Set([...(Array.isArray(event.source) ? event.source : [event.source]), source])];
    event.files = [...new Set([...(event.files || []), ...(files || [])])].slice(0, 200);
    for (const item of diagrams) {
      const beforeDigest = this.writeSnapshot(item.before);
      const afterDigest = this.writeSnapshot(item.after);
      const old = event.diagrams.find(entry => entry.id === item.id);
      const firstBeforeDigest = old ? old.beforeDigest : beforeDigest;
      const before = firstBeforeDigest ? this.readSnapshot(firstBeforeDigest) : null;
      const after = item.after;
      const entry = {
        id: item.id, title: item.title || item.id, type: item.type || 'unknown',
        beforeDigest: firstBeforeDigest || null,
        afterDigest,
        diff: chartDiff(before, after),
      };
      if (old) event.diagrams[event.diagrams.indexOf(old)] = entry;
      else event.diagrams.push(entry);
    }
    event.diagrams.sort((a, b) => a.title.localeCompare(b.title));
    event.charts = event.diagrams.map(changeSummary);
    event.diagramCount = event.diagrams.length;
    event.cursor = index.cursor + 1;
    atomicWrite(eventFile, stable(event));
    const summary = {
      id: event.id, cursor: event.cursor, sequence: event.sequence, changeId: event.changeId, at: event.at,
      source: event.source, files: event.files, diagramCount: event.diagramCount,
      charts: event.charts,
    };
    const events = [...index.events.filter(entry => entry.id !== event.id), summary].sort((a, b) => a.at.localeCompare(b.at));
    index.events = events;
    index.cursor = event.cursor;
    this.prune(index);
    atomicWrite(this.indexFile, stable(index));
    try { this.onRecord(summary); }
    catch (error) { console.error(`Diagram history notification failed: ${error.stack || error}`); }
    return summary;
  }

  prune(index = this.index()) {
    index.events.sort((a, b) => a.at.localeCompare(b.at));
    while (index.events.length > this.maxEntries) {
      const removed = index.events.shift();
      fs.rmSync(path.join(this.eventsRoot, removed.id + '.json'), { force: true });
    }
    const references = new Set();
    for (const entry of index.events) {
      const event = readJson(path.join(this.eventsRoot, entry.id + '.json'));
      for (const chart of event?.diagrams || []) {
        if (chart.beforeDigest) references.add(chart.beforeDigest);
        if (chart.afterDigest) references.add(chart.afterDigest);
      }
    }
    let blobs = [];
    try { blobs = fs.readdirSync(this.blobsRoot).filter(name => /^[a-f0-9]{64}\.json\.gz$/.test(name)); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    for (const name of blobs) if (!references.has(name.slice(0, 64))) fs.rmSync(path.join(this.blobsRoot, name), { force: true });
    let bytes = blobs.reduce((sum, name) => {
      try { return sum + fs.statSync(path.join(this.blobsRoot, name)).size; } catch { return sum; }
    }, 0);
    while (bytes > this.maxBlobBytes && index.events.length > 1) {
      const removed = index.events.shift();
      fs.rmSync(path.join(this.eventsRoot, removed.id + '.json'), { force: true });
      const remaining = new Set();
      for (const entry of index.events) {
        const event = readJson(path.join(this.eventsRoot, entry.id + '.json'));
        for (const chart of event?.diagrams || []) {
          if (chart.beforeDigest) remaining.add(chart.beforeDigest);
          if (chart.afterDigest) remaining.add(chart.afterDigest);
        }
      }
      for (const name of blobs) if (!remaining.has(name.slice(0, 64))) {
        try { bytes -= fs.statSync(path.join(this.blobsRoot, name)).size; } catch {}
        fs.rmSync(path.join(this.blobsRoot, name), { force: true });
      }
    }
  }

  list(limit = 50) {
    const index = this.index();
    const safeLimit = Math.max(1, Math.min(this.maxEntries, Number(limit) || 20));
    return index.events.slice(-safeLimit).reverse();
  }

  since(cursor = 0, limit = this.maxEntries) {
    const index = this.index();
    const after = Math.max(0, Number(cursor) || 0);
    const safeLimit = Math.max(1, Math.min(this.maxEntries, Number(limit) || this.maxEntries));
    return index.events.filter(event => (Number(event.cursor) || 0) > after)
      .sort((a, b) => (a.cursor || 0) - (b.cursor || 0))
      .slice(0, safeLimit);
  }

  read(id) {
    if (!/^history-[a-z0-9-]{1,64}$/.test(String(id || ''))) return null;
    const event = readJson(path.join(this.eventsRoot, id + '.json'));
    if (!event) return null;
    return {
      ...event,
      diagrams: event.diagrams.map(item => ({
        ...item,
        beforeUrl: item.beforeDigest ? `/history/view/${encodeURIComponent(id)}/${encodeURIComponent(item.id)}/before` : null,
        afterUrl: item.afterDigest ? `/history/view/${encodeURIComponent(id)}/${encodeURIComponent(item.id)}/after` : null,
      })),
    };
  }

  snapshot(id, diagramId, side) {
    if (!['before', 'after'].includes(side)) return null;
    const event = this.read(id);
    const chart = event?.diagrams.find(item => item.id === diagramId);
    if (!chart) return null;
    const digest = side === 'before' ? chart.beforeDigest : chart.afterDigest;
    return digest ? this.readSnapshot(digest) : null;
  }
}

export { chartDiff };
