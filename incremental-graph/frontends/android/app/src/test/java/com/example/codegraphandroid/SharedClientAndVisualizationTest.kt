package com.example.codegraphandroid

import com.archify.client.ArchifyCatalogEntry
import com.archify.client.ArchifyContract
import com.archify.client.ArchifyEndpointConfig
import com.example.codegraphandroid.visualization.CelesketchDecoder
import com.example.codegraphandroid.visualization.CelesketchDiagram
import com.example.codegraphandroid.visualization.CelesketchGeometryBuilder
import com.example.codegraphandroid.visualization.DiagramJsonDecoder
import com.example.codegraphandroid.visualization.GalaxyNavLevel
import com.example.codegraphandroid.visualization.GalaxyNebulaController
import com.example.codegraphandroid.visualization.GalaxyNebulaDecoder
import com.example.codegraphandroid.visualization.GalaxyNebulaSceneBuilder
import org.json.JSONObject
import java.io.File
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

    @Test
    fun galaxyNebulaBuildsFullSphericalHierarchyAndDrillsThroughAllLevels() {
        val assetFile = File("src/main/assets/diagrams/galaxy-3d.json")
        assertTrue("Expected bundled galaxy-3d.json at ${assetFile.absolutePath}", assetFile.exists())
        val doc = GalaxyNebulaDecoder.decode(assetFile.readText(Charsets.UTF_8))
        assertEquals(6, doc.clusters.size)
        assertTrue(doc.redViolations.isNotEmpty())
        assertTrue(doc.queryPresets.isNotEmpty())

        val scene = GalaxyNebulaSceneBuilder.build(doc)
        assertEquals(6, scene.clusters.size)
        assertTrue("Expected nested sub-clusters", scene.subClusters.size >= 15)
        assertTrue("Expected star systems", scene.systems.size >= 150)
        assertTrue("Expected full spherical gravity-field point cloud", scene.gravityPointCount >= 10_000)
        assertTrue("Expected volumetric nebula haze sprites", scene.hazePointCount >= 100)
        assertEquals(1400, scene.backdropPointCount)
        assertTrue("Expected red violation arcs", scene.redViolations.isNotEmpty())

        val ctrl = GalaxyNebulaController(scene)
        assertEquals(GalaxyNavLevel.GALAXY, ctrl.level)
        ctrl.selectCluster(scene.clusters.first())
        assertEquals(GalaxyNavLevel.CLUSTER, ctrl.level)
        val firstSub = scene.clusters.first().topSubs.first()
        ctrl.selectSub(firstSub)
        assertEquals(GalaxyNavLevel.SUB, ctrl.level)
        val firstSys = firstSub.allSystems.first { it.planets.isNotEmpty() }
        ctrl.selectSystem(firstSys)
        assertEquals(GalaxyNavLevel.SYSTEM, ctrl.level)
        ctrl.selectPlanet(firstSys.planets.first())
        assertEquals(GalaxyNavLevel.PLANET, ctrl.level)

        assertTrue(ctrl.runPreset(doc.queryPresets.first()))
        assertTrue(ctrl.queryIds.isNotEmpty())
        ctrl.stepUpLevel()
        assertEquals(GalaxyNavLevel.GALAXY, ctrl.level)
        assertTrue(ctrl.queryIds.isEmpty())
    }

    @Test
    fun celesketchBuilds3dMeshesTubesAndRecursiveSubWorlds() {
        val assetFile = File("src/main/assets/diagrams/celesketch-3d.json")
        assertTrue("Expected bundled celesketch-3d.json", assetFile.exists())
        val doc = CelesketchDecoder.decode(JSONObject(assetFile.readText(Charsets.UTF_8)))
        assertTrue("Expected components", doc.components.size >= 50)
        assertTrue("Expected connections", doc.connections.size >= 50)

        val rootWorld = CelesketchGeometryBuilder.buildWorld(doc, null)
        assertEquals(5, rootWorld.instances.size)
        assertTrue("Expected 3D shell triangles", rootWorld.instances.all { it.shellVerts.isNotEmpty() })
        assertTrue("Expected 3D wireframe edges", rootWorld.instances.all { it.edgeVerts.isNotEmpty() })
        assertTrue("Expected 3D glowing connection tubes", rootWorld.tubeTriVerts.isNotEmpty())
        assertTrue("Expected animated light wisps", rootWorld.wisps.isNotEmpty())

        val parentNode = rootWorld.instances.first { it.childCount > 0 }.component
        val childWorld = CelesketchGeometryBuilder.buildWorld(doc, parentNode.id)
        assertTrue("Expected child nodes in drilled world", childWorld.instances.isNotEmpty())
        assertTrue("Expected projected connections in child world", childWorld.connectionCount > 0)
    }
}
