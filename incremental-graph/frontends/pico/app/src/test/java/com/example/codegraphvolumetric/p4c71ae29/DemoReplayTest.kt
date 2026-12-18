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
}
