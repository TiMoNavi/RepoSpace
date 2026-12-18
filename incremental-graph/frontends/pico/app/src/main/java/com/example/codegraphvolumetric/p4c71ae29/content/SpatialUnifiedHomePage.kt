package com.example.codegraphvolumetric.p4c71ae29.content

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.example.codegraphvolumetric.p4c71ae29.connection.BackendDiagrams
import com.example.codegraphvolumetric.p4c71ae29.connection.DemoFrame
import com.example.codegraphvolumetric.p4c71ae29.connection.DemoReplay
import com.example.codegraphvolumetric.p4c71ae29.connection.DemoStage
import com.example.codegraphvolumetric.p4c71ae29.visualization.celesketch.CelesketchSpatialStage
import com.example.codegraphvolumetric.p4c71ae29.visualization.celesketch.CelesketchStageController
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.CelesketchDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.ArchitectureDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.DependencyAtlasDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.DependencyAtlas3DDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.DiagramJsonDecoder
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.GalaxyNebulaDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.InfiniteSpatialCanvas
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.NodeInspection
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.PlanarDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.PlanarDiagramSpatialStage
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.SpatialLayerZ
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.SpatialLayeredCard
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.VisualizationData
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.rememberInfiniteCanvasState
import com.example.codegraphvolumetric.p4c71ae29.NIGHT_STAGE_ID
import com.pico.spatial.ui.design.Button
import com.pico.spatial.ui.design.ButtonDefaults
import com.pico.spatial.ui.platform.containers.LocalSpatialNavigator
import com.pico.spatial.ui.platform.containers.StageStyle
import com.pico.spatial.ui.design.Chip
import com.pico.spatial.ui.design.PicoTheme
import com.pico.spatial.ui.design.Text
import com.pico.spatial.ui.design.TitleAlignment
import com.pico.spatial.ui.design.TitleBar
import com.pico.spatial.ui.design.ToggleableChip
import com.pico.spatial.ui.design.windows.Subwindow
import com.pico.spatial.ui.design.windows.SubwindowPlacement
import com.pico.spatial.ui.design.windows.Toolbar
import com.pico.spatial.ui.design.windows.ToolbarDefaults
import com.pico.spatial.ui.foundation.layout.zOffset
import com.pico.spatial.ui.foundation.material.backgroundMaterial
import com.pico.spatial.ui.platform.Material
import com.pico.spatial.ui.platform.containers.LocalWindowContainerParamsUpdater
import kotlinx.coroutines.launch
import kotlinx.coroutines.delay
import org.json.JSONObject
import kotlin.math.roundToInt

/**
 * Unified frameless PICO Spatial UI combining:
 * 1. `CodeGraphPlanarCanvas` frameless multi-layer Z planar look & controls
 * 2. Latest `frontends/android` dataset (all 13 bundled JSON diagrams + live Archify 4173 SSE sync)
 * 3. Native PICO Spatial 3D Celesketch workbench (plus 3D Dependency Tree & 3D Galaxy Nebula)
 */
@Composable
fun SpatialUnifiedHomePage() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val windowUpdater = LocalWindowContainerParamsUpdater.current

    // Frameless spatial mode by default (no outer system glass frame; cards float in multi-layer Z space)
    var framelessMode by remember { mutableStateOf(true) }
    var nightDimMode by remember { mutableStateOf(true) }
    val spatialNavigator = LocalSpatialNavigator.current

    // Drive native PICO OS 6 Mixed-MR passthrough dimming via Stage(brightness = Brightness.Dark, style = StageStyle.Mixed)
    LaunchedEffect(nightDimMode) {
        runCatching {
            if (nightDimMode) {
                spatialNavigator.openStage(id = NIGHT_STAGE_ID, style = StageStyle.Mixed)
            } else {
                spatialNavigator.closeStage()
            }
        }
    }
    var depthLayersEnabled by remember { mutableStateOf(true) }
    var showParallaxGrid by remember { mutableStateOf(true) }
    var celesketch3DMode by remember { mutableStateOf(true) }

    LaunchedEffect(framelessMode) {
        runCatching { windowUpdater.toggleMaterialBackground(!framelessMode) }
    }

    val bundledResult = remember(context) { runCatching { DiagramJsonDecoder.loadFromAssets(context) } }
    var data by remember(context) { mutableStateOf<VisualizationData?>(bundledResult.getOrNull()) }
    var selectedIndex by remember { mutableIntStateOf(0) }
    var inspectedNode by remember { mutableStateOf<NodeInspection?>(null) }
    var sourceLabel by remember { mutableStateOf("Android 最新快照") }
    var liveConnected by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    var volumetricResetSignal by remember { mutableIntStateOf(0) }
    var idealDiagram by remember { mutableStateOf<ArchitectureDiagram?>(null) }
    var highlightedModules by remember { mutableStateOf<Set<String>>(emptySet()) }
    var updateNotice by remember { mutableStateOf<String?>(null) }
    // Offline demo replay of real backend captures (assets/demo). Starts by itself when no backend answers.
    var demoStages by remember { mutableStateOf<List<DemoStage>>(emptyList()) }
    var demoIndex by remember { mutableStateOf<Int?>(null) }
    var demoFrame by remember { mutableStateOf<DemoFrame?>(null) }
    var demoPlaying by remember { mutableStateOf(false) }
    var demoDismissed by remember { mutableStateOf(false) }
    var liveFailed by remember { mutableStateOf(false) }
    val idealCanvasState = rememberInfiniteCanvasState()
    val atlasCanvasState = rememberInfiniteCanvasState()

    val canvasState = rememberInfiniteCanvasState()
    val celesketchController = remember { CelesketchStageController() }
    val diagrams: List<PlanarDiagram> = data?.planarDiagrams.orEmpty()
    val currentDiagram = diagrams.getOrNull(selectedIndex.coerceIn(0, (diagrams.size - 1).coerceAtLeast(0)))

    val isCelesketch3D = currentDiagram is CelesketchDiagram && celesketch3DMode
    val isVolumetric3D = currentDiagram is DependencyAtlas3DDiagram || currentDiagram is GalaxyNebulaDiagram

    suspend fun syncOnce() {
        refreshing = true
        runCatching { BackendDiagrams.load(cached = diagrams) }
            .onSuccess { remote ->
                val activeType = currentDiagram?.envelope?.diagramType
                data = VisualizationData(remote)
                if (activeType == null || activeType == "dependency-atlas") {
                    val architectureIndex = remote.indexOfFirst { it is ArchitectureDiagram }
                    if (architectureIndex >= 0) selectedIndex = architectureIndex
                } else if (activeType != null) {
                    val preserved = remote.indexOfFirst { it.envelope.diagramType == activeType }
                    if (preserved >= 0) selectedIndex = preserved
                }
                val client = com.example.codegraphvolumetric.p4c71ae29.connection.PicoDiagramRepository.backendClient
                val idealRaw = BackendDiagrams.fetchIdealPlan()?.rawJson
                val driftRaw = runCatching { client.fetchDrift().rawJson }.getOrNull()
                idealDiagram = idealRaw?.let { DiagramJsonDecoder.decodeIdealPlan(it, driftRaw) }
                sourceLabel = "实时服务 ${BackendDiagrams.activeEndpoint.orEmpty()}"
                liveFailed = false
            }
            .onFailure { liveFailed = true }
        refreshing = false
    }

    // Event bursts (SSE catch-up replays history on connect) collapse into one running sync plus one rerun,
    // so the headset never queues dozens of multi-megabyte reloads.
    var syncAgain by remember { mutableStateOf(false) }
    suspend fun syncFromBackend() {
        if (demoIndex != null) return
        if (refreshing) { syncAgain = true; return }
        do {
            syncAgain = false
            syncOnce()
        } while (syncAgain && demoIndex == null)
    }

    fun deferDriftAndRefresh(id: String, refresh: suspend () -> Unit) {
        scope.launch {
            runCatching {
                com.example.codegraphvolumetric.p4c71ae29.connection.PicoDiagramRepository.backendClient
                    .deferDriftEmpty(id)
            }.onSuccess { refresh() }
        }
    }

    LaunchedEffect(context) {
        syncFromBackend()
        BackendDiagrams.observeLiveUpdates(
            onConnectionChanged = { connected, endpoint ->
                liveConnected = connected
                if (connected && !endpoint.isNullOrBlank()) {
                    sourceLabel = "SSE 实时同步 $endpoint"
                }
            },
        ) { event ->
            if (demoIndex != null || event.event == "history") return@observeLiveUpdates
            if (event.event == "update") {
                val payload = runCatching { JSONObject(event.data) }.getOrNull()
                val paths = listOf("changed", "files", "projectFiles").flatMap { key ->
                    val values = payload?.optJSONArray(key) ?: return@flatMap emptyList()
                    (0 until values.length()).mapNotNull { index ->
                        val value = values.opt(index)
                        (value as? String ?: (value as? JSONObject)?.optString("path")).orEmpty().takeIf(String::isNotBlank)
                    }
                }
                val modules = diagrams.filterIsInstance<DependencyAtlasDiagram>().firstOrNull()?.atlas?.modules.orEmpty()
                val hits = paths.flatMap { changed ->
                    val clean = changed.replace('\\', '/').removePrefix("./")
                    modules.filter { module ->
                        val path = module.path.trimEnd('/')
                        path.isNotEmpty() && (clean == path || clean.startsWith("$path/"))
                    }
                }.distinctBy { it.id }
                if (hits.isNotEmpty()) {
                    highlightedModules = hits.flatMap { listOf(it.id, it.path) }.toSet()
                    updateNotice = "AI 刚修改了 ${hits.first().label}"
                }
            }
            syncFromBackend()
        }
    }

    // ---- offline demo: stages come from assets, so this works with no backend and no network ----
    LaunchedEffect(context) { demoStages = DemoReplay.stages(context) }
    LaunchedEffect(liveFailed, demoStages) {
        if (liveFailed && !demoDismissed && demoIndex == null && demoStages.isNotEmpty()) {
            demoIndex = 0
            demoPlaying = true
        }
    }
    LaunchedEffect(demoIndex) {
        val index = demoIndex ?: return@LaunchedEffect
        val stage = demoStages.getOrNull(index) ?: return@LaunchedEffect
        val frame = DemoReplay.frame(context, stage)   // decoded on Dispatchers.IO, 100-ish KB per stage
        if (frame.diagrams.isEmpty()) return@LaunchedEffect
        val activeType = currentDiagram?.envelope?.diagramType
        demoFrame = frame
        data = VisualizationData(frame.diagrams)
        val keep = frame.diagrams.indexOfFirst { it.envelope.diagramType == activeType }
        selectedIndex = when {
            keep >= 0 -> keep
            else -> frame.diagrams.indexOfFirst { it is ArchitectureDiagram }.coerceAtLeast(0)
        }
        idealDiagram = frame.idealRaw?.let { raw ->
            runCatching { DiagramJsonDecoder.decodeIdealPlan(raw, frame.driftRaw) }.getOrNull()
        }
        sourceLabel = "离线演示 · 真实后端捕获 · ${stage.label}"
        val modules = frame.diagrams.filterIsInstance<DependencyAtlasDiagram>().firstOrNull()?.atlas?.modules.orEmpty()
        val hits = stage.changedFiles.flatMap { changed ->
            val clean = changed.replace('\\', '/').removePrefix("./")
            modules.filter { module ->
                val path = module.path.trimEnd('/')
                path.isNotEmpty() && (clean == path || clean.startsWith("$path/"))
            }
        }.distinctBy { it.id }
        if (hits.isNotEmpty()) {
            highlightedModules = hits.flatMap { listOf(it.id, it.path) }.toSet()
            updateNotice = "AI 刚修改了 ${hits.first().label}"
        }
    }
    LaunchedEffect(demoPlaying, demoIndex) {
        val index = demoIndex ?: return@LaunchedEffect
        if (demoPlaying && index < demoStages.size - 1) {
            delay(7_000)
            demoIndex = index + 1
        } else if (demoPlaying) {
            demoPlaying = false
        }
    }

    LaunchedEffect(updateNotice) {
        if (updateNotice != null) {
            delay(2_000)
            updateNotice = null
            highlightedModules = emptySet()
        }
    }

    Box(modifier = Modifier.fillMaxSize()) {
        when (currentDiagram) {
            null -> {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    SpatialLayeredCard(depthEnabled = depthLayersEnabled) {
                        Text(
                            text = bundledResult.exceptionOrNull()?.message ?: "正在加载空间图谱…",
                            style = PicoTheme.typography.titleMedium,
                            color = PicoTheme.colorScheme.labelPrimary,
                            modifier = Modifier.padding(24.dp),
                        )
                    }
                }
            }

            is CelesketchDiagram -> {
                if (celesketch3DMode) {
                    CelesketchSpatialStage(
                        documentJson = currentDiagram.documentJson,
                        depthEnabled = depthLayersEnabled,
                        controller = celesketchController,
                        onInspectNode = { inspectedNode = it },
                        modifier = Modifier.fillMaxSize(),
                    )
                } else {
                    InfiniteSpatialCanvas(
                        state = canvasState,
                        depthEnabled = depthLayersEnabled,
                        showGrid = showParallaxGrid,
                        modifier = Modifier.fillMaxSize(),
                    ) {
                        PlanarDiagramSpatialStage(
                            diagram = currentDiagram,
                            depthEnabled = depthLayersEnabled,
                            onInspectNode = { inspectedNode = it },
                            highlightedModules = highlightedModules,
                            onDeferDrift = { id ->
                                scope.launch {
                                    runCatching {
                                        com.example.codegraphvolumetric.p4c71ae29.connection.PicoDiagramRepository.backendClient
                                            .deferDriftEmpty(id)
                                    }.onSuccess { syncFromBackend() }
                                }
                            },
                        )
                    }
                }
            }

            is DependencyAtlas3DDiagram -> {
                HomeVolume(
                    selectedView = WorkbenchView.Dependency,
                    resetSignal = volumetricResetSignal,
                    onResetAll = { volumetricResetSignal++ },
                )
            }

            is GalaxyNebulaDiagram -> {
                HomeVolume(
                    selectedView = WorkbenchView.Galaxy,
                    resetSignal = volumetricResetSignal,
                    deskOffsetMeters = 0.46f,
                    onResetAll = { volumetricResetSignal++ },
                )
            }

            else -> {
                InfiniteSpatialCanvas(
                    state = canvasState,
                    depthEnabled = depthLayersEnabled,
                    showGrid = showParallaxGrid,
                    modifier = Modifier.fillMaxSize(),
                ) {
                    PlanarDiagramSpatialStage(
                        diagram = currentDiagram,
                        depthEnabled = depthLayersEnabled,
                        onInspectNode = { inspectedNode = it },
                        highlightedModules = highlightedModules,
                        onDeferDrift = { id -> deferDriftAndRefresh(id) { syncFromBackend() } },
                    )
                }
            }
        }

        updateNotice?.takeIf { demoIndex == null }?.let { message ->
            Text(
                text = message,
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .padding(bottom = 28.dp)
                    .clip(RoundedCornerShape(18.dp))
                    .background(Color(0xEEFFFFFF))
                    .padding(horizontal = 28.dp, vertical = 14.dp),
                style = PicoTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
                color = Color(0xFF17202B),
            )
        }

        val activeDemoIndex = demoIndex
        if (activeDemoIndex != null) {
            DemoReplayBar(
                stages = demoStages,
                index = activeDemoIndex,
                frame = demoFrame,
                playing = demoPlaying,
                onPrev = { demoPlaying = false; demoIndex = (activeDemoIndex - 1).coerceAtLeast(0) },
                onNext = { demoPlaying = false; demoIndex = (activeDemoIndex + 1).coerceAtMost(demoStages.size - 1) },
                onTogglePlay = { demoPlaying = !demoPlaying },
                onExit = {
                    demoPlaying = false
                    demoDismissed = true
                    demoIndex = null
                    demoFrame = null
                    idealDiagram = null
                    data = bundledResult.getOrNull()
                    scope.launch { syncFromBackend() }
                },
                modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = 28.dp),
            )
        } else if (demoStages.isNotEmpty() && currentDiagram !is GalaxyNebulaDiagram) {
            Text(
                text = "▶ 演示回放",
                modifier = Modifier
                    .align(Alignment.BottomStart)
                    .padding(start = 28.dp, bottom = 28.dp)
                    .clip(RoundedCornerShape(18.dp))
                    .background(Color(0xEE1F3A5F))
                    .clickable { demoDismissed = false; demoIndex = 0; demoPlaying = true }
                    .padding(horizontal = 28.dp, vertical = 14.dp),
                style = PicoTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
                color = Color.White,
            )
        }

        // Foreground Floating HUD Pill (Z = 42dp): Frameless diagram switcher & status
        Column(
            modifier = Modifier
                .align(Alignment.TopCenter)
                .padding(top = 14.dp, start = 24.dp, end = 24.dp)
                .zOffset { (if (depthLayersEnabled) SpatialLayerZ.FloatingHud else 0.dp).toPx() },
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            val topBarShape = RoundedCornerShape(26.dp)
            Row(
                modifier = Modifier
                    .clip(topBarShape)
                    .background(Color(0xF008101E))
                    .border(1.dp, Color(0x553B82F6), topBarShape)
                    .padding(horizontal = 18.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Column(Modifier.widthIn(max = 320.dp)) {
                    Text(
                        text = currentDiagram?.envelope?.title ?: "CodeGraph 空间无限画布",
                        style = PicoTheme.typography.titleSmall,
                        color = Color(0xFFF5F9FF),
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    val subtitle = when {
                        isCelesketch3D ->
                            "${if (liveConnected) "● 在线" else "○ 离线"} · ${celesketchController.breadcrumb} · ${celesketchController.nodeCount} 节点"
                        isVolumetric3D ->
                            "${if (liveConnected) "● 在线" else "○ 离线"} · 3D 体积空间 · 拖拽旋转 / 捏合缩放"
                        else ->
                            "${if (liveConnected) "● 在线" else "○ 离线"} · $sourceLabel · 缩放 ${(canvasState.scale * 100).roundToInt()}%"
                    }
                    Text(
                        text = subtitle,
                        style = PicoTheme.typography.labelSmall,
                        color = Color(0xFF9BB4D6),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }

                Row(
                    modifier = Modifier
                        .weight(1f, fill = false)
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    diagrams.mapIndexedNotNull { index, diagram ->
                        val supported = diagram is ArchitectureDiagram ||
                            diagram is DependencyAtlasDiagram || diagram is GalaxyNebulaDiagram ||
                            diagram is com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.TreeDiagram
                        if (supported) index to diagram else null
                    }.take(4).forEach { (index, diagram) ->
                        val selected = index == selectedIndex
                        val tabShape = RoundedCornerShape(16.dp)
                        Box(
                            modifier = Modifier
                                .clip(tabShape)
                                .background(if (selected) Color(0xFF2563EB) else Color(0xE6111D33))
                                .border(
                                    1.dp,
                                    if (selected) Color(0xFF60A5FA) else Color(0x4464748B),
                                    tabShape,
                                )
                                .clickable {
                                    selectedIndex = index
                                    inspectedNode = null
                                    canvasState.reset()
                                }
                                .padding(horizontal = 14.dp, vertical = 7.dp)
                                .semantics {
                                    contentDescription = "切换到 ${diagram.envelope.title}"
                                },
                        ) {
                            Text(
                                text = when (diagram) {
                                    is ArchitectureDiagram -> "实际架构"
                                    is DependencyAtlasDiagram -> "依赖 Atlas"
                                    is GalaxyNebulaDiagram -> "3D 星云"
                                    else -> "目录树"
                                },
                                maxLines = 1,
                                color = if (selected) Color.White else Color(0xFFD6E4F8),
                                fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                            )
                        }
                    }

                    // Mixed Night Mode toggle (dims surrounding MR room without full blackout)
                    val nightShape = RoundedCornerShape(16.dp)
                    Box(
                        modifier = Modifier
                            .clip(nightShape)
                            .background(if (nightDimMode) Color(0xFF312E81) else Color(0xE6111D33))
                            .border(
                                1.dp,
                                if (nightDimMode) Color(0xFF818CF8) else Color(0x4464748B),
                                nightShape,
                            )
                            .clickable { nightDimMode = !nightDimMode }
                            .padding(horizontal = 12.dp, vertical = 7.dp)
                            .semantics {
                                contentDescription = if (nightDimMode) "夜间压暗环境已开启" else "夜间压暗环境已关闭"
                            },
                    ) {
                        Text(
                            text = if (nightDimMode) "☾ 夜间" else "☀ 日间",
                            maxLines = 1,
                            color = if (nightDimMode) Color(0xFFE0E7FF) else Color(0xFFD6E4F8),
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                }
            }
        }
    }

    // Window-attached SpatialUI Toolbar floating beneath the frameless canvas / 3D stage
    Toolbar(
        contentConfiguration = ToolbarDefaults.contentConfiguration(),
        supportingConfiguration = ToolbarDefaults.supportingConfiguration(),
        supportingContent = {
            Button(
                onClick = { framelessMode = !framelessMode },
                size = ButtonDefaults.Small,
                colors = ButtonDefaults.buttonColors(
                    containerColor = if (framelessMode) PicoTheme.colorScheme.interaction else Color.Transparent,
                    contentColor = PicoTheme.colorScheme.labelPrimary,
                ),
            ) {
                Text(if (framelessMode) "无边框: 开" else "窗口框: 开")
            }

            if (currentDiagram is CelesketchDiagram) {
                Button(
                    onClick = {
                        celesketch3DMode = !celesketch3DMode
                        inspectedNode = null
                    },
                    size = ButtonDefaults.Small,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = if (celesketch3DMode) PicoTheme.colorScheme.interaction else Color.Transparent,
                        contentColor = PicoTheme.colorScheme.labelPrimary,
                    ),
                ) {
                    Text(if (celesketch3DMode) "3D 空间: 开" else "2D 平面: 开")
                }
            } else if (!isVolumetric3D) {
                Button(
                    onClick = { showParallaxGrid = !showParallaxGrid },
                    size = ButtonDefaults.Small,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = Color.Transparent,
                        contentColor = PicoTheme.colorScheme.labelPrimary,
                    ),
                ) {
                    Text(if (showParallaxGrid) "网格: 开" else "网格: 关")
                }
            }

            Button(
                onClick = { scope.launch { syncFromBackend() } },
                enabled = !refreshing,
                size = ButtonDefaults.Small,
                colors = ButtonDefaults.buttonColors(
                    containerColor = Color.Transparent,
                    contentColor = PicoTheme.colorScheme.labelPrimary,
                ),
            ) {
                Text(if (refreshing) "同步中…" else "同步")
            }
        },
    ) {
        when {
            isCelesketch3D -> {
                if (celesketchController.canGoBack) {
                    Button(
                        onClick = { celesketchController.goBack() },
                        size = ButtonDefaults.Small,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = PicoTheme.colorScheme.interaction,
                            contentColor = PicoTheme.colorScheme.labelPrimary,
                        ),
                    ) { Text("‹ 返回上层") }
                }
                Button(
                    onClick = { celesketchController.zoomOut() },
                    size = ButtonDefaults.Small,
                    colors = ButtonDefaults.buttonColors(containerColor = Color.Transparent, contentColor = PicoTheme.colorScheme.labelPrimary),
                ) { Text("缩小 −") }

                Button(
                    onClick = { celesketchController.resetView() },
                    size = ButtonDefaults.Small,
                    colors = ButtonDefaults.buttonColors(containerColor = Color.Transparent, contentColor = PicoTheme.colorScheme.labelPrimary),
                ) { Text("归位视角") }

                Button(
                    onClick = { celesketchController.zoomIn() },
                    size = ButtonDefaults.Small,
                    colors = ButtonDefaults.buttonColors(containerColor = Color.Transparent, contentColor = PicoTheme.colorScheme.labelPrimary),
                ) { Text("放大 +") }

                if (celesketchController.canEnterSelected) {
                    Button(
                        onClick = { celesketchController.enterSelected() },
                        size = ButtonDefaults.Small,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = PicoTheme.colorScheme.interaction,
                            contentColor = PicoTheme.colorScheme.labelPrimary,
                        ),
                    ) { Text("进入子层 ›") }
                }
            }

            isVolumetric3D -> {
                Button(
                    onClick = { volumetricResetSignal++ },
                    size = ButtonDefaults.Small,
                    colors = ButtonDefaults.buttonColors(containerColor = Color.Transparent, contentColor = PicoTheme.colorScheme.labelPrimary),
                ) { Text("归位 3D 视角") }
            }

            else -> {
                Button(
                    onClick = { canvasState.zoomBy(0.82f) },
                    size = ButtonDefaults.Small,
                    colors = ButtonDefaults.buttonColors(containerColor = Color.Transparent, contentColor = PicoTheme.colorScheme.labelPrimary),
                ) { Text("缩小 −") }

                Button(
                    onClick = { canvasState.reset() },
                    size = ButtonDefaults.Small,
                    colors = ButtonDefaults.buttonColors(containerColor = Color.Transparent, contentColor = PicoTheme.colorScheme.labelPrimary),
                ) { Text("归位 ${(canvasState.scale * 100).roundToInt()}%") }

                Button(
                    onClick = { canvasState.zoomBy(1.22f) },
                    size = ButtonDefaults.Small,
                    colors = ButtonDefaults.buttonColors(containerColor = Color.Transparent, contentColor = PicoTheme.colorScheme.labelPrimary),
                ) { Text("放大 +") }

                Button(
                    onClick = { depthLayersEnabled = !depthLayersEnabled },
                    size = ButtonDefaults.Small,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = if (depthLayersEnabled) PicoTheme.colorScheme.interaction else Color.Transparent,
                        contentColor = PicoTheme.colorScheme.labelPrimary,
                    ),
                ) { Text(if (depthLayersEnabled) "多层景深: 开" else "多层景深: 关") }
            }
        }
    }

    idealDiagram?.let { ideal ->
        Subwindow(placement = SubwindowPlacement.Left) {
            Column(Modifier.fillMaxSize()) {
                TitleBar(titleAlignment = TitleAlignment.Center, title = { Text("理想架构") })
                InfiniteSpatialCanvas(
                    state = idealCanvasState,
                    depthEnabled = depthLayersEnabled,
                    showGrid = true,
                    modifier = Modifier.weight(1f).fillMaxWidth(),
                ) {
                    PlanarDiagramSpatialStage(
                        diagram = ideal,
                        depthEnabled = depthLayersEnabled,
                        onInspectNode = {},
                        highlightedModules = highlightedModules,
                        onDeferDrift = { id -> deferDriftAndRefresh(id) { syncFromBackend() } },
                    )
                }
            }
        }
    }

    diagrams.filterIsInstance<DependencyAtlasDiagram>().firstOrNull()?.let { atlas ->
        Subwindow(placement = SubwindowPlacement.Right) {
            Column(Modifier.fillMaxSize()) {
                TitleBar(titleAlignment = TitleAlignment.Center, title = { Text("依赖 Atlas") })
                InfiniteSpatialCanvas(
                    state = atlasCanvasState,
                    depthEnabled = depthLayersEnabled,
                    showGrid = true,
                    modifier = Modifier.weight(1f).fillMaxWidth(),
                ) {
                    PlanarDiagramSpatialStage(
                        diagram = atlas,
                        depthEnabled = depthLayersEnabled,
                        onInspectNode = {},
                        highlightedModules = highlightedModules,
                        onDeferDrift = { id -> deferDriftAndRefresh(id) { syncFromBackend() } },
                    )
                }
            }
        }
    }

    // Companion Spatial Subwindow on the right when inspecting any planar node or 3D Celesketch component
    val activeInspection = inspectedNode
    if (activeInspection != null) {
        Subwindow(placement = SubwindowPlacement.Right) {
            Column(Modifier.fillMaxSize()) {
                TitleBar(
                    modifier = Modifier.fillMaxWidth(),
                    titleAlignment = TitleAlignment.Center,
                    title = {
                        Text(
                            activeInspection.title,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    },
                    trailingActions = {
                        Button(
                            onClick = { inspectedNode = null },
                            size = ButtonDefaults.Small,
                        ) { Text("关闭") }
                    },
                )
                Column(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxWidth()
                        .verticalScroll(rememberScrollState())
                        .padding(horizontal = 24.dp, vertical = 12.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Chip(
                            onClick = null,
                            label = { Text(activeInspection.badge) },
                        )
                        if (activeInspection.subtitle.isNotBlank()) {
                            Text(
                                text = activeInspection.subtitle,
                                style = PicoTheme.typography.bodySmall,
                                color = PicoTheme.colorScheme.labelSecondary,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                    if (isCelesketch3D && celesketchController.canEnterSelected) {
                        Button(
                            onClick = { celesketchController.enterSelected() },
                            size = ButtonDefaults.Small,
                            colors = ButtonDefaults.buttonColors(
                                containerColor = PicoTheme.colorScheme.interaction,
                                contentColor = PicoTheme.colorScheme.labelPrimary,
                            ),
                        ) { Text("进入子层空间 ›") }
                    }
                    Spacer(Modifier.height(4.dp))
                    activeInspection.metrics.forEach { (k, v) ->
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(14.dp))
                                .backgroundMaterial(enable = true, style = Material.Thin)
                                .padding(horizontal = 14.dp, vertical = 10.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Text(k, style = PicoTheme.typography.labelSmall, color = PicoTheme.colorScheme.labelSecondary)
                            Text(
                                v,
                                style = PicoTheme.typography.bodyMedium,
                                fontWeight = FontWeight.SemiBold,
                                color = PicoTheme.colorScheme.labelPrimary,
                            )
                        }
                    }
                }
            }
        }
    }
}

private fun shortDiagramTitle(diagram: PlanarDiagram): String = when (diagram.envelope.diagramType) {
    "dependency-atlas" -> "依赖 Atlas"
    "celesketch-3d" -> "Celesketch 3D"
    "dependency-atlas-3d" -> "3D 依赖"
    "galaxy-3d" -> "3D 星系"
    "dependency-cycles" -> "循环依赖"
    "architecture" -> "架构图"
    "tree" -> "目录树"
    "sequence" -> "时序图"
    "workflow" -> "工作流"
    "dataflow" -> "数据流"
    "lifecycle" -> "状态机"
    "erd" -> "ERD"
    "class" -> "类图"
    "timeline" -> "时间线"
    "waterfall" -> "瀑布图"
    else -> diagram.envelope.title.take(8)
}
