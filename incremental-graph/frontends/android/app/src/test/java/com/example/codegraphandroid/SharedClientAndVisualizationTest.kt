package com.example.codegraphandroid

import com.archify.client.ArchifyCatalogEntry
import com.archify.client.ArchifyContract
import com.archify.client.ArchifyEndpointConfig
import com.example.codegraphandroid.visualization.ArchitectureDiagram
import com.example.codegraphandroid.visualization.CelesketchDiagram
import com.example.codegraphandroid.visualization.DiagramJsonDecoder
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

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
    fun decoderReadsAiUnderstandingPassportForFunctionalArchitecture() {
        val raw = """
            {
              "schema_version": 1,
              "diagram_type": "architecture",
              "meta": { "title": "功能架构 · Demo", "subtitle": "AI 增量理解 2/2 个模块 · ollama · qwen2.5:1.5b" },
              "components": [
                {
                  "id": "domain-a", "type": "backend", "label": "核心引擎", "sublabel": "2 个模块 · 8 个文件 · 1200 行",
                  "tag": "AI", "explanation": "AI 归纳（2 个模块）：负责解析与增量更新。",
                  "sources": [
                    { "path": "incremental-graph/core/engine/index.ts", "line": 12, "end_line": 24, "label": "start()" },
                    { "path": "incremental-graph/core/engine/helper.ts" }
                  ],
                  "drilldowns": [ { "href": "functional-architecture.d-abc123.html", "label": "核心引擎 · 模块", "diagram_type": "architecture" } ]
                },
                { "id": "domain-b", "type": "backend", "label": "公共工具", "sublabel": "1 个模块", "tag": "待 AI 理解", "explanation": "AI 理解不可用：静态结构" }
              ],
              "connections": [ { "id": "e1", "from": "domain-a", "to": "domain-b", "label": "2 次导入" } ]
            }
        """.trimIndent()
        val decoded = DiagramJsonDecoder.decode(raw)
        assertTrue(decoded is ArchitectureDiagram)
        val diagram = decoded as ArchitectureDiagram
        assertEquals("AI 增量理解 2/2 个模块 · ollama · qwen2.5:1.5b", diagram.envelope.subtitle)
        val engine = diagram.components.first { it.id == "domain-a" }
        assertEquals("AI", engine.tag)
        assertTrue(engine.explanation.contains("负责解析与增量更新"))
        assertEquals(2, engine.sources.size)
        assertEquals("incremental-graph/core/engine/index.ts", engine.sources[0].path)
        assertEquals(12, engine.sources[0].line)
        assertEquals(24, engine.sources[0].endLine)
        assertEquals("start()", engine.sources[0].label)
        assertNull(engine.sources[1].line)
        assertEquals("functional-architecture.d-abc123.html", engine.drilldown?.href)
        assertEquals("核心引擎 · 模块", engine.drilldown?.label)
        val shared = diagram.components.first { it.id == "domain-b" }
        assertEquals("待 AI 理解", shared.tag)
        assertTrue(shared.sources.isEmpty())
        assertNull(shared.drilldown)
        assertEquals(1, diagram.connections.size)
        assertEquals("2 次导入", diagram.connections.first().label)
    }

    @Test
    fun bundledFunctionalArchitectureCarriesAiExplanationsAndEvidence() {
        val file = File("src/main/assets/diagrams/functional-architecture.json")
        assertTrue("bundled asset missing: ${file.absolutePath}", file.isFile)
        val diagram = DiagramJsonDecoder.decode(file.readText()) as ArchitectureDiagram
        assertTrue(diagram.components.isNotEmpty())
        assertTrue("expected AI-tagged domains", diagram.components.any { it.tag == "AI" })
        assertTrue("every component carries an explanation", diagram.components.all { it.explanation.isNotBlank() })
        assertTrue("at least one verified source citation", diagram.components.any { it.sources.isNotEmpty() })
        assertTrue("drilldown links survive decoding", diagram.components.any { it.drilldown != null })
        assertTrue(diagram.envelope.subtitle.contains("AI 增量理解"))
    }
}
