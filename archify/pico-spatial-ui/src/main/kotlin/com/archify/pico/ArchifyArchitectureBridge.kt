package com.archify.pico

import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.max

/** Small immutable UI model for the Archify architecture diagram contract. */
data class ArchitectureDiagram(
    val title: String,
    val width: Float,
    val height: Float,
    val components: List<ArchitectureComponent>,
    val connections: List<ArchitectureConnection>,
    val boundaries: List<ArchitectureBoundary>,
) {
    val componentsById: Map<String, ArchitectureComponent> = components.associateBy(ArchitectureComponent::id)
}

data class ArchitectureComponent(
    val id: String,
    val type: ArchitectureComponentType,
    val label: String,
    val sublabel: String,
    val x: Float,
    val y: Float,
    val width: Float,
    val height: Float,
)

data class ArchitectureConnection(
    val id: String,
    val from: String,
    val to: String,
    val label: String,
    val variant: String,
    val fromSide: String?,
    val toSide: String?,
    val via: List<ArchitecturePoint>,
    val labelAt: ArchitecturePoint?,
    val labelDx: Float,
    val labelDy: Float,
)

data class ArchitecturePoint(val x: Float, val y: Float)

data class ArchitectureBoundary(
    val label: String,
    val kind: String,
    val componentIds: List<String>,
)

enum class ArchitectureComponentType(val label: String) {
    EXTERNAL("External"), FRONTEND("Frontend"), BACKEND("Backend"), DATABASE("Database"),
    CLOUD("Cloud"), SECURITY("Security"), MESSAGEBUS("Message Bus"), UNKNOWN("Component");

    companion object {
        fun fromArchify(value: String): ArchitectureComponentType =
            entries.firstOrNull { it.name.equals(value.replace('-', '_'), ignoreCase = true) } ?: UNKNOWN
    }
}

/** Converts the existing Archify architecture JSON directly into UI-ready data. */
object ArchifyArchitectureBridge {
    @JvmStatic
    fun fromJson(json: String): ArchitectureDiagram {
        val root = JSONObject(json)
        require(root.optString("diagram_type") == "architecture") {
            "Expected Archify diagram_type=architecture"
        }
        val meta = root.optJSONObject("meta") ?: JSONObject()
        val sourceComponents = root.optJSONArray("components") ?: JSONArray()
        require(sourceComponents.length() > 0) { "Architecture diagram must contain components" }

        val raw = (0 until sourceComponents.length()).map { index ->
            sourceComponents.getJSONObject(index)
        }
        val layout = root.optJSONObject("layout") ?: JSONObject()
        val columns = layout.optInt(
            "cols",
            kotlin.math.ceil(kotlin.math.sqrt(raw.size.toDouble())).toInt().coerceAtLeast(1),
        ).coerceAtLeast(1)
        val fallbackWidth = 176f
        val fallbackHeight = 92f
        val gapX = layout.optDouble("gapX", 48.0).toFloat()
        val gapY = layout.optDouble("gapY", 56.0).toFloat()
        val cellWidth = layout.optDouble("cellW", fallbackWidth.toDouble()).toFloat()
        val cellHeight = layout.optDouble("cellH", fallbackHeight.toDouble()).toFloat()
        val layoutOrigin = layout.optJSONArray("origin")
        val originX = layoutOrigin?.optDouble(0)?.toFloat() ?: 40f
        val originY = layoutOrigin?.optDouble(1)?.toFloat() ?: 40f
        val components = raw.mapIndexed { index, item ->
            val position = item.optJSONArray("pos")
            val size = item.optJSONArray("size")
            val column = item.optInt("col", index % columns)
            val row = item.optInt("row", index / columns)
            val x = position?.optDouble(0)?.toFloat() ?: (originX + column * (cellWidth + gapX))
            val y = position?.optDouble(1)?.toFloat() ?: (originY + row * (cellHeight + gapY))
            ArchitectureComponent(
                id = item.getString("id"),
                type = ArchitectureComponentType.fromArchify(item.optString("type")),
                label = item.getString("label"),
                sublabel = item.optString("sublabel", item.optString("tag")),
                x = x,
                y = y,
                width = size?.optDouble(0)?.toFloat()?.takeIf { it > 0f } ?: fallbackWidth,
                height = size?.optDouble(1)?.toFloat()?.takeIf { it > 0f } ?: fallbackHeight,
            )
        }
        val ids = components.mapTo(mutableSetOf(), ArchitectureComponent::id)
        require(ids.size == components.size) { "Architecture component ids must be unique" }

        val sourceConnections = root.optJSONArray("connections") ?: JSONArray()
        val connections = (0 until sourceConnections.length()).map { index ->
            val item = sourceConnections.getJSONObject(index)
            val from = item.getString("from")
            val to = item.getString("to")
            require(from in ids && to in ids) { "Connection references an unknown component: $from -> $to" }
            ArchitectureConnection(
                id = item.optString("id", "connection-$index"),
                from = from,
                to = to,
                label = item.optString("label"),
                variant = item.optString("variant", "default"),
                fromSide = item.optString("fromSide").takeIf(String::isNotBlank),
                toSide = item.optString("toSide").takeIf(String::isNotBlank),
                via = item.optJSONArray("via")?.let { points ->
                    (0 until points.length()).map { pointIndex ->
                        val pair = points.getJSONArray(pointIndex)
                        ArchitecturePoint(pair.getDouble(0).toFloat(), pair.getDouble(1).toFloat())
                    }
                } ?: emptyList(),
                labelAt = item.optJSONArray("labelAt")?.let { point ->
                    ArchitecturePoint(point.getDouble(0).toFloat(), point.getDouble(1).toFloat())
                },
                labelDx = item.optDouble("labelDx", 0.0).toFloat(),
                labelDy = item.optDouble("labelDy", 0.0).toFloat(),
            )
        }
        val sourceBoundaries = root.optJSONArray("boundaries") ?: JSONArray()
        val boundaries = (0 until sourceBoundaries.length()).map { index ->
            val item = sourceBoundaries.getJSONObject(index)
            val wraps = item.optJSONArray("wraps") ?: JSONArray()
            val members = (0 until wraps.length()).map { wraps.getString(it) }
            require(members.all(ids::contains)) { "Boundary references an unknown component" }
            ArchitectureBoundary(item.optString("label"), item.optString("kind", "region"), members)
        }

        val viewBox = meta.optJSONArray("viewBox")
        val maxX = components.maxOf { it.x + it.width }
        val maxY = components.maxOf { it.y + it.height }
        val minX = minOf(0f, components.minOf { it.x })
        val minY = minOf(0f, components.minOf { it.y })
        // Preserve authored coordinates while ensuring an omitted viewBox still covers all nodes.
        return ArchitectureDiagram(
            title = meta.optString("title", "Architecture"),
            width = max(320f, viewBox?.optDouble(0)?.toFloat() ?: (maxX - minX + 48f)),
            height = max(240f, viewBox?.optDouble(1)?.toFloat() ?: (maxY - minY + 48f)),
            components = if (minX < 0f || minY < 0f) components.map { it.copy(x = it.x - minX, y = it.y - minY) } else components,
            connections = connections,
            boundaries = boundaries,
        )
    }
}
