# RepoSpace · PICO（picov2）

PICO 空间端：多窗口 + 3D 依赖树 + 真实变化的架构图 + 偏离变红 / 暂缓变浅红。
**没有后端也能完整演示**：应用里只有一条数据通道，假的只放在后端那一端（`MockBackend`）。

> 状态：骨架已搭好，**尚未编译、尚未在模拟器上运行**。第一步是 Gradle 同步 + `assembleDebug`，把编译错误交给 AI 修。

## 1. 怎么跑

1. Android Studio 打开本文件夹（`picov2/`），Gradle Sync（需要能访问 PICO 的 Maven 仓库，设置沿用官方 WelcomeSpace 示例）。
2. `local.properties` 里是本机 Android SDK 路径（已从旧工程复制，不对就改）。
3. 启动 PICO 模拟器，运行 `app`（应用 id `com.repospace.pico`，不会覆盖旧应用）。
4. **不启动后端**：约 2 秒后标签变"模拟后端"，主窗口 + 左右子窗口出现内容，8 秒一步走到红色。
5. **启动真后端**（在你的 Windows 机器上）：`node incremental-graph/src/cli.mjs watch <被监控目录> --drift-grace-ms 0`，模拟器经 `10.0.2.2:4173` 访问，标签变"实时"。

## 2. 数据通道（唯一一条）

```
ArchifyBackendClient ─GET─► /api/catalog  /api/diagrams/<id>.json  /api/authored/<id>  /api/ideal  /api/drift
                     ─POST► /api/drift/<id>/defer
ArchifyEventStream ─SSE /events─► update(changed[]) | drift | authored | turn   （history 忽略；其余合并成一次刷新）
          ↓ DiagramJsonDecoder
   ConsoleMapper.build → ConsoleState（唯一数据源）→ 各窗口
```

- 启动时用 0.9 秒短超时的独立客户端探测真后端；不通就启动 `MockBackend`（`127.0.0.1:4199`），把共享客户端指过去。
- `MockBackend` 用同样的接口返回 `assets/demo/<阶段>/` 里**真实后端抓取**的响应，切换阶段时重放该阶段**真实抓取的事件**；`POST …/defer` 切到"已暂缓"阶段。
- 红色来自后端写进 JSON 的 `driftState`（`red` / `light_red`）。**触发源是分支规则"禁止依赖: src/ui -> src/data"，不是理想架构图**，旁白请说"违反了你设定的架构规则"。

## 3. 窗口（沿用官方示例的做法：尺寸用 `windowConstraints`，位置交给系统）

| 窗口 | 实现 | 位置 |
|---|---|---|
| 主窗口 1600×900 dp | `DefaultWindowContainer` → `ConsoleScreen` | 系统默认 |
| 理想架构 / 追踪时序 | `Subwindow(Left / Right)`（`ConsoleUi.kt`） | 系统贴在主窗口两侧 |
| 3D 依赖树 800 dp 立方 | `WindowContainer(Form.Volumetric)` → `HomeVolume(Dependency)`，进入后自动打开 | 系统默认 |
| 关灯 | `Stage(Brightness.Dark)` + 半透明靛蓝穹顶 | 控制条 ☾/☀ 切换 |

**没有任何手写 `Placement` 偏移。** 之前窗口飞远，是因为锚点 id 写成了 `CodeGraphHome`，而默认窗口 id 实为 manifest 里的那个。

## 4. 目录与来源

```
picov2/
  build.gradle.kts settings.gradle.kts gradle/ gradlew*   ← 官方 WelcomeSpace 示例（SDK 6.3.4）；删了 Koin / 导航 / editor-asset
  app/build.gradle.kts                                      ← 官方 + srcDir(../../shared-kotlin-client) + 测试依赖
  app/src/main/AndroidManifest.xml  res/                    ← 官方；改了 id/尺寸、开明文 HTTP、关材质背景
  app/src/main/assets/                                      ← 复制自旧工程（demo/ = 真实抓取；diagrams/、mc/ 供 3D 树用）
  app/src/main/java/com/repospace/pico/                     ← 新写：Main.kt、platform/
  app/src/main/java/com/example/codegraphvolumetric/p4c71ae29/   ← 复制自旧工程（包名未改，避免改名出错）
      connection/   BackendDiagrams  DemoReplay  MockBackend  PicoDiagramRepository
      console/      ConsoleModel（含 ConsoleMapper）  ConsoleStore  ConsoleUi        ← 本次新写
      visualization/planar2d/   DiagramData 解码 + 2D 渲染器（好看的架构图，待接入）
      visualization/dependency3d/  stage/  celesketch/CelesketchWorkbench.kt       ← 3D 树的依赖
      visualization/celesketch/SpatialAnimationRegistry.kt   ← 空实现（原版在 1900 行的渲染器里，不需要）
      content/HomeVolume.kt   ← 3D 树窗口（已关掉银河后台加载）；content/BeaconHotbar / picoblocks / GiantStage… 是它的依赖，暂留
      LegacyPanelCompat.kt    ← 旧 Main.kt 里 HomeVolume 等仍引用的符号（+ NIGHT_STAGE_ID）
```

分层规则：`ui` 只读 `ConsoleState`；`state` 不引用 Compose；`transport` 之上的代码不知道连的是真后端还是模拟后端。

## 5. 已知风险（编译和首次运行时重点看）

1. **没有编译过。** 最可能出错处：`ConsoleUi.kt` 里 `Subwindow` / `openStage` 的用法、`Modifier.windowConstraints` 只能在 `DefaultWindowContainer` / `WindowContainer` 的作用域里调用。
2. 3D 树窗口大小（800 dp）与 `HomeVolume` 内部缩放是否匹配，以截图为准调 `TREE_SIZE`。
3. `HomeVolume` 仍会加载 `BeaconHotbarScene`（mc 方块资源）；如果卡，先从那里裁。
4. 抓取数据来自很小的演示项目，3D 树在模拟后端下会很小；先显示内置的真实仓库快照，随后被实时数据替换。
5. 工作台脉冲动画不动（`SpatialAnimationRegistry` 是空实现）。

## 6. 下一步（按顺序）

1. 编译通过，模拟器能起。
2. 不开后端：看到三个窗口，走到红色，点"暂缓"变浅红。
3. 3D 树窗口可见、不超大。
4. 主窗口换成 2D 渲染器：`InfiniteSpatialCanvas { PlanarDiagramSpatialStage(diagram = ArchitectureDiagram …) }`（用法见旧 `SpatialUnifiedHomePage.kt` 第 681–700 行）。需要在 `ConsoleState` 里保留解码后的 `PlanarDiagram`。
5. 控制条换成官方的 `Toolbar(cornerSize = 55.dp)`（用法见旧 `SpatialUnifiedHomePage.kt` 第 543 行）。
6. 起真后端联调：改一个文件，图真变化、变红。

## 7. 验收

- [ ] `assembleDebug` 通过；`testDebugUnitTest`（`ConsoleMapperTest`、`DemoReplayTest`）通过
- [ ] 无后端：标签"模拟后端"，三窗口有内容
- [ ] 基线 → 修改（闪烁）→ 追踪序列增长 → 违规（实际、理想、依赖三处红）→ 暂缓（浅红）
- [ ] 点任意卡片，三窗口同时高亮
- [ ] 3D 树出现，尺寸正常
- [ ] 真后端：标签"实时"，改文件后图真变化
- [ ] `adb logcat | grep -i "RepoSpace\|AndroidRuntime"` 无崩溃

Apache-2.0：骨架部分来自 PICO 官方 WelcomeSpace 示例（见 `LICENSE.txt`）。
