package com.example.codegraphvolumetric.p4c71ae29.content

import android.util.Log
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.example.codegraphvolumetric.p4c71ae29.connection.PicoDiagramRepository
import com.example.codegraphvolumetric.p4c71ae29.visualization.celesketch.CelesketchWorkbenchPanel
import com.example.codegraphvolumetric.p4c71ae29.visualization.dependency3d.ATLAS_LAYOUT_SCALE
import com.example.codegraphvolumetric.p4c71ae29.visualization.dependency3d.AtlasGaussianEntity
import com.example.codegraphvolumetric.p4c71ae29.visualization.dependency3d.AtlasNodePointRig
import com.example.codegraphvolumetric.p4c71ae29.visualization.dependency3d.AtlasStageAlignment
import com.example.codegraphvolumetric.p4c71ae29.visualization.dependency3d.DependencyAtlasDecoder
import com.example.codegraphvolumetric.p4c71ae29.visualization.dependency3d.DependencyAtlasScene
import com.example.codegraphvolumetric.p4c71ae29.visualization.dependency3d.DependencyAtlasSceneBuilder
import com.example.codegraphvolumetric.p4c71ae29.visualization.dependency3d.buildAtlasGaussianPlyBuffer
import com.example.codegraphvolumetric.p4c71ae29.visualization.dependency3d.computeAtlasStageAlignment
import com.example.codegraphvolumetric.p4c71ae29.visualization.dependency3d.createAtlasGaussianEntity
import com.example.codegraphvolumetric.p4c71ae29.visualization.dependency3d.createAtlasNodePointRig
import com.example.codegraphvolumetric.p4c71ae29.visualization.galaxy3d.GalaxyNebulaPanel
import com.example.codegraphvolumetric.p4c71ae29.visualization.galaxy3d.PreparedGalaxyNebula
import com.example.codegraphvolumetric.p4c71ae29.visualization.galaxy3d.loadPreparedGalaxyNebula
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.DiagramJsonDecoder
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.PlanarDiagramView
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.VisualizationData
import com.example.codegraphvolumetric.p4c71ae29.visualization.stage.SharedWorkbenchStage
import com.pico.spatial.core.ecs.AccessibilityComponent
import com.pico.spatial.core.ecs.Entity
import com.pico.spatial.core.ecs.TransformComponent
import com.pico.spatial.core.ecs.resource.GaussianSplattingResource
import com.pico.spatial.core.math.Color4
import com.pico.spatial.core.math.Vector3
import com.pico.spatial.ui.design.Button
import com.pico.spatial.ui.design.ButtonDefaults
import com.pico.spatial.ui.design.Chip
import com.pico.spatial.ui.design.PicoTheme.colorScheme
import com.pico.spatial.ui.design.PicoTheme.typography
import com.pico.spatial.ui.design.SegmentControl
import com.pico.spatial.ui.design.SegmentControlDefaults
import com.pico.spatial.ui.design.SegmentItem
import com.pico.spatial.ui.design.Text
import com.pico.spatial.ui.design.TitleAlignment
import com.pico.spatial.ui.design.TitleBar
import com.pico.spatial.ui.design.containerCornerRadius
import com.pico.spatial.ui.design.itemContentPadding
import com.pico.spatial.ui.design.textStyle
import com.pico.spatial.ui.foundation.content.SpatialView
import com.pico.spatial.ui.foundation.content.setAccessibilityActions
import com.pico.spatial.ui.foundation.gesture.detectSpatialDragGesture
import com.pico.spatial.ui.foundation.gesture.detectSpatialScaleGesture
import kotlin.math.roundToInt
import kotlin.math.sqrt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

private const val VIEW_TREE_DEPENDENCY = 0
private const val VIEW_GALAXY_NEBULA = 1
private const val VIEW_CELESKETCH = 2
private const val PLANAR_VIEW_START = 3

private const val DEFAULT_TREE_YAW = -16f
private const val DEFAULT_TREE_PITCH = 10f
private const val DEFAULT_GALAXY_YAW = 14f
private const val DEFAULT_GALAXY_PITCH = 12f
private const val ACCESSIBILITY_ZOOM_STEP = 1.12f
private const val MIN_STAGE_ZOOM = 0.68f
private const val MAX_STAGE_ZOOM = 1.52f
private const val ATLAS_LOAD_TAG = "PicoDependencyAtlas"

private class PreparedSpatialAtlas(
    val scene: DependencyAtlasScene,
    val alignment: AtlasStageAlignment,
    val gaussianResource: GaussianSplattingResource?,
    val gaussianSplatCount: Int,
    val sourceTag: String,
)

@Composable
fun HomeVolume() {
    val context = LocalContext.current
    val loadResult = remember(context) { runCatching { DiagramJsonDecoder.loadFromAssets(context) } }
    var planarData by remember(context) { mutableStateOf<VisualizationData?>(loadResult.getOrNull()) }

    // Project 2: Tree Code Dependency (pure point cloud + dark-fog workbench, NO spherical shell)
    var preparedAtlas by remember(context) { mutableStateOf<PreparedSpatialAtlas?>(null) }
    var atlasLoadError by remember(context) { mutableStateOf<String?>(null) }
    val latestAtlasState = rememberUpdatedState(preparedAtlas)

    // Project 3: Galaxy Nebula Knowledge Graph (pure point cloud + 3-layer gravity shells + dark-fog workbench)
    var preparedGalaxy by remember(context) { mutableStateOf<PreparedGalaxyNebula?>(null) }
    var galaxyLoadError by remember(context) { mutableStateOf<String?>(null) }
    val latestGalaxyState = rememberUpdatedState(preparedGalaxy)

    suspend fun buildAtlasPayload(rawJson: String, sourceTag: String): PreparedSpatialAtlas {
        val atlas = withContext(Dispatchers.Default) { DependencyAtlasDecoder.decode(rawJson) }
        val builtScene = withContext(Dispatchers.Default) { DependencyAtlasSceneBuilder.build(atlas) }
        val alignment = computeAtlasStageAlignment(builtScene)
        val centerOffset = alignment.toOffsetVector()
        val (plyBuffer, splatCount) = withContext(Dispatchers.Default) {
            buildAtlasGaussianPlyBuffer(builtScene.pointVertices, builtScene.pointCount, centerOffset)
        }
        val gsResource = runCatching {
            withContext(Dispatchers.IO) {
                GaussianSplattingResource.loadFromMemory(plyBuffer, "ply")
            }
        }.onFailure { err ->
            Log.w(ATLAS_LOAD_TAG, "Tree 3DGS fallback to pure RawMesh POINTS", err)
        }.getOrNull()
        return PreparedSpatialAtlas(builtScene, alignment, gsResource, splatCount, sourceTag)
    }

    suspend fun syncLiveAtlas() {
        PicoDiagramRepository.tryFetchLiveDiagram("dependency-3d")?.let { live ->
            if (live.rawJson == latestAtlasState.value?.scene?.atlas?.rawJson) return
            runCatching { buildAtlasPayload(live.rawJson, "实时 4173") }
                .onSuccess { fresh ->
                    val previous = latestAtlasState.value
                    preparedAtlas = fresh
                    previous?.gaussianResource?.let { if (it.valid) it.close() }
                    Log.i(ATLAS_LOAD_TAG, "synced live dependency-3d from ${live.baseUrl}")
                }
        }
    }

    suspend fun syncLiveGalaxy() {
        PicoDiagramRepository.tryFetchLiveDiagram("galaxy-3d")?.let { live ->
            runCatching { loadPreparedGalaxyNebula(live.rawJson, "实时 4173") }
                .onSuccess { fresh ->
                    val previous = latestGalaxyState.value
                    preparedGalaxy = fresh
                    previous?.gaussianResource?.let { if (it.valid) it.close() }
                    Log.i("PicoGalaxyNebula", "synced live galaxy-3d from ${live.baseUrl}")
                }
        }
    }

    suspend fun syncLivePlanarDiagrams() {
        val currentList = planarData?.planarDiagrams
        val updated = PicoDiagramRepository.PLANAR_DIAGRAM_IDS.mapIndexed { index, id ->
            val live = PicoDiagramRepository.tryFetchLiveDiagram(id)
            if (live != null) {
                runCatching { withContext(Dispatchers.Default) { DiagramJsonDecoder.decode(live.rawJson) } }
                    .getOrNull() ?: currentList?.getOrNull(index)
            } else {
                currentList?.getOrNull(index)
            }
        }.filterNotNull()
        if (updated.isNotEmpty()) {
            planarData = VisualizationData(planarDiagrams = updated)
        }
    }

    LaunchedEffect(context) {
        runCatching {
            val bundledRaw = PicoDiagramRepository.readBundledRaw(context, "dependency-3d")
            buildAtlasPayload(bundledRaw, "内置快照")
        }.onSuccess { bundled ->
            Log.i(
                ATLAS_LOAD_TAG,
                "loaded tree dependency modules=${bundled.scene.atlas.modules.size} files=${bundled.scene.atlas.files.size} " +
                    "rawPoints=${bundled.scene.pointCount} splats=${bundled.gaussianSplatCount}",
            )
            preparedAtlas = bundled
        }.onFailure {
            Log.e(ATLAS_LOAD_TAG, "failed to load bundled dependency Atlas", it)
            atlasLoadError = it.message ?: it.javaClass.simpleName
        }
        syncLiveAtlas()
    }

    LaunchedEffect(context) {
        runCatching {
            val bundledRaw = PicoDiagramRepository.readBundledRaw(context, "galaxy-3d")
            loadPreparedGalaxyNebula(bundledRaw, "内置快照")
        }.onSuccess { bundled ->
            preparedGalaxy = bundled
        }.onFailure { err ->
            Log.e("PicoGalaxyNebula", "failed to load bundled galaxy-3d.json", err)
            galaxyLoadError = err.message ?: err.javaClass.simpleName
        }
        syncLiveGalaxy()
    }

    // Shared SSE stream keeps all 3D and 2D views synchronized with incremental backend renders.
    LaunchedEffect(context) {
        syncLivePlanarDiagrams()
        PicoDiagramRepository.observeLiveEvents { event ->
            if (event.event == "update" || event.event == "turn") {
                val views = event.renderedViews()
                val all = views.isEmpty() || event.settingsChanged()
                if (all || "dependency-3d" in views) syncLiveAtlas()
                if (all || "galaxy-3d" in views) syncLiveGalaxy()
                if (all || PicoDiagramRepository.PLANAR_DIAGRAM_IDS.any { it in views }) {
                    syncLivePlanarDiagrams()
                }
            }
        }
    }

    val data = planarData

    val graph = remember(preparedAtlas) {
        preparedAtlas?.let { it.scene.toGraphPresentation(it.alignment.toOffsetVector()) }
    }
    var selectedView by remember { mutableIntStateOf(VIEW_TREE_DEPENDENCY) }

    // Independent stage orbit transforms for Project 2 (Tree) and Project 3 (Galaxy)
    var treeYawDeg by remember { mutableFloatStateOf(DEFAULT_TREE_YAW) }
    var treePitchDeg by remember { mutableFloatStateOf(DEFAULT_TREE_PITCH) }
    var treeZoom by remember { mutableFloatStateOf(1f) }
    var showTreeSplats by remember { mutableStateOf(true) }
    var showTreePoints by remember { mutableStateOf(true) }
    var showTreeLabels by remember { mutableStateOf(true) }
    var treeCompactLod by remember { mutableStateOf(false) }
    var focusedModuleIndex by remember { mutableStateOf<Int?>(null) }

    var galaxyYawDeg by remember { mutableFloatStateOf(DEFAULT_GALAXY_YAW) }
    var galaxyPitchDeg by remember { mutableFloatStateOf(DEFAULT_GALAXY_PITCH) }
    var galaxyZoom by remember { mutableFloatStateOf(1f) }

    var treeScene by remember { mutableStateOf<TreeWorkbenchScene?>(null) }
    val currentTreeScene = rememberUpdatedState(treeScene)
    val rotateTree = rememberUpdatedState<(Float, Float) -> Unit> { dyaw, dpitch ->
        treeYawDeg += dyaw
        treePitchDeg = (treePitchDeg + dpitch).coerceIn(-22f, 44f)
    }
    val scaleTree = rememberUpdatedState<(Float) -> Unit> { factor ->
        treeZoom = (treeZoom * factor).coerceIn(MIN_STAGE_ZOOM, MAX_STAGE_ZOOM)
    }

    val resetCurrentView = {
        when (selectedView) {
            VIEW_TREE_DEPENDENCY -> {
                treeYawDeg = DEFAULT_TREE_YAW
                treePitchDeg = DEFAULT_TREE_PITCH
                treeZoom = 1f
                focusedModuleIndex = null
            }
            VIEW_GALAXY_NEBULA -> {
                galaxyYawDeg = DEFAULT_GALAXY_YAW
                galaxyPitchDeg = DEFAULT_GALAXY_PITCH
                galaxyZoom = 1f
            }
        }
    }

    val showingTree3d = selectedView == VIEW_TREE_DEPENDENCY && graph != null && preparedAtlas != null
    DisposableEffect(showingTree3d) {
        if (!showingTree3d) {
            treeScene?.dispose(closeGaussianResource = false)
            treeScene = null
        }
        onDispose { }
    }
    DisposableEffect(Unit) {
        onDispose {
            currentTreeScene.value?.dispose(closeGaussianResource = true)
            latestAtlasState.value?.gaussianResource?.let { if (it.valid) it.close() }
            latestGalaxyState.value?.gaussianResource?.let { if (it.valid) it.close() }
        }
    }

    Column(
        modifier = Modifier.fillMaxSize(),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        GraphHeader(selectedView = selectedView, onReset = resetCurrentView)
        ViewSelector(selectedView = selectedView, onSelect = { selectedView = it })

        when {
            data == null -> LoadFailure(
                message = loadResult.exceptionOrNull()?.message ?: "图表 JSON 读取失败",
                modifier = Modifier.fillMaxSize().padding(28.dp),
            )

            selectedView == VIEW_TREE_DEPENDENCY -> {
                val graphData = graph
                val prepared = preparedAtlas
                if (graphData == null || prepared == null) {
                    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        Text(
                            atlasLoadError?.let { "树状依赖点云加载失败 · $it" }
                                ?: "正在构建树状代码依赖纯点云与暗雾工作台…",
                            style = typography.bodyMedium,
                            color = colorScheme.labelSecondary,
                        )
                    }
                } else Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .weight(1f)
                        .padding(start = 28.dp, end = 28.dp, bottom = 28.dp)
                        .clip(RoundedCornerShape(24.dp))
                        .semantics { contentDescription = "原生 3D 树状代码依赖纯点云（共享暗雾工作台）" },
                ) {
                    SpatialView(
                        modifier = Modifier
                            .fillMaxSize()
                            .pointerInput(context) {
                                detectSpatialDragGesture(
                                    context = context,
                                    onDrag = { evt ->
                                        rotateTree.value(evt.dragAmount.x * 0.26f, evt.dragAmount.y * 0.18f)
                                    },
                                )
                            }
                            .pointerInput(context) {
                                detectSpatialScaleGesture(
                                    context = context,
                                    onScale = { evt -> scaleTree.value(evt.scaleValue) },
                                )
                            },
                        initial = { content, attachments ->
                            currentTreeScene.value?.dispose(closeGaussianResource = false)
                            val scene = createTreeWorkbenchScene(prepared)
                            treeScene = scene
                            scene.root.components.set(
                                AccessibilityComponent(
                                    label = "Archify Tree Code Dependency point cloud on dark-fog workbench",
                                    value = treeAccessibilityValue(graphData, treeYawDeg, treeZoom, focusedModuleIndex),
                                ).apply { isAccessibilityElement = true },
                            )
                            content.addEntity(scene.root)
                            content.setAccessibilityActions(scene.root, "codegraph.dependency-3d") {
                                customActions = listOf(
                                    CustomAccessibilityAction("向左旋转 (Rotate left)") {
                                        rotateTree.value(-22f, 0f)
                                        true
                                    },
                                    CustomAccessibilityAction("向右旋转 (Rotate right)") {
                                        rotateTree.value(22f, 0f)
                                        true
                                    },
                                    CustomAccessibilityAction("放大 (Zoom in)") {
                                        scaleTree.value(ACCESSIBILITY_ZOOM_STEP)
                                        true
                                    },
                                    CustomAccessibilityAction("缩小 (Zoom out)") {
                                        scaleTree.value(1f / ACCESSIBILITY_ZOOM_STEP)
                                        true
                                    },
                                    CustomAccessibilityAction("切换权重LOD (Toggle LOD)") {
                                        treeCompactLod = !treeCompactLod
                                        true
                                    },
                                    CustomAccessibilityAction("切换标签显示 (Toggle labels)") {
                                        showTreeLabels = !showTreeLabels
                                        true
                                    },
                                    CustomAccessibilityAction("重置视角 (Reset view)") {
                                        resetCurrentView()
                                        true
                                    },
                                )
                            }
                            graphData.nodes.forEach { node ->
                                attachments.entity(node.attachmentId)?.let { panel ->
                                    val anchorPos = node.position.plus(Vector3(0f, node.labelOffset, 0f))
                                    scene.attachPanel(node.moduleIndex, panel, anchorPos)
                                }
                            }
                            scene.updateState(
                                yawDeg = treeYawDeg,
                                pitchDeg = treePitchDeg,
                                zoom = treeZoom,
                                showSplats = showTreeSplats,
                                showPoints = showTreePoints,
                                showLabels = showTreeLabels,
                                lodCompact = treeCompactLod,
                                focusedModule = focusedModuleIndex,
                            )
                        },
                        update = { _, _ ->
                            treeScene?.let { active ->
                                active.updateState(
                                    yawDeg = treeYawDeg,
                                    pitchDeg = treePitchDeg,
                                    zoom = treeZoom,
                                    showSplats = showTreeSplats,
                                    showPoints = showTreePoints,
                                    showLabels = showTreeLabels,
                                    lodCompact = treeCompactLod,
                                    focusedModule = focusedModuleIndex,
                                )
                                active.root.components.get<AccessibilityComponent>()?.value =
                                    treeAccessibilityValue(graphData, treeYawDeg, treeZoom, focusedModuleIndex)
                            }
                        },
                        attachments = {
                            graphData.nodes.forEach { node ->
                                AttachmentPanel(id = node.attachmentId) {
                                    val isFocused = focusedModuleIndex == node.moduleIndex
                                    GraphNodeLabel(
                                        text = if (isFocused) "★ ${node.label}" else node.label,
                                        detail = node.accessibilityDetail,
                                        isRoot = node.isRoot || isFocused,
                                        onClick = {
                                            focusedModuleIndex = if (isFocused) null else node.moduleIndex
                                        },
                                    )
                                }
                            }
                        },
                    )

                    // Top module focus strip (entity-level focus, zero CPU vertex rewrite)
                    Row(
                        modifier = Modifier
                            .align(Alignment.TopStart)
                            .padding(start = 16.dp, top = 12.dp, end = 16.dp)
                            .horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Chip(
                            modifier = Modifier.semantics { contentDescription = "tree_focus_all" },
                            label = {
                                Text(
                                    if (focusedModuleIndex == null) "● 全树视图 (${prepared.scene.atlas.modules.size} 模块)"
                                    else "返回全树",
                                )
                            },
                            onClick = { focusedModuleIndex = null },
                        )
                        graphData.nodes.forEach { node ->
                            val selected = focusedModuleIndex == node.moduleIndex
                            val swatch = node.color
                            Chip(
                                modifier = Modifier.semantics { contentDescription = "tree_focus_${node.moduleIndex}" },
                                label = {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(5.dp),
                                    ) {
                                        Box(Modifier.size(8.dp).clip(CircleShape).background(swatch))
                                        Text(if (selected) "★ ${node.label}" else node.label, style = typography.labelMedium)
                                    }
                                },
                                onClick = {
                                    focusedModuleIndex = if (selected) null else node.moduleIndex
                                },
                            )
                        }
                    }

                    TreeGraphLegend(
                        modifier = Modifier.align(Alignment.BottomStart).padding(start = 16.dp, bottom = 16.dp),
                        moduleCount = prepared.scene.atlas.modules.size,
                        activePoints = treeScene?.atlasPoints?.totalActivePoints ?: prepared.scene.pointCount,
                        splatCount = if (prepared.gaussianResource != null) prepared.gaussianSplatCount else 0,
                        sourceTag = prepared.sourceTag,
                    )
                    TreeLayerToggleBar(
                        modifier = Modifier.align(Alignment.BottomEnd).padding(end = 16.dp, bottom = 16.dp),
                        showVolumetricSplats = showTreeSplats && prepared.gaussianResource != null,
                        hasVolumetricSplats = prepared.gaussianResource != null,
                        onToggleVolumetricSplats = { showTreeSplats = !showTreeSplats },
                        showCrispPoints = showTreePoints,
                        onToggleCrispPoints = { showTreePoints = !showTreePoints },
                        compactLod = treeCompactLod,
                        onToggleLod = { treeCompactLod = !treeCompactLod },
                        showLabels = showTreeLabels,
                        onToggleLabels = { showTreeLabels = !showTreeLabels },
                    )
                }
            }

            selectedView == VIEW_GALAXY_NEBULA -> {
                GalaxyNebulaPanel(
                    prepared = preparedGalaxy,
                    loadError = galaxyLoadError,
                    yawDeg = galaxyYawDeg,
                    pitchDeg = galaxyPitchDeg,
                    zoom = galaxyZoom,
                    onRotateDelta = { dyaw, dpitch ->
                        galaxyYawDeg += dyaw
                        galaxyPitchDeg = (galaxyPitchDeg + dpitch).coerceIn(-24f, 46f)
                    },
                    onZoomFactor = { factor ->
                        galaxyZoom = (galaxyZoom * factor).coerceIn(MIN_STAGE_ZOOM, MAX_STAGE_ZOOM)
                    },
                    onResetView = resetCurrentView,
                    modifier = Modifier
                        .fillMaxWidth()
                        .weight(1f)
                        .padding(start = 28.dp, end = 28.dp, bottom = 28.dp),
                )
            }

            selectedView == VIEW_CELESKETCH -> {
                CelesketchWorkbenchPanel(
                    modifier = Modifier
                        .fillMaxWidth()
                        .weight(1f)
                        .padding(start = 28.dp, end = 28.dp, bottom = 20.dp),
                )
            }

            else -> {
                val diagram = data.planarDiagrams.getOrNull(selectedView - PLANAR_VIEW_START)
                if (diagram == null) {
                    LoadFailure("没有可显示的二维图表", Modifier.fillMaxSize().padding(28.dp))
                } else {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(1f)
                            .padding(start = 28.dp, end = 28.dp, bottom = 28.dp)
                            .clip(RoundedCornerShape(24.dp))
                            .background(colorScheme.fillLight)
                            .semantics { contentDescription = "原生二维 ${diagram.envelope.diagramType} 图表" },
                    ) {
                        PlanarDiagramView(diagram, Modifier.fillMaxSize())
                    }
                }
            }
        }
    }
}

@Composable
private fun GraphHeader(selectedView: Int, onReset: () -> Unit) {
    TitleBar(
        modifier = Modifier.fillMaxWidth(),
        titleAlignment = TitleAlignment.CenterInBar,
        title = {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("代码架构空间视图", fontWeight = FontWeight.Bold)
                val subtitle = when (selectedView) {
                    VIEW_TREE_DEPENDENCY -> "树状代码依赖 · 纯点云 (0三角面) + 共享暗雾工作台"
                    VIEW_GALAXY_NEBULA -> "星系星云图谱 · 纯点云 + 三层引力透镜球壳 + 共享暗雾工作台"
                    VIEW_CELESKETCH -> "空间工作台 (Celesketch) · 体积暗雾 + 原生空间实体"
                    else -> "同一份 Archify JSON · 原生 SpatialUI 绘制"
                }
                Text(
                    subtitle,
                    style = typography.bodyMedium,
                    color = colorScheme.labelSecondary,
                )
            }
        },
        trailingActions = {
            if (selectedView == VIEW_TREE_DEPENDENCY || selectedView == VIEW_GALAXY_NEBULA) {
                Button(
                    modifier = Modifier.semantics { contentDescription = "reset_code_graph_view" },
                    size = ButtonDefaults.Regular,
                    onClick = onReset,
                ) { Text("重置视角") }
            }
        },
    )
}

@Composable
private fun ViewSelector(selectedView: Int, onSelect: (Int) -> Unit) {
    val size = SegmentControlDefaults.Regular
    val labels = listOf("3D 依赖", "星系星云", "空间工作台", "功能架构", "源码目录", "调用时序")
    SegmentControl(
        modifier = Modifier.fillMaxWidth().padding(horizontal = 28.dp).height(size.height),
        cornerRadius = size.containerCornerRadius(),
    ) {
        labels.forEachIndexed { index, label ->
            SegmentItem(
                selected = selectedView == index,
                onClick = { onSelect(index) },
                title = { Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                contentPadding = size.itemContentPadding(),
                textStyle = size.textStyle(),
            )
        }
    }
}

@Composable
private fun LoadFailure(message: String, modifier: Modifier = Modifier) {
    Box(modifier, contentAlignment = Alignment.Center) {
        Text(message, style = typography.bodyMedium, color = colorScheme.labelSecondary)
    }
}

@Composable
private fun GraphNodeLabel(
    text: String,
    detail: String,
    isRoot: Boolean,
    onClick: (() -> Unit)? = null,
) {
    Chip(
        modifier = Modifier.semantics {
            contentDescription = if (detail.isBlank()) text else "$text，$detail"
        },
        label = {
            Column(verticalArrangement = Arrangement.spacedBy(1.dp)) {
                Text(
                    text = text,
                    style = if (isRoot) typography.labelLarge else typography.labelMedium,
                    fontWeight = if (isRoot) FontWeight.Bold else FontWeight.Medium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (detail.isNotBlank()) {
                    Text(detail, style = typography.labelSmall, color = colorScheme.labelSecondary, maxLines = 1)
                }
            }
        },
        onClick = onClick,
    )
}

@Composable
private fun TreeGraphLegend(
    modifier: Modifier,
    moduleCount: Int,
    activePoints: Int,
    splatCount: Int,
    sourceTag: String,
) {
    Row(
        modifier = modifier,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        LegendItem("树状纯点云 (0三角面)", MODULE_SWATCH)
        Chip(
            label = {
                val splatLabel = if (splatCount > 0) " + $splatCount 3DGS" else ""
                Text("$moduleCount 模块子实体 · $activePoints 点$splatLabel · $sourceTag")
            },
            onClick = null,
        )
    }
}

@Composable
private fun TreeLayerToggleBar(
    modifier: Modifier,
    showVolumetricSplats: Boolean,
    hasVolumetricSplats: Boolean,
    onToggleVolumetricSplats: () -> Unit,
    showCrispPoints: Boolean,
    onToggleCrispPoints: () -> Unit,
    compactLod: Boolean,
    onToggleLod: () -> Unit,
    showLabels: Boolean,
    onToggleLabels: () -> Unit,
) {
    Row(
        modifier = modifier,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (hasVolumetricSplats) {
            Chip(
                modifier = Modifier.semantics { contentDescription = "toggle_tree_splats" },
                label = { Text(if (showVolumetricSplats) "体积光核: 开" else "体积光核: 关") },
                onClick = onToggleVolumetricSplats,
            )
        }
        Chip(
            modifier = Modifier.semantics { contentDescription = "toggle_tree_points" },
            label = { Text(if (showCrispPoints) "树枝点云: 开" else "树枝点云: 关") },
            onClick = onToggleCrispPoints,
        )
        Chip(
            modifier = Modifier.semantics { contentDescription = "toggle_tree_lod" },
            label = { Text(if (compactLod) "权重LOD: 精简" else "权重LOD: 完整") },
            onClick = onToggleLod,
        )
        Chip(
            modifier = Modifier.semantics { contentDescription = "toggle_tree_labels" },
            label = { Text(if (showLabels) "标签: 开" else "标签: 关") },
            onClick = onToggleLabels,
        )
    }
}

@Composable
private fun LegendItem(label: String, color: Color) {
    Chip(
        label = {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Box(Modifier.size(8.dp).clip(CircleShape).background(color))
                Text(label, style = typography.labelMedium)
            }
        },
        onClick = null,
    )
}

private data class GraphNode(
    val moduleIndex: Int,
    val id: String,
    val attachmentId: String,
    val label: String,
    val accessibilityDetail: String,
    val position: Vector3,
    val color: Color,
    val labelOffset: Float,
    val isRoot: Boolean = false,
)

private data class GraphPresentation(
    val nodes: List<GraphNode>,
    val atlasScene: DependencyAtlasScene,
    val dependencyCount: Int,
)

private class TreeWorkbenchScene(
    val stage: SharedWorkbenchStage,
    val atlasPoints: AtlasNodePointRig,
    val gaussianPoints: AtlasGaussianEntity?,
) {
    private val attachedPanels = mutableListOf<Triple<Int, Entity, Vector3>>()

    val root: Entity get() = stage.root

    fun attachPanel(moduleIndex: Int, panel: Entity, anchorPosition: Vector3) {
        stage.yawPivot.addChild(panel)
        attachedPanels += Triple(moduleIndex, panel, anchorPosition)
    }

    fun updateState(
        yawDeg: Float,
        pitchDeg: Float,
        zoom: Float,
        showSplats: Boolean,
        showPoints: Boolean,
        showLabels: Boolean,
        lodCompact: Boolean,
        focusedModule: Int?,
    ) {
        stage.applyTransform(yawDeg, pitchDeg, zoom)
        atlasPoints.setState(
            showPoints = showPoints,
            lodCompact = lodCompact,
            focusedModule = focusedModule,
        )
        gaussianPoints?.setVisible(showSplats && focusedModule == null)

        attachedPanels.forEach { (modIdx, panel, pos) ->
            val visible = showLabels && (focusedModule == null || focusedModule == modIdx)
            panel.components.get<TransformComponent>()?.apply {
                setPosition(pos)
                setScaleVector(Vector3(if (visible) 1f else 0.0001f))
            }
        }
    }

    fun dispose(closeGaussianResource: Boolean) {
        attachedPanels.forEach { (_, panel, _) ->
            panel.removeFromParent()
            if (panel.valid) panel.destroy()
        }
        attachedPanels.clear()
        gaussianPoints?.let { gs ->
            gs.entity.removeFromParent()
            if (gs.entity.valid) gs.entity.destroy()
            if (closeGaussianResource && gs.resource.valid) gs.resource.close()
        }
        atlasPoints.dispose()
        stage.dispose()
    }
}

private fun DependencyAtlasScene.toGraphPresentation(centerOffset: Vector3): GraphPresentation {
    val locByModule = IntArray(atlas.modules.size)
    val filesByModule = IntArray(atlas.modules.size)
    atlas.files.forEach { file ->
        if (file.moduleIndex in locByModule.indices) {
            locByModule[file.moduleIndex] += file.loc
            filesByModule[file.moduleIndex]++
        }
    }
    val rankedModules = (0 until atlas.modules.size).sortedByDescending {
        locByModule[it] + atlas.modules[it].fanIn * 160 + if (it == trunkIndex) 100_000 else 0
    }.take(6).toSet()

    val moduleNodes = atlas.modules.mapIndexedNotNull { index, module ->
        if (index !in rankedModules) return@mapIndexedNotNull null
        val offset = index * 3
        val colors = moduleColors[index]
        GraphNode(
            moduleIndex = index,
            id = module.id,
            attachmentId = "atlas_module_$index",
            label = module.label,
            accessibilityDetail = "${filesByModule[index]} 文件 · ${locByModule[index]} 行",
            position = Vector3(
                modulePositions[offset] * ATLAS_LAYOUT_SCALE - centerOffset.x,
                modulePositions[offset + 1] * ATLAS_LAYOUT_SCALE - centerOffset.y,
                modulePositions[offset + 2] * ATLAS_LAYOUT_SCALE - centerOffset.z,
            ),
            color = Color(
                colors[0].coerceIn(0f, 1f),
                colors[1].coerceIn(0f, 1f),
                colors[2].coerceIn(0f, 1f),
                1f,
            ),
            labelOffset = (if (index == trunkIndex) 0.34f else 0.26f + 0.004f * sqrt(locByModule[index].toFloat())) * ATLAS_LAYOUT_SCALE,
            isRoot = index == trunkIndex,
        )
    }
    val dependencyCount = atlas.edges.mapNotNull { edge ->
        val from = atlas.files.getOrNull(edge.fromFile)?.moduleIndex ?: return@mapNotNull null
        val to = atlas.files.getOrNull(edge.toFile)?.moduleIndex ?: return@mapNotNull null
        if (from == to) null else from to to
    }.distinct().size
    return GraphPresentation(moduleNodes, this, dependencyCount)
}

private fun createTreeWorkbenchScene(prepared: PreparedSpatialAtlas): TreeWorkbenchScene {
    val stage = SharedWorkbenchStage.create(
        stageName = "tree_dependency_workbench_stage",
        pivotCenterY = prepared.alignment.stagePivotWorldY,
    )
    val centerOffset = prepared.alignment.toOffsetVector()

    val gaussianEntity = prepared.gaussianResource?.let { resource ->
        createAtlasGaussianEntity(resource, prepared.gaussianSplatCount).also { gs ->
            stage.yawPivot.addChild(gs.entity)
        }
    }

    val pointRig = createAtlasNodePointRig(
        scene = prepared.scene,
        centerOffset = centerOffset,
    )
    stage.yawPivot.addChild(pointRig.root)

    return TreeWorkbenchScene(
        stage = stage,
        atlasPoints = pointRig,
        gaussianPoints = gaussianEntity,
    )
}

private fun treeAccessibilityValue(
    graph: GraphPresentation,
    yawDeg: Float,
    zoom: Float,
    focusedModule: Int?,
): String {
    val moduleCount = graph.atlasScene.atlas.modules.size
    val linkCount = graph.dependencyCount
    val focusLabel = focusedModule?.let { graph.atlasScene.atlas.modules.getOrNull(it)?.label } ?: "全树"
    return "$moduleCount 个模块与 $linkCount 组跨模块依赖，焦点 $focusLabel，旋转 ${yawDeg.roundToInt()}°，缩放 ${(zoom * 100f).roundToInt()}%"
}

private val MODULE_SWATCH = Color(0xFFC9B8FF)
