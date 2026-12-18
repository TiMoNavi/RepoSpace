package com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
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
import com.example.codegraphvolumetric.p4c71ae29.visualization.driftState
import com.pico.spatial.ui.design.PicoTheme
import com.pico.spatial.ui.design.Text
import com.pico.spatial.ui.foundation.layout.zOffset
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
    val width: Float = 138f,
    val driftState: String = "none",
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
    val driftState: String = "none",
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
    val driftState: String = "none",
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
            id = it.optString("id"),
            lane = it.optString("lane"),
            col = it.optInt("col"),
            type = it.optString("type"),
            label = it.optString("label"),
            sublabel = it.optString("sublabel"),
            tag = it.optString("tag"),
            width = it.optDouble("width", 144.0).toFloat().coerceAtLeast(108f),
            driftState = it.driftState(),
        )
    },
    edges = root.objectArray("edges").map {
        WorkflowEdge(
            from = it.optString("from"),
            to = it.optString("to"),
            label = it.optString("label"),
            variant = it.optString("variant"),
            role = it.optString("role"),
            route = it.optString("route", "auto"),
            fromSide = it.optString("fromSide", "auto"),
            toSide = it.optString("toSide", "auto"),
            labelSegment = it.optInt("labelSegment", -1),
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
            id = it.optString("id"),
            type = it.optString("type"),
            label = it.optString("label"),
            sublabel = it.optString("sublabel"),
            tag = it.optString("tag"),
            stage = it.optInt("stage"),
            row = it.optInt("row"),
            driftState = it.driftState(),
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
            id = it.optString("id"),
            type = it.optString("type"),
            label = it.optString("label"),
            sublabel = it.optString("sublabel"),
            tag = it.optString("tag"),
            step = it.optString("step"),
            driftState = it.driftState(),
        )
    },
    transitions = root.objectArray("transitions").map {
        LifecycleTransition(it.optString("from"), it.optString("to"), it.optString("label"), it.optString("variant"))
    },
)

@Composable
internal fun WorkflowSpatialView(
    diagram: WorkflowDiagram,
    depthEnabled: Boolean,
    onInspectNode: (NodeInspection?) -> Unit,
    modifier: Modifier = Modifier,
) {
    var selectedId by remember(diagram.envelope.rawJson) { mutableStateOf<String?>(null) }
    val laneIndex = remember(diagram.lanes) { diagram.lanes.mapIndexed { index, lane -> lane.id to index }.toMap() }
    val maxCol = remember(diagram.nodes) { max(1, diagram.nodes.maxOfOrNull(WorkflowNode::col) ?: 1) }
    val laneCount = max(1, diagram.lanes.size)
    val phaseBand = 48.dp
    val laneLabelWidth = 148.dp
    val sideInset = 32.dp
    val bottomInset = 20.dp
    val cellWidth = 192.dp
    val laneHeight = 142.dp
    val stageWidth = laneLabelWidth + sideInset + cellWidth * (maxCol + 1)
    val stageHeight = phaseBand + bottomInset + laneHeight * laneCount
    val nodeWidth = minOf((diagram.nodes.maxOfOrNull(WorkflowNode::width) ?: 144f).dp, cellWidth - 20.dp)
    val nodeHeight = 74.dp

    val centers = remember(diagram.nodes, laneIndex) {
        diagram.nodes.associate { node ->
            node.id to Offset(
                x = (laneLabelWidth + cellWidth * (node.col + 0.5f)).value,
                y = (phaseBand + laneHeight * ((laneIndex[node.lane] ?: 0) + 0.5f)).value,
            )
        }
    }
    val links = remember(diagram.edges, centers) {
        diagram.edges.mapNotNull { edge ->
            val from = centers[edge.from] ?: return@mapNotNull null
            val to = centers[edge.to] ?: return@mapNotNull null
            val points = workflowRoute(
                edge, from, to, nodeWidth.value / 2f, nodeHeight.value / 2f,
                left = laneLabelWidth.value, right = stageWidth.value - 8f,
                top = phaseBand.value + 8f, bottom = stageHeight.value - 16f,
            )
            FlowLink(points, edge.label, edge.variant, labelAnchor(points, nodeHeight.value, edge.labelSegment), edge.width)
        }
    }

    Box(modifier.width(stageWidth).height(stageHeight)) {
        Canvas(
            modifier = Modifier
                .fillMaxSize()
                .zOffset { (if (depthEnabled) SpatialLayerZ.EdgeCanvas else 0.dp).toPx() },
        ) {
            diagram.phases.forEachIndexed { index, phase ->
                val left = laneLabelWidth.toPx() + cellWidth.toPx() * phase.fromCol
                val right = laneLabelWidth.toPx() + cellWidth.toPx() * (phase.toCol + 1)
                drawRoundRect(
                    color = if (phase.variant == "emphasis") FlowAccent.copy(alpha = 0.12f) else FlowLine.copy(alpha = 0.06f),
                    topLeft = Offset(left + 4.dp.toPx(), 2.dp.toPx()),
                    size = Size((right - left - 8.dp.toPx()).coerceAtLeast(0f), size.height - 4.dp.toPx()),
                    cornerRadius = CornerRadius(18.dp.toPx()),
                )
                if (index < diagram.phases.lastIndex) {
                    val sepX = laneLabelWidth.toPx() + cellWidth.toPx() * (phase.toCol + 1)
                    drawLine(FlowLine.copy(alpha = 0.25f), Offset(sepX, phaseBand.toPx()), Offset(sepX, size.height), 1.dp.toPx())
                }
            }
            diagram.lanes.forEachIndexed { index, _ ->
                val y = phaseBand.toPx() + laneHeight.toPx() * index
                drawLine(FlowLine.copy(alpha = 0.22f), Offset(laneLabelWidth.toPx(), y), Offset(size.width, y), 1.dp.toPx())
            }
            links.forEach { drawFlowLink(it) }
        }

        diagram.phases.forEach { phase ->
            val center = (phase.fromCol + phase.toCol + 1f) / 2f
            Text(
                text = phase.label,
                modifier = Modifier.offset(x = laneLabelWidth + cellWidth * center - 80.dp, y = 12.dp).width(160.dp),
                textAlign = TextAlign.Center,
                style = PicoTheme.typography.labelMedium,
                color = PicoTheme.colorScheme.labelSecondary,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        diagram.lanes.forEachIndexed { index, lane ->
            Text(
                text = lane.label,
                modifier = Modifier.offset(x = 8.dp, y = phaseBand + laneHeight * index + laneHeight / 2 - 14.dp).width(laneLabelWidth - 20.dp),
                style = PicoTheme.typography.labelLarge,
                fontWeight = FontWeight.Bold,
                color = if (lane.variant == "exception") PicoTheme.colorScheme.error else PicoTheme.colorScheme.labelPrimary,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
        }
        diagram.nodes.forEach { node ->
            val lane = laneIndex[node.lane] ?: 0
            val isSel = selectedId == node.id
            SpatialFlowCard(
                title = node.label,
                detail = node.sublabel.ifBlank { node.tag },
                accent = nodeAccent(node.type),
                driftState = node.driftState,
                selected = isSel,
                depthEnabled = depthEnabled,
                onClick = {
                    val next = if (isSel) null else node.id
                    selectedId = next
                    onInspectNode(
                        next?.let {
                            NodeInspection(
                                title = node.label,
                                subtitle = node.sublabel.ifBlank { "泳道步骤" },
                                badge = node.type.ifBlank { "STEP" }.uppercase(),
                                metrics = listOf(
                                    "泳道" to (diagram.lanes.firstOrNull { it.id == node.lane }?.label ?: node.lane),
                                    "列序号" to "Col ${node.col + 1}",
                                    "主路径" to if (node.id in diagram.mainPath) "是" else "分支",
                                ),
                            )
                        },
                    )
                },
                modifier = Modifier
                    .offset(
                        x = laneLabelWidth + cellWidth * (node.col + 0.5f) - nodeWidth / 2,
                        y = phaseBand + laneHeight * (lane + 0.5f) - nodeHeight / 2,
                    )
                    .width(nodeWidth)
                    .height(nodeHeight),
            )
        }
        FlowLabels(links, stageWidth, depthEnabled)
    }
}

@Composable
internal fun DataflowSpatialView(
    diagram: DataflowDiagram,
    depthEnabled: Boolean,
    onInspectNode: (NodeInspection?) -> Unit,
    modifier: Modifier = Modifier,
) {
    var selectedId by remember(diagram.envelope.rawJson) { mutableStateOf<String?>(null) }
    val maxRow = remember(diagram.nodes) { max(1, diagram.nodes.maxOfOrNull(DataflowNode::row) ?: 1) }
    val stageCount = max(1, diagram.stages.size)
    val cellWidth = 236.dp
    val headerHeight = 48.dp
    val rowHeight = 132.dp
    val stageWidth = cellWidth * stageCount
    val stageHeight = headerHeight + rowHeight * (maxRow + 1)
    val nodeWidth = 188.dp
    val nodeHeight = 68.dp

    val centers = remember(diagram.nodes) {
        diagram.nodes.associate { node ->
            node.id to Offset(
                x = (cellWidth * (node.stage.coerceIn(0, stageCount - 1) + 0.5f)).value,
                y = (headerHeight + rowHeight * (node.row + 0.5f)).value,
            )
        }
    }
    val links = remember(diagram.flows, centers) {
        diagram.flows.mapNotNull { flow ->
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
    }

    Box(modifier.width(stageWidth).height(stageHeight)) {
        Canvas(
            modifier = Modifier
                .fillMaxSize()
                .zOffset { (if (depthEnabled) SpatialLayerZ.EdgeCanvas else 0.dp).toPx() },
        ) {
            diagram.stages.forEachIndexed { index, _ ->
                val left = cellWidth.toPx() * index
                drawRoundRect(
                    color = if (index % 2 == 0) FlowLine.copy(alpha = 0.06f) else FlowAccent.copy(alpha = 0.08f),
                    topLeft = Offset(left + 4.dp.toPx(), 0f),
                    size = Size((cellWidth.toPx() - 8.dp.toPx()).coerceAtLeast(0f), size.height),
                    cornerRadius = CornerRadius(18.dp.toPx()),
                )
                if (index > 0) drawLine(FlowLine.copy(alpha = 0.24f), Offset(left, 0f), Offset(left, size.height), 1.dp.toPx())
            }
            links.forEach { drawFlowLink(it) }
        }
        diagram.stages.forEachIndexed { index, stage ->
            Text(
                text = stage.label,
                modifier = Modifier.offset(x = cellWidth * index + 12.dp, y = 12.dp).width(cellWidth - 24.dp),
                style = PicoTheme.typography.labelLarge,
                fontWeight = FontWeight.Bold,
                color = PicoTheme.colorScheme.labelPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        diagram.nodes.forEach { node ->
            val isSel = selectedId == node.id
            SpatialFlowCard(
                title = node.label,
                detail = node.sublabel.ifBlank { node.tag },
                accent = nodeAccent(node.type),
                driftState = node.driftState,
                selected = isSel,
                depthEnabled = depthEnabled,
                onClick = {
                    val next = if (isSel) null else node.id
                    selectedId = next
                    onInspectNode(
                        next?.let {
                            NodeInspection(
                                title = node.label,
                                subtitle = node.sublabel.ifBlank { node.tag },
                                badge = node.type.ifBlank { "DATA" }.uppercase(),
                                metrics = listOf(
                                    "阶段" to (diagram.stages.getOrNull(node.stage)?.label ?: "Stage ${node.stage}"),
                                    "流出数据流" to "${diagram.flows.count { it.from == node.id }} 条",
                                    "流入数据流" to "${diagram.flows.count { it.to == node.id }} 条",
                                ),
                            )
                        },
                    )
                },
                modifier = Modifier
                    .offset(
                        x = cellWidth * (node.stage.coerceIn(0, stageCount - 1) + 0.5f) - nodeWidth / 2,
                        y = headerHeight + rowHeight * (node.row + 0.5f) - nodeHeight / 2,
                    )
                    .width(nodeWidth)
                    .height(nodeHeight),
            )
        }
        FlowLabels(links, stageWidth, depthEnabled)
    }
}

@Composable
internal fun LifecycleSpatialView(
    diagram: LifecycleDiagram,
    depthEnabled: Boolean,
    onInspectNode: (NodeInspection?) -> Unit,
    modifier: Modifier = Modifier,
) {
    var selectedId by remember(diagram.envelope.rawJson) { mutableStateOf<String?>(null) }
    val stateById = remember(diagram.states) { diagram.states.associateBy(LifecycleState::id) }
    val mainIds = remember(diagram.mainPath, stateById) { diagram.mainPath.filter(stateById::containsKey).distinct() }
    val branchRows = remember(diagram.states, diagram.transitions, mainIds, stateById) {
        val adjacency = mutableMapOf<String, MutableSet<String>>()
        diagram.transitions.forEach { t ->
            if (t.from in stateById && t.to in stateById) {
                adjacency.getOrPut(t.from) { mutableSetOf() }.add(t.to)
                adjacency.getOrPut(t.to) { mutableSetOf() }.add(t.from)
            }
        }
        val depthById = mutableMapOf<String, Int>()
        val anchorById = mutableMapOf<String, Int>()
        val queue = mutableListOf<String>()
        mainIds.forEachIndexed { idx, id ->
            if (depthById.put(id, 0) == null) {
                anchorById[id] = idx
                queue += id
            }
        }
        var cursor = 0
        while (cursor < queue.size) {
            val cur = queue[cursor++]
            adjacency[cur].orEmpty().forEach { nb ->
                if (nb !in depthById) {
                    depthById[nb] = depthById.getValue(cur) + 1
                    anchorById[nb] = anchorById.getValue(cur)
                    queue += nb
                }
            }
        }
        val fallbackDepth = (depthById.values.maxOrNull() ?: 0) + 1
        val stateOrder = diagram.states.mapIndexed { idx, s -> s.id to idx }.toMap()
        diagram.states.asSequence()
            .filterNot { it.id in mainIds }
            .map { Triple(it.id, depthById[it.id] ?: fallbackDepth, anchorById[it.id] ?: Int.MAX_VALUE) }
            .groupBy { it.second }
            .toSortedMap()
            .mapValues { (_, row) ->
                row.sortedWith(compareBy<Triple<String, Int, Int>> { it.third }.thenBy { stateOrder[it.first] ?: Int.MAX_VALUE })
            }
    }
    val rowIndexByState = remember(mainIds, branchRows) {
        buildMap {
            mainIds.forEachIndexed { idx, id -> put(id, 0 to idx) }
            branchRows.values.forEachIndexed { rIdx, row ->
                row.forEachIndexed { idx, entry -> put(entry.first, (rIdx + 1) to idx) }
            }
        }
    }

    val widestRow = maxOf(1, mainIds.size, branchRows.values.maxOfOrNull { it.size } ?: 1)
    val branchCount = if (mainIds.isEmpty()) 0 else branchRows.size
    val topInset = 76.dp
    val bottomInset = 64.dp
    val stageWidth = 224.dp * widestRow
    val stageHeight = topInset + bottomInset + 160.dp * max(1, branchCount)
    val nodeWidth = 184.dp
    val nodeHeight = 68.dp
    val rowGap = (stageHeight - topInset - bottomInset) / max(1, branchCount)
    val mainY = if (branchCount > 0) topInset else stageHeight / 2

    val centers = remember(mainIds, branchRows, stageWidth, stageHeight) {
        buildMap<String, Offset> {
            mainIds.forEachIndexed { index, id ->
                put(id, Offset((stageWidth * ((index + 0.5f) / max(1, mainIds.size))).value, mainY.value))
            }
            branchRows.values.forEachIndexed { rIdx, row ->
                val y = if (mainIds.isEmpty()) mainY else mainY + rowGap * (rIdx + 1)
                row.forEachIndexed { index, entry ->
                    put(entry.first, Offset((stageWidth * ((index + 0.5f) / row.size)).value, y.value))
                }
            }
        }
    }
    val links = remember(diagram.transitions, centers) {
        diagram.transitions.mapNotNull { transition ->
            val from = centers[transition.from] ?: return@mapNotNull null
            val to = centers[transition.to] ?: return@mapNotNull null
            val fromRow = rowIndexByState[transition.from] ?: return@mapNotNull null
            val toRow = rowIndexByState[transition.to] ?: return@mapNotNull null
            val bidirectional = diagram.transitions.any { it.from == transition.to && it.to == transition.from }
            lifecycleLink(
                transition, from, to, nodeWidth.value, nodeHeight.value,
                adjacent = fromRow.first == toRow.first && abs(fromRow.second - toRow.second) == 1,
                bidirectional = bidirectional,
            )
        }
    }

    Box(modifier.width(stageWidth).height(stageHeight)) {
        Canvas(
            modifier = Modifier
                .fillMaxSize()
                .zOffset { (if (depthEnabled) SpatialLayerZ.EdgeCanvas else 0.dp).toPx() },
        ) {
            links.forEach { drawFlowLink(it) }
        }
        diagram.states.forEach { state ->
            val center = centers[state.id] ?: return@forEach
            val isSel = selectedId == state.id
            val accent = when (state.type) {
                "start" -> Color(0xFF5C9DFF)
                "active" -> Color(0xFF7C92FF)
                "waiting" -> Color(0xFFF5B84B)
                "decision" -> Color(0xFFB784FF)
                "success" -> Color(0xFF42D69C)
                "failure" -> FlowDanger
                else -> FlowLine
            }
            SpatialFlowCard(
                title = state.label,
                detail = state.sublabel.ifBlank { state.tag.ifBlank { state.step } },
                accent = accent,
                driftState = state.driftState,
                selected = isSel,
                depthEnabled = depthEnabled,
                onClick = {
                    val next = if (isSel) null else state.id
                    selectedId = next
                    onInspectNode(
                        next?.let {
                            NodeInspection(
                                title = state.label,
                                subtitle = state.sublabel.ifBlank { state.tag },
                                badge = state.type.ifBlank { "STATE" }.uppercase(),
                                metrics = listOf(
                                    "状态步骤" to state.step.ifBlank { "—" },
                                    "出向迁移" to "${diagram.transitions.count { it.from == state.id }} 条",
                                    "入向迁移" to "${diagram.transitions.count { it.to == state.id }} 条",
                                ),
                            )
                        },
                    )
                },
                modifier = Modifier
                    .offset(x = center.x.dp - nodeWidth / 2, y = center.y.dp - nodeHeight / 2)
                    .width(nodeWidth)
                    .height(nodeHeight),
            )
        }
        FlowLabels(links, stageWidth, depthEnabled)
    }
}

@Composable
private fun SpatialFlowCard(
    title: String,
    detail: String,
    accent: Color,
    selected: Boolean,
    depthEnabled: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    driftState: String = "none",
) {
    SpatialLayeredCard(
        selected = selected,
        depthEnabled = depthEnabled,
        accent = accent,
        driftState = driftState,
        shape = RoundedCornerShape(16.dp),
        onClick = onClick,
        modifier = modifier,
    ) {
        Row(
            modifier = Modifier.fillMaxSize().padding(horizontal = 12.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Spacer(Modifier.width(4.dp).height(34.dp).clip(RoundedCornerShape(3.dp)).background(accent))
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    text = title,
                    style = PicoTheme.typography.labelLarge,
                    color = PicoTheme.colorScheme.labelPrimary,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (detail.isNotBlank()) {
                    Text(
                        text = detail,
                        style = PicoTheme.typography.labelSmall,
                        color = PicoTheme.colorScheme.labelSecondary,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
}

private data class FlowLink(
    val points: List<Offset>,
    val label: String,
    val variant: String,
    val labelCenter: Offset,
    val width: Float? = null,
)

@Composable
private fun FlowLabels(links: List<FlowLink>, canvasWidth: Dp, depthEnabled: Boolean) {
    val labelWidth = 124.dp
    links.filter { it.label.isNotBlank() }.forEach { link ->
        val center = link.labelCenter
        val x = (center.x.dp - labelWidth / 2).coerceIn(0.dp, canvasWidth - labelWidth)
        SpatialLayeredCard(
            baseZ = SpatialLayerZ.EdgeBadge,
            depthEnabled = depthEnabled,
            shape = RoundedCornerShape(8.dp),
            modifier = Modifier.offset(x, center.y.dp - 13.dp),
        ) {
            Text(
                text = link.label,
                modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                style = PicoTheme.typography.labelSmall,
                color = if (link.variant == "security") PicoTheme.colorScheme.error else PicoTheme.colorScheme.labelSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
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
        val inset = Offset(dx * width / 4f, dy * height / 2f)
        val shift = Offset(dy * separation, 0f)
        val lane = center.y - dx * separation * 1.5f
        points = elbow(from + inset + shift, to - inset + shift, viaY = lane)
        label = if (dx == 0f && bidirectional) center + Offset(dy * 42f, dy * 18f) else Offset(center.x, lane)
    }
    return FlowLink(points, edge.label, edge.variant, label)
}

private fun labelAnchor(points: List<Offset>, height: Float, segment: Int = -1): Offset {
    if (segment in 0 until points.lastIndex) return (points[segment] + points[segment + 1]) / 2f
    val center = (points.first() + points.last()) / 2f
    if (points.size == 4) return (points[1] + points[2]) / 2f
    return if (points.first().y == points.last().y) center - Offset(0f, height / 2f + 16f) else center
}

private fun elbow(from: Offset, to: Offset, viaX: Float? = null, viaY: Float = 0f): List<Offset> =
    if (viaX != null) {
        if (from.y == to.y && from != to) listOf(from, to) else listOf(from, Offset(viaX, from.y), Offset(viaX, to.y), to)
    } else {
        if (from.x == to.x && from != to) listOf(from, to) else listOf(from, Offset(from.x, viaY), Offset(to.x, viaY), to)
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
            return elbow(port(from, edge.fromSide, side), port(to, edge.toSide, side), viaX = if (side == "right") right else left)
        }
        "bottom-channel", "up-channel" -> {
            val side = if (edge.route == "bottom-channel") "bottom" else "top"
            return elbow(port(from, edge.fromSide, side), port(to, edge.toSide, side), viaY = if (side == "bottom") bottom else top)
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
    "database" -> Color(0xFF6DA6FF)
    "cloud", "external" -> Color(0xFF4CD3DF)
    "frontend" -> Color(0xFFF382A5)
    "messagebus" -> Color(0xFFF4B752)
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
        else -> Color(0xFF99A9C4)
    }
    val width = link.width ?: if (link.variant == "emphasis") 2.4f else 1.7f
    // Luminous outer glow halo under every workflow/dataflow/lifecycle link
    drawPath(
        path = path,
        color = color.copy(alpha = if (link.variant == "security") 0.42f else 0.26f),
        style = Stroke(
            width = width * density * 3.8f,
            cap = StrokeCap.Round,
        ),
    )
    drawPath(
        path = path,
        color = color,
        style = Stroke(
            width = width * density,
            cap = StrokeCap.Round,
            pathEffect = if (link.variant == "dashed") PathEffect.dashPathEffect(floatArrayOf(6.dp.toPx(), 4.dp.toPx())) else null,
        ),
    )
    val dist = (end - previous).getDistance().coerceAtLeast(0.001f)
    val unit = (end - previous) / dist
    val tip = end * density
    val base = tip - unit * 8.dp.toPx()
    val wing = Offset(-unit.y, unit.x) * 4.dp.toPx()
    val arrow = Path().apply {
        moveTo(tip.x, tip.y)
        lineTo(base.x + wing.x, base.y + wing.y)
        lineTo(base.x - wing.x, base.y - wing.y)
        close()
    }
    drawPath(arrow, color)
}

private val FlowAccent = Color(0xFF9F8CFF)
private val FlowLine = Color(0xFF8D9CB8)
private val FlowDanger = Color(0xFFFF6888)

private fun JSONObject.objectArray(key: String): List<JSONObject> = buildList {
    val array = optJSONArray(key) ?: return@buildList
    for (index in 0 until array.length()) array.optJSONObject(index)?.let(::add)
}

private fun JSONArray?.stringValues(): List<String> = buildList {
    if (this@stringValues == null) return@buildList
    for (index in 0 until length()) optString(index).takeIf(String::isNotBlank)?.let(::add)
}
