package com.example.codegraphandroid.visualization

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONArray
import org.json.JSONObject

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
    val entities = root.objectArray("entities").mapIndexed { index, item ->
        ErdEntity(
            id = item.optString("id", "entity-$index"),
            label = item.optString("label").ifBlank { "Entity ${index + 1}" },
            sublabel = item.optString("sublabel"),
            tag = item.optString("tag"),
            row = item.optInt("row", index / 3).coerceAtLeast(0),
            col = item.optDouble("col", (index % 3).toDouble()).toFloat().coerceAtLeast(0f),
            attributes = item.objectArray("attributes").map { attribute ->
                ErdAttribute(
                    name = attribute.optString("name"),
                    type = attribute.optString("type"),
                    keys = attribute.stringList("key"),
                    references = attribute.optString("references").takeIf(String::isNotBlank),
                )
            },
        )
    }
    val relationships = root.objectArray("relationships").mapIndexed { index, item ->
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
    val types = root.objectArray("types").mapIndexed { index, item ->
        fun decodeMembers(name: String) = item.objectArray(name).map { member ->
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
        )
    }
    val relationships = root.objectArray("relationships").mapIndexed { index, item ->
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
fun ErdDiagramView(diagram: ErdDiagram, modifier: Modifier = Modifier) {
    val entities = remember(diagram.entities) {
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
            )
        }
    }
    SchemaDiagramLayout(
        modifier = modifier,
        title = diagram.envelope.title,
        detail = "${diagram.entities.size} 张实体表 · ${diagram.relationships.size} 条关系",
        nodes = entities,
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
        columnGap = diagram.envelope.layout.optInt("gapX", 78).coerceIn(78, 240).dp,
    )
}

@Composable
fun ClassDiagramView(diagram: ClassDiagram, modifier: Modifier = Modifier) {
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
            )
        }
    }
    SchemaDiagramLayout(
        modifier = modifier,
        title = diagram.envelope.title,
        detail = "${diagram.types.size} 个类或接口 · ${diagram.relationships.size} 条关系",
        nodes = nodes,
        edges = diagram.relationships.map { edge ->
            SchemaEdge(
                from = edge.from,
                to = edge.to,
                label = edge.label,
                kind = edge.kind,
            )
        },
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

private val schemaGapX = 78.dp
private val schemaGapY = 58.dp
private val schemaLeftInset = 8.dp
private val schemaTopInset = 8.dp

@Composable
private fun SchemaDiagramLayout(
    modifier: Modifier,
    title: String,
    detail: String,
    nodes: List<PositionedSchemaNode>,
    edges: List<SchemaEdge>,
    columnGap: Dp = schemaGapX,
) {
    val colorScheme = MaterialTheme.colorScheme
    val isDark = colorScheme.background.luminance() < 0.5f
    var enlarged by remember(nodes) { mutableStateOf(false) }
    val isClassDiagram = nodes.any { it.kind != null }
    val cardWidth = when {
        !isClassDiagram -> 266.dp
        enlarged -> 484.dp
        else -> 244.dp
    }
    val rowHeights = remember(nodes) {
        nodes.groupBy(PositionedSchemaNode::row).mapValues { (_, rowNodes) ->
            rowNodes.maxOfOrNull(::schemaNodeHeight) ?: 152.dp
        }
    }
    val rowTops = remember(rowHeights) {
        buildMap {
            var top = schemaTopInset
            rowHeights.toSortedMap().forEach { (row, height) ->
                put(row, top)
                top += height + schemaGapY
            }
        }
    }
    val rects = remember(nodes, rowTops, cardWidth, columnGap) {
        nodes.associate { node ->
            node.id to SchemaNodeRect(
                x = schemaLeftInset + (cardWidth + columnGap) * node.col,
                y = rowTops[node.row] ?: schemaTopInset,
                width = cardWidth,
                height = schemaNodeHeight(node),
                row = node.row,
                col = node.col,
                id = node.id,
            )
        }
    }
    val contentWidth = (rects.values.maxOfOrNull { it.x + it.width } ?: cardWidth) + schemaLeftInset
    val contentHeight = (rects.values.maxOfOrNull { it.y + it.height } ?: 160.dp) + schemaTopInset

    Column(modifier = modifier.padding(horizontal = 20.dp, vertical = 14.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(title, modifier = Modifier.weight(1f), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(detail, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
            FilledTonalButton(onClick = { enlarged = !enlarged }, modifier = Modifier.padding(start = 16.dp)) {
                Text(if (enlarged) "显示全图" else "放大查看")
            }
        }
        Spacer(Modifier.height(4.dp))
        BoxWithConstraints(Modifier.fillMaxSize()) {
            // Measure text and geometry at the same density, so the scroll range matches the drawing.
            val fit = minOf(1f, maxWidth / contentWidth, maxHeight / contentHeight).coerceAtLeast(.02f)
            val zoom = if (enlarged) 1.2f else fit
            val density = LocalDensity.current
            val horizontal = rememberScrollState()
            val vertical = rememberScrollState()
            Box(
                Modifier.fillMaxSize().horizontalScroll(horizontal).verticalScroll(vertical),
                contentAlignment = Alignment.Center,
            ) {
                CompositionLocalProvider(LocalDensity provides Density(density.density * zoom, density.fontScale)) {
                    Box(Modifier.width(contentWidth).height(contentHeight)) {
                        Canvas(Modifier.fillMaxSize()) {
                            edges.forEach { edge ->
                                val from = rects[edge.from] ?: return@forEach
                                val to = rects[edge.to] ?: return@forEach
                                drawSchemaEdge(
                                    edge = edge,
                                    from = from,
                                    to = to,
                                    dark = isDark,
                                    labelColor = colorScheme.onSurface,
                                    labelBackground = colorScheme.surfaceVariant,
                                    triangleFill = colorScheme.surface,
                                )
                            }
                        }
                        nodes.forEach { node ->
                            val rect = rects[node.id] ?: return@forEach
                            SchemaCard(
                                node = node,
                                compact = isClassDiagram && !enlarged,
                                modifier = Modifier
                                    .offset(x = rect.x, y = rect.y)
                                    .width(rect.width)
                                    .height(rect.height)
                                    .semantics {
                                        contentDescription = buildString {
                                            append(node.label)
                                            if (node.kind != null) append(", ${node.kind}")
                                            append(", ${node.attributes.size} 个属性")
                                            if (node.methods.isNotEmpty()) append(", ${node.methods.size} 个方法")
                                        }
                                    },
                            )
                        }
                    }
                }
            }
        }
    }
}

private fun schemaNodeHeight(node: PositionedSchemaNode): Dp {
    val header = 60.dp
    val groupPadding = if (node.attributes.isNotEmpty() && node.methods.isNotEmpty()) 22.dp else 11.dp
    return header + groupPadding + 25.dp * (node.attributes.size + node.methods.size)
}

@Composable
private fun SchemaCard(node: PositionedSchemaNode, compact: Boolean, modifier: Modifier = Modifier) {
    val dark = MaterialTheme.colorScheme.background.luminance() < 0.5f
    val accent = when (node.kind) {
        "interface" -> if (dark) Color(0xFF8BD8E5) else Color(0xFF2F7E8D)
        "abstract" -> if (dark) Color(0xFFC6A7FF) else Color(0xFF7354A5)
        "enum" -> if (dark) Color(0xFFFFC184) else Color(0xFF9B5C24)
        "record" -> if (dark) Color(0xFF9BD7A8) else Color(0xFF49765B)
        else -> if (dark) Color(0xFFB9B0FF) else Color(0xFF5C5795)
    }
    Surface(
        modifier = modifier.border(1.dp, accent.copy(alpha = 0.34f), RoundedCornerShape(16.dp)),
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surface,
        tonalElevation = 1.dp,
    ) {
        Column(Modifier.fillMaxSize().clip(RoundedCornerShape(16.dp))) {
            Column(
                Modifier.fillMaxWidth().background(accent.copy(alpha = 0.10f)).padding(horizontal = 13.dp, vertical = 9.dp),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                    Box(Modifier.size(8.dp).background(accent, RoundedCornerShape(50)))
                    Text(node.label, style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                val subtitle = listOfNotNull(node.kind?.uppercase(), node.tag?.takeIf(String::isNotBlank), node.sublabel.takeIf { !compact && it.isNotBlank() }).joinToString(" · ")
                if (subtitle.isNotBlank()) {
                    Text(subtitle, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
            if (node.attributes.isNotEmpty()) {
                Column(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 5.dp)) {
                    node.attributes.forEach { line -> SchemaMemberRow(line, isMethod = false, compact = compact) }
                }
            }
            if (node.methods.isNotEmpty()) {
                Spacer(Modifier.fillMaxWidth().height(1.dp).background(MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.7f)))
                Column(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 5.dp)) {
                    node.methods.forEach { line -> SchemaMemberRow(line, isMethod = true, compact = compact) }
                }
            }
        }
    }
}

@Composable
private fun SchemaMemberRow(line: SchemaLine, isMethod: Boolean, compact: Boolean) {
    Row(
        modifier = Modifier.fillMaxWidth().heightIn(min = 25.dp).padding(vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        if (line.prefix.isNotBlank()) {
            Text(
                line.prefix,
                color = if (line.prefix.contains("PK") || line.prefix.contains("FK") || line.prefix.contains("UK")) {
                    if (MaterialTheme.colorScheme.background.luminance() < 0.5f) Color(0xFF8BD8E5) else Color(0xFF286A78)
                } else MaterialTheme.colorScheme.onSurfaceVariant,
                style = MaterialTheme.typography.labelSmall,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
            )
        }
        Text(
            if (isMethod && compact) line.name.substringBefore('(') + "()" else line.name,
            modifier = Modifier.weight(1f, fill = true),
            style = MaterialTheme.typography.bodySmall,
            fontWeight = if (isMethod) FontWeight.Medium else FontWeight.Normal,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        if (line.detail.isNotBlank() && (!compact || (!isMethod && line.detail.length < 24))) {
            Text(line.detail, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

private fun DrawScope.drawSchemaEdge(
    edge: SchemaEdge,
    from: SchemaNodeRect,
    to: SchemaNodeRect,
    dark: Boolean,
    labelColor: Color,
    labelBackground: Color,
    triangleFill: Color,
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
        // Keep the cross-column segment in the row gutter, even for unequal card heights.
        val port = when {
            from.col < to.col -> .24f
            from.col > to.col -> -.24f
            else -> 0f
        }
        lineStart = Offset(
            (from.x + from.width * (.5f + port)).toPx(),
            (if (uy > 0) from.y + from.height else from.y).toPx(),
        )
        lineEnd = Offset(
            (to.x + to.width * (.5f - port)).toPx(),
            (if (uy > 0) to.y else to.y + to.height).toPx(),
        )
        bendY = (maxOf(from.y, to.y) - schemaGapY / 2f).toPx()
    }
    val color = when (edge.kind) {
        "inheritance", "realization" -> if (dark) Color(0xFFC6A7FF) else Color(0xFF7258A8)
        "composition", "identifying" -> if (dark) Color(0xFFFF9DB8) else Color(0xFFB44F75)
        "aggregation" -> if (dark) Color(0xFF8BD8E5) else Color(0xFF347C88)
        "non-identifying", "dependency" -> if (dark) Color(0xFFB6C0D5) else Color(0xFF66738C)
        else -> if (dark) Color(0xFFAEBBFF) else Color(0xFF586892)
    }
    val dash = if (edge.kind in setOf("dependency", "realization", "non-identifying")) {
        PathEffect.dashPathEffect(floatArrayOf(8.dp.toPx(), 6.dp.toPx()))
    } else null
    val path = Path().apply {
        moveTo(lineStart.x, lineStart.y)
        if (!horizontal) lineTo(lineStart.x, bendY)
        lineTo(lineEnd.x, bendY)
        if (!horizontal) lineTo(lineEnd.x, lineEnd.y)
    }
    drawPath(path, color.copy(alpha = .88f), style = Stroke(width = 2.dp.toPx(), pathEffect = dash))

    if (edge.kind == "inheritance" || edge.kind == "realization") {
        drawUmlTriangle(lineEnd, ux, uy, color, triangleFill)
    } else {
        drawArrow(lineEnd, ux, uy, color)
    }

    val midpoint = Offset((lineStart.x + lineEnd.x) / 2f, bendY)
    val labelAnchor = when {
        horizontal -> midpoint + Offset(0f, -16.dp.toPx())
        lineStart.x == lineEnd.x -> midpoint + Offset(44.dp.toPx(), 0f)
        else -> midpoint
    }
    drawSchemaText(edge.label, labelAnchor, 12.sp.toPx(), labelColor, labelBackground)

    if (horizontal) {
        val markerY = bendY + 16.dp.toPx()
        drawSchemaText(edge.fromMarker, Offset(lineStart.x + ux * 19.dp.toPx(), markerY), 12.sp.toPx(), color, labelBackground)
        drawSchemaText(edge.toMarker, Offset(lineEnd.x - ux * 19.dp.toPx(), markerY), 12.sp.toPx(), color, labelBackground)
    } else {
        val markerGap = 20.dp.toPx()
        drawSchemaText(edge.fromMarker, lineStart + Offset(-markerGap, uy * markerGap), 12.sp.toPx(), color, labelBackground)
        drawSchemaText(edge.toMarker, lineEnd + Offset(-markerGap, -uy * markerGap), 12.sp.toPx(), color, labelBackground)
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
    val paint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
        textSize = textSizePx
        typeface = android.graphics.Typeface.create("sans-serif-medium", android.graphics.Typeface.NORMAL)
        textAlign = android.graphics.Paint.Align.CENTER
    }
    val canvas = drawContext.canvas.nativeCanvas
    val halfWidth = paint.measureText(text) / 2f + 4.dp.toPx()
    val halfHeight = (paint.descent() - paint.ascent()) / 2f + 2.dp.toPx()
    paint.color = background.toArgb()
    canvas.drawRoundRect(
        center.x - halfWidth, center.y - halfHeight, center.x + halfWidth, center.y + halfHeight,
        5.dp.toPx(), 5.dp.toPx(), paint,
    )
    paint.color = color.toArgb()
    canvas.drawText(text, center.x, center.y - (paint.ascent() + paint.descent()) / 2f, paint)
}

private fun String.symbol(isStatic: Boolean = false, isAbstract: Boolean = false): String {
    val visibility = when (this) {
        "public" -> "+"
        "protected" -> "#"
        "private" -> "−"
        "package" -> "~"
        else -> ""
    }
    return visibility + if (isStatic) " S" else if (isAbstract) " A" else ""
}

private fun cardinalityLabel(cardinality: String, optional: Boolean): String = when {
    cardinality == "many" && optional -> "0..*"
    cardinality == "many" -> "1..*"
    optional -> "0..1"
    else -> "1"
}

private fun JSONObject.objectArray(name: String): List<JSONObject> =
    optJSONArray(name).orEmptyArray().let { array ->
        buildList { for (index in 0 until array.length()) array.optJSONObject(index)?.let(::add) }
    }

private fun JSONObject.stringList(name: String): List<String> =
    when (val value = opt(name)) {
        is JSONArray -> buildList { for (index in 0 until value.length()) value.optString(index).takeIf(String::isNotBlank)?.let(::add) }
        is String -> value.takeIf(String::isNotBlank)?.let(::listOf).orEmpty()
        else -> emptyList()
    }

private fun JSONObject.optJSONArrayOrNull(name: String): JSONArray? = optJSONArray(name)

private fun JSONArray?.orEmptyArray() = this ?: JSONArray()
