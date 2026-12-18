package com.example.codegraphvolumetric.p4c71ae29

import com.example.codegraphvolumetric.p4c71ae29.connection.DemoReplay
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class DemoReplayTest {
    @Test
    fun manifestParsesStagesInOrder() {
        val stages = DemoReplay.parseManifest(
            """{"stages":[
                {"id":"00-baseline","label":"基线","caption":"c0","dir":"00-baseline","changedFiles":[]},
                {"id":"03-violation-red","label":"偏离","caption":"c3","dir":"03-violation-red","changedFiles":["src/cli.ts","src/db.ts"]}
            ]}""",
        )
        assertEquals(listOf("00-baseline", "03-violation-red"), stages.map { it.id })
        assertEquals(listOf("src/cli.ts", "src/db.ts"), stages[1].changedFiles)
    }

    @Test
    fun driftSummaryCountsRedAndLightRed() {
        val (red, light, headline) = DemoReplay.summarizeDrift(
            """{"entries":[
                {"id":"drift-a","visualState":"red","summary":"cli 越过边界依赖 db"},
                {"id":"drift-b","visualState":"light_red","summary":"x"},
                {"id":"drift-c","visualState":"none"}
            ]}""",
        )
        assertEquals(1, red)
        assertEquals(1, light)
        assertEquals("cli 越过边界依赖 db", headline)
    }

    @Test
    fun emptyOrBrokenDriftIsAllClear() {
        assertEquals(Triple(0, 0, ""), DemoReplay.summarizeDrift(null))
        assertEquals(Triple(0, 0, ""), DemoReplay.summarizeDrift("not json"))
    }

    /** Runs only once the capture exists: the real red stage must actually be red, deferred light red. */
    @Test
    fun capturedStagesTellTheRedStory() {
        val demo = File("src/main/assets/demo")
        if (!File(demo, "manifest.json").exists()) return
        val stages = DemoReplay.parseManifest(File(demo, "manifest.json").readText())
        fun drift(id: String) = DemoReplay.summarizeDrift(
            File(demo, "${stages.first { it.id.startsWith(id) }.dir}/drift.json").readText(),
        )
        assertTrue("stage 03 must report red", drift("03").first > 0)
        assertTrue("stage 04 must be deferred to light red", drift("04").second > 0 && drift("04").first == 0)
        assertEquals("baseline must be clean", 0, drift("00").first)

        // Every view must carry per-node red, not just the dependency atlas: functional architecture, tree, sequence.
        fun states(stageId: String, diagram: String, list: String): List<String> {
            val dir = stages.first { it.id.startsWith(stageId) }.dir
            val root = org.json.JSONObject(File(demo, "$dir/diagrams/$diagram.json").readText())
            val items = root.optJSONArray(list) ?: return emptyList()
            return List(items.length()) { items.getJSONObject(it).optString("driftState", "none") }
        }
        assertTrue(states("03", "functional-architecture", "components").contains("red"))
        assertTrue(states("03", "file-tree", "nodes").contains("red"))
        assertTrue(states("03", "local-sequence", "participants").contains("red"))
        assertTrue(states("04", "functional-architecture", "components").contains("light_red"))
        assertTrue(states("00", "functional-architecture", "components").none { it != "none" })
    }

    @Test
    fun nodesWithoutDriftStateRemainNoneAcrossAllDecoders() {
        val diagramsDir = File("src/main/assets/diagrams")
        if (!diagramsDir.exists()) return
        val jsonFiles = diagramsDir.listFiles { f -> f.name.endsWith(".json") }.orEmpty()
        for (file in jsonFiles) {
            val raw = file.readText()
            if (file.name.startsWith("dependency-3d")) {
                val views = com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.DiagramJsonDecoder.decodeDependencyViews(raw)
                val cycle = views.filterIsInstance<com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.DependencyCycleDiagram>().first()
                assertTrue("Clean dependency modules stay none in ${file.name}", cycle.modules.all { it.driftState == "none" })
            } else {
                val decoded = runCatching {
                    com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.DiagramJsonDecoder.decode(raw)
                }.getOrNull() ?: continue
                when (decoded) {
                    is com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.ArchitectureDiagram ->
                        assertTrue(decoded.components.all { it.driftState == "none" })
                    is com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.TreeDiagram ->
                        assertTrue(decoded.nodes.all { it.driftState == "none" })
                    is com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.SequenceDiagram ->
                        assertTrue(decoded.participants.all { it.driftState == "none" })
                    is com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.WorkflowDiagram ->
                        assertTrue(decoded.nodes.all { it.driftState == "none" })
                    is com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.DataflowDiagram ->
                        assertTrue(decoded.nodes.all { it.driftState == "none" })
                    is com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.LifecycleDiagram ->
                        assertTrue(decoded.states.all { it.driftState == "none" })
                    is com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.ErdDiagram ->
                        assertTrue(decoded.entities.all { it.driftState == "none" })
                    is com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.ClassDiagram ->
                        assertTrue(decoded.types.all { it.driftState == "none" })
                    else -> Unit
                }
            }
        }

        // Verify stage 03 violation reddens only the violated checkout modules, leaving order-service clean
        val demo = File("src/main/assets/demo/03-violation-red/diagrams")
        if (!demo.exists()) return
        val arch = com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.DiagramJsonDecoder.decode(
            File(demo, "functional-architecture.json").readText(),
        ) as com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.ArchitectureDiagram
        val redArchLabels = arch.components.filter { it.driftState == "red" }.map { it.label }.toSet()
        val cleanArchLabels = arch.components.filter { it.driftState == "none" }.map { it.label }.toSet()
        assertEquals(setOf("结账界面", "订单数据层"), redArchLabels)
        assertTrue("订单服务" in cleanArchLabels)
    }
}
