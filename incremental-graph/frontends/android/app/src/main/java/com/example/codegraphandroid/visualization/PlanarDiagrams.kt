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
import androidx.compose.foundation.clickable
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import kotlin.math.cos
import kotlin.math.sin

@Composable
fun PlanarDiagramView(diagram: PlanarDiagram, modifier: Modifier = Modifier) {
    val entrance = remember(diagram.envelope.rawJson) { Animatable(0f) }
    LaunchedEffect(diagram.envelope.rawJson) {
        entrance.snapTo(0f)
        entrance.animateTo(1f, animationSpec = tween(durationMillis = 420))
    }
    val animatedModifier = modifier.graphicsLayer {
        alpha = entrance.value
        val scale = .985f + .015f * entrance.value
        scaleX = scale
        scaleY = scale
    }
    AnimatedBackdrop(
        modifier = animatedModifier,
        dark = MaterialTheme.colorScheme.background.luminance() < 0.5f,
    ) {
        val contentModifier = Modifier.fillMaxSize()
        when (diagram) {
            is DependencyAtlasDiagram -> DependencyAtlasPlanarView(diagram, contentModifier)
            is DependencyAtlas3DDiagram -> DependencyAtlasView(
                atlas = diagram.atlas,
                darkMode = MaterialTheme.colorScheme.background.luminance() < 0.5f,
                modifier = contentModifier,
            )
            is CelesketchDiagram -> CelesketchPlanarView(diagram, contentModifier)
            is GalaxyNebulaDiagram -> GalaxyNebulaView(diagram, contentModifier)
            is DependencyCycleDiagram -> DependencyCycleGraphView(diagram, contentModifier)
            is ArchitectureDiagram -> ArchitectureGraphView(diagram, contentModifier)
            is TreeDiagram -> TreeGraphView(diagram, contentModifier)
            is SequenceDiagram -> SequenceGraphView(diagram, contentModifier)
            is WorkflowDiagram -> WorkflowDiagramView(diagram, contentModifier)
            is DataflowDiagram -> DataflowDiagramView(diagram, contentModifier)
            is LifecycleDiagram -> LifecycleDiagramView(diagram, contentModifier)
            is ErdDiagram -> ErdDiagramView(diagram, contentModifier)
            is ClassDiagram -> ClassDiagramView(diagram, contentModifier)
            is TimelineDiagram -> TimelineDiagramView(diagram, contentModifier)
            is WaterfallDiagram -> WaterfallDiagramView(diagram, contentModifier)
            is OpaqueDiagram -> UnsupportedDiagramView(diagram, contentModifier)
        }
    }
}

@Composable
private fun ArchitectureGraphView(diagram: ArchitectureDiagram, modifier: Modifier) {
    var selectedModule by remember(diagram) { mutableStateOf<String?>(null) }
    val visibleConnections = remember(diagram.connections, selectedModule) {
        if (selectedModule == null) diagram.connections
        else diagram.connections.filter { it.from == selectedModule || it.to == selectedModule }
    }
    Column(modifier = modifier.padding(horizontal = 24.dp, vertical = 16.dp)) {
        DiagramSummary(
            title = diagram.envelope.title,
            detail = "${diagram.components.size} 个模块 · ${diagram.connections.size} 条导入",
        )
        Spacer(Modifier.height(10.dp))
        BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()) {
            val nodePositions = remember(diagram.components) {
                diagram.components.mapIndexed { index, _ -> architecturePosition(index, diagram.components.size) }
            }
            val positionsById = diagram.components.mapIndexed { index, item -> item.id to nodePositions[index] }.toMap()
            val curveById = remember(visibleConnections) {
                visibleConnections.groupBy { listOf(it.from, it.to).sorted().joinToString("|") }
                    .flatMap { (key, edges) ->
                        val firstId = key.substringBefore('|')
                        edges.mapIndexed { index, edge ->
                            val offset = if (edges.size < 2) 0f else (index - (edges.size - 1) / 2f) * 76f
                            edge.id to if (edge.from == firstId) offset else -offset
                        }
                    }.toMap()
            }
            val labelPositions = remember(visibleConnections, curveById, nodePositions, maxWidth, maxHeight) {
                visibleConnections.map { edge ->
                    val curve = curveById[edge.id] ?: 0f
                    val a = positionsById[edge.from] ?: Offset(.5f, .5f)
                    val b = positionsById[edge.to] ?: Offset(.5f, .5f)
                    val dx = (b.x - a.x) * maxWidth.value
                    val dy = (b.y - a.y) * maxHeight.value
                    val length = kotlin.math.sqrt(dx * dx + dy * dy).coerceAtLeast(1f)
                    val clip = minOf(108f / kotlin.math.abs(dx).coerceAtLeast(.001f), 39f / kotlin.math.abs(dy).coerceAtLeast(.001f), 1f)
                    val sx = a.x * maxWidth.value + dx * clip
                    val sy = a.y * maxHeight.value + dy * clip
                    val ex = b.x * maxWidth.value - dx * clip
                    val ey = b.y * maxHeight.value - dy * clip
                    val nx = -dy / length
                    val ny = dx / length
                    val cx = (sx + ex) / 2 + nx * curve
                    val cy = (sy + ey) / 2 + ny * curve
                    edge.id to Offset((.25f * sx + .5f * cx + .25f * ex) / maxWidth.value, (.25f * sy + .5f * cy + .25f * ey) / maxHeight.value)
                }.toMap()
            }
            Canvas(Modifier.fillMaxSize()) {
                visibleConnections.forEach { edge ->
                    val start = positionsById[edge.from] ?: return@forEach
                    val end = positionsById[edge.to] ?: return@forEach
                    val curve = curveById[edge.id] ?: 0f
                    val dx = (end.x - start.x) * size.width
                    val dy = (end.y - start.y) * size.height
                    val length = kotlin.math.sqrt(dx * dx + dy * dy).coerceAtLeast(1f)
                    val clip = minOf(108.dp.toPx() / kotlin.math.abs(dx).coerceAtLeast(.001f), 39.dp.toPx() / kotlin.math.abs(dy).coerceAtLeast(.001f), 1f)
                    val a = Offset(start.x * size.width + dx * clip, start.y * size.height + dy * clip)
                    val b = Offset(end.x * size.width - dx * clip, end.y * size.height - dy * clip)
                    val nx = -dy / length
                    val ny = dx / length
                    val control = Offset((a.x + b.x) / 2 + nx * curve.dp.toPx(), (a.y + b.y) / 2 + ny * curve.dp.toPx())
                    val path = Path().apply { moveTo(a.x, a.y); quadraticTo(control.x, control.y, b.x, b.y) }
                    val accent = moduleColor(diagram.components.firstOrNull { it.id == edge.from }?.type.orEmpty())
                    drawPath(path, accent.copy(alpha = 0.78f), style = Stroke(1.8.dp.toPx(), cap = StrokeCap.Round))
                    val vx = b.x - control.x
                    val vy = b.y - control.y
                    val tangentLength = kotlin.math.sqrt(vx * vx + vy * vy).coerceAtLeast(1f)
                    val tx = vx / tangentLength
                    val ty = vy / tangentLength
                    val baseX = b.x - tx * 8.dp.toPx()
                    val baseY = b.y - ty * 8.dp.toPx()
                    val wingX = -ty * 3.8.dp.toPx()
                    val wingY = tx * 3.8.dp.toPx()
                    val arrow = Path().apply {
                        moveTo(b.x, b.y)
                        lineTo(baseX + wingX, baseY + wingY)
                        lineTo(baseX - wingX, baseY - wingY)
                        close()
                    }
                    drawPath(arrow, accent)
                }
            }
            visibleConnections.forEach { edge ->
                val labelPoint = labelPositions[edge.id] ?: return@forEach
                Surface(
                    modifier = Modifier.offset(x = maxWidth * labelPoint.x - 34.dp, y = maxHeight * labelPoint.y - 11.dp),
                    shape = RoundedCornerShape(8.dp),
                    color = MaterialTheme.colorScheme.surface,
                    tonalElevation = 3.dp,
                ) {
                    Text(edge.label, modifier = Modifier.padding(horizontal = 6.dp, vertical = 3.dp), style = MaterialTheme.typography.labelSmall, fontSize = 9.sp, maxLines = 1, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            diagram.components.forEachIndexed { index, item ->
                val point = nodePositions[index]
                val accent = moduleColor(item.type)
                Card(
                    modifier = Modifier
                        .offset(x = maxWidth * point.x - 108.dp, y = maxHeight * point.y - 39.dp)
                        .width(216.dp)
                        .heightIn(min = 78.dp)
                        .clickable { selectedModule = if (selectedModule == item.id) null else item.id }
                        .border(
                            width = if (selectedModule == item.id) 2.dp else 0.dp,
                            color = if (selectedModule == item.id) MaterialTheme.colorScheme.primary else Color.Transparent,
                            shape = RoundedCornerShape(16.dp),
                        )
                        .semantics {
                            contentDescription = buildString {
                                append(item.label)
                                if (item.sublabel.isNotBlank()) append("，${item.sublabel}")
                            }
                        },
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(
                        containerColor = if (selectedModule == item.id) MaterialTheme.colorScheme.secondaryContainer
                        else MaterialTheme.colorScheme.surface,
                    ),
                    elevation = CardDefaults.cardElevation(defaultElevation = if (selectedModule == item.id) 7.dp else 4.dp),
                ) {
                    Row(Modifier.padding(horizontal = 13.dp, vertical = 11.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(11.dp)) {
                        Box(Modifier.size(11.dp).clip(CircleShape).background(accent))
                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(item.label, style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(item.sublabel, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(item.type.replaceFirstChar(Char::uppercase), style = MaterialTheme.typography.labelSmall, color = accent, maxLines = 1)
                        }
                    }
                }
            }
        }
        Spacer(Modifier.height(4.dp))
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center,
        ) {
            Text(
                if (selectedModule == null) "箭头表示导入方向 · 点选模块查看直接关系"
                else "${diagram.components.firstOrNull { it.id == selectedModule }?.label.orEmpty()} · ${visibleConnections.size} 条直接关系",
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            if (selectedModule != null) {
                androidx.compose.material3.TextButton(onClick = { selectedModule = null }) {
                    Text("显示全部")
                }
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
            text = "JSON 已保留，当前 Android 绘制器尚未实现此图表类型。",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        payloadKeys.forEach { key ->
            val count = root.optJSONArray(key)?.length()
            Text(
                text = if (count == null) key else "$key · $count",
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.onSurface,
            )
        }
    }
}

@Composable
internal fun DiagramSummary(title: String, detail: String) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(detail, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
    }
}

@Composable
private fun TagChip(label: String) {
    Surface(
        shape = RoundedCornerShape(50),
        color = MaterialTheme.colorScheme.secondaryContainer,
        contentColor = MaterialTheme.colorScheme.onSecondaryContainer,
    ) {
        Text(
            text = label,
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
            style = MaterialTheme.typography.labelLarge,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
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
            .background(MaterialTheme.colorScheme.surfaceContainerLow)
            .border(1.dp, accent.copy(alpha = 0.72f), shape)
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
                style = if (compact) MaterialTheme.typography.labelLarge else MaterialTheme.typography.bodyMedium,
                fontWeight = FontWeight.SemiBold,
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (detail.isNotBlank()) {
                Text(
                    text = detail,
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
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

private fun moduleColor(type: String): Color = when (type.lowercase()) {
    "frontend", "client", "ui", "presentation" -> Color(0xFF4267C8)
    "backend", "service", "domain", "api" -> Color(0xFF6750A4)
    "database", "store", "data" -> Color(0xFF128075)
    "cloud", "external" -> Color(0xFFB15C83)
    "security", "policy" -> Color(0xFFC84D66)
    else -> Color(0xFF65558F)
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
