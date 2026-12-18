import fs from 'node:fs';
import path from 'node:path';

function safeReadSnippet(projectRoot, relFile, startLine = 1, maxLines = 35) {
  if (!projectRoot || !relFile) return null;
  const root = path.resolve(projectRoot);
  const abs = path.resolve(root, relFile);
  if (abs !== root && !abs.startsWith(root + path.sep)) return null;
  try {
    const raw = fs.readFileSync(abs, 'utf8');
    const lines = raw.split(/\r\n|\r|\n/);
    const from = Math.max(1, Number(startLine) || 1);
    const to = Math.min(lines.length, from + maxLines - 1);
    return {
      file: relFile,
      startLine: from,
      endLine: to,
      totalLines: lines.length,
      excerpt: lines.slice(from - 1, to).map((text, idx) => `${from + idx}: ${text}`).join('\n'),
    };
  } catch {
    return null;
  }
}

function collectCallersAndCallees(file, graph) {
  const callers = new Set();
  const callees = new Set();
  if (graph?.links instanceof Map) {
    for (const edge of graph.links.get(file) || []) {
      if (edge?.to && edge.to !== file) callees.add(edge.to);
    }
    for (const [fromFile, links] of graph.links.entries()) {
      if (fromFile === file) continue;
      if ((links || []).some(e => e?.to === file)) callers.add(fromFile);
    }
  }
  return {
    callers: [...callers].sort(),
    callees: [...callees].sort(),
  };
}

export function buildDriftRemediationTask({ driftEntry, projectRoot, graph = null, branchSpec = null } = {}) {
  if (!driftEntry || typeof driftEntry !== 'object') {
    throw new Error('Drift entry is required');
  }
  const files = (driftEntry.affectedFiles || []).slice(0, 6);
  const codeEvidence = files.map(file => {
    const fact = graph?.files?.get?.(file) || null;
    const { callers, callees } = collectCallersAndCallees(file, graph);
    const snippet = safeReadSnippet(projectRoot, file, 1, 25);
    return {
      file,
      loc: fact?.loc || snippet?.totalLines || 0,
      imports: (fact?.imports || []).slice(0, 15).map(i => ({ specifier: i.specifier, line: i.line })),
      functions: (fact?.functions || []).slice(0, 15).map(f => ({ name: f.name, line: f.line, endLine: f.endLine })),
      callers,
      callees,
      ...(snippet ? { snippet } : {}),
    };
  });

  const acceptanceCriteria = [
    driftEntry.kind === 'forbidden-edge' || driftEntry.kind === 'unexpected-edge' || driftEntry.kind === 'layer-violation'
      ? `移除或通过合规中间层重构违规依赖：${driftEntry.from} -> ${driftEntry.to}`
      : `补齐理想架构要求的依赖或实现：${driftEntry.from || ''} -> ${driftEntry.to || ''}`,
    '如果该架构演进已获得用户认可，改为调用 archify_propose_plan_update 提交理想架构更新提案，并在本地 /reviews 页面由用户确认。',
    '修改后调用 archify_end_turn / archify_get_alerts 确认该偏离转为 resolved（全图红线消除）。',
  ];

  const task = {
    taskId: 'task-' + driftEntry.id,
    driftId: driftEntry.id,
    blueprintId: driftEntry.blueprintId,
    branch: driftEntry.branch || branchSpec?.branch || 'default',
    kind: driftEntry.kind,
    severity: driftEntry.severity,
    status: driftEntry.status,
    visualState: driftEntry.visualState,
    title: driftEntry.title,
    reason: driftEntry.reason,
    from: driftEntry.from,
    to: driftEntry.to,
    affectedModules: driftEntry.affectedModules || [],
    affectedFiles: driftEntry.affectedFiles || [],
    codeEvidence,
    acceptanceCriteria,
    generatedAt: new Date().toISOString(),
  };

  const lines = [
    `# 架构偏离修复任务：${task.title}`,
    '',
    `- **偏离 ID**: \`${task.driftId}\`（分支：\`${task.branch}\`，严重度：\`${task.severity}\`，状态：\`${task.status}\`）`,
    `- **问题说明**: ${task.reason}`,
    `- **受影响模块**: ${(task.affectedModules || []).map(m => '`' + m + '`').join(', ') || '无'}`,
    `- **受影响文件**: ${(task.affectedFiles || []).map(f => '`' + f + '`').join(', ') || '无'}`,
    '',
    '## 源码证据',
    ...codeEvidence.flatMap(ev => [
      `### \`${ev.file}\` (${ev.loc} 行)`,
      `- 上游调用方: ${ev.callers.map(c => '`' + c + '`').join(', ') || '无'}`,
      `- 下游依赖: ${ev.callees.map(c => '`' + c + '`').join(', ') || '无'}`,
      ...(ev.snippet ? ['```', ev.snippet.excerpt, '```'] : []),
      '',
    ]),
    '## 验收标准',
    ...acceptanceCriteria.map((c, i) => `${i + 1}. ${c}`),
  ];

  return {
    task,
    markdown: lines.join('\n') + '\n',
  };
}

export function buildEntryQuestion({ entry, symbol = null, projectRoot, graph = null } = {}) {
  const cleanEntry = String(entry || '').trim().replaceAll('\\', '/').replace(/^\.\//, '');
  if (!cleanEntry) throw new Error('entry file path is required');
  const fact = graph?.files?.get?.(cleanEntry) || null;
  const { callers, callees } = collectCallersAndCallees(cleanEntry, graph);
  const functions = (fact?.functions || []).map(fn => ({
    name: fn.name,
    line: fn.line,
    endLine: fn.endLine,
    complexity: fn.complexity,
    calls: (fn.calls || []).slice(0, 20),
  }));
  const matchedFn = symbol
    ? functions.find(fn => fn.name === symbol || fn.name.toLowerCase() === String(symbol).toLowerCase())
    : null;
  const startLine = matchedFn ? matchedFn.line : 1;
  const maxLines = matchedFn ? Math.min(60, Math.max(15, (matchedFn.endLine || matchedFn.line) - matchedFn.line + 5)) : 45;
  const snippet = safeReadSnippet(projectRoot, cleanEntry, startLine, maxLines);

  return {
    entry: cleanEntry,
    symbol: symbol || null,
    indexed: Boolean(fact),
    loc: fact?.loc || snippet?.totalLines || 0,
    language: fact?.language || (cleanEntry.endsWith('.kt') || cleanEntry.endsWith('.kts') ? 'kotlin' : 'ts'),
    imports: (fact?.imports || []).map(i => ({ specifier: i.specifier, line: i.line, kind: i.kind })),
    callers,
    callees,
    functions,
    ...(matchedFn ? { focusedFunction: matchedFn } : {}),
    ...(snippet ? { snippet } : {}),
  };
}
