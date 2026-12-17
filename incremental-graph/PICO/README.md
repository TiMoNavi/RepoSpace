# PICO 原生代码图可视化

这是 `增量代码图` 下独立的 PICO Spatial Kotlin 工程，启动后直接显示代码图。迁移内容限于代码图的视觉呈现和空间浏览手势，使用静态示例数据。

## 视觉映射

- 原 3D 树参考来自 `../vendor/archify/modules/code-analysis/overlay/client/atlas3d.js`，配色和玻璃面板参考 `atlas3d.css`。
- 模块、文件节点使用原生 `ModelEntity` 和球形网格，节点按层级分布在不同高度与深度。
- 模块枝干使用分段圆柱近似弯曲曲线，粗细区分主枝和文件分支。
- 页面标题、按钮、标签、图例使用 PICO Spatial `Text`、`Button`、`PicoTheme` 和 `Material.Thin` 圆角玻璃表面。
- 空间拖动用于观察深度，双指缩放和重置视角由原生 SpatialUI 手势实现。

保留代码图的淡紫、粉色和珊瑚色强调色，并采用 PICO 窗口的玻璃材质、控件和文字层级，使 3D 图和 2D 控件处于同一界面体系。图中的层次、布局、曲线及连接仅用于表现视觉结构。

没有迁移仓库扫描、索引、实时更新、代码选择、详情面板、MCP、HTML、JavaScript、WebView 或 Three.js。PICO 工程启动入口只挂载代码图页面。

## 工程与检查

- 工程目录：`增量代码图/PICO`
- 代码图页面：`app/src/main/java/com/pico/spatial/sample/welcomespace/ui/codegraph/CodeGraphPage.kt`
- Spatial SDK BOM：`gradle/libs.versions.toml` 中的 `6.3.4`
- Kotlin 编译：`./gradlew.bat :app:compileDebugKotlin`
- APK 构建：`./gradlew.bat assembleDebug`

这是静态视觉迁移示例。它不连接原仓库数据，也不代表代码索引功能已移植。
