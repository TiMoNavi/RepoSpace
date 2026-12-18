package com.example.codegraphandroid.visualization

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.BoxWithConstraintsScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.sign

data class WorkflowLane(val id: String, val label: String, val variant: String)
data class WorkflowPhase(val label: String, val fromCol: Int, val toCol: Int, val variant: String)
data class WorkflowNode(
    val id: String,
    val lane: String,
    val col: Int,
    val type: String,
    val label: String,
    val sublabel: String,
    val tag: String,
    val width: Float = 132f,
)
data class WorkflowEdge(
    val from: String,
    val to: String,
    val label: String,
    val variant: String,
    val role: String,
    val route: String = "auto",
    val fromSide: String = "auto",
    val toSide: String = "auto",
    val labelSegment: Int = -1,
    val width: Float? = null,
)
data class WorkflowDiagram(
    override val envelope: DiagramEnvelope,
    val lanes: List<WorkflowLane>,
    val phases: List<WorkflowPhase>,
    val nodes: List<WorkflowNode>,
    val edges: List<WorkflowEdge>,
    val mainPath: List<String>,
) : PlanarDiagram

data class DataflowStage(val label: String)
data class DataflowNode(
    val id: String,
    val type: String,
    val label: String,
    val sublabel: String,
    val tag: String,
    val stage: Int,
    val row: Int,
)
data class DataflowFlow(val from: String, val to: String, val label: String, val variant: String)
data class DataflowDiagram(
    override val envelope: DiagramEnvelope,
    val stages: List<DataflowStage>,
    val nodes: List<DataflowNode>,
    val flows: List<DataflowFlow>,
) : PlanarDiagram

data class LifecycleState(
    val id: String,
    val type: String,
    val label: String,
    val sublabel: String,
    val tag: String,
    val step: String,
)
data class LifecycleTransition(val from: String, val to: String, val label: String, val variant: String)
data class LifecycleDiagram(
    override val envelope: DiagramEnvelope,
    val mainPath: List<String>,
    val states: List<LifecycleState>,
    val transitions: List<LifecycleTransition>,
) : PlanarDiagram

fun decodeWorkflow(root: JSONObject, envelope: DiagramEnvelope) = WorkflowDiagram(
    envelope = envelope,
    lanes = root.objectArray("lanes").map { WorkflowLane(it.optString("id"), it.optString("label"), it.optString("variant")) },
    phases = root.objectArray("phases").map {
        WorkflowPhase(it.optString("label"), it.optInt("fromCol"), it.optInt("toCol"), it.optString("variant"))
    },
    nodes = root.objectArray("nodes").map {
        WorkflowNode(
            id = it.optString("id"), lane = it.optString("lane"), col = it.optInt("col"),
            type = it.optString("type"), label = it.optString("label"),
            sublabel = it.optString("sublabel"), tag = it.optString("tag"),
            width = it.optDouble("width", 132.0).toFloat().coerceAtLeast(96f),
        )
    },
    edges = root.objectArray("edges").map {
        WorkflowEdge(
            from = it.optString("from"), to = it.optString("to"), label = it.optString("label"),
            variant = it.optString("variant"), role = it.optString("role"),
            route = it.optString("route", "auto"), fromSide = it.optString("fromSide", "auto"),
            toSide = it.optString("toSide", "auto"), labelSegment = it.optInt("labelSegment", -1),
            width = it.optDouble("width").toFloat().takeIf { w -> w.isFinite() && w > 0f },
        )
    },
    mainPath = root.optJSONArray("mainPath").stringValues(),
)

fun decodeDataflow(root: JSONObject, envelope: DiagramEnvelope) = DataflowDiagram(
    envelope = envelope,
    stages = root.objectArray("stages").map { DataflowStage(it.optString("label")) },
    nodes = root.objectArray("nodes").map {
        DataflowNode(
            id = it.optString("id"), type = it.optString("type"), label = it.optString("label"),
            sublabel = it.optString("sublabel"), tag = it.optString("tag"),
            stage = it.optInt("stage"), row = it.optInt("row"),
        )
    },
    flows = root.objectArray("flows").map {
        DataflowFlow(it.optString("from"), it.optString("to"), it.optString("label"), it.optString("variant"))
    },
)

fun decodeLifecycle(root: JSONObject, envelope: DiagramEnvelope) = LifecycleDiagram(
    envelope = envelope,
    mainPath = root.optJSONArray("mainPath").stringValues(),
    states = root.objectArray("states").map {
        LifecycleState(
            id = it.optString("id"), type = it.optString("type"), label = it.optString("label"),
            sublabel = it.optString("sublabel"), tag = it.optString("tag"), step = it.optString("step"),
        )
    },
    transitions = root.objectArray("transitions").map {
        LifecycleTransition(it.optString("from"), it.optString("to"), it.optString("label"), it.optString("variant"))
    },
)

// Preserve a readable node size when a larger diagram exceeds the tablet viewport.
@Composable
private fun FlowViewport(
    minimumWidth: Dp,
    minimumHeight: Dp,
    content: @Composable BoxWithConstraintsScope.() -> Unit,
) {
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val canvasWidth = maxOf(maxWidth, minimumWidth)
        val canvasHeight = maxOf(maxHeight, minimumHeight)
        Box(Modifier.fillMaxSize().horizontalScroll(rememberScrollState()).verticalScroll(rememberScrollState())) {
            BoxWithConstraints(Modifier.width(canvasWidth).height(canvasHeight), content = content)
        }
    }
}

@Composable
fun WorkflowDiagramView(diagram: WorkflowDiagram, modifier: Modifier = Modifier) {
    val laneIndex = remember(diagram.lanes) { diagram.lanes.mapIndexed { index, lane -> lane.id to index }.toMap() }
    val maxCol = remember(diagram.nodes) { max(1, diagram.nodes.maxOfOrNull(WorkflowNode::col) ?: 1) }
    Column(modifier.padding(horizontal = 22.dp, vertical = 12.dp)) {
        FlowHeader(diagram.envelope.title, "${diagram.lanes.size} 个泳道 · ${diagram.nodes.size} 个步骤 · ${diagram.edges.size} 条连线")
        Spacer(Modifier.height(10.dp))
        val phaseBand = 42.dp
        val laneLabelWidth = 126.dp
        val sideInset = 24.dp
        val bottomInset = 12.dp
        val laneCount = max(1, diagram.lanes.size)
        FlowViewport(
            minimumWidth = laneLabelWidth + sideInset + 134.dp * (maxCol + 1),
            minimumHeight = phaseBand + bottomInset + 132.dp * laneCount,
        ) {
            val cellWidth = (maxWidth - laneLabelWidth - sideInset) / (maxCol + 1)
            val nodeWidth = minOf((diagram.nodes.maxOfOrNull(WorkflowNode::width) ?: 132f).dp, cellWidth - 16.dp)
            val nodeHeight = 68.dp
            val laneHeight = (maxHeight - phaseBand - bottomInset) / laneCount
            val centers = diagram.nodes.associate { node ->
                node.id to Offset(
                    x = (laneLabelWidth + cellWidth * (node.col + 0.5f)).value,
                    y = (phaseBand + laneHeight * ((laneIndex[node.lane] ?: 0) + 0.5f)).value,
                )
            }
            val links = diagram.edges.mapNotNull { edge ->
                val from = centers[edge.from] ?: return@mapNotNull null
                val to = centers[edge.to] ?: return@mapNotNull null
                val points = workflowRoute(edge, from, to, nodeWidth.value / 2f, nodeHeight.value / 2f,
                    left = laneLabelWidth.value, right = maxWidth.value - 5f,
                    top = phaseBand.value + 8f, bottom = maxHeight.value - 15f)
                FlowLink(points, edge.label, edge.variant, labelAnchor(points, nodeHeight.value, edge.labelSegment), edge.width)
            }
            Canvas(Modifier.fillMaxSize()) {
                diagram.phases.forEachIndexed { index, phase ->
                    val left = laneLabelWidth.toPx() + cellWidth.toPx() * phase.fromCol
                    val right = laneLabelWidth.toPx() + cellWidth.toPx() * (phase.toCol + 1)
                    drawRoundRect(
                        color = if (phase.variant == "emphasis") FlowAccent.copy(alpha = 0.075f) else FlowLine.copy(alpha = 0.045f),
                        topLeft = Offset(left + 3.dp.toPx(), 1.dp.toPx()),
                        size = androidx.compose.ui.geometry.Size((right - left - 6.dp.toPx()).coerceAtLeast(0f), size.height - 2.dp.toPx()),
                        cornerRadius = androidx.compose.ui.geometry.CornerRadius(16.dp.toPx()),
                    )
                    if (index < diagram.phases.lastIndex) {
                        val separatorX = laneLabelWidth.toPx() + cellWidth.toPx() * (phase.toCol + 1)
                        drawLine(FlowLine.copy(alpha = 0.24f), Offset(separatorX, phaseBand.toPx()), Offset(separatorX, size.height), 1.dp.toPx())
                    }
                }
                diagram.lanes.forEachIndexed { index, _ ->
                    val y = phaseBand.toPx() + laneHeight.toPx() * index
                    drawLine(FlowLine.copy(alpha = 0.24f), Offset(laneLabelWidth.toPx(), y), Offset(size.width, y), 1.dp.toPx())
                }
                links.forEach { drawFlowLink(it) }
            }
            diagram.phases.forEach { phase ->
                val center = (phase.fromCol + phase.toCol + 1f) / 2f
                Text(
                    phase.label,
                    modifier = Modifier.offset(x = laneLabelWidth + cellWidth * center - 70.dp, y = 8.dp).width(140.dp),
                    textAlign = TextAlign.Center,
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            diagram.lanes.forEachIndexed { index, lane ->
                Text(
                    lane.label,
                    modifier = Modifier.offset(x = 0.dp, y = phaseBand + laneHeight * index + laneHeight / 2 - 12.dp).width(laneLabelWidth - 12.dp),
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = if (lane.variant == "exception") FlowDanger else MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            diagram.nodes.forEach { node ->
                val lane = laneIndex[node.lane] ?: 0
                FlowCard(
                    title = node.label,
                    detail = node.sublabel.ifBlank { node.tag },
                    accent = nodeAccent(node.type),
                    compact = true,
                    modifier = Modifier
                        .offset(
                            x = laneLabelWidth + cellWidth * (node.col + 0.5f) - nodeWidth / 2,
                            y = phaseBand + laneHeight * (lane + 0.5f) - nodeHeight / 2,
                        )
                        .width(nodeWidth).height(nodeHeight),
                )
            }
            FlowLabels(links, maxWidth)
        }
    }
}

@Composable
fun DataflowDiagramView(diagram: DataflowDiagram, modifier: Modifier = Modifier) {
    val maxRow = remember(diagram.nodes) { max(1, diagram.nodes.maxOfOrNull(DataflowNode::row) ?: 1) }
    val stageCount = max(1, diagram.stages.size)
    Column(modifier.padding(horizontal = 22.dp, vertical = 12.dp)) {
        FlowHeader(diagram.envelope.title, "${diagram.stages.size} 个阶段 · ${diagram.nodes.size} 个节点 · ${diagram.flows.size} 条数据流")
        Spacer(Modifier.height(12.dp))
        FlowViewport(188.dp * stageCount, 42.dp + 116.dp * (maxRow + 1)) {
            val headerHeight = 42.dp
            val nodeHeight = 60.dp
            val cellWidth = maxWidth / stageCount
            val rowHeight = (maxHeight - headerHeight) / (maxRow + 1)
            val nodeWidth = minOf(184.dp, cellWidth * 0.74f)
            val centers = diagram.nodes.associate { node ->
                node.id to Offset(
                    x = (cellWidth * (node.stage.coerceIn(0, stageCount - 1) + 0.5f)).value,
                    y = (headerHeight + rowHeight * (node.row + 0.5f)).value,
                )
            }
            val links = diagram.flows.mapNotNull { flow ->
                val from = centers[flow.from] ?: return@mapNotNull null
                val to = centers[flow.to] ?: return@mapNotNull null
                val points = if (from.x == to.x) {
                    val inset = Offset(0f, sign(to.y - from.y) * nodeHeight.value / 2f)
                    listOf(from + inset, to - inset)
                } else {
                    val inset = Offset(sign(to.x - from.x) * nodeWidth.value / 2f, 0f)
                    elbow(from + inset, to - inset, viaX = (from.x + to.x) / 2f)
                }
                FlowLink(points, flow.label, flow.variant, labelAnchor(points, nodeHeight.value))
            }
            Canvas(Modifier.fillMaxSize()) {
                diagram.stages.forEachIndexed { index, _ ->
                    val left = cellWidth.toPx() * index
                    drawRoundRect(
                        color = if (index % 2 == 0) FlowLine.copy(alpha = 0.045f) else FlowAccent.copy(alpha = 0.045f),
                        topLeft = Offset(left + 3.dp.toPx(), 0f),
                        size = androidx.compose.ui.geometry.Size((cellWidth.toPx() - 6.dp.toPx()).coerceAtLeast(0f), size.height),
                        cornerRadius = androidx.compose.ui.geometry.CornerRadius(16.dp.toPx()),
                    )
                    if (index > 0) drawLine(FlowLine.copy(alpha = 0.22f), Offset(left, 0f), Offset(left, size.height), 1.dp.toPx())
                }
                links.forEach { drawFlowLink(it) }
            }
            diagram.stages.forEachIndexed { index, stage ->
                Text(
                    stage.label,
                    modifier = Modifier.offset(x = cellWidth * index + 10.dp, y = 8.dp).width(cellWidth - 20.dp),
                    style = MaterialTheme.typography.labelLarge,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            diagram.nodes.forEach { node ->
                FlowCard(
                    title = node.label,
                    detail = node.sublabel.ifBlank { node.tag },
                    accent = nodeAccent(node.type),
                    modifier = Modifier
                        .offset(
                            x = cellWidth * (node.stage.coerceIn(0, stageCount - 1) + 0.5f) - nodeWidth / 2,
                            y = headerHeight + rowHeight * (node.row + 0.5f) - nodeHeight / 2,
                        )
                        .width(nodeWidth).height(nodeHeight),
                )
            }
            FlowLabels(links, maxWidth)
        }
    }
}

@Composable
fun LifecycleDiagramView(diagram: LifecycleDiagram, modifier: Modifier = Modifier) {
    val stateById = remember(diagram.states) { diagram.states.associateBy(LifecycleState::id) }
    val mainIds = remember(diagram.mainPath, stateById) {
        diagram.mainPath.filter(stateById::containsKey).distinct()
    }
    val branchRows = remember(diagram.states, diagram.transitions, mainIds, stateById) {
        val adjacency = mutableMapOf<String, MutableSet<String>>()
        diagram.transitions.forEach { transition ->
            if (transition.from in stateById && transition.to in stateById) {
                adjacency.getOrPut(transition.from) { mutableSetOf() }.add(transition.to)
                adjacency.getOrPut(transition.to) { mutableSetOf() }.add(transition.from)
            }
        }

        val depthById = mutableMapOf<String, Int>()
        val anchorById = mutableMapOf<String, Int>()
        val queue = mutableListOf<String>()
        mainIds.forEachIndexed { index, id ->
            if (depthById.put(id, 0) == null) {
                anchorById[id] = index
                queue += id
            }
        }
        var cursor = 0
        while (cursor < queue.size) {
            val current = queue[cursor++]
            (adjacency[current] ?: emptySet()).forEach { neighbor ->
                if (neighbor !in depthById) {
                    depthById[neighbor] = depthById.getValue(current) + 1
                    anchorById[neighbor] = anchorById.getValue(current)
                    queue += neighbor
                }
            }
        }

        val fallbackDepth = (depthById.values.maxOrNull() ?: 0) + 1
        val stateOrder = diagram.states.mapIndexed { index, state -> state.id to index }.toMap()
        diagram.states.asSequence()
            .filterNot { it.id in mainIds }
            .map { state ->
                Triple(
                    state.id,
                    depthById[state.id] ?: fallbackDepth,
                    anchorById[state.id] ?: Int.MAX_VALUE,
                )
            }
            .groupBy { it.second }
            .toSortedMap()
            .mapValues { (_, row) ->
                row.sortedWith(
                    compareBy<Triple<String, Int, Int>> { it.third }
                        .thenBy { stateOrder[it.first] ?: Int.MAX_VALUE }
                )
            }
    }
    val rowIndexByState = remember(mainIds, branchRows) {
        buildMap {
            mainIds.forEachIndexed { index, id -> put(id, 0 to index) }
            branchRows.values.forEachIndexed { rowIndex, row ->
                row.forEachIndexed { index, entry -> put(entry.first, (rowIndex + 1) to index) }
            }
        }
    }

    Column(modifier.padding(horizontal = 22.dp, vertical = 12.dp)) {
        FlowHeader(diagram.envelope.title, "${diagram.states.size} 个状态 · ${diagram.transitions.size} 条状态转移")
        Spacer(Modifier.height(12.dp))
        val widestRow = maxOf(1, mainIds.size, branchRows.values.maxOfOrNull { it.size } ?: 1)
        val topInset = 66.dp
        val bottomInset = 48.dp
        val branchCount = if (mainIds.isEmpty()) 0 else branchRows.size
        FlowViewport(188.dp * widestRow, topInset + bottomInset + 142.dp * branchCount) {
            val nodeWidth = minOf(176.dp, maxWidth / widestRow * 0.82f)
            val nodeHeight = 60.dp
            val rowGap = (maxHeight - topInset - bottomInset) / maxOf(1, branchCount)
            val mainY = if (branchCount > 0) topInset else maxHeight / 2
            val centers = buildMap<String, Offset> {
                mainIds.forEachIndexed { index, id ->
                    put(
                        id,
                        Offset(
                            x = (maxWidth * ((index + 0.5f) / maxOf(1, mainIds.size))).value,
                            y = mainY.value,
                        ),
                    )
                }
                branchRows.values.forEachIndexed { rowIndex, row ->
                    val y = if (mainIds.isEmpty()) mainY else mainY + rowGap * (rowIndex + 1)
                    row.forEachIndexed { index, entry ->
                        put(
                            entry.first,
                            Offset(
                                x = (maxWidth * ((index + 0.5f) / row.size)).value,
                                y = y.value,
                            ),
                        )
                    }
                }
            }

            val links = diagram.transitions.mapNotNull { transition ->
                val from = centers[transition.from] ?: return@mapNotNull null
                val to = centers[transition.to] ?: return@mapNotNull null
                val fromRow = rowIndexByState[transition.from] ?: return@mapNotNull null
                val toRow = rowIndexByState[transition.to] ?: return@mapNotNull null
                val bidirectional = diagram.transitions.any {
                    it.from == transition.to && it.to == transition.from
                }
                lifecycleLink(transition, from, to, nodeWidth.value, nodeHeight.value,
                    adjacent = fromRow.first == toRow.first && abs(fromRow.second - toRow.second) == 1,
                    bidirectional = bidirectional)
            }
            Canvas(Modifier.fillMaxSize()) { links.forEach { drawFlowLink(it) } }
            diagram.states.forEach { state ->
                val center = centers[state.id] ?: return@forEach
                LifecycleCard(
                    state,
                    Modifier.offset(
                        x = center.x.dp - nodeWidth / 2,
                        y = center.y.dp - nodeHeight / 2,
                    ).width(nodeWidth).height(nodeHeight),
                )
            }
            FlowLabels(links, maxWidth)
        }
    }
}

private fun lifecycleLink(
    edge: LifecycleTransition,
    from: Offset,
    to: Offset,
    width: Float,
    height: Float,
    adjacent: Boolean,
    bidirectional: Boolean,
): FlowLink {
    val dx = sign(to.x - from.x)
    val dy = sign(to.y - from.y)
    val separation = if (bidirectional) 12f else 0f
    val center = (from + to) / 2f
    val points: List<Offset>
    val label: Offset
    if (adjacent) {
        val shift = Offset(0f, dx * separation)
        val inset = Offset(dx * width / 2f, 0f)
        points = listOf(from + inset + shift, to - inset + shift)
        label = center + Offset(0f, (if (bidirectional) -dx else -1f) * (height / 2f + 16f))
    } else if (dy == 0f) {
        val inset = Offset(0f, -height / 2f)
        val lane = from.y - height / 2f - 18f - dx * separation
        points = elbow(from + inset, to + inset, viaY = lane)
        label = Offset(center.x, lane)
    } else {
        // A diagonal pair enters the sides of each bottom/top edge. This keeps the
        // central ports free for straight vertical transitions to another state.
        val inset = Offset(dx * width / 4f, dy * height / 2f)
        val shift = Offset(dy * separation, 0f)
        val lane = center.y - dx * separation * 1.5f
        points = elbow(from + inset + shift, to - inset + shift, viaY = lane)
        label = if (dx == 0f && bidirectional) {
            center + Offset(dy * 42f, dy * 18f)
        } else {
            Offset(center.x, lane)
        }
    }
    return FlowLink(points, edge.label, edge.variant, label)
}

@Composable
private fun LifecycleCard(state: LifecycleState, modifier: Modifier = Modifier) {
    val accent = when (state.type) {
        "start" -> Color(0xFF4F7AC8)
        "active" -> Color(0xFF5572C5)
        "waiting" -> Color(0xFFC08B32)
        "decision" -> Color(0xFF8755B8)
        "success" -> Color(0xFF3B8B68)
        "failure" -> FlowDanger
        else -> FlowLine
    }
    FlowCard(state.label, state.sublabel.ifBlank { state.tag.ifBlank { state.step } }, accent, modifier)
}

@Composable
private fun FlowCard(
    title: String,
    detail: String,
    accent: Color,
    modifier: Modifier = Modifier,
    compact: Boolean = false,
) {
    Surface(
        modifier = modifier.border(1.dp, accent.copy(alpha = 0.58f), RoundedCornerShape(16.dp)),
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
        contentColor = MaterialTheme.colorScheme.onSurface,
        tonalElevation = 1.dp,
    ) {
        Row(
            modifier = Modifier.padding(horizontal = if (compact) 7.dp else 12.dp, vertical = if (compact) 6.dp else 9.dp),
            horizontalArrangement = Arrangement.spacedBy(if (compact) 8.dp else 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Spacer(Modifier.width(4.dp).height(32.dp).clip(RoundedCornerShape(3.dp)).background(accent))
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    title,
                    style = MaterialTheme.typography.labelLarge.copy(fontSize = if (compact) 12.sp else MaterialTheme.typography.labelLarge.fontSize),
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (detail.isNotBlank()) Text(
                    detail,
                    style = if (compact) MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp, lineHeight = 14.sp)
                        else MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = if (compact) 2 else 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

@Composable
private fun FlowHeader(title: String, detail: String) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(
            title,
            modifier = Modifier.weight(1f),
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.Bold,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Text(
            detail,
            modifier = Modifier.weight(1f),
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            textAlign = TextAlign.End,
        )
    }
}

// Routes use dp throughout. The canvas and labels both derive from these same points.
private data class FlowLink(
    val points: List<Offset>,
    val label: String,
    val variant: String,
    val labelCenter: Offset,
    val width: Float? = null,
)

@Composable
private fun FlowLabels(links: List<FlowLink>, canvasWidth: Dp) {
    val labelWidth = 116.dp
    links.filter { it.label.isNotBlank() }.forEach { link ->
        val center = link.labelCenter
        val x = (center.x.dp - labelWidth / 2).coerceIn(0.dp, canvasWidth - labelWidth)
        Box(
            modifier = Modifier.offset(x, center.y.dp - 12.dp).width(labelWidth).height(24.dp),
            contentAlignment = Alignment.Center,
        ) {
            Surface(shape = RoundedCornerShape(7.dp), color = MaterialTheme.colorScheme.surface) {
                Text(
                    link.label,
                    modifier = Modifier.padding(horizontal = 6.dp, vertical = 3.dp),
                    style = MaterialTheme.typography.labelSmall,
                    color = if (link.variant == "security") Color(0xFFA03753) else MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

private fun labelAnchor(points: List<Offset>, height: Float, segment: Int = -1): Offset {
    if (segment in 0 until points.lastIndex) return (points[segment] + points[segment + 1]) / 2f
    val center = (points.first() + points.last()) / 2f
    if (points.size == 4) return (points[1] + points[2]) / 2f
    return if (points.first().y == points.last().y) center - Offset(0f, height / 2f + 16f) else center
}

private fun elbow(from: Offset, to: Offset, viaX: Float? = null, viaY: Float = 0f): List<Offset> =
    if (viaX != null) {
        if (from.y == to.y && from != to) listOf(from, to)
        else listOf(from, Offset(viaX, from.y), Offset(viaX, to.y), to)
    } else {
        if (from.x == to.x && from != to) listOf(from, to)
        else listOf(from, Offset(from.x, viaY), Offset(to.x, viaY), to)
    }

private fun workflowRoute(
    edge: WorkflowEdge,
    from: Offset,
    to: Offset,
    halfWidth: Float,
    halfHeight: Float,
    left: Float,
    right: Float,
    top: Float,
    bottom: Float,
): List<Offset> {
    fun port(center: Offset, side: String, fallback: String) = when (if (side == "auto") fallback else side) {
        "left" -> center - Offset(halfWidth, 0f)
        "right" -> center + Offset(halfWidth, 0f)
        "top" -> center - Offset(0f, halfHeight)
        else -> center + Offset(0f, halfHeight)
    }
    when (edge.route) {
        "outside-right", "return-left" -> {
            val side = if (edge.route == "outside-right") "right" else "left"
            return elbow(port(from, edge.fromSide, side), port(to, edge.toSide, side),
                viaX = if (side == "right") right else left)
        }
        "bottom-channel", "up-channel" -> {
            val side = if (edge.route == "bottom-channel") "bottom" else "top"
            return elbow(port(from, edge.fromSide, side), port(to, edge.toSide, side),
                viaY = if (side == "bottom") bottom else top)
        }
    }
    val vertical = from.y != to.y || edge.route == "drop"
    val forward = if (vertical) to.y > from.y else to.x > from.x
    val startSide = if (vertical) (if (forward) "bottom" else "top") else (if (forward) "right" else "left")
    val endSide = if (vertical) (if (forward) "top" else "bottom") else (if (forward) "left" else "right")
    val start = port(from, edge.fromSide, startSide)
    val end = port(to, edge.toSide, endSide)
    return when {
        edge.route == "straight" -> listOf(start, end)
        vertical -> elbow(start, end, viaY = (start.y + end.y) / 2f)
        else -> elbow(start, end, viaX = (start.x + end.x) / 2f)
    }
}

private fun nodeAccent(type: String) = when (type) {
    "security" -> FlowDanger
    "database" -> Color(0xFF597EAF)
    "cloud", "external" -> Color(0xFF4A9AA6)
    "frontend" -> Color(0xFFBC6685)
    "messagebus" -> Color(0xFFC28A39)
    else -> FlowAccent
}

private fun DrawScope.drawFlowLink(link: FlowLink) {
    val points = link.points
    val end = points.last()
    val previous = points.lastOrNull { it != end } ?: return
    val path = Path().apply {
        moveTo(points.first().x * density, points.first().y * density)
        points.drop(1).forEach { lineTo(it.x * density, it.y * density) }
    }
    val color = when (link.variant) {
        "security" -> FlowDanger
        "emphasis" -> FlowAccent
        else -> Color(0xFF778399)
    }
    val width = link.width ?: if (link.variant == "emphasis") 2f else 1.5f
    drawPath(
        path = path,
        color = color,
        style = Stroke(
            width = width * density,
            cap = StrokeCap.Round,
            pathEffect = if (link.variant == "dashed") PathEffect.dashPathEffect(floatArrayOf(6.dp.toPx(), 4.dp.toPx())) else null,
        ),
    )
    val unit = (end - previous) / (end - previous).getDistance()
    val tip = end * density
    val base = tip - unit * 7.dp.toPx()
    val wing = Offset(-unit.y, unit.x) * 3.5.dp.toPx()
    val arrow = Path().apply {
        moveTo(tip.x, tip.y)
        lineTo(base.x + wing.x, base.y + wing.y)
        lineTo(base.x - wing.x, base.y - wing.y)
        close()
    }
    drawPath(arrow, color)
}

private val FlowAccent = Color(0xFF62558F)
private val FlowLine = Color(0xFF8390A3)
private val FlowDanger = Color(0xFFCE5572)

private fun JSONObject.objectArray(key: String): List<JSONObject> =
    optJSONArray(key).objectValues()

private fun JSONArray?.objectValues(): List<JSONObject> = buildList {
    if (this@objectValues == null) return@buildList
    for (index in 0 until length()) optJSONObject(index)?.let(::add)
}

private fun JSONArray?.stringValues(): List<String> = buildList {
    if (this@stringValues == null) return@buildList
    for (index in 0 until length()) optString(index).takeIf(String::isNotBlank)?.let(::add)
}
