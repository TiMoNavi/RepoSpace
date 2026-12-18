package com.example.codegraphvolumetric.p4c71ae29.content

import android.util.Log
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.codegraphvolumetric.p4c71ae29.connection.PicoDiagramRepository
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
import com.example.codegraphvolumetric.p4c71ae29.visualization.galaxy3d.GalaxyNebulaController
import com.example.codegraphvolumetric.p4c71ae29.visualization.galaxy3d.GalaxyNebulaSpatialScene
import com.example.codegraphvolumetric.p4c71ae29.visualization.galaxy3d.PreparedGalaxyNebula
import com.example.codegraphvolumetric.p4c71ae29.visualization.galaxy3d.createGalaxyNebulaSpatialScene
import com.example.codegraphvolumetric.p4c71ae29.visualization.galaxy3d.loadPreparedGalaxyNebula
import com.example.codegraphvolumetric.p4c71ae29.visualization.stage.SHARED_WORKBENCH_FORWARD_Z
import com.example.codegraphvolumetric.p4c71ae29.visualization.stage.SHARED_WORKBENCH_TABLETOP_Y
import com.pico.spatial.core.ecs.Entity
import com.pico.spatial.core.ecs.ModelEntity
import com.pico.spatial.core.ecs.OpacityControllerComponent
import com.pico.spatial.core.ecs.TransformComponent
import com.pico.spatial.core.ecs.resource.BlendingMode
import com.pico.spatial.core.ecs.resource.GaussianSplattingResource
import com.pico.spatial.core.ecs.resource.MeshResource
import com.pico.spatial.core.ecs.resource.UnlitMaterial
import com.pico.spatial.core.math.Color4
import com.pico.spatial.core.math.EulerAngles
import com.pico.spatial.core.math.Vector3
import com.pico.spatial.ui.design.Text
import com.pico.spatial.ui.foundation.content.SpatialView
import com.pico.spatial.ui.foundation.gesture.detectSpatialDragGesture
import com.pico.spatial.ui.foundation.gesture.detectSpatialScaleGesture
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withContext

private const val GIANT_TAG = "GiantStageExperience"

// Floor-origin (0,0,0) MR Stage coordinates:
// Tree is ~1.5 m tall (0.33 m base * 4.55x), Galaxy is ~1.2 m tall (0.38 m base * 3.15x).
private const val TREE_GIANT_SCALE = 4.55f
private const val GALAXY_GIANT_SCALE = 2.55f
private val HOLOGRAM_CENTER = Vector3(-0.14f, 1.15f, -1.75f)

private const val HUD_TOP_ID = "giant_hud_top"
private const val HUD_RIGHT_ID = "giant_hud_right_modules"
private const val HUD_BOTTOM_ID = "giant_hud_bottom"
private const val HUD_VIDEO_ID = "giant_hud_video_placeholder"

private val PillWhite = Color(0xEAF7F9FC)
private val PillBlue = Color(0xFF2B7BFF)
private val PillInk = Color(0xFF1A2230)
private val PillMuted = Color(0xFF5D6B7E)

private enum class GiantStageMode(val label: String) {
    Tree("点云树 1.5m"),
    Galaxy("点云星云 1.2m"),
    Video("远程视频示意"),
}

private data class ModulePillItem(
    val index: Int,
    val label: String,
    val detail: String,
    val color: Color,
)

private class PreparedGiantAtlas(
    val scene: DependencyAtlasScene,
    val alignment: AtlasStageAlignment,
    val gaussianResource: GaussianSplattingResource?,
    val splatCount: Int,
    val pills: List<ModulePillItem>,
)

private class VolumetricFogRig(
    val root: Entity,
    private val layers: List<Triple<ModelEntity, MeshResource, UnlitMaterial>>,
) {
    fun setVisible(visible: Boolean) {
        root.components.get<TransformComponent>()?.setScaleVector(Vector3(if (visible) 1f else 0.0001f))
    }

    fun animate(elapsedSec: Float, visible: Boolean) {
        if (!visible) return
        layers.forEachIndexed { idx, (entity, _, mat) ->
            val pulse = 0.5f + 0.5f * sin(elapsedSec * (0.65f + idx * 0.25f) + idx * 1.4f)
            val baseOpacity = when (idx) {
                0 -> 0.085f
                1 -> 0.055f
                else -> 0.038f
            }
            mat.setOpacity(baseOpacity + pulse * 0.025f)
            entity.components.get<TransformComponent>()?.eulerAngles =
                EulerAngles(0f, elapsedSec * (4f + idx * 2.5f) * if (idx % 2 == 0) 1f else -1f, 0f)
        }
    }

    fun dispose() {
        layers.forEach { (entity, mesh, mat) ->
            entity.removeFromParent()
            if (entity.valid) entity.destroy()
            if (mesh.valid) mesh.close()
            if (mat.valid) mat.close()
        }
        root.removeFromParent()
        if (root.valid) root.destroy()
    }

    companion object {
        fun create(radiusMeters: Float): VolumetricFogRig {
            val root = Entity().apply {
                setName("giant_volumetric_fog_rig")
                components.set(TransformComponent())
            }
            val specs = listOf(
                Triple(radiusMeters * 0.62f, Color4(0.10f, 0.24f, 0.42f, 0.09f), Vector3(1.1f, 0.78f, 1.1f)),
                Triple(radiusMeters * 0.92f, Color4(0.18f, 0.12f, 0.38f, 0.06f), Vector3(1.25f, 0.85f, 1.25f)),
                Triple(radiusMeters * 1.22f, Color4(0.06f, 0.28f, 0.36f, 0.04f), Vector3(1.35f, 0.92f, 1.35f)),
            )
            val layers = specs.mapIndexed { idx, (r, color, squash) ->
                val mesh = MeshResource.createSphere(r)
                val initialAlpha = when (idx) {
                    0 -> 0.09f
                    1 -> 0.06f
                    else -> 0.04f
                }
                val mat = UnlitMaterial.create(BlendingMode.TRANSPARENT).apply {
                    setBaseColor(color)
                    setOpacity(initialAlpha)
                    setDepthWrite(false)
                    setApplyToneMapping(false)
                }
                val entity = ModelEntity(mesh, mat).apply {
                    setName("volumetric_fog_shell_$idx")
                    components.set(TransformComponent().setScaleVector(squash))
                }
                root.addChild(entity)
                Triple(entity, mesh, mat)
            }
            return VolumetricFogRig(root, layers)
        }
    }
}

private class GiantTreeRig(
    val root: Entity,
    val pitchPivot: Entity,
    val yawPivot: Entity,
    val points: AtlasNodePointRig,
    val gaussian: AtlasGaussianEntity?,
    val fog: VolumetricFogRig,
) {
    fun update(
        yawDeg: Float,
        pitchDeg: Float,
        zoom: Float,
        showFog: Boolean,
        showPoints: Boolean,
        focusedModule: Int?,
        visible: Boolean,
    ) {
        val effScale = if (visible) TREE_GIANT_SCALE * zoom else 0.0001f
        root.components.get<TransformComponent>()?.apply {
            setPosition(HOLOGRAM_CENTER)
            setScaleVector(Vector3(effScale))
        }
        pitchPivot.components.get<TransformComponent>()?.eulerAngles = EulerAngles(pitchDeg, 0f, 0f)
        yawPivot.components.get<TransformComponent>()?.eulerAngles = EulerAngles(0f, yawDeg, 0f)
        points.setState(showPoints = visible && showPoints, lodCompact = false, focusedModule = focusedModule)
        gaussian?.let { gs ->
            gs.setVisible(visible && showFog && focusedModule == null)
            gs.entity.components.get<OpacityControllerComponent>()?.opacity = if (visible && showFog) 0.78f else 0f
        }
        fog.setVisible(visible && showFog)
    }

    fun dispose(closeGaussian: Boolean) {
        fog.dispose()
        gaussian?.let { gs ->
            gs.entity.removeFromParent()
            if (gs.entity.valid) gs.entity.destroy()
            if (closeGaussian && gs.resource.valid) gs.resource.close()
        }
        points.dispose()
        root.removeFromParent()
        if (root.valid) root.destroy()
    }
}

@Composable
fun GiantStageExperience() {
    val context = LocalContext.current
    var mode by remember { mutableStateOf(GiantStageMode.Tree) }
    var preparedAtlas by remember { mutableStateOf<PreparedGiantAtlas?>(null) }
    var preparedGalaxy by remember { mutableStateOf<PreparedGalaxyNebula?>(null) }

    var yawDeg by remember { mutableFloatStateOf(-14f) }
    var pitchDeg by remember { mutableFloatStateOf(8f) }
    var zoom by remember { mutableFloatStateOf(1f) }
    var showVolumetricFog by remember { mutableStateOf(true) }
    var showPoints by remember { mutableStateOf(true) }
    var autoSpin by remember { mutableStateOf(true) }
    var focusedIndex by remember { mutableStateOf<Int?>(null) }
    var videoElapsedSec by remember { mutableFloatStateOf(0f) }

    var treeRig by remember { mutableStateOf<GiantTreeRig?>(null) }
    var galaxyHolder by remember { mutableStateOf<Entity?>(null) }
    var galaxyScene by remember { mutableStateOf<GalaxyNebulaSpatialScene?>(null) }
    val galaxyController = remember(preparedGalaxy) {
        preparedGalaxy?.let { GalaxyNebulaController(it.scene) }
    }
    var videoPanelEntity by remember { mutableStateOf<Entity?>(null) }
    var rightStackEntity by remember { mutableStateOf<Entity?>(null) }

    val latestAtlas = rememberUpdatedState(preparedAtlas)
    val latestGalaxy = rememberUpdatedState(preparedGalaxy)
    val latestTreeRig = rememberUpdatedState(treeRig)
    val latestGalaxyScene = rememberUpdatedState(galaxyScene)
    val latestGalaxyController = rememberUpdatedState(galaxyController)
    val latestMode = rememberUpdatedState(mode)
    val latestShowFog = rememberUpdatedState(showVolumetricFog)
    val latestShowPoints = rememberUpdatedState(showPoints)

    // Load bundled 3D Tree & 3D Galaxy payloads once
    LaunchedEffect(context) {
        runCatching {
            val raw = PicoDiagramRepository.readBundledRaw(context, "dependency-3d")
            val doc = withContext(Dispatchers.Default) { DependencyAtlasDecoder.decode(raw) }
            val built = withContext(Dispatchers.Default) { DependencyAtlasSceneBuilder.build(doc) }
            val alignment = computeAtlasStageAlignment(built)
            val center = alignment.toOffsetVector()
            val (ply, splats) = withContext(Dispatchers.Default) {
                buildAtlasGaussianPlyBuffer(built.pointVertices, built.pointCount, center)
            }
            val gs = runCatching {
                withContext(Dispatchers.IO) { GaussianSplattingResource.loadFromMemory(ply, "ply") }
            }.getOrNull()
            val filesByMod = IntArray(doc.modules.size)
            doc.files.forEach { f -> if (f.moduleIndex in filesByMod.indices) filesByMod[f.moduleIndex]++ }
            val pills = doc.modules.mapIndexed { idx, mod ->
                val c = built.moduleColors[idx]
                ModulePillItem(
                    index = idx,
                    label = mod.label,
                    detail = "${filesByMod[idx]} 文件 · 入 ${mod.fanIn} / 出 ${mod.fanOut}",
                    color = Color(c[0].coerceIn(0f, 1f), c[1].coerceIn(0f, 1f), c[2].coerceIn(0f, 1f), 1f),
                )
            }.sortedByDescending { item ->
                val mod = doc.modules[item.index]
                filesByMod[item.index] * 10 + mod.fanIn * 5 + mod.fanOut
            }.take(9)
            PreparedGiantAtlas(built, alignment, gs, splats, pills)
        }.onSuccess { preparedAtlas = it }
            .onFailure { Log.e(GIANT_TAG, "Failed to load giant tree", it) }
    }

    LaunchedEffect(context) {
        runCatching {
            val raw = PicoDiagramRepository.readBundledRaw(context, "galaxy-3d")
            loadPreparedGalaxyNebula(raw, "内置快照")
        }.onSuccess { preparedGalaxy = it }
            .onFailure { Log.e(GIANT_TAG, "Failed to load giant galaxy", it) }
    }

    // Gentle continuous turntable & volumetric fog pulse
    LaunchedEffect(Unit) {
        var lastNanos = 0L
        var elapsed = 0f
        while (isActive) {
            withFrameNanos { frameNanos ->
                if (lastNanos == 0L) lastNanos = frameNanos
                val dt = ((frameNanos - lastNanos) / 1_000_000_000f).coerceIn(0f, 0.05f)
                lastNanos = frameNanos
                elapsed += dt
                if (autoSpin && latestMode.value != GiantStageMode.Video) {
                    yawDeg = (yawDeg + dt * 7.5f) % 360f
                    if (latestMode.value == GiantStageMode.Galaxy) {
                        latestGalaxyController.value?.rotateStageBy(dt * 7.5f, 0f)
                    }
                }
                if (latestMode.value == GiantStageMode.Video) {
                    videoElapsedSec = elapsed
                }
                latestTreeRig.value?.fog?.animate(elapsed, latestMode.value == GiantStageMode.Tree && latestShowFog.value)
                val gScn = latestGalaxyScene.value
                val gCtrl = latestGalaxyController.value
                if (gScn != null && gCtrl != null && latestMode.value == GiantStageMode.Galaxy) {
                    gScn.stepFrame(
                        controller = gCtrl,
                        dtSeconds = dt,
                        elapsedSeconds = elapsed,
                        deskOffsetMeters = -(SHARED_WORKBENCH_TABLETOP_Y + 0.21f),
                        showShells = false,
                        showSplats = latestShowFog.value,
                        showPoints = latestShowPoints.value,
                        showLabels = false,
                        lodCompact = false,
                        activeSlots = emptyList(),
                    )
                }
            }
        }
    }

    DisposableEffect(Unit) {
        onDispose {
            latestTreeRig.value?.dispose(closeGaussian = true)
            latestGalaxyScene.value?.dispose(closeGaussianResource = true)
            latestAtlas.value?.gaussianResource?.let { if (it.valid) it.close() }
            latestGalaxy.value?.gaussianResource?.let { if (it.valid) it.close() }
        }
    }

    val galaxyPills = remember(preparedGalaxy) {
        preparedGalaxy?.scene?.clusters?.take(9)?.mapIndexed { idx, cluster ->
            val c = cluster.def.color
            ModulePillItem(
                index = idx,
                label = cluster.def.name,
                detail = "${cluster.systems.size} 恒星系 · 星云团",
                color = Color(c.r.coerceIn(0f, 1f), c.g.coerceIn(0f, 1f), c.b.coerceIn(0f, 1f), 1f),
            )
        }.orEmpty()
    }
    val activePills = when (mode) {
        GiantStageMode.Tree -> preparedAtlas?.pills.orEmpty()
        GiantStageMode.Galaxy -> galaxyPills
        GiantStageMode.Video -> emptyList()
    }

    val atlasReady = preparedAtlas
    val galaxyReady = preparedGalaxy
    val rotateBy = rememberUpdatedState<(Float, Float) -> Unit> { dx, dy ->
        autoSpin = false
        yawDeg += dx
        pitchDeg = (pitchDeg + dy).coerceIn(-25f, 40f)
        if (latestMode.value == GiantStageMode.Galaxy) {
            latestGalaxyController.value?.rotateStageBy(dx, dy)
        }
    }
    val scaleBy = rememberUpdatedState<(Float) -> Unit> { factor ->
        zoom = (zoom * factor).coerceIn(0.55f, 1.65f)
    }

    SpatialView(
        modifier = Modifier
            .fillMaxSize()
            .pointerInput(context) {
                detectSpatialDragGesture(context = context) { evt ->
                    rotateBy.value(evt.dragAmount.x * 0.26f, evt.dragAmount.y * 0.16f)
                }
            }
            .pointerInput(context) {
                detectSpatialScaleGesture(context = context) { evt ->
                    scaleBy.value(evt.scaleValue)
                }
            },
        initial = { content, attachments ->
            // Place floating MR frosted-pill HUD panels at floor-relative Stage coordinates
            attachments.entity(HUD_TOP_ID)?.let { top ->
                top.components.get<TransformComponent>()?.apply {
                    setPosition(Vector3(0f, 1.98f, -1.62f))
                    setScaleVector(Vector3(1.25f))
                }
                content.addEntity(top)
            }
            attachments.entity(HUD_RIGHT_ID)?.let { right ->
                right.components.get<TransformComponent>()?.apply {
                    setPosition(Vector3(0.92f, 1.15f, -1.52f))
                    eulerAngles = EulerAngles(0f, -22f, 0f)
                    setScaleVector(Vector3(1.15f))
                }
                content.addEntity(right)
                rightStackEntity = right
            }
            attachments.entity(HUD_BOTTOM_ID)?.let { bottom ->
                bottom.components.get<TransformComponent>()?.apply {
                    setPosition(Vector3(0f, 0.34f, -1.40f))
                    eulerAngles = EulerAngles(-12f, 0f, 0f)
                    setScaleVector(Vector3(1.20f))
                }
                content.addEntity(bottom)
            }
            attachments.entity(HUD_VIDEO_ID)?.let { video ->
                video.components.get<TransformComponent>()?.apply {
                    setPosition(HOLOGRAM_CENTER)
                    setScaleVector(Vector3(0.0001f))
                }
                content.addEntity(video)
                videoPanelEntity = video
            }
        },
        update = { content, _ ->
            // Mount giant 1.5 m tree once decoded
            if (treeRig == null && atlasReady != null) {
                val root = Entity().apply {
                    setName("giant_tree_stage_root")
                    components.set(TransformComponent().setPosition(HOLOGRAM_CENTER))
                }
                val pitch = Entity().apply { components.set(TransformComponent()) }
                val yaw = Entity().apply { components.set(TransformComponent()) }
                val fog = VolumetricFogRig.create(radiusMeters = 0.22f)
                root.addChild(fog.root)
                root.addChild(pitch)
                pitch.addChild(yaw)

                val gs = atlasReady.gaussianResource?.let { res ->
                    createAtlasGaussianEntity(res, atlasReady.splatCount).also { yaw.addChild(it.entity) }
                }
                val pts = createAtlasNodePointRig(atlasReady.scene, atlasReady.alignment.toOffsetVector())
                yaw.addChild(pts.root)
                content.addEntity(root)
                treeRig = GiantTreeRig(root, pitch, yaw, pts, gs, fog)
            }

            // Mount giant 1.2 m galaxy once decoded (no outer translucent sphere shells, matching Web)
            if (galaxyScene == null && galaxyReady != null) {
                val holder = Entity().apply {
                    setName("giant_galaxy_stage_holder")
                    components.set(TransformComponent().setPosition(HOLOGRAM_CENTER))
                }
                val gScene = createGalaxyNebulaSpatialScene(galaxyReady)
                holder.addChild(gScene.root)
                content.addEntity(holder)
                galaxyHolder = holder
                galaxyScene = gScene
            }

            treeRig?.update(
                yawDeg = yawDeg,
                pitchDeg = pitchDeg,
                zoom = zoom,
                showFog = showVolumetricFog,
                showPoints = showPoints,
                focusedModule = focusedIndex,
                visible = mode == GiantStageMode.Tree,
            )

            galaxyHolder?.components?.get<TransformComponent>()?.apply {
                val showGalaxy = mode == GiantStageMode.Galaxy
                val gScale = if (showGalaxy) GALAXY_GIANT_SCALE * zoom else 0.0001f
                setPosition(
                    Vector3(
                        HOLOGRAM_CENTER.x,
                        HOLOGRAM_CENTER.y,
                        HOLOGRAM_CENTER.z - SHARED_WORKBENCH_FORWARD_Z * gScale,
                    ),
                )
                setScaleVector(Vector3(gScale))
            }

            videoPanelEntity?.components?.get<TransformComponent>()?.apply {
                setPosition(HOLOGRAM_CENTER)
                setScaleVector(Vector3(if (mode == GiantStageMode.Video) 1.45f * zoom else 0.0001f))
            }
            rightStackEntity?.components?.get<TransformComponent>()?.setScaleVector(
                Vector3(if (mode == GiantStageMode.Video) 0.0001f else 1.15f),
            )
        },
        attachments = {
            // 1. Top floating frosted pill bar (matching reference photo)
            AttachmentPanel(id = HUD_TOP_ID, size = IntSize(1360, 108)) {
                Row(
                    modifier = Modifier
                        .fillMaxSize()
                        .clip(RoundedCornerShape(54.dp))
                        .background(PillWhite)
                        .padding(horizontal = 28.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Column {
                        Text(
                            "代码依赖 Atlas · MR",
                            fontSize = 20.sp,
                            fontWeight = FontWeight.Bold,
                            color = PillInk,
                        )
                        val subtitle = when (mode) {
                            GiantStageMode.Tree -> "${preparedAtlas?.scene?.pointCount ?: 0} 点 · 1.5m 体积雾点云树"
                            GiantStageMode.Galaxy -> "${preparedGalaxy?.scene?.clusters?.size ?: 0} 星系团 · 1.2m 引力星云"
                            GiantStageMode.Video -> "远程开发桌面视频流占位示意"
                        }
                        Text(subtitle, fontSize = 13.sp, color = PillMuted)
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        GiantStageMode.entries.forEach { tab ->
                            val selected = mode == tab
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(32.dp))
                                    .background(if (selected) PillBlue else Color(0x181A2230))
                                    .clickable {
                                        mode = tab
                                        focusedIndex = null
                                    }
                                    .padding(horizontal = 22.dp, vertical = 12.dp),
                            ) {
                                Text(
                                    tab.label,
                                    fontSize = 16.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = if (selected) Color.White else PillInk,
                                )
                            }
                        }
                    }
                }
            }

            // 2. Right floating borderless module pill stack (no outer card, matching reference photo)
            AttachmentPanel(id = HUD_RIGHT_ID, size = IntSize(480, 1180)) {
                Column(
                    modifier = Modifier.fillMaxSize().padding(vertical = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    activePills.forEach { item ->
                        val selected = focusedIndex == item.index
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(22.dp))
                                .background(if (selected) PillBlue else PillWhite)
                                .clickable {
                                    val next = if (selected) null else item.index
                                    focusedIndex = next
                                    if (mode == GiantStageMode.Galaxy) {
                                        val ctrl = galaxyController
                                        val cluster = next?.let { preparedGalaxy?.scene?.clusters?.getOrNull(it) }
                                        if (cluster != null) ctrl?.selectCluster(cluster) else ctrl?.selectGalaxy()
                                    }
                                }
                                .padding(horizontal = 22.dp, vertical = 16.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(14.dp),
                        ) {
                            Box(
                                Modifier
                                    .size(14.dp)
                                    .clip(CircleShape)
                                    .background(if (selected) Color.White else item.color),
                            )
                            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(
                                    item.label,
                                    fontSize = 20.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = if (selected) Color.White else PillInk,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    item.detail,
                                    fontSize = 14.sp,
                                    color = if (selected) Color(0xE0FFFFFF) else PillMuted,
                                    maxLines = 1,
                                )
                            }
                        }
                    }
                }
            }

            // 3. Bottom floating frosted control pill bar (matching reference photo)
            AttachmentPanel(id = HUD_BOTTOM_ID, size = IntSize(1340, 116)) {
                Row(
                    modifier = Modifier
                        .fillMaxSize()
                        .clip(RoundedCornerShape(58.dp))
                        .background(PillWhite)
                        .padding(horizontal = 24.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterHorizontally),
                ) {
                    HudPillButton("缩小 -", active = false) {
                        zoom = (zoom * 0.86f).coerceIn(0.55f, 1.65f)
                    }
                    HudPillButton("归位 ${(zoom * 100f).roundToInt()}%", active = false) {
                        zoom = 1f
                        yawDeg = -14f
                        pitchDeg = 8f
                        focusedIndex = null
                    }
                    HudPillButton("放大 +", active = false) {
                        zoom = (zoom * 1.15f).coerceIn(0.55f, 1.65f)
                    }
                    HudPillButton(
                        if (showVolumetricFog) "体积雾: 开" else "体积雾: 关",
                        active = showVolumetricFog,
                    ) { showVolumetricFog = !showVolumetricFog }
                    HudPillButton(
                        if (showPoints) "点云: 开" else "点云: 关",
                        active = showPoints,
                    ) { showPoints = !showPoints }
                    HudPillButton(
                        if (autoSpin) "旋转: 开" else "旋转: 关",
                        active = autoSpin,
                    ) { autoSpin = !autoSpin }
                }
            }

            // 4. Clean 16:9 spatial video placeholder screen (replaces Moonlight)
            AttachmentPanel(id = HUD_VIDEO_ID, size = IntSize(1600, 900)) {
                VideoPlaceholderSurface(elapsedSec = videoElapsedSec)
            }
        },
    )
}

@Composable
private fun HudPillButton(label: String, active: Boolean, onClick: () -> Unit) {
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(36.dp))
            .background(if (active) PillBlue else Color(0x161A2230))
            .clickable(onClick = onClick)
            .padding(horizontal = 24.dp, vertical = 14.dp),
    ) {
        Text(
            label,
            fontSize = 18.sp,
            fontWeight = FontWeight.SemiBold,
            color = if (active) Color.White else PillInk,
        )
    }
}

@Composable
private fun VideoPlaceholderSurface(elapsedSec: Float) {
    val shape = RoundedCornerShape(36.dp)
    Box(
        modifier = Modifier
            .fillMaxSize()
            .clip(shape)
            .background(Brush.verticalGradient(listOf(Color(0xEE101824), Color(0xF5070B12)))),
    ) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            val w = size.width
            val h = size.height
            drawCircle(
                brush = Brush.radialGradient(
                    colors = listOf(Color(0x5538BDF8), Color.Transparent),
                    center = Offset(w * 0.25f, h * 0.3f),
                    radius = w * 0.45f,
                ),
            )
            drawCircle(
                brush = Brush.radialGradient(
                    colors = listOf(Color(0x558B5CF6), Color.Transparent),
                    center = Offset(w * 0.78f, h * 0.72f),
                    radius = w * 0.45f,
                ),
            )
            // Subtle animated scan/progress bar
            val progress = (elapsedSec * 0.08f) % 1f
            drawLine(
                color = Color(0x33FFFFFF),
                start = Offset(w * 0.08f, h * 0.88f),
                end = Offset(w * 0.92f, h * 0.88f),
                strokeWidth = 6f,
            )
            drawLine(
                color = Color(0xFF38BDF8),
                start = Offset(w * 0.08f, h * 0.88f),
                end = Offset(w * (0.08f + 0.84f * progress), h * 0.88f),
                strokeWidth = 6f,
            )
        }
        Column(
            modifier = Modifier.align(Alignment.Center),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(18.dp),
        ) {
            Box(
                modifier = Modifier
                    .size(112.dp)
                    .clip(CircleShape)
                    .background(Color(0x3338BDF8)),
                contentAlignment = Alignment.Center,
            ) {
                Text("▶", fontSize = 48.sp, color = Color.White)
            }
            Text(
                "远程开发桌面 · 视频流占位示意",
                fontSize = 36.sp,
                fontWeight = FontWeight.Bold,
                color = Color(0xFFF3F7FF),
            )
            Text(
                "4K 90Hz 低延迟串流区域 · 演示视频接入位",
                fontSize = 20.sp,
                color = Color(0xFFA5B8CF),
            )
        }
    }
}
