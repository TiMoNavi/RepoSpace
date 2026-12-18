package com.example.codegraphvolumetric.p4c71ae29.visualization.celesketch

import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.max

/** JSON model compatible with src/shared/model.ts. Arrays are kept in source order. */
data class GraphComponent(
    val id: String,
    val parent: String?,
    val type: String,
    val name: String,
    val position: Vec3,
    val color: String?,
    val replicaGroupId: String?,
)

data class Endpoint(val componentId: String? = null, val parent: String? = null, val position: Vec3? = null) {
    val attached: Boolean get() = componentId != null
}

data class Traffic(val frequency: String?, val thickness: String?, val speed: String?, val encrypted: Boolean?)

data class GraphConnection(
    val id: String, val name: String, val direction: String, val from: Endpoint, val to: Endpoint,
    val color: String?, val traffic: Traffic?,
)

data class RenderScene(
    val name: String,
    val theme: String,
    val world: String?,
    val components: List<RenderComponent>,
    val connections: List<RenderConnection>,
    val bounds: SceneBounds,
)

data class Vec3(val x: Float, val y: Float, val z: Float) {
    operator fun plus(other: Vec3) = Vec3(x + other.x, y + other.y, z + other.z)
    operator fun minus(other: Vec3) = Vec3(x - other.x, y - other.y, z - other.z)
    operator fun times(scale: Float) = Vec3(x * scale, y * scale, z * scale)
    fun length() = kotlin.math.sqrt(x * x + y * y + z * z)
    fun normalized(fallback: Vec3 = Vec3(1f, 0f, 0f)): Vec3 = (length()).let { if (it < 1e-5f) fallback else this * (1f / it) }
    fun component(axis: Int) = when (axis) { 0 -> x; 1 -> y; else -> z }
    fun withComponent(axis: Int, value: Float) = when (axis) { 0 -> copy(x = value); 1 -> copy(y = value); else -> copy(z = value) }
}

data class RenderComponent(
    val id: String, val type: String, val name: String, val color: Long,
    val x: Float, val y: Float, val z: Float,
    val width: Float = 1.3f, val depth: Float = 1.3f, val height: Float = 1.3f,
    val parentId: String? = null, val level: Int = 0, val hasChildren: Boolean = false,
)

data class RenderConnection(
    val id: String, val name: String, val direction: String, val traffic: Traffic?,
    val fromId: String?, val toId: String?, val colorFrom: Long, val colorTo: Long,
    val points: List<Vec3>, val phase: Float,
    val fadeFrom: Boolean = false,
    val fadeTo: Boolean = false,
)

data class SceneBounds(val min: Vec3, val max: Vec3)

data class PipeVisualStyle(val radius: Float, val speed: Float, val spacing: Float, val pulse: Float, val direction: Int, val phase: Float)

/** Mirrors the source component labelAnchorOf() placement. */
fun RenderComponent.labelPosition() = Vec3(x, y - HALF_UNIT - LABEL_OFFSET, z + HALF_UNIT)

/** Mirrors src/client/scene/pipeStyle.ts, including the traffic direction and modulation. */
fun RenderConnection.visualStyle(): PipeVisualStyle {
    val t = traffic
    val radius = when (t?.thickness ?: "medium") { "low" -> .05f; "high" -> .14f; else -> .08f }
    val spacing = when (t?.frequency ?: "medium") { "low" -> 7f; "high" -> 1.2f; else -> 3.4f }
    val transit = when (t?.speed ?: "medium") { "low" -> 4.5f; "high" -> 1.4f; else -> 2.6f }
    val length = points.zipWithNext().sumOf { (a, b) -> (b - a).length().toDouble() }.toFloat()
    val speed = (max(length, 4f) / transit).coerceIn(.8f, 12f)
    val direction = when (this.direction) { "forward" -> 1; "backward" -> 2; "both" -> 3; else -> 0 }
    return PipeVisualStyle(radius, speed, spacing, if (t?.frequency == null) .6f else 1f, direction, phase)
}

data class GraphDocument(
    val name: String,
    val theme: String,
    val components: List<GraphComponent>,
    val connections: List<GraphConnection>,
) {
    val componentById: Map<String, GraphComponent> by lazy { components.associateBy { it.id } }
    val childrenByParent: Map<String?, List<GraphComponent>> by lazy { components.groupBy { it.parent } }

    fun componentPath(id: String): List<GraphComponent> {
        val result = ArrayList<GraphComponent>()
        val seen = HashSet<String>()
        var component = componentById[id]
        while (component != null && seen.add(component.id)) {
            result.add(component)
            component = component.parent?.let(componentById::get)
        }
        result.reverse()
        return result
    }

    fun renderScene(world: String? = null): RenderScene = buildRenderScene(this, world)
}

fun parseGraphDocument(json: JSONObject): GraphDocument {
    val components = ArrayList<GraphComponent>()
    val componentArray = json.optJSONArray("components") ?: JSONArray()
    for (i in 0 until componentArray.length()) {
        val c = componentArray.optJSONObject(i) ?: continue
        val pos = c.optJSONArray("position") ?: JSONArray()
        if (pos.length() < 3) continue
        components += GraphComponent(
            id = c.optString("id"), parent = c.optString("parent").nullWord(),
            type = c.optString("type", "box"), name = c.optString("name", c.optString("type", "Component")),
            position = Vec3(pos.optDouble(0).toFloat(), pos.optDouble(1).toFloat(), pos.optDouble(2).toFloat()),
            color = c.optString("color").nullWord(), replicaGroupId = c.optString("replicaGroupId").nullWord(),
        )
    }
    val connections = ArrayList<GraphConnection>()
    val connectionArray = json.optJSONArray("connections") ?: JSONArray()
    for (i in 0 until connectionArray.length()) {
        val c = connectionArray.optJSONObject(i) ?: continue
        val trafficJson = c.optJSONObject("traffic")
        connections += GraphConnection(
            id = c.optString("id"), name = c.optString("name", c.optString("id")),
            direction = c.optString("direction", "none"),
            from = parseEndpoint(c.optJSONObject("from")), to = parseEndpoint(c.optJSONObject("to")),
            color = c.optString("color").nullWord(),
            traffic = trafficJson?.let { Traffic(it.optString("frequency").nullWord(), it.optString("thickness").nullWord(), it.optString("speed").nullWord(), it.opt("encrypted") as? Boolean) },
        )
    }
    return GraphDocument(json.optString("name", "Untitled"), json.optString("theme", "celesketch"), components, connections)
}

private fun parseEndpoint(json: JSONObject?): Endpoint {
    if (json == null) return Endpoint()
    val id = json.optString("componentId").nullWord()
    if (id != null) return Endpoint(componentId = id)
    val a = json.optJSONArray("position") ?: return Endpoint(parent = json.optString("parent").nullWord())
    return Endpoint(
        parent = json.optString("parent").nullWord(),
        position = if (a.length() >= 3) Vec3(a.optDouble(0).toFloat(), a.optDouble(1).toFloat(), a.optDouble(2).toFloat()) else null,
    )
}

private fun String?.nullWord(): String? = this?.takeUnless { it.isBlank() || it == "null" }

fun renderScene(document: JSONObject, world: String? = null): RenderScene = GraphDocumentProxy(parseGraphDocument(document)).render(world)

private class GraphDocumentProxy(private val graph: GraphDocument) {
    fun render(world: String?) = buildRenderScene(graph, world)
}

internal const val CELL_SIZE = 1.7f
internal const val COMPONENT_UNIT = 1.3f
internal const val LABEL_OFFSET = 0.24f
internal const val HALF_UNIT = COMPONENT_UNIT / 2f

/** Converts the persisted integer cell coordinates into the source scene's world coordinates. */
internal fun cellCenter(cell: Vec3) = cell * CELL_SIZE

internal fun colorArgb(value: String?, theme: String): Long {
    val palettes = mapOf(
        "celesketch" to mapOf("theme-1" to "#39dbe9", "theme-2" to "#879eff", "theme-3" to "#ffac63", "theme-4" to "#28a398", "theme-5" to "#c8edff"),
        "ember" to mapOf("theme-1" to "#ffc783", "theme-2" to "#ed887c", "theme-3" to "#8dcbd4", "theme-4" to "#c57599", "theme-5" to "#ffe9c5"),
        "orchid" to mapOf("theme-1" to "#c7a2ff", "theme-2" to "#ee97c4", "theme-3" to "#87e3cb", "theme-4" to "#8084d5", "theme-5" to "#f8dcec"),
    )
    val resolved = value?.let { palettes[theme]?.get(it) ?: palettes["celesketch"]?.get(it) ?: it } ?: "#c2beb6"
    val hex = resolved.removePrefix("#")
    return if (hex.length == 6) (0xff000000L or hex.toLongOrNull(16).orZero()) else 0xffc2beb6L
}

private fun Long?.orZero(): Long = this ?: 0L

internal fun endpointColor(conn: GraphConnection, side: Boolean, graph: GraphDocument): Long {
    val endpoint = if (side) conn.from else conn.to
    val component = endpoint.componentId?.let(graph.componentById::get)
    return colorArgb(conn.color ?: component?.color, graph.theme)
}

internal fun pipeColors(conn: GraphConnection, graph: GraphDocument): Pair<Long, Long> {
    if (conn.color != null) {
        val c = colorArgb(conn.color, graph.theme)
        return c to c
    }
    val from = conn.from.componentId?.let(graph.componentById::get)?.let { colorArgb(it.color, graph.theme) }
    val to = conn.to.componentId?.let(graph.componentById::get)?.let { colorArgb(it.color, graph.theme) }
    val a = from ?: to ?: colorArgb(null, graph.theme)
    return a to (to ?: a)
}

