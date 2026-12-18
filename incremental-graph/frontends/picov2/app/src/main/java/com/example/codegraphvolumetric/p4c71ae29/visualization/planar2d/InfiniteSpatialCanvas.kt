package com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.pico.spatial.ui.design.PicoTheme
import com.pico.spatial.ui.foundation.gesture.TargetEntity
import com.pico.spatial.ui.foundation.gesture.detectSpatialDragGesture
import com.pico.spatial.ui.foundation.gesture.detectSpatialScaleGesture
import com.pico.spatial.ui.foundation.hover.spatialHoverEffect
import com.pico.spatial.ui.foundation.hover.spring as hoverSpring
import com.pico.spatial.ui.foundation.layout.zOffset
import com.pico.spatial.ui.foundation.material.backgroundMaterial
import com.pico.spatial.ui.platform.Material
import com.pico.spatial.ui.platform.MaterialHighlight
import kotlin.math.floor

/** Broadcasts active mock/demo drift stage ("red", "light_red", or "none") to all planar diagram views. */
val LocalMockDriftState = compositionLocalOf { "none" }

/**
 * Semantic Z-depth layers (within Planar window 640dp comfortable vergence range).
 * Creating distinct Z heights prevents Z-fighting and gives true binocular depth in PICO OS 6
 * as well as multi-layer inspection in Android Studio Layout Inspector 3D Mode.
 */
object SpatialLayerZ {
    val BackdropGrid: Dp = 0.dp
    val EdgeCanvas: Dp = 4.dp
    val DimmedNode: Dp = 6.dp
    val BaseCard: Dp = 14.dp
    val EdgeBadge: Dp = 20.dp
    val HighlightedCard: Dp = 30.dp
    val FloatingHud: Dp = 42.dp
}

@Stable
class InfiniteCanvasState(
    initialScale: Float = 1f,
    initialPanX: Float = 0f,
    initialPanY: Float = 0f,
) {
    var scale by mutableFloatStateOf(initialScale)
        private set
    var panX by mutableFloatStateOf(initialPanX)
        private set
    var panY by mutableFloatStateOf(initialPanY)
        private set

    fun panBy(dx: Float, dy: Float) {
        panX += dx
        panY += dy
    }

    fun zoomBy(factor: Float, pivotOffset: Offset = Offset.Zero) {
        val oldScale = scale
        val newScale = (oldScale * factor).coerceIn(MIN_ZOOM, MAX_ZOOM)
        val actualFactor = newScale / oldScale
        panX = panX * actualFactor + pivotOffset.x * (1f - actualFactor)
        panY = panY * actualFactor + pivotOffset.y * (1f - actualFactor)
        scale = newScale
    }

    fun reset() {
        scale = 1f
        panX = 0f
        panY = 0f
    }

    companion object {
        const val MIN_ZOOM = 0.28f
        const val MAX_ZOOM = 3.20f
    }
}

@Composable
fun rememberInfiniteCanvasState(): InfiniteCanvasState = remember { InfiniteCanvasState() }

/**
 * Frameless, unbounded pan/zoom spatial canvas.
 * Supports pointer/touch multi-finger pan+pinch (`detectTransformGestures`) AND
 * PICO Spatial ray/hand drag & two-hand pinch scale (`detectSpatialDragGesture`, `detectSpatialScaleGesture`).
 */
@Composable
fun InfiniteSpatialCanvas(
    state: InfiniteCanvasState,
    depthEnabled: Boolean,
    showGrid: Boolean,
    modifier: Modifier = Modifier,
    content: @Composable BoxScope.() -> Unit,
) {
    val context = LocalContext.current
    val animatedScale by animateFloatAsState(
        targetValue = state.scale,
        animationSpec = spring(dampingRatio = 0.82f, stiffness = Spring.StiffnessMediumLow),
        label = "canvasScale",
    )
    val animatedPanX by animateFloatAsState(
        targetValue = state.panX,
        animationSpec = spring(dampingRatio = 0.86f, stiffness = Spring.StiffnessMedium),
        label = "canvasPanX",
    )
    val animatedPanY by animateFloatAsState(
        targetValue = state.panY,
        animationSpec = spring(dampingRatio = 0.86f, stiffness = Spring.StiffnessMedium),
        label = "canvasPanY",
    )

    val gridDotColor = PicoTheme.colorScheme.labelTertiary.copy(alpha = 0.22f)
    val majorAxisColor = PicoTheme.colorScheme.interaction.copy(alpha = 0.18f)

    Box(
        modifier = modifier
            .fillMaxSize()
            // Standard 2D pointer / controller ray drag & multi-pointer zoom
            .pointerInput(state) {
                detectTransformGestures { centroid, pan, zoom, _ ->
                    val center = Offset(size.width / 2f, size.height / 2f)
                    if (pan != Offset.Zero) {
                        state.panBy(pan.x, pan.y)
                    }
                    if (zoom != 1f && zoom.isFinite() && zoom > 0f) {
                        state.zoomBy(zoom, centroid - center)
                    }
                }
            }
            // PICO native spatial 3D hand/controller drag
            .pointerInput(context, state) {
                detectSpatialDragGesture(context, targetedToEntity = TargetEntity.any()) { event ->
                    state.panBy(event.dragAmount.x, event.dragAmount.y)
                }
            }
            // PICO native two-hand spatial pinch scale
            .pointerInput(context, state) {
                detectSpatialScaleGesture(context) { event ->
                    if (event.scaleValue.isFinite() && event.scaleValue > 0f) {
                        state.zoomBy(event.scaleValue)
                    }
                }
            },
        contentAlignment = Alignment.Center,
    ) {
        // Layer 0 (Z = 0dp): Infinite parallax spatial dot-grid without outer border
        if (showGrid) {
            Canvas(
                modifier = Modifier
                    .fillMaxSize()
                    .zOffset { SpatialLayerZ.BackdropGrid.toPx() },
            ) {
                val step = (56.dp.toPx() * animatedScale).coerceIn(22.dp.toPx(), 140.dp.toPx())
                val cx = size.width / 2f + animatedPanX
                val cy = size.height / 2f + animatedPanY
                val startX = cx - floor(cx / step) * step
                val startY = cy - floor(cy / step) * step

                var x = startX
                while (x < size.width) {
                    var y = startY
                    while (y < size.height) {
                        drawCircle(
                            color = gridDotColor,
                            radius = 1.6.dp.toPx(),
                            center = Offset(x, y),
                        )
                        y += step
                    }
                    x += step
                }

                // Subtle origin crosshairs
                if (cx in 0f..size.width) {
                    drawLine(majorAxisColor, Offset(cx, 0f), Offset(cx, size.height), 1.dp.toPx())
                }
                if (cy in 0f..size.height) {
                    drawLine(majorAxisColor, Offset(0f, cy), Offset(size.width, cy), 1.dp.toPx())
                }
            }
        }

        // Transformed infinite diagram stage
        Box(
            modifier = Modifier
                .fillMaxSize()
                .graphicsLayer {
                    translationX = animatedPanX
                    translationY = animatedPanY
                    scaleX = animatedScale
                    scaleY = animatedScale
                    transformOrigin = TransformOrigin.Center
                    clip = false
                },
            contentAlignment = Alignment.Center,
            content = content,
        )
    }
}

/**
 * Multi-layer SpatialUI floating card with spring Z-elevation and compositor-driven spatialHoverEffect.
 * Follows PICO modifier order: size/position -> zOffset -> clip -> backgroundMaterial/fill -> border -> spatialHoverEffect -> clickable.
 */
@Composable
fun SpatialLayeredCard(
    modifier: Modifier = Modifier,
    baseZ: Dp = SpatialLayerZ.BaseCard,
    selected: Boolean = false,
    dimmed: Boolean = false,
    depthEnabled: Boolean = true,
    accent: Color? = null,
    driftState: String = "none",
    highlighted: Boolean = false,
    shape: RoundedCornerShape = RoundedCornerShape(16.dp),
    useFrostedGlass: Boolean = true,
    onClick: (() -> Unit)? = null,
    content: @Composable BoxScope.() -> Unit,
) {
    val targetZ = when {
        !depthEnabled -> 0.dp
        selected -> SpatialLayerZ.HighlightedCard
        dimmed -> SpatialLayerZ.DimmedNode
        else -> baseZ
    }
    val animatedZ by animateDpAsState(
        targetValue = targetZ,
        animationSpec = spring(dampingRatio = 0.72f, stiffness = 360f),
        label = "cardZ",
    )
    val animatedScale by animateFloatAsState(
        targetValue = if (selected) 1.045f else if (dimmed) 0.97f else 1f,
        animationSpec = spring(dampingRatio = 0.74f, stiffness = 400f),
        label = "cardScale",
    )
    val animatedAlpha by animateFloatAsState(
        targetValue = if (dimmed) 0.45f else 1f,
        animationSpec = spring(stiffness = Spring.StiffnessMedium),
        label = "cardAlpha",
    )

    val driftColor = driftDisplayColor(driftState)
    val driftGlowPulse = if (driftState == "red" || driftState == "light_red") {
        val transition = rememberInfiniteTransition(label = "driftGlow")
        transition.animateFloat(
            initialValue = if (driftState == "red") 0.45f else 0.28f,
            targetValue = if (driftState == "red") 1.0f else 0.62f,
            animationSpec = infiniteRepeatable(
                animation = tween(durationMillis = if (driftState == "red") 750 else 1500),
                repeatMode = RepeatMode.Reverse,
            ),
            label = "driftPulseAlpha",
        ).value
    } else {
        0f
    }
    val fillTint = when {
        driftColor.alpha > 0f -> driftColor.copy(alpha = if (driftState == "red") 0.14f + 0.14f * driftGlowPulse else 0.10f + 0.06f * driftGlowPulse)
        selected && accent != null -> accent.copy(alpha = 0.22f)
        selected -> PicoTheme.colorScheme.interaction.copy(alpha = 0.22f)
        else -> PicoTheme.colorScheme.fillSecondary
    }
    val borderColor = when {
        highlighted -> Color.White
        driftColor.alpha > 0f -> driftColor.copy(alpha = (0.65f + 0.35f * driftGlowPulse).coerceIn(0f, 1f))
        selected -> accent ?: PicoTheme.colorScheme.interaction
        accent != null -> accent.copy(alpha = 0.52f)
        else -> PicoTheme.colorScheme.dividerLine
    }

    var chain = modifier
        .drawBehind {
            if (driftColor.alpha > 0f) {
                // Multi-layer luminous outer glow halo for red / light-red drifted cards
                val outerExpand = (if (driftState == "red") 14.dp else 8.dp).toPx()
                val innerExpand = (if (driftState == "red") 6.dp else 3.5.dp).toPx()
                drawRoundRect(
                    color = driftColor.copy(alpha = (if (driftState == "red") 0.32f else 0.18f) * driftGlowPulse),
                    topLeft = Offset(-outerExpand, -outerExpand),
                    size = androidx.compose.ui.geometry.Size(size.width + outerExpand * 2f, size.height + outerExpand * 2f),
                    cornerRadius = CornerRadius(24.dp.toPx()),
                )
                drawRoundRect(
                    color = driftColor.copy(alpha = (if (driftState == "red") 0.52f else 0.28f) * driftGlowPulse),
                    topLeft = Offset(-innerExpand, -innerExpand),
                    size = androidx.compose.ui.geometry.Size(size.width + innerExpand * 2f, size.height + innerExpand * 2f),
                    cornerRadius = CornerRadius(20.dp.toPx()),
                )
            }
            if (driftColor.alpha > 0f || highlighted) {
                val color = if (highlighted) Color.White else driftColor
                drawRoundRect(
                    color = color,
                    topLeft = Offset.Zero,
                    size = androidx.compose.ui.geometry.Size(6.dp.toPx(), size.height),
                    cornerRadius = CornerRadius(3.dp.toPx()),
                )
            }
        }
        .zOffset { animatedZ.toPx() }
        .graphicsLayer {
            scaleX = animatedScale
            scaleY = animatedScale
            alpha = animatedAlpha
        }
        .clip(shape)

    chain = if (useFrostedGlass) {
        chain
            .backgroundMaterial(
                enable = true,
                style = if (selected) Material.Thick else Material.Thin,
                highlight = if (selected) MaterialHighlight.Visible else MaterialHighlight.Automatic,
            )
            .background(fillTint)
    } else {
        chain.background(fillTint)
    }

    chain = chain.border(
        width = if (highlighted) 3.dp else if (driftColor.alpha > 0f) 2.6.dp else if (selected) 2.dp else 1.dp,
        color = borderColor,
        shape = shape,
    )

    if (onClick != null) {
        chain = chain
            .spatialHoverEffect { hover ->
                animation(hoverSpring(dampingRatio = 0.78f, stiffness = 900f, delayMillis = 0)) {
                    scale(if (hover.isActive) 1.035f else 1f, origin = TransformOrigin.Center)
                    offset(x = 0.dp, y = if (hover.isActive) (-3).dp else 0.dp)
                    clipShape(shape, size = hover.size)
                }
            }
            .clickable(onClick = onClick)
    }

    Box(modifier = chain, content = content)
}
