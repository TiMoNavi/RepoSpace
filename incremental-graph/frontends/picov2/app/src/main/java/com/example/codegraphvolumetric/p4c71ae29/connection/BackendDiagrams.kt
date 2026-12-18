package com.example.codegraphvolumetric.p4c71ae29.connection

import com.archify.client.ArchifyBackendClient
import com.archify.client.ArchifyClientException
import com.archify.client.ArchifyContract
import com.archify.client.ArchifyEventStream
import com.archify.client.ArchifyServerEvent
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.DependencyAtlas3DDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.DependencyAtlasDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.DependencyCycleDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.DiagramJsonDecoder
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.PlanarDiagram
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Unified PICO backend diagram loader aligned with `frontends/android/connection/BackendDiagrams.kt`.
 * Fetches all 13 diagram types (both planar 2D and 3D views) from Archify 4173 and subscribes to
 * live `/events` SSE push notifications.
 */
object BackendDiagrams {
    private val supportedTypes = setOf(
        "celesketch-3d",
        "galaxy-3d",
        "architecture",
        "class",
        "dataflow",
        "erd",
        "lifecycle",
        "sequence",
        "timeline",
        "tree",
        "waterfall",
        "workflow",
    )

    val activeEndpoint: String?
        get() = ArchifyBackendClient.shared.activeEndpoint

    suspend fun fetchIdealPlan(
        client: ArchifyBackendClient = ArchifyBackendClient.shared,
    ) = client.tryFetchApiJson("/api/ideal")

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

    suspend fun observeLiveUpdates(
        client: ArchifyBackendClient = ArchifyBackendClient.shared,
        onConnectionChanged: (connected: Boolean, baseUrl: String?) -> Unit = { _, _ -> },
        onDiagramsChanged: suspend (ArchifyServerEvent) -> Unit,
    ) {
        ArchifyEventStream.observe(
            client = client,
            onConnectionChanged = onConnectionChanged,
        ) { event ->
            if (event.event in setOf("update", "authored", "history", "turn", "drift")) {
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
