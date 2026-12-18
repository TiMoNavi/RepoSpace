# RepoSpace 自带的理想架构（演示用）

目标：后端（`src/lib`）统一计算架构图和偏离告警，网页、安卓、PICO 三个前端只负责展示。
每个客户端内部再分两层：连接层只取数，可视化层只画图，两者互不依赖，由内容层把它们接起来。

## 功能线
- 后端算图与偏离告警：`src/lib`、`src/cli.mjs`
- 网页端星云、依赖图、功能架构图：`frontends/web`
- 安卓与 PICO 客户端：连接层取数，可视化层只画图：`frontends/android`、`frontends/pico`

## 规则
- 禁止依赖: visualization -> connection : 可视化层只负责绘制，数据应由内容层传入，不能自己访问后端
- 禁止依赖: connection -> visualization : 连接层只负责取数，不应依赖绘制用的数据模型
