# 本机模型验收

这个可选适配器在 macOS 上调用系统的 Foundation Models。它只处理 [四模块样例](sample.mjs) 中改动后的 A、B、C。Node 端校验快照与实际边集。Swift 端让模型解释每个函数的职责，再根据确定的边补上直接调用方。D 保留静态说明。

## 运行

在有 Swift 编译器、macOS 26 SDK 和可用系统模型的 Mac 上，从 RepoSpace 根目录执行。编译产物留在临时目录，不需要 API 密钥。

```sh
model_dir="$(mktemp -d)"
swiftc history-replay/apple-model.swift -o "$model_dir/apple-model"
node history-replay/review.mjs --ai-command "$model_dir/apple-model"
node history-replay/demo.mjs --ai-command "$model_dir/apple-model"
```

在演示中点击「改动 A」。检查功能树的三条说明和依赖图。真实生成需要等待，首次调用可能较慢。按 Ctrl+C 退出演示后可继续验证降级。

```sh
node history-replay/review.mjs --ai-command "$model_dir/missing"
```

缺失模型的检查应返回 `unavailable` 并以非零状态退出。前端遇到同样的错误时仍会显示静态依赖。直接运行 `node history-replay/demo.mjs` 使用带来源标记的离线审阅样例。

## 如何解读结果

| 检查项 | 预期 |
| --- | --- |
| 真实调用 | `status` 为 `process`，每条说明带文件、函数和对应的快照 ID |
| 依赖事实 | A、B 均指向 C，C 的直接调用方是 A 和 B，D 独立 |
| 模型不可用或超时 | 回到静态说明，依赖边与可用时完全相同 |
| 撤销修改 | 恢复 A → B、B → C，同时移除旧快照的模型说明 |

早期测试中模型曾把方向说反，或给外部调用编造数字。现在只给每次推理提供当前函数和它的依赖，静态图决定箭头、直接调用方和改动状态。针对本样例的两种返回表达式，适配器还会检查分类、源码中的数字及被调用函数名。未通过时整组回退。该检查只覆盖样例的简单函数，模型说明仍需结合源码核对。

本机实测使用 macOS 26.4.1 和 Swift 6.2.3。通过 `createReplay` 分别传入本机模型程序和不存在的可执行文件，前者将 A、B 归为转发调用，正确识别 C 返回常量 42，后者保留静态说明。两次生成的依赖图完全相同，重复投递没有产生第二次更新，撤销后模型说明已清除。
