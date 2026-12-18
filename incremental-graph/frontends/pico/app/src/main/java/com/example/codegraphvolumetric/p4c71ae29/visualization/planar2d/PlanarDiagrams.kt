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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import com.pico.spatial.ui.foundation.gesture.detectSpatialTapGesture
import com.pico.spatial.ui.platform.containers.LocalSpatialNavigator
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
    // PICO's planar window material is frosted glass; paint an opaque light panel so diagrams stay crisp.
    Box(modifier = modifier.background(Color(0xFFF6F6FC))) {
        when (diagram) {
            is ArchitectureDiagram -> ArchitectureGraphView(diagram, Modifier.fillMaxSize())
            is TreeDiagram -> TreeGraphView(diagram, Modifier.fillMaxSize())
            is SequenceDiagram -> SequenceGraphView(diagram, Modifier.fillMaxSize())
            is OpaqueDiagram -> UnsupportedDiagramView(diagram, Modifier.fillMaxSize())
        }
    }
}

@Composable
private fun ArchitectureGraphView(diagram: ArchitectureDiagram, modifier: Modifier) {
    val context = LocalContext.current
    val navigator = LocalSpatialNavigator.current
    var selectedId by remember(diagram) { mutableStateOf<String?>(null) }
    val selected = diagram.components.firstOrNull { it.id == selectedId }
    val aiCount = remember(diagram.components) {
        diagram.components.count { it.tag.equals("AI", ignoreCase = true) || it.tag.contains("归类") }
    }
    val visibleConnections = remember(diagram.connections, selectedId) {
        if (selectedId == null) diagram.connections
        else diagram.connections.filter { it.from == selectedId || it.to == selectedId }
    }
    Column(modifier = modifier.padding(horizontal = 24.dp, vertical = 12.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Column(Modifier.weight(1f)) {
                Text(
                    diagram.envelope.title,
                    style = typography.titleMedium,
                    fontWeight = FontWeight.Bold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    diagram.envelope.subtitle.ifBlank { "${diagram.components.size} 个功能域 · ${diagram.connections.size} 条导入" },
                    style = typography.labelMedium,
                    color = colorScheme.labelSecondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            if (diagram.components.isNotEmpty()) {
                val badge = if (aiCount > 0) "AI 理解 $aiCount/${diagram.components.size}" else "静态结构"
                Box(
                    Modifier
                        .clip(RoundedCornerShape(50))
                        .background(if (aiCount > 0) Color(0x1F6D5BD0) else Color(0x141A1A2B))
                        .padding(horizontal = 12.dp, vertical = 6.dp),
                ) {
                    Text(
                        badge,
                        style = typography.labelMedium,
                        color = if (aiCount > 0) Color(0xFF4B3FD1) else colorScheme.labelSecondary,
                        maxLines = 1,
                    )
                }
                Box(
                    Modifier
                        .clip(RoundedCornerShape(50))
                        .background(Color(0x146D5BD0))
                        .pointerInput(Unit) {
                            detectSpatialTapGesture(context = context, targetedToEntity = null) {
                                navigator.openWindowContainer("CodeGraphWorkbench")
                            }
                        }
                        .semantics { contentDescription = "3D 工作台" }
                        .padding(horizontal = 12.dp, vertical = 6.dp),
                ) {
                    Text(
                        "3D 工作台",
                        style = typography.labelMedium,
                        fontWeight = FontWeight.SemiBold,
                        color = Color(0xFF4B3FD1),
                        maxLines = 1,
                    )
                }
            }
        }
        Spacer(Modifier.height(10.dp))
        BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()) {
            val layout = remember(diagram.components.map { it.id }) { architectureLayout(diagram.components.size) }
            val positionsById = remember(diagram.components.map { it.id }, layout) {
                diagram.components.mapIndexed { index, item -> item.id to layout[index] }.toMap()
            }
            val cardWidth = minOf(maxWidth * (if (layout.size <= 2) 0.56f else 0.31f), 244.dp)
            Canvas(Modifier.fillMaxSize()) {
                diagram.connections.forEachIndexed { index, edge ->
                    val start = positionsById[edge.from] ?: return@forEachIndexed
                    val end = positionsById[edge.to] ?: return@forEachIndexed
                    val related = selectedId == null || edge.from == selectedId || edge.to == selectedId
                    val alpha = when {
                        selectedId == null -> 0.55f
                        related -> 0.9f
                        else -> 0.16f
                    }
                    drawLine(
                        color = diagramPalette[index % diagramPalette.size].copy(alpha = alpha),
                        start = Offset(size.width * start.x, size.height * start.y),
                        end = Offset(size.width * end.x, size.height * end.y),
                        strokeWidth = (if (selectedId != null && related) 3.dp else 2.dp).toPx(),
                    )
                }
            }
            diagram.components.forEachIndexed { index, item ->
                val point = layout[index]
                val accent = diagramPalette[index % diagramPalette.size]
                val active = selectedId == item.id
                ArchitectureNodeCard(
                    item = item,
                    accent = accent,
                    selected = active,
                    modifier = Modifier
                        .offset(x = maxWidth * point.x - cardWidth / 2, y = maxHeight * point.y - 48.dp)
                        .width(cardWidth)
                        .heightIn(min = 96.dp)
                        .pointerInput(item.id) {
                            detectSpatialTapGesture(context = context, targetedToEntity = null) {
                                selectedId = if (selectedId == item.id) null else item.id
                            }
                        }
                        .semantics {
                            contentDescription = buildString {
                                append(item.label)
                                if (item.tag.isNotBlank()) append("，${item.tag}")
                                if (item.sublabel.isNotBlank()) append("，${item.sublabel}")
                                if (item.explanation.isNotBlank()) append("，${item.explanation}")
                            }
                        },
                )
            }
        }
        Spacer(Modifier.height(6.dp))
        if (selected != null) {
            ArchitectureDetailCard(
                item = selected,
                relationCount = diagram.connections.count { it.from == selected.id || it.to == selected.id },
                onClose = { selectedId = null },
            )
        } else {
            Text(
                text = if (aiCount > 0) {
                    "点选功能域查看 AI 解释与源码证据 · 数据来自本地增量理解"
                } else {
                    "点选功能域筛选直接导入关系"
                },
                style = typography.labelSmall,
                color = colorScheme.labelTertiary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
private fun ArchitectureNodeCard(
    item: ArchitectureComponent,
    accent: Color,
    selected: Boolean,
    modifier: Modifier = Modifier,
) {
    val shape = RoundedCornerShape(18.dp)
    Row(
        modifier = modifier
            .clip(shape)
            .background(if (selected) Color(0xFFE9E4FF) else Color(0xFFFFFFFF))
            .border(if (selected) 2.dp else 1.dp, if (selected) accent else accent.copy(alpha = 0.62f), shape)
            .padding(horizontal = 12.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Box(
            Modifier
                .size(width = 4.dp, height = 44.dp)
                .clip(RoundedCornerShape(2.dp))
                .background(accent),
        )
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(
                    text = item.label,
                    modifier = Modifier.weight(1f, fill = false),
                    style = typography.bodyMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = colorScheme.labelPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (item.tag.isNotBlank()) AiTagBadge(item.tag)
            }
            if (item.sublabel.isNotBlank()) {
                Text(
                    text = item.sublabel,
                    style = typography.labelMedium,
                    color = colorScheme.labelSecondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            if (item.explanation.isNotBlank()) {
                Text(
                    text = item.explanation,
                    style = typography.labelSmall,
                    color = colorScheme.labelSecondary,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

@Composable
private fun ArchitectureDetailCard(item: ArchitectureComponent, relationCount: Int, onClose: () -> Unit) {
    val context = LocalContext.current
    val shape = RoundedCornerShape(16.dp)
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(Color(0xFFEDEBFA))
            .border(1.dp, Color(0x668B7BFF), shape)
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                item.label,
                modifier = Modifier.weight(1f),
                style = typography.titleSmall,
                fontWeight = FontWeight.Bold,
                color = colorScheme.labelPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (item.tag.isNotBlank()) AiTagBadge(item.tag)
            Box(
                Modifier
                    .clip(RoundedCornerShape(50))
                    .background(Color(0x141A1A2B))
                    .pointerInput(Unit) {
                        detectSpatialTapGesture(context = context, targetedToEntity = null) { onClose() }
                    }
                    .padding(horizontal = 10.dp, vertical = 4.dp),
            ) {
                Text("收起", style = typography.labelSmall, color = colorScheme.labelPrimary)
            }
        }
        if (item.sublabel.isNotBlank()) {
            Text(item.sublabel, style = typography.labelMedium, color = colorScheme.labelSecondary, maxLines = 1)
        }
        Text(
            text = item.explanation.ifBlank { "该模块暂无解释文本。" },
            style = typography.bodyMedium,
            color = colorScheme.labelPrimary,
            maxLines = 4,
            overflow = TextOverflow.Ellipsis,
        )
        if (item.sources.isNotEmpty()) {
            Row(
                modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                item.sources.take(6).forEach { source ->
                    Box(
                        Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .background(Color(0x141A1A2B))
                            .padding(horizontal = 8.dp, vertical = 3.dp),
                    ) {
                        Text(
                            source.display(),
                            style = typography.labelSmall,
                            color = colorScheme.labelSecondary,
                            maxLines = 1,
                        )
                    }
                }
            }
        }
        Text(
            text = buildString {
                append("${item.sources.size} 个来源 · $relationCount 条直接关系")
                item.drilldown?.let { drill ->
                    append(" · 下钻 ")
                    append(drill.label.ifBlank { "子视图" })
                }
            },
            style = typography.labelSmall,
            color = colorScheme.labelTertiary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun AiTagBadge(tag: String) {
    val background = when {
        tag.equals("AI", ignoreCase = true) -> Color(0xCC6D5BD0)
        tag.contains("待") -> Color(0x33F5B44C)
        tag.contains("静态") -> Color(0x33A9A7C4)
        else -> Color(0x337C5CFF)
    }
    val content = when {
        tag.equals("AI", ignoreCase = true) -> Color.White
        tag.contains("待") -> Color(0xFFF5B44C)
        tag.contains("静态") -> Color(0xFFB9B7D4)
        else -> Color(0xFFD6CFFF)
    }
    Box(
        Modifier
            .clip(RoundedCornerShape(50))
            .background(background)
            .padding(horizontal = 7.dp, vertical = 2.dp),
    ) {
        Text(text = tag, style = typography.labelSmall, fontWeight = FontWeight.Bold, color = content, maxLines = 1)
    }
}

private fun ArchitectureSource.display(): String {
    val file = path.substringAfterLast('/')
    val location = when {
        line != null && endLine != null && endLine != line -> "$file:$line-${endLine}"
        line != null -> "$file:$line"
        else -> file
    }
    return if (label.isNullOrBlank()) location else "$location · $label"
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

private fun architectureLayout(count: Int): List<Offset> {
    if (count <= 0) return emptyList()
    return when (count) {
        1 -> listOf(Offset(0.5f, 0.5f))
        2 -> listOf(Offset(0.3f, 0.34f), Offset(0.7f, 0.66f))
        3 -> listOf(Offset(0.5f, 0.22f), Offset(0.24f, 0.75f), Offset(0.76f, 0.75f))
        4 -> listOf(Offset(0.27f, 0.27f), Offset(0.73f, 0.27f), Offset(0.27f, 0.73f), Offset(0.73f, 0.73f))
        5 -> listOf(
            Offset(0.50f, 0.20f), Offset(0.17f, 0.47f), Offset(0.83f, 0.47f),
            Offset(0.30f, 0.79f), Offset(0.70f, 0.79f),
        )
        6 -> listOf(
            Offset(0.17f, 0.26f), Offset(0.50f, 0.26f), Offset(0.83f, 0.26f),
            Offset(0.17f, 0.74f), Offset(0.50f, 0.74f), Offset(0.83f, 0.74f),
        )
        else -> List(count) { index ->
            val angle = (index.toFloat() / count) * (2f * Math.PI.toFloat()) - Math.PI.toFloat() / 2f
            Offset(0.5f + 0.36f * cos(angle), 0.5f + 0.36f * sin(angle))
        }
    }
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
