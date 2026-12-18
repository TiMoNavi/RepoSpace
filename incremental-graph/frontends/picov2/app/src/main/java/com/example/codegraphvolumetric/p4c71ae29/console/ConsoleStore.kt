package com.example.codegraphvolumetric.p4c71ae29.console

import android.content.Context
import com.archify.client.ArchifyBackendClient
import com.archify.client.ArchifyContract
import com.archify.client.ArchifyEndpointConfig
import com.archify.client.ArchifyServerEvent
import com.example.codegraphvolumetric.p4c71ae29.connection.BackendDiagrams
import com.example.codegraphvolumetric.p4c71ae29.connection.MockBackend
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.ArchitectureDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.DiagramJsonDecoder
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import org.json.JSONObject

/**
 * The single source of truth every window reads.
 *
 * There is exactly one data path: [ArchifyBackendClient] → HTTP / SSE → decoders → [ConsoleMapper] → state.
 * With no reachable backend the client is simply pointed at [MockBackend], a local stand-in that serves real
 * captured responses and events through the very same endpoints; nothing downstream knows the difference.
 */
object ConsoleStore {
    private val _state = MutableStateFlow(ConsoleState())
    val state: StateFlow<ConsoleState> = _state.asStateFlow()

    private val client get() = ArchifyBackendClient.shared
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private var started = false
    private var appContext: Context? = null
    private var defaultConfig = ArchifyEndpointConfig()
    private var noticeJob: Job? = null

    // Bursts of events (SSE catch-up on connect) collapse into a single pending refresh.
    private val refreshRequests = Channel<Unit>(Channel.CONFLATED)
    @Volatile private var pendingChanged: List<String> = emptyList()

    private const val FLASH_MS = 2_500L
    private const val PROBE_TIMEOUT_MS = 900

    fun ensureStarted(context: Context) {
        if (started) return
        started = true
        appContext = context.applicationContext
        defaultConfig = client.config
        scope.launch { boot() }
    }

    private suspend fun boot() {
        scope.launch {
            for (request in refreshRequests) {
                if (_state.value.mode != ConsoleMode.Connecting) runCatching { refresh(_state.value.mode) }
            }
        }
        scope.launch {
            MockBackend.info.collect { info ->
                if (_state.value.mode == ConsoleMode.Mock) {
                    _state.update {
                        it.copy(
                            stageIndex = info.index, stageCount = info.count, stageLabel = info.label,
                            caption = info.caption, playing = info.running,
                        )
                    }
                }
            }
        }
        scope.launch {
            // Reads the client's current endpoints on every reconnect, so it follows a switch to the stand-in.
            runCatching { BackendDiagrams.observeLiveUpdates(client) { event -> onEvent(event) } }
        }

        if (realBackendReachable()) {
            runCatching { refresh(ConsoleMode.Live) }
        } else {
            useMockBackend()
        }
    }

    /** A short probe with its own client, so it never disturbs the shared client's sticky endpoint. */
    private suspend fun realBackendReachable(): Boolean =
        runCatching {
            ArchifyBackendClient(defaultConfig.copy(connectTimeoutMs = PROBE_TIMEOUT_MS)).fetchCatalog()
        }.isSuccess

    private suspend fun useMockBackend() {
        val ctx = appContext ?: return
        if (!MockBackend.start(ctx)) {
            _state.update { it.copy(mode = ConsoleMode.Connecting, sourceLabel = "没有后端，也没有可回放的数据") }
            return
        }
        client.config = defaultConfig.copy(candidateBaseUrls = listOf(MockBackend.BASE_URL), connectTimeoutMs = 1_500)
        runCatching { refresh(ConsoleMode.Mock) }
            .onFailure { _state.update { s -> s.copy(sourceLabel = "模拟后端启动失败：${it.message}") } }
        MockBackend.play(true)
    }

    // ------------------------------------------------------------------ the one data path

    private suspend fun refresh(mode: ConsoleMode) {
        val (_, entries) = client.fetchCatalog()
        // The console draws the architecture and the flows; the 3D atlas loads itself in its own window.
        val wanted = entries.filter { it.id == "functional-architecture" || it.type == "sequence" || it.id == "local-sequence" }
        val diagrams = wanted.mapNotNull { entry ->
            val path = ArchifyContract.resolveCatalogDiagramPath(entry, setOf("sequence", "architecture")) ?: return@mapNotNull null
            val raw = client.tryFetchApiJson(path)?.rawJson ?: return@mapNotNull null
            runCatching { DiagramJsonDecoder.decode(raw) }.getOrNull()
        }
        if (diagrams.none { it is ArchitectureDiagram }) error("backend returned no architecture diagram")
        val idealRaw = runCatching { BackendDiagrams.fetchIdealPlan()?.rawJson }.getOrNull()
        val driftRaw = runCatching { client.fetchDrift().rawJson }.getOrNull()

        val changed = pendingChanged
        pendingChanged = emptyList()
        val previous = _state.value
        val label = if (mode == ConsoleMode.Mock) "模拟后端 · 真实捕获数据" else "实时 · ${client.activeEndpoint.orEmpty()}"
        val built = ConsoleMapper.build(
            base = previous.copy(mode = mode, sourceLabel = label),
            diagrams = diagrams, idealRaw = idealRaw, driftRaw = driftRaw, changedFiles = changed,
        )
        val grew = previous.mode == mode && previous.seqRows.isNotEmpty() && built.seqRows.size > previous.seqRows.size
        _state.value = built.copy(seqNewFrom = if (grew) previous.seqRows.size else Int.MAX_VALUE)
        if (changed.isNotEmpty()) flash("AI 刚修改了 ${changed.first()}")
    }

    private fun onEvent(event: ArchifyServerEvent) {
        if (_state.value.mode == ConsoleMode.Connecting) return
        when (event.event) {
            "history" -> return
            "update" -> {
                val payload = runCatching { JSONObject(event.data) }.getOrNull()
                val paths = listOf("changed", "files", "projectFiles").flatMap { key ->
                    val values = payload?.optJSONArray(key) ?: return@flatMap emptyList()
                    (0 until values.length()).mapNotNull { i ->
                        val value = values.opt(i)
                        (value as? String ?: (value as? JSONObject)?.optString("path")).orEmpty().takeIf(String::isNotBlank)
                    }
                }
                if (paths.isNotEmpty()) pendingChanged = paths
                refreshRequests.trySend(Unit)
            }
            "drift", "turn", "authored" -> refreshRequests.trySend(Unit)
        }
    }

    private fun flash(text: String) {
        noticeJob?.cancel()
        _state.update { it.copy(notice = text) }
        noticeJob = scope.launch {
            delay(FLASH_MS)
            _state.update { it.copy(notice = null, flashLabels = emptySet(), seqNewFrom = Int.MAX_VALUE) }
        }
    }

    // ------------------------------------------------------------------ controls

    fun select(label: String) = _state.update { it.copy(selected = if (it.selected == label) null else label) }

    /** Step controls exist only for the stand-in backend; a real backend moves on its own. */
    fun next() { if (_state.value.mode == ConsoleMode.Mock) MockBackend.next() }
    fun prev() { if (_state.value.mode == ConsoleMode.Mock) MockBackend.prev() }
    fun togglePlay() { if (_state.value.mode == ConsoleMode.Mock) MockBackend.play(!_state.value.playing) }

    /** "暂缓": the same real call in both modes. The stand-in answers by moving to the captured "deferred" moment. */
    fun defer() {
        scope.launch {
            val id = _state.value.driftId ?: return@launch
            runCatching { client.deferDriftEmpty(id) }
                .onFailure { flash("暂缓失败：${it.message}") }
            refreshRequests.trySend(Unit)
        }
    }

    /** From the stand-in back to a real backend, if one has appeared. */
    fun reconnect() {
        scope.launch {
            if (!realBackendReachable()) {
                flash("没有找到后端，继续使用模拟后端")
                return@launch
            }
            MockBackend.stop()
            client.config = defaultConfig
            runCatching { refresh(ConsoleMode.Live) }.onFailure { flash("连接后端失败：${it.message}") }
        }
    }
}
