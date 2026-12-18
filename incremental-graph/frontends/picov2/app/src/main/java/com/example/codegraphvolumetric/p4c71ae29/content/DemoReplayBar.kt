package com.example.codegraphvolumetric.p4c71ae29.content

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.codegraphvolumetric.p4c71ae29.connection.DemoFrame
import com.example.codegraphvolumetric.p4c71ae29.connection.DemoStage

private val Red = Color(0xFFFF4D4F)
private val LightRed = Color(0xFFFFA39E)
private val Cyan = Color(0xFF5CE1E6)
private val Panel = Color(0xE6101824)

/**
 * Large-type control strip for the offline replay. Only tap targets, no drag or pinch, so it works
 * the same with a ray pointer in the emulator and with hands on a headset.
 */
@Composable
fun DemoReplayBar(
    stages: List<DemoStage>,
    index: Int,
    frame: DemoFrame?,
    playing: Boolean,
    onPrev: () -> Unit,
    onNext: () -> Unit,
    onTogglePlay: () -> Unit,
    onExit: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val accent = when {
        (frame?.redCount ?: 0) > 0 -> Red
        (frame?.lightRedCount ?: 0) > 0 -> LightRed
        else -> Cyan
    }
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(28.dp))
            .background(Panel)
            .padding(horizontal = 36.dp, vertical = 24.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            Text(
                text = "演示回放 ${index + 1}/${stages.size}",
                color = Color(0xFFB8C4D6),
                fontSize = 22.sp,
            )
            Text(
                text = stages.getOrNull(index)?.label.orEmpty(),
                color = accent,
                fontSize = 34.sp,
                fontWeight = FontWeight.Bold,
            )
        }
        Text(text = stages.getOrNull(index)?.caption.orEmpty(), color = Color.White, fontSize = 26.sp)
        if (frame != null && (frame.redCount > 0 || frame.lightRedCount > 0)) {
            Text(
                text = buildString {
                    if (frame.redCount > 0) append("偏离 ${frame.redCount} 处（红）")
                    if (frame.lightRedCount > 0) append("  已暂缓 ${frame.lightRedCount} 处（浅红）")
                    if (frame.driftHeadline.isNotBlank()) append("  ·  ${frame.driftHeadline}")
                },
                color = accent,
                fontSize = 26.sp,
                fontWeight = FontWeight.SemiBold,
            )
        }
        if (frame != null && frame.stage.changedFiles.isNotEmpty()) {
            Text(
                text = "AI 刚修改了 " + frame.stage.changedFiles.take(2).joinToString("、"),
                color = Cyan,
                fontSize = 24.sp,
            )
        }
        Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            BarButton("◀ 上一步", index > 0, onPrev)
            BarButton(if (playing) "⏸ 暂停" else "▶ 自动播放", true, onTogglePlay)
            BarButton("下一步 ▶", index < stages.size - 1, onNext)
            BarButton("退出演示", true, onExit)
        }
    }
}

@Composable
private fun BarButton(text: String, enabled: Boolean, onClick: () -> Unit) {
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(18.dp))
            .background(if (enabled) Color(0xFF1F3A5F) else Color(0xFF2A2F38))
            .clickable(enabled = enabled, onClick = onClick)
            .padding(horizontal = 28.dp, vertical = 16.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(text = text, color = if (enabled) Color.White else Color(0xFF7A8494), fontSize = 26.sp)
    }
}

// Plain foundation text: size is explicit so headset legibility never depends on theme defaults.
@Composable
private fun Text(
    text: String,
    color: Color,
    fontSize: TextUnit,
    fontWeight: FontWeight = FontWeight.Normal,
) {
    BasicText(text = text, style = TextStyle(color = color, fontSize = fontSize, fontWeight = fontWeight))
}
