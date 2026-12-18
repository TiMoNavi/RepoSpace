package com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d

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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.pico.spatial.ui.design.Chip
import com.pico.spatial.ui.design.PicoTheme.colorScheme
import com.pico.spatial.ui.design.PicoTheme.typography
import com.pico.spatial.ui.design.Text
import kotlin.math.cos
import kotlin.math.sin

@Composable
fun PlanarDiagramView(diagram: PlanarDiagram, modifier: Modifier = Modifier) {
    when (diagram) {
        is ArchitectureDiagram -> ArchitectureGraphView(diagram, modifier)
        is TreeDiagram -> TreeGraphView(diagram, modifier)
        is SequenceDiagram -> SequenceGraphView(diagram, modifier)
        is OpaqueDiagram -> UnsupportedDiagramView(diagram, modifier)
    }
}

@Composable
private fun ArchitectureGraphView(diagram: ArchitectureDiagram, modifier: Modifier) {
    Column(modifier = modifier.padding(horizontal = 24.dp, vertical = 12.dp)) {
        DiagramSummary(
            title = diagram.envelope.title,
            detail = "${diagram.components.size} 个组件 · ${diagram.connections.size} 条依赖",
        )
        Spacer(Modifier.height(8.dp))
        BoxWithConstraints(Modifier.fillMaxSize()) {
            val nodePositions = remember(diagram.components) {
                diagram.components.mapIndexed { index, _ -> architecturePosition(index, diagram.components.size) }
            }
            val positionsById = diagram.components.mapIndexed { index, item -> item.id to nodePositions[index] }.toMap()
            Canvas(Modifier.fillMaxSize()) {
                diagram.connections.forEachIndexed { index, edge ->
                    val start = positionsById[edge.from] ?: return@forEachIndexed
                    val end = positionsById[edge.to] ?: return@forEachIndexed
                    val color = diagramPalette[index % diagramPalette.size].copy(alpha = 0.55f)
                    drawLine(
                        color = color,
                        start = Offset(size.width * start.x, size.height * start.y),
                        end = Offset(size.width * end.x, size.height * end.y),
                        strokeWidth = 2.dp.toPx(),
                    )
                }
            }
            diagram.components.forEachIndexed { index, item ->
                val point = nodePositions[index]
                val width = minOf(maxWidth * 0.31f, 232.dp)
                DiagramNodeCard(
                    label = item.label,
                    detail = item.sublabel,
                    accent = diagramPalette[index % diagramPalette.size],
                    modifier = Modifier
                        .offset(x = maxWidth * point.x - width / 2, y = maxHeight * point.y - 44.dp)
                        .width(width)
                        .heightIn(min = 88.dp)
                        .semantics {
                            contentDescription = buildString {
                                append(item.label)
                                if (item.sublabel.isNotBlank()) append("，${item.sublabel}")
                            }
                        },
                )
            }
        }
    }
}

@Composable
private fun TreeGraphView(diagram: TreeDiagram, modifier: Modifier) {
    val depths = remember(diagram.nodes) { treeDepths(diagram.nodes) }
    Column(modifier = modifier.padding(horizontal = 24.dp, vertical = 12.dp)) {
        DiagramSummary(
            title = diagram.envelope.title,
            detail = "${diagram.nodes.size} 个目录与文件节点",
        )
        Spacer(Modifier.height(8.dp))
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            items(diagram.nodes, key = TreeNode::id) { node ->
                val depth = depths[node.id] ?: 0
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(start = (depth * 20).dp)
                        .semantics {
                            contentDescription = buildString {
                                append(node.label)
                                if (node.sublabel.isNotBlank()) append("，${node.sublabel}")
                            }
                        },
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    if (depth > 0) {
                        Text(
                            text = "└─",
                            style = typography.labelMedium,
                            color = colorScheme.labelTertiary,
                        )
                    }
                    DiagramNodeCard(
                        label = node.label,
                        detail = node.sublabel,
                        accent = diagramPalette[depth % diagramPalette.size],
                        modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                        compact = true,
                    )
                }
            }
        }
    }
}

@Composable
private fun SequenceGraphView(diagram: SequenceDiagram, modifier: Modifier) {
    val labelsById = remember(diagram.participants) { diagram.participants.associate { it.id to it.label } }
    Column(modifier = modifier.padding(horizontal = 24.dp, vertical = 12.dp)) {
        DiagramSummary(
            title = diagram.envelope.title,
            detail = "${diagram.participants.size} 个参与者 · ${diagram.messages.size} 条消息",
        )
        Spacer(Modifier.height(8.dp))
        Row(
            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            diagram.participants.forEachIndexed { index, participant ->
                Chip(
                    label = { Text(participant.label, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                    onClick = null,
                    modifier = Modifier.semantics {
                        contentDescription = "参与者 ${participant.label}。${participant.sublabel}"
                    },
                )
                if (index < diagram.participants.lastIndex) {
                    Text("·", color = colorScheme.labelTertiary)
                }
            }
        }
        Spacer(Modifier.height(8.dp))
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            items(diagram.messages.sortedBy(SequenceMessage::y), key = SequenceMessage::id) { message ->
                val from = labelsById[message.from] ?: message.from
                val to = labelsById[message.to] ?: message.to
                val accent = when (message.variant) {
                    "return", "response" -> diagramPalette[2]
                    "error", "warning" -> ERROR_ACCENT
                    else -> diagramPalette[1]
                }
                DiagramNodeCard(
                    label = "$from  →  $to",
                    detail = message.label,
                    accent = accent,
                    modifier = Modifier
                        .fillMaxWidth()
                        .semantics { contentDescription = "$from 调用 $to。${message.label}" },
                    compact = true,
                )
            }
        }
    }
}

@Composable
private fun UnsupportedDiagramView(diagram: OpaqueDiagram, modifier: Modifier) {
    val root = remember(diagram.envelope.rawJson) { org.json.JSONObject(diagram.envelope.rawJson) }
    val payloadKeys = remember(root) {
        root.keys().asSequence().filterNot { it in setOf("schema_version", "diagram_type", "meta", "layout") }.toList()
    }
    Column(
        modifier = modifier.padding(28.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        DiagramSummary(diagram.envelope.title, "${diagram.envelope.diagramType} · schema ${diagram.envelope.schemaVersion}")
        Text(
            text = "后端 JSON 已保留，可继续接入对应的原生 SpatialUI 布局。",
            style = typography.bodyMedium,
            color = colorScheme.labelSecondary,
        )
        payloadKeys.forEach { key ->
            val count = root.optJSONArray(key)?.length()
            Text(
                text = if (count == null) key else "$key · $count",
                style = typography.labelLarge,
                color = colorScheme.labelPrimary,
            )
        }
    }
}

@Composable
private fun DiagramSummary(title: String, detail: String) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(title, style = typography.titleMedium, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(detail, style = typography.labelMedium, color = colorScheme.labelSecondary, maxLines = 1)
    }
}

@Composable
private fun DiagramNodeCard(
    label: String,
    detail: String,
    accent: Color,
    modifier: Modifier = Modifier,
    compact: Boolean = false,
) {
    val shape = RoundedCornerShape(if (compact) 12.dp else 18.dp)
    Row(
        modifier = modifier
            .clip(shape)
            .background(colorScheme.fillSecondary)
            .border(1.dp, accent.copy(alpha = 0.62f), shape)
            .padding(horizontal = if (compact) 10.dp else 14.dp, vertical = if (compact) 7.dp else 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Box(
            Modifier
                .size(width = 4.dp, height = if (compact) 28.dp else 42.dp)
                .clip(RoundedCornerShape(2.dp))
                .background(accent),
        )
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                text = label,
                style = if (compact) typography.labelLarge else typography.bodyMedium,
                fontWeight = FontWeight.SemiBold,
                color = colorScheme.labelPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (detail.isNotBlank()) {
                Text(
                    text = detail,
                    style = typography.labelMedium,
                    color = colorScheme.labelSecondary,
                    maxLines = if (compact) 1 else 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

private fun architecturePosition(index: Int, count: Int): Offset {
    val fiveNodeLayout = listOf(
        Offset(0.50f, 0.18f),
        Offset(0.18f, 0.44f),
        Offset(0.82f, 0.44f),
        Offset(0.30f, 0.78f),
        Offset(0.70f, 0.78f),
    )
    if (count == fiveNodeLayout.size) return fiveNodeLayout[index]
    val angle = (index.toFloat() / count.coerceAtLeast(1)) * (2f * Math.PI.toFloat()) - Math.PI.toFloat() / 2f
    return Offset(0.5f + 0.34f * cos(angle), 0.5f + 0.34f * sin(angle))
}

private fun treeDepths(nodes: List<TreeNode>): Map<String, Int> {
    val parentById = nodes.associate { it.id to it.parent }
    return nodes.associate { node ->
        var depth = 0
        var parent = node.parent
        val visited = mutableSetOf(node.id)
        while (parent != null && visited.add(parent)) {
            depth++
            parent = parentById[parent]
        }
        node.id to depth.coerceAtMost(6)
    }
}

private val diagramPalette = listOf(
    Color(0xFFC9B8FF),
    Color(0xFFFF8FB1),
    Color(0xFF70C6D8),
    Color(0xFFFF3B6B),
)
private val ERROR_ACCENT = Color(0xFFFF3B6B)
