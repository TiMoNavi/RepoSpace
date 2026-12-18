package com.example.codegraphvolumetric.p4c71ae29.visualization.galaxy3d

import android.util.Log
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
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
import androidx.compose.ui.unit.sp
import com.example.codegraphvolumetric.p4c71ae29.CenterMainSurface
import com.example.codegraphvolumetric.p4c71ae29.DiagramSurface
import com.example.codegraphvolumetric.p4c71ae29.NIGHT_STAGE_ID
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
import com.example.codegraphvolumetric.p4c71ae29.content.BeaconHotbarScene
import com.example.codegraphvolumetric.p4c71ae29.content.WorkbenchView
import com.pico.spatial.core.ecs.AccessibilityComponent
import com.pico.spatial.core.ecs.Entity
import com.pico.spatial.core.ecs.TransformComponent
import com.pico.spatial.core.ecs.resource.GaussianSplattingResource
import com.pico.spatial.core.math.Vector3
import com.pico.spatial.ui.design.Chip
import com.pico.spatial.ui.design.PicoTheme.colorScheme
import com.pico.spatial.ui.design.PicoTheme.typography
import com.pico.spatial.ui.design.Text
import com.pico.spatial.ui.foundation.content.SpatialView
import com.pico.spatial.ui.foundation.content.setAccessibilityActions
import com.pico.spatial.ui.foundation.gesture.detectSpatialDragGesture
import com.pico.spatial.ui.foundation.gesture.detectSpatialScaleGesture
import com.pico.spatial.ui.platform.containers.LocalSpatialNavigator
import com.pico.spatial.ui.platform.containers.StageStyle
import kotlin.math.roundToInt
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private const val GALAXY_PANEL_TAG = "GalaxyNebulaPanel"
private const val SHOW_BOTTOM_HUD = false
private fun labelSlotAttachmentId(slotIndex: Int): String = "galaxy_label_slot_$slotIndex"

@Composable
internal fun GalaxyNebulaPanel(
    prepared: PreparedGalaxyNebula?,
    loadError: String?,
    beaconScene: BeaconHotbarScene,
    resetSignal: Int = 0,
    deskOffsetMeters: Float = 0f,
    selectedView: WorkbenchView = WorkbenchView.Galaxy,
    onSelectView: (WorkbenchView) -> Unit = {},
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val spatialNavigator = LocalSpatialNavigator.current
    // Automatically dim the physical room via Mixed-MR dark stage while the 3D Galaxy Nebula is open.
    LaunchedEffect(spatialNavigator) {
        runCatching { spatialNavigator.openStage(id = NIGHT_STAGE_ID, style = StageStyle.Mixed) }
    }
    DisposableEffect(spatialNavigator) {
        onDispose {
            CoroutineScope(Dispatchers.Main.immediate).launch {
                runCatching { spatialNavigator.closeStage() }
            }
        }
    }
    var showGravityShell by remember { mutableStateOf(true) }
    var showVolumetricSplats by remember { mutableStateOf(true) }
    var showCrispPoints by remember { mutableStateOf(true) }
    var showLabels by remember { mutableStateOf(true) }
    var compactLod by remember { mutableStateOf(false) }
    var autoFlow by remember { mutableStateOf(true) }
    var showInspectorOnRight by remember { mutableStateOf(true) }
    var lastDragElapsedSec by remember { mutableStateOf(-10f) }
    var frameElapsedSec by remember { mutableStateOf(0f) }

    val controller = remember(prepared) {
        prepared?.let { GalaxyNebulaController(it.scene) }
    }
    var hud by remember(controller) { mutableStateOf(controller?.hudSnapshot ?: GalaxyHudState()) }
    var labelSlots by remember(controller) {
        mutableStateOf(controller?.computeActiveLabelSlots() ?: emptyList())
    }
    var activeScene by remember(prepared) { mutableStateOf<GalaxyNebulaSpatialScene?>(null) }
    val workspacePanelEntities = remember { mutableMapOf<String, Entity>() }

    val currentScene = rememberUpdatedState(activeScene)
    val currentController = rememberUpdatedState(controller)
    val currentDeskOffset = rememberUpdatedState(deskOffsetMeters)
    val currentShowShells = rememberUpdatedState(showGravityShell)
    val currentShowSplats = rememberUpdatedState(showVolumetricSplats)
    val currentShowPoints = rememberUpdatedState(showCrispPoints)
    val currentShowLabels = rememberUpdatedState(showLabels)
    val currentCompactLod = rememberUpdatedState(compactLod)
    val currentAutoFlow = rememberUpdatedState(autoFlow)

    LaunchedEffect(controller) {
        controller?.setHudListener { next ->
            hud = next
            labelSlots = controller.computeActiveLabelSlots()
        }
    }

    LaunchedEffect(resetSignal) {
        if (resetSignal > 0) {
            controller?.resetView()
        }
    }

    LaunchedEffect(activeScene, controller) {
        if (activeScene == null || controller == null) return@LaunchedEffect
        var startNanos = 0L
        var lastNanos = 0L
        while (isActive) {
            withFrameNanos { frameNanos ->
                if (startNanos == 0L) {
                    startNanos = frameNanos
                    lastNanos = frameNanos
                }
                val dt = ((frameNanos - lastNanos) / 1_000_000_000f).coerceIn(0.001f, 0.05f)
                val elapsed = (frameNanos - startNanos) / 1_000_000_000f
                lastNanos = frameNanos
                frameElapsedSec = elapsed

                val ctrl = currentController.value ?: return@withFrameNanos
                val scn = currentScene.value ?: return@withFrameNanos
                // Gentle cosmic turntable flow at L1 overview (pauses briefly after manual drag)
                if (currentAutoFlow.value && ctrl.level == GalaxyNavLevel.GALAXY && (elapsed - lastDragElapsedSec) > 3.5f) {
                    ctrl.rotateStageBy(dt * 3.6f, 0f)
                }
                val slots = ctrl.computeActiveLabelSlots()
                scn.stepFrame(
                    controller = ctrl,
                    dtSeconds = dt,
                    elapsedSeconds = elapsed,
                    deskOffsetMeters = currentDeskOffset.value,
                    showShells = currentShowShells.value,
                    showSplats = currentShowSplats.value,
                    showPoints = currentShowPoints.value,
                    showLabels = currentShowLabels.value,
                    lodCompact = currentCompactLod.value,
                    activeSlots = slots,
                )
            }
        }
    }

    DisposableEffect(prepared) {
        onDispose {
            currentScene.value?.dispose(closeGaussianResource = false)
            activeScene = null
            workspacePanelEntities.clear()
        }
    }

    if (prepared == null || controller == null) {
        Box(modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Text(
                loadError?.let { "星系星云图谱加载失败 · $it" }
                    ?: "正在构建旋涡星系点云、三层引力球壳与全息工作台…",
                style = typography.bodyMedium,
                color = colorScheme.labelSecondary,
            )
        }
        return
    }

    val nebulaScene = prepared.scene
    val meta = nebulaScene.document.meta
    val hasInspectorTarget = hud.level == GalaxyNavLevel.SYSTEM ||
        hud.level == GalaxyNavLevel.PLANET ||
        hud.querySystemIndices.isNotEmpty()

    Box(
        modifier = modifier
            .fillMaxSize()
            .semantics { contentDescription = "原生 3D 旋涡星系星云知识图谱（5 级钻取 + 球面引力壳 + 共享工作台）" },
    ) {
        SpatialView(
            modifier = Modifier
                .fillMaxSize()
                .pointerInput(context) {
                    detectSpatialDragGesture(
                        context = context,
                        onDrag = { evt ->
                            lastDragElapsedSec = frameElapsedSec
                            currentController.value?.rotateStageBy(evt.dragAmount.x * 0.26f, evt.dragAmount.y * 0.18f)
                        },
                    )
                }
                .pointerInput(context) {
                    detectSpatialScaleGesture(
                        context = context,
                        onScale = { evt ->
                            currentController.value?.zoomStageByFactor(evt.scaleValue)
                        },
                    )
                },
            initial = { content, attachments ->
                currentScene.value?.dispose(closeGaussianResource = false)
                workspacePanelEntities.clear()
                val spatialScene = createGalaxyNebulaSpatialScene(prepared)
                activeScene = spatialScene
                spatialScene.root.components.set(
                    AccessibilityComponent(
                        label = "Archify Galaxy Nebula v2 3D spiral point cloud & spherical gravity shells",
                        value = galaxyAccessibilityValue(nebulaScene, controller),
                    ).apply { isAccessibilityElement = true },
                )
                content.addEntity(spatialScene.root)
                content.setAccessibilityActions(spatialScene.root, "codegraph.galaxy-3d") {
                    customActions = listOf(
                        CustomAccessibilityAction("向左旋转 (Rotate left)") {
                            currentController.value?.rotateStageBy(-22f, 0f)
                            true
                        },
                        CustomAccessibilityAction("向右旋转 (Rotate right)") {
                            currentController.value?.rotateStageBy(22f, 0f)
                            true
                        },
                        CustomAccessibilityAction("切换球面引力壳 (Toggle gravity shells)") {
                            showGravityShell = !showGravityShell
                            true
                        },
                        CustomAccessibilityAction("切换星系聚焦 (Cycle galaxy focus)") {
                            val ctrl = currentController.value ?: return@CustomAccessibilityAction false
                            val clusters = nebulaScene.clusters
                            if (clusters.isEmpty()) return@CustomAccessibilityAction false
                            val curIdx = ctrl.activeCluster?.index ?: -1
                            if (curIdx + 1 < clusters.size) ctrl.selectCluster(clusters[curIdx + 1])
                            else ctrl.selectGalaxy()
                            true
                        },
                        CustomAccessibilityAction("返回上一层 (Step up level)") {
                            currentController.value?.stepUpLevel()
                            true
                        },
                        CustomAccessibilityAction("重置视角 (Reset view)") {
                            currentController.value?.resetView()
                            true
                        },
                    )
                }

                for (slotIdx in 0 until MAX_GALAXY_LABEL_SLOTS) {
                    attachments.entity(labelSlotAttachmentId(slotIdx))?.let { panel ->
                        spatialScene.attachLabelSlot(slotIdx, panel)
                    }
                }

                WORKSPACE_PANEL_POSES.forEach { pose ->
                    attachments.entity(pose.id)?.let { panel ->
                        applyWorkspacePanelTransform(panel, pose, currentDeskOffset.value)
                        content.addEntity(panel)
                        workspacePanelEntities[pose.id] = panel
                    }
                }
                Log.i(GALAXY_PANEL_TAG, "mounted v2 GalaxyNebulaSpatialScene source=${prepared.sourceTag}")
            },
            update = { _, _ ->
                WORKSPACE_PANEL_POSES.forEach { pose ->
                    workspacePanelEntities[pose.id]?.let { panel ->
                        if (panel.valid) applyWorkspacePanelTransform(panel, pose, deskOffsetMeters)
                    }
                }
                activeScene?.root?.components?.get<AccessibilityComponent>()?.value =
                    galaxyAccessibilityValue(nebulaScene, controller)
            },
            attachments = {
                AttachmentPanel(id = PANEL_ID_MAIN, size = PANEL_SIZE_MAIN) {
                    CenterMainSurface()
                }
                AttachmentPanel(id = PANEL_ID_LEFT, size = PANEL_SIZE_LEFT) {
                    DiagramSurface("file-tree")
                }
                AttachmentPanel(id = PANEL_ID_RIGHT, size = PANEL_SIZE_RIGHT) {
                    val activeSys = nebulaScene.systems.getOrNull(hud.activeSystemIndex)
                    if (hasInspectorTarget && showInspectorOnRight && activeSys != null) {
                        GalaxyRightInspectorSurface(
                            scene = nebulaScene,
                            system = activeSys,
                            hud = hud,
                            onSelectPlanet = { pIdx ->
                                activeSys.planets.getOrNull(pIdx)?.let { controller.selectPlanet(it) }
                            },
                            onSelectSystem = { sIdx ->
                                nebulaScene.systems.getOrNull(sIdx)?.let { controller.selectSystem(it) }
                            },
                            onStepUp = { controller.stepUpLevel() },
                            onReset = { controller.selectGalaxy() },
                            onSwitchToSequence = { showInspectorOnRight = false },
                        )
                    } else {
                        Box(Modifier.fillMaxSize()) {
                            DiagramSurface("local-sequence")
                            if (hasInspectorTarget) {
                                Row(
                                    modifier = Modifier.align(Alignment.TopEnd).padding(20.dp),
                                ) {
                                    Chip(
                                        label = { Text("★ 星系详情", color = Color(0xFF91FAFF)) },
                                        onClick = { showInspectorOnRight = true },
                                    )
                                }
                            }
                        }
                    }
                }
                AttachmentPanel(id = PANEL_ID_SUBBAR, size = PANEL_SIZE_SUBBAR) {
                    WorkspacePanelFrame {
                        Column(
                            modifier = Modifier.fillMaxSize().padding(horizontal = 24.dp, vertical = 12.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterVertically),
                        ) {
                            // Row 1: Workbench view toggle (Tree <-> Galaxy <-> Sketch) + Level navigation + Cluster/Preset chips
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
                                    modifier = Modifier.semantics { contentDescription = "galaxy_focus_all" },
                                    label = {
                                        Text(
                                            if (hud.level == GalaxyNavLevel.GALAXY && hud.queryLabel.isEmpty()) {
                                                "L1 全域 (${nebulaScene.clusters.size} 星系)"
                                            } else {
                                                "返回 L1 全域"
                                            },
                                        )
                                    },
                                    onClick = { controller.selectGalaxy() },
                                )
                                if (hud.level != GalaxyNavLevel.GALAXY || hud.queryLabel.isNotEmpty()) {
                                    Chip(
                                        modifier = Modifier.semantics { contentDescription = "galaxy_step_up" },
                                        label = { Text("↑ 上一层 (${hud.level.name})") },
                                        onClick = { controller.stepUpLevel() },
                                    )
                                }
                                nebulaScene.clusters.forEach { cluster ->
                                    val selected = hud.activeClusterIndex == cluster.index && hud.queryLabel.isEmpty()
                                    val swatch = Color(cluster.def.color.toComposeArgb())
                                    Chip(
                                        modifier = Modifier.semantics { contentDescription = "galaxy_focus_${cluster.index}" },
                                        label = {
                                            Row(
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(5.dp),
                                            ) {
                                                Box(Modifier.size(8.dp).clip(CircleShape).background(swatch))
                                                Text(
                                                    if (selected) "★ ${cluster.def.name}" else cluster.def.name,
                                                    style = typography.labelMedium,
                                                )
                                            }
                                        },
                                        onClick = {
                                            if (selected && hud.level == GalaxyNavLevel.CLUSTER) {
                                                controller.selectGalaxy()
                                            } else {
                                                controller.selectCluster(cluster)
                                            }
                                        },
                                    )
                                }
                                nebulaScene.document.queryPresets.forEach { preset ->
                                    val active = hud.queryLabel == preset.label
                                    Chip(
                                        label = {
                                            Text(
                                                if (active) "✦ ${preset.label}" else preset.label,
                                                color = if (active) Color(0xFF91FAFF) else Color(0xFFD6E4F5),
                                                style = typography.labelMedium,
                                            )
                                        },
                                        onClick = {
                                            if (active) controller.selectGalaxy()
                                            else {
                                                showInspectorOnRight = true
                                                controller.runPreset(preset)
                                            }
                                        },
                                    )
                                }
                            }

                            // Row 2: Live legend & layer toggles
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Row(
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Chip(
                                        label = {
                                            val gsText = if (prepared.gaussianResource != null) " + ${prepared.gaussianSplatCount} 3DGS" else ""
                                            val cycleText = if (meta.cycleCount > 0) " · ${meta.cycleCount} 红弧" else ""
                                            Text(
                                                "${nebulaScene.clusters.size} 星系 · ${nebulaScene.subClusters.size} 星团 · " +
                                                    "${nebulaScene.systems.size} 恒星 · ${nebulaScene.gravityPointCount} 点$gsText$cycleText · ${prepared.sourceTag}",
                                            )
                                        },
                                        onClick = null,
                                    )
                                }
                                Row(
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Chip(
                                        modifier = Modifier.semantics { contentDescription = "toggle_galaxy_gravity_shell" },
                                        label = { Text(if (showGravityShell) "引力壳: 开" else "引力壳: 关") },
                                        onClick = { showGravityShell = !showGravityShell },
                                    )
                                    if (prepared.gaussianResource != null) {
                                        Chip(
                                            modifier = Modifier.semantics { contentDescription = "toggle_galaxy_splats" },
                                            label = { Text(if (showVolumetricSplats) "星云雾: 开" else "星云雾: 关") },
                                            onClick = { showVolumetricSplats = !showVolumetricSplats },
                                        )
                                    }
                                    Chip(
                                        modifier = Modifier.semantics { contentDescription = "toggle_galaxy_points" },
                                        label = { Text(if (showCrispPoints) "旋涡点: 开" else "旋涡点: 关") },
                                        onClick = { showCrispPoints = !showCrispPoints },
                                    )
                                    Chip(
                                        modifier = Modifier.semantics { contentDescription = "toggle_galaxy_lod" },
                                        label = { Text(if (compactLod) "LOD: 精简" else "LOD: 完整") },
                                        onClick = { compactLod = !compactLod },
                                    )
                                    Chip(
                                        modifier = Modifier.semantics { contentDescription = "toggle_galaxy_labels" },
                                        label = { Text(if (showLabels) "标签: 开" else "标签: 关") },
                                        onClick = { showLabels = !showLabels },
                                    )
                                }
                            }
                        }
                    }
                }

                // Pooled 3D spatial anchor label slots (holographic translucent cosmic pills, viewer-facing)
                for (slotIdx in 0 until MAX_GALAXY_LABEL_SLOTS) {
                    AttachmentPanel(id = labelSlotAttachmentId(slotIdx)) {
                        val slot = labelSlots.getOrNull(slotIdx)
                        if (slot != null) {
                            val accent = Color(slot.colorArgb)
                            val shape = RoundedCornerShape(14.dp)
                            val canExpand = slot.kind != 'p'
                            Row(
                                modifier = Modifier
                                    .clip(shape)
                                    .background(if (slot.isActive) Color(0xF20B1528) else Color(0xE6060B17))
                                    .border(
                                        width = 1.dp,
                                        color = accent.copy(alpha = if (slot.isActive) 0.90f else 0.55f),
                                        shape = shape,
                                    )
                                    .clickable {
                                        when (slot.kind) {
                                            'g' -> nebulaScene.clusters.getOrNull(slot.targetIndex)?.let { controller.selectCluster(it) }
                                            's' -> nebulaScene.subClusters.getOrNull(slot.targetIndex)?.let { controller.selectSub(it) }
                                            'y' -> {
                                                showInspectorOnRight = true
                                                nebulaScene.systems.getOrNull(slot.targetIndex)?.let { controller.selectSystem(it) }
                                            }
                                            'p' -> {
                                                showInspectorOnRight = true
                                                controller.activeSystem?.planets?.getOrNull(slot.targetIndex)?.let {
                                                    controller.selectPlanet(it)
                                                }
                                            }
                                        }
                                    }
                                    .padding(horizontal = 10.dp, vertical = 5.dp)
                                    .semantics {
                                        contentDescription = "${slot.title}，${slot.subtitle}"
                                    },
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                Box(
                                    Modifier
                                        .size(if (slot.isActive) 7.dp else 5.5.dp)
                                        .clip(CircleShape)
                                        .background(accent),
                                )
                                Column(verticalArrangement = Arrangement.spacedBy(0.5.dp)) {
                                    Text(
                                        text = slot.title,
                                        fontSize = if (slot.isActive) 13.sp else 11.5.sp,
                                        fontWeight = if (slot.isActive) FontWeight.SemiBold else FontWeight.Medium,
                                        color = Color(0xF0F4F8FF),
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    if (slot.subtitle.isNotBlank()) {
                                        Text(
                                            text = slot.subtitle,
                                            fontSize = 9.5.sp,
                                            color = Color(0xA8BFD4EE),
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                        )
                                    }
                                }
                                if (canExpand) {
                                    Text(
                                        text = "›",
                                        fontSize = 13.sp,
                                        color = accent.copy(alpha = 0.80f),
                                    )
                                }
                            }
                        }
                    }
                }
            },
        )

        // Unified floating spatial dock (PICO OS 6 bottom-dock layout: recursive nav + camera + layer toggles)
        if (SHOW_BOTTOM_HUD) {
            GalaxyRecursiveNavBar(
                scene = nebulaScene,
                controller = controller,
                hud = hud,
                showHaze = showVolumetricSplats,
                showLabels = showLabels,
                autoFlow = autoFlow,
                onToggleHaze = { showVolumetricSplats = !showVolumetricSplats },
                onToggleLabels = { showLabels = !showLabels },
                onToggleAutoFlow = { autoFlow = !autoFlow },
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .padding(bottom = 16.dp, start = 20.dp, end = 20.dp),
            )
        }
    }
}

@Composable
private fun GalaxyRecursiveNavBar(
    scene: GalaxyNebulaScene,
    controller: GalaxyNebulaController,
    hud: GalaxyHudState,
    showHaze: Boolean,
    showLabels: Boolean,
    autoFlow: Boolean,
    onToggleHaze: () -> Unit,
    onToggleLabels: () -> Unit,
    onToggleAutoFlow: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val activeCluster = scene.clusters.getOrNull(hud.activeClusterIndex)
    val activeSub = scene.subClusters.getOrNull(hud.activeSubIndex)
    val activeSys = scene.systems.getOrNull(hud.activeSystemIndex)
    val activePlanet = activeSys?.planets?.getOrNull(hud.activePlanetIndex)

    val pillShape = RoundedCornerShape(24.dp)
    Row(
        modifier = modifier
            .clip(pillShape)
            .background(Color(0xF2060B16))
            .border(1.dp, Color(0x773B82F6), pillShape)
            .horizontalScroll(rememberScrollState())
            .padding(horizontal = 14.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        // Group 1: Recursive level badge & step-up / root controls
        val levelLabel = when (hud.level) {
            GalaxyNavLevel.GALAXY -> "L1 全域"
            GalaxyNavLevel.CLUSTER -> "L2 ${activeCluster?.def?.name ?: "星系"}"
            GalaxyNavLevel.SUB -> "L3 ${activeSub?.def?.name ?: "星团"}"
            GalaxyNavLevel.SYSTEM -> "L4 ${activeSys?.def?.name ?: "恒星"}"
            GalaxyNavLevel.PLANET -> "L5 ${activePlanet?.name ?: "行星"}"
        }
        Text(
            text = levelLabel,
            fontSize = 13.sp,
            fontWeight = FontWeight.Bold,
            color = Color(0xFF9BE7FF),
        )

        if (hud.level != GalaxyNavLevel.GALAXY || hud.queryLabel.isNotEmpty()) {
            NavPillItem(
                label = "↑ 上一层",
                accent = Color(0xFF7DD3FC),
                onClick = { controller.stepUpLevel() },
            )
            NavPillItem(
                label = "◎ 全景",
                accent = Color(0xFFA5B4FC),
                onClick = { controller.selectGalaxy() },
            )
        }

        // Recursive children chips for current level (tap to expand deeper)
        when (hud.level) {
            GalaxyNavLevel.GALAXY -> {
                scene.clusters.forEach { cluster ->
                    NavPillItem(
                        label = "${cluster.def.name} ›",
                        accent = Color(cluster.def.color.toComposeArgb()),
                        onClick = { controller.selectCluster(cluster) },
                    )
                }
            }
            GalaxyNavLevel.CLUSTER -> {
                activeCluster?.topSubs?.take(6)?.forEach { sub ->
                    NavPillItem(
                        label = "${sub.def.name} ›",
                        accent = Color(activeCluster.def.color.toComposeArgb()),
                        onClick = { controller.selectSub(sub) },
                    )
                }
            }
            GalaxyNavLevel.SUB -> {
                val color = activeSub?.cluster?.def?.color?.toComposeArgb()?.let { Color(it) } ?: Color(0xFF38BDF8)
                activeSub?.children?.take(5)?.forEach { childSub ->
                    NavPillItem(
                        label = "星团 ${childSub.def.name} ›",
                        accent = color,
                        onClick = { controller.selectSub(childSub) },
                    )
                }
                activeSub?.directSystems?.take(5)?.forEach { sys ->
                    NavPillItem(
                        label = "★ ${sys.def.name} ›",
                        accent = Color(0xFFFDE68A),
                        onClick = { controller.selectSystem(sys) },
                    )
                }
            }
            GalaxyNavLevel.SYSTEM, GalaxyNavLevel.PLANET -> {
                activeSys?.planets?.forEach { planet ->
                    val selected = hud.activePlanetIndex == planet.index
                    NavPillItem(
                        label = if (selected) "● ${planet.name}" else planet.name,
                        accent = Color(planet.color.toComposeArgb()),
                        highlighted = selected,
                        onClick = { controller.selectPlanet(planet) },
                    )
                }
            }
        }

        // Divider
        Box(Modifier.size(width = 1.dp, height = 18.dp).background(Color(0x4464748B)))

        // Group 2: Compact camera & flow controls
        NavPillItem(label = "−", accent = Color(0xFF94A3B8), showDot = false) {
            controller.zoomStageByFactor(0.86f)
        }
        NavPillItem(label = "+", accent = Color(0xFF94A3B8), showDot = false) {
            controller.zoomStageByFactor(1.16f)
        }
        NavPillItem(
            label = if (autoFlow) "↻ 流转" else "⏸ 静止",
            accent = Color(0xFF38BDF8),
            highlighted = autoFlow,
            showDot = false,
            onClick = onToggleAutoFlow,
        )
        NavPillItem(
            label = "柔雾",
            accent = Color(0xFFA78BFA),
            highlighted = showHaze,
            showDot = false,
            onClick = onToggleHaze,
        )
        NavPillItem(
            label = "标签",
            accent = Color(0xFF34D399),
            highlighted = showLabels,
            showDot = false,
            onClick = onToggleLabels,
        )
    }
}

@Composable
private fun NavPillItem(
    label: String,
    accent: Color,
    highlighted: Boolean = false,
    showDot: Boolean = true,
    onClick: () -> Unit,
) {
    val shape = RoundedCornerShape(14.dp)
    Row(
        modifier = Modifier
            .clip(shape)
            .background(if (highlighted) Color(0xF2153054) else Color(0xEB0E182B))
            .border(1.dp, accent.copy(alpha = if (highlighted) 0.95f else 0.60f), shape)
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 5.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        if (showDot) {
            Box(Modifier.size(6.dp).clip(CircleShape).background(accent))
        }
        Text(
            text = label,
            fontSize = 12.sp,
            fontWeight = if (highlighted) FontWeight.Bold else FontWeight.Medium,
            color = Color(0xFFF1F6FF),
            maxLines = 1,
        )
    }
}

@Composable
private fun GalaxyRightInspectorSurface(
    scene: GalaxyNebulaScene,
    system: SystemRuntime,
    hud: GalaxyHudState,
    onSelectPlanet: (Int) -> Unit,
    onSelectSystem: (Int) -> Unit,
    onStepUp: () -> Unit,
    onReset: () -> Unit,
    onSwitchToSequence: () -> Unit,
) {
    WorkspacePanelFrame {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 28.dp, vertical = 22.dp)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Text(
                        text = if (hud.queryLabel.isNotEmpty()) "✦ ${hud.queryLabel}" else "★ ${system.def.name}",
                        fontSize = 22.sp,
                        fontWeight = FontWeight.Bold,
                        color = Color(0xFFF3F7FF),
                    )
                    Text(
                        text = "${system.cluster.def.name} / ${system.subCluster.def.name}",
                        fontSize = 13.sp,
                        color = Color(0xFFA5B8CF),
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Chip(label = { Text("↑ 上一层") }, onClick = onStepUp)
                    Chip(label = { Text("全景") }, onClick = onReset)
                    Chip(label = { Text("调用时序") }, onClick = onSwitchToSequence)
                }
            }

            if (system.def.starPath.isNotBlank()) {
                Text(
                    text = system.def.starPath,
                    fontSize = 13.sp,
                    color = Color(0xFF91FAFF),
                )
            }

            if (hud.querySystemIndices.isNotEmpty()) {
                Text("查询星座链 (${hud.querySystemIndices.size})", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = Color(0xFFE2EEFF))
                Row(
                    modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    hud.querySystemIndices.forEachIndexed { idx, sysIdx ->
                        val s = scene.systems.getOrNull(sysIdx) ?: return@forEachIndexed
                        val active = sysIdx == hud.activeSystemIndex
                        Chip(
                            label = {
                                Text(
                                    "${idx + 1}. ${s.def.name}",
                                    color = if (active) Color(0xFF91FAFF) else Color(0xFFF3F7FF),
                                )
                            },
                            onClick = { onSelectSystem(sysIdx) },
                        )
                    }
                }
            }

            if (system.planets.isNotEmpty()) {
                Text("行星 / 函数符号 (${system.planets.size})", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = Color(0xFFE2EEFF))
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    system.planets.forEach { p ->
                        val active = hud.activePlanetIndex == p.index
                        Chip(
                            label = {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    Box(Modifier.size(9.dp).clip(CircleShape).background(Color(p.color.toComposeArgb())))
                                    Text(
                                        text = if (active) "● ${p.name} (${p.satellites.size} 卫星)" else p.name,
                                        color = if (active) Color(0xFF91FAFF) else Color(0xFFF3F7FF),
                                    )
                                }
                            },
                            onClick = { onSelectPlanet(p.index) },
                        )
                    }
                }
            }

            if (system.def.skills.isNotEmpty()) {
                Text("能力标签 / Skills", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = Color(0xFFE2EEFF))
                Row(
                    modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    system.def.skills.forEach { sk ->
                        Chip(label = { Text(sk) }, onClick = null)
                    }
                }
            }
        }
    }
}

internal suspend fun loadPreparedGalaxyNebula(
    rawJson: String,
    sourceTag: String,
): PreparedGalaxyNebula {
    val doc = withContext(Dispatchers.Default) { GalaxyNebulaDecoder.decode(rawJson) }
    val builtScene = withContext(Dispatchers.Default) { GalaxyNebulaSceneBuilder.build(doc, budget = 52_000) }
    return PreparedGalaxyNebula(
        scene = builtScene,
        gravityShells = null,
        gaussianResource = null,
        gaussianSplatCount = 0,
        sourceTag = sourceTag,
    )
}

private fun galaxyAccessibilityValue(
    scene: GalaxyNebulaScene,
    controller: GalaxyNebulaController,
): String {
    val focusName = when (controller.level) {
        GalaxyNavLevel.GALAXY -> if (controller.queryLabel.isNotEmpty()) controller.queryLabel else "L1 全域"
        GalaxyNavLevel.CLUSTER -> "L2 ${controller.activeCluster?.def?.name ?: ""}"
        GalaxyNavLevel.SUB -> "L3 ${controller.activeSub?.def?.name ?: ""}"
        GalaxyNavLevel.SYSTEM -> "L4 ${controller.activeSystem?.def?.name ?: ""}"
        GalaxyNavLevel.PLANET -> "L5 ${controller.activePlanet?.name ?: ""}"
    }
    return "${scene.clusters.size} 个星系，${scene.gravityPointCount} 个旋涡点云，焦点 $focusName，" +
        "旋转 ${controller.stageYawDeg.roundToInt()}°，缩放 ${(controller.stageZoom * 100f).roundToInt()}%"
}
