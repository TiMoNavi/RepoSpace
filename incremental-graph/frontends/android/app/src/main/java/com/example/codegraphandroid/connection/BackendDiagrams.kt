package com.example.codegraphandroid.connection

import com.archify.client.ArchifyBackendClient
import com.archify.client.ArchifyClientException
import com.archify.client.ArchifyContract
import com.archify.client.ArchifyEventStream
import com.archify.client.ArchifyServerEvent
import com.example.codegraphandroid.visualization.DependencyAtlas3DDiagram
import com.example.codegraphandroid.visualization.DependencyAtlasDiagram
import com.example.codegraphandroid.visualization.DependencyCycleDiagram
import com.example.codegraphandroid.visualization.DiagramJsonDecoder
import com.example.codegraphandroid.visualization.PlanarDiagram
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Android connection adapter backed by the shared `com.archify.client` module.
 *
 * Probes adb reverse (`127.0.0.1:4173`), emulator host loopback (`10.0.2.2:4173`),
 * and configured LAN debug hosts, validates all `/api/...` paths via [ArchifyContract],
 * and exposes live `/events` SSE push notifications.
 */
object BackendDiagrams {
    private val supportedTypes = setOf(
        "celesketch-3d", "galaxy-3d", "architecture", "class", "dataflow", "erd", "lifecycle",
        "sequence", "timeline", "tree", "waterfall", "workflow",
    )

    val activeEndpoint: String?
        get() = ArchifyBackendClient.shared.activeEndpoint

    /** Loads visible, supported documents in catalog order through the shared client. */
    suspend fun load(
        cached: List<PlanarDiagram> = emptyList(),
        client: ArchifyBackendClient = ArchifyBackendClient.shared,
    ): List<PlanarDiagram> = withContext(Dispatchers.IO) {
        val (_, entries) = try {
            client.fetchCatalog()
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (error: ArchifyClientException) {
            throw error
        } catch (error: Exception) {
            throw ArchifyClientException("Unable to read diagram service: ${error.message ?: "unknown error"}", error)
        }

        val diagrams = mutableListOf<PlanarDiagram>()
        entries.forEach { entry ->
            val path = ArchifyContract.resolveCatalogDiagramPath(
                entry = entry,
                supportedCustomTypes = supportedTypes,
            ) ?: return@forEach
            val body = client.tryFetchApiJson(path)?.rawJson ?: return@forEach

            if (entry.id == "dependency-3d") {
                val reusableViews = reusableDependencyViews(cached, body)
                if (reusableViews != null) {
                    diagrams.addAll(reusableViews)
                } else {
                    try {
                        diagrams.addAll(DiagramJsonDecoder.decodeDependencyViews(body))
                    } catch (_: Exception) {
                        // Leave bundled views in place for an incomplete online snapshot.
                    }
                }
                return@forEach
            }

            val diagram = try {
                DiagramJsonDecoder.decode(body)
            } catch (_: Exception) {
                return@forEach
            }
            if (diagram.envelope.diagramType in supportedTypes) {
                diagrams += diagram
            }
        }

        if (diagrams.isEmpty()) {
            throw ArchifyClientException("The diagram service returned no supported diagrams")
        }
        diagrams
    }

    /** Subscribes to shared `/events` SSE updates so Android refreshes automatically when diagrams change. */
    suspend fun observeLiveUpdates(
        client: ArchifyBackendClient = ArchifyBackendClient.shared,
        onConnectionChanged: (connected: Boolean, baseUrl: String?) -> Unit = { _, _ -> },
        onDiagramsChanged: suspend (ArchifyServerEvent) -> Unit,
    ) {
        ArchifyEventStream.observe(
            client = client,
            onConnectionChanged = onConnectionChanged,
        ) { event ->
            if (event.event in setOf("update", "authored", "history", "turn")) {
                onDiagramsChanged(event)
            }
        }
    }

    private fun reusableDependencyViews(cached: List<PlanarDiagram>, rawJson: String): List<PlanarDiagram>? {
        val views = cached.filter {
            it is DependencyAtlasDiagram || it is DependencyCycleDiagram || it is DependencyAtlas3DDiagram
        }
        return views.takeIf { it.size == 3 && it.all { diagram -> diagram.envelope.rawJson == rawJson } }
    }
}
