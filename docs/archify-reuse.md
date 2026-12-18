# Archify 复用核查 · 2026-12-17

> **2026-12-18 注记**：本文记录对 Archify 上游与公开 fork 的技术选型核查。早期用于单点验证的 `history-replay/` 脚本在验证完成后已退役，对应的跨轮增量索引、路径别名解析、按范围更新视图与蓝图对照现已正式实现在 [`incremental-graph/src/lib/`](../incremental-graph/src/lib/) 并由 `cd incremental-graph && npm test` 覆盖。整体现状见 [架构总览与模块完成度报告](architecture-and-status.md)。

**结论**　继续用当前 Archify 提取 TypeScript 事实、构建模块图。RepoSpace 负责跨轮缓存失效、按范围投影视图和计划版本。在本次抽查的默认分支近期提交中，未找到同时提供这三项能力、可直接替换回放层的实现。

## 先验证一个容易误判的场景

早期对照实验用 A → B → C 和独立的 D 建立基线，随后只改 A（现行实时增量回归可执行 `cd incremental-graph && npm test`）：

| 操作 | 实测现象 | 实现选择 |
| --- | --- | --- |
| 复用旧事实重新构图 | 仍显示 A → B。把旧图与新事实配对时，快照校验拒绝混用。 | 同一轮复用快照。文件改变后重新提取受影响的事实。 |
| 用 `include` 只采集 A | 仅得到 A 的文件记录，指向 C 的相对导入在这一份孤立采集中尚未解析。 | 用上一轮完整文件清单解析受支持的路径，替换 A 的出边。 |
| 局部替换后构图 | 与新一轮全量分析的模块、边和权重一致。 | 让各视图共享这一份图。限制投影视图的范围不需要再次解析源文件。 |
| 把 `../C/index` 改成 `../C` | 局部解析器报告 `resolution`，回退全量，结果与独立全量对照一致。 | 遇到超出局部解析范围的写法交给完整解析器。 |

基线为 [Archify 694919b](https://github.com/tt-a1i/archify/commit/694919b8b402137380e97b4f65f0f9ae244cf622)。用 Git blob ID 核对了 [分析入口](../incremental-graph/vendor/archify/modules/code-analysis/lib/analysis.mjs)、[TS 快照](../incremental-graph/vendor/archify/modules/code-analysis/extract/ts/snapshot-host.mjs)、[模块聚合](../incremental-graph/vendor/archify/modules/code-analysis/graphs/module.mjs)和[评估器](../incremental-graph/vendor/archify/modules/code-analysis/evaluate/index.mjs)，四个文件与该基线逐字节一致。上游路径比本仓库少一层 `archify/` 前缀。

## 候选提交和取舍

许可证栏链接到各提交当时的根目录文件。对外部 fork 仅做源码和变更范围核查，没有引入或运行其代码。

| 来源 | 许可证 | 证据与取舍 |
| --- | --- | --- |
| [上游 648d392](https://github.com/tt-a1i/archify/commit/648d3928f8821648562bfd3964077965405258f9) | [Apache-2.0](https://github.com/tt-a1i/archify/blob/648d3928f8821648562bfd3964077965405258f9/LICENSE) | TS 捕获内复用子目录索引。沿用已有优化，目录索引本身无法判断下一轮哪些文件改变。 |
| [上游 326849a](https://github.com/tt-a1i/archify/commit/326849a892366d1604050d91d700c345faa75673) | [Apache-2.0](https://github.com/tt-a1i/archify/blob/326849a892366d1604050d91d700c345faa75673/LICENSE) | 缓存评估用的源码摘要，减少重复生成模块 ID。沿用现有聚合器，跨轮的删除、重命名和配置变更另行处理。 |
| [d3f4au1t/archify b75c6ec](https://github.com/d3f4au1t/archify/commit/b75c6ec1a3b7f7074e9d15c8b6662167c313239b) | [Apache-2.0](https://github.com/d3f4au1t/archify/blob/b75c6ec1a3b7f7074e9d15c8b6662167c313239b/LICENSE) | [浏览器构建脚本](https://github.com/d3f4au1t/archify/blob/b75c6ec1a3b7f7074e9d15c8b6662167c313239b/archify/scripts/build-repository-explorer.py)先固定 Git 版本，再枚举目录并生成索引。可借鉴从目录到方法的层级浏览，未采用其静态导出流程来做编辑事件订阅。 |
| [TRoetz/archify 722c762](https://github.com/TRoetz/archify/commit/722c7621386c7277114a41b29cf6db659a2ce32e) | [Apache-2.0](https://github.com/TRoetz/archify/blob/722c7621386c7277114a41b29cf6db659a2ce32e/LICENSE) | 核对提交的文件清单，变动涉及文档、集成和更新提示，未修改代码分析模块。排除该提交。 |
| [enkogu/aesthetic-diagrams dc33cae](https://github.com/enkogu/aesthetic-diagrams/commit/dc33cae77241ea99fe907cc748a55e5775df8a4d) | [MIT](https://github.com/enkogu/aesthetic-diagrams/blob/dc33cae77241ea99fe907cc748a55e5775df8a4d/LICENSE) | 该提交主要改品牌、样式和模板，未提供更新协议。排除该提交。 |

## 检索边界与复查

上游提交搜索使用 `incremental`、`cache`、`snapshot`、`invalidation`、`multi-diagram`，每个词最多查 30 条。对 [GitHub 公开 fork](https://github.com/tt-a1i/archify/forks) 按星标、最近推送各取前 100 个，合并为 193 个仓库。每个默认分支查看最近 5 条提交标题，965 条记录去重后为 235 个提交。按增量、缓存、快照、多图、仓库浏览器等关键词及独有分支头筛选，再检查上表候选的实际差异。没有遍历所有 fork 的其他分支和更早历史。

已有 GitHub CLI 登录时，可以重跑以下只读查询。排序和数量会随时间变化，复核单个实现应使用上表固定提交。

```sh
for term in incremental cache snapshot invalidation multi-diagram; do
  gh api -X GET search/commits -f "q=repo:tt-a1i/archify $term" -F per_page=30 \
    --jq '.items[] | [.sha, (.commit.message | split("\n")[0])] | @tsv'
done
for order in STARGAZERS PUSHED_AT; do
  gh api graphql -f query="query { repository(owner: \"tt-a1i\", name: \"archify\") {
    forks(first: 100, orderBy: {field: $order, direction: DESC}) {
      nodes { nameWithOwner defaultBranchRef { target { ... on Commit {
        history(first: 5) { nodes { oid messageHeadline } }
      } } } }
    }
  } }" --jq '.data.repository.forks.nodes[] | .nameWithOwner as $repo | .defaultBranchRef.target.history.nodes[]? | [$repo,.oid,.messageHeadline] | @tsv'
done
```
