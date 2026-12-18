package com.example.codegraphvolumetric.p4c71ae29

import com.example.codegraphvolumetric.p4c71ae29.console.ConsoleMapper
import com.example.codegraphvolumetric.p4c71ae29.console.ConsoleState
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.DiagramJsonDecoder
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ConsoleMapperTest {
    private val demo = File("src/main/assets/demo")

    private fun stage(prefix: String): ConsoleState? {
        if (!File(demo, "manifest.json").exists()) return null
        val dir = demo.listFiles { f -> f.isDirectory && f.name.startsWith(prefix) }?.firstOrNull() ?: return null
        val diagrams = File(dir, "diagrams").listFiles { f -> f.name.endsWith(".json") && f.name != "dependency-3d.json" }
            .orEmpty().sortedBy { it.name }.mapNotNull { runCatching { DiagramJsonDecoder.decode(it.readText()) }.getOrNull() }
        return ConsoleMapper.build(
            base = ConsoleState(),
            diagrams = diagrams,
            idealRaw = File(dir, "ideal.json").takeIf { it.exists() }?.readText(),
            driftRaw = File(dir, "drift.json").takeIf { it.exists() }?.readText(),
            changedFiles = emptyList(),
        )
    }

    @Test
    fun baselineIsClean() {
        val s = stage("00") ?: return
        assertTrue(s.actual.isNotEmpty())
        assertTrue(s.actual.all { it.state == "none" })
        assertEquals(0, s.redCount)
    }

    @Test
    fun violationReddensActualIdealAndEdgesTogether() {
        val s = stage("03") ?: return
        assertTrue("actual has a red box", s.actual.any { it.state == "red" })
        assertTrue("ideal has the same box red", s.ideal.any { it.state == "red" && s.actual.any { a -> a.state == "red" && a.label == it.label } })
        assertTrue("a dependency edge is red", s.edges.any { it.state == "red" })
        assertTrue(s.headline.isNotBlank())
        assertTrue(s.driftId != null)
    }

    @Test
    fun deferredIsLightRedEverywhere() {
        val s = stage("04") ?: return
        assertTrue(s.actual.any { it.state == "light_red" })
        assertTrue(s.actual.none { it.state == "red" })
        assertEquals(0, s.redCount)
        assertTrue(s.lightCount > 0)
    }

    @Test
    fun trackedFlowGrowsAfterTheCodeChange() {
        val before = stage("01") ?: return
        val after = stage("02") ?: return
        assertTrue("stage 02 shows the flow the user registered", after.seqTitle.contains("登记"))
        assertTrue(after.seqRows.size >= before.seqRows.size)
    }

    @Test
    fun touchedModuleFlashesItsBox() {
        if (!File(demo, "manifest.json").exists()) return
        val dir = demo.listFiles { f -> f.isDirectory && f.name.startsWith("01") }?.firstOrNull() ?: return
        val s = ConsoleMapper.build(
            ConsoleState(), emptyList(), File(dir, "ideal.json").readText(), null,
            listOf("src/service/order-service.ts"),
        )
        assertTrue(s.flashLabels.contains("订单服务"))
    }
}
