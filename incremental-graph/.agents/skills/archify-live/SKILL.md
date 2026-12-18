---
name: archify-live
description: "Use the shared RepoSpace / Archify live workbench from Codex, Claude Code, or VS Code: author ideal blueprints (mode=plan) and one-page Explainers with the original Archify skill, propose plan updates for local user approval, monitor drift alerts (red/light_red), subscribe to watched logic, and inspect incremental multi-view code graphs."
---

# Archify Live (RepoSpace Workbench)

Use this skill whenever the user wants to understand, plan, explain, track, or guard repository architecture in RepoSpace.

## 1. Always keep original Archify authoring for semantic diagrams & Explainers

The original Archify authoring skill is preserved beside this skill at `../archify/SKILL.md` (with `../archify/references/`).
- **Ideal architecture & native diagrams**: Use `../archify/SKILL.md` to turn the user's natural-language goal into a validated Archify JSON (`architecture`, `sequence`, `workflow`, `dataflow`, `erd`, `class`, `tree`, etc.).
- **One-page Explainer ("一句话结论 + 交互图解释架构")**: Read `../archify/references/explainer-authoring.md`, write a concise `.archify.md` draft leading with the one-sentence conclusion and structured panels, and publish it directly to the workbench via `archify_publish_explainer`.
- **0-token structural orientation**: Call `archify_explain_architecture` (optional `target`) to get deterministic Archify static diagnostics (cycles, coupling, hotspots) and a baseline structural summary before spending tokens reading many files.

## 2. Workspace contract (`.repospace/`) & Branch specs

- Call `archify_workspace_info` to read the current Git branch, `.repospace/branches/<branch>.md` (or any `.md` dropped in `.repospace/`), feature lines, and architectural rules (`forbidden`, `layers`).
- Record significant architecture analysis steps and findings via `archify_record_agent_step` (persisted to `.repospace/.local/agent-runs/`).

## 3. Ideal blueprint lifecycle (`mode: "plan"` + proposal approval)

1. **Initial ideal blueprint (`v1`)**: Author the ideal architecture using `../archify/SKILL.md`, attach `bindings` (`{ paths, functions }`), and call `archify_publish_diagram(id, diagram, mode: "plan", bindings)`. It is saved to `.repospace/branches/<branch>/plans/<id>.json` and pinned in history.
2. **Updating an existing ideal blueprint**: Never silently overwrite an existing `plan`. Call `archify_propose_plan_update` (or `archify_publish_diagram` with `expectedDigest` + `reason`). The backend computes an Archify `architecture-delta` diff and creates a `pending_approval` proposal. Ask the user to confirm or reject it in the local `/reviews` dashboard (`archify_open_dashboard(view: "reviews")`).

## 4. Continuous drift alerts (`red` vs `light_red`)

- Every turn (`archify_status`, `archify_begin_turn`, `archify_end_turn`, `archify_commit_turn`) and `archify_get_alerts` automatically returns active **un-deferred** drift alerts (`status: "alert"`, deep red across all views).
- Address active `driftAlerts` proactively or discuss with the user whether to fix the code or propose an ideal blueprint update.
- If the user defers a drift in the dashboard, it becomes `deferred` (`light_red`) and stops appearing in `driftAlerts`—do not repeatedly nag about deferred items.

## 5. Focused logic subscriptions (Watchlist) & tracked flows

- When the user wants ongoing tracking of a specific module, file set, or function until revoked, call `archify_watch_logic` (or `archify_track_user_flow` for a sequence trace).
- Watched items are automatically evaluated on every change (including 1-hop callers/callees) and injected into `activeWatches` on subsequent turns.
- When the user no longer needs to track a logic item or custom diagram, revoke it cleanly with `archify_unwatch_logic` or `archify_delete_diagram`.

## 6. Recursive scoped incremental updates (Skill + Scope + Patch)

When code changes introduce new modules or alter boundaries, **do NOT rescan the entire repository or rewrite full diagram JSON**:
1. Call `archify_incremental_scope` to inspect ONLY `unclassifiedModules`, `changedModules`, their 1-hop callers/callees, and the impacted slice of existing diagrams.
2. **L1 (Module classification)**: For each unclassified new module, call `archify_classify_module(path, label, domain, summary)` once. It persists to `.repospace/branches/<branch>/features.json` and immediately updates all views.
3. **L2 (Scoped diagram patch)**: Only if module boundaries or cross-module dependencies changed, call `archify_patch_diagram(id, expectedDigest, { upsertComponents, upsertConnections, upsertBindings, reason })` to patch ONLY the affected neighborhood. If the target is a `mode: "plan"` blueprint, it automatically creates a user-approval proposal with a Visual Architecture Delta.
4. **Stop recursion** if the change is purely internal to an already-classified module (0 extra AI calls needed).

## 7. Turn synchronization & workbench slots

- In `hybrid` / `turn` mode, wrap multi-file edits with `archify_begin_turn` / `archify_end_turn` (or `archify_commit_turn`), or configure the host's hooks to POST to `/api/hooks/turn`.
- Use `archify_workbench_slots` to inspect, place, freeze (pinning history snapshots against eviction), or unfreeze multi-panel views on the PICO/Web desk.
