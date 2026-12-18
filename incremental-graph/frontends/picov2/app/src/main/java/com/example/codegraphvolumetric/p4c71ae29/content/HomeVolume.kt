package com.example.codegraphvolumetric.p4c71ae29.content

import android.util.Log
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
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
import com.example.codegraphvolumetric.p4c71ae29.CenterMainSurface
import com.example.codegraphvolumetric.p4c71ae29.DiagramSurface
import com.example.codegraphvolumetric.p4c71ae29.PANEL_ID_LEFT
import com.example.codegraphvolumetric.p4c71ae29.PANEL_ID_MAIN
import com.example.codegraphvolumetric.p4c71ae29.PANEL_ID_RIGHT
import com.example.codegraphvolumetric.p4c71ae29.PANEL_ID_SUBBAR
import com.example.codegraphvolumetric.p4c71ae29.PANEL_SIZE_LEFT
import com.example.codegraphvolumetric.p4c71ae29.PANEL_SIZE_MAIN
import com.example.codegraphvolumetric.p4c71ae29.PANEL_SIZE_RIGHT
import com.example.codegraphvolumetric.p4c71ae29.PANEL_SIZE_SUBBAR
import com.example.codegraphvolumetric.p4c71ae29.WORKSPACE_PANEL_POSES
import com.example.codegraphvolumetric.p4c71ae29.WorkspacePanelFrame
import com.example.codegraphvolumetric.p4c71ae29.applyWorkspacePanelTransform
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
import com.repospace.pico.BackendMode
import com.repospace.pico.DiagramCatalogStore
import kotlin.math.roundToInt
import kotlin.math.sqrt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

enum class WorkbenchView(val label: String) {
    Dependency("代码依赖"),
    Galaxy("星系星云"),
    Sketch("空间草图"),
}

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
fun HomeVolume(
    selectedView: WorkbenchView,
    resetSignal: Int = 0,
    deskOffsetMeters: Float = 0f,
    onSelectView: (WorkbenchView) -> Unit = {},
    onLowerDesk: () -> Unit = {},
    onRaiseDesk: () -> Unit = {},
    onResetAll: () -> Unit = {},
) {
    val context = LocalContext.current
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

    val catalogState by DiagramCatalogStore.state.collectAsState()

    suspend fun syncLiveAtlas() {
        if (selectedView != WorkbenchView.Dependency) return
        PicoDiagramRepository.tryFetchLiveDiagram("dependency-3d")?.let { live ->
            if (live.rawJson == latestAtlasState.value?.scene?.atlas?.rawJson) return
            val tag = if (catalogState.backendMode == BackendMode.MOCK_JUDGE) "模拟后端同步" else "实时 4173"
            runCatching { buildAtlasPayload(live.rawJson, tag) }
                .onSuccess { fresh ->
                    val previous = latestAtlasState.value
                    preparedAtlas = fresh
                    previous?.gaussianResource?.let { if (it.valid) it.close() }
                    Log.i(ATLAS_LOAD_TAG, "synced live dependency-3d from ${live.baseUrl}")
                }
        }
    }

    suspend fun syncLiveGalaxy() {
        if (selectedView != WorkbenchView.Galaxy) return
        PicoDiagramRepository.tryFetchLiveDiagram("galaxy-3d")?.let { live ->
            if (live.rawJson == latestGalaxyState.value?.scene?.document?.rawJson) return
            runCatching { loadPreparedGalaxyNebula(live.rawJson, "实时 4173") }
                .onSuccess { fresh ->
                    val previous = latestGalaxyState.value
                    preparedGalaxy = fresh
                    previous?.gaussianResource?.let { if (it.valid) it.close() }
                    Log.i("PicoGalaxyNebula", "synced live galaxy-3d from ${live.baseUrl}")
                }
        }
    }

    LaunchedEffect(context, selectedView) {
        if (selectedView != WorkbenchView.Dependency) return@LaunchedEffect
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

    LaunchedEffect(context, selectedView) {
        if (selectedView != WorkbenchView.Galaxy) return@LaunchedEffect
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

    LaunchedEffect(catalogState.backendMode, catalogState.mockStageLabel, catalogState.activeDriftState, catalogState.diagrams, selectedView) {
        if (selectedView == WorkbenchView.Dependency) syncLiveAtlas()
        if (selectedView == WorkbenchView.Galaxy) syncLiveGalaxy()
    }

    LaunchedEffect(context) {
        PicoDiagramRepository.updates.collect { event ->
            if (event.event != "update" && event.event != "drift") return@collect
            val views = event.renderedViews()
            val all = views.isEmpty() || event.settingsChanged()
            if (all || "dependency-3d" in views) syncLiveAtlas()
            if (all || "galaxy-3d" in views) syncLiveGalaxy()
        }
    }

    val graph = remember(preparedAtlas) {
        preparedAtlas?.let { it.scene.toGraphPresentation(it.alignment.toOffsetVector()) }
    }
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
    val beaconScene = remember { BeaconHotbarScene() }
    val workspacePanelEntities = remember { mutableMapOf<String, Entity>() }
    val currentTreeScene = rememberUpdatedState(treeScene)
    LaunchedEffect(beaconScene, context) { beaconScene.load(context) }
    val rotateTree = rememberUpdatedState<(Float, Float) -> Unit> { dyaw, dpitch ->
        treeYawDeg += dyaw
        treePitchDeg = (treePitchDeg + dpitch).coerceIn(-22f, 44f)
    }
    val scaleTree = rememberUpdatedState<(Float) -> Unit> { factor ->
        treeZoom = (treeZoom * factor).coerceIn(MIN_STAGE_ZOOM, MAX_STAGE_ZOOM)
    }

    val resetCurrentView = {
        when (selectedView) {
            WorkbenchView.Dependency -> {
                treeYawDeg = DEFAULT_TREE_YAW
                treePitchDeg = DEFAULT_TREE_PITCH
                treeZoom = 1f
                focusedModuleIndex = null
            }
            WorkbenchView.Sketch -> Unit
            WorkbenchView.Galaxy -> {
                galaxyYawDeg = DEFAULT_GALAXY_YAW
                galaxyPitchDeg = DEFAULT_GALAXY_PITCH
                galaxyZoom = 1f
            }
        }
    }

    LaunchedEffect(resetSignal) {
        if (resetSignal > 0) resetCurrentView()
    }

    val showingTree3d = selectedView == WorkbenchView.Dependency && graph != null && preparedAtlas != null
    DisposableEffect(showingTree3d) {
        if (!showingTree3d) {
            treeScene?.dispose(closeGaussianResource = false)
            treeScene = null
        }
        onDispose { }
    }
    DisposableEffect(Unit) {
        BeaconPulseRegistry.acquire()
        onDispose {
            workspacePanelEntities.clear()
            BeaconPulseRegistry.release()
            beaconScene.close()
            currentTreeScene.value?.dispose(closeGaussianResource = true)
            latestAtlasState.value?.gaussianResource?.let { if (it.valid) it.close() }
            latestGalaxyState.value?.gaussianResource?.let { if (it.valid) it.close() }
        }
    }

    Box(
        modifier = Modifier.fillMaxSize(),
        contentAlignment = Alignment.Center,
    ) {
        when (selectedView) {
            WorkbenchView.Dependency -> {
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
                } else key(prepared) {
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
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
                            workspacePanelEntities.clear()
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
                            WORKSPACE_PANEL_POSES.forEach { pose ->
                                attachments.entity(pose.id)?.let { panel ->
                                    applyWorkspacePanelTransform(panel, pose, deskOffsetMeters)
                                    content.addEntity(panel)
                                    workspacePanelEntities[pose.id] = panel
                                }
                            }
                            scene.updateState(
                                yawDeg = treeYawDeg,
                                pitchDeg = treePitchDeg,
                                zoom = treeZoom,
                                verticalOffsetMeters = deskOffsetMeters,
                                showSplats = showTreeSplats,
                                showPoints = showTreePoints,
                                showLabels = showTreeLabels,
                                lodCompact = treeCompactLod,
                                focusedModule = focusedModuleIndex,
                            )
                        },
                        update = { _, _ ->
                            WORKSPACE_PANEL_POSES.forEach { pose ->
                                workspacePanelEntities[pose.id]?.let { panel ->
                                    if (panel.valid) applyWorkspacePanelTransform(panel, pose, deskOffsetMeters)
                                }
                            }
                            if (beaconScene.root.valid) {
                                beaconScene.root.components.get<TransformComponent>()
                                    ?.setPosition(Vector3(0f, -0.46f + deskOffsetMeters, -0.08f))
                            }
                            treeScene?.let { active ->
                                active.updateState(
                                    yawDeg = treeYawDeg,
                                    pitchDeg = treePitchDeg,
                                    zoom = treeZoom,
                                    verticalOffsetMeters = deskOffsetMeters,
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
                            AttachmentPanel(id = PANEL_ID_MAIN, size = PANEL_SIZE_MAIN) {
                                CenterMainSurface()
                            }
                            AttachmentPanel(id = PANEL_ID_LEFT, size = PANEL_SIZE_LEFT) {
                                DiagramSurface("file-tree")
                            }
                            AttachmentPanel(id = PANEL_ID_RIGHT, size = PANEL_SIZE_RIGHT) {
                                DiagramSurface("local-sequence")
                            }
                            AttachmentPanel(id = PANEL_ID_SUBBAR, size = PANEL_SIZE_SUBBAR) {
                                WorkspacePanelFrame {
                                    Column(
                                        modifier = Modifier.fillMaxSize().padding(horizontal = 24.dp, vertical = 12.dp),
                                        verticalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterVertically),
                                    ) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                        ) {
                                            WorkbenchView.entries.forEach { view ->
                                                val active = selectedView == view
                                                Chip(
                                                    label = {
                                                        Text(
                                                            if (active) "● ${view.label}" else view.label,
                                                            color = if (active) Color(0xFF91FAFF) else Color(0xFFF3F7FF),
                                                        )
                                                    },
                                                    onClick = { onSelectView(view) },
                                                )
                                            }
                                            Chip(
                                                modifier = Modifier.semantics { contentDescription = "tree_focus_all" },
                                                label = {
                                                    Text(
                                                        if (focusedModuleIndex == null) "全树 (${prepared.scene.atlas.modules.size} 模块)"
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
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically,
                                        ) {
                                            TreeGraphLegend(
                                                modifier = Modifier,
                                                moduleCount = prepared.scene.atlas.modules.size,
                                                activePoints = treeScene?.atlasPoints?.totalActivePoints ?: prepared.scene.pointCount,
                                                splatCount = if (prepared.gaussianResource != null) prepared.gaussianSplatCount else 0,
                                                sourceTag = prepared.sourceTag,
                                            )
                                            TreeLayerToggleBar(
                                                modifier = Modifier,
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
                                }
                            }
                            graphData.nodes.forEach { node ->
                                AttachmentPanel(id = node.attachmentId) {
                                    val isFocused = focusedModuleIndex == node.moduleIndex
                                    GraphNodeLabel(
                                        text = if (isFocused) "★ ${node.label}" else node.label,
                                        detail = node.accessibilityDetail,
                                        isRoot = node.isRoot || isFocused,
                                        driftState = node.driftState,
                                        onClick = {
                                            focusedModuleIndex = if (isFocused) null else node.moduleIndex
                                        },
                                    )
                                }
                            }
                        },
                    )
                }
                }
            }

            WorkbenchView.Galaxy -> {
                GalaxyNebulaPanel(
                    prepared = preparedGalaxy,
                    loadError = galaxyLoadError,
                    beaconScene = beaconScene,
                    resetSignal = resetSignal,
                    deskOffsetMeters = deskOffsetMeters,
                    selectedView = selectedView,
                    onSelectView = onSelectView,
                    modifier = Modifier.fillMaxSize(),
                )
            }

            WorkbenchView.Sketch -> {
                CelesketchWorkbenchPanel(
                    deskOffsetMeters = deskOffsetMeters,
                    selectedView = selectedView,
                    onSelectView = onSelectView,
                    onLowerDesk = onLowerDesk,
                    onRaiseDesk = onRaiseDesk,
                    onResetAll = onResetAll,
                    modifier = Modifier.fillMaxSize(),
                )
            }
        }
    }
}

@Composable
private fun GraphHeader(selectedView: WorkbenchView, onReset: () -> Unit) {
    TitleBar(
        modifier = Modifier.fillMaxWidth(),
        titleAlignment = TitleAlignment.CenterInBar,
        title = { Text(selectedView.label, fontWeight = FontWeight.Bold) },
        trailingActions = {
            if (selectedView == WorkbenchView.Dependency || selectedView == WorkbenchView.Galaxy) {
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
fun WorkbenchSelector(selectedView: WorkbenchView, onSelect: (WorkbenchView) -> Unit) {
    val size = SegmentControlDefaults.Regular
    SegmentControl(
        modifier = Modifier.fillMaxWidth().height(size.height),
        cornerRadius = size.containerCornerRadius(),
    ) {
        WorkbenchView.entries.forEach { view ->
            SegmentItem(
                selected = selectedView == view,
                onClick = { onSelect(view) },
                title = { Text(view.label, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                contentPadding = size.itemContentPadding(),
                textStyle = size.textStyle(),
            )
        }
    }
}

@Composable
private fun GraphNodeLabel(
    text: String,
    detail: String,
    isRoot: Boolean,
    driftState: String = "none",
    onClick: (() -> Unit)? = null,
) {
    val isRed = driftState == "red"
    val isLight = driftState == "light_red"
    val badgeMod = when {
        isRed -> Modifier
            .clip(RoundedCornerShape(16.dp))
            .background(Color(0xE63B0510))
            .border(2.dp, Color(0xFFFF1E3D), RoundedCornerShape(16.dp))
        isLight -> Modifier
            .clip(RoundedCornerShape(16.dp))
            .background(Color(0xD82B1319))
            .border(1.5.dp, Color(0xFFFF8F9C), RoundedCornerShape(16.dp))
        else -> Modifier
    }
    Chip(
        modifier = badgeMod.semantics {
            contentDescription = if (detail.isBlank()) text else "$text，$detail"
        },
        label = {
            Column(verticalArrangement = Arrangement.spacedBy(1.dp)) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    if (isRed || isLight) {
                        Box(
                            Modifier
                                .size(8.dp)
                                .clip(CircleShape)
                                .background(if (isRed) Color(0xFFFF1E3D) else Color(0xFFFF8F9C)),
                        )
                    }
                    Text(
                        text = when {
                            isRed -> "$text · 偏离"
                            isLight -> "$text · 暂缓"
                            else -> text
                        },
                        style = if (isRoot || isRed) typography.labelLarge else typography.labelMedium,
                        fontWeight = if (isRoot || isRed) FontWeight.Bold else FontWeight.Medium,
                        color = if (isRed) Color(0xFFFFE6EA) else colorScheme.labelPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                if (detail.isNotBlank()) {
                    Text(
                        detail,
                        style = typography.labelSmall,
                        color = if (isRed) Color(0xFFFF9AA8) else colorScheme.labelSecondary,
                        maxLines = 1,
                    )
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
    val driftState: String = "none",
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
        verticalOffsetMeters: Float = 0f,
        showSplats: Boolean,
        showPoints: Boolean,
        showLabels: Boolean,
        lodCompact: Boolean,
        focusedModule: Int?,
    ) {
        stage.applyTransform(yawDeg, pitchDeg, zoom, verticalOffsetMeters)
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
            accessibilityDetail = module.driftReasons.firstOrNull()
                ?: "${filesByModule[index]} 文件 · ${locByModule[index]} 行",
            position = Vector3(
                modulePositions[offset] * ATLAS_LAYOUT_SCALE - centerOffset.x,
                modulePositions[offset] * 0f + modulePositions[offset + 1] * ATLAS_LAYOUT_SCALE - centerOffset.y,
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
            driftState = module.driftState,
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
        pivotCenterY = prepared.alignment.stagePivotLocalY,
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
