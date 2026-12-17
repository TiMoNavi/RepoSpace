package com.archify.pico

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.hoverable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsHoveredAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.pico.spatial.ui.foundation.hover.spatialHoverEffect
import kotlin.math.max
import kotlin.math.min

private val Panel = Color(0xD9192D40)
private val Ink = Color(0xFFF2F8FF)
private val Muted = Color(0xFF9FB2C5)
private val Cyan = Color(0xFF74E6F4)

/** Renders one Archify architecture diagram in a single spatial panel. */
@Composable
fun ArchifyArchitecturePanel(
    diagram: ArchitectureDiagram,
    modifier: Modifier = Modifier,
    onComponentSelected: (ArchitectureComponent) -> Unit = {},
) {
    BoxWithConstraints(
        modifier
            .clip(RoundedCornerShape(30.dp))
            .background(
                Brush.linearGradient(listOf(Color(0xF20B1A28), Color(0xF51A3042), Color(0xF20A1825)))
            )
            .padding(24.dp)
    ) {
        val horizontalInset = 28.dp
        val verticalInset = 52.dp
        val scale = min(
            (maxWidth - horizontalInset * 2).value / diagram.width,
            (maxHeight - verticalInset * 2).value / diagram.height,
        ).coerceAtLeast(0.01f)
        val drawnWidth = diagram.width * scale
        val drawnHeight = diagram.height * scale
        val originX = (maxWidth.value - drawnWidth) / 2f
        val originY = (maxHeight.value - drawnHeight) / 2f

        BasicText(
            text = diagram.title,
            style = TextStyle(color = Ink, fontSize = 19.sp, fontWeight = FontWeight.SemiBold),
            modifier = Modifier.align(Alignment.TopStart).padding(start = 8.dp, top = 2.dp),
        )

        Canvas(Modifier.fillMaxSize()) {
            val pxScale = scale * density
            val pxOriginX = originX * density
            val pxOriginY = originY * density

            // A quiet spatial grid gives the flat topology a readable sense of depth.
            val gridStep = 28.dp.toPx()
            var gx = 0f
            while (gx < size.width) {
                drawLine(Color.White.copy(alpha = 0.035f), androidx.compose.ui.geometry.Offset(gx, 0f), androidx.compose.ui.geometry.Offset(gx, size.height), 1.dp.toPx())
                gx += gridStep
            }
            var gy = 0f
            while (gy < size.height) {
                drawLine(Color.White.copy(alpha = 0.035f), androidx.compose.ui.geometry.Offset(0f, gy), androidx.compose.ui.geometry.Offset(size.width, gy), 1.dp.toPx())
                gy += gridStep
            }

            diagram.boundaries.forEach { boundary ->
                val members = boundary.componentIds.mapNotNull(diagram.componentsById::get)
                if (members.isNotEmpty()) {
                    val left = members.minOf { it.x } - 22
                    val top = members.minOf { it.y } - 34
                    val right = members.maxOf { it.x + it.width } + 22
                    val bottom = members.maxOf { it.y + it.height } + 22
                    drawRoundRect(
                        color = Color(0xFF71CFEA).copy(alpha = 0.045f),
                        topLeft = androidx.compose.ui.geometry.Offset(pxOriginX + left * pxScale, pxOriginY + top * pxScale),
                        size = androidx.compose.ui.geometry.Size((right - left) * pxScale, (bottom - top) * pxScale),
                        cornerRadius = androidx.compose.ui.geometry.CornerRadius(18.dp.toPx()),
                    )
                    drawRoundRect(
                        color = Color(0xFF83DDF2).copy(alpha = 0.28f),
                        topLeft = androidx.compose.ui.geometry.Offset(pxOriginX + left * pxScale, pxOriginY + top * pxScale),
                        size = androidx.compose.ui.geometry.Size((right - left) * pxScale, (bottom - top) * pxScale),
                        cornerRadius = androidx.compose.ui.geometry.CornerRadius(18.dp.toPx()),
                        style = Stroke(1.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(8.dp.toPx(), 6.dp.toPx()))),
                    )
                }
            }

            diagram.connections.forEach { edge ->
                val from = diagram.componentsById[edge.from] ?: return@forEach
                val to = diagram.componentsById[edge.to] ?: return@forEach
                val startModel = edgeAnchor(from, to, edge.fromSide)
                val endModel = edgeAnchor(to, from, edge.toSide)
                val points = listOf(startModel) + edge.via + endModel
                val pointsPx = points.map { point ->
                    androidx.compose.ui.geometry.Offset(pxOriginX + point.x * pxScale, pxOriginY + point.y * pxScale)
                }
                val tint = when (edge.variant.lowercase()) {
                    "emphasis", "security" -> Cyan
                    "data", "database" -> Color(0xFF91D6B2)
                    else -> Color(0xFF93B4CC)
                }
                val line = androidx.compose.ui.graphics.Path().apply {
                    moveTo(pointsPx.first().x, pointsPx.first().y)
                    pointsPx.drop(1).forEach { lineTo(it.x, it.y) }
                }
                val edgeEffect = if (edge.variant == "dashed") {
                    PathEffect.dashPathEffect(floatArrayOf(8.dp.toPx(), 6.dp.toPx()))
                } else null
                drawPath(line, tint.copy(alpha = 0.62f), style = Stroke(width = 2.dp.toPx(), pathEffect = edgeEffect))
                val end = pointsPx.last()
                val previous = pointsPx[pointsPx.lastIndex - 1]
                val direction = end - previous
                val length = max(1f, kotlin.math.sqrt(direction.x * direction.x + direction.y * direction.y))
                val unit = androidx.compose.ui.geometry.Offset(direction.x / length, direction.y / length)
                val arrowBase = end - unit * 10.dp.toPx()
                val perpendicular = androidx.compose.ui.geometry.Offset(-unit.y, unit.x) * 4.dp.toPx()
                val arrow = androidx.compose.ui.graphics.Path().apply {
                    moveTo(end.x, end.y)
                    lineTo(arrowBase.x + perpendicular.x, arrowBase.y + perpendicular.y)
                    lineTo(arrowBase.x - perpendicular.x, arrowBase.y - perpendicular.y)
                    close()
                }
                drawPath(arrow, tint.copy(alpha = 0.8f))
            }
        }

        diagram.boundaries.forEach { boundary ->
            val members = boundary.componentIds.mapNotNull(diagram.componentsById::get)
            if (members.isNotEmpty()) {
                val left = members.minOf { it.x } - 22
                val top = members.minOf { it.y } - 34
                BasicText(
                    text = boundary.label,
                    style = TextStyle(color = Color(0xFF9CCDDD), fontSize = 9.sp, letterSpacing = 0.7.sp),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.offset((originX + left * scale + 8).dp, (originY + top * scale - 14).dp)
                        .clip(RoundedCornerShape(8.dp))
                        .background(Color(0xC7193446))
                        .padding(horizontal = 8.dp, vertical = 3.dp),
                )
            }
        }

        diagram.connections.forEach { edge ->
            val from = diagram.componentsById[edge.from] ?: return@forEach
            val to = diagram.componentsById[edge.to] ?: return@forEach
            if (edge.label.isNotBlank()) {
                val centerX = edge.labelAt?.x ?: (from.x + from.width / 2f + to.x + to.width / 2f) / 2f
                val centerY = edge.labelAt?.y ?: (from.y + from.height / 2f + to.y + to.height / 2f) / 2f
                BasicText(
                    text = edge.label,
                    style = TextStyle(color = Color(0xFFD4E6F2), fontSize = 9.sp),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.offset((originX + (centerX + edge.labelDx) * scale - 34).dp, (originY + (centerY + edge.labelDy) * scale - 11).dp)
                        .clip(RoundedCornerShape(7.dp))
                        .background(Color(0xE9102030))
                        .padding(horizontal = 7.dp, vertical = 3.dp),
                )
            }
        }

        diagram.components.forEach { component ->
            val cardWidth = (component.width * scale).dp
            val cardHeight = (component.height * scale).dp
            val cardX = (originX + component.x * scale).dp
            val cardY = (originY + component.y * scale).dp
            ArchitectureNodeCard(
                component = component,
                modifier = Modifier.offset(cardX, cardY).size(cardWidth, cardHeight),
                onClick = { onComponentSelected(component) },
            )
        }
    }
}

private fun edgeAnchor(
    component: ArchitectureComponent,
    other: ArchitectureComponent,
    authoredSide: String?,
): ArchitecturePoint {
    val centerX = component.x + component.width / 2f
    val centerY = component.y + component.height / 2f
    val otherX = other.x + other.width / 2f
    val otherY = other.y + other.height / 2f
    val side = authoredSide?.lowercase() ?: if (kotlin.math.abs(otherX - centerX) >= kotlin.math.abs(otherY - centerY)) {
        if (otherX >= centerX) "right" else "left"
    } else if (otherY >= centerY) "bottom" else "top"
    return when (side) {
        "left" -> ArchitecturePoint(component.x, centerY)
        "right" -> ArchitecturePoint(component.x + component.width, centerY)
        "top" -> ArchitecturePoint(centerX, component.y)
        "bottom" -> ArchitecturePoint(centerX, component.y + component.height)
        else -> ArchitecturePoint(centerX, centerY)
    }
}

@Composable
private fun ArchitectureNodeCard(
    component: ArchitectureComponent,
    modifier: Modifier,
    onClick: () -> Unit,
) {
    val interactions = remember { MutableInteractionSource() }
    val hovered by interactions.collectIsHoveredAsState()
    val pressed by interactions.collectIsPressedAsState()
    val focused = androidx.compose.runtime.remember { androidx.compose.runtime.mutableStateOf(false) }
    val scale by animateFloatAsState(
        targetValue = when { pressed -> 0.965f; hovered || focused.value -> 1.035f; else -> 1f },
        animationSpec = spring(dampingRatio = 0.72f, stiffness = 440f),
        label = "architecture-card-scale",
    )
    val accent = component.type.accentColor()

    Box(
        modifier = modifier
            .graphicsLayer { scaleX = scale; scaleY = scale; translationZ = if (hovered || focused.value) 16.dp.toPx() else 0f }
            .graphicsLayer { shadowElevation = if (hovered || focused.value) 28.dp.toPx() else 10.dp.toPx(); shape = RoundedCornerShape(20.dp); clip = true }
            .background(Color(0xFF24394B))
            .padding(bottom = 4.dp),
    ) {
        Box(
            Modifier.fillMaxSize()
                .clip(RoundedCornerShape(19.dp))
                .background(Brush.linearGradient(listOf(Color(0xF02B4559), Panel, Color(0xF0122637))))
                .background(accent.copy(alpha = 0.055f))
                .spatialHoverEffect()
                .hoverable(interactions)
                .clickable(interactionSource = interactions, indication = null, role = Role.Button, onClick = onClick)
                .onFocusChanged { focused.value = it.isFocused }
                .focusable(interactionSource = interactions)
                .padding(horizontal = 14.dp, vertical = 11.dp),
            contentAlignment = Alignment.CenterStart,
        ) {
            Column {
                BasicText(component.type.label.uppercase(), style = TextStyle(color = accent, fontSize = 9.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.2.sp), maxLines = 1, overflow = TextOverflow.Ellipsis)
                Spacer(Modifier.height(6.dp))
                BasicText(component.label, style = TextStyle(color = Ink, fontSize = 14.sp, lineHeight = 17.sp, fontWeight = FontWeight.SemiBold), maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (component.sublabel.isNotBlank()) {
                    Spacer(Modifier.height(3.dp))
                    BasicText(component.sublabel, style = TextStyle(color = Muted, fontSize = 10.sp, lineHeight = 13.sp), maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }
        Box(Modifier.align(Alignment.TopStart).padding(start = 14.dp, top = 0.dp).size(34.dp, 2.dp).background(accent.copy(alpha = 0.8f)))
    }
}

private fun ArchitectureComponentType.accentColor(): Color = when (this) {
    ArchitectureComponentType.EXTERNAL -> Color(0xFF75D8F4)
    ArchitectureComponentType.FRONTEND -> Color(0xFF9AE3D0)
    ArchitectureComponentType.BACKEND -> Color(0xFF85C7FF)
    ArchitectureComponentType.DATABASE -> Color(0xFFF5C878)
    ArchitectureComponentType.CLOUD -> Color(0xFFB9A4FF)
    ArchitectureComponentType.SECURITY -> Color(0xFFFF8E9B)
    ArchitectureComponentType.MESSAGEBUS -> Color(0xFF7FE3CE)
    ArchitectureComponentType.UNKNOWN -> Cyan
}
