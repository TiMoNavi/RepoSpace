package com.repospace.pico

import android.content.Context
import androidx.compose.ui.graphics.Color
import com.archify.client.ArchifyBackendClient
import com.archify.client.ArchifyEndpointConfig
import com.archify.client.ArchifyServerEvent
import com.example.codegraphvolumetric.p4c71ae29.connection.BackendDiagrams
import com.example.codegraphvolumetric.p4c71ae29.connection.DemoReplay
import com.example.codegraphvolumetric.p4c71ae29.connection.DemoStage
import com.example.codegraphvolumetric.p4c71ae29.connection.MockBackend
import com.example.codegraphvolumetric.p4c71ae29.console.ConsoleMapper
import com.example.codegraphvolumetric.p4c71ae29.content.WorkbenchView
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.ArchitectureDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.ClassDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.DataflowDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.DependencyAtlasDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.DependencyCycleDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.DiagramJsonDecoder
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.ErdDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.LifecycleDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.PlanarDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.SequenceDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.TimelineDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.TreeDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.WaterfallDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.WorkflowDiagram
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject

enum class DiagramWindowCategory(val label: String) {
    Spatial3D("3D 立体空间"),
    CoreStructure("核心架构与源码"),
    FlowAndBehavior("流程与时序"),
    SchemaAndPerf("数据模型与性能"),
    Dependency("依赖与环分析"),
}

data class DiagramWindowSpec(
    val id: String,
    val title: String,
    val subtitle: String,
    val badge: String,
    val accent: Color,
    val category: DiagramWindowCategory,
    val workbenchView: WorkbenchView? = null,
    val matches: (PlanarDiagram) -> Boolean = { false },
) {
    val isVolumetric: Boolean
        get() = workbenchView != null
}

/**
 * Every diagram type from `frontends/android` plus the 3 native PICO 3D views,
 * split into independent PICO OS 6 `WindowContainer`s so users can open and arrange
 * multiple architecture windows simultaneously in spatial space.
 */
val ALL_DIAGRAM_WINDOWS: List<DiagramWindowSpec> = listOf(
    // ── 3D Volumetric Windows (3) ────────────────────────────────────────────
    DiagramWindowSpec(
        id = "repospace_tree3d",
        title = "3D 依赖点云树",
        subtitle = "纯点云 + 3DGS 模块依赖树（共享暗雾工作台）",
        badge = "3D",
        accent = Color(0xFF5CE1E6),
        category = DiagramWindowCategory.Spatial3D,
        workbenchView = WorkbenchView.Dependency,
    ),
    DiagramWindowSpec(
        id = "repospace_galaxy3d",
        title = "3D 星系星云图",
        subtitle = "多壳引力场 + 星系知识图谱点云",
        badge = "3D",
        accent = Color(0xFFA98BFF),
        category = DiagramWindowCategory.Spatial3D,
        workbenchView = WorkbenchView.Galaxy,
    ),
    DiagramWindowSpec(
        id = "repospace_celesketch3d",
        title = "3D 空间工作台",
        subtitle = "Celesketch 立体架构实体舞台",
        badge = "3D",
        accent = Color(0xFF42D6B8),
        category = DiagramWindowCategory.Spatial3D,
        workbenchView = WorkbenchView.Sketch,
    ),

    // ── Planar 2D SpatialUI Windows (12) ─────────────────────────────────────
    DiagramWindowSpec(
        id = "win_architecture",
        title = "功能架构图",
        subtitle = "系统分层组件与依赖关系",
        badge = "ARCH",
        accent = Color(0xFF6A9CFF),
        category = DiagramWindowCategory.CoreStructure,
        matches = { it is ArchitectureDiagram },
    ),
    DiagramWindowSpec(
        id = "win_tree",
        title = "源码文件树",
        subtitle = "目录层级与模块归属结构",
        badge = "TREE",
        accent = Color(0xFF42D6B8),
        category = DiagramWindowCategory.CoreStructure,
        matches = { it is TreeDiagram },
    ),
    DiagramWindowSpec(
        id = "win_sequence",
        title = "调用时序图",
        subtitle = "跨组件消息与调用链路",
        badge = "SEQ",
        accent = Color(0xFFA98BFF),
        category = DiagramWindowCategory.FlowAndBehavior,
        matches = { it is SequenceDiagram },
    ),
    DiagramWindowSpec(
        id = "win_workflow",
        title = "工作流图",
        subtitle = "Agent 工具调用与编排流程",
        badge = "FLOW",
        accent = Color(0xFF58D5FF),
        category = DiagramWindowCategory.FlowAndBehavior,
        matches = { it is WorkflowDiagram },
    ),
    DiagramWindowSpec(
        id = "win_dataflow",
        title = "数据流图",
        subtitle = "API 下钻与数据流转路径",
        badge = "DATA",
        accent = Color(0xFF5CE1E6),
        category = DiagramWindowCategory.FlowAndBehavior,
        matches = { it is DataflowDiagram },
    ),
    DiagramWindowSpec(
        id = "win_lifecycle",
        title = "生命周期图",
        subtitle = "状态机流转与阶段迁移",
        badge = "LIFE",
        accent = Color(0xFFF38BB6),
        category = DiagramWindowCategory.FlowAndBehavior,
        matches = { it is LifecycleDiagram },
    ),
    DiagramWindowSpec(
        id = "win_erd",
        title = "实体关系图 ERD",
        subtitle = "数据表字段与主外键关联",
        badge = "ERD",
        accent = Color(0xFF6A9CFF),
        category = DiagramWindowCategory.SchemaAndPerf,
        matches = { it is ErdDiagram },
    ),
    DiagramWindowSpec(
        id = "win_class",
        title = "类图",
        subtitle = "接口继承与核心类结构",
        badge = "CLASS",
        accent = Color(0xFFA98BFF),
        category = DiagramWindowCategory.SchemaAndPerf,
        matches = { it is ClassDiagram },
    ),
    DiagramWindowSpec(
        id = "win_timeline",
        title = "开发时间轴",
        subtitle = "增量演进与提交活动轨迹",
        badge = "TIME",
        accent = Color(0xFF42D6B8),
        category = DiagramWindowCategory.SchemaAndPerf,
        matches = { it is TimelineDiagram },
    ),
    DiagramWindowSpec(
        id = "win_waterfall",
        title = "性能瀑布图",
        subtitle = "请求耗时分段与瓶颈分布",
        badge = "PERF",
        accent = Color(0xFFFF9F6B),
        category = DiagramWindowCategory.SchemaAndPerf,
        matches = { it is WaterfallDiagram },
    ),
    DiagramWindowSpec(
        id = "win_dependency_atlas",
        title = "依赖 Atlas 2D",
        subtitle = "模块级依赖矩阵与热区分布",
        badge = "ATLAS",
        accent = Color(0xFF58D5FF),
        category = DiagramWindowCategory.Dependency,
        matches = { it is DependencyAtlasDiagram },
    ),
    DiagramWindowSpec(
        id = "win_dependency_cycle",
        title = "依赖环与 SCC",
        subtitle = "强连通分量与循环依赖定位",
        badge = "SCC",
        accent = Color(0xFFFF6B8B),
        category = DiagramWindowCategory.Dependency,
        matches = { it is DependencyCycleDiagram },
    ),
)

enum class BackendMode {
    UNSELECTED,
    MOCK_JUDGE,
    REAL_VSCODE,
}

data class DiagramCatalogState(
    val backendMode: BackendMode = BackendMode.UNSELECTED,
    val diagrams: List<PlanarDiagram> = emptyList(),
    val isLive: Boolean = false,
    val isRefreshing: Boolean = false,
    val statusText: String = "请选择接入模式…",
    val mockStageLabel: String = "",
    val mockPlaying: Boolean = false,
    val activeDriftState: String = "none",
    val activeDriftId: String? = null,
    val redCount: Int = 0,
    val lightRedCount: Int = 0,
    val storyBannerTitle: String = "",
    val storyBannerDetail: String = "",
    val highlightedKeys: Set<String> = emptySet(),
    val newlyAddedKeys: Set<String> = emptySet(),
    val error: String? = null,
) {
    fun findFor(spec: DiagramWindowSpec): PlanarDiagram? = diagrams.firstOrNull(spec.matches)
}

/**
 * Shared singleton data store for all N planar diagram windows.
 * Supports switching between built-in MockBackend (judge/review mode, 127.0.0.1:4199)
 * and real VS Code + local small-model backend (4173), with SSE `/events` incremental sync.
 */
object DiagramCatalogStore {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val _state = MutableStateFlow(DiagramCatalogState())
    val state: StateFlow<DiagramCatalogState> = _state.asStateFlow()

    private val _active3DView = MutableStateFlow(WorkbenchView.Dependency)
    val active3DView: StateFlow<WorkbenchView> = _active3DView.asStateFlow()

    fun select3DView(view: WorkbenchView) {
        _active3DView.value = view
    }

    @Volatile
    private var bundledLoaded = false
    @Volatile
    private var bundledCache: List<PlanarDiagram> = emptyList()
    @Volatile
    private var demoStagesCache: List<DemoStage> = emptyList()
    @Volatile
    private var pendingChangedFiles: List<String> = emptyList()
    private var sseJob: Job? = null
    private var mockObserverJob: Job? = null
    private var flashClearJob: Job? = null
    private val refreshMutex = Mutex()

    private const val FLASH_DURATION_MS = 2_200L

    fun ensureStarted(context: Context) {
        preloadBundled(context)
    }

    fun preloadBundled(context: Context) {
        if (bundledLoaded) return
        bundledLoaded = true
        val appContext = context.applicationContext
        scope.launch {
            val stages = runCatching { DemoReplay.stages(appContext) }.getOrDefault(emptyList())
            demoStagesCache = stages
            val bundled = withContext(Dispatchers.Default) {
                runCatching { DiagramJsonDecoder.loadFromAssets(appContext).planarDiagrams }
                    .getOrDefault(emptyList())
            }
            bundledCache = bundled
            _state.update { current ->
                if (current.diagrams.isEmpty()) current.copy(diagrams = bundled) else current
            }
        }
    }

    fun reopenModePicker() {
        _state.update { it.copy(backendMode = BackendMode.UNSELECTED) }
    }

    fun selectBackendMode(context: Context, mode: BackendMode) {
        if (mode == BackendMode.UNSELECTED) return
        val appContext = context.applicationContext
        preloadBundled(appContext)

        sseJob?.cancel()
        mockObserverJob?.cancel()
        flashClearJob?.cancel()
        pendingChangedFiles = emptyList()

        _state.update {
            it.copy(
                backendMode = mode,
                isRefreshing = true,
                error = null,
                highlightedKeys = emptySet(),
                newlyAddedKeys = emptySet(),
                statusText = if (mode == BackendMode.MOCK_JUDGE) {
                    "正在启动演示回放（模拟后端，127.0.0.1:${MockBackend.PORT}）…"
                } else {
                    "正在连接真实后端 (VS Code · 4173)…"
                },
            )
        }

        scope.launch {
            if (demoStagesCache.isEmpty()) {
                demoStagesCache = runCatching { DemoReplay.stages(appContext) }.getOrDefault(emptyList())
            }
            if (mode == BackendMode.MOCK_JUDGE) {
                val started = MockBackend.start(appContext)
                ArchifyBackendClient.shared.config = ArchifyEndpointConfig(
                    candidateBaseUrls = listOf(MockBackend.BASE_URL),
                )
                if (started) {
                    // Start at the baseline and play the captured stages in order (baseline -> change -> tracked
                    // flow -> violation red). Playback stops at the red stage; the user presses 暂缓, which sends the
                    // real POST /api/drift/<id>/defer, and the next captured stage (light red) is served.
                    MockBackend.setStage(0, emit = false)
                    MockBackend.play(true)
                    var lastSeenStage = -1
                    mockObserverJob = scope.launch {
                        MockBackend.info.collect { info ->
                            val stageText = if (info.count > 0) {
                                "阶段 ${info.index + 1}/${info.count} · ${info.label}"
                            } else {
                                ""
                            }
                            val stageChanged = demoStagesCache.getOrNull(info.index)?.changedFiles.orEmpty()
                            _state.update { it.copy(mockStageLabel = stageText, mockPlaying = info.running) }
                            if (info.count > 0 && info.index != lastSeenStage) {
                                lastSeenStage = info.index
                                if (stageChanged.isNotEmpty()) {
                                    pendingChangedFiles = stageChanged
                                }
                                refreshNow(stageCaption = info.caption)
                            }
                        }
                    }
                }
            } else {
                MockBackend.stop()
                ArchifyBackendClient.shared.config = ArchifyEndpointConfig()
                _state.update {
                    it.copy(
                        mockStageLabel = "",
                        mockPlaying = false,
                        activeDriftState = "none",
                        activeDriftId = null,
                    )
                }
            }

            refreshNow()
            startSseLoop(mode)
        }
    }

    fun toggleMockPlay() {
        if (_state.value.backendMode != BackendMode.MOCK_JUDGE) return
        MockBackend.play(!_state.value.mockPlaying)
    }

    fun nextMockStage() {
        if (_state.value.backendMode != BackendMode.MOCK_JUDGE) return
        MockBackend.next()
        refresh()
    }

    fun prevMockStage() {
        if (_state.value.backendMode != BackendMode.MOCK_JUDGE) return
        MockBackend.prev()
        refresh()
    }

    fun deferActiveDrift(driftIdOverride: String? = null) {
        val targetId = driftIdOverride ?: _state.value.activeDriftId ?: return
        scope.launch {
            runCatching { ArchifyBackendClient.shared.deferDriftEmpty(targetId) }
            refreshNow()
        }
    }

    fun refresh() {
        scope.launch { refreshNow() }
    }

    private fun startSseLoop(mode: BackendMode) {
        sseJob?.cancel()
        sseJob = scope.launch {
            runCatching {
                BackendDiagrams.observeLiveUpdates(
                    onConnectionChanged = { connected, baseUrl ->
                        if (connected && _state.value.backendMode == mode) {
                            val prefix = if (mode == BackendMode.MOCK_JUDGE) "演示回放 · 模拟后端" else "真实后端在线"
                            _state.update {
                                it.copy(
                                    isLive = true,
                                    statusText = "$prefix · ${baseUrl ?: ""}".trimEnd(' ', '·'),
                                )
                            }
                        }
                    },
                    onDiagramsChanged = { event ->
                        if (event.event == "history") return@observeLiveUpdates
                        if (event.event == "update") {
                            val paths = extractChangedPaths(event)
                            if (paths.isNotEmpty()) pendingChangedFiles = paths
                        }
                        refreshNow()
                    },
                )
            }
        }
    }

    private fun extractChangedPaths(event: ArchifyServerEvent): List<String> {
        val payload = runCatching { JSONObject(event.data) }.getOrNull() ?: return emptyList()
        return listOf("changed", "files", "projectFiles", "treeAdded").flatMap { key ->
            val arr = payload.optJSONArray(key) ?: return@flatMap emptyList()
            (0 until arr.length()).mapNotNull { idx ->
                val v = arr.opt(idx)
                (v as? String ?: (v as? JSONObject)?.optString("path")).orEmpty().takeIf(String::isNotBlank)
            }
        }.distinct()
    }

    private suspend fun refreshNow(stageCaption: String = "") = refreshMutex.withLock {
        val mode = _state.value.backendMode
        _state.update { it.copy(isRefreshing = true, error = null) }
        val previousDiagrams = _state.value.diagrams
        val hadPreviousLive = _state.value.isLive && previousDiagrams.isNotEmpty()
        val result = runCatching { BackendDiagrams.load(cached = previousDiagrams.ifEmpty { bundledCache }) }
        result.onSuccess { remote ->
            val driftRaw = runCatching { ArchifyBackendClient.shared.fetchDrift().rawJson }.getOrNull()
            val idealRaw = runCatching { BackendDiagrams.fetchIdealPlan()?.rawJson }.getOrNull()
            val enrichedRemote = enrichWithIdealExplanations(remote, idealRaw)
            val merged = mergeDiagrams(enrichedRemote, bundledCache)

            val changed = pendingChangedFiles
            pendingChangedFiles = emptyList()

            val driftInfo = ConsoleMapper.parseDrift(driftRaw)
            val driftState = when {
                driftInfo.redCount > 0 -> "red"
                driftInfo.lightCount > 0 -> "light_red"
                else -> "none"
            }
            val (ruleLine, reasonLine) = extractPrimaryViolationText(driftRaw, driftInfo.headline)
            val mockStageChanged = if (mode == BackendMode.MOCK_JUDGE) {
                demoStagesCache.getOrNull(MockBackend.info.value.index)?.changedFiles.orEmpty()
            } else {
                emptyList()
            }
            val effectiveChanged = changed.ifEmpty { mockStageChanged }
            val activeCaption = stageCaption.ifBlank {
                if (mode == BackendMode.MOCK_JUDGE) MockBackend.info.value.caption else ""
            }

            val (bannerTitle, bannerDetail) = buildStoryBanner(
                driftState = driftState,
                ruleLine = ruleLine,
                reasonLine = reasonLine,
                changedFiles = effectiveChanged,
                stageCaption = activeCaption,
            )

            val newlyAdded = if (hadPreviousLive) computeNewlyAddedKeys(previousDiagrams, enrichedRemote) else emptySet()
            val flashed = computeFlashKeys(enrichedRemote, idealRaw, effectiveChanged) + newlyAdded

            val endpoint = BackendDiagrams.activeEndpoint ?: if (mode == BackendMode.MOCK_JUDGE) MockBackend.BASE_URL else "4173"
            val label = if (mode == BackendMode.MOCK_JUDGE) "演示回放 · 模拟后端" else "真实后端在线"
            _state.update {
                it.copy(
                    diagrams = merged,
                    isLive = true,
                    isRefreshing = false,
                    statusText = "$label ($endpoint) · ${merged.size} 个视图",
                    activeDriftState = driftState,
                    activeDriftId = driftInfo.id,
                    redCount = driftInfo.redCount,
                    lightRedCount = driftInfo.lightCount,
                    storyBannerTitle = bannerTitle,
                    storyBannerDetail = bannerDetail,
                    highlightedKeys = if (flashed.isNotEmpty()) flashed else it.highlightedKeys,
                    newlyAddedKeys = if (newlyAdded.isNotEmpty()) newlyAdded else it.newlyAddedKeys,
                    error = null,
                )
            }
            if (flashed.isNotEmpty() || newlyAdded.isNotEmpty()) {
                scheduleFlashClear()
            }
        }.onFailure { err ->
            val fallback = _state.value.diagrams.ifEmpty { bundledCache }
            val prefix = if (mode == BackendMode.MOCK_JUDGE) "模拟后端离线快照" else "未检测到 VS Code 后端 · 离线快照"
            _state.update {
                it.copy(
                    diagrams = fallback,
                    isLive = false,
                    isRefreshing = false,
                    statusText = if (fallback.isNotEmpty()) {
                        "$prefix · ${fallback.size} 个视图"
                    } else {
                        "连接失败 · ${err.message ?: "接口不可用"}"
                    },
                    error = if (fallback.isEmpty()) err.message else null,
                )
            }
        }
    }

    private fun scheduleFlashClear() {
        flashClearJob?.cancel()
        flashClearJob = scope.launch {
            delay(FLASH_DURATION_MS)
            _state.update { it.copy(highlightedKeys = emptySet(), newlyAddedKeys = emptySet()) }
        }
    }

    private fun extractPrimaryViolationText(driftRaw: String?, fallbackHeadline: String): Pair<String, String> {
        val root = driftRaw?.let { runCatching { JSONObject(it) }.getOrNull() } ?: return fallbackHeadline to ""
        val entries = root.optJSONArray("entries") ?: return fallbackHeadline to ""
        for (i in 0 until entries.length()) {
            val entry = entries.optJSONObject(i) ?: continue
            val vs = entry.optString("visualState")
            if (vs != "red" && vs != "light_red") continue
            val from = entry.optString("from")
            val to = entry.optString("to")
            val rule = if (from.isNotBlank() && to.isNotBlank()) {
                "$from 依赖 $to"
            } else {
                entry.optString("title").ifBlank { fallbackHeadline }
            }
            val reason = entry.optString("reason").ifBlank { entry.optString("title") }
            return rule to reason
        }
        return fallbackHeadline to ""
    }

    private fun buildStoryBanner(
        driftState: String,
        ruleLine: String,
        reasonLine: String,
        changedFiles: List<String>,
        stageCaption: String,
    ): Pair<String, String> {
        val primaryFile = changedFiles.firstOrNull().orEmpty()
        return when (driftState) {
            "red" -> {
                val prefix = if (primaryFile.isNotBlank()) "AI 刚修改了 $primaryFile → " else ""
                val rule = ruleLine.ifBlank { "跨层越权依赖" }
                "${prefix}违反架构规则：$rule" to reasonLine.ifBlank { stageCaption }
            }
            "light_red" -> {
                val rule = ruleLine.ifBlank { "架构偏离项" }
                "已暂缓架构偏离：$rule" to (reasonLine.takeIf { it.isNotBlank() }?.let { "$it（深红降为浅红观察）" } ?: stageCaption)
            }
            else -> {
                if (changedFiles.isNotEmpty()) {
                    "AI 刚修改了 ${changedFiles.first()} → 架构图增量同步" to stageCaption
                } else {
                    "架构与规则一致 · 实时同步中" to stageCaption
                }
            }
        }
    }

    private fun enrichWithIdealExplanations(
        diagrams: List<PlanarDiagram>,
        idealRaw: String?,
    ): List<PlanarDiagram> {
        if (idealRaw.isNullOrBlank()) return diagrams
        val components = runCatching {
            JSONObject(idealRaw).optJSONArray("plans")?.optJSONObject(0)?.optJSONArray("components")
        }.getOrNull() ?: return diagrams

        val byLabel = mutableMapOf<String, Pair<String, List<String>>>()
        for (i in 0 until components.length()) {
            val c = components.optJSONObject(i) ?: continue
            val label = c.optString("label").ifBlank { c.optString("componentId") }
            val explanation = c.optString("explanation")
            val modsArr = c.optJSONArray("modules")
            val mods = if (modsArr == null) emptyList() else List(modsArr.length()) { modsArr.optString(it) }
            if (label.isNotBlank()) byLabel[label] = explanation to mods
        }
        if (byLabel.isEmpty()) return diagrams

        return diagrams.map { diagram ->
            if (diagram is ArchitectureDiagram) {
                diagram.copy(
                    components = diagram.components.map { comp ->
                        val idealEntry = byLabel[comp.label]
                        val useIdealExp = idealEntry?.first?.takeIf { it.isNotBlank() }
                        val preferredExp = if (comp.explanation.isBlank() || comp.explanation.startsWith("由理想架构或功能配置定义")) {
                            useIdealExp ?: comp.explanation
                        } else {
                            comp.explanation
                        }
                        val mergedModules = if (comp.moduleIds.isEmpty()) idealEntry?.second.orEmpty() else comp.moduleIds
                        comp.copy(explanation = preferredExp, moduleIds = mergedModules)
                    },
                )
            } else {
                diagram
            }
        }
    }

    private fun computeNewlyAddedKeys(
        previous: List<PlanarDiagram>,
        current: List<PlanarDiagram>,
    ): Set<String> {
        val added = mutableSetOf<String>()
        val prevArchIds = previous.filterIsInstance<ArchitectureDiagram>().flatMap { it.components.map { c -> c.id } }.toSet()
        if (prevArchIds.isNotEmpty()) {
            current.filterIsInstance<ArchitectureDiagram>().forEach { d ->
                d.components.forEach { c -> if (c.id !in prevArchIds) { added += c.id; added += c.label } }
            }
        }
        val prevTreeLabels = previous.filterIsInstance<TreeDiagram>().flatMap { it.nodes.map { n -> n.sublabel.ifBlank { n.label } } }.toSet()
        if (prevTreeLabels.isNotEmpty()) {
            current.filterIsInstance<TreeDiagram>().forEach { d ->
                d.nodes.forEach { n ->
                    val key = n.sublabel.ifBlank { n.label }
                    if (key !in prevTreeLabels) { added += n.id; added += n.label; added += n.sublabel }
                }
            }
        }
        return added.filter(String::isNotBlank).toSet()
    }

    private fun computeFlashKeys(
        diagrams: List<PlanarDiagram>,
        idealRaw: String?,
        changedFiles: List<String>,
    ): Set<String> {
        if (changedFiles.isEmpty()) return emptySet()
        val cleaned = changedFiles.map { it.replace('\\', '/').removePrefix("./").trim('/') }
        val keys = mutableSetOf<String>()
        cleaned.forEach {
            keys += it
            keys += it.substringAfterLast('/')
        }
        val components = runCatching {
            JSONObject(idealRaw ?: "{}").optJSONArray("plans")?.optJSONObject(0)?.optJSONArray("components")
        }.getOrNull()
        if (components != null) {
            for (i in 0 until components.length()) {
                val c = components.optJSONObject(i) ?: continue
                val label = c.optString("label")
                val mods = c.optJSONArray("modules") ?: continue
                for (mIdx in 0 until mods.length()) {
                    val mod = mods.optString(mIdx).trim('/')
                    if (mod.isNotEmpty() && cleaned.any { f -> f == mod || f.startsWith("$mod/") }) {
                        keys += mod
                        if (label.isNotBlank()) keys += label
                    }
                }
            }
        }
        diagrams.filterIsInstance<ArchitectureDiagram>().forEach { arch ->
            arch.components.forEach { comp ->
                if (comp.label in keys || comp.moduleIds.any { mod -> cleaned.any { f -> f == mod || f.startsWith("$mod/") } }) {
                    keys += comp.id
                    keys += comp.label
                }
            }
        }
        diagrams.filterIsInstance<TreeDiagram>().forEach { tree ->
            tree.nodes.forEach { node ->
                val sub = node.sublabel.replace('\\', '/').trim('/')
                if (node.label in keys || (sub.isNotEmpty() && cleaned.any { f -> f == sub || f.startsWith("$sub/") || sub.startsWith("$f/") })) {
                    keys += node.id
                    keys += node.label
                }
            }
        }
        return keys.filter(String::isNotBlank).toSet()
    }

    private fun mergeDiagrams(
        remote: List<PlanarDiagram>,
        bundled: List<PlanarDiagram>,
    ): List<PlanarDiagram> {
        if (bundled.isEmpty()) return remote
        val remoteKeys = remote.mapTo(mutableSetOf()) { "${it.envelope.diagramType}\u0000${it.envelope.title}" }
        return buildList {
            addAll(remote)
            bundled.filter { "${it.envelope.diagramType}\u0000${it.envelope.title}" !in remoteKeys }.forEach(::add)
        }
    }
}
