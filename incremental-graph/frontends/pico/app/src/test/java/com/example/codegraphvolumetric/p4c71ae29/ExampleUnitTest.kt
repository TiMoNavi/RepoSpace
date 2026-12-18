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
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.ArchitectureDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.DiagramJsonDecoder
import com.example.codegraphvolumetric.p4c71ae29.visualization.stage.SHARED_WORKBENCH_TABLETOP_Y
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
    fun treeDependencyAtlas_buildsAndAlignsAboveSharedWorkbench() {
        val raw = readAssetFile("dependency-3d-atlas.json")
        val doc = DependencyAtlasDecoder.decode(raw)
        assertTrue("Expected non-empty tree modules", doc.modules.isNotEmpty())
        val scene = DependencyAtlasSceneBuilder.build(doc)
        assertTrue("Expected non-empty tree point cloud", scene.pointCount > 1000)
        val alignment = computeAtlasStageAlignment(scene)
        assertTrue(
            "Tree pivot should sit above workbench tabletop",
            alignment.stagePivotWorldY > SHARED_WORKBENCH_TABLETOP_Y,
        )
    }

    @Test
    fun galaxyNebula_decodesAndPartitionsByGalaxyWithGravityWells() {
        val raw = readAssetFile("galaxy-3d.json")
        val doc = GalaxyNebulaDecoder.decode(raw)
        assertEquals(6, doc.clusters.size)
        assertTrue("Expected cycle red violations", doc.redViolations.isNotEmpty())

        val built = GalaxyNebulaSceneBuilder.build(doc)
        assertEquals(doc.clusters.size, built.galaxyBuckets.size)
        assertTrue("Expected multi-thousand sampled galaxy points", built.totalPointCount > 4000)
        assertTrue("Every galaxy bucket should own static local points", built.galaxyBuckets.all { it.pointCount > 100 })
        assertTrue("Expected galaxy & cluster gravity wells for 3-layer shells", built.gravityWells.size >= doc.clusters.size)
        assertTrue("Galaxy pivot floats above shared workbench", GALAXY_STAGE_PIVOT_Y > SHARED_WORKBENCH_TABLETOP_Y)

        val (plyBuf, splatCount) = GalaxyNebulaSceneBuilder.buildGalaxyGaussianPlyBuffer(built)
        assertTrue("Expected sparse 3DGS galaxy splats", splatCount > 100)
        assertTrue("Direct PLY buffer must be readable", plyBuf.remaining() > splatCount * 68)
    }

    @Test
    fun functionalArchitectureAsset_carriesAiUnderstandingPassport() {
        val raw = readAssetFile("functional-architecture.json")
        val diagram = DiagramJsonDecoder.decode(raw)
        assertTrue("Expected an architecture diagram", diagram is ArchitectureDiagram)
        val arch = diagram as ArchitectureDiagram
        assertTrue("Expected AI-tagged domains", arch.components.any { it.tag == "AI" })
        assertTrue("Every domain carries an explanation", arch.components.all { it.explanation.isNotBlank() })
        assertTrue("Verified source citations survive decoding", arch.components.any { it.sources.isNotEmpty() })
        assertTrue("Drill-down links survive decoding", arch.components.any { it.drilldown != null })
        assertTrue("Subtitle reports AI understanding", arch.envelope.subtitle.contains("AI 增量理解"))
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
}
