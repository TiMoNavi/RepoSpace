package com.example.codegraphvolumetric.p4c71ae29

import com.archify.client.ArchifyCatalogEntry
import com.archify.client.ArchifyContract
import com.archify.client.ArchifyEndpointConfig
import com.example.codegraphvolumetric.p4c71ae29.visualization.dependency3d.DependencyAtlasDecoder
import com.example.codegraphvolumetric.p4c71ae29.visualization.dependency3d.DependencyAtlasSceneBuilder
import com.example.codegraphvolumetric.p4c71ae29.visualization.dependency3d.computeAtlasStageAlignment
import com.example.codegraphvolumetric.p4c71ae29.visualization.galaxy3d.GALAXY_STAGE_PIVOT_Y
import com.example.codegraphvolumetric.p4c71ae29.visualization.galaxy3d.GalaxyNebulaDecoder
import com.example.codegraphvolumetric.p4c71ae29.visualization.galaxy3d.GalaxyNebulaSceneBuilder
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.CelesketchDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.DependencyAtlas3DDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.DependencyAtlasDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.DependencyCycleDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.DiagramJsonDecoder
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.GalaxyNebulaDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.stage.SHARED_WORKBENCH_TABLETOP_Y
import com.example.codegraphvolumetric.p4c71ae29.visualization.stage.OfficeGeometry
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ExampleUnitTest {
    private fun readAssetFile(relativeName: String): String {
        val candidates = listOf(
            File("src/main/assets/diagrams/$relativeName"),
            File("app/src/main/assets/diagrams/$relativeName"),
        )
        val found = candidates.firstOrNull { it.isFile }
            ?: error("Missing test asset $relativeName in ${File(".").absolutePath}")
        return found.readText(Charsets.UTF_8)
    }

    @Test
    fun officeGeometry_matchesSeatedThirtyTwoInchMonitorReference() {
        assertEquals(0.709f, OfficeGeometry.monitorWidthMeters, 0.002f)
        assertEquals(0.399f, OfficeGeometry.monitorHeightMeters, 0.002f)
        assertEquals(1.001f, OfficeGeometry.monitorCenterHeightMeters, 0.002f)
        assertEquals(0.261f, OfficeGeometry.monitorCenterAboveDeskMeters, 0.002f)
        assertEquals(-0.46f, OfficeGeometry.deskSurfaceRelativeToEyeMeters, 0.001f)
        assertEquals(-0.261f, OfficeGeometry.tabletopRelativeToMonitorMeters, 0.002f)
    }

    @Test
    fun treeDependencyAtlas_buildsAndAlignsAboveSharedWorkbench() {
        assertEquals(
            "Shared tabletop should match RepoSpace_PICO calibrated desk plane",
            -0.680f,
            SHARED_WORKBENCH_TABLETOP_Y,
            0.001f,
        )
        val raw = readAssetFile("dependency-3d-atlas.json")
        val doc = DependencyAtlasDecoder.decode(raw)
        assertTrue("Expected non-empty tree modules", doc.modules.isNotEmpty())
        val scene = DependencyAtlasSceneBuilder.build(doc)
        assertTrue("Expected non-empty tree point cloud", scene.pointCount > 1000)
        val alignment = computeAtlasStageAlignment(scene)
        val rootFlareY = alignment.stagePivotLocalY - alignment.pivotLocalY - 0.006f
        assertEquals(
            "Tree root flare should meet the startup-view-relative tabletop",
            SHARED_WORKBENCH_TABLETOP_Y,
            rootFlareY,
            0.001f,
        )
        assertTrue(
            "Tree pivot should sit above the startup-view-relative tabletop",
            alignment.stagePivotLocalY > SHARED_WORKBENCH_TABLETOP_Y,
        )
    }

    @Test
    fun galaxyNebula_decodesAndPartitionsByGalaxyWithGravityWells() {
        val raw = readAssetFile("galaxy-3d.json")
        val doc = GalaxyNebulaDecoder.decode(raw)
        assertEquals(6, doc.clusters.size)
        assertTrue("Expected cycle red violations", doc.redViolations.isNotEmpty())

        val built = GalaxyNebulaSceneBuilder.build(doc)
        assertEquals(doc.clusters.size, built.clusters.size)
        assertTrue("Expected multi-thousand sampled galaxy points", built.totalPointCount > 4000)
        assertTrue("Expected galaxy & cluster gravity wells for 3-layer shells", built.gravityWells.size >= doc.clusters.size)
        assertTrue("Galaxy pivot floats above shared workbench", GALAXY_STAGE_PIVOT_Y > SHARED_WORKBENCH_TABLETOP_Y)
    }

    @Test
    fun sharedArchifyClientContract_validatesEndpointsAndUnwrapsCelesketch() {
        assertTrue(ArchifyContract.isSafeApiPath("/api/diagrams/dependency-3d.json"))
        assertTrue(!ArchifyContract.isSafeApiPath("http://evil.example/api/diagrams/x.json"))
        assertTrue(!ArchifyContract.isSafeApiPath("/api/../secrets"))

        val rawCelesketch = readAssetFile("celesketch-3d.json")
        val docJson = ArchifyContract.extractCelesketchDocumentJson(rawCelesketch)
        assertTrue("Extracted Celesketch document must carry components", docJson.contains("\"components\""))

        val resolvedCustom = ArchifyContract.resolveCatalogDiagramPath(
            ArchifyCatalogEntry(id = "custom:billing-flow", type = "workflow", title = "Billing"),
        )
        assertEquals("/api/authored/billing-flow", resolvedCustom)

        val config = ArchifyEndpointConfig().withPreferredEndpoint("http://192.168.1.203:4173/")
        assertEquals("http://192.168.1.203:4173", config.normalizedCandidates.first())
    }

    @Test
    fun allSyncedAndroidDiagrams_decodeForUnifiedSpatialUi() {
        val depViews = DiagramJsonDecoder.decodeDependencyViews(readAssetFile("dependency-3d.json"))
        assertEquals(3, depViews.size)
        assertTrue(depViews.any { it is DependencyAtlasDiagram })
        assertTrue(depViews.any { it is DependencyCycleDiagram })
        assertTrue(depViews.any { it is DependencyAtlas3DDiagram })

        val celesketch = DiagramJsonDecoder.decode(readAssetFile("celesketch-3d.json"))
        assertTrue("Expected CelesketchDiagram", celesketch is CelesketchDiagram)

        val galaxy = DiagramJsonDecoder.decode(readAssetFile("galaxy-3d.json"))
        assertTrue("Expected GalaxyNebulaDiagram", galaxy is GalaxyNebulaDiagram)

        val planarAssets = listOf(
            "functional-architecture.json",
            "file-tree.json",
            "local-sequence.json",
            "agent-tool-call.workflow.json",
            "drilldown-api.dataflow.json",
            "agent-run.lifecycle.json",
            "checkout-ledger.erd.json",
            "payment-processors.class.json",
            "archify-dev-activity.timeline.json",
            "checkout-request.waterfall.json",
        )
        planarAssets.forEach { file ->
            val decoded = DiagramJsonDecoder.decode(readAssetFile(file))
            assertTrue("Decoded $file should have non-blank title", decoded.envelope.title.isNotBlank())
        }
    }
}
