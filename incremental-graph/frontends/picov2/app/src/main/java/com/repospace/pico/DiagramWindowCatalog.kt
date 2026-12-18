package com.repospace.pico

import android.content.Context
import androidx.compose.ui.graphics.Color
import com.archify.client.ArchifyBackendClient
import com.archify.client.ArchifyEndpointConfig
import com.example.codegraphvolumetric.p4c71ae29.connection.BackendDiagrams
import com.example.codegraphvolumetric.p4c71ae29.connection.MockBackend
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
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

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
    val activeDriftState: String = "none",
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
    private var sseJob: Job? = null
    private var mockObserverJob: Job? = null

    fun ensureStarted(context: Context) {
        preloadBundled(context)
    }

    fun preloadBundled(context: Context) {
        if (bundledLoaded) return
        bundledLoaded = true
        val appContext = context.applicationContext
        scope.launch {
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

        _state.update {
            it.copy(
                backendMode = mode,
                isRefreshing = true,
                error = null,
                statusText = if (mode == BackendMode.MOCK_JUDGE) {
                    "正在启动模拟后端 (127.0.0.1:${MockBackend.PORT})…"
                } else {
                    "正在连接真实后端 (VS Code · 4173)…"
                },
            )
        }

        scope.launch {
            if (mode == BackendMode.MOCK_JUDGE) {
                val started = MockBackend.start(appContext)
                ArchifyBackendClient.shared.config = ArchifyEndpointConfig(
                    candidateBaseUrls = listOf(MockBackend.BASE_URL),
                )
                if (started) {
                    // Start on stage 3 (violation-red) so judges immediately see glowing red drift, then loop every 3.5s.
                    MockBackend.setStage(3, emit = false)
                    MockBackend.play(true)
                    var lastSeenStage = -1
                    mockObserverJob = scope.launch {
                        MockBackend.info.collect { info ->
                            val stageText = if (info.count > 0) {
                                "阶段 ${info.index + 1}/${info.count} · ${info.label}"
                            } else {
                                ""
                            }
                            val drift = when (info.index) {
                                3 -> "red"
                                2, 4 -> "light_red"
                                else -> "none"
                            }
                            _state.update { it.copy(mockStageLabel = stageText, activeDriftState = drift) }
                            if (info.count > 0 && info.index != lastSeenStage) {
                                lastSeenStage = info.index
                                refreshNow()
                            }
                        }
                    }
                }
            } else {
                MockBackend.stop()
                ArchifyBackendClient.shared.config = ArchifyEndpointConfig()
                _state.update { it.copy(mockStageLabel = "", activeDriftState = "none") }
            }

            refreshNow()
            startSseLoop(mode)
        }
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
                            val prefix = if (mode == BackendMode.MOCK_JUDGE) "模拟后端在线" else "真实后端在线"
                            _state.update {
                                it.copy(
                                    isLive = true,
                                    statusText = "$prefix · ${baseUrl ?: ""}".trimEnd(' ', '·'),
                                )
                            }
                        }
                    },
                    onDiagramsChanged = { refreshNow() },
                )
            }
        }
    }

    private suspend fun refreshNow() {
        val mode = _state.value.backendMode
        _state.update { it.copy(isRefreshing = true, error = null) }
        val result = runCatching { BackendDiagrams.load(cached = _state.value.diagrams.ifEmpty { bundledCache }) }
        result.onSuccess { remote ->
            val merged = mergeDiagrams(remote, bundledCache)
            val endpoint = BackendDiagrams.activeEndpoint ?: if (mode == BackendMode.MOCK_JUDGE) MockBackend.BASE_URL else "4173"
            val label = if (mode == BackendMode.MOCK_JUDGE) "模拟后端在线" else "真实后端在线"
            _state.update {
                it.copy(
                    diagrams = merged,
                    isLive = true,
                    isRefreshing = false,
                    statusText = "$label ($endpoint) · ${merged.size} 个视图",
                    error = null,
                )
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
