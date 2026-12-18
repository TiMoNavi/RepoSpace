---
name: archify-live
description: "Use the shared Archify live index from Codex or VS Code to inspect existing diagrams, create a source-tracked local user-flow diagram, review code changes affecting tracked flows, publish a clearly marked plan for an unimplemented idea, change visible views, and open the live dashboard. Always preserve and use the original Archify authoring skill for diagram creation."
---

# Archify Live

Use this skill when the user asks to create, read, show, hide, or continuously track diagrams in the Archify Live dashboard.

## Required authoring skill

The original Archify authoring skill is preserved beside this skill at `../archify/SKILL.md`, with its original `references/` directory. Invoke the `archify` skill when the host exposes it. Otherwise read that file and its relevant references before authoring. Keep its schemas, source-evidence rules, quality gates, and diagram types. The live MCP is a publishing and update service. It does not replace Archify's authoring judgment.

## Read an existing diagram

1. Call `archify_list_diagrams` to find the diagram ID, current `digest`, and whether it is a plan or a tracked flow.
2. Call `archify_diagram` for a compact summary. Request `detail: true` only when the user needs the full JSON or when a focused inspection requires it.
3. Call `archify_open_dashboard` when the user wants to see the interactive diagram. Do not publish another copy just to read a chart.

## Track an implemented user operation

1. Use the original Archify skill to author a `sequence` diagram. Read `references/repository-authoring.md` and inspect the relevant source. Follow its schema and `finalize` quality gate for the authored sequence candidate.
2. Create a tracking flow from the same evidence. It needs `id`, `title`, `description`, `sourceFiles`, `participants`, and `steps`. Put a `trace` on the step that enters source code. A trace has `file`, `function`, and optional `depth`. Use repository-relative paths and directly bound function names. Do not claim runtime branches, asynchronous behavior, or calls that static source inspection cannot establish.
3. Call `archify_track_user_flow` with a stable lowercase hyphenated `id` and that flow configuration. The service derives the tracked sequence from its shared TypeScript facts and validates it with the Archify sequence renderer. If the ID already exists, first list diagrams and pass its current `digest` as `expectedDigest`. A conflict means another window updated it, so re-read before retrying.
4. Call `archify_open_dashboard` with `view: "custom:<id>"` to show it. Explain that this is a static call trace when that distinction matters.

The live index updates a tracked diagram only when one of its traced files or a relevant import-resolution fact changes. It uses the shared code graph, so it does not re-read or re-parse every source file for every diagram. Tracked diagrams do not call a model when code changes.

## Review semantic changes without trusting guesses

When the user asks to review a tracked business flow, or code written in the current task has affected a tracked flow, call `archify_pending_reviews`. The watcher records deterministic file, function, import, and source-digest changes. Read only the affected source needed to assess the flow, and use the original Archify authoring rules to check any proposed update against code evidence.

Treat model analysis as a proposal. Keep uncertain or runtime-only behavior marked unknown. Do not rewrite the saved flow or clear its pending state just because a model predicts that a feature was added, removed, or changed. Present the evidence and proposed diagram changes to the user. A newer change invalidates any earlier review.

The confirmation action is deliberately unavailable as an MCP tool. Open `archify_open_dashboard` with `view: "reviews"` and ask the user to review the source evidence and click the confirmation button themselves. The dashboard binds that click to the latest change ID and diagram digest. If newer code arrives first, the stale confirmation is rejected.

The watcher cannot start or call a Codex conversation. It records pending reviews without spending model tokens. The host AI can inspect the compact change record when the user asks for a review or during the coding task that produced the change.

## New functional modules

`archify_status` includes `featureCoverage.unclassifiedModules`. These are deterministic directory groups that do not match the explicit feature path rules, and the architecture view labels them `待归类`. `archify_recent_changes` returns a compact persistent history of changed paths, functions, imports, and source digests. Do not silently assign business meaning. When the user asks to classify modules, inspect only the candidate modules and their relevant imports, propose a label with file and function evidence, then get user approval before editing the configured flow file's `features` paths. The status response includes `flowFile`; saving a confirmed rule causes the existing watcher to refresh the architecture view without a model request.

## Publish an ideal blueprint (`mode: "plan"`) and compare with live code

1. Use the original Archify skill to author the appropriate native diagram from the user's ideal blueprint or unimplemented idea. Do not present planned steps or components as facts found in source code.
2. Optionally attach implementation target hints via `bindings` (mapping component/node/participant IDs or labels to `{ paths: ["src/..."], functions: ["..."] }`) when calling `archify_publish_diagram` with `mode: "plan"`. If updating an existing diagram, list diagrams and pass the current digest as `expectedDigest`.
3. Keep it separate from source-tracked views. The dashboard marks it `规划 · 尚未实现`, and source updates do not rewrite the plan.
4. When discussing architecture progress or drift against the user's ideal blueprint, call `archify_compare_blueprint` (with optional `id`). It deterministically compares the pinned blueprint against the live `CodeGraph` to report `implemented`, `partial`, and `planned` components, `verified` vs `missing-link` connections, and `unplannedModules`.

## Synchronize per AI conversation turn

To align multi-diagram updates and replay history with each AI conversation turn instead of fragmented file saves:
- Before editing multiple files in a coding turn, call `archify_begin_turn` with `windowId`, `agent`, and a brief `summary` of what this turn is doing. The backend buffers file-watcher notifications while the turn is active.
- After finishing code edits in the turn, call `archify_end_turn` with the returned `turnId` (and updated `summary`). All affected built-in views (3D dependency graph, functional architecture, file tree, local sequence) and impacted tracked flows will update together in one atomic pass and record a single turn-annotated history milestone.
- If a turn already finished editing files without `archify_begin_turn` (or when `syncMode` is `'turn'`), call `archify_commit_turn` to flush buffered edits with turn metadata in one step.
- Use `archify_history` to inspect full project evolution from `#0 初始基线` through every recorded turn.

## Change the dashboard

- Use `archify_set_views` to select continuously updated built-in diagrams.
- Use `archify_set_diagram_visibility` to show or hide a separately authored chart. Hiding preserves the saved diagram.
- Use `archify_open_dashboard` with `view: "history"` to inspect chart history. History entries show structural additions, removals, and modifications and link to interactive before/after snapshots. History is read-only and does not restore files or overwrite the current chart.
- Use `archify_status` to inspect the shared watcher, recent incremental work, and model-call counter.
- Use `archify_search` to find already indexed functions or imports before reading broader context.

## Multiple AI windows and model use

All MCP clients and VS Code windows using the same project root, port, and output directory share one local watcher and its serialized update queue. File events are debounced and have a maximum wait so continuous edits still make progress. Creating a diagram requires the host AI to use Archify authoring and therefore may use the AI provider's normal tokens. File watching, parsing, graph updates, renderer validation, and diagram refresh are deterministic and make zero model calls.

The index observes saved files. Unsaved editor buffers and AI conversation text are not source facts. A proposed feature belongs in a plan until code is written.
