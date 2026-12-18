package com.example.codegraphandroid.visualization

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private enum class MessageStyle(val legend: String, val color: Color, val dashed: Boolean = false) {
    Call("调用", Color(0xFF4F46E5)),
    Emphasis("重点调用", Color(0xFF312E81)),
    Return("返回", Color(0xFF087F74), true),
    Security("安全检查", Color(0xFFBE365F)),
    Dashed("虚线消息", Color(0xFF64748B), true),
}

private fun SequenceMessage.style() = when (variant) {
    "return", "response" -> MessageStyle.Return
    "security", "error", "warning" -> MessageStyle.Security
    "emphasis" -> MessageStyle.Emphasis
    "dashed" -> MessageStyle.Dashed
    else -> MessageStyle.Call
}

@Composable
internal fun SequenceGraphView(diagram: SequenceDiagram, modifier: Modifier) {
    val actors = diagram.participants
    val index = remember(actors) { actors.mapIndexed { i, actor -> actor.id to i }.toMap() }
    val messages = remember(diagram.messages) { diagram.messages.sortedBy { it.y } }
    val colors = MaterialTheme.colorScheme
    val dark = colors.background.luminance() < 0.5f
    fun messageColor(style: MessageStyle): Color = when (style) {
        MessageStyle.Call -> colors.primary
        MessageStyle.Emphasis -> if (dark) Color(0xFFE2D8FF) else Color(0xFF312E81)
        MessageStyle.Return -> colors.secondary
        MessageStyle.Security -> colors.error
        MessageStyle.Dashed -> colors.onSurfaceVariant
    }
    Column(modifier.padding(horizontal = 24.dp, vertical = 16.dp)) {
        DiagramSummary(diagram.envelope.title, "${actors.size} 个参与者 · ${messages.size} 条消息")
        if (actors.isEmpty()) return@Column
        Spacer(Modifier.height(16.dp))
        BoxWithConstraints(Modifier.fillMaxWidth().weight(1f)) {
            val scale = LocalDensity.current.fontScale.coerceAtLeast(1f)
            val cell = maxOf(110.dp * scale, maxWidth / actors.size)
            val width = cell * actors.size
            val head = 58.dp * scale
            val row = maxOf(44.dp * scale, (maxHeight - head - 14.dp) / messages.size.coerceAtLeast(1))
            val height = head + row * messages.size + 14.dp
            fun pos(i: Int) = cell * (i + 0.5f)
            fun baseline(i: Int) = head + row * (i + 0.8f)

            Box(Modifier.fillMaxSize().horizontalScroll(rememberScrollState()).verticalScroll(rememberScrollState())) {
                Box(Modifier.size(width, height)) {
                    Canvas(Modifier.fillMaxSize()) {
                        val dash = PathEffect.dashPathEffect(floatArrayOf(4.dp.toPx(), 5.dp.toPx()))
                        actors.indices.forEach { i ->
                            val x = pos(i).toPx()
                            val end = Offset(x, size.height - 4.dp.toPx())
                            drawLine(colors.onSurfaceVariant.copy(alpha = if (dark) 0.56f else 0.42f), Offset(x, head.toPx()), end, 1.dp.toPx(), pathEffect = dash)
                            drawCircle(colors.onSurfaceVariant.copy(alpha = if (dark) 0.76f else 0.58f), 3.dp.toPx(), end)
                        }
                        messages.forEachIndexed { i, message ->
                            val from = index[message.from] ?: return@forEachIndexed
                            val to = index[message.to] ?: return@forEachIndexed
                            val style = message.style()
                            drawMessage(pos(from).toPx(), pos(to).toPx(), baseline(i).toPx(), style, messageColor(style))
                        }
                    }
                    actors.forEachIndexed { i, actor ->
                        val color = when (actor.type) {
                            "external" -> colors.secondary
                            "frontend" -> colors.primary
                            "security" -> colors.error
                            else -> colors.primary
                        }
                        val shape = RoundedCornerShape(10.dp)
                        Column(
                            Modifier.offset(x = cell * i + 4.dp).size(cell - 8.dp, head)
                                .background(color.copy(alpha = 0.06f), shape)
                                .border(1.dp, color.copy(alpha = 0.24f), shape).padding(horizontal = 4.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(3.dp, Alignment.CenterVertically),
                        ) {
                            Text(actor.label, color = color, fontSize = 13.sp, lineHeight = 17.sp,
                                fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            if (actor.sublabel.isNotBlank()) {
                                Text(actor.sublabel, color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    fontSize = 10.sp, lineHeight = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }
                    messages.forEachIndexed { i, message ->
                        val from = index[message.from] ?: return@forEachIndexed
                        val to = index[message.to] ?: return@forEachIndexed
                        val style = message.style()
                        // Keep a short hop's label centered over its arrow, even when it spans both columns.
                        val mid = (pos(from) + pos(to)) / 2
                        val half = minOf(mid, width - mid)
                        Box(
                            Modifier.offset(x = mid - half, y = baseline(i) - 28.dp * scale)
                                .size(half * 2, 24.dp * scale),
                            contentAlignment = Alignment.Center,
                        ) {
                            Row(
                                Modifier.background(colors.surfaceContainerHigh, RoundedCornerShape(6.dp))
                                    .padding(horizontal = 5.dp).clearAndSetSemantics {
                                        contentDescription = "第${i + 1}步，${actors[from].label} 到 ${actors[to].label}，${style.legend}，${message.label}"
                                    },
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                Text((i + 1).toString().padStart(2, '0'),
                                    Modifier.background(colors.primary.copy(alpha = if (dark) 0.24f else 0.12f), RoundedCornerShape(5.dp))
                                        .padding(horizontal = 4.dp, vertical = 1.dp),
                                    color = colors.primary, fontSize = 11.sp, lineHeight = 15.sp, fontWeight = FontWeight.Bold)
                                Text(message.label, fontSize = 13.sp, lineHeight = 18.sp, maxLines = 1,
                                    color = MaterialTheme.colorScheme.onSurface, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }
                }
            }
        }
        Row(Modifier.fillMaxWidth().padding(top = 10.dp), horizontalArrangement = Arrangement.spacedBy(20.dp, Alignment.CenterHorizontally)) {
            messages.map { it.style() }.distinct().forEach { style ->
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Canvas(Modifier.size(32.dp, 14.dp)) { drawMessage(0f, size.width, center.y, style, messageColor(style)) }
                    Text(style.legend, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}

private fun DrawScope.drawMessage(fromX: Float, toX: Float, y: Float, style: MessageStyle, color: Color) {
    val thickness = if (style == MessageStyle.Emphasis) 2.5.dp.toPx() else 1.6.dp.toPx()
    val effect = if (style.dashed) PathEffect.dashPathEffect(floatArrayOf(6.dp.toPx(), 4.dp.toPx())) else null
    val self = fromX == toX
    val dir = if (self) (if (fromX > center.x) 1f else -1f) else if (toX > fromX) 1f else -1f
    val endY = if (self) y + 12.dp.toPx() else y
    val line = Path().apply {
        moveTo(fromX, y)
        if (self) {
            val loopX = fromX - dir * 32.dp.toPx()
            lineTo(loopX, y)
            lineTo(loopX, endY)
        }
        lineTo(toX - dir * 2.dp.toPx(), endY)
    }
    drawPath(line, color, style = Stroke(width = thickness, pathEffect = effect))
    val backX = toX - dir * 8.dp.toPx()
    val arrow = Path().apply {
        moveTo(backX, endY - 4.dp.toPx())
        lineTo(toX, endY)
        lineTo(backX, endY + 4.dp.toPx())
        if (!style.dashed) close()
    }
    if (style.dashed) drawPath(arrow, color, style = Stroke(width = thickness))
    else drawPath(arrow, color)
}
