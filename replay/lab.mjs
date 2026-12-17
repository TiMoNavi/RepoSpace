import { sample, original, alternateD, unrelated } from './sample.mjs';
import { emptyUsage } from './ai.mjs';
import { createReplay, project, drift } from './turns.mjs';
import { compilePlan, contentMarks, kinds, projectView } from './views.mjs';

export class LabError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function check(valid, message = '操作参数无效') {
  if (!valid) throw new LabError(400, message);
}

function conflict(message) {
  throw new LabError(409, message);
}

function emptyMetrics() {
  return {
    mode: 'reused', analyzed: [], attempted: [], fallback: null, analysisCount: 0, analysisMs: 0,
    views: [], status: 'idle', reason: null, ...emptyUsage(),
  };
}

const aFile = 'A/index.ts';
const dFile = 'D/index.ts';
const target = value => value === 'B' || value === 'C';

// One synthetic checkout, one replay cache, one published collection. Closing
// or changing scope during an async review must also affect the next delivery.
export async function createLab({ ai, extra = 0, intent = { target: 'B' }, generate = project } = {}) {
  const plans = [compilePlan(intent)];
  const fixture = sample(unrelated(extra));
  let focus = 'c';
  let draft = null;
  let disk = { a: 'B', d: 7 };
  let event = { sequence: 0 };
  let snapshot;
  let views = [];
  let last;
  let active;
  const open = new Set(kinds);

  const replay = createReplay(fixture.root, { ai, async generate(result, sequence, _initial, options) {
    const { metrics, fail } = active;
    const { elapsedMs, ...analysis } = result.metrics;
    Object.assign(metrics, analysis, { analysisCount: metrics.analysisCount + 1, analysisMs: elapsedMs });
    if (fail) throw new Error('模拟生成失败');
    const next = await generate(result, sequence, plans.at(-1), options);
    Object.assign(metrics, next.ai.usage, { status: next.ai.status, reason: next.ai.reason ?? null });
    return { ...next, marks: contentMarks(result.cache) };
  } });

  function state() {
    return {
      ...last, snapshot, views, focus, draft, disk, plan: plans.at(-1), history: [...plans],
      retry: event.sequence > snapshot.sequence && !active,
    };
  }

  function refresh(metrics, ids) {
    const previous = new Map(views.map(view => [view.id, view]));
    views = kinds.filter(id => open.has(id)).map(id => {
      if (!ids.includes(id)) return previous.get(id);
      metrics.views.push(id);
      return projectView(snapshot, id, focus);
    });
  }

  async function dispatch(message) {
    const start = performance.now();
    const metrics = emptyMetrics();
    const finish = (outcome, error) => {
      metrics.elapsedMs = Number((performance.now() - start).toFixed(2));
      last = { outcome, metrics, ...(error ? { error } : {}) };
      return state();
    };
    check(message && typeof message === 'object' && !Array.isArray(message));
    const { action, id, file, value } = message;
    const fields = (...allowed) => check(Object.keys(message).every(k => k === 'action' || allowed.includes(k)));

    if (action === 'subscribe') {
      fields('id', 'open');
      check(kinds.includes(id) && typeof message.open === 'boolean');
      if (open.has(id) === message.open) return finish('unchanged');
      if (message.open) open.add(id);
      else open.delete(id);
      refresh(metrics, [id]);
      return finish('subscribed');
    }
    if (action === 'focus') {
      fields('id');
      check(['a', 'b', 'c', 'd'].includes(id));
      if (id === focus) return finish('unchanged');
      focus = id;
      refresh(metrics, ['callers']);
      return finish('focused');
    }
    if (active) conflict('正在生成，请稍后重试');
    const retry = snapshot && event.sequence > snapshot.sequence;
    if (retry && action !== 'retry') conflict('磁盘内容已更新，请先重试发布');
    if (action === 'edit') {
      fields('file', 'value');
      check((file === aFile && target(value)) || (file === dFile && (value === 7 || value === 8)));
      if (draft && draft.file !== file) conflict('请先处理正在编辑的文件');
      draft = { file, value };
      return finish('editing');
    }
    fields(...(action === 'plan' ? ['target'] : []));
    if (action === 'cancel') {
      if (!draft) conflict('没有待取消的编辑');
      draft = null;
      return finish('cancelled');
    }
    if (draft && action !== 'save' && action !== 'fail') conflict('请先保存或取消编辑');
    if (action === 'plan') {
      check(target(message.target));
      if (plans.at(-1).target === message.target) return finish('unchanged');
      const plan = compilePlan(message, plans.length + 1);
      plans.push(plan);
      snapshot = { ...snapshot, drift: drift(plan, snapshot.graph) };
      refresh(metrics, ['dependencies']);
      return finish('planned');
    }

    if (action === 'save' || action === 'fail' || action === 'undo') {
      const edit = action === 'undo' ? { file: aFile, value: 'B' } : draft;
      if (!edit) conflict('请先编辑文件');
      const key = edit.file === aFile ? 'a' : 'd';
      if (edit.value === disk[key]) {
        draft = null;
        return finish('unchanged');
      }
      try {
        if (key === 'a') fixture.edit(edit.value === 'C');
        else fixture.write(dFile, edit.value === 8 ? alternateD : original[dFile]);
      } catch {
        return finish('failed', '写入失败，已保留原快照与编辑状态');
      }
      draft = null;
      disk = { ...disk, [key]: edit.value };
      event = { sequence: event.sequence + 1, changedFiles: [edit.file] };
    } else if (action === 'retry') {
      if (!retry) conflict('没有待重试的轮次');
    } else check(action === 'repeat');

    active = { metrics, fail: action === 'fail' };
    let result;
    try {
      result = await replay.turnEnded(event);
    } catch (error) {
      if (!snapshot) throw error;
      metrics.reason = '生成失败';
    } finally {
      active = null;
    }
    if (!result) return finish('failed', '已写入磁盘，生成失败。保留上次完整快照，可重试当前轮次');
    if (result.outcome === 'published') {
      snapshot = result.snapshot;
      refresh(metrics, kinds);
    }
    return finish(result.outcome);
  }

  try {
    await dispatch({ action: 'repeat' });
  } catch (error) {
    fixture.dispose();
    throw error;
  }
  return { state, dispatch, dispose: fixture.dispose };
}
