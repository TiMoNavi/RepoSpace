package com.example.codegraphandroid.visualization

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.abs
import kotlin.math.min
import kotlin.math.sqrt

/**
 * Functional architecture view with the AI understanding passport: domain cards show their
 * functional explanation and an AI/static tag, tapping a card opens the explanation sheet with
 * verified source evidence, and the canvas supports pinch-zoom / pan so large graphs stay legible.
 * Layout is deterministic (no physics) so screenshots and tests stay reproducible.
 */
@Composable
internal fun FunctionalArchitectureView(diagram: ArchitectureDiagram, modifier: Modifier) {
    var selectedModule by remember(diagram) { mutableStateOf<String?>(null) }
    var zoom by remember(diagram) { mutableFloatStateOf(1f) }
    var pan by remember(diagram) { mutableStateOf(Offset.Zero) }
    val selected = diagram.components.firstOrNull { it.id == selectedModule }
    val visibleConnections = remember(diagram.connections, selectedModule) {
        if (selectedModule == null) diagram.connections
        else diagram.connections.filter { it.from == selectedModule || it.to == selectedModule }
    }
    val aiCount = remember(diagram.components) { diagram.components.count { it.tag.equals("AI", ignoreCase = true) || it.tag.contains("归类") } }
    val entrance = remember(diagram) { Animatable(0f) }
    LaunchedEffect(diagram) {
        entrance.snapTo(0f)
        entrance.animateTo(1f, animationSpec = tween(durationMillis = 760, easing = FastOutSlowInEasing))
    }

    Column(modifier = modifier.padding(horizontal = 20.dp, vertical = 14.dp)) {
        ArchitectureHeader(diagram, aiCount)
        Column(Modifier.weight(1f).fillMaxWidth()) {
            BoxWithConstraints(
                Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .clipToBounds()
                    .pointerInput(diagram) {
                        detectTransformGestures { centroid, panChange, zoomChange, _ ->
                            val nextZoom = (zoom * zoomChange).coerceIn(1f, 2.8f)
                            if (nextZoom <= 1.001f) {
                                zoom = 1f
                                pan = Offset.Zero
                            } else {
                                val maxX = size.width * (nextZoom - 1f) / 2f
                                val maxY = size.height * (nextZoom - 1f) / 2f
                                val center = Offset(size.width / 2f, size.height / 2f)
                                val focusShift = (centroid - center) * (1f - nextZoom / zoom)
                                val next = pan + panChange + focusShift
                                pan = Offset(next.x.coerceIn(-maxX, maxX), next.y.coerceIn(-maxY, maxY))
                                zoom = nextZoom
                            }
                        }
                    },
            ) {
                val narrow = maxWidth < 600.dp
                // Captured as plain values: BoxScope's DslMarker hides BoxWithConstraintsScope inside the inner Box.
                val canvasWidth = maxWidth
                val canvasHeight = maxHeight
                val layout = remember(diagram.components.map { it.id }, narrow) {
                    architectureLayout(diagram.components.size, narrow)
                }
                val cardWidth: Dp = if (narrow) {
                    if (layout.columns == 1) maxWidth * 0.72f else maxWidth * 0.44f
                } else {
                    minOf(236.dp, maxWidth / (layout.columns + 0.35f))
                }
                val cardHeight = 104.dp
                val density = LocalDensity.current
                val widthPx = with(density) { maxWidth.toPx() }
                val heightPx = with(density) { maxHeight.toPx() }
                val cardWpx = with(density) { cardWidth.toPx() }
                val cardHpx = with(density) { cardHeight.toPx() }
                val positionsById = remember(diagram.components.map { it.id }, layout) {
                    diagram.components.mapIndexed { index, item -> item.id to layout.points[index] }.toMap()
                }
                val indexById = remember(diagram.components.map { it.id }) {
                    diagram.components.mapIndexed { index, item -> item.id to index }.toMap()
                }
                val curveById = remember(visibleConnections) {
                    visibleConnections.groupBy { listOf(it.from, it.to).sorted().joinToString("|") }
                        .flatMap { (key, edges) ->
                            val firstId = key.substringBefore('|')
                            edges.mapIndexed { index, edge ->
                                val offset = if (edges.size < 2) 0f else (index - (edges.size - 1) / 2f) * 46f
                                edge.id to if (edge.from == firstId) offset else -offset
                            }
                        }.toMap()
                }
                val geometries = remember(visibleConnections, curveById, positionsById, widthPx, heightPx, cardWpx, cardHpx) {
                    visibleConnections.mapNotNull { edge ->
                        val from = positionsById[edge.from] ?: return@mapNotNull null
                        val to = positionsById[edge.to] ?: return@mapNotNull null
                        val curvePx = with(density) { (curveById[edge.id] ?: 0f).dp.toPx() }
                        val geometry = edgeGeometry(
                            from, to, widthPx, heightPx, curvePx,
                            cardWpx + with(density) { 12.dp.toPx() },
                            cardHpx + with(density) { 8.dp.toPx() },
                        )
                        edge.id to geometry
                    }.toMap()
                }

                Box(
                    Modifier
                        .fillMaxSize()
                        .graphicsLayer {
                            scaleX = zoom
                            scaleY = zoom
                            translationX = pan.x
                            translationY = pan.y
                            transformOrigin = TransformOrigin(0.5f, 0.5f)
                        },
                ) {
                    Canvas(Modifier.fillMaxSize()) {
                        val appear = entrance.value
                        visibleConnections.forEach { edge ->
                            val geometry = geometries[edge.id] ?: return@forEach
                            val accent = ARCHITECTURE_ACCENTS[(indexById[edge.from] ?: 0) % ARCHITECTURE_ACCENTS.size]
                            val related = selectedModule == null || edge.from == selectedModule || edge.to == selectedModule
                            val alpha = (if (related) 1f else 0.16f) * appear
                            val path = Path().apply {
                                moveTo(geometry.start.x, geometry.start.y)
                                quadraticTo(geometry.control.x, geometry.control.y, geometry.end.x, geometry.end.y)
                            }
                            val emphasized = selectedModule != null && related
                            val stroke = (if (emphasized) 2.6.dp else 1.8.dp).toPx()
                            if (emphasized) {
                                drawPath(path, accent.copy(alpha = 0.20f * appear), style = Stroke(stroke * 3.2f, cap = StrokeCap.Round))
                            }
                            drawPath(path, accent.copy(alpha = 0.82f * alpha), style = Stroke(stroke, cap = StrokeCap.Round))
                            val vx = geometry.end.x - geometry.control.x
                            val vy = geometry.end.y - geometry.control.y
                            val tangent = sqrt(vx * vx + vy * vy).coerceAtLeast(1f)
                            val tx = vx / tangent
                            val ty = vy / tangent
                            val baseX = geometry.end.x - tx * 9.dp.toPx()
                            val baseY = geometry.end.y - ty * 9.dp.toPx()
                            val wingX = -ty * 4.4.dp.toPx()
                            val wingY = tx * 4.4.dp.toPx()
                            val arrow = Path().apply {
                                moveTo(geometry.end.x, geometry.end.y)
                                lineTo(baseX + wingX, baseY + wingY)
                                lineTo(baseX - wingX, baseY - wingY)
                                close()
                            }
                            drawPath(arrow, accent.copy(alpha = alpha))
                        }
                    }
                    visibleConnections.forEach { edge ->
                        val geometry = geometries[edge.id] ?: return@forEach
                        if (edge.label.isBlank()) return@forEach
                        val related = selectedModule == null || edge.from == selectedModule || edge.to == selectedModule
                        val labelX = with(density) { geometry.label.x.toDp() }
                        val labelY = with(density) { geometry.label.y.toDp() }
                        Surface(
                            modifier = Modifier
                                .offset(x = labelX - 42.dp, y = labelY - 10.dp)
                                .graphicsLayer { alpha = (if (related) 1f else 0.25f) * entrance.value },
                            shape = RoundedCornerShape(8.dp),
                            color = MaterialTheme.colorScheme.surfaceContainerHigh,
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.4f)),
                        ) {
                            Text(
                                edge.label,
                                modifier = Modifier.padding(horizontal = 7.dp, vertical = 3.dp),
                                style = MaterialTheme.typography.labelSmall,
                                fontSize = 9.sp,
                                maxLines = 1,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                    diagram.components.forEachIndexed { index, item ->
                        val point = layout.points[index]
                        val accent = ARCHITECTURE_ACCENTS[index % ARCHITECTURE_ACCENTS.size]
                        val factor = ((entrance.value * (0.6f + diagram.components.size * 0.09f)) - index * 0.09f).coerceIn(0f, 1f)
                        ArchitectureNodeCard(
                            item = item,
                            accent = accent,
                            selected = selectedModule == item.id,
                            dimmed = selectedModule != null && selectedModule != item.id && visibleConnections.none { it.from == item.id || it.to == item.id },
                            modifier = Modifier
                                .offset(x = canvasWidth * point.x - cardWidth / 2, y = canvasHeight * point.y - cardHeight / 2)
                                .width(cardWidth)
                                .graphicsLayer {
                                    alpha = factor
                                    val s = 0.92f + 0.08f * factor
                                    scaleX = s
                                    scaleY = s
                                    translationY = (1f - factor) * 18.dp.toPx()
                                }
                                .clickable { selectedModule = if (selectedModule == item.id) null else item.id }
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

                // Zoom reset stays outside the transformed layer so it is always reachable.
                if (zoom > 1.02f || pan != Offset.Zero) {
                    Surface(
                        modifier = Modifier
                            .align(Alignment.TopEnd)
                            .padding(6.dp)
                            .clickable {
                                zoom = 1f
                                pan = Offset.Zero
                            },
                        shape = RoundedCornerShape(50),
                        color = MaterialTheme.colorScheme.surfaceContainerHigh.copy(alpha = 0.92f),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary.copy(alpha = 0.45f)),
                    ) {
                        Text(
                            text = "重置视角 · ${"%.1f".format(zoom)}×",
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.primary,
                        )
                    }
                }
            }
            AnimatedVisibility(visible = selected != null) {
                selected?.let { item ->
                    val relationCount = diagram.connections.count { it.from == item.id || it.to == item.id }
                    ArchitectureDetailPanel(
                        item = item,
                        relationCount = relationCount,
                        onClose = { selectedModule = null },
                        modifier = Modifier.padding(top = 10.dp),
                    )
                }
            }
            if (selected == null) {
                Text(
                    text = if (aiCount > 0) {
                        "点选功能域查看解释与源码证据 · 双指缩放与拖动"
                    } else {
                        "点选功能域筛选直接导入 · 双指缩放与拖动"
                    },
                    modifier = Modifier.padding(top = 8.dp),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

@Composable
private fun ArchitectureHeader(diagram: ArchitectureDiagram, aiCount: Int) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Column(Modifier.weight(1f)) {
            Text(
                diagram.envelope.title,
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                diagram.envelope.subtitle.ifBlank { "${diagram.components.size} 个功能域 · ${diagram.connections.size} 条导入" },
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        if (diagram.components.isNotEmpty()) {
            val summary = if (aiCount > 0) "AI 理解 $aiCount/${diagram.components.size}" else "静态结构"
            Surface(
                shape = RoundedCornerShape(50),
                color = if (aiCount > 0) MaterialTheme.colorScheme.primary.copy(alpha = 0.16f) else MaterialTheme.colorScheme.surfaceContainerHigh,
                border = BorderStroke(1.dp, if (aiCount > 0) MaterialTheme.colorScheme.primary.copy(alpha = 0.45f) else MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.4f)),
            ) {
                Text(
                    text = summary,
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = if (aiCount > 0) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                )
            }
        }
    }
}

@Composable
private fun ArchitectureNodeCard(
    item: ArchitectureComponent,
    accent: Color,
    selected: Boolean,
    dimmed: Boolean,
    modifier: Modifier = Modifier,
) {
    val shape = RoundedCornerShape(18.dp)
    val borderColor by animateColorAsState(
        targetValue = if (selected) MaterialTheme.colorScheme.primary else accent.copy(alpha = 0.36f),
        animationSpec = tween(180),
        label = "architecture-node-border",
    )
    val elevation by animateDpAsState(targetValue = if (selected) 12.dp else 5.dp, animationSpec = tween(180), label = "architecture-node-elevation")
    val scale by animateFloatAsState(targetValue = if (selected) 1.04f else 1f, animationSpec = tween(180), label = "architecture-node-scale")
    val alpha by animateFloatAsState(targetValue = if (dimmed) 0.55f else 1f, animationSpec = tween(180), label = "architecture-node-alpha")
    val background = Brush.linearGradient(
        colors = if (selected) {
            listOf(accent.copy(alpha = 0.30f), MaterialTheme.colorScheme.surfaceContainerHigh)
        } else {
            listOf(MaterialTheme.colorScheme.surfaceContainerHigh, MaterialTheme.colorScheme.surfaceContainerLow)
        },
    )
    Box(
        modifier = modifier
            .graphicsLayer {
                scaleX = scale
                scaleY = scale
                this.alpha = alpha
            }
            .heightIn(min = 96.dp)
            .shadow(elevation, shape, clip = false)
            .clip(shape)
            .background(background)
            .border(if (selected) 1.6.dp else 1.dp, borderColor, shape),
    ) {
        Box(Modifier.matchParentSize()) {
            Box(
                Modifier
                    .align(Alignment.CenterStart)
                    .fillMaxHeight()
                    .width(4.dp)
                    .background(Brush.verticalGradient(listOf(accent, accent.copy(alpha = 0.22f)))),
            )
        }
        Column(
            modifier = Modifier.padding(start = 15.dp, end = 11.dp, top = 10.dp, bottom = 10.dp),
            verticalArrangement = Arrangement.spacedBy(3.dp),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(
                    text = item.label,
                    modifier = Modifier.weight(1f, fill = false),
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (item.tag.isNotBlank()) AiTagBadge(item.tag)
            }
            if (item.sublabel.isNotBlank()) {
                Text(
                    text = item.sublabel,
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            if (item.explanation.isNotBlank()) {
                Text(
                    text = item.explanation,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.88f),
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    lineHeight = 14.sp,
                )
            }
        }
    }
}

@Composable
private fun ArchitectureDetailPanel(
    item: ArchitectureComponent,
    relationCount: Int,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(20.dp),
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary.copy(alpha = 0.30f)),
    ) {
        Column(
            modifier = Modifier.padding(start = 16.dp, end = 12.dp, top = 10.dp, bottom = 12.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(
                    text = item.label,
                    modifier = Modifier.weight(1f),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (item.tag.isNotBlank()) AiTagBadge(item.tag)
                TextButton(
                    onClick = onClose,
                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
                ) {
                    Text("收起", style = MaterialTheme.typography.labelMedium)
                }
            }
            if (item.sublabel.isNotBlank()) {
                Text(
                    text = item.sublabel,
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Text(
                text = item.explanation.ifBlank { "该模块暂无解释文本。" },
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 4,
                overflow = TextOverflow.Ellipsis,
                lineHeight = 18.sp,
            )
            if (item.sources.isNotEmpty()) {
                Row(
                    modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    item.sources.take(8).forEach { source ->
                        Surface(
                            shape = RoundedCornerShape(8.dp),
                            color = MaterialTheme.colorScheme.surface,
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f)),
                        ) {
                            Text(
                                text = source.display(),
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                            )
                        }
                    }
                }
            }
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Text(
                    text = "${item.sources.size} 个来源 · $relationCount 条直接关系",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                item.drilldown?.let { drill ->
                    Text(
                        text = "下钻 · ${drill.label.ifBlank { "子视图" }}",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.secondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
}

@Composable
private fun AiTagBadge(tag: String) {
    val style = aiTagStyle(tag)
    Box(
        modifier = Modifier
            .background(Brush.horizontalGradient(style.background), RoundedCornerShape(50))
            .padding(horizontal = 7.dp, vertical = 2.dp),
    ) {
        Text(
            text = tag,
            style = MaterialTheme.typography.labelSmall,
            fontSize = 9.sp,
            fontWeight = FontWeight.Bold,
            color = style.content,
            maxLines = 1,
        )
    }
}

private data class TagStyle(val background: List<Color>, val content: Color)

private fun aiTagStyle(tag: String): TagStyle = when {
    tag.equals("AI", ignoreCase = true) ->
        TagStyle(listOf(Color(0xFF7C5CFF), Color(0xFF2BB8E6)), Color.White)
    tag.contains("待") ->
        TagStyle(listOf(Color(0x33F5B44C), Color(0x33F5B44C)), Color(0xFFF5B44C))
    tag.contains("静态") ->
        TagStyle(listOf(Color(0x22A9A7C4), Color(0x22A9A7C4)), Color(0xFFB9B7D4))
    else ->
        TagStyle(listOf(Color(0x337C5CFF), Color(0x332BB8E6)), Color(0xFFD6CFFF))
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

private data class ArchitectureLayout(val points: List<Offset>, val columns: Int)

private fun architectureLayout(count: Int, narrow: Boolean): ArchitectureLayout {
    if (count <= 0) return ArchitectureLayout(emptyList(), 1)
    if (narrow) {
        if (count == 1) return ArchitectureLayout(listOf(Offset(0.5f, 0.5f)), 1)
        val columns = 2
        val rows = (count + columns - 1) / columns
        val points = List(count) { index ->
            val row = index / columns
            val col = index % columns
            Offset(if (col == 0) 0.27f else 0.73f, (row + 0.5f) / rows)
        }
        return ArchitectureLayout(points, columns)
    }
    return when (count) {
        1 -> ArchitectureLayout(listOf(Offset(0.5f, 0.5f)), 1)
        2 -> ArchitectureLayout(listOf(Offset(0.3f, 0.33f), Offset(0.7f, 0.67f)), 2)
        3 -> ArchitectureLayout(listOf(Offset(0.5f, 0.22f), Offset(0.24f, 0.75f), Offset(0.76f, 0.75f)), 3)
        4 -> ArchitectureLayout(listOf(Offset(0.27f, 0.27f), Offset(0.73f, 0.27f), Offset(0.27f, 0.73f), Offset(0.73f, 0.73f)), 2)
        5 -> ArchitectureLayout(
            listOf(Offset(0.50f, 0.20f), Offset(0.17f, 0.47f), Offset(0.83f, 0.47f), Offset(0.30f, 0.79f), Offset(0.70f, 0.79f)),
            3,
        )
        6 -> ArchitectureLayout(
            listOf(
                Offset(0.17f, 0.26f), Offset(0.50f, 0.26f), Offset(0.83f, 0.26f),
                Offset(0.17f, 0.74f), Offset(0.50f, 0.74f), Offset(0.83f, 0.74f),
            ),
            3,
        )
        else -> {
            val columns = if (count <= 8) 4 else 5
            val rows = (count + columns - 1) / columns
            val points = List(count) { index ->
                val row = index / columns
                val col = index % columns
                val inRow = min(columns, count - row * columns)
                Offset((col + 0.5f) / inRow, (row + 0.5f) / rows)
            }
            ArchitectureLayout(points, columns)
        }
    }
}

private data class EdgeGeometry(val start: Offset, val control: Offset, val end: Offset, val label: Offset)

private fun edgeGeometry(
    from: Offset,
    to: Offset,
    widthPx: Float,
    heightPx: Float,
    curvePx: Float,
    cardWidthPx: Float,
    cardHeightPx: Float,
): EdgeGeometry {
    val sx = from.x * widthPx
    val sy = from.y * heightPx
    val ex = to.x * widthPx
    val ey = to.y * heightPx
    val dx = ex - sx
    val dy = ey - sy
    val length = sqrt(dx * dx + dy * dy).coerceAtLeast(1f)
    val halfW = cardWidthPx / 2f
    val halfH = cardHeightPx / 2f
    val t = min(
        min(halfW / abs(dx).coerceAtLeast(0.001f), halfH / abs(dy).coerceAtLeast(0.001f)),
        0.48f,
    )
    val start = Offset(sx + dx * t, sy + dy * t)
    val end = Offset(ex - dx * t, ey - dy * t)
    val nx = -dy / length
    val ny = dx / length
    val control = Offset((start.x + end.x) / 2f + nx * curvePx, (start.y + end.y) / 2f + ny * curvePx)
    val label = Offset(
        0.25f * start.x + 0.5f * control.x + 0.25f * end.x,
        0.25f * start.y + 0.5f * control.y + 0.25f * end.y,
    )
    return EdgeGeometry(start, control, end, label)
}

private val ARCHITECTURE_ACCENTS = listOf(
    Color(0xFF8B7BFF),
    Color(0xFF4FC3DC),
    Color(0xFFFF8FB1),
    Color(0xFF4FD1A5),
    Color(0xFFF5B44C),
    Color(0xFF7AA7FF),
    Color(0xFFE07BE0),
    Color(0xFFFF9B6A),
)
