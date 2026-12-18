package com.example.codegraphandroid.visualization

import android.content.Context
import com.archify.client.ArchifyContract
import org.json.JSONArray
import org.json.JSONObject

/**
 * Archify's JSON is the input contract shared by the browser renderer and this Kotlin renderer.
 * The original JSON is retained on every document so fields added by the backend are not lost.
 */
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

data class ArchitectureDiagram(
    override val envelope: DiagramEnvelope,
    val components: List<ArchitectureComponent>,
    val connections: List<ArchitectureConnection>,
) : PlanarDiagram

/** A verified source citation attached to an architecture node by the AI understanding pass. */
data class ArchitectureSource(
    val path: String,
    val line: Int? = null,
    val endLine: Int? = null,
    val label: String? = null,
)

/** Link to the next Archify drill-down artifact (domain -> module -> files -> functions). */
data class ArchitectureDrilldown(
    val href: String,
    val label: String,
)

data class ArchitectureComponent(
    val id: String,
    val type: String,
    val label: String,
    val sublabel: String,
    val tag: String = "",
    val explanation: String = "",
    val sources: List<ArchitectureSource> = emptyList(),
    val drilldown: ArchitectureDrilldown? = null,
)

data class ArchitectureConnection(
    val id: String,
    val from: String,
    val to: String,
    val label: String,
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
)

data class SequenceMessage(
    val id: String,
    val from: String,
    val to: String,
    val label: String,
    val variant: String,
    val y: Float,
)

/** A module in Archify's dependency graph, including the backend's degree counts. */
data class DependencyModule(
    val id: String,
    val path: String,
    val label: String,
    val files: Int,
    val loc: Int,
    val fanIn: Int,
    val fanOut: Int,
)

/** A directed cross-module import group. The source module depends on the target module. */
data class ModuleDependency(
    val fromModule: String,
    val toModule: String,
    val importCount: Int,
)

/** Native 2D view of the same graph facts used by the 3D dependency visualization. */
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

/** Atlas-style file-level circular visualization backed by the same graph document. */
data class DependencyAtlasDiagram(
    val graph: DependencyCycleDiagram,
    val atlas: DependencyAtlas,
) : PlanarDiagram {
    override val envelope: DiagramEnvelope = graph.envelope.copy(
        diagramType = "dependency-atlas",
        title = "代码依赖 Atlas",
    )
}

/** Native OpenGL point-cloud tree view of the same dependency facts. */
data class DependencyAtlas3DDiagram(
    override val envelope: DiagramEnvelope,
    val atlas: DependencyAtlas,
) : PlanarDiagram

/** Authored types outside the current built-in dashboard are accepted and kept intact. */
data class OpaqueDiagram(
    override val envelope: DiagramEnvelope,
) : PlanarDiagram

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
                        tag = item.string("tag"),
                        explanation = item.string("explanation"),
                        sources = sourceList(item),
                        drilldown = drilldown(item),
                    )
                },
                connections = root.array("connections").map { item ->
                    ArchitectureConnection(
                        id = item.string("id"),
                        from = item.string("from"),
                        to = item.string("to"),
                        label = item.string("label"),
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

    /** The three native views share one indexed dependency payload and one SCC decomposition. */
    fun decodeDependencyViews(rawJson: String): List<PlanarDiagram> {
        val atlas = DependencyAtlasDecoder.decode(rawJson)
        require(atlas.modules.isNotEmpty() && atlas.files.isNotEmpty()) { "No dependency files" }
        require(atlas.files.all { it.moduleIndex in atlas.modules.indices }) { "Unknown file module" }
        require(atlas.functions.all { it.fileIndex in atlas.files.indices }) { "Unknown function file" }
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

        return VisualizationData(
            planarDiagrams = decodeDependencyViews(readAsset("dependency-3d.json")) + listOfNotNull(
                runCatching { decode(readAsset("celesketch-3d.json")) }.getOrNull(),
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

data class VisualizationData(
    val planarDiagrams: List<PlanarDiagram>,
)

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

private fun sourceList(component: JSONObject): List<ArchitectureSource> {
    val array = component.optJSONArray("sources") ?: return emptyList()
    return buildList {
        for (index in 0 until array.length()) {
            val source = array.optJSONObject(index) ?: continue
            val path = source.optString("path").takeIf(String::isNotBlank) ?: continue
            add(
                ArchitectureSource(
                    path = path,
                    line = source.takeInt("line"),
                    endLine = source.takeInt("end_line"),
                    label = source.optString("label").takeIf(String::isNotBlank),
                ),
            )
        }
    }
}

private fun drilldown(component: JSONObject): ArchitectureDrilldown? {
    val array = component.optJSONArray("drilldowns") ?: return null
    val first = array.optJSONObject(0) ?: return null
    val href = first.optString("href").takeIf(String::isNotBlank) ?: return null
    return ArchitectureDrilldown(href = href, label = first.optString("label"))
}

private fun JSONObject.takeInt(key: String): Int? =
    if (has(key) && !isNull(key)) optInt(key).takeIf { it > 0 } else null

private fun JSONArray?.orEmptyJsonArray() = this ?: JSONArray()

private fun JSONArray.objects(): List<JSONObject> =
    buildList {
        for (index in 0 until length()) optJSONObject(index)?.let(::add)
    }

data class StrongComponent(
    val moduleIds: List<String>,
)

/** Tarjan SCC decomposition. Components with one node are omitted because same-module imports are not graph edges. */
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
