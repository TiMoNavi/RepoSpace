package com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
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
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.pico.spatial.ui.design.PicoTheme
import com.pico.spatial.ui.design.Text
import com.pico.spatial.ui.foundation.layout.zOffset

private enum class MessageStyle(val legend: String, val color: Color, val dashed: Boolean = false) {
    Call("调用", Color(0xFF7D9BFF)),
    Emphasis("重点调用", Color(0xFFC4B0FF)),
    Return("返回", Color(0xFF42D6B8), true),
    Security("安全检查", Color(0xFFFF6B8B)),
    Dashed("虚线消息", Color(0xFF94A3B8), true),
}

private fun SequenceMessage.style() = when (variant) {
    "return", "response" -> MessageStyle.Return
    "security", "error", "warning" -> MessageStyle.Security
    "emphasis" -> MessageStyle.Emphasis
    "dashed" -> MessageStyle.Dashed
    else -> MessageStyle.Call
}

@Composable
internal fun SequenceSpatialView(
    diagram: SequenceDiagram,
    depthEnabled: Boolean,
    onInspectNode: (NodeInspection?) -> Unit,
    modifier: Modifier = Modifier,
    highlightedKeys: Set<String> = emptySet(),
    newlyAddedKeys: Set<String> = emptySet(),
) {
    val actors = diagram.participants
    if (actors.isEmpty()) return
    var selectedActorId by remember(diagram.envelope.rawJson) { mutableStateOf<String?>(null) }
    val index = remember(actors) { actors.mapIndexed { i, actor -> actor.id to i }.toMap() }
    val messages = remember(diagram.messages) { diagram.messages.sortedBy { it.y } }

    val cell = 216.dp
    val head = 72.dp
    val row = 62.dp
    val stageWidth = cell * actors.size
    val stageHeight = head + row * messages.size.coerceAtLeast(1) + 48.dp
    fun pos(i: Int) = cell * (i + 0.5f)
    fun baseline(i: Int) = head + row * (i + 0.82f)

    val lifelineColor = PicoTheme.colorScheme.labelTertiary.copy(alpha = 0.45f)

    Box(modifier.size(stageWidth, stageHeight)) {
        // Layer 1 (Z = 4dp): Lifelines & message arrows
        Canvas(
            modifier = Modifier
                .fillMaxSize()
                .zOffset { (if (depthEnabled) SpatialLayerZ.EdgeCanvas else 0.dp).toPx() },
        ) {
            val dash = PathEffect.dashPathEffect(floatArrayOf(5.dp.toPx(), 5.dp.toPx()))
            actors.indices.forEach { i ->
                val x = pos(i).toPx()
                val end = Offset(x, size.height - 10.dp.toPx())
                drawLine(lifelineColor, Offset(x, head.toPx()), end, 1.4.dp.toPx(), pathEffect = dash)
                drawCircle(lifelineColor, 3.5.dp.toPx(), end)
            }
            messages.forEachIndexed { i, message ->
                val from = index[message.from] ?: return@forEachIndexed
                val to = index[message.to] ?: return@forEachIndexed
                val style = message.style()
                val highlighted = selectedActorId == null || message.from == selectedActorId || message.to == selectedActorId
                drawMessage(
                    fromX = pos(from).toPx(),
                    toX = pos(to).toPx(),
                    y = baseline(i).toPx(),
                    style = style,
                    color = style.color.copy(alpha = if (highlighted) 0.92f else 0.16f),
                )
            }
        }

        // Layer 3 (Z = 14dp -> 30dp): Participant header cards
        actors.forEachIndexed { i, actor ->
            val accent = moduleAccentColor(actor.type)
            val isSelected = selectedActorId == actor.id
            val actorDrift = actor.driftState
            val isHighlighted = actor.id in highlightedKeys || actor.label in highlightedKeys || actor.sublabel in highlightedKeys || actor.path in highlightedKeys
            val isNew = actor.id in newlyAddedKeys || actor.label in newlyAddedKeys
            androidx.compose.runtime.key(actor.id) {
                SpatialLayeredCard(
                    selected = isSelected,
                    dimmed = selectedActorId != null && !isSelected,
                    depthEnabled = depthEnabled,
                    accent = accent,
                    driftState = actorDrift,
                    highlighted = isHighlighted,
                    newlyAdded = isNew,
                    shape = RoundedCornerShape(14.dp),
                    onClick = {
                        val next = if (isSelected) null else actor.id
                        selectedActorId = next
                        onInspectNode(
                            next?.let {
                                val sent = messages.count { it.from == actor.id }
                                val recv = messages.count { it.to == actor.id }
                                NodeInspection(
                                    title = actor.label,
                                    subtitle = actor.sublabel.ifBlank { "时序参与者" },
                                    badge = actor.type.ifBlank { "ACTOR" }.uppercase(),
                                    explanation = actor.explanation,
                                    metrics = listOf(
                                        "发送消息" to "$sent 条",
                                        "接收消息" to "$recv 条",
                                        "列位置" to "#${i + 1} / ${actors.size}",
                                    ),
                                )
                            },
                        )
                    },
                    modifier = Modifier
                        .offset(x = cell * i + 10.dp, y = 0.dp)
                        .size(cell - 20.dp, head),
            ) {
                Column(
                    modifier = Modifier.fillMaxSize().padding(horizontal = 10.dp, vertical = 8.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(3.dp, Alignment.CenterVertically),
                ) {
                    Text(
                        text = actor.label,
                        style = PicoTheme.typography.labelLarge,
                        color = PicoTheme.colorScheme.labelPrimary,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    if (actor.sublabel.isNotBlank()) {
                        Text(
                            text = actor.sublabel,
                            style = PicoTheme.typography.labelSmall,
                            color = PicoTheme.colorScheme.labelSecondary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                }
            }
        }

        // Layer 2 (Z = 20dp): Floating message step pills
        messages.forEachIndexed { i, message ->
            val from = index[message.from] ?: return@forEachIndexed
            val to = index[message.to] ?: return@forEachIndexed
            val style = message.style()
            val highlighted = selectedActorId == null || message.from == selectedActorId || message.to == selectedActorId
            val mid = (pos(from) + pos(to)) / 2
            val half = minOf(mid, stageWidth - mid)
            Box(
                modifier = Modifier
                    .offset(x = mid - half, y = baseline(i) - 34.dp)
                    .size(half * 2, 28.dp),
                contentAlignment = Alignment.Center,
            ) {
                SpatialLayeredCard(
                    baseZ = SpatialLayerZ.EdgeBadge,
                    dimmed = !highlighted,
                    depthEnabled = depthEnabled,
                    accent = style.color,
                    shape = RoundedCornerShape(9.dp),
                    modifier = Modifier.clearAndSetSemantics {
                        contentDescription = "第${i + 1}步，${actors[from].label} 到 ${actors[to].label}，${style.legend}，${message.label}"
                    },
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Text(
                            text = (i + 1).toString().padStart(2, '0'),
                            style = PicoTheme.typography.labelSmall,
                            color = style.color,
                            fontWeight = FontWeight.Bold,
                        )
                        Text(
                            text = message.label,
                            style = PicoTheme.typography.labelMedium,
                            color = PicoTheme.colorScheme.labelPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
        }
    }
}

private fun DrawScope.drawMessage(fromX: Float, toX: Float, y: Float, style: MessageStyle, color: Color) {
    val thickness = if (style == MessageStyle.Emphasis) 2.6.dp.toPx() else 1.8.dp.toPx()
    val effect = if (style.dashed) PathEffect.dashPathEffect(floatArrayOf(6.dp.toPx(), 4.dp.toPx())) else null
    val self = fromX == toX
    val dir = if (self) (if (fromX > center.x) 1f else -1f) else if (toX > fromX) 1f else -1f
    val endY = if (self) y + 14.dp.toPx() else y
    val line = Path().apply {
        moveTo(fromX, y)
        if (self) {
            val loopX = fromX - dir * 36.dp.toPx()
            lineTo(loopX, y)
            lineTo(loopX, endY)
        }
        lineTo(toX - dir * 2.dp.toPx(), endY)
    }
    drawPath(line, color.copy(alpha = 0.28f), style = Stroke(width = thickness * 3.6f))
    drawPath(line, color, style = Stroke(width = thickness, pathEffect = effect))
    val backX = toX - dir * 9.dp.toPx()
    val arrow = Path().apply {
        moveTo(backX, endY - 4.5.dp.toPx())
        lineTo(toX, endY)
        lineTo(backX, endY + 4.5.dp.toPx())
        if (!style.dashed) close()
    }
    if (style.dashed) drawPath(arrow, color, style = Stroke(width = thickness))
    else drawPath(arrow, color)
}

// ---------------- Tree Hierarchy Spatial View ----------------

private val treeAccent = Color(0xFF7F8CFF)
private val treeLine = Color(0xFF8B98B8)
private val treeColumnGap = 18.dp
private val treeCardGap = 10.dp
private val treeTopInset = 12.dp

private data class PlacedTreeNode(
    val node: TreeNode,
    val x: Dp,
    val y: Dp,
    val width: Dp,
    val height: Dp,
    val depth: Int,
    val hiddenCount: Int,
)

private data class TreeLayout(
    val root: PlacedTreeNode,
    val placedNodes: List<PlacedTreeNode>,
    val columnX: List<Dp>,
    val columnWidth: Dp,
    val busY: Dp,
    val contentWidth: Dp,
    val contentHeight: Dp,
)

@Composable
internal fun TreeSpatialView(
    diagram: TreeDiagram,
    depthEnabled: Boolean,
    onInspectNode: (NodeInspection?) -> Unit,
    modifier: Modifier = Modifier,
    highlightedKeys: Set<String> = emptySet(),
    newlyAddedKeys: Set<String> = emptySet(),
) {
    val childrenById: Map<String, List<TreeNode>> = remember(diagram.nodes) {
        diagram.nodes.filter { it.parent != null }.groupBy { node -> node.parent.orEmpty() }
    }
    val treeRoot = remember(diagram.nodes) {
        diagram.nodes.firstOrNull { it.parent == null } ?: diagram.nodes.firstOrNull()
    } ?: return

    var collapsedIds by remember(diagram.nodes) {
        mutableStateOf(diagram.nodes.filter { it.collapsed }.mapTo(mutableSetOf()) { it.id })
    }
    var selectedNodeId by remember(diagram.nodes) { mutableStateOf<String?>(null) }

    val layout = remember(diagram.nodes, collapsedIds, treeRoot) {
        makeTreeLayout(
            root = treeRoot,
            childrenById = childrenById,
            collapsedIds = collapsedIds,
            availableWidth = 1360.dp,
        )
    }

    Box(modifier.width(layout.contentWidth).height(layout.contentHeight)) {
        Canvas(
            modifier = Modifier
                .fillMaxSize()
                .zOffset { (if (depthEnabled) SpatialLayerZ.EdgeCanvas else 0.dp).toPx() },
        ) {
            drawRepositoryTree(layout, childrenById, collapsedIds, treeRoot.id)
        }

        val rootBranch = childrenById[layout.root.node.id].orEmpty().isNotEmpty()
        SpatialTreeNodeCard(
            placed = layout.root,
            branch = rootBranch,
            expanded = layout.root.node.id !in collapsedIds,
            root = true,
            selected = selectedNodeId == layout.root.node.id,
            depthEnabled = depthEnabled,
            onClick = {
                selectedNodeId = layout.root.node.id
                if (rootBranch) {
                    collapsedIds = collapsedIds.toMutableSet().apply {
                        if (!add(layout.root.node.id)) remove(layout.root.node.id)
                    }
                }
                onInspectNode(
                    NodeInspection(
                        title = layout.root.node.label,
                        subtitle = layout.root.node.sublabel.ifBlank { "仓库根节点" },
                        badge = "ROOT",
                        metrics = listOf(
                            "直接子项" to "${childrenById[layout.root.node.id].orEmpty().size} 项",
                            "总节点数" to "${diagram.nodes.size} 项",
                        ),
                    ),
                )
            },
        )

        layout.placedNodes.forEach { placed ->
            val hasChildren = !childrenById[placed.node.id].isNullOrEmpty()
            val node = placed.node
            val isHighlighted = node.id in highlightedKeys || node.label in highlightedKeys || node.sublabel in highlightedKeys || node.path in highlightedKeys
            val isNew = node.id in newlyAddedKeys || node.label in newlyAddedKeys || node.sublabel in newlyAddedKeys
            androidx.compose.runtime.key(node.id) {
                SpatialTreeNodeCard(
                    placed = placed,
                    branch = hasChildren,
                    expanded = placed.node.id !in collapsedIds,
                    root = false,
                    selected = selectedNodeId == placed.node.id,
                    depthEnabled = depthEnabled,
                    highlighted = isHighlighted,
                    newlyAdded = isNew,
                    onClick = {
                        selectedNodeId = if (selectedNodeId == placed.node.id && !hasChildren) null else placed.node.id
                        if (hasChildren) {
                            collapsedIds = collapsedIds.toMutableSet().apply {
                                if (!add(placed.node.id)) remove(placed.node.id)
                            }
                        }
                        onInspectNode(
                            NodeInspection(
                                title = placed.node.label,
                                subtitle = placed.node.sublabel.ifBlank { if (hasChildren) "目录分支" else "代码文件" },
                                badge = if (hasChildren) "DIR · L${placed.depth}" else "FILE · L${placed.depth}",
                                explanation = placed.node.explanation,
                                metrics = listOf(
                                    "层级深度" to "Level ${placed.depth}",
                                    "子项数量" to "${childrenById[placed.node.id].orEmpty().size} 项",
                                    "父节点" to (placed.node.parent ?: "—"),
                                ),
                            ),
                        )
                    },
                )
            }
        }
    }
}

@Composable
private fun SpatialTreeNodeCard(
    placed: PlacedTreeNode,
    branch: Boolean,
    expanded: Boolean,
    root: Boolean,
    selected: Boolean,
    depthEnabled: Boolean,
    onClick: () -> Unit,
    highlighted: Boolean = false,
    newlyAdded: Boolean = false,
) {
    val node = placed.node
    val shape = RoundedCornerShape(if (root) 18.dp else 13.dp)
    val accent = if (root) Color(0xFFA98BFF) else if (branch) treeAccent else Color(0xFF58D5FF)
    // Subtle Z-step by tree depth so deeper leaves step nicely in space
    val depthTierZ = SpatialLayerZ.BaseCard + (placed.depth.coerceAtMost(4) * 2).dp

    val nodeDrift = node.driftState
    SpatialLayeredCard(
        baseZ = depthTierZ,
        selected = selected,
        depthEnabled = depthEnabled,
        accent = accent,
        driftState = nodeDrift,
        highlighted = highlighted,
        newlyAdded = newlyAdded,
        shape = shape,
        onClick = onClick,
        modifier = Modifier
            .offset(x = placed.x, y = placed.y)
            .width(placed.width)
            .height(placed.height)
            .semantics(mergeDescendants = true) {
                contentDescription = buildString {
                    append(node.label)
                    if (node.sublabel.isNotBlank()) append("，${node.sublabel}")
                    if (branch) append(if (expanded) "，已展开" else "，已折叠，隐藏 ${placed.hiddenCount} 项")
                }
                role = Role.Button
                if (branch) stateDescription = if (expanded) "已展开" else "已折叠"
            },
    ) {
        Row(
            modifier = Modifier.fillMaxSize().padding(horizontal = if (root) 16.dp else 11.dp, vertical = if (root) 10.dp else 7.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Box(Modifier.size(if (root) 11.dp else 8.dp).background(accent, RoundedCornerShape(50)))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    text = node.label,
                    style = if (root) PicoTheme.typography.titleSmall else PicoTheme.typography.bodyMedium,
                    fontWeight = if (root || branch) FontWeight.Bold else FontWeight.Medium,
                    color = PicoTheme.colorScheme.labelPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (node.sublabel.isNotBlank()) {
                    Text(
                        text = node.sublabel,
                        style = PicoTheme.typography.labelSmall,
                        color = PicoTheme.colorScheme.labelSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            if (branch) {
                Box(
                    modifier = Modifier
                        .size(if (root) 28.dp else 24.dp)
                        .background(accent.copy(alpha = 0.18f), RoundedCornerShape(8.dp)),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = if (expanded) "−" else "+",
                        color = accent,
                        fontWeight = FontWeight.Bold,
                        style = PicoTheme.typography.labelLarge,
                    )
                }
            }
            if (branch && !expanded && placed.hiddenCount > 0) {
                Text(
                    text = "${placed.hiddenCount}",
                    style = PicoTheme.typography.labelSmall,
                    color = accent,
                    fontWeight = FontWeight.Bold,
                )
            }
        }
    }
}

private fun makeTreeLayout(
    root: TreeNode,
    childrenById: Map<String, List<TreeNode>>,
    collapsedIds: Set<String>,
    availableWidth: Dp,
): TreeLayout {
    val fullRootWidth = 440.dp
    val rootHeight = if (root.sublabel.isBlank()) 66.dp else 80.dp
    val rootX = ((availableWidth - fullRootWidth) / 2f).coerceAtLeast(0.dp)
    val rootPlaced = PlacedTreeNode(
        node = root,
        x = rootX,
        y = treeTopInset,
        width = fullRootWidth,
        height = rootHeight,
        depth = 0,
        hiddenCount = countVisibleDescendants(root, childrenById, collapsedIds, ignoreThisNode = true),
    )

    val rootChildren = if (root.id in collapsedIds) emptyList() else childrenById[root.id].orEmpty()
    val columnCount = 4
    val chunkSize = ((rootChildren.size + columnCount - 1) / columnCount).coerceAtLeast(1)
    val chunks = rootChildren.chunked(chunkSize)
    val actualColumnCount = maxOf(1, minOf(columnCount, chunks.size.coerceAtLeast(1)))
    val horizontalInset = 16.dp
    val columnWidth = ((availableWidth - horizontalInset * 2 - treeColumnGap * (actualColumnCount - 1).toFloat()) / actualColumnCount.toFloat())
        .coerceAtLeast(240.dp)
    val contentWidth = horizontalInset * 2 + columnWidth * actualColumnCount.toFloat() + treeColumnGap * (actualColumnCount - 1).toFloat()
    val columnX = (0 until actualColumnCount).map { column ->
        horizontalInset + ((columnWidth + treeColumnGap).value * column.toFloat()).dp
    }

    val rootBottom = rootPlaced.y + rootPlaced.height
    val busY = rootBottom + 24.dp
    val firstNodeY = busY + 20.dp
    val placed = mutableListOf<PlacedTreeNode>()
    var bottom = firstNodeY

    fun placeSubtree(node: TreeNode, x: Dp, y: Dp, width: Dp, depth: Int, ancestry: Set<String>): Dp {
        if (node.id in ancestry) return y
        val children = if (node.id in collapsedIds) emptyList() else childrenById[node.id].orEmpty()
        val cardHeight = when {
            node.sublabel.isNotBlank() && children.isNotEmpty() -> 68.dp
            node.sublabel.isNotBlank() -> 62.dp
            children.isNotEmpty() -> 58.dp
            else -> 52.dp
        }
        placed += PlacedTreeNode(
            node = node,
            x = x,
            y = y,
            width = width,
            height = cardHeight,
            depth = depth,
            hiddenCount = countVisibleDescendants(node, childrenById, collapsedIds, ignoreThisNode = true),
        )
        if (children.isEmpty()) return y + cardHeight + treeCardGap
        var nextY = y + cardHeight + 6.dp
        val childIndent = 18.dp
        val childX = x + childIndent
        val childWidth = (width - childIndent).coerceAtLeast(156.dp)
        children.forEach { child ->
            nextY = placeSubtree(child, childX, nextY, childWidth, depth + 1, ancestry + node.id)
        }
        return nextY + 4.dp
    }

    chunks.forEachIndexed { column, rootsInColumn ->
        var y = firstNodeY
        val x = columnX[column] + 16.dp
        val width = columnWidth - 22.dp
        rootsInColumn.forEach { child ->
            y = placeSubtree(child, x, y, width, 1, setOf(root.id))
        }
        bottom = maxOf(bottom, y)
    }

    return TreeLayout(
        root = rootPlaced,
        placedNodes = placed,
        columnX = columnX,
        columnWidth = columnWidth,
        busY = busY,
        contentWidth = contentWidth,
        contentHeight = maxOf(bottom + 24.dp, rootBottom + 24.dp),
    )
}

private fun DrawScope.drawRepositoryTree(
    layout: TreeLayout,
    childrenById: Map<String, List<TreeNode>>,
    collapsedIds: Set<String>,
    rootId: String,
) {
    val rootChildren = if (rootId in collapsedIds) emptyList() else childrenById[rootId].orEmpty()
    if (rootChildren.isNotEmpty()) {
        val root = layout.root
        val rootCenterX = (root.x + root.width / 2f).toPx()
        val rootBottomY = (root.y + root.height).toPx()
        val bus = layout.busY.toPx()
        val columnCenters = layout.columnX.map { (it + 8.dp).toPx() }
        drawLine(treeLine.copy(alpha = 0.65f), Offset(rootCenterX, rootBottomY), Offset(rootCenterX, bus), 2.dp.toPx())
        if (columnCenters.isNotEmpty()) {
            drawLine(treeLine.copy(alpha = 0.65f), Offset(columnCenters.first(), bus), Offset(columnCenters.last(), bus), 2.dp.toPx())
            val columns = rootChildren.chunked((rootChildren.size + columnCenters.size - 1) / columnCenters.size)
            columns.forEachIndexed { index, children ->
                val spineX = columnCenters[index]
                val firstTop = layout.placedNodes.firstOrNull { it.node.id == children.firstOrNull()?.id } ?: return@forEachIndexed
                val lastTop = children.mapNotNull { child -> layout.placedNodes.firstOrNull { it.node.id == child.id } }.lastOrNull() ?: firstTop
                val endY = (lastTop.y + lastTop.height / 2f).toPx()
                drawLine(treeLine.copy(alpha = 0.65f), Offset(spineX, bus), Offset(spineX, endY), 2.dp.toPx())
                children.forEach { child ->
                    val item = layout.placedNodes.firstOrNull { it.node.id == child.id } ?: return@forEach
                    val centerY = (item.y + item.height / 2f).toPx()
                    drawLine(treeLine.copy(alpha = 0.65f), Offset(spineX, centerY), Offset(item.x.toPx(), centerY), 2.dp.toPx())
                }
            }
        }
    }

    val placedById = layout.placedNodes.associateBy { it.node.id }
    layout.placedNodes.forEach { parent ->
        if (parent.node.id in collapsedIds) return@forEach
        val children = childrenById[parent.node.id].orEmpty().mapNotNull { placedById[it.id] }
        if (children.isEmpty()) return@forEach
        val spineX = (parent.x + 8.dp).toPx()
        val parentBottom = (parent.y + parent.height).toPx()
        val lastCenter = (children.last().y + children.last().height / 2f).toPx()
        drawLine(treeLine.copy(alpha = 0.55f), Offset(spineX, parentBottom), Offset(spineX, lastCenter), 1.7.dp.toPx())
        children.forEach { child ->
            val centerY = (child.y + child.height / 2f).toPx()
            drawLine(treeLine.copy(alpha = 0.55f), Offset(spineX, centerY), Offset(child.x.toPx(), centerY), 1.7.dp.toPx())
        }
    }
}

private fun countVisibleDescendants(
    node: TreeNode,
    childrenById: Map<String, List<TreeNode>>,
    collapsedIds: Set<String>,
    ignoreThisNode: Boolean = false,
): Int {
    if (!ignoreThisNode && node.id in collapsedIds) return 0
    val seen = mutableSetOf(node.id)
    fun count(current: TreeNode): Int = childrenById[current.id].orEmpty().sumOf { child ->
        if (!seen.add(child.id)) 0 else 1 + count(child)
    }
    return count(node)
}
