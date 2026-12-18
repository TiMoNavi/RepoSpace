package com.example.codegraphvolumetric.p4c71ae29.connection

import android.content.Context
import com.archify.client.ArchifyBackendClient
import com.archify.client.ArchifyContract
import com.archify.client.ArchifyEventStream
import com.archify.client.ArchifyFetchResult
import com.archify.client.ArchifyServerEvent
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.channelFlow
import kotlinx.coroutines.flow.shareIn
import kotlinx.coroutines.withContext

/**
 * Unified PICO connection & data repository backed by `shared-kotlin-client`.
 * Centralizes bundled asset fallback, live Archify 4173 fetching, and SSE `/events`
 * subscriptions across all 3D volumetric and 2D planar views.
 */
object PicoDiagramRepository {
    val backendClient: ArchifyBackendClient = ArchifyBackendClient.shared

    private val BUNDLED_ASSETS: Map<String, String> = mapOf(
        "dependency-3d" to "diagrams/dependency-3d-atlas.json",
        "galaxy-3d" to "diagrams/galaxy-3d.json",
        "celesketch-3d" to "diagrams/celesketch-3d.json",
        "functional-architecture" to "diagrams/functional-architecture.json",
        "file-tree" to "diagrams/file-tree.json",
        "local-sequence" to "diagrams/local-sequence.json",
    )

    // Independent window compositions share one subscription while any diagram is open.
    val updates = channelFlow {
        observeLiveEvents { event ->
            if (event.event == "update" || event.event == "drift") send(event)
        }
    }.shareIn(CoroutineScope(SupervisorJob() + Dispatchers.IO), SharingStarted.WhileSubscribed())

    fun readBundledRawBlocking(context: Context, diagramId: String): String {
        val assetPath = BUNDLED_ASSETS[diagramId]
            ?: error("Unknown bundled PICO diagram id: $diagramId")
        val raw = context.assets.open(assetPath).bufferedReader(Charsets.UTF_8).use { it.readText() }
        return ArchifyContract.stripBom(raw)
    }

    suspend fun readBundledRaw(context: Context, diagramId: String): String =
        withContext(Dispatchers.IO) {
            readBundledRawBlocking(context, diagramId)
        }

    fun readBundledCelesketchDocumentBlocking(context: Context): String =
        ArchifyContract.extractCelesketchDocumentJson(readBundledRawBlocking(context, "celesketch-3d"))

    suspend fun tryFetchLiveDiagram(diagramId: String): ArchifyFetchResult? =
        backendClient.tryFetchDiagram(diagramId)

    suspend fun tryFetchLiveCelesketchDocument(): Pair<String, String>? {
        val live = backendClient.tryFetchDiagram("celesketch-3d") ?: return null
        val docJson = runCatching { ArchifyContract.extractCelesketchDocumentJson(live.rawJson) }.getOrNull()
            ?: return null
        return live.baseUrl to docJson
    }

    suspend fun observeLiveEvents(
        onConnectionChanged: (connected: Boolean, baseUrl: String?) -> Unit = { _, _ -> },
        onEvent: suspend (ArchifyServerEvent) -> Unit,
    ) {
        ArchifyEventStream.observe(
            client = backendClient,
            onConnectionChanged = onConnectionChanged,
            onEvent = onEvent,
        )
    }
}
