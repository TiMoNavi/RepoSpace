package com.example.codegraphandroid.visualization

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

private val treeAccent = Color(0xFF4F46E5)
private val treeLine = Color(0xFF9AA2C8)
private val treeColumnGap = 14.dp
private val treeCardGap = 9.dp
private val treeTopInset = 8.dp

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

/** Native, clickable hierarchy renderer with a compact multi-column layout for repository trees. */
@Composable
internal fun TreeGraphView(diagram: TreeDiagram, modifier: Modifier = Modifier) {
    val childrenById: Map<String, List<TreeNode>> = remember(diagram.nodes) {
        diagram.nodes.filter { it.parent != null }.groupBy { node -> node.parent.orEmpty() }
    }
    val treeRoot = remember(diagram.nodes) { diagram.nodes.firstOrNull { it.parent == null } ?: diagram.nodes.firstOrNull() }
    var collapsedIds by remember(diagram.nodes) {
        mutableStateOf(diagram.nodes.filter { it.collapsed }.mapTo(mutableSetOf()) { it.id })
    }
    val hasCollapsedBranches = collapsedIds.any { id -> !childrenById[id].isNullOrEmpty() }

    Column(modifier = modifier.padding(horizontal = 24.dp, vertical = 16.dp)) {
        DiagramSummary(
            title = diagram.envelope.title,
            detail = "${diagram.nodes.size} 个目录与文件节点",
        )
        if (hasCollapsedBranches) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                TextButton(onClick = { collapsedIds = mutableSetOf() }) {
                    Text("展开全部")
                }
            }
        }
        Spacer(Modifier.height(8.dp))

        if (treeRoot == null) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("此树没有可显示的节点", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        } else {
            BoxWithConstraints(Modifier.fillMaxSize()) {
                val viewportWidth = maxWidth
                val viewportHeight = maxHeight
                val layout = remember(diagram.nodes, collapsedIds, viewportWidth, viewportHeight, treeRoot) {
                    makeTreeLayout(
                        root = treeRoot,
                        childrenById = childrenById,
                        collapsedIds = collapsedIds,
                        availableWidth = viewportWidth,
                    )
                }
                val horizontalScroll = rememberScrollState()
                val verticalScroll = rememberScrollState()
                Box(Modifier.fillMaxSize().horizontalScroll(horizontalScroll).verticalScroll(verticalScroll)) {
                    Box(
                        Modifier
                            .width(maxOf(layout.contentWidth, viewportWidth))
                            .height(maxOf(layout.contentHeight, viewportHeight)),
                    ) {
                        Canvas(Modifier.fillMaxSize()) {
                            drawRepositoryTree(layout, childrenById, collapsedIds, treeRoot.id)
                        }

                        TreeNodeCard(
                            node = layout.root.node,
                            width = layout.root.width,
                            height = layout.root.height,
                            branch = childrenById[layout.root.node.id].orEmpty().isNotEmpty(),
                            expanded = layout.root.node.id !in collapsedIds,
                            hiddenCount = layout.root.hiddenCount,
                            root = true,
                            modifier = Modifier.offset(x = layout.root.x, y = layout.root.y),
                            onToggle = {
                                collapsedIds = collapsedIds.toMutableSet().apply {
                                    if (!add(layout.root.node.id)) remove(layout.root.node.id)
                                }
                            },
                        )

                        layout.placedNodes.forEach { placed ->
                            val hasChildren = !childrenById[placed.node.id].isNullOrEmpty()
                            TreeNodeCard(
                                node = placed.node,
                                width = placed.width,
                                height = placed.height,
                                branch = hasChildren,
                                expanded = placed.node.id !in collapsedIds,
                                hiddenCount = placed.hiddenCount,
                                root = false,
                                modifier = Modifier.offset(x = placed.x, y = placed.y),
                                onToggle = {
                                    collapsedIds = collapsedIds.toMutableSet().apply {
                                        if (!add(placed.node.id)) remove(placed.node.id)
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

@Composable
private fun TreeNodeCard(
    node: TreeNode,
    width: Dp,
    height: Dp,
    branch: Boolean,
    expanded: Boolean,
    hiddenCount: Int,
    root: Boolean,
    modifier: Modifier,
    onToggle: () -> Unit,
) {
    val shape = RoundedCornerShape(if (root) 18.dp else 13.dp)
    val container = if (root) treeAccent.copy(alpha = 0.09f) else MaterialTheme.colorScheme.surface
    val outline = if (root) treeAccent.copy(alpha = 0.56f) else if (branch) treeAccent.copy(alpha = 0.32f) else MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.65f)
    val accent = if (branch || root) treeAccent else Color(0xFF7D879A)

    Surface(
        modifier = modifier
            .width(width)
            .height(height)
            .border(if (root) 1.6.dp else 1.dp, outline, shape)
            .clip(shape)
            .clickable(enabled = branch, onClick = onToggle)
            .semantics(mergeDescendants = true) {
                contentDescription = buildString {
                    append(node.label)
                    if (node.sublabel.isNotBlank()) append("，${node.sublabel}")
                    if (branch) append(if (expanded) "，已展开" else "，已折叠，隐藏 $hiddenCount 项")
                }
                if (branch) {
                    role = Role.Button
                    stateDescription = if (expanded) "已展开" else "已折叠"
                }
            },
        shape = shape,
        color = container,
        tonalElevation = if (root) 1.dp else 0.dp,
    ) {
        Row(
            Modifier.fillMaxSize().padding(horizontal = if (root) 16.dp else 10.dp, vertical = if (root) 10.dp else 7.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Box(Modifier.size(if (root) 11.dp else 8.dp).background(accent, RoundedCornerShape(50)))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    node.label,
                    style = if (root) MaterialTheme.typography.titleMedium else MaterialTheme.typography.bodyMedium,
                    fontWeight = if (root || branch) FontWeight.SemiBold else FontWeight.Medium,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = if (root) 2 else 2,
                    overflow = TextOverflow.Ellipsis,
                )
                if (node.sublabel.isNotBlank()) {
                    Text(
                        node.sublabel,
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = if (root) 2 else 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            if (branch) {
                Box(
                    Modifier
                        .size(if (root) 29.dp else 24.dp)
                        .background(treeAccent.copy(alpha = 0.10f), RoundedCornerShape(8.dp)),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = if (expanded) "−" else "+",
                        color = treeAccent,
                        fontWeight = FontWeight.Bold,
                        style = MaterialTheme.typography.titleMedium,
                    )
                }
            }
            if (branch && !expanded && hiddenCount > 0) {
                Text(
                    "$hiddenCount",
                    style = MaterialTheme.typography.labelSmall,
                    color = treeAccent,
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
    val fullRootWidth = minOf(460.dp, (availableWidth - 48.dp).coerceAtLeast(240.dp))
    val rootHeight = if (root.sublabel.isBlank()) 68.dp else 82.dp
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
    val columnCount = when {
        availableWidth >= 1000.dp -> 4
        availableWidth >= 720.dp -> 3
        availableWidth >= 500.dp -> 2
        else -> 1
    }
    val chunkSize = ((rootChildren.size + columnCount - 1) / columnCount).coerceAtLeast(1)
    val chunks = rootChildren.chunked(chunkSize)
    val actualColumnCount = maxOf(1, minOf(columnCount, chunks.size.coerceAtLeast(1)))
    val horizontalInset = 10.dp
    val columnWidth = ((availableWidth - horizontalInset - horizontalInset - treeColumnGap * (actualColumnCount - 1).toFloat()) / actualColumnCount.toFloat())
        .coerceAtLeast(190.dp)
    val contentWidth = horizontalInset + horizontalInset + columnWidth * actualColumnCount.toFloat() + treeColumnGap * (actualColumnCount - 1).toFloat()
    val columnX = (0 until actualColumnCount).map { column ->
        horizontalInset + ((columnWidth + treeColumnGap).value * column.toFloat()).dp
    }

    val rootBottom = rootPlaced.y + rootPlaced.height
    val busY = rootBottom + 23.dp
    val firstNodeY = busY + 18.dp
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
        var nextY = y + cardHeight + 5.dp
        val childIndent = 18.dp
        val childX = x + childIndent
        val childWidth = (width - childIndent).coerceAtLeast(140.dp)
        children.forEach { child ->
            nextY = placeSubtree(child, childX, nextY, childWidth, depth + 1, ancestry + node.id)
        }
        return nextY + 3.dp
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

    val verticalPadding = 18.dp
    return TreeLayout(
        root = rootPlaced,
        placedNodes = placed,
        columnX = columnX,
        columnWidth = columnWidth,
        busY = busY,
        contentWidth = contentWidth,
        contentHeight = maxOf(bottom + verticalPadding, rootBottom + verticalPadding),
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
        drawLine(treeLine, Offset(rootCenterX, rootBottomY), Offset(rootCenterX, bus), 2.dp.toPx())
        if (columnCenters.isNotEmpty()) {
            drawLine(treeLine, Offset(columnCenters.first(), bus), Offset(columnCenters.last(), bus), 2.dp.toPx())
            val columns = rootChildren.chunked((rootChildren.size + columnCenters.size - 1) / columnCenters.size)
            columns.forEachIndexed { index, children ->
                val spineX = columnCenters[index]
                val firstTop = layout.placedNodes.firstOrNull { it.node.id == children.firstOrNull()?.id } ?: return@forEachIndexed
                val lastTop = children.mapNotNull { child -> layout.placedNodes.firstOrNull { it.node.id == child.id } }.lastOrNull() ?: firstTop
                val endY = (lastTop.y + lastTop.height / 2f).toPx()
                drawLine(treeLine, Offset(spineX, bus), Offset(spineX, endY), 2.dp.toPx())
                children.forEach { child ->
                    val item = layout.placedNodes.firstOrNull { it.node.id == child.id } ?: return@forEach
                    val centerY = (item.y + item.height / 2f).toPx()
                    drawLine(treeLine, Offset(spineX, centerY), Offset(item.x.toPx(), centerY), 2.dp.toPx())
                }
            }
        }
    }

    val placedById = layout.placedNodes.associateBy { it.node.id }
    layout.placedNodes.forEach { parent ->
        if (parent.node.id in collapsedIds) return@forEach
        val children: List<PlacedTreeNode> = childrenById[parent.node.id].orEmpty().mapNotNull { child ->
            placedById[child.id]
        }
        if (children.isEmpty()) return@forEach
        val spineX = (parent.x + 8.dp).toPx()
        val parentBottom = (parent.y + parent.height).toPx()
        val firstCenter = (children.first().y + children.first().height / 2f).toPx()
        val lastCenter = (children.last().y + children.last().height / 2f).toPx()
        drawLine(treeLine, Offset(spineX, parentBottom), Offset(spineX, lastCenter), 1.7.dp.toPx())
        children.forEach { child ->
            val centerY = (child.y + child.height / 2f).toPx()
            drawLine(treeLine, Offset(spineX, centerY), Offset(child.x.toPx(), centerY), 1.7.dp.toPx())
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
