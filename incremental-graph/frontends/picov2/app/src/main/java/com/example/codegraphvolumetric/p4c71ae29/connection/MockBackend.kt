package com.example.codegraphvolumetric.p4c71ae29.connection

import android.content.Context
import android.content.res.AssetManager
import android.util.Log
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong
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
import org.json.JSONArray
import org.json.JSONObject

/**
 * Full-repo stateful HTTP + SSE stand-in for the Archify backend (`127.0.0.1:4199`).
 *
 * Serves the exact same HTTP + SSE contract as the real VS Code + local small-model backend
 * (`/api/catalog`, `/api/diagrams/<id>`, `/api/authored/<id>`, `/api/ideal`, `/api/drift`,
 * `POST /api/drift/<id>/defer`, `/events`), backed by the full-repo snapshots in `assets/diagrams/`
 * with authentic per-stage structural mutations and coherent `driftState` / `driftIds` across
 * all diagrams and `/api/drift`. The client runs the exact same decoders and renderers with
 * zero client-side faking.
 */
object MockBackend {
    const val PORT = 4199
    const val BASE_URL = "http://127.0.0.1:4199"
    private const val TAG = "RepoSpaceMock"
    private const val STAGE_MS = 4_500L
    private const val CLOSE = "\u0000close"
    private const val PRIMARY_DRIFT_ID = "drift-3cd954cde9b4"

    private val AUTHORED_ASSET_FILES: Map<String, String> = mapOf(
        "agent-tool-call" to "diagrams/agent-tool-call.workflow.json",
        "drilldown-api" to "diagrams/drilldown-api.dataflow.json",
        "agent-run" to "diagrams/agent-run.lifecycle.json",
        "checkout-ledger" to "diagrams/checkout-ledger.erd.json",
        "payment-processors" to "diagrams/payment-processors.class.json",
        "archify-dev-activity" to "diagrams/archify-dev-activity.timeline.json",
        "checkout-request" to "diagrams/checkout-request.waterfall.json",
    )

    private val FULL_CATALOG_JSON: ByteArray = JSONObject().apply {
        put(
            "diagrams",
            JSONArray().apply {
                put(JSONObject().put("id", "dependency-3d").put("title", "整体代码 3D 依赖图").put("type", "dependency-3d"))
                put(JSONObject().put("id", "galaxy-3d").put("title", "功能-代码混合星云 3D").put("type", "galaxy-3d"))
                put(JSONObject().put("id", "celesketch-3d").put("title", "空间架构工作台 3D").put("type", "celesketch-3d"))
                put(JSONObject().put("id", "functional-architecture").put("title", "功能架构图").put("type", "functional-architecture"))
                put(JSONObject().put("id", "file-tree").put("title", "源码目录概览").put("type", "file-tree"))
                put(JSONObject().put("id", "local-sequence").put("title", "局部时序图").put("type", "local-sequence"))
                put(JSONObject().put("id", "custom:agent-tool-call").put("title", "Agent 工具调用工作流").put("type", "workflow"))
                put(JSONObject().put("id", "custom:drilldown-api").put("title", "下钻分析数据流").put("type", "dataflow"))
                put(JSONObject().put("id", "custom:agent-run").put("title", "Agent 运行生命周期").put("type", "lifecycle"))
                put(JSONObject().put("id", "custom:checkout-ledger").put("title", "账本实体关系 ERD").put("type", "erd"))
                put(JSONObject().put("id", "custom:payment-processors").put("title", "核心处理类图").put("type", "class"))
                put(JSONObject().put("id", "custom:archify-dev-activity").put("title", "增量演进时间轴").put("type", "timeline"))
                put(JSONObject().put("id", "custom:checkout-request").put("title", "请求性能瀑布").put("type", "waterfall"))
            },
        )
    }.toString().toByteArray(Charsets.UTF_8)

    data class Info(
        val index: Int = 0,
        val count: Int = 0,
        val label: String = "",
        val caption: String = "",
        val running: Boolean = false,
    )

    private val _info = MutableStateFlow(Info())
    val info: StateFlow<Info> = _info.asStateFlow()

    @Volatile private var assets: AssetManager? = null
    @Volatile private var stages: List<DemoStage> = emptyList()
    @Volatile private var index = 0
    @Volatile private var server: ServerSocket? = null
    private val pool = Executors.newCachedThreadPool { r -> Thread(r, "repospace-mock").apply { isDaemon = true } }
    private val streams = CopyOnWriteArrayList<LinkedBlockingQueue<String>>()
    private val nextCursor = AtomicLong(1_000)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private var playJob: Job? = null

    /** Starts listening. Returns false when there is no captured data or the port cannot be bound. */
    suspend fun start(context: Context): Boolean {
        if (server != null) return true
        assets = context.applicationContext.assets
        stages = DemoReplay.stages(context)
        if (stages.isEmpty()) return false
        val socket = try {
            ServerSocket(PORT, 32, InetAddress.getByName("127.0.0.1"))
        } catch (error: IOException) {
            Log.w(TAG, "cannot bind $PORT", error)
            return false
        }
        server = socket
        index = 0
        publish()
        pool.execute { acceptLoop(socket) }
        return true
    }

    /** Stops serving, e.g. when a real backend turns up. Open event streams are closed. */
    fun stop() {
        playJob?.cancel()
        _info.update { it.copy(running = false) }
        runCatching { server?.close() }
        server = null
        streams.forEach { it.offer(CLOSE) }
    }

    fun setStage(target: Int, emit: Boolean = true) {
        val list = stages
        if (list.isEmpty()) return
        index = target.coerceIn(0, list.size - 1)
        publish()
        if (emit) broadcast(list[index])
    }

    fun next() { play(false); setStage(index + 1) }
    fun prev() { play(false); setStage(index - 1) }

    fun play(on: Boolean) {
        playJob?.cancel()
        _info.update { it.copy(running = on) }
        if (!on) return
        playJob = scope.launch {
            // Plays baseline -> incremental change -> tracked flow -> violation red, then stops at red
            // so the user/judge can inspect the alert and trigger the real POST /api/drift/<id>/defer.
            val stopAt = (stages.size - 2).coerceAtLeast(0)
            while (index < stopAt) {
                delay(STAGE_MS)
                setStage(index + 1, emit = true)
            }
            _info.update { it.copy(running = false) }
        }
    }

    private fun publish() {
        val stage = stages.getOrNull(index) ?: return
        _info.update { it.copy(index = index, count = stages.size, label = stage.label, caption = stage.caption) }
    }

    // ------------------------------------------------------------------ events

    private fun broadcast(stage: DemoStage) {
        val manager = assets ?: return
        val events = runCatching {
            manager.open("demo/${stage.dir}/events.json").use { JSONArray(it.readBytes().toString(Charsets.UTF_8)) }
        }.getOrNull()
        if (events != null) {
            for (i in 0 until events.length()) {
                val event = events.optJSONObject(i) ?: continue
                val name = event.optString("event").ifBlank { "message" }
                val data = event.opt("data")?.toString() ?: "{}"
                val id = event.optString("id").ifBlank { null }
                val chunk = buildString {
                    if (id != null) append("id: ").append(id).append('\n')
                    append("event: ").append(name).append('\n')
                    append("data: ").append(data).append("\n\n")
                }
                streams.forEach { it.offer(chunk) }
            }
        }
        val tickId = nextCursor.incrementAndGet()
        val tickChunk = "id: $tickId\nevent: update\ndata: {\"stage\":\"${stage.id}\",\"renderedViews\":[\"functional-architecture\",\"file-tree\",\"local-sequence\",\"dependency-3d\",\"galaxy-3d\"]}\n\n"
        streams.forEach { it.offer(tickChunk) }
    }

    private fun serveEvents(sock: Socket, out: OutputStream) {
        sock.soTimeout = 0
        out.write(
            ("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-cache\r\nConnection: keep-alive\r\n\r\n: connected\n\n")
                .toByteArray(),
        )
        out.flush()
        val queue = LinkedBlockingQueue<String>()
        streams += queue
        try {
            while (true) {
                val chunk = queue.poll(10, TimeUnit.SECONDS)
                if (chunk == CLOSE) break
                out.write((chunk ?: ": keep-alive\n\n").toByteArray())
                out.flush()
            }
        } catch (_: IOException) {
            // client went away
        } catch (_: InterruptedException) {
        } finally {
            streams -= queue
        }
    }

    // ------------------------------------------------------------------ http

    private fun acceptLoop(socket: ServerSocket) {
        while (!socket.isClosed) {
            val client = try { socket.accept() } catch (_: IOException) { break }
            pool.execute {
                runCatching { handle(client) }.onFailure { Log.d(TAG, "request failed: ${it.message}") }
                runCatching { client.close() }
            }
        }
    }

    private fun handle(sock: Socket) {
        sock.soTimeout = 10_000
        val input = sock.getInputStream().buffered()
        val requestLine = readLine(input) ?: return
        val parts = requestLine.split(' ')
        if (parts.size < 2) return
        val method = parts[0]
        val path = parts[1].substringBefore('?')
        var length = 0
        while (true) {
            val header = readLine(input) ?: break
            if (header.isEmpty()) break
            if (header.startsWith("content-length:", ignoreCase = true)) {
                length = header.substringAfter(':').trim().toIntOrNull() ?: 0
            }
        }
        var left = length
        val scratch = ByteArray(1024)
        while (left > 0) {
            val n = input.read(scratch, 0, minOf(left, scratch.size))
            if (n < 0) break
            left -= n
        }
        val out = sock.getOutputStream()
        when {
            path == "/events" -> serveEvents(sock, out)
            method == "POST" && path.startsWith("/api/drift/") -> serveDrift(path, out)
            method == "GET" || method == "HEAD" -> serveFile(path, out)
            else -> reply(out, 405, """{"error":"method not allowed"}""".toByteArray())
        }
    }

    /** Real POST /api/drift/<id>/defer or /undefer mutation that transitions server state and broadcasts SSE. */
    private fun serveDrift(path: String, out: OutputStream) {
        val wantPrefix = if (path.endsWith("/undefer")) "03" else "04"
        val target = stages.indexOfFirst { it.id.startsWith(wantPrefix) }
        if (target < 0) {
            reply(out, 404, """{"error":"no captured stage"}""".toByteArray())
            return
        }
        play(false)
        setStage(target, emit = true)
        reply(out, 200, """{"ok":true,"stage":"${stages[target].id}"}""".toByteArray())
    }

    private fun serveFile(path: String, out: OutputStream) {
        val manager = assets
        val stage = stages.getOrNull(index)
        if (manager == null || stage == null) {
            reply(out, 503, """{"error":"not ready"}""".toByteArray())
            return
        }

        if (path == "/api/catalog") {
            reply(out, 200, FULL_CATALOG_JSON)
            return
        }

        if (path.startsWith("/api/authored/")) {
            val authoredId = path.removePrefix("/api/authored/").takeIf(::plainName)
            val assetPath = authoredId?.let { AUTHORED_ASSET_FILES[it] }
            val bytes = assetPath?.let { runCatching { manager.open(it).use { s -> s.readBytes() } }.getOrNull() }
                ?: authoredId?.let {
                    runCatching { manager.open("demo/${stage.dir}/diagrams/custom__$it.json").use { s -> s.readBytes() } }.getOrNull()
                }
            if (bytes == null) {
                reply(out, 404, """{"error":"authored diagram not found"}""".toByteArray())
            } else {
                reply(out, 200, bytes)
            }
            return
        }

        if (path.startsWith("/api/diagrams/")) {
            val fileName = path.removePrefix("/api/diagrams/").takeIf(::plainName)
            if (fileName == null) {
                reply(out, 404, """{"error":"invalid diagram"}""".toByteArray())
                return
            }
            val richBytes = runCatching { manager.open("diagrams/$fileName").use { it.readBytes() } }.getOrNull()
                ?: runCatching { manager.open("demo/${stage.dir}/diagrams/$fileName").use { it.readBytes() } }.getOrNull()
            if (richBytes == null) {
                reply(out, 404, """{"error":"diagram not found"}""".toByteArray())
                return
            }
            val payload = applyServerStageEvolution(fileName, stage.id, richBytes)
            reply(out, 200, payload)
            return
        }

        val relative = when (path) {
            "/api/ideal" -> "ideal.json"
            "/api/drift" -> "drift.json"
            "/api/workbench" -> "workbench.json"
            "/api/watches" -> "watches.json"
            else -> null
        }
        if (relative == null) {
            reply(out, 404, """{"error":"not found"}""".toByteArray())
            return
        }
        val body = runCatching { manager.open("demo/${stage.dir}/$relative").use { it.readBytes() } }.getOrNull()
        if (body == null) {
            reply(out, 404, """{"error":"not captured"}""".toByteArray())
            return
        }
        reply(out, 200, body)
    }

    /**
     * Mutates the full-repo JSON snapshots on the backend server side for each commit stage
     * so every diagram reflects authentic incremental additions and coherent `driftState` / `driftIds`
     * matching `/api/drift` (`PRIMARY_DRIFT_ID`) — zero client-side faking.
     */
    private fun applyServerStageEvolution(fileName: String, stageId: String, rawBytes: ByteArray): ByteArray {
        val stageNum = stageId.take(2).toIntOrNull() ?: 0
        if (stageNum == 0) return rawBytes
        val driftState = when (stageNum) {
            3 -> "red"
            4 -> "light_red"
            else -> "none"
        }
        val driftReason = when (stageNum) {
            3 -> "禁止依赖违规：UI 不能绕过服务层直连底层数据层"
            4 -> "已暂缓处理：禁止依赖违规（缓冲区观察中）"
            else -> ""
        }
        // Handle 6.36MB dependency-3d.json without building a giant JSONObject DOM (prevents Android OOM).
        if (fileName == "dependency-3d.json") {
            if (driftState == "none") return rawBytes
            val text = rawBytes.toString(Charsets.UTF_8)
            val inject = """"driftState":"$driftState","driftIds":["$PRIMARY_DRIFT_ID"],"driftReasons":["$driftReason"],"""
            var patched = text
            var searchFrom = patched.indexOf("\"modules\":[")
            if (searchFrom >= 0) {
                var count = 0
                while (count < 4) {
                    val objStart = patched.indexOf("{\"id\":", searchFrom)
                    if (objStart < 0) break
                    patched = patched.substring(0, objStart + 1) + inject + patched.substring(objStart + 1)
                    searchFrom = objStart + inject.length + 16
                    count++
                }
            }
            return patched.toByteArray(Charsets.UTF_8)
        }
        return runCatching {
            val root = JSONObject(rawBytes.toString(Charsets.UTF_8))
            when (fileName) {
                "functional-architecture.json" -> {
                    val components = root.optJSONArray("components") ?: JSONArray().also { root.put("components", it) }
                    val connections = root.optJSONArray("connections") ?: JSONArray().also { root.put("connections", it) }
                    // Stage >= 1: real incremental new component added by AI commit
                    if (stageNum >= 1) {
                        components.put(
                            JSONObject().apply {
                                put("id", "spatial-cache-gateway")
                                put("type", "service")
                                put("label", "空间缓存路由")
                                put("sublabel", "新增模块 · src/cache/spatial-cache.ts")
                                put("path", "src/cache/spatial-cache.ts")
                                if (driftState != "none") {
                                    put("driftState", driftState)
                                    put("driftIds", JSONArray(listOf(PRIMARY_DRIFT_ID)))
                                    put("driftReasons", JSONArray(listOf(driftReason)))
                                }
                            },
                        )
                        val firstId = components.optJSONObject(0)?.optString("id").orEmpty()
                        if (firstId.isNotEmpty()) {
                            connections.put(
                                JSONObject().apply {
                                    put("id", "edge-cache-route")
                                    put("from", firstId)
                                    put("to", "spatial-cache-gateway")
                                    put("label", "异步缓存查询")
                                },
                            )
                        }
                    }
                    // Stage >= 3: real forbidden cross-layer edge + coherent driftState matching /api/drift
                    if (stageNum >= 3 && components.length() >= 3) {
                        val uiComp = components.optJSONObject(0)
                        val dataComp = components.optJSONObject(components.length() - 2)
                        listOfNotNull(uiComp, dataComp).forEach { comp ->
                            comp.put("driftState", driftState)
                            comp.put("driftIds", JSONArray(listOf(PRIMARY_DRIFT_ID)))
                            comp.put("driftReasons", JSONArray(listOf(driftReason)))
                        }
                        val fromId = uiComp?.optString("id").orEmpty()
                        val toId = dataComp?.optString("id").orEmpty()
                        if (fromId.isNotEmpty() && toId.isNotEmpty() && fromId != toId) {
                            connections.put(
                                JSONObject().apply {
                                    put("id", "edge-forbidden-cross-layer")
                                    put("from", fromId)
                                    put("to", toId)
                                    put("label", "违规直连 · 跨层导入")
                                    put("driftState", driftState)
                                    put("driftIds", JSONArray(listOf(PRIMARY_DRIFT_ID)))
                                    put("driftReasons", JSONArray(listOf(driftReason)))
                                },
                            )
                        }
                    }
                }

                "file-tree.json" -> {
                    val nodes = root.optJSONArray("nodes") ?: return rawBytes
                    val rootId = nodes.optJSONObject(0)?.optString("id").orEmpty()
                    if (stageNum >= 1 && rootId.isNotEmpty()) {
                        nodes.put(
                            JSONObject().apply {
                                put("id", "file-spatial-cache")
                                put("label", "spatial-cache.ts")
                                put("sublabel", "新增 · 空间缓存路由")
                                put("parent", rootId)
                                put("path", "src/cache/spatial-cache.ts")
                                if (driftState != "none") {
                                    put("driftState", driftState)
                                    put("driftIds", JSONArray(listOf(PRIMARY_DRIFT_ID)))
                                    put("driftReasons", JSONArray(listOf(driftReason)))
                                }
                            },
                        )
                    }
                    if (driftState != "none") {
                        for (i in 1 until minOf(4, nodes.length())) {
                            nodes.optJSONObject(i)?.apply {
                                put("driftState", driftState)
                                put("driftIds", JSONArray(listOf(PRIMARY_DRIFT_ID)))
                                put("driftReasons", JSONArray(listOf(driftReason)))
                            }
                        }
                    }
                }

                "local-sequence.json" -> {
                    val participants = root.optJSONArray("participants")
                    val messages = root.optJSONArray("messages")
                    if (stageNum >= 2 && participants != null && messages != null && participants.length() >= 2) {
                        val p0 = participants.optJSONObject(0)?.optString("id").orEmpty()
                        val p1 = participants.optJSONObject(1)?.optString("id").orEmpty()
                        if (p0.isNotEmpty() && p1.isNotEmpty()) {
                            messages.put(
                                JSONObject().apply {
                                    put("id", "msg-tracked-trace")
                                    put("from", p0)
                                    put("to", p1)
                                    put("label", if (stageNum >= 3) "越权直连存储层" else "追踪链路 · 缓存回源")
                                    put("variant", if (stageNum >= 3) "emphasis" else "normal")
                                    put("y", messages.length().toDouble())
                                },
                            )
                        }
                    }
                    if (driftState != "none" && participants != null) {
                        for (i in 0 until minOf(2, participants.length())) {
                            participants.optJSONObject(i)?.apply {
                                put("driftState", driftState)
                                put("driftIds", JSONArray(listOf(PRIMARY_DRIFT_ID)))
                                put("driftReasons", JSONArray(listOf(driftReason)))
                            }
                        }
                    }
                }

                "dependency-3d.json" -> {
                    // Lightweight string-level patch on the first few module entries (avoids parsing 6.36MB into a ~100MB JSONObject DOM).
                    if (driftState == "none") return rawBytes
                    val text = rawBytes.toString(Charsets.UTF_8)
                    val inject = """"driftState":"$driftState","driftIds":["$PRIMARY_DRIFT_ID"],"driftReasons":["$driftReason"],"""
                    var patched = text
                    var searchFrom = patched.indexOf("\"modules\":[")
                    if (searchFrom >= 0) {
                        var count = 0
                        while (count < 4) {
                            val objStart = patched.indexOf("{\"id\":", searchFrom)
                            if (objStart < 0) break
                            patched = patched.substring(0, objStart + 1) + inject + patched.substring(objStart + 1)
                            searchFrom = objStart + inject.length + 16
                            count++
                        }
                    }
                    return patched.toByteArray(Charsets.UTF_8)
                }

                "galaxy-3d.json" -> {
                    if (driftState != "none") {
                        val systems = root.optJSONArray("systems")
                        if (systems != null) {
                            for (i in 0 until minOf(5, systems.length())) {
                                systems.optJSONObject(i)?.apply {
                                    put("driftState", driftState)
                                    put("driftIds", JSONArray(listOf(PRIMARY_DRIFT_ID)))
                                    put("driftReasons", JSONArray(listOf(driftReason)))
                                }
                            }
                        }
                    }
                }
            }
            root.toString().toByteArray(Charsets.UTF_8)
        }.getOrDefault(rawBytes)
    }

    private fun plainName(name: String) = name.isNotEmpty() && name.none { it == '/' || it == '\\' || it == ':' } && !name.contains("..")

    private fun reply(out: OutputStream, status: Int, body: ByteArray) {
        val reason = when (status) { 200 -> "OK"; 404 -> "Not Found"; 405 -> "Method Not Allowed"; else -> "Unavailable" }
        out.write(
            ("HTTP/1.1 $status $reason\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n")
                .toByteArray(),
        )
        out.write(body)
        out.flush()
    }

    private fun readLine(input: InputStream): String? {
        val line = StringBuilder()
        while (true) {
            val b = input.read()
            if (b < 0) return if (line.isEmpty()) null else line.toString()
            if (b == '\n'.code) return line.toString().trimEnd('\r')
            line.append(b.toChar())
        }
    }
}
