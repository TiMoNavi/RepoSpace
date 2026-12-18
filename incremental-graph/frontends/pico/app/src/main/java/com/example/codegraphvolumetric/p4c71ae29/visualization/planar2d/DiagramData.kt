package com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d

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

            in authoredTypes -> OpaqueDiagram(envelope)
            else -> OpaqueDiagram(envelope)
        }
    }

    fun loadFromAssets(context: Context): VisualizationData {
        fun readAsset(name: String) =
            context.assets.open("diagrams/$name").bufferedReader(Charsets.UTF_8).use { it.readText() }

        return VisualizationData(
            planarDiagrams = listOf(
                decode(readAsset("functional-architecture.json")),
                decode(readAsset("file-tree.json")),
                decode(readAsset("local-sequence.json")),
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

private inline fun JSONArray.forEachObject(block: (JSONObject) -> Unit) {
    for (index in 0 until length()) {
        optJSONObject(index)?.let(block)
    }
}

private fun JSONArray.objects(): List<JSONObject> =
    buildList {
        for (index in 0 until length()) optJSONObject(index)?.let(::add)
    }
