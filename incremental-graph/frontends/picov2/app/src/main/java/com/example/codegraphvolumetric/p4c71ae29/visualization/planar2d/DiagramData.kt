package com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d

import android.content.Context
import com.archify.client.ArchifyContract
import org.json.JSONArray
import com.example.codegraphvolumetric.p4c71ae29.visualization.driftState
import com.example.codegraphvolumetric.p4c71ae29.visualization.strings
import org.json.JSONObject

data class DiagramEnvelope(
    val schemaVersion: Int,
    val diagramType: String,
    val title: String,
    val subtitle: String,
    val layout: JSONObject,
    val rawJson: String,
)

sealed interface PlanarDiagram {
    val envelope: DiagramEnvelope
}

data class CelesketchDiagram(
    override val envelope: DiagramEnvelope,
    val documentJson: JSONObject,
) : PlanarDiagram

data class GalaxyNebulaDiagram(
    override val envelope: DiagramEnvelope,
    val documentJson: JSONObject,
) : PlanarDiagram

data class ArchitectureDiagram(
    override val envelope: DiagramEnvelope,
    val components: List<ArchitectureComponent>,
    val connections: List<ArchitectureConnection>,
) : PlanarDiagram

data class ArchitectureComponent(
    val id: String,
    val type: String,
    val label: String,
    val sublabel: String,
    val explanation: String = "",
    val path: String = "",
    val moduleIds: List<String> = emptyList(),
    val driftState: String = "none",
    val driftReasons: List<String> = emptyList(),
    val driftIds: List<String> = emptyList(),
)

data class ArchitectureConnection(
    val id: String,
    val from: String,
    val to: String,
    val label: String,
    val driftState: String = "none",
    val driftReasons: List<String> = emptyList(),
    val driftIds: List<String> = emptyList(),
)

data class TreeDiagram(
    override val envelope: DiagramEnvelope,
    val nodes: List<TreeNode>,
) : PlanarDiagram

data class TreeNode(
    val id: String,
    val label: String,
    val sublabel: String,
    val parent: String?,
    val collapsed: Boolean = false,
    val explanation: String = "",
    val path: String = "",
    val driftState: String = "none",
    val driftReasons: List<String> = emptyList(),
    val driftIds: List<String> = emptyList(),
)

data class SequenceDiagram(
    override val envelope: DiagramEnvelope,
    val participants: List<SequenceParticipant>,
    val messages: List<SequenceMessage>,
) : PlanarDiagram

data class SequenceParticipant(
    val id: String,
    val type: String,
    val label: String,
    val sublabel: String,
    val explanation: String = "",
    val path: String = "",
    val driftState: String = "none",
    val driftReasons: List<String> = emptyList(),
    val driftIds: List<String> = emptyList(),
)

data class SequenceMessage(
    val id: String,
    val from: String,
    val to: String,
    val label: String,
    val variant: String,
    val y: Float,
)

data class DependencyModule(
    val id: String,
    val path: String,
    val label: String,
    val files: Int,
    val loc: Int,
    val fanIn: Int,
    val fanOut: Int,
    val driftState: String = "none",
    val driftReasons: List<String> = emptyList(),
    val driftIds: List<String> = emptyList(),
)

data class ModuleDependency(
    val fromModule: String,
    val toModule: String,
    val importCount: Int,
)

data class StrongComponent(
    val moduleIds: List<String>,
)

data class DependencyCycleDiagram(
    override val envelope: DiagramEnvelope,
    val modules: List<DependencyModule>,
    val edges: List<ModuleDependency>,
    val components: List<StrongComponent>,
) : PlanarDiagram {
    val moduleToComponent = components.flatMapIndexed { index, component ->
        component.moduleIds.map { it to index }
    }.toMap()
}

data class DependencyAtlasDiagram(
    val graph: DependencyCycleDiagram,
    val atlas: DependencyAtlas,
) : PlanarDiagram {
    override val envelope: DiagramEnvelope = graph.envelope.copy(
        diagramType = "dependency-atlas",
        title = "代码依赖 Atlas",
    )
}

data class DependencyAtlas3DDiagram(
    override val envelope: DiagramEnvelope,
    val atlas: DependencyAtlas,
) : PlanarDiagram

data class OpaqueDiagram(
    override val envelope: DiagramEnvelope,
) : PlanarDiagram

data class VisualizationData(
    val planarDiagrams: List<PlanarDiagram>,
)

object DiagramJsonDecoder {
    private val authoredTypes = setOf(
        "architecture",
        "workflow",
        "sequence",
        "dataflow",
        "lifecycle",
        "erd",
        "class",
        "tree",
        "timeline",
        "waterfall",
    )

    fun decode(rawJson: String): PlanarDiagram {
        val root = JSONObject(rawJson)
        val envelope = root.toEnvelope(rawJson)
        return when (envelope.diagramType) {
            "architecture" -> ArchitectureDiagram(
                envelope = envelope,
                components = root.array("components").map { item ->
                    ArchitectureComponent(
                        id = item.string("id"),
                        type = item.string("type"),
                        label = item.string("label"),
                        sublabel = item.string("sublabel"),
                        explanation = item.optString("explanation", item.optString("summary")),
                        path = item.optString("path", item.optString("file")),
                        moduleIds = item.strings("modules"),
                        driftState = item.driftState(),
                        driftReasons = item.strings("driftReasons"),
                        driftIds = item.strings("driftIds"),
                    )
                },
                connections = root.array("connections").map { item ->
                    ArchitectureConnection(
                        id = item.string("id"),
                        from = item.string("from"),
                        to = item.string("to"),
                        label = item.string("label"),
                        driftState = item.driftState(),
                        driftReasons = item.strings("driftReasons"),
                        driftIds = item.strings("driftIds"),
                    )
                },
            )

            "tree" -> TreeDiagram(
                envelope = envelope,
                nodes = root.array("nodes").map { item ->
                    TreeNode(
                        id = item.string("id"),
                        label = item.string("label"),
                        sublabel = item.string("sublabel"),
                        parent = item.optString("parent").takeIf(String::isNotBlank),
                        collapsed = item.optBoolean("collapsed", false),
                        explanation = item.optString("explanation", item.optString("summary")),
                        path = item.optString("path", item.optString("file")),
                        driftState = item.driftState(),
                        driftReasons = item.strings("driftReasons"),
                        driftIds = item.strings("driftIds"),
                    )
                },
            )

            "sequence" -> SequenceDiagram(
                envelope = envelope,
                participants = root.array("participants").map { item ->
                    SequenceParticipant(
                        id = item.string("id"),
                        type = item.string("type"),
                        label = item.string("label"),
                        sublabel = item.string("sublabel"),
                        explanation = item.optString("explanation", item.optString("summary")),
                        path = item.optString("path", item.optString("file")),
                        driftState = item.driftState(),
                        driftReasons = item.strings("driftReasons"),
                        driftIds = item.strings("driftIds"),
                    )
                },
                messages = root.array("messages").mapIndexed { index, item ->
                    SequenceMessage(
                        id = item.optString("id", "message-$index"),
                        from = item.string("from"),
                        to = item.string("to"),
                        label = item.string("label"),
                        variant = item.string("variant"),
                        y = item.optDouble("y", index.toDouble()).toFloat(),
                    )
                },
            )

            "celesketch-3d" -> CelesketchDiagram(
                envelope = envelope,
                documentJson = root.optJSONObject("document") ?: root,
            )
            "galaxy-3d" -> GalaxyNebulaDiagram(
                envelope = envelope,
                documentJson = root.optJSONObject("liveDataset") ?: root,
            )
            "workflow" -> decodeWorkflow(root, envelope)
            "dataflow" -> decodeDataflow(root, envelope)
            "lifecycle" -> decodeLifecycle(root, envelope)
            "erd" -> decodeErd(root, envelope)
            "class" -> decodeClass(root, envelope)
            "timeline" -> decodeTimeline(root, envelope)
            "waterfall" -> decodeWaterfall(root, envelope)

            in authoredTypes -> OpaqueDiagram(envelope)
            else -> OpaqueDiagram(envelope)
        }
    }

    fun decodeIdealPlan(rawJson: String, driftJson: String? = null): ArchitectureDiagram? {
        val root = JSONObject(rawJson)
        val plans = root.optJSONArray("plans") ?: return null
        val plan = (0 until plans.length()).mapNotNull { plans.optJSONObject(it) }.firstOrNull()
            ?: return null
        val source = plan.optJSONObject("diagram") ?: return null
        val normalized = JSONObject(source.toString()).put("diagram_type", "architecture")
        val components = normalized.optJSONArray("components") ?: return null
        val mapped = plan.optJSONArray("components")
        val byModule = driftJson?.let { JSONObject(it).optJSONObject("byModule") }
        for (index in 0 until components.length()) {
            val component = components.optJSONObject(index) ?: continue
            val moduleIds = (0 until (mapped?.length() ?: 0)).asSequence()
                .mapNotNull { mapped?.optJSONObject(it) }
                .firstOrNull { it.optString("componentId") == component.optString("id") }
                ?.optJSONArray("modules")
            if (moduleIds != null) {
                component.put("modules", moduleIds)
                val hits = (0 until moduleIds.length()).mapNotNull { byModule?.optJSONObject(moduleIds.optString(it)) }
                val state = when {
                    hits.any { it.optString("visualState") == "red" } -> "red"
                    hits.any { it.optString("visualState") == "light_red" } -> "light_red"
                    else -> "none"
                }
                if (state != "none") {
                    component.put("driftState", state)
                    val ids = org.json.JSONArray()
                    val reasons = org.json.JSONArray()
                    hits.forEach { hit ->
                        hit.strings("driftIds").forEach(ids::put)
                        hit.strings("reasons").forEach(reasons::put)
                    }
                    component.put("driftIds", ids)
                    component.put("driftReasons", reasons)
                }
            }
        }
        normalized.put("meta", JSONObject().put("title", plan.optString("title", "理想架构")))
        return decode(normalized.toString()) as? ArchitectureDiagram
    }

    fun decodeDependencyViews(rawJson: String): List<PlanarDiagram> {
        val atlas = DependencyAtlasDecoder.decode(rawJson)
        require(atlas.modules.isNotEmpty() && atlas.files.isNotEmpty()) { "No dependency files" }
        val byModule = atlas.files.groupBy(AtlasFile::moduleIndex)
        val modules = atlas.modules.mapIndexed { index, module ->
            val files = byModule[index].orEmpty()
            DependencyModule(
                id = module.id,
                path = module.path,
                label = module.label,
                files = files.size,
                loc = files.sumOf(AtlasFile::loc),
                fanIn = module.fanIn,
                fanOut = module.fanOut,
                driftState = module.driftState,
                driftReasons = module.driftReasons,
                driftIds = module.driftIds,
            )
        }
        val moduleCounts = linkedMapOf<Pair<String, String>, Int>()
        atlas.edges.forEach { edge ->
            val source = modules[atlas.files[edge.fromFile].moduleIndex].id
            val target = modules[atlas.files[edge.toFile].moduleIndex].id
            if (source != target) {
                val key = source to target
                moduleCounts[key] = (moduleCounts[key] ?: 0) + edge.importCount
            }
        }
        val edges = moduleCounts.map { (key, count) -> ModuleDependency(key.first, key.second, count) }
        val envelope = DiagramEnvelope(
            schemaVersion = 1,
            diagramType = "dependency-cycles",
            title = "模块依赖环图",
            subtitle = "箭头从依赖方指向被依赖方",
            layout = JSONObject(),
            rawJson = rawJson,
        )
        val graph = DependencyCycleDiagram(envelope, modules, edges, findStrongComponents(modules, edges))
        return listOf(
            DependencyAtlasDiagram(graph, atlas),
            graph,
            DependencyAtlas3DDiagram(
                envelope.copy(diagramType = "dependency-atlas-3d", title = "3D 依赖点云 Atlas"),
                atlas,
            ),
        )
    }

    fun loadFromAssets(context: Context): VisualizationData {
        fun readAsset(name: String) =
            context.assets.open("diagrams/$name").bufferedReader(Charsets.UTF_8).use { it.readText() }

        val depViews = decodeDependencyViews(readAsset("dependency-3d.json"))
        val atlas2d = depViews.filterIsInstance<DependencyAtlasDiagram>()
        val dep3d = depViews.filterIsInstance<DependencyAtlas3DDiagram>()
        val cycles = depViews.filterIsInstance<DependencyCycleDiagram>()
        return VisualizationData(
            planarDiagrams = atlas2d + listOfNotNull(
                runCatching { decode(readAsset("celesketch-3d.json")) }.getOrNull(),
            ) + dep3d + listOfNotNull(
                runCatching { decode(readAsset("galaxy-3d.json")) }.getOrNull(),
            ) + cycles + listOfNotNull(
                decode(readAsset("functional-architecture.json")),
                decode(readAsset("file-tree.json")),
                decode(readAsset("local-sequence.json")),
                decode(readAsset("agent-tool-call.workflow.json")),
                decode(readAsset("drilldown-api.dataflow.json")),
                decode(readAsset("agent-run.lifecycle.json")),
                decode(readAsset("checkout-ledger.erd.json")),
                decode(readAsset("payment-processors.class.json")),
                decode(readAsset("archify-dev-activity.timeline.json")),
                decode(readAsset("checkout-request.waterfall.json")),
            ),
        )
    }
}

private fun JSONObject.toEnvelope(rawJson: String): DiagramEnvelope {
    val shared = ArchifyContract.parseEnvelope(this, rawJson)
    return DiagramEnvelope(
        schemaVersion = shared.schemaVersion,
        diagramType = shared.diagramType,
        title = shared.title,
        subtitle = shared.subtitle,
        layout = shared.layout,
        rawJson = shared.rawJson,
    )
}

private fun JSONObject.string(key: String) = optString(key)

private fun JSONObject.array(key: String): List<JSONObject> =
    optJSONArray(key).orEmptyJsonArray().objects()

private fun JSONArray?.orEmptyJsonArray() = this ?: JSONArray()

private fun JSONArray.objects(): List<JSONObject> =
    buildList {
        for (index in 0 until length()) optJSONObject(index)?.let(::add)
    }

private fun findStrongComponents(
    modules: List<DependencyModule>,
    edges: List<ModuleDependency>,
): List<StrongComponent> {
    val moduleOrder = modules.mapIndexed { index, module -> module.id to index }.toMap()
    val adjacent = modules.associate { it.id to mutableListOf<String>() }
    edges.forEach { edge -> adjacent[edge.fromModule]?.add(edge.toModule) }
    var nextIndex = 0
    val indexes = mutableMapOf<String, Int>()
    val lowLinks = mutableMapOf<String, Int>()
    val stack = ArrayDeque<String>()
    val onStack = mutableSetOf<String>()
    val found = mutableListOf<StrongComponent>()

    fun connect(id: String) {
        indexes[id] = nextIndex
        lowLinks[id] = nextIndex
        nextIndex++
        stack.addLast(id)
        onStack.add(id)
        adjacent[id].orEmpty().forEach { target ->
            if (target !in indexes) {
                connect(target)
                lowLinks[id] = minOf(lowLinks.getValue(id), lowLinks.getValue(target))
            } else if (target in onStack) {
                lowLinks[id] = minOf(lowLinks.getValue(id), indexes.getValue(target))
            }
        }
        if (lowLinks.getValue(id) == indexes.getValue(id)) {
            val members = mutableListOf<String>()
            var member: String
            do {
                member = stack.removeLast()
                onStack.remove(member)
                members += member
            } while (member != id)
            if (members.size > 1) {
                found += StrongComponent(members.sortedBy { moduleOrder[it] ?: Int.MAX_VALUE })
            }
        }
    }

    modules.forEach { if (it.id !in indexes) connect(it.id) }
    return found.sortedBy { component -> component.moduleIds.minOfOrNull { moduleOrder[it] ?: Int.MAX_VALUE } ?: Int.MAX_VALUE }
}
