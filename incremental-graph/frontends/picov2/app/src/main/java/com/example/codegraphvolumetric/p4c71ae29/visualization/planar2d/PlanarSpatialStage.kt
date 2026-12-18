package com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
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
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.pico.spatial.ui.design.PicoTheme
import com.pico.spatial.ui.design.Button
import com.pico.spatial.ui.design.ButtonDefaults
import com.pico.spatial.ui.design.Text
import com.pico.spatial.ui.foundation.layout.zOffset
import org.json.JSONObject
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

data class NodeInspection(
    val title: String,
    val subtitle: String,
    val badge: String,
    val metrics: List<Pair<String, String>>,
    val explanation: String = "",
)

@Composable
fun PlanarDiagramSpatialStage(
    diagram: PlanarDiagram,
    depthEnabled: Boolean,
    onInspectNode: (NodeInspection?) -> Unit,
    modifier: Modifier = Modifier,
    highlightedModules: Set<String> = emptySet(),
    newlyAddedKeys: Set<String> = emptySet(),
    onDeferDrift: (String) -> Unit = {},
) {
    when (diagram) {
        is ArchitectureDiagram -> ArchitectureSpatialGraph(diagram, depthEnabled, onInspectNode, modifier, highlightedModules, newlyAddedKeys, onDeferDrift)
        is WorkflowDiagram -> WorkflowSpatialView(diagram, depthEnabled, onInspectNode, modifier)
        is DataflowDiagram -> DataflowSpatialView(diagram, depthEnabled, onInspectNode, modifier)
        is LifecycleDiagram -> LifecycleSpatialView(diagram, depthEnabled, onInspectNode, modifier)
        is SequenceDiagram -> SequenceSpatialView(diagram, depthEnabled, onInspectNode, modifier, highlightedModules, newlyAddedKeys)
        is TreeDiagram -> TreeSpatialView(diagram, depthEnabled, onInspectNode, modifier, highlightedModules, newlyAddedKeys)
        is ErdDiagram -> ErdSpatialView(diagram, depthEnabled, onInspectNode, modifier)
        is ClassDiagram -> ClassSpatialView(diagram, depthEnabled, onInspectNode, modifier)
        is TimelineDiagram -> TimelineSpatialView(diagram, depthEnabled, onInspectNode, modifier)
        is WaterfallDiagram -> WaterfallSpatialView(diagram, depthEnabled, onInspectNode, modifier)
        is DependencyCycleDiagram -> DependencyCycleSpatialView(diagram, depthEnabled, onInspectNode, modifier)
        is DependencyAtlasDiagram -> DependencyAtlasSpatialView(diagram, depthEnabled, onInspectNode, modifier, onDeferDrift)
        is DependencyAtlas3DDiagram -> OpaqueSpatialView(OpaqueDiagram(diagram.envelope), depthEnabled, modifier)
        is GalaxyNebulaDiagram -> OpaqueSpatialView(OpaqueDiagram(diagram.envelope), depthEnabled, modifier)
        is CelesketchDiagram -> CelesketchSpatialPlanarView(diagram, depthEnabled, onInspectNode, modifier)
        is OpaqueDiagram -> OpaqueSpatialView(diagram, depthEnabled, modifier)
    }
}

@Composable
private fun ArchitectureSpatialGraph(
    diagram: ArchitectureDiagram,
    depthEnabled: Boolean,
    onInspectNode: (NodeInspection?) -> Unit,
    modifier: Modifier = Modifier,
    highlightedModules: Set<String> = emptySet(),
    newlyAddedKeys: Set<String> = emptySet(),
    onDeferDrift: (String) -> Unit = {},
) {
    var selectedModule by remember(diagram.envelope.rawJson) { mutableStateOf<String?>(null) }
    val stageWidth = 1280.dp
    val stageHeight = 760.dp
    val nodePositions = remember(diagram.components) {
        diagram.components.mapIndexed { index, _ -> architecturePosition(index, diagram.components.size) }
    }
    val positionsById = remember(diagram.components, nodePositions) {
        diagram.components.mapIndexed { index, item -> item.id to nodePositions[index] }.toMap()
    }
    val connectedIds = remember(selectedModule, diagram.connections) {
        if (selectedModule == null) emptySet()
        else buildSet {
            add(selectedModule!!)
            diagram.connections.forEach { edge ->
                if (edge.from == selectedModule) add(edge.to)
                if (edge.to == selectedModule) add(edge.from)
            }
        }
    }
    val visibleConnections = remember(diagram.connections, selectedModule) {
        if (selectedModule == null) diagram.connections
        else diagram.connections.filter { it.from == selectedModule || it.to == selectedModule }
    }
    val edgeTransition = rememberInfiniteTransition(label = "archEdgeGlow")
    val flowPhase by edgeTransition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 1900, easing = LinearEasing),
            repeatMode = RepeatMode.Restart,
        ),
        label = "archFlowPhase",
    )
    val redPulse by edgeTransition.animateFloat(
        initialValue = 0.55f,
        targetValue = 1.0f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 700),
            repeatMode = RepeatMode.Reverse,
        ),
        label = "archRedPulse",
    )

    Box(modifier = modifier.width(stageWidth).height(stageHeight)) {
        // Layer 1 (Z = 4dp): Curved dependency edge canvas
        Canvas(
            modifier = Modifier
                .fillMaxSize()
                .zOffset { (if (depthEnabled) SpatialLayerZ.EdgeCanvas else 0.dp).toPx() },
        ) {
            diagram.connections.forEachIndexed { index, edge ->
                val startRel = positionsById[edge.from] ?: return@forEachIndexed
                val endRel = positionsById[edge.to] ?: return@forEachIndexed
                val isRelated = selectedModule == null || edge.from == selectedModule || edge.to == selectedModule
                val source = diagram.components.firstOrNull { it.id == edge.from }
                val target = diagram.components.firstOrNull { it.id == edge.to }
                val driftState = combinedDriftState(edge.driftState, source?.driftState.orEmpty(), target?.driftState.orEmpty())
                val drift = driftDisplayColor(driftState)
                val isDrifted = driftState != "none"
                val accent = if (isDrifted) drift
                else diagramPalette[index % diagramPalette.size]
                val isHighlighted = source?.moduleIds.orEmpty().any(highlightedModules::contains) || target?.moduleIds.orEmpty().any(highlightedModules::contains)
                val edgeColor = if (isHighlighted) Color.White else accent
                val alpha = if (isHighlighted) 1f else if (isRelated) (if (selectedModule != null) 0.92f else 0.58f) else 0.10f
                val start = Offset(size.width * startRel.x, size.height * startRel.y)
                val end = Offset(size.width * endRel.x, size.height * endRel.y)
                val dx = end.x - start.x
                val dy = end.y - start.y
                val dist = sqrt(dx * dx + dy * dy).coerceAtLeast(1f)
                val nx = -dy / dist
                val ny = dx / dist
                val curveOffset = ((index % 3) - 1) * 32.dp.toPx() + 20.dp.toPx()
                val ctrl = Offset((start.x + end.x) * 0.5f + nx * curveOffset, (start.y + end.y) * 0.5f + ny * curveOffset)

                val path = Path().apply {
                    moveTo(start.x, start.y)
                    quadraticTo(ctrl.x, ctrl.y, end.x, end.y)
                }
                val glowAlpha = if (isDrifted) (0.38f * redPulse) else (alpha * 0.32f)
                val glowWidth = if (isDrifted) 14.dp.toPx() else 8.dp.toPx()
                // Soft luminous outer glow halo along the connection
                drawPath(
                    path = path,
                    color = edgeColor.copy(alpha = glowAlpha),
                    style = Stroke(width = glowWidth),
                )
                drawPath(
                    path = path,
                    color = edgeColor.copy(alpha = if (isDrifted) (0.78f + 0.22f * redPulse) else alpha),
                    style = Stroke(width = if (isDrifted || isHighlighted) 4.2.dp.toPx() else if (isRelated && selectedModule != null) 3.dp.toPx() else 2.2.dp.toPx()),
                )

                // Animated luminous energy pulse traveling along the quadratic Bezier curve
                if (isRelated) {
                    val ptT = (flowPhase + (index * 0.17f)) % 1f
                    val inv = 1f - ptT
                    val px = inv * inv * start.x + 2f * inv * ptT * ctrl.x + ptT * ptT * end.x
                    val py = inv * inv * start.y + 2f * inv * ptT * ctrl.y + ptT * ptT * end.y
                    val pulseCenter = Offset(px, py)
                    drawCircle(
                        color = edgeColor.copy(alpha = if (isDrifted) 0.58f * redPulse else 0.42f),
                        radius = if (isDrifted) 11.dp.toPx() else 7.5.dp.toPx(),
                        center = pulseCenter,
                    )
                    drawCircle(
                        color = Color.White.copy(alpha = if (isDrifted) 0.96f else 0.85f),
                        radius = if (isDrifted) 4.2.dp.toPx() else 3.0.dp.toPx(),
                        center = pulseCenter,
                    )
                }

                // Arrowhead near target card edge
                val t = 0.82f
                val qx = (1 - t) * (1 - t) * start.x + 2 * (1 - t) * t * ctrl.x + t * t * end.x
                val qy = (1 - t) * (1 - t) * start.y + 2 * (1 - t) * t * ctrl.y + t * t * end.y
                val tx = 2 * (1 - t) * (ctrl.x - start.x) + 2 * t * (end.x - ctrl.x)
                val ty = 2 * (1 - t) * (ctrl.y - start.y) + 2 * t * (end.y - ctrl.y)
                val tLen = sqrt(tx * tx + ty * ty).coerceAtLeast(1f)
                val ux = tx / tLen
                val uy = ty / tLen
                val arrowLen = 9.dp.toPx()
                val arrowWing = 5.dp.toPx()
                val base = Offset(qx - ux * arrowLen, qy - uy * arrowLen)
                val arrow = Path().apply {
                    moveTo(qx, qy)
                    lineTo(base.x - uy * arrowWing, base.y + ux * arrowWing)
                    lineTo(base.x + uy * arrowWing, base.y - ux * arrowWing)
                    close()
                }
                drawPath(arrow, edgeColor.copy(alpha = alpha))
            }
        }

        // Layer 2 (Z = 20dp): Floating edge relation badges
        visibleConnections.forEachIndexed { index, edge ->
            if (edge.label.isNotBlank()) {
                val s = positionsById[edge.from] ?: return@forEachIndexed
                val e = positionsById[edge.to] ?: return@forEachIndexed
                val midX = stageWidth * ((s.x + e.x) * 0.5f)
                val midY = stageHeight * ((s.y + e.y) * 0.5f)
                SpatialLayeredCard(
                    baseZ = SpatialLayerZ.EdgeBadge,
                    depthEnabled = depthEnabled,
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.offset(x = midX - 48.dp, y = midY - 14.dp),
                ) {
                    Text(
                        text = edge.label,
                        style = PicoTheme.typography.labelSmall,
                        color = PicoTheme.colorScheme.labelSecondary,
                        maxLines = 1,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                    )
                }
            }
        }

        // Layer 3 (Z = 14dp base -> 30dp spring lift when selected): Interactive module cards
        diagram.components.forEachIndexed { index, item ->
            val point = nodePositions[index]
            val drift = driftDisplayColor(item.driftState)
            val isDrifted = drift.alpha > 0f
            val highlighted = item.id in highlightedModules || item.label in highlightedModules || item.path in highlightedModules || item.moduleIds.any(highlightedModules::contains)
            val isNew = item.id in newlyAddedKeys || item.label in newlyAddedKeys
            val accent = if (isDrifted) drift else moduleAccentColor(item.type)
            val isSelected = selectedModule == item.id
            val isDimmed = selectedModule != null && item.id !in connectedIds
            val cardWidth = 264.dp

            androidx.compose.runtime.key(item.id) {
                SpatialLayeredCard(
                    selected = isSelected,
                    dimmed = isDimmed,
                    depthEnabled = depthEnabled,
                    accent = accent,
                    driftState = item.driftState,
                    highlighted = highlighted,
                    newlyAdded = isNew,
                    shape = RoundedCornerShape(18.dp),
                    onClick = {
                        val next = if (selectedModule == item.id) null else item.id
                        selectedModule = next
                        if (next == null) {
                            onInspectNode(null)
                        } else {
                            val outEdges = diagram.connections.filter { it.from == item.id }
                            val inEdges = diagram.connections.filter { it.to == item.id }
                            onInspectNode(
                                NodeInspection(
                                    title = item.label,
                                    subtitle = item.sublabel,
                                    badge = item.type.uppercase(),
                                    explanation = item.explanation,
                                    metrics = listOf(
                                        "组件 ID" to item.id,
                                        "主动调用 / 依赖" to "${outEdges.size} 条",
                                        "被调用 / 入边" to "${inEdges.size} 条",
                                        "关联边标签" to (outEdges + inEdges).map(ArchitectureConnection::label).filter(String::isNotBlank).distinct().joinToString(" · ").ifBlank { "无" },
                                    ),
                                ),
                            )
                        }
                    },
                    modifier = Modifier
                        .offset(x = stageWidth * point.x - cardWidth / 2, y = stageHeight * point.y - 52.dp)
                        .width(cardWidth)
                        .heightIn(min = 96.dp)
                        .semantics {
                            contentDescription = "${item.label}，${item.explanation.ifBlank { item.sublabel }}"
                        },
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Box(Modifier.size(12.dp).clip(CircleShape).background(accent))
                        Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            Text(
                                text = item.label,
                                style = PicoTheme.typography.titleSmall,
                                color = PicoTheme.colorScheme.labelPrimary,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            val driftLine = item.driftReasons.firstOrNull().orEmpty()
                            if (driftLine.isNotBlank()) {
                                Text(
                                    text = driftLine,
                                    style = PicoTheme.typography.labelMedium,
                                    color = if (item.driftState == "red") Color(0xFFFF7A8A) else Color(0xFFFFB0BA),
                                    fontWeight = FontWeight.Bold,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                            val moduleDigest = item.explanation.ifBlank { item.sublabel }
                            if (moduleDigest.isNotBlank()) {
                                Text(
                                    text = moduleDigest,
                                    style = PicoTheme.typography.labelSmall,
                                    color = PicoTheme.colorScheme.labelSecondary,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    text = if (item.explanation.isNotBlank()) "AI 解读 · ${item.type.uppercase()}" else item.type.uppercase(),
                                    style = PicoTheme.typography.labelSmall,
                                    color = accent,
                                    fontWeight = FontWeight.SemiBold,
                                    maxLines = 1,
                                )
                                if (item.driftState == "red" && item.driftIds.isNotEmpty()) {
                                    Button(
                                        onClick = { onDeferDrift(item.driftIds.first()) },
                                        size = ButtonDefaults.Small,
                                    ) { Text("暂缓") }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun OpaqueSpatialView(
    diagram: OpaqueDiagram,
    depthEnabled: Boolean,
    modifier: Modifier = Modifier,
) {
    val root = remember(diagram.envelope.rawJson) { JSONObject(diagram.envelope.rawJson) }
    val keys = remember(root) {
        root.keys().asSequence().filterNot { it in setOf("schema_version", "diagram_type", "meta", "layout") }.toList()
    }
    SpatialLayeredCard(
        depthEnabled = depthEnabled,
        modifier = modifier.width(520.dp),
    ) {
        Column(Modifier.padding(24.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(diagram.envelope.title, style = PicoTheme.typography.titleMedium, fontWeight = FontWeight.Bold, color = PicoTheme.colorScheme.labelPrimary)
            Text("类型 ${diagram.envelope.diagramType} · Schema v${diagram.envelope.schemaVersion}", style = PicoTheme.typography.labelMedium, color = PicoTheme.colorScheme.labelSecondary)
            Spacer(Modifier.height(4.dp))
            keys.forEach { key ->
                val count = root.optJSONArray(key)?.length()
                Text(
                    text = if (count == null) key else "$key · $count 项",
                    style = PicoTheme.typography.bodyMedium,
                    color = PicoTheme.colorScheme.labelPrimary,
                )
            }
        }
    }
}

internal fun architecturePosition(index: Int, count: Int): Offset {
    val fiveNodeLayout = listOf(
        Offset(0.50f, 0.18f),
        Offset(0.18f, 0.46f),
        Offset(0.82f, 0.46f),
        Offset(0.28f, 0.80f),
        Offset(0.72f, 0.80f),
    )
    if (count == fiveNodeLayout.size) return fiveNodeLayout[index]
    val angle = (index.toFloat() / count.coerceAtLeast(1)) * (2f * Math.PI.toFloat()) - Math.PI.toFloat() / 2f
    return Offset(0.5f + 0.36f * cos(angle), 0.5f + 0.36f * sin(angle))
}

internal fun moduleAccentColor(type: String): Color = when (type.lowercase()) {
    "frontend", "client", "ui", "presentation" -> Color(0xFF6A9CFF)
    "backend", "service", "domain", "api" -> Color(0xFFA98BFF)
    "database", "store", "data" -> Color(0xFF42D6B8)
    "cloud", "external" -> Color(0xFFF38BB6)
    "security", "policy" -> Color(0xFFFF6B8B)
    else -> Color(0xFF8CA4FF)
}

internal val diagramPalette = listOf(
    Color(0xFFA98BFF),
    Color(0xFF58D5FF),
    Color(0xFF42D6B8),
    Color(0xFFFF7A9E),
)
