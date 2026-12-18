package com.example.codegraphandroid.visualization

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.animateFloat
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.dp
import kotlin.math.cos
import kotlin.math.sin

/**
 * A restrained native background motion layer for code diagrams.
 * It uses one Canvas and eight deterministic particles so the visual stays
 * legible while the scene has a sense of depth and activity.
 */
@Composable
fun AnimatedBackdrop(
    modifier: Modifier = Modifier,
    dark: Boolean = isSystemInDarkTheme(),
    content: @Composable BoxScope.() -> Unit,
) {
    val transition = rememberInfiniteTransition(label = "diagram-background")
    val phase by transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(14_000, easing = LinearEasing),
            repeatMode = RepeatMode.Restart,
        ),
        label = "diagram-background-phase",
    )
    val seed = remember {
        listOf(
            Triple(.10f, .18f, .22f), Triple(.84f, .16f, .31f),
            Triple(.21f, .78f, .27f), Triple(.79f, .79f, .37f),
            Triple(.51f, .35f, .18f), Triple(.42f, .88f, .29f),
            Triple(.92f, .52f, .25f), Triple(.06f, .52f, .34f),
        )
    }
    Box(modifier = modifier) {
        Canvas(Modifier.fillMaxSize()) {
            val base = if (dark) Color(0xFF11131C) else Color(0xFFF5F5FA)
            val haze = if (dark) Color(0xFF2B2853) else Color(0xFFE5E0FA)
            val accent = if (dark) Color(0xFFB5A8FF) else Color(0xFF6855B7)
            drawRect(
                brush = Brush.linearGradient(
                    colors = if (dark) listOf(base, Color(0xFF171B2A), base) else listOf(base, Color(0xFFF8F7FD), base),
                    start = Offset.Zero,
                    end = Offset(size.width, size.height),
                ),
            )
            val minSide = size.minDimension
            seed.forEachIndexed { index, (x, y, radius) ->
                val orbit = phase * (if (index % 2 == 0) 1f else -1f) * (0.55f + index * .025f)
                val px = (x + sin(orbit + index) * .045f).coerceIn(0f, 1f) * size.width
                val py = (y + cos(orbit * .83f + index) * .035f).coerceIn(0f, 1f) * size.height
                val pulse = .72f + .28f * sin(phase * (2f * Math.PI.toFloat()) + index).coerceIn(-1f, 1f)
                drawCircle(
                    color = haze.copy(alpha = if (dark) .16f * pulse else .20f * pulse),
                    radius = minSide * radius * .42f,
                    center = Offset(px, py),
                )
                drawCircle(
                    color = accent.copy(alpha = if (dark) .11f * pulse else .065f * pulse),
                    radius = minSide * radius * .14f,
                    center = Offset(px, py),
                )
            }
            val sweepX = phase * size.width * 1.35f - size.width * .18f
            drawLine(
                color = accent.copy(alpha = if (dark) .10f else .055f),
                start = Offset(sweepX, 0f),
                end = Offset(sweepX - size.height * .36f, size.height),
                strokeWidth = 1.2.dp.toPx(),
            )
            val spacing = 54.dp.toPx()
            val grid = if (dark) Color(0xFF8F87C8) else Color(0xFF7166A3)
            var gx = spacing / 2f
            while (gx < size.width) {
                drawLine(grid.copy(alpha = if (dark) .055f else .035f), Offset(gx, 0f), Offset(gx, size.height), 1.dp.toPx(), pathEffect = null)
                gx += spacing
            }
            var gy = spacing / 2f
            while (gy < size.height) {
                drawLine(grid.copy(alpha = if (dark) .055f else .035f), Offset(0f, gy), Offset(size.width, gy), 1.dp.toPx(), pathEffect = null)
                gy += spacing
            }
            drawCircle(
                color = accent.copy(alpha = if (dark) .16f else .08f),
                radius = 4.dp.toPx(),
                center = Offset(sweepX.coerceIn(0f, size.width), size.height * .2f),
                style = Stroke(width = 1.2.dp.toPx()),
            )
        }
        content()
    }
}

