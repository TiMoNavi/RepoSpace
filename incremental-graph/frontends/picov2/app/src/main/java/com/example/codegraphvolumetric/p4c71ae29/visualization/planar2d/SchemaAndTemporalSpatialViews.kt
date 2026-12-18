package com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d

import android.graphics.Paint
import android.graphics.Typeface
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.example.codegraphvolumetric.p4c71ae29.visualization.driftState
import com.pico.spatial.ui.design.PicoTheme
import com.pico.spatial.ui.design.Text
import com.pico.spatial.ui.foundation.layout.zOffset
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.GregorianCalendar
import java.util.Locale
import java.util.TimeZone
import kotlin.math.max

// ---------------- ERD & Class Schema Models + Decoders ----------------

data class ErdDiagram(
    override val envelope: DiagramEnvelope,
    val entities: List<ErdEntity>,
    val relationships: List<ErdRelationship>,
) : PlanarDiagram

data class ErdEntity(
    val id: String,
    val label: String,
    val sublabel: String,
    val tag: String,
    val row: Int,
    val col: Float,
    val attributes: List<ErdAttribute>,
    val driftState: String = "none",
)

data class ErdAttribute(
    val name: String,
    val type: String,
    val keys: List<String>,
    val references: String?,
)

data class ErdRelationship(
    val id: String,
    val from: String,
    val to: String,
    val label: String,
    val fromCardinality: String,
    val toCardinality: String,
    val fromOptional: Boolean,
    val toOptional: Boolean,
    val identifying: Boolean,
)

data class ClassDiagram(
    override val envelope: DiagramEnvelope,
    val types: List<ClassType>,
    val relationships: List<ClassRelationship>,
) : PlanarDiagram

data class ClassType(
    val id: String,
    val label: String,
    val kind: String,
    val sublabel: String,
    val row: Int,
    val col: Float,
    val attributes: List<ClassMember>,
    val methods: List<ClassMember>,
    val driftState: String = "none",
)

data class ClassMember(
    val name: String,
    val type: String,
    val parameters: String,
    val returns: String,
    val visibility: String,
    val isStatic: Boolean,
    val isAbstract: Boolean,
)

data class ClassRelationship(
    val id: String,
    val from: String,
    val to: String,
    val kind: String,
    val label: String,
)

fun decodeErd(root: JSONObject, envelope: DiagramEnvelope): ErdDiagram {
    val entities = root.schemaObjects("entities").mapIndexed { index, item ->
        ErdEntity(
            id = item.optString("id", "entity-$index"),
            label = item.optString("label").ifBlank { "Entity ${index + 1}" },
            sublabel = item.optString("sublabel"),
            tag = item.optString("tag"),
            row = item.optInt("row", index / 3).coerceAtLeast(0),
            col = item.optDouble("col", (index % 3).toDouble()).toFloat().coerceAtLeast(0f),
            attributes = item.schemaObjects("attributes").map { attribute ->
                ErdAttribute(
                    name = attribute.optString("name"),
                    type = attribute.optString("type"),
                    keys = attribute.schemaStringList("key"),
                    references = attribute.optString("references").takeIf(String::isNotBlank),
                )
            },
            driftState = item.driftState(),
        )
    }
    val relationships = root.schemaObjects("relationships").mapIndexed { index, item ->
        ErdRelationship(
            id = item.optString("id", "relationship-$index"),
            from = item.optString("from"),
            to = item.optString("to"),
            label = item.optString("label"),
            fromCardinality = item.optString("fromCardinality", "one"),
            toCardinality = item.optString("toCardinality", "one"),
            fromOptional = item.optBoolean("fromOptional"),
            toOptional = item.optBoolean("toOptional"),
            identifying = item.optBoolean("identifying", true),
        )
    }
    return ErdDiagram(envelope, entities, relationships)
}

fun decodeClass(root: JSONObject, envelope: DiagramEnvelope): ClassDiagram {
    val types = root.schemaObjects("types").mapIndexed { index, item ->
        fun decodeMembers(name: String) = item.schemaObjects(name).map { member ->
            ClassMember(
                name = member.optString("name"),
                type = member.optString("type"),
                parameters = member.optString("parameters"),
                returns = member.optString("returns"),
                visibility = member.optString("visibility"),
                isStatic = member.optBoolean("static"),
                isAbstract = member.optBoolean("abstract"),
            )
        }
        ClassType(
            id = item.optString("id", "type-$index"),
            label = item.optString("label").ifBlank { "Type ${index + 1}" },
            kind = item.optString("kind", "class"),
            sublabel = item.optString("sublabel"),
            row = item.optInt("row", index / 4).coerceAtLeast(0),
            col = item.optDouble("col", (index % 4).toDouble()).toFloat().coerceAtLeast(0f),
            attributes = decodeMembers("attributes"),
            methods = decodeMembers("methods"),
            driftState = item.driftState(),
        )
    }
    val relationships = root.schemaObjects("relationships").mapIndexed { index, item ->
        ClassRelationship(
            id = item.optString("id", "relationship-$index"),
            from = item.optString("from"),
            to = item.optString("to"),
            kind = item.optString("kind", "association"),
            label = item.optString("label"),
        )
    }
    return ClassDiagram(envelope, types, relationships)
}

@Composable
internal fun ErdSpatialView(
    diagram: ErdDiagram,
    depthEnabled: Boolean,
    onInspectNode: (NodeInspection?) -> Unit,
    modifier: Modifier = Modifier,
) {
    val nodes = remember(diagram.entities) {
        diagram.entities.map { entity ->
            PositionedSchemaNode(
                id = entity.id,
                label = entity.label,
                sublabel = entity.sublabel,
                tag = entity.tag,
                kind = null,
                attributes = entity.attributes.map { member ->
                    SchemaLine(member.keys.joinToString(" ").uppercase(), member.name, member.type)
                },
                methods = emptyList(),
                row = entity.row,
                col = entity.col,
                driftState = entity.driftState,
            )
        }
    }
    SchemaSpatialStage(
        nodes = nodes,
        edges = diagram.relationships.map { edge ->
            SchemaEdge(
                from = edge.from,
                to = edge.to,
                label = edge.label,
                fromMarker = cardinalityLabel(edge.fromCardinality, edge.fromOptional),
                toMarker = cardinalityLabel(edge.toCardinality, edge.toOptional),
                kind = if (edge.identifying) "identifying" else "non-identifying",
            )
        },
        columnGap = diagram.envelope.layout.optInt("gapX", 84).coerceIn(84, 240).dp,
        depthEnabled = depthEnabled,
        onInspectNode = onInspectNode,
        modifier = modifier,
    )
}

@Composable
internal fun ClassSpatialView(
    diagram: ClassDiagram,
    depthEnabled: Boolean,
    onInspectNode: (NodeInspection?) -> Unit,
    modifier: Modifier = Modifier,
) {
    val nodes = remember(diagram.types) {
        diagram.types.map { type ->
            PositionedSchemaNode(
                id = type.id,
                label = type.label,
                sublabel = type.sublabel,
                tag = null,
                kind = type.kind,
                attributes = type.attributes.map { member ->
                    SchemaLine(member.visibility.symbol(member.isStatic, member.isAbstract), member.name, member.type)
                },
                methods = type.methods.map { member ->
                    SchemaLine(
                        member.visibility.symbol(member.isStatic, member.isAbstract),
                        member.name + if (member.parameters.isBlank()) "()" else "(${member.parameters})",
                        member.returns,
                    )
                },
                row = type.row,
                col = type.col,
                driftState = type.driftState,
            )
        }
    }
    SchemaSpatialStage(
        nodes = nodes,
        edges = diagram.relationships.map { edge ->
            SchemaEdge(from = edge.from, to = edge.to, label = edge.label, kind = edge.kind)
        },
        columnGap = 88.dp,
        depthEnabled = depthEnabled,
        onInspectNode = onInspectNode,
        modifier = modifier,
    )
}

private data class PositionedSchemaNode(
    val id: String,
    val label: String,
    val sublabel: String,
    val tag: String?,
    val kind: String?,
    val attributes: List<SchemaLine>,
    val methods: List<SchemaLine>,
    val row: Int,
    val col: Float,
    val driftState: String = "none",
)

private data class SchemaLine(val prefix: String, val name: String, val detail: String)
private data class SchemaEdge(
    val from: String,
    val to: String,
    val label: String,
    val fromMarker: String = "",
    val toMarker: String = "",
    val kind: String = "association",
)
private data class SchemaNodeRect(
    val x: Dp,
    val y: Dp,
    val width: Dp,
    val height: Dp,
    val row: Int,
    val col: Float,
    val id: String,
)

private val schemaGapY = 64.dp
private val schemaInset = 16.dp

@Composable
private fun SchemaSpatialStage(
    nodes: List<PositionedSchemaNode>,
    edges: List<SchemaEdge>,
    columnGap: Dp,
    depthEnabled: Boolean,
    onInspectNode: (NodeInspection?) -> Unit,
    modifier: Modifier = Modifier,
) {
    var selectedId by remember(nodes) { mutableStateOf<String?>(null) }
    val isClass = nodes.any { it.kind != null }
    val cardWidth = if (isClass) 310.dp else 286.dp
    val rowHeights = remember(nodes) {
        nodes.groupBy(PositionedSchemaNode::row).mapValues { (_, rowNodes) ->
            rowNodes.maxOfOrNull(::schemaNodeHeight) ?: 156.dp
        }
    }
    val rowTops = remember(rowHeights) {
        buildMap {
            var top = schemaInset
            rowHeights.toSortedMap().forEach { (row, height) ->
                put(row, top)
                top += height + schemaGapY
            }
        }
    }
    val rects = remember(nodes, rowTops, cardWidth, columnGap) {
        nodes.associate {
            it.id to SchemaNodeRect(
                x = schemaInset + (cardWidth + columnGap) * it.col,
                y = rowTops[it.row] ?: schemaInset,
                width = cardWidth,
                height = schemaNodeHeight(it),
                row = it.row,
                col = it.col,
                id = it.id,
            )
        }
    }
    val contentWidth = (rects.values.maxOfOrNull { it.x + it.width } ?: cardWidth) + schemaInset
    val contentHeight = (rects.values.maxOfOrNull { it.y + it.height } ?: 180.dp) + schemaInset
    val labelColor = PicoTheme.colorScheme.labelPrimary
    val labelBg = PicoTheme.colorScheme.fillPrimary

    Box(modifier.width(contentWidth).height(contentHeight)) {
        Canvas(
            modifier = Modifier
                .fillMaxSize()
                .zOffset { (if (depthEnabled) SpatialLayerZ.EdgeCanvas else 0.dp).toPx() },
        ) {
            edges.forEach { edge ->
                val from = rects[edge.from] ?: return@forEach
                val to = rects[edge.to] ?: return@forEach
                val active = selectedId == null || edge.from == selectedId || edge.to == selectedId
                drawSchemaEdge(edge, from, to, active, labelColor, labelBg)
            }
        }
        nodes.forEach { node ->
            val rect = rects[node.id] ?: return@forEach
            val isSelected = selectedId == node.id
            val accent = when (node.kind) {
                "interface" -> Color(0xFF58D5FF)
                "abstract" -> Color(0xFFC6A7FF)
                "enum" -> Color(0xFFFFC184)
                "record" -> Color(0xFF6AE2A8)
                else -> Color(0xFF9F94FF)
            }
            val schemaDrift = node.driftState
            SpatialLayeredCard(
                selected = isSelected,
                dimmed = selectedId != null && !isSelected && edges.none { (it.from == selectedId && it.to == node.id) || (it.to == selectedId && it.from == node.id) },
                depthEnabled = depthEnabled,
                accent = accent,
                driftState = schemaDrift,
                shape = RoundedCornerShape(16.dp),
                onClick = {
                    val next = if (isSelected) null else node.id
                    selectedId = next
                    onInspectNode(
                        next?.let {
                            NodeInspection(
                                title = node.label,
                                subtitle = node.sublabel.ifBlank { node.tag.orEmpty() },
                                badge = (node.kind ?: "ENTITY").uppercase(),
                                metrics = listOf(
                                    "字段 / 属性" to "${node.attributes.size} 项",
                                    "方法成员" to "${node.methods.size} 项",
                                    "关联关系" to "${edges.count { it.from == node.id || it.to == node.id }} 条",
                                ),
                            )
                        },
                    )
                },
                modifier = Modifier
                    .offset(x = rect.x, y = rect.y)
                    .width(rect.width)
                    .height(rect.height)
                    .semantics {
                        contentDescription = "${node.label}, ${node.attributes.size} 个属性, ${node.methods.size} 个方法"
                    },
            ) {
                Column(Modifier.fillMaxSize()) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(accent.copy(alpha = 0.16f))
                            .padding(horizontal = 13.dp, vertical = 9.dp),
                        verticalArrangement = Arrangement.spacedBy(2.dp),
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                            Box(Modifier.size(8.dp).background(accent, RoundedCornerShape(50)))
                            Text(
                                text = node.label,
                                style = PicoTheme.typography.titleSmall,
                                color = PicoTheme.colorScheme.labelPrimary,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        val sub = listOfNotNull(node.kind?.uppercase(), node.tag?.takeIf(String::isNotBlank), node.sublabel.takeIf(String::isNotBlank)).joinToString(" · ")
                        if (sub.isNotBlank()) {
                            Text(
                                text = sub,
                                style = PicoTheme.typography.labelSmall,
                                color = PicoTheme.colorScheme.labelSecondary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                    if (node.attributes.isNotEmpty()) {
                        Column(Modifier.fillMaxWidth().padding(horizontal = 11.dp, vertical = 5.dp)) {
                            node.attributes.forEach { line -> SchemaMemberRow(line, isMethod = false) }
                        }
                    }
                    if (node.methods.isNotEmpty()) {
                        Spacer(Modifier.fillMaxWidth().height(1.dp).background(PicoTheme.colorScheme.dividerLine))
                        Column(Modifier.fillMaxWidth().padding(horizontal = 11.dp, vertical = 5.dp)) {
                            node.methods.forEach { line -> SchemaMemberRow(line, isMethod = true) }
                        }
                    }
                }
            }
        }
    }
}

private fun schemaNodeHeight(node: PositionedSchemaNode): Dp {
    val header = 62.dp
    val groupPadding = if (node.attributes.isNotEmpty() && node.methods.isNotEmpty()) 24.dp else 12.dp
    return header + groupPadding + 26.dp * (node.attributes.size + node.methods.size)
}

@Composable
private fun SchemaMemberRow(line: SchemaLine, isMethod: Boolean) {
    Row(
        modifier = Modifier.fillMaxWidth().heightIn(min = 25.dp).padding(vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        if (line.prefix.isNotBlank()) {
            val isKey = line.prefix.contains("PK") || line.prefix.contains("FK") || line.prefix.contains("UK")
            Text(
                text = line.prefix,
                color = if (isKey) Color(0xFF58D5FF) else PicoTheme.colorScheme.labelSecondary,
                style = PicoTheme.typography.labelSmall,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
            )
        }
        Text(
            text = line.name,
            modifier = Modifier.weight(1f),
            style = PicoTheme.typography.bodySmall,
            color = PicoTheme.colorScheme.labelPrimary,
            fontWeight = if (isMethod) FontWeight.Medium else FontWeight.Normal,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        if (line.detail.isNotBlank()) {
            Text(
                text = line.detail,
                style = PicoTheme.typography.labelSmall,
                color = PicoTheme.colorScheme.labelTertiary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

private fun DrawScope.drawSchemaEdge(
    edge: SchemaEdge,
    from: SchemaNodeRect,
    to: SchemaNodeRect,
    active: Boolean,
    labelColor: Color,
    labelBackground: Color,
) {
    val horizontal = from.row == to.row
    val ux = if (!horizontal) 0f else if (from.x < to.x) 1f else -1f
    val uy = if (horizontal) 0f else if (from.y < to.y) 1f else -1f
    val lineStart: Offset
    val lineEnd: Offset
    val bendY: Float
    if (horizontal) {
        val y = (from.y + minOf(from.height, to.height) / 2f).toPx()
        lineStart = Offset((if (ux > 0) from.x + from.width else from.x).toPx(), y)
        lineEnd = Offset((if (ux > 0) to.x else to.x + to.width).toPx(), y)
        bendY = y
    } else {
        val port = when {
            from.col < to.col -> 0.24f
            from.col > to.col -> -0.24f
            else -> 0f
        }
        lineStart = Offset((from.x + from.width * (0.5f + port)).toPx(), (if (uy > 0) from.y + from.height else from.y).toPx())
        lineEnd = Offset((to.x + to.width * (0.5f - port)).toPx(), (if (uy > 0) to.y else to.y + to.height).toPx())
        bendY = (maxOf(from.y, to.y) - schemaGapY / 2f).toPx()
    }
    val baseColor = when (edge.kind) {
        "inheritance", "realization" -> Color(0xFFC6A7FF)
        "composition", "identifying" -> Color(0xFFFF88AE)
        "aggregation" -> Color(0xFF58D5FF)
        else -> Color(0xFFA0B2DE)
    }
    val color = baseColor.copy(alpha = if (active) 0.90f else 0.18f)
    val dash = if (edge.kind in setOf("dependency", "realization", "non-identifying")) {
        PathEffect.dashPathEffect(floatArrayOf(8.dp.toPx(), 6.dp.toPx()))
    } else null
    val path = Path().apply {
        moveTo(lineStart.x, lineStart.y)
        if (!horizontal) lineTo(lineStart.x, bendY)
        lineTo(lineEnd.x, bendY)
        if (!horizontal) lineTo(lineEnd.x, lineEnd.y)
    }
    drawPath(path, color, style = Stroke(width = 2.dp.toPx(), pathEffect = dash))
    if (edge.kind == "inheritance" || edge.kind == "realization") {
        drawUmlTriangle(lineEnd, ux, uy, color, labelBackground)
    } else {
        drawArrow(lineEnd, ux, uy, color)
    }
    if (active) {
        val midpoint = Offset((lineStart.x + lineEnd.x) / 2f, bendY)
        val labelAnchor = when {
            horizontal -> midpoint + Offset(0f, -16.dp.toPx())
            lineStart.x == lineEnd.x -> midpoint + Offset(44.dp.toPx(), 0f)
            else -> midpoint
        }
        drawSchemaText(edge.label, labelAnchor, 12.dp.toPx(), labelColor, labelBackground)
    }
}

private fun DrawScope.drawArrow(tip: Offset, ux: Float, uy: Float, color: Color) {
    val size = 10.dp.toPx()
    val base = Offset(tip.x - ux * size, tip.y - uy * size)
    val px = -uy * size * 0.55f
    val py = ux * size * 0.55f
    val path = Path().apply {
        moveTo(tip.x, tip.y)
        lineTo(base.x + px, base.y + py)
        lineTo(base.x - px, base.y - py)
        close()
    }
    drawPath(path, color)
}

private fun DrawScope.drawUmlTriangle(tip: Offset, ux: Float, uy: Float, color: Color, fill: Color) {
    val size = 13.dp.toPx()
    val base = Offset(tip.x - ux * size, tip.y - uy * size)
    val px = -uy * size * 0.58f
    val py = ux * size * 0.58f
    val path = Path().apply {
        moveTo(tip.x, tip.y)
        lineTo(base.x + px, base.y + py)
        lineTo(base.x - px, base.y - py)
        close()
    }
    drawPath(path, fill)
    drawPath(path, color, style = Stroke(width = 2.dp.toPx()))
}

private fun DrawScope.drawSchemaText(text: String, center: Offset, textSizePx: Float, color: Color, background: Color) {
    if (text.isBlank()) return
    val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textSize = textSizePx
        typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        textAlign = Paint.Align.CENTER
    }
    val canvas = drawContext.canvas.nativeCanvas
    val halfWidth = paint.measureText(text) / 2f + 5.dp.toPx()
    val halfHeight = (paint.descent() - paint.ascent()) / 2f + 3.dp.toPx()
    paint.color = background.toArgb()
    canvas.drawRoundRect(center.x - halfWidth, center.y - halfHeight, center.x + halfWidth, center.y + halfHeight, 6.dp.toPx(), 6.dp.toPx(), paint)
    paint.color = color.toArgb()
    canvas.drawText(text, center.x, center.y - (paint.ascent() + paint.descent()) / 2f, paint)
}

private fun String.symbol(isStatic: Boolean = false, isAbstract: Boolean = false): String {
    val v = when (this) {
        "public" -> "+"
        "protected" -> "#"
        "private" -> "−"
        "package" -> "~"
        else -> ""
    }
    return v + if (isStatic) " S" else if (isAbstract) " A" else ""
}

private fun cardinalityLabel(cardinality: String, optional: Boolean): String = when {
    cardinality == "many" && optional -> "0..*"
    cardinality == "many" -> "1..*"
    optional -> "0..1"
    else -> "1"
}

private fun JSONObject.schemaObjects(name: String): List<JSONObject> = buildList {
    val array = optJSONArray(name) ?: return@buildList
    for (i in 0 until array.length()) array.optJSONObject(i)?.let(::add)
}

private fun JSONObject.schemaStringList(name: String): List<String> = buildList {
    when (val raw = opt(name)) {
        is JSONArray -> for (i in 0 until raw.length()) raw.optString(i).takeIf(String::isNotBlank)?.let(::add)
        is String -> if (raw.isNotBlank()) add(raw)
    }
}

// ---------------- Timeline & Waterfall Models + Spatial Views ----------------

data class TimelineDiagram(
    override val envelope: DiagramEnvelope,
    val lanes: List<TimelineLane>,
    val events: List<TimelineEvent>,
    val timezone: String,
    val evidence: String,
    val axisWidth: Float,
) : PlanarDiagram

data class TimelineLane(val id: String, val label: String)
data class TimelineEvent(
    val id: String,
    val epochMillis: Long,
    val timeLabel: String,
    val title: String,
    val detail: String,
    val laneId: String,
    val kind: String,
)

data class WaterfallDiagram(
    override val envelope: DiagramEnvelope,
    val spans: List<WaterfallSpan>,
    val unit: String,
    val evidence: String,
    val axisWidth: Float,
) : PlanarDiagram

data class WaterfallSpan(
    val id: String,
    val name: String,
    val start: Double,
    val duration: Double,
    val parent: String?,
    val status: String,
    val service: String,
    val detail: String,
)

fun decodeTimeline(root: JSONObject, envelope: DiagramEnvelope): TimelineDiagram {
    val lanes = root.schemaObjects("lanes").mapIndexed { index, lane ->
        TimelineLane(lane.optString("id", "lane-$index"), lane.optString("label", "Lane ${index + 1}"))
    }
    val parsedEvents = root.schemaObjects("events").mapIndexedNotNull { index, event ->
        val at = event.optString("at")
        val ts = parseIsoOffsetMillis(at) ?: return@mapIndexedNotNull null
        TimelineEvent(
            id = event.optString("id", "event-$index"),
            epochMillis = ts,
            timeLabel = at.replace('T', ' ').take(16),
            title = event.optString("title", "Event ${index + 1}"),
            detail = event.optString("detail"),
            laneId = event.optString("lane"),
            kind = event.optString("kind", "default"),
        )
    }
    val resolvedLanes = when {
        lanes.isNotEmpty() -> lanes
        parsedEvents.isEmpty() -> emptyList()
        else -> listOf(TimelineLane("events", "Events"))
    }
    val validIds = resolvedLanes.mapTo(mutableSetOf(), TimelineLane::id)
    val events = parsedEvents.map { if (it.laneId in validIds) it else it.copy(laneId = resolvedLanes.first().id) }
    return TimelineDiagram(
        envelope = envelope,
        lanes = resolvedLanes,
        events = events,
        timezone = root.optJSONObject("meta")?.optString("timezone")?.takeIf(String::isNotBlank) ?: "UTC",
        evidence = root.optJSONObject("meta")?.optString("evidence").orEmpty(),
        axisWidth = root.optJSONObject("layout")?.optDouble("width", 1360.0)?.toFloat()?.coerceAtLeast(960f) ?: 1360f,
    )
}

fun decodeWaterfall(root: JSONObject, envelope: DiagramEnvelope): WaterfallDiagram {
    val spans = root.schemaObjects("spans").mapIndexed { index, span ->
        val start = span.optDouble("start", 0.0).coerceAtLeast(0.0)
        val end = span.optDouble("end", Double.NaN)
        val declared = span.optDouble("duration", Double.NaN)
        val duration = when {
            end.isFinite() -> (end - start).coerceAtLeast(0.0)
            declared.isFinite() -> declared.coerceAtLeast(0.0)
            else -> 0.0
        }
        WaterfallSpan(
            id = span.optString("id", "span-$index"),
            name = span.optString("name", "Span ${index + 1}"),
            start = start,
            duration = duration,
            parent = span.optString("parent").takeIf(String::isNotBlank),
            status = span.optString("status", "ok"),
            service = span.optString("service"),
            detail = span.optString("detail"),
        )
    }
    return WaterfallDiagram(
        envelope = envelope,
        spans = spans,
        unit = root.optJSONObject("meta")?.optString("unit")?.takeIf { it in setOf("us", "ms", "s") } ?: "ms",
        evidence = root.optJSONObject("meta")?.optString("evidence").orEmpty(),
        axisWidth = root.optJSONObject("layout")?.optDouble("width", 1280.0)?.toFloat()?.coerceAtLeast(920f) ?: 1280f,
    )
}

@Composable
internal fun TimelineSpatialView(
    diagram: TimelineDiagram,
    depthEnabled: Boolean,
    onInspectNode: (NodeInspection?) -> Unit,
    modifier: Modifier = Modifier,
) {
    var selectedEventId by remember(diagram.envelope.rawJson) { mutableStateOf<String?>(null) }
    val cardWidth = 178.dp
    val trackStep = 76.dp
    val axisInset = 12.dp
    val laneHeaderWidth = 176.dp
    val allTimes = diagram.events.map(TimelineEvent::epochMillis)
    val start = allTimes.minOrNull() ?: 0L
    val end = allTimes.maxOrNull() ?: start + 1L
    val laneLayout = remember(diagram) {
        diagram.lanes.map { lane ->
            val laneEvents = diagram.events.filter { it.laneId == lane.id }.sortedBy(TimelineEvent::epochMillis)
            val trackEnds = mutableListOf<Float>()
            val positioned = laneEvents.map { event ->
                val fraction = if (end == start) 0.5f else (event.epochMillis - start).toFloat() / (end - start).toFloat()
                val center = axisInset.value + fraction.coerceIn(0f, 1f) * (diagram.axisWidth - 2 * axisInset.value)
                val left = (center - cardWidth.value / 2).coerceIn(0f, diagram.axisWidth - cardWidth.value)
                val track = trackEnds.indexOfFirst { prev -> left >= prev }.let { if (it < 0) trackEnds.size else it }
                val right = left + cardWidth.value + 10f
                if (track == trackEnds.size) trackEnds.add(right) else trackEnds[track] = right
                Triple(event, center.dp, track)
            }
            lane to (positioned to max(1, trackEnds.size))
        }
    }

    Column(
        modifier = modifier.width(laneHeaderWidth + diagram.axisWidth.dp + 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                text = "时间 (${diagram.timezone})",
                modifier = Modifier.width(laneHeaderWidth),
                style = PicoTheme.typography.labelMedium,
                color = PicoTheme.colorScheme.labelSecondary,
            )
            AxisLabels(4, Modifier.width(diagram.axisWidth.dp).padding(horizontal = axisInset)) { tick ->
                val time = start + ((end - start) * tick / 4)
                if (diagram.events.isEmpty()) "—" else formatTimelineTick(time, diagram.timezone)
            }
        }
        laneLayout.forEach { (lane, layout) ->
            val (positioned, trackCount) = layout
            val laneHeight = 56.dp + trackStep * trackCount
            Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                SpatialLayeredCard(
                    depthEnabled = depthEnabled,
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.width(laneHeaderWidth - 12.dp).height(laneHeight),
                ) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(lane.label, style = PicoTheme.typography.titleSmall, fontWeight = FontWeight.Bold, color = PicoTheme.colorScheme.labelPrimary, maxLines = 2)
                        Text("${positioned.size} 个事件", style = PicoTheme.typography.labelSmall, color = PicoTheme.colorScheme.labelSecondary)
                    }
                }
                Box(Modifier.width(diagram.axisWidth.dp).height(laneHeight)) {
                    Canvas(
                        modifier = Modifier
                            .fillMaxSize()
                            .zOffset { (if (depthEnabled) SpatialLayerZ.EdgeCanvas else 0.dp).toPx() },
                    ) {
                        val baselineY = 22.dp.toPx()
                        val inset = axisInset.toPx()
                        drawLine(Color(0xFF8C9AB8).copy(alpha = 0.55f), Offset(inset, baselineY), Offset(size.width - inset, baselineY), 2.dp.toPx())
                        (0..4).forEach { tick ->
                            val x = inset + (size.width - 2 * inset) * tick / 4f
                            drawLine(Color(0xFF8C9AB8).copy(alpha = 0.18f), Offset(x, 0f), Offset(x, size.height), 1.dp.toPx())
                        }
                        positioned.forEach { (event, center, track) ->
                            val x = center.toPx()
                            val cardY = (44.dp + trackStep * track).toPx()
                            val tint = eventTint(event.kind)
                            drawLine(tint.copy(alpha = 0.72f), Offset(x, baselineY), Offset(x, cardY), 1.6.dp.toPx())
                            drawCircle(tint, 5.5.dp.toPx(), Offset(x, baselineY))
                        }
                    }
                    positioned.forEach { (event, center, track) ->
                        val x = (center - cardWidth / 2).coerceIn(0.dp, diagram.axisWidth.dp - cardWidth)
                        val tint = eventTint(event.kind)
                        val isSel = selectedEventId == event.id
                        SpatialLayeredCard(
                            selected = isSel,
                            depthEnabled = depthEnabled,
                            accent = tint,
                            shape = RoundedCornerShape(12.dp),
                            onClick = {
                                val next = if (isSel) null else event.id
                                selectedEventId = next
                                onInspectNode(
                                    next?.let {
                                        NodeInspection(
                                            title = event.title,
                                            subtitle = event.detail.ifBlank { event.timeLabel },
                                            badge = event.kind.uppercase(),
                                            metrics = listOf(
                                                "时间戳" to "${event.timeLabel} (${diagram.timezone})",
                                                "所属泳道" to lane.label,
                                            ),
                                        )
                                    },
                                )
                            },
                            modifier = Modifier
                                .offset(x = x, y = 44.dp + trackStep * track)
                                .width(cardWidth)
                                .height(66.dp),
                        ) {
                            Column(Modifier.padding(horizontal = 10.dp, vertical = 7.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(event.title, style = PicoTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold, color = PicoTheme.colorScheme.labelPrimary, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                Text(event.timeLabel, style = PicoTheme.typography.labelSmall, color = PicoTheme.colorScheme.labelSecondary, maxLines = 1)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
internal fun WaterfallSpatialView(
    diagram: WaterfallDiagram,
    depthEnabled: Boolean,
    onInspectNode: (NodeInspection?) -> Unit,
    modifier: Modifier = Modifier,
) {
    var selectedSpanId by remember(diagram.envelope.rawJson) { mutableStateOf<String?>(null) }
    val depths = remember(diagram.spans) {
        val byId = diagram.spans.associateBy(WaterfallSpan::id)
        fun depth(span: WaterfallSpan, visited: Set<String> = emptySet()): Int {
            val parent = span.parent?.let(byId::get) ?: return 0
            if (parent.id in visited || parent.id == span.id) return 0
            return 1 + depth(parent, visited + span.id)
        }
        diagram.spans.associate { it.id to depth(it) }
    }
    val maxEnd = diagram.spans.maxOfOrNull { it.start + it.duration }?.coerceAtLeast(1.0) ?: 1.0
    val labelWidth = 280.dp
    val plotWidth = 960.dp
    val intervals = 5

    Column(
        modifier = modifier.width(labelWidth + plotWidth + 24.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(Modifier.fillMaxWidth().height(38.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("执行调用片段", modifier = Modifier.width(labelWidth), style = PicoTheme.typography.labelMedium, color = PicoTheme.colorScheme.labelSecondary)
            AxisLabels(intervals, Modifier.width(plotWidth)) { tick ->
                "${formatMagnitude(maxEnd * tick / intervals)} ${diagram.unit}"
            }
        }
        diagram.spans.forEach { span ->
            val depth = depths[span.id] ?: 0
            val isSel = selectedSpanId == span.id
            val tint = spanTint(span.status)
            SpatialLayeredCard(
                baseZ = SpatialLayerZ.BaseCard + (depth.coerceAtMost(4) * 2).dp,
                selected = isSel,
                depthEnabled = depthEnabled,
                accent = tint,
                shape = RoundedCornerShape(14.dp),
                onClick = {
                    val next = if (isSel) null else span.id
                    selectedSpanId = next
                    onInspectNode(
                        next?.let {
                            NodeInspection(
                                title = span.name,
                                subtitle = span.detail.ifBlank { span.service },
                                badge = span.status.uppercase(),
                                metrics = listOf(
                                    "服务" to span.service.ifBlank { "—" },
                                    "开始偏移" to "${formatMagnitude(span.start)} ${diagram.unit}",
                                    "耗时" to "${formatMagnitude(span.duration)} ${diagram.unit}",
                                ),
                            )
                        },
                    )
                },
                modifier = Modifier.fillMaxWidth().height(68.dp),
            ) {
                Row(Modifier.fillMaxSize().padding(horizontal = 14.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(
                        modifier = Modifier.width(labelWidth - 14.dp).padding(start = (depth * 16).dp, end = 10.dp),
                        verticalArrangement = Arrangement.spacedBy(2.dp),
                    ) {
                        Text(
                            text = span.name,
                            style = PicoTheme.typography.bodyMedium,
                            color = PicoTheme.colorScheme.labelPrimary,
                            fontWeight = if (span.parent == null) FontWeight.Bold else FontWeight.Medium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            text = listOfNotNull(span.service.takeIf(String::isNotBlank), "${formatMagnitude(span.duration)} ${diagram.unit}", span.status.takeUnless { it == "ok" }).joinToString(" · "),
                            style = PicoTheme.typography.labelSmall,
                            color = PicoTheme.colorScheme.labelSecondary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    Canvas(Modifier.width(plotWidth).height(44.dp)) {
                        (0..intervals).forEach { tick ->
                            val x = size.width * tick / intervals
                            drawLine(Color(0xFF8C9AB8).copy(alpha = 0.18f), Offset(x, 0f), Offset(x, size.height), 1.dp.toPx())
                        }
                        val left = (span.start / maxEnd).toFloat().coerceIn(0f, 1f) * size.width
                        val w = (span.duration / maxEnd).toFloat().coerceAtLeast(0.01f) * size.width
                        drawRoundRect(
                            color = tint,
                            topLeft = Offset(left, size.height * 0.24f),
                            size = Size(w.coerceAtMost(size.width - left), size.height * 0.52f),
                            cornerRadius = CornerRadius(8.dp.toPx()),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun AxisLabels(intervals: Int, modifier: Modifier, label: (Int) -> String) {
    Layout(
        modifier = modifier,
        content = {
            for (tick in 0..intervals) {
                Text(label(tick), style = PicoTheme.typography.labelSmall, color = PicoTheme.colorScheme.labelSecondary, maxLines = 1)
            }
        },
    ) { measurables, constraints ->
        val labels = measurables.map { it.measure(constraints.copy(minWidth = 0, minHeight = 0)) }
        val width = constraints.maxWidth
        val height = maxOf(constraints.minHeight, labels.maxOf { it.height })
        layout(width, height) {
            labels.forEachIndexed { index, text ->
                val left = (width * index / intervals - text.width / 2).coerceIn(0, (width - text.width).coerceAtLeast(0))
                text.place(left, (height - text.height) / 2)
            }
        }
    }
}

private fun eventTint(kind: String) = when (kind) {
    "alert" -> Color(0xFFFF6880)
    "recovery" -> Color(0xFF42D69C)
    "change" -> Color(0xFFB388FF)
    "action" -> Color(0xFF58D5FF)
    else -> Color(0xFF94A3B8)
}

private fun spanTint(status: String) = when (status) {
    "error" -> Color(0xFFFF6880)
    "cancelled" -> Color(0xFFA799C4)
    "incomplete" -> Color(0xFFF5B84B)
    else -> Color(0xFF42D6B8)
}

private fun formatMagnitude(value: Double): String = when {
    value % 1.0 == 0.0 -> "%.0f".format(value)
    value >= 100.0 -> "%.0f".format(value)
    value >= 10.0 -> "%.1f".format(value)
    else -> "%.2f".format(value)
}

private fun formatTimelineTick(epochMillis: Long, timezone: String): String {
    val formatter = SimpleDateFormat("MM-dd HH:mm", Locale.US)
    formatter.timeZone = TimeZone.getTimeZone(timezone)
    return formatter.format(Date(epochMillis))
}

private fun parseIsoOffsetMillis(value: String): Long? {
    val match = Regex("""^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})$""").matchEntire(value) ?: return null
    return runCatching {
        val parts = match.groupValues
        val calendar = GregorianCalendar(TimeZone.getTimeZone("UTC")).apply {
            isLenient = false
            clear()
            set(parts[1].toInt(), parts[2].toInt() - 1, parts[3].toInt(), parts[4].toInt(), parts[5].toInt(), parts[6].ifBlank { "0" }.toInt())
        }
        val fraction = parts[7].takeIf(String::isNotBlank)?.padEnd(3, '0')?.toInt() ?: 0
        val offset = parts[8]
        val offsetMillis = if (offset == "Z") 0L else {
            val hours = offset.substring(1, 3).toLong()
            val minutes = offset.substring(4, 6).toLong()
            val sign = if (offset[0] == '+') 1L else -1L
            sign * (hours * 60L + minutes) * 60_000L
        }
        calendar.timeInMillis + fraction - offsetMillis
    }.getOrNull()
}
