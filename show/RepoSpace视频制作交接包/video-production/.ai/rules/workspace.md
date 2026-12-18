# workspace.md — 目录、写入边界、git

## 目录约定（完整）

```text
/
├── AGENTS.md                # 入口规则（AI 只读）
├── CLAUDE.md -> AGENTS.md
├── README.md                # 给人看的总览
├── package.json             # Node 依赖 + pnpm scripts
├── pnpm-workspace.yaml      # pnpm allowBuilds（esbuild）
├── requirements.txt         # Python 依赖（.venv）
├── plan/                    # 规划（入口 + 索引 + 章节 + 状态）
├── src/                     # 管线源码
│   ├── pipeline/            #   解析/时间轴/字幕/合成/混音/质检
│   ├── tts/                 #   TTS（Python provider + 共享逻辑）
│   ├── styles/              #   风格主题 + 自动场景模板
│   ├── templates/           #   新项目模板
│   ├── fonts/               #   字体子集化工具
│   └── audio/               #   BGM 合成工具（可选）
├── scripts/                 # 命令入口（video:* / setup / doctor）
├── tests/                   # Node 内置测试
├── docs/                    # 用户与维护者文档
├── projects/                # 每个视频一个项目
├── assets/                  # 共享素材（bgm / fonts / brand / reference）
├── output/                  # 成片交付（git 忽略）
├── OLD/                     # 归档（AI 只读）
├── TEMP/                    # 临时产物（git 忽略）
├── vendor/                  # 第三方锁定副本（如有）
└── .ai/
    ├── rules/               # 分模块规则
    ├── skills/              # 自研 + 上游 vendor 技能
    └── work-log/            # 会话记录
```

## 写入规则

1. **TEMP/**：AI 生成的临时/中间产物只放这里（脚本、抽帧、草稿场景、试验渲染）。文件名可随意，目录按任务分。可被用户随时清空。
2. **OLD/**：只读；要归档旧版本，先让用户确认后再复制到 `OLD/<日期>-<名称>/`（AI 不主动写；需要时请求用户）。本规则优先于便利性。
3. **生成物**：项目里的 `index.html`、`compositions/captions.html`、自动场景（列在 `compositions/.generated.json` 里）、`timing.json`、`captions.srt`、`assets/voice/`、`assets/audio/mix.*`、`assets/vendor/` 都由命令生成。要改结果就改源或代码，然后重跑；不要手改生成物。
4. **源文件**：`script.md`、`storyboard.md`、`brief.md`、`project.json`、手写场景 `compositions/<id>.html`（不在 `compositions/.generated.json` 里）可维护。
5. **output/**：成片等交付文件写在这里，不提交 git；文件名固定 `<slug>.mp4`、`<slug>.srt`、`cover.png`、`delivery.md`。
6. **不提交**：`node_modules/`、`.venv/`、`.hyperframes/`、`TEMP/`、`output/`、`.env*`、密钥、>20MB 的零散素材（项目必要的音频需评估后提交）。
7. **第三方**：`vendor/` 与 `.ai/skills/` 下带 `SOURCES.md` 登记的第三方内容只读；升级必须记录旧版本/新版本/commit 与原因。

## 命名

- 视频 slug：小写字母 + 数字 + 连字符，`^[a-z0-9][a-z0-9-]{1,47}$`；场景 id 一样规则（不能以数字开头）。例：`demo-idea-to-film`、`hook`、`anatomy-machine`。
- 文件：Markdown 中文名用于 docs 可以；代码、场景、项目一律 ASCII 文件名。
- ID：HTML 元素 id 全局唯一，场景内前缀（如 `hook-title`），场景根 id = 场景主机 id = timeline key。
- 提交：`feat|fix|docs|chore|refactor|test|build(scope): 摘要`，中文摘要，60 字内；正文写原因与验证命令。

## git 流程

1. 开始：`git status --short`、`git log --oneline -5`；若工作区脏，先判断来源，不要随手丢弃。
2. 小步提交：一个可描述的改动一个 commit；提交前用 `git diff --stat`、`git diff` 自检，避免把密钥、TEMP、output 带进去（`.gitignore` 已拦截大部分）。
3. 回滚：优先 `git revert <commit>`；未提交改动用 `git restore <file>` / `git checkout -- <file>`（先确认不要了）。**禁止** `git reset --hard`、`git clean -fdx`、强制推送、改写已提交历史。
4. 里程碑打 tag 可选（如 `v0.1.0`）。
5. 没有远端：提交只在本地；不主动 `git remote add` / `push`（用户要求时再做）。

## 环境搭建（如损坏）

```bash
pnpm install                 # Node 依赖
uv venv .venv && uv pip install --python .venv/bin/python -r requirements.txt
node_modules/.bin/hyperframes browser ensure
pnpm video:doctor
```

- pnpm 批准构建写在 `pnpm-workspace.yaml` 的 `allowBuilds`；不要用交互式 `pnpm approve-builds` 破坏可复现性。
- 若被 pnpm 的「ignored build scripts」阻断：检查 `pnpm-workspace.yaml` 中 `allowBuilds: {esbuild: true}` 是否保留。
