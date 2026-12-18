# plan/index.md — 章节索引

> 先读这个文件，再按任务读需要的章节；不要一次通读全部。
> 路径相对于工作区根目录 `/home/ma/Desktop/视频流制作`。

## 我要做什么？

| 任务 | 读这些 |
|---|---|
| 第一次进入工作区 | `AGENTS.md` → `plan/plan.md` → 本文件 → `.ai/rules/workspace.md` → `.ai/skills/video-production/SKILL.md` |
| 做一支新视频 | `.ai/skills/video-production/SKILL.md` → `plan/phases/phase-02-pipeline.md` → `.ai/rules/video-production.md` → 对应风格规则 |
| 写/改文案、配音 | `.ai/rules/tts-voice.md` → `projects/<slug>/script.md` → `docs/配音指南.md` |
| 写场景动画 | `.ai/skills/hyperframes/SKILL.md` → `.ai/skills/hyperframes/references/format.md` → `.ai/skills/hyperframes/references/motion.md` → `.ai/rules/styles.md` |
| 做等距技术插画 | `.ai/skills/anatomy/SKILL.md` → `.ai/rules/anatomy-in-video.md` → `.ai/skills/anatomy/references/kit.md` |
| 渲染/质检/交付 | `.ai/rules/video-production.md` → `.ai/rules/hyperframes-local.md` → `plan/phases/phase-04-qa-delivery.md` |
| 换音色/接商用 TTS | `.ai/rules/tts-voice.md` → `docs/配音指南.md` |
| 新增风格 | `.ai/rules/styles.md` → `src/styles/` → `tests/` |
| 理解架构与决策 | `plan/plan.md` §关键决策 → `docs/工作流总览.md` → `.ai/work-log/` |
| 回滚/恢复 | `.ai/rules/workspace.md` §git → `plan/agent-state.md` |
| 更新第三方 skill | `.ai/rules/workspace.md` → `.ai/skills/SOURCES.md` |

## 文件地图

```
AGENTS.md                  入口规则（只读）
README.md                  给人看的总览
plan/
  plan.md                  目标、成功标准、状态、决策
  index.md                 本文件：导航
  task-list.md             可勾选任务清单（状态）
  agent-state.md           当前进展 / 下一步 / 交接
  phases/                  分层章节（01 setup / 02 pipeline / 03 styles-demo / 04 qa）
.ai/
  rules/                   分模块规则
  skills/                  技能（自研 video-production + vendor：anatomy, hyperframes…）
  work-log/                每次会话记录
docs/                      用户文档（总览、操作手册、配音指南、风格指南、排错、许可）
src/                       管线源码
scripts/                   CLI 入口
tests/                     单元测试
projects/<slug>/           视频项目（源 + 生成物）
assets/                    共享素材
output/                    成片（git 忽略）
TEMP/                      临时产物（git 忽略）
OLD/                       归档（只读）
vendor/                    第三方锁定副本
```

## 更新规则

- `plan/plan.md`、`plan/index.md`、`plan/phases/*`：只在阶段里程碑或用户要求时改，提交信息说明原因。
- `plan/task-list.md`、`plan/agent-state.md`：每轮工作后更新。
- `.ai/work-log/`：每轮会话结束追加新文件，不改旧文件（只允许纠错式追加）。
- 章节章节化：新增大章节时新建 `phases/phase-NN-*.md` 并在 `plan.md`、本文件登记。
