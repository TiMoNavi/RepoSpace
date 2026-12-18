package com.example.codegraphandroid

import com.archify.client.ArchifyCatalogEntry
import com.archify.client.ArchifyContract
import com.archify.client.ArchifyEndpointConfig
import com.example.codegraphandroid.visualization.CelesketchDiagram
import com.example.codegraphandroid.visualization.DiagramJsonDecoder
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SharedClientAndVisualizationTest {
    @Test
    fun sharedContractValidatesPathsAndResolvesCatalogEntries() {
        assertTrue(ArchifyContract.isSafeApiPath("/api/catalog"))
        assertTrue(ArchifyContract.isSafeApiPath("/api/diagrams/celesketch-3d.json"))
        assertFalse(ArchifyContract.isSafeApiPath("http://evil.example/api/catalog"))
        assertFalse(ArchifyContract.isSafeApiPath("/api/../secrets"))

        val builtIn = ArchifyCatalogEntry(id = "celesketch-3d", type = "celesketch-3d", title = "Celesketch")
        assertEquals("/api/diagrams/celesketch-3d.json", ArchifyContract.resolveCatalogDiagramPath(builtIn))

        val unsupportedCustom = ArchifyCatalogEntry(id = "custom:foo", type = "unknown", title = "Foo")
        assertNull(ArchifyContract.resolveCatalogDiagramPath(unsupportedCustom, setOf("architecture")))
    }

    @Test
    fun endpointConfigPrioritizesActiveHostWithoutDuplicates() {
        val config = ArchifyEndpointConfig().withPreferredEndpoint("http://10.0.2.2:4173/")
        assertEquals("http://10.0.2.2:4173", config.normalizedCandidates.first())
        assertEquals(config.normalizedCandidates.distinct().size, config.normalizedCandidates.size)
    }

    @Test
    fun decoderParsesCelesketchEnvelopeViaSharedContract() {
        val raw = """
            {
              "schema_version": 1,
              "diagram_type": "celesketch-3d",
              "meta": { "title": "Spatial Workbench", "subtitle": "Live" },
              "document": { "nodes": [], "edges": [] }
            }
        """.trimIndent()
        val decoded = DiagramJsonDecoder.decode(raw)
        assertTrue(decoded is CelesketchDiagram)
        assertEquals("Spatial Workbench", decoded.envelope.title)
        assertEquals("celesketch-3d", decoded.envelope.diagramType)
    }
}
