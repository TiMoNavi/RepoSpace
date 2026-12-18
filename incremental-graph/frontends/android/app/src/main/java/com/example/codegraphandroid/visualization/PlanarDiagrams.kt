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
            is DependencyCycleDiagram -> DependencyCycleGraphView(diagram, contentModifier)
            is ArchitectureDiagram -> FunctionalArchitectureView(diagram, contentModifier)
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
