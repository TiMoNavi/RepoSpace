package com.example.codegraphvolumetric.p4c71ae29.visualization.galaxy3d

import android.util.Log
import androidx.compose.foundation.background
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
import androidx.compose.ui.unit.dp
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
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withContext

private const val GALAXY_PANEL_TAG = "GalaxyNebulaPanel"

@Composable
internal fun GalaxyNebulaPanel(
    prepared: PreparedGalaxyNebula?,
    loadError: String?,
    yawDeg: Float,
    pitchDeg: Float,
    zoom: Float,
    onRotateDelta: (Float, Float) -> Unit,
    onZoomFactor: (Float) -> Unit,
    onResetView: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    var showGravityShell by remember { mutableStateOf(true) }
    var showVolumetricSplats by remember { mutableStateOf(true) }
    var showCrispPoints by remember { mutableStateOf(true) }
    var showLabels by remember { mutableStateOf(true) }
    var compactLod by remember { mutableStateOf(false) }
    var focusedGalaxyIndex by remember { mutableStateOf<Int?>(null) }
    var activeScene by remember { mutableStateOf<GalaxyNebulaSpatialScene?>(null) }
    val currentScene = rememberUpdatedState(activeScene)
    val rotateCallback = rememberUpdatedState(onRotateDelta)
    val zoomCallback = rememberUpdatedState(onZoomFactor)

    LaunchedEffect(activeScene, showGravityShell, showCrispPoints) {
        if (activeScene == null) return@LaunchedEffect
        var startNanos = 0L
        while (isActive) {
            withFrameNanos { frameNanos ->
                if (startNanos == 0L) startNanos = frameNanos
                val elapsed = (frameNanos - startNanos) / 1_000_000_000f
                currentScene.value?.animateBreathing(elapsed, showGravityShell)
            }
        }
    }

    DisposableEffect(Unit) {
        onDispose {
            currentScene.value?.dispose(closeGaussianResource = false)
            activeScene = null
        }
    }

    if (prepared == null) {
        Box(modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Text(
                loadError?.let { "星系星云图谱加载失败 · $it" }
                    ?: "正在构建星系星云点云、三层引力透镜球壳与暗雾工作台…",
                style = typography.bodyMedium,
                color = colorScheme.labelSecondary,
            )
        }
        return
    }

    val built = prepared.built
    val meta = built.document.meta

    Box(
        modifier = modifier
            .clip(RoundedCornerShape(24.dp))
            .semantics { contentDescription = "原生 3D 星系星云知识图谱（纯点云 + 球面引力场 + 暗雾工作台）" },
    ) {
        SpatialView(
            modifier = Modifier
                .fillMaxSize()
                .pointerInput(context) {
                    detectSpatialDragGesture(
                        context = context,
                        onDrag = { evt ->
                            rotateCallback.value(evt.dragAmount.x * 0.26f, evt.dragAmount.y * 0.18f)
                        },
                    )
                }
                .pointerInput(context) {
                    detectSpatialScaleGesture(
                        context = context,
                        onScale = { evt -> zoomCallback.value(evt.scaleValue) },
                    )
                },
            initial = { content, attachments ->
                currentScene.value?.dispose(closeGaussianResource = false)
                val scene = createGalaxyNebulaSpatialScene(prepared)
                activeScene = scene
                scene.root.components.set(
                    AccessibilityComponent(
                        label = "Archify Galaxy Nebula 3D point cloud & spherical gravity shells",
                        value = galaxyAccessibilityValue(built, yawDeg, zoom, focusedGalaxyIndex),
                    ).apply { isAccessibilityElement = true },
                )
                content.addEntity(scene.root)
                content.setAccessibilityActions(scene.root, "codegraph.galaxy-3d") {
                    customActions = listOf(
                        CustomAccessibilityAction("向左旋转 (Rotate left)") {
                            rotateCallback.value(-22f, 0f)
                            true
                        },
                        CustomAccessibilityAction("向右旋转 (Rotate right)") {
                            rotateCallback.value(22f, 0f)
                            true
                        },
                        CustomAccessibilityAction("切换球面引力壳 (Toggle gravity shells)") {
                            showGravityShell = !showGravityShell
                            true
                        },
                        CustomAccessibilityAction("切换星系聚焦 (Cycle galaxy focus)") {
                            val count = built.galaxyBuckets.size
                            focusedGalaxyIndex = when {
                                count == 0 -> null
                                focusedGalaxyIndex == null -> 0
                                focusedGalaxyIndex!! + 1 < count -> focusedGalaxyIndex!! + 1
                                else -> null
                            }
                            true
                        },
                        CustomAccessibilityAction("重置视角 (Reset view)") {
                            focusedGalaxyIndex = null
                            onResetView()
                            true
                        },
                    )
                }
                built.labels.forEach { anchor ->
                    attachments.entity(anchor.attachmentId)?.let { panel ->
                        val pos = anchor.centerMeters.plus(Vector3(0f, anchor.labelOffsetMeters, 0f))
                        scene.attachPanel(anchor.galaxyIndex, panel, pos)
                    }
                }
                scene.updateState(
                    yawDeg = yawDeg,
                    pitchDeg = pitchDeg,
                    zoom = zoom,
                    showShells = showGravityShell,
                    showSplats = showVolumetricSplats,
                    showPoints = showCrispPoints,
                    showLabels = showLabels,
                    lodCompact = compactLod,
                    focusedGalaxy = focusedGalaxyIndex,
                )
                Log.i(GALAXY_PANEL_TAG, "mounted GalaxyNebulaSpatialScene source=${prepared.sourceTag}")
            },
            update = { _, _ ->
                activeScene?.let { scene ->
                    scene.updateState(
                        yawDeg = yawDeg,
                        pitchDeg = pitchDeg,
                        zoom = zoom,
                        showShells = showGravityShell,
                        showSplats = showVolumetricSplats,
                        showPoints = showCrispPoints,
                        showLabels = showLabels,
                        lodCompact = compactLod,
                        focusedGalaxy = focusedGalaxyIndex,
                    )
                    scene.root.components.get<AccessibilityComponent>()?.value =
                        galaxyAccessibilityValue(built, yawDeg, zoom, focusedGalaxyIndex)
                }
            },
            attachments = {
                built.labels.forEach { anchor ->
                    AttachmentPanel(id = anchor.attachmentId) {
                        val isFocused = focusedGalaxyIndex == anchor.galaxyIndex
                        Chip(
                            modifier = Modifier.semantics {
                                contentDescription = "${anchor.name}，${anchor.detail}"
                            },
                            label = {
                                Column(verticalArrangement = Arrangement.spacedBy(1.dp)) {
                                    Text(
                                        text = if (isFocused) "★ ${anchor.name} (L2 展开)" else anchor.name,
                                        style = if (anchor.isGrand || isFocused) typography.labelLarge else typography.labelMedium,
                                        fontWeight = if (anchor.isGrand || isFocused) FontWeight.Bold else FontWeight.Medium,
                                        maxLines = 1,
                                    )
                                    Text(
                                        text = anchor.detail,
                                        style = typography.labelSmall,
                                        color = colorScheme.labelSecondary,
                                        maxLines = 1,
                                    )
                                }
                            },
                            onClick = {
                                focusedGalaxyIndex = if (isFocused) null else anchor.galaxyIndex
                            },
                        )
                    }
                }
            },
        )

        // Top L1/L2 Galaxy quick-focus selector bar
        Row(
            modifier = Modifier
                .align(Alignment.TopStart)
                .padding(start = 16.dp, top = 12.dp, end = 16.dp)
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Chip(
                modifier = Modifier.semantics { contentDescription = "galaxy_focus_all" },
                label = {
                    Text(
                        if (focusedGalaxyIndex == null) "● L1 全域星系 (${built.galaxyBuckets.size})"
                        else "返回 L1 全域",
                    )
                },
                onClick = { focusedGalaxyIndex = null },
            )
            built.galaxyBuckets.forEach { bucket ->
                val selected = focusedGalaxyIndex == bucket.galaxyIndex
                val swatch = Color(bucket.colorRgb[0], bucket.colorRgb[1], bucket.colorRgb[2], 1f)
                Chip(
                    modifier = Modifier.semantics { contentDescription = "galaxy_focus_${bucket.galaxyIndex}" },
                    label = {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(5.dp),
                        ) {
                            Box(Modifier.size(8.dp).clip(CircleShape).background(swatch))
                            Text(if (selected) "★ ${bucket.name}" else bucket.name, style = typography.labelMedium)
                        }
                    },
                    onClick = {
                        focusedGalaxyIndex = if (selected) null else bucket.galaxyIndex
                    },
                )
            }
        }

        // Bottom-left status legend
        Row(
            modifier = Modifier.align(Alignment.BottomStart).padding(start = 16.dp, bottom = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Chip(
                label = {
                    val gsText = if (prepared.gaussianResource != null) " + ${prepared.gaussianSplatCount} 3DGS" else ""
                    val cycleText = if (meta.cycleCount > 0) " · ${meta.cycleCount} 越权红弧" else ""
                    Text("${built.galaxyBuckets.size} 星系 · ${built.totalPointCount} 点 (0三角面)$gsText$cycleText · ${prepared.sourceTag}")
                },
                onClick = null,
            )
        }

        // Bottom-right layer & performance LOD toggles
        Row(
            modifier = Modifier.align(Alignment.BottomEnd).padding(end = 16.dp, bottom = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Chip(
                modifier = Modifier.semantics { contentDescription = "toggle_galaxy_gravity_shell" },
                label = { Text(if (showGravityShell) "引力球壳: 开" else "引力球壳: 关") },
                onClick = { showGravityShell = !showGravityShell },
            )
            if (prepared.gaussianResource != null) {
                Chip(
                    modifier = Modifier.semantics { contentDescription = "toggle_galaxy_splats" },
                    label = { Text(if (showVolumetricSplats) "体积星核: 开" else "体积星核: 关") },
                    onClick = { showVolumetricSplats = !showVolumetricSplats },
                )
            }
            Chip(
                modifier = Modifier.semantics { contentDescription = "toggle_galaxy_points" },
                label = { Text(if (showCrispPoints) "星系点云: 开" else "星系点云: 关") },
                onClick = { showCrispPoints = !showCrispPoints },
            )
            Chip(
                modifier = Modifier.semantics { contentDescription = "toggle_galaxy_lod" },
                label = { Text(if (compactLod) "权重LOD: 精简" else "权重LOD: 完整") },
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

internal suspend fun loadPreparedGalaxyNebula(
    rawJson: String,
    sourceTag: String,
): PreparedGalaxyNebula {
    val doc = withContext(Dispatchers.Default) { GalaxyNebulaDecoder.decode(rawJson) }
    val built = withContext(Dispatchers.Default) { GalaxyNebulaSceneBuilder.build(doc) }
    val shells = withContext(Dispatchers.Default) {
        GravityFieldShellBuilder.prepareBitmapsFromWells(
            wells = built.gravityWells,
            baseRadius = GALAXY_R0_METERS,
        )
    }
    val (plyBuf, splatCount) = withContext(Dispatchers.Default) {
        GalaxyNebulaSceneBuilder.buildGalaxyGaussianPlyBuffer(built)
    }
    val gsResource = runCatching {
        withContext(Dispatchers.IO) {
            GaussianSplattingResource.loadFromMemory(plyBuf, "ply")
        }
    }.onFailure { err ->
        Log.w(GALAXY_PANEL_TAG, "Galaxy 3DGS fallback to pure RawMesh POINTS", err)
    }.getOrNull()
    return PreparedGalaxyNebula(
        built = built,
        gravityShells = shells,
        gaussianResource = gsResource,
        gaussianSplatCount = splatCount,
        sourceTag = sourceTag,
    )
}

private fun galaxyAccessibilityValue(
    built: BuiltGalaxyNebulaScene,
    yawDeg: Float,
    zoom: Float,
    focusedGalaxyIndex: Int?,
): String {
    val focusName = focusedGalaxyIndex?.let { built.galaxyBuckets.getOrNull(it)?.name } ?: "L1 全域"
    return "${built.galaxyBuckets.size} 个星系，${built.totalPointCount} 个纯点云顶点，焦点 $focusName，旋转 ${yawDeg.roundToInt()}°，缩放 ${(zoom * 100f).roundToInt()}%"
}
