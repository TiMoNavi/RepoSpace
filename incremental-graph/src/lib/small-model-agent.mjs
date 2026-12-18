// Small-model agent runtime for RepoSpace (stages 03/04).
//
// A 1–3B local model (e.g. Ollama qwen2.5:1.5b) fails on long evidence, free-form prompts and
// multi-step requests. This runtime turns a request into a bounded pipeline:
//   1. deterministic routing + evidence assembly (static diagnostics, cached AI understanding,
//      optional entry-file reading evidence, explicit "citable paths" whitelist);
//   2. schema-constrained generation (Ollama structured outputs / JSON mode);
//   3. strict validation against the evidence (citations and files must exist);
//   4. at most `maxRepair` repair turns that feed the exact errors back to the model.
// Every step is recorded so the evaluation script can compare it against a naive single-shot prompt.
import { spawn } from 'node:child_process';
import { AI_SYSTEM_PROMPT, buildModulePrompt, validateModuleResult } from './ai-understanding.mjs';
import { explainArchitecture } from './archify-explainer.mjs';
import { buildEntryQuestion } from './remediation-task.mjs';

export const AGENT_TASK_KINDS = ['classify', 'question', 'plan'];

export const AGENT_SYSTEM_PROMPTS = {
  classify: [
    '你是代码架构分析助手。阅读一个模块的静态事实，只输出一个 JSON 对象，不要输出解释或 Markdown。',
    '字段：domain（2~8 个中文字的功能域，简短名词，不含斜杠/路径/下划线）；title（不超过 16 字的模块标题）；explanation（20~80 字中文职责说明，不要编造未出现的能力）；keyFunctions（从给定函数名中选最多 4 个，必须与给定函数名完全一致）。',
    '示例：{"domain":"计费核心","title":"订单计费","explanation":"负责订单金额计算与优惠券核销，向上层提供计费能力。","keyFunctions":["calculateTotal","applyCoupon"]}',
  ].join('\n'),
  question: [
    '你是严谨的代码架构助手。只根据给定证据回答问题，只输出一个 JSON 对象，不要输出 Markdown 或解释文字。',
    '字段：answer（40~120 字的中文结论，直接回答问题）；citations（1~3 条证据引用，path 必须从“可引用路径”中原样选择，不要编造路径；line 是可选的行号数字）；confidence（只能是 high、medium、low 之一）。',
    '示例：{"answer":"增量索引按文件哈希判断变化，仅重算受影响模块。","citations":[{"path":"src/lib/incremental-index.mjs"}],"confidence":"high"}',
  ].join('\n'),
  plan: [
    '你是严谨的代码架构助手。只根据给定证据制定小步可执行的计划，只输出一个 JSON 对象，不要输出 Markdown。',
    '字段：summary（不超过 40 字的目标总结）；steps（2~4 项，每项含 title 不超过 12 字、detail 不超过 50 字、files 数组：优先使用“可引用路径”中的已有文件，如需新建文件，路径必须位于已有模块目录下）；risks（0~2 条风险）。',
    '已有文件必须逐字来自“可引用路径”，不要编造已有文件或函数。',
    '示例：{"summary":"拆分索引更新管线","steps":[{"title":"抽取变更检测","detail":"把文件哈希比较抽成独立函数。","files":["src/lib/incremental-index.mjs"]}],"risks":["需同步更新测试"]}',
  ].join('\n'),
};

/** JSON Schemas passed to Ollama `format` for constrained decoding. Kept flat for small models. */
export const OUTPUT_SCHEMAS = {
  classify: {
    type: 'object',
    properties: {
      domain: { type: 'string' },
      title: { type: 'string' },
      explanation: { type: 'string' },
      keyFunctions: { type: 'array', items: { type: 'string' } },
    },
    required: ['domain', 'title', 'explanation', 'keyFunctions'],
  },
  question: {
    type: 'object',
    properties: {
      answer: { type: 'string' },
      citations: {
        type: 'array',
        items: {
          type: 'object',
          properties: { path: { type: 'string' }, line: { type: 'integer' } },
          required: ['path'],
        },
      },
      confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    },
    required: ['answer', 'citations', 'confidence'],
  },
  plan: {
    type: 'object',
    properties: {
      summary: { type: 'string' },
      steps: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            detail: { type: 'string' },
            files: { type: 'array', items: { type: 'string' } },
          },
          required: ['title', 'detail', 'files'],
        },
      },
      risks: { type: 'array', items: { type: 'string' } },
    },
    required: ['summary', 'steps', 'risks'],
  },
};

// ---------------------------------------------------------------------------------------------
// Model clients
// ---------------------------------------------------------------------------------------------

function parseModelJson(text) {
  const raw = String(text ?? '').trim();
  if (!raw) throw new Error('模型返回为空');
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  const candidates = [raw, fenced?.[1], start >= 0 && end > start ? raw.slice(start, end + 1) : null].filter(Boolean);
  for (const candidate of candidates) {
    try {
      const value = JSON.parse(candidate);
      if (value && typeof value === 'object' && !Array.isArray(value)) return value;
    } catch { /* try next shape */ }
  }
  throw new Error('模型返回不是有效 JSON');
}

export function createOllamaClient({
  endpoint = process.env.ARCHIFY_AI_ENDPOINT || 'http://127.0.0.1:11434',
  model = 'qwen2.5:1.5b',
  timeoutMs = 120_000,
  temperature = 0,
  numCtx = 8192,
  numPredict = 640,
} = {}) {
  const base = endpoint.replace(/\/+$/, '');
  const request = async (system, user, schema, structured) => {
    const body = {
      model,
      stream: false,
      format: structured ? schema : 'json',
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      options: { temperature, num_ctx: numCtx, num_predict: numPredict },
    };
    const response = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await response.text();
    let payload = null;
    try { payload = JSON.parse(text); } catch { /* handled below */ }
    return { response, payload };
  };
  return {
    provider: 'ollama',
    model,
    async chat({ system, user, schema }) {
      let { response, payload } = await request(system, user, schema, true);
      // Older Ollama builds reject JSON-schema `format`; fall back to plain JSON mode once.
      if (response.status === 400 && schema) ({ response, payload } = await request(system, user, schema, false));
      if (!response.ok) throw new Error(payload?.error || `Ollama HTTP ${response.status}`);
      const content = payload?.message?.content;
      if (typeof content !== 'string' || !content.trim()) throw new Error('Ollama 返回为空');
      return {
        raw: content,
        promptBytes: system.length + user.length,
        stats: { promptEvalCount: payload.prompt_eval_count ?? null, evalCount: payload.eval_count ?? null },
      };
    },
  };
}

export function createCommandClient({ command, timeoutMs = 60_000, cwd = process.cwd() } = {}) {
  if (!command) throw new Error('command is required');
  return {
    provider: 'command',
    model: 'command',
    chat({ system, user, schema }) {
      return new Promise((resolve, reject) => {
        const parts = String(command).trim().split(/\s+/);
        const child = spawn(parts[0], parts.slice(1), { cwd, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
        let stdout = '';
        let stderr = '';
        let settled = false;
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          try { child.kill('SIGKILL'); } catch { /* ignore */ }
          reject(new Error(`小模型命令超时（${timeoutMs} ms）`));
        }, timeoutMs);
        child.once('error', error => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          reject(new Error(`无法启动小模型命令：${error.message}`));
        });
        child.stdout.on('data', chunk => { if (stdout.length < 2_000_000) stdout += chunk.toString(); });
        child.stderr.on('data', chunk => { if (stderr.length < 20_000) stderr += chunk.toString(); });
        child.once('close', code => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (code !== 0) {
            reject(new Error(`小模型命令退出码 ${code}${stderr.trim() ? '：' + stderr.trim().slice(0, 300) : ''}`));
            return;
          }
          try {
            const payload = JSON.parse(stdout);
            const raw = typeof payload === 'string'
              ? payload
              : payload?.content ?? payload?.raw ?? payload?.message?.content
                ?? (Array.isArray(payload?.results) ? payload.results[0]?.content : null)
                ?? (payload && typeof payload === 'object' ? JSON.stringify(payload) : null);
            if (typeof raw !== 'string' || !raw.trim()) throw new Error('小模型命令未返回内容');
            resolve({ raw, promptBytes: system.length + user.length, stats: payload?.stats || null });
          } catch (error) {
            reject(error);
          }
        });
        child.stdin.end(JSON.stringify({ version: 1, system, prompt: user, schema }));
      });
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Deterministic routing + evidence assembly
// ---------------------------------------------------------------------------------------------

export function routeTask(request = '', { kind = null } = {}) {
  if (AGENT_TASK_KINDS.includes(kind)) return kind;
  const text = String(request || '');
  if (/归类|分类|功能域|\bdomain\b/i.test(text)) return 'classify';
  if (/计划|步骤|方案|重构|修复|迁移|拆分|合并|plan/i.test(text)) return 'plan';
  return 'question';
}

function cleanLine(value, max) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function cleanPath(value) {
  return String(value ?? '').trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
}

const moduleIdOf = file => {
  const parts = String(file).split('/');
  return parts.length > 1 ? parts.slice(0, -1).slice(0, 2).join('/') : '(root)';
};

function moduleFilesOf(graph, moduleId) {
  const out = [];
  for (const [file, fact] of graph.files) {
    if (moduleIdOf(file) === moduleId) out.push({ file, fact });
  }
  out.sort((a, b) => (b.fact.loc - a.fact.loc) || a.file.localeCompare(b.file));
  return out;
}

function moduleNeighbors(graph) {
  const outgoing = new Map();
  const incoming = new Map();
  for (const key of graph.edges.keys()) {
    const [from, to] = key.split('\0');
    if (!outgoing.has(from)) outgoing.set(from, []);
    if (!incoming.has(to)) incoming.set(to, []);
    outgoing.get(from).push(to);
    incoming.get(to).push(from);
  }
  for (const list of outgoing.values()) list.sort();
  for (const list of incoming.values()) list.sort();
  return { outgoing, incoming };
}

function moduleFunctions(files) {
  return files.flatMap(({ fact }) => (fact.functions || []).map(fn => fn.name).filter(name => name && !/^<.*>$/.test(name)));
}

function candidatePaths(graph, entry, limit = 44) {
  const picked = [];
  const add = file => { if (file && graph.files.has(file) && !picked.includes(file)) picked.push(file); };
  if (entry) add(entry);
  const byModule = new Map();
  for (const file of graph.files.keys()) {
    if (/\.d\.[cm]?ts$/.test(file)) continue;
    const mod = moduleIdOf(file);
    if (!byModule.has(mod)) byModule.set(mod, []);
    byModule.get(mod).push({ file, loc: graph.files.get(file)?.loc || 0 });
  }
  const totals = [...byModule.entries()].map(([mod, list]) => [mod, list.reduce((sum, item) => sum + item.loc, 0), list]);
  totals.sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]));
  for (const [, , list] of totals) {
    list.sort((a, b) => (b.loc - a.loc) || a.file.localeCompare(b.file));
    for (const item of list.slice(0, 3)) add(item.file);
  }
  const rest = [...graph.files.keys()]
    .filter(file => !picked.includes(file) && !/\.d\.[cm]?ts$/.test(file))
    .sort((a, b) => ((graph.files.get(b)?.loc || 0) - (graph.files.get(a)?.loc || 0)) || a.localeCompare(b));
  for (const file of rest) {
    if (picked.length >= limit) break;
    add(file);
  }
  return picked.slice(0, limit);
}

function prepareClassify(index, request, options) {
  const graph = index.graph;
  const moduleId = String(options.module || '').trim() || (() => {
    // Fall back to the module named in the request, if any.
    const ids = [...graph.modules.keys()].sort();
    return ids.find(id => String(request || '').includes(id)) || null;
  })();
  if (!moduleId) throw new Error('classify 任务需要指定 module（例如 core/engine）');
  const files = moduleFilesOf(graph, moduleId);
  if (!files.length) throw new Error(`当前代码图中不存在模块：${moduleId}`);
  const prompt = buildModulePrompt(graph, moduleId, files, moduleNeighbors(graph), {
    projectRoot: options.projectRoot || index.root || index.projectRoot || '',
    maxExcerptChars: Number(options.maxExcerptChars) > 0 ? Number(options.maxExcerptChars) : 700,
  });
  const fns = moduleFunctions(files);
  return {
    kind: 'classify',
    system: AGENT_SYSTEM_PROMPTS.classify,
    prompt: prompt.length > 4200 ? prompt.slice(0, 4200) + '\n…（证据已截断）' : prompt,
    meta: { module: moduleId, files: files.length, moduleFns: fns },
    validate(raw) {
      const errors = [];
      let normalized = null;
      try {
        normalized = validateModuleResult(raw, fns);
      } catch (error) {
        return { ok: false, errors: [String(error?.message || error)], value: null };
      }
      if (normalized.explanation.length < 12) errors.push('explanation 过短，需要 20~80 字');
      const given = (Array.isArray(raw?.keyFunctions) ? raw.keyFunctions : [])
        .map(name => cleanLine(name, 80).replace(/\(\)$/, ''))
        .filter(Boolean);
      const unknown = given.filter(name => !fns.includes(name));
      if (unknown.length) errors.push(`keyFunctions 含不存在的函数：${unknown.slice(0, 4).join('、')}`);
      if (fns.length >= 2 && normalized.keyFunctions.length === 0) errors.push('keyFunctions 至少从给定函数名中选择 1 个');
      return { ok: errors.length === 0, errors, value: normalized };
    },
    checks(value) {
      if (!value) return [];
      return [
        { check: 'domain 非空且不含路径', ok: Boolean(value.domain) && !/[\/\\]/.test(value.domain) },
        { check: 'keyFunctions 均来自模块函数', ok: value.keyFunctions.every(name => fns.includes(name)) },
        { check: 'explanation 长度 12~200', ok: value.explanation.length >= 12 && value.explanation.length <= 200 },
      ];
    },
  };
}

async function prepareEvidenceTask(index, request, kind, options) {
  const graph = index.graph;
  const projectRoot = options.projectRoot || index.root || index.projectRoot || process.cwd();
  const goalText = cleanLine(options.question || options.goal || request, 300);
  if (!goalText) throw new Error(`${kind} 任务需要提供问题或目标`);
  let entry = options.entry ? cleanPath(options.entry) : null;
  if (entry && !graph.files.has(entry)) entry = null;
  if (!entry) {
    for (const file of graph.files.keys()) {
      if (file.length > 8 && String(request || '').includes(file)) { entry = file; break; }
    }
  }
  const allowed = candidatePaths(graph, entry, 44);
  const allowedPaths = new Set(allowed);
  const sections = [];

  // 1) deterministic Archify static diagnostics (0 tokens)
  if (options.includeExplain !== false) {
    try {
      const explain = await explainArchitecture({ graph });
      const lines = [];
      const one = cleanLine(explain.repoOneLiner || explain.oneLiner, 160);
      if (one) lines.push(one);
      const mods = [...(explain.modules || [])].sort((a, b) => ((b.loc || 0) - (a.loc || 0)) || String(a.id).localeCompare(String(b.id))).slice(0, 4);
      for (const mod of mods) {
        lines.push(`- ${mod.id}（${mod.role || '模块'}，${mod.files ?? '?'} 文件/${mod.loc ?? '?'} 行）${cleanLine(mod.oneLiner || mod.summary || '', 60)}`);
      }
      if (lines.length) sections.push('## 静态诊断（本地 AST，确定性）\n' + lines.join('\n').slice(0, 520));
    } catch { /* static diagnostics are optional evidence */ }
  }

  // 2) cached AI understanding records
  let records = options.records;
  if (!records) {
    try { records = index.ai?.view?.()?.modules || {}; } catch { records = {}; }
  }
  const recList = Object.values(records || {}).filter(record => record && record.id);
  if (recList.length) {
    const rows = recList
      .sort((a, b) => String(a.id).localeCompare(String(b.id)))
      .slice(0, 12)
      .map(record => `- ${record.id}：${[record.domain, record.title].filter(Boolean).join(' / ')}${record.explanation ? ' — ' + cleanLine(record.explanation, 64) : ''}`);
    sections.push('## 模块功能理解（缓存）\n' + rows.join('\n').slice(0, 760));
  }

  // 3) entry reading evidence (callers, callees, functions, bounded snippet)
  if (entry) {
    try {
      const evidence = buildEntryQuestion({ entry, symbol: options.symbol || null, projectRoot, graph });
      const lines = [`入口：${evidence.entry}（${evidence.loc || '?'} 行${evidence.symbol ? '，聚焦 ' + evidence.symbol : ''}）`];
      const fnRows = (evidence.functions || []).slice(0, 6).map(fn => {
        const called = [...new Set((fn.calls || []).map(call => call?.name).filter(name => name && name !== fn.name))].slice(0, 4);
        return `${fn.name}():${fn.line}${called.length ? '（调用 ' + called.join('、') + '）' : ''}`;
      });
      if (fnRows.length) lines.push('函数：' + fnRows.join('；'));
      const callers = (evidence.callers || []).slice(0, 6);
      const callees = (evidence.callees || []).slice(0, 6);
      if (callers.length) lines.push('调用方：' + callers.join('、'));
      if (callees.length) lines.push('依赖：' + callees.join('、'));
      for (const file of [...callers, ...callees]) {
        if (allowedPaths.has(file)) continue;
        if (allowedPaths.size >= 56) break;
        allowedPaths.add(file);
        allowed.push(file);
      }
      // Neighbour function index: lets the model name functions in callers/callees it cannot see.
      const neighbourFiles = [...new Set([...callers, ...callees])].filter(file => file !== entry && graph.files.has(file));
      const neighbourRows = neighbourFiles.slice(0, 6).map(file => {
        const fact = graph.files.get(file);
        const names = (fact?.functions || [])
          .filter(fn => fn.nesting === 0 && fn.name && !/^<.*>$/.test(fn.name))
          .map(fn => `${fn.name}()`)
          .slice(0, 4);
        return names.length ? `${file}：${names.join('、')}` : file;
      });
      if (neighbourRows.length) lines.push('相邻文件：' + neighbourRows.join('；'));
      const excerpt = evidence.snippet?.excerpt || '';
      if (excerpt) lines.push('节选：\n' + excerpt.split('\n').slice(0, 16).join('\n'));
      sections.push('## 入口阅读证据\n' + lines.join('\n').slice(0, 1500));
    } catch { /* entry evidence is optional */ }
  }

  sections.push('## 可引用路径（引用必须逐字来自这里）\n' + allowed.join('\n'));
  const prompt = `${kind === 'plan' ? '目标' : '问题'}：${goalText}\n\n${sections.join('\n\n')}`;
  const lineCounts = new Map();
  for (const file of allowedPaths) {
    const fact = graph.files.get(file);
    if (fact?.loc) lineCounts.set(file, fact.loc);
  }
  const shared = {
    kind,
    system: AGENT_SYSTEM_PROMPTS[kind],
    prompt: prompt.length > 5200 ? prompt.slice(0, 5200) + '\n…（证据已截断）' : prompt,
    allowedPaths: [...allowedPaths],
    meta: { entry, allowedPaths: allowed.length, modules: graph.modules.size },
  };
  // Plans may propose new files, but only inside module directories that already exist in the evidence.
  const modulePrefixes = new Set([...allowedPaths, ...allowed].map(file => moduleIdOf(file)).filter(id => id && id !== '(root)'));
  const planFileAllowed = file => allowedPaths.has(file)
    || (/^[A-Za-z0-9_][A-Za-z0-9_.\-/]*\.(?:ts|tsx|js|jsx|mjs|cjs|vue|kt|py|go|java|rs|json|md)$/.test(file)
      && !file.includes('..')
      && [...modulePrefixes].some(prefix => file.startsWith(prefix + '/')));

  if (kind === 'question') {
    return {
      ...shared,
      validate(raw) {
        const errors = [];
        const answer = cleanLine(raw?.answer, 300).replace(/`/g, '');
        if (answer.length < 12) errors.push('answer 过短（至少 20 字）');
        const confidence = ['high', 'medium', 'low'].includes(raw?.confidence) ? raw.confidence : 'medium';
        const rawCitations = Array.isArray(raw?.citations) ? raw.citations : [];
        if (!rawCitations.length) errors.push('缺少 citations 证据引用');
        const citations = [];
        for (const item of rawCitations.slice(0, 4)) {
          const file = cleanPath(item?.path);
          if (!file || !allowedPaths.has(file)) {
            errors.push(`引用路径不在可引用路径中：${cleanLine(item?.path, 60) || '（空）'}`);
            continue;
          }
          let line = Number.isInteger(item?.line) && item.line > 0 ? item.line : null;
          if (line != null) {
            const count = lineCounts.get(file);
            if (count && line > count) line = null;
          }
          if (!citations.some(c => c.path === file)) citations.push({ path: file, ...(line != null ? { line } : {}) });
        }
        if (!citations.length && rawCitations.length) errors.push('没有有效的证据引用');
        const value = { answer, citations: citations.slice(0, 3), confidence };
        return { ok: errors.length === 0, errors, value };
      },
      checks(value) {
        if (!value) return [];
        return [
          { check: 'citations 非空且全部来自证据', ok: value.citations.length > 0 && value.citations.every(c => allowedPaths.has(c.path)) },
          { check: 'answer 长度 12~300', ok: value.answer.length >= 12 && value.answer.length <= 300 },
          { check: 'confidence 合法', ok: ['high', 'medium', 'low'].includes(value.confidence) },
        ];
      },
    };
  }
  return {
    ...shared,
    validate(raw) {
      const errors = [];
      const summary = cleanLine(raw?.summary, 120);
      if (summary.length < 6) errors.push('summary 过短');
      const rawSteps = Array.isArray(raw?.steps) ? raw.steps : [];
      if (rawSteps.length < 2 || rawSteps.length > 4) errors.push('steps 需要 2~4 步');
      const steps = [];
      rawSteps.slice(0, 5).forEach((step, stepIndex) => {
        const title = cleanLine(step?.title, 30);
        const detail = cleanLine(step?.detail, 160);
        if (!title) errors.push(`第 ${stepIndex + 1} 步缺少 title`);
        if (!detail) errors.push(`第 ${stepIndex + 1} 步缺少 detail`);
        const given = [...new Set((Array.isArray(step?.files) ? step.files : []).map(cleanPath).filter(Boolean))];
        const invalid = given.filter(file => !planFileAllowed(file));
        if (invalid.length) errors.push(`第 ${stepIndex + 1} 步引用了不在可引用路径中、也不在已有模块目录下的文件：${invalid.slice(0, 3).join('、')}`);
        const valid = given.filter(planFileAllowed);
        if (!valid.length) errors.push(`第 ${stepIndex + 1} 步至少需要 1 个已有文件或位于已有模块目录下的新文件`);
        steps.push({ title, detail, files: valid.slice(0, 4) });
      });
      const risks = (Array.isArray(raw?.risks) ? raw.risks : []).map(item => cleanLine(item, 80)).filter(Boolean).slice(0, 3);
      const value = { summary, steps: steps.slice(0, 4), risks };
      return { ok: errors.length === 0, errors, value };
    },
    checks(value) {
      if (!value) return [];
      return [
        { check: 'steps 数量 2~4', ok: value.steps.length >= 2 && value.steps.length <= 4 },
        { check: 'steps 文件均已存在或位于已有模块目录', ok: value.steps.every(step => step.files.length > 0 && step.files.every(planFileAllowed)) },
        { check: 'summary 非空', ok: Boolean(value.summary) },
      ];
    },
  };
}

/** Deterministic, model-free preparation step: returns prompts + validators for one task. */
export async function prepareAgentTask(index, request, options = {}) {
  if (!index?.graph?.files) throw new Error('index.graph is required');
  const kind = routeTask(request, options);
  if (kind === 'classify') return prepareClassify(index, request, options);
  return prepareEvidenceTask(index, request, kind, options);
}

/**
 * Runs one bounded small-model task: evidence → generation → validation → repair.
 * Never throws for model/format failures; inspect `ok` and `errors` instead.
 */
export async function runAgentTask(index, request, options = {}) {
  const started = performance.now();
  const prepared = await prepareAgentTask(index, request, options);
  const client = options.client || createOllamaClient({
    endpoint: options.endpoint,
    model: options.model,
    timeoutMs: options.timeoutMs,
    numCtx: options.numCtx,
  });
  const maxRepair = Number.isInteger(options.maxRepair) ? Math.max(0, options.maxRepair) : 1;
  const attempts = [];
  const usage = { calls: 0, repairCalls: 0, promptBytes: 0 };
  let prompt = prepared.prompt;
  let value = null;
  let ok = false;
  let lastErrors = [];
  const limit = 1 + maxRepair;
  for (let attempt = 0; attempt < limit; attempt += 1) {
    const attemptStart = performance.now();
    let rawText = null;
    let promptBytes = 0;
    let verdict = { ok: false, errors: [], value: null };
    try {
      const response = await client.chat({ system: prepared.system, user: prompt, schema: OUTPUT_SCHEMAS[prepared.kind], kind: prepared.kind });
      usage.calls += 1;
      if (attempt > 0) usage.repairCalls += 1;
      rawText = response.raw;
      promptBytes = Number(response.promptBytes) > 0 ? Number(response.promptBytes) : prepared.system.length + prompt.length;
      usage.promptBytes += promptBytes;
      let parsed = null;
      try {
        parsed = parseModelJson(rawText);
      } catch (error) {
        verdict = { ok: false, errors: [String(error?.message || error)], value: null };
      }
      if (parsed) verdict = prepared.validate(parsed);
    } catch (error) {
      usage.calls += 1;
      if (attempt > 0) usage.repairCalls += 1;
      verdict = { ok: false, errors: [`调用失败：${String(error?.message || error).slice(0, 160)}`], value: null };
    }
    attempts.push({
      index: attempt + 1,
      ok: verdict.ok,
      errors: verdict.errors,
      promptChars: prompt.length,
      promptBytes,
      rawPreview: rawText == null ? null : String(rawText).replace(/\s+/g, ' ').slice(0, 180),
      elapsedMs: Math.round(performance.now() - attemptStart),
    });
    if (verdict.ok) {
      ok = true;
      value = verdict.value;
      break;
    }
    lastErrors = verdict.errors;
    if (attempt + 1 < limit) {
      prompt = [
        prepared.prompt,
        '',
        `上一次输出：${String(rawText ?? '').replace(/\s+/g, ' ').slice(0, 300)}`,
        '存在的问题：',
        ...verdict.errors.slice(0, 4).map(error => `- ${error}`),
        '请修正以上问题，只输出一个完整的 JSON 对象，不要输出任何其他文字。',
      ].join('\n');
    }
  }
  return {
    ok,
    kind: prepared.kind,
    request: String(request || ''),
    meta: prepared.meta || {},
    result: ok ? value : null,
    errors: ok ? [] : lastErrors,
    attempts,
    usage,
    verification: { grounded: ok, checks: ok ? prepared.checks(value) : [] },
    model: { provider: client.provider || null, model: client.model || null },
    elapsedMs: Math.round(performance.now() - started),
  };
}

export { AI_SYSTEM_PROMPT };
