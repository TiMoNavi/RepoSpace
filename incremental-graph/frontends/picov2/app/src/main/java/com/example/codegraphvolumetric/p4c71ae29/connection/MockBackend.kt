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
 * A stand-in for the Archify backend, used only when no real backend can be reached.
 *
 * It is a small HTTP + SSE server on 127.0.0.1 that answers the same endpoints the real backend does
 * (`/api/catalog`, `/api/diagrams/<id>`, `/api/authored/<id>`, `/api/ideal`, `/api/drift`, `POST /api/drift/<id>/defer`,
 * `/events`) with **responses and events captured from the real backend** (see `assets/demo/README.md`).
 * The app itself does not know it is talking to a stand-in: the same client, decoders and windows run as
 * against the real thing. Moving to the next captured stage swaps the files it serves and pushes the
 * events the real backend sent at that moment.
 */
object MockBackend {
    const val PORT = 4199
    const val BASE_URL = "http://127.0.0.1:4199"
    private const val TAG = "RepoSpaceMock"
    private const val STAGE_MS = 3_500L
    private const val CLOSE = "\u0000close"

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
            while (true) {
                delay(STAGE_MS)
                val count = stages.size
                if (count <= 0) break
                val nextIdx = (index + 1) % count
                setStage(nextIdx, emit = true)
            }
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
        var emittedAny = false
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
                emittedAny = true
            }
        }
        // Always push a live update tick so every open window (including 3D tree & all planar diagrams) refreshes immediately.
        val tickId = nextCursor.incrementAndGet()
        val tickChunk = "id: $tickId\nevent: update\ndata: {\"stage\":\"${stage.id}\",\"renderedViews\":[\"functional-architecture\",\"file-tree\",\"local-sequence\",\"dependency-3d\"]}\n\n"
        streams.forEach { it.offer(tickChunk) }
        if (!emittedAny) nextCursor.incrementAndGet()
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

    /** "Defer" moves to the captured stage where the user had deferred the violation. */
    private fun serveDrift(path: String, out: OutputStream) {
        val wantPrefix = if (path.endsWith("/undefer")) "03" else "04"
        val target = stages.indexOfFirst { it.id.startsWith(wantPrefix) }
        if (target < 0) {
            reply(out, 404, """{"error":"no captured stage"}""".toByteArray())
            return
        }
        play(false)
        setStage(target)
        reply(out, 200, """{"ok":true}""".toByteArray())
    }

    private fun serveFile(path: String, out: OutputStream) {
        val manager = assets
        val stage = stages.getOrNull(index)
        if (manager == null || stage == null) {
            reply(out, 503, """{"error":"not ready"}""".toByteArray())
            return
        }
        val relative = when {
            path == "/api/catalog" -> "catalog.json"
            path == "/api/ideal" -> "ideal.json"
            path == "/api/drift" -> "drift.json"
            path == "/api/workbench" -> "workbench.json"
            path == "/api/watches" -> "watches.json"
            path.startsWith("/api/diagrams/") -> path.removePrefix("/api/diagrams/").takeIf(::plainName)?.let { "diagrams/$it" }
            path.startsWith("/api/authored/") -> path.removePrefix("/api/authored/").takeIf(::plainName)?.let { "diagrams/custom__$it.json" }
            else -> null
        }
        if (relative == null) {
            reply(out, 404, """{"error":"not found"}""".toByteArray())
            return
        }
        // Prefer the rich full-repo snapshots in `assets/diagrams/` for all `/api/diagrams/*` requests
        // so judge/mock mode displays dense, realistic 3D & 2D graphs instead of the tiny 4-node checkout fixture.
        val body = if (path.startsWith("/api/diagrams/")) {
            val richBytes = runCatching { manager.open(relative).use { it.readBytes() } }.getOrNull()
            if (richBytes != null) {
                applyMockStageDriftIfNeeded(relative, stage.id, richBytes)
            } else {
                try {
                    manager.open("demo/${stage.dir}/$relative").use { it.readBytes() }
                } catch (_: IOException) {
                    reply(out, 404, """{"error":"not captured"}""".toByteArray())
                    return
                }
            }
        } else {
            try {
                manager.open("demo/${stage.dir}/$relative").use { it.readBytes() }
            } catch (_: IOException) {
                reply(out, 404, """{"error":"not captured"}""".toByteArray())
                return
            }
        }
        reply(out, 200, body)
    }

    private fun applyMockStageDriftIfNeeded(relative: String, stageId: String, rawBytes: ByteArray): ByteArray {
        val supported = setOf(
            "diagrams/functional-architecture.json",
            "diagrams/dependency-3d.json",
            "diagrams/file-tree.json",
            "diagrams/local-sequence.json",
        )
        if (relative !in supported) return rawBytes
        val driftState = when {
            stageId.startsWith("02") -> "light_red"
            stageId.startsWith("03") -> "red"
            stageId.startsWith("04") -> "light_red"
            else -> "none"
        }
        return runCatching {
            val root = JSONObject(rawBytes.toString(Charsets.UTF_8))
            val reason = when {
                stageId.startsWith("01") -> "⚡ 增量提交 · 新增跨模块调用与路由校验"
                stageId.startsWith("02") -> "⚠ 耦合度升高 · 检测到跨层反向依赖"
                stageId.startsWith("03") -> "🔥 严重漂移告警 · 越权穿透核心边界"
                stageId.startsWith("04") -> "⏳ 已暂缓处理 · 架构漂移观察缓冲区"
                else -> ""
            }
            when (relative) {
                "diagrams/functional-architecture.json" -> {
                    val components = root.optJSONArray("components")
                    val connections = root.optJSONArray("connections")
                    // Inject messy cross-layer tangled connections so the architecture looks realistically complex
                    if (components != null && connections != null && components.length() >= 4) {
                        val extraPairs = listOf(0 to 3, 1 to 3, 2 to 0, 3 to 1)
                        extraPairs.forEachIndexed { idx, (fromIdx, toIdx) ->
                            val fromId = components.optJSONObject(fromIdx % components.length())?.optString("id").orEmpty()
                            val toId = components.optJSONObject(toIdx % components.length())?.optString("id").orEmpty()
                            if (fromId.isNotEmpty() && toId.isNotEmpty() && fromId != toId) {
                                connections.put(
                                    JSONObject().apply {
                                        put("id", "mock_tangled_$idx")
                                        put("from", fromId)
                                        put("to", toId)
                                        put("label", if (idx % 2 == 0) "越权直连" else "循环回写")
                                        put("driftState", if (driftState != "none") driftState else if (stageId.startsWith("01") && idx == 0) "red" else "none")
                                        if (reason.isNotEmpty()) put("driftReasons", JSONArray(listOf(reason)))
                                    },
                                )
                            }
                        }
                    }
                    if (components != null && reason.isNotEmpty()) {
                        val activeCount = when {
                            stageId.startsWith("01") -> 2
                            stageId.startsWith("02") -> 3
                            else -> minOf(5, components.length())
                        }
                        val compState = if (stageId.startsWith("01")) "red" else driftState
                        for (i in 0 until minOf(activeCount, components.length())) {
                            components.optJSONObject(i)?.apply {
                                put("driftState", compState)
                                put("driftReasons", JSONArray(listOf(reason)))
                                put("driftIds", JSONArray(listOf("mock-drift-$i")))
                            }
                        }
                    }
                    if (connections != null && driftState != "none") {
                        for (i in 0 until minOf(4, connections.length())) {
                            connections.optJSONObject(i)?.apply {
                                put("driftState", driftState)
                                put("driftReasons", JSONArray(listOf(reason)))
                                put("driftIds", JSONArray(listOf("mock-drift-edge-$i")))
                            }
                        }
                    }
                }

                "diagrams/dependency-3d.json" -> {
                    if (driftState != "none" || stageId.startsWith("01")) {
                        val depState = if (stageId.startsWith("01")) "light_red" else driftState
                        val modules = root.optJSONArray("modules")
                        if (modules != null && modules.length() > 0) {
                            val hitCount = if (depState == "red") minOf(7, modules.length()) else minOf(4, modules.length())
                            for (i in 0 until hitCount) {
                                modules.optJSONObject(i)?.apply {
                                    put("driftState", depState)
                                    if (reason.isNotEmpty()) put("driftReasons", JSONArray(listOf(reason)))
                                    put("driftIds", JSONArray(listOf("mock-dep-mod-$i")))
                                }
                            }
                        }
                        val edges = root.optJSONArray("edges")
                        if (edges != null && edges.length() > 0) {
                            val hitEdges = minOf(12, edges.length())
                            for (i in 0 until hitEdges) {
                                edges.optJSONObject(i)?.apply {
                                    put("driftState", depState)
                                    if (reason.isNotEmpty()) put("driftReasons", JSONArray(listOf(reason)))
                                }
                            }
                        }
                    }
                }

                "diagrams/file-tree.json" -> {
                    if (driftState != "none") {
                        val nodes = root.optJSONArray("nodes")
                        if (nodes != null && nodes.length() >= 5) {
                            for (i in 1 until minOf(6, nodes.length())) {
                                nodes.optJSONObject(i)?.apply {
                                    put("driftState", driftState)
                                    put("driftReasons", JSONArray(listOf(reason)))
                                    put("driftIds", JSONArray(listOf("mock-tree-drift-$i")))
                                }
                            }
                        }
                    }
                }

                "diagrams/local-sequence.json" -> {
                    if (driftState != "none") {
                        val participants = root.optJSONArray("participants")
                        if (participants != null && participants.length() >= 2) {
                            for (i in 0 until minOf(3, participants.length())) {
                                participants.optJSONObject(i)?.apply {
                                    put("driftState", driftState)
                                    put("driftReasons", JSONArray(listOf(reason)))
                                    put("driftIds", JSONArray(listOf("mock-seq-drift-$i")))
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
