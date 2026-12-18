package com.example.codegraphvolumetric.p4c71ae29.console

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.codegraphvolumetric.p4c71ae29.NIGHT_STAGE_ID
import com.pico.spatial.ui.design.windows.Subwindow
import com.pico.spatial.ui.design.windows.SubwindowPlacement
import com.pico.spatial.ui.platform.containers.LocalSpatialNavigator
import com.pico.spatial.ui.platform.containers.StageStyle
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

// One night palette for every window. Sizes are deliberately large: text must survive a headset.
private val NightTop = Color(0xFF0A101C)
private val NightBottom = Color(0xFF0F1A2B)
private val CardBg = Color(0xFF131F33)
private val Edge = Color(0xFF2A3A55)
private val Ink = Color(0xFFE8EEF8)
private val Muted = Color(0xFF93A6C2)
private val Accent = Color(0xFF5CE1E6)
private val Red = Color(0xFFEF4444)
private val RedBg = Color(0xFF301418)
private val LightRed = Color(0xFFFCA5A5)
private val LightRedBg = Color(0xFF2B2024)
private val FlashBg = Color(0xFF1B3A5C)

private fun stateColor(state: String) = when (state) {
    "red" -> Red
    "light_red" -> LightRed
    else -> Edge
}

@Composable
private fun CText(
    text: String,
    size: TextUnit,
    color: Color = Ink,
    weight: FontWeight = FontWeight.Normal,
    maxLines: Int = Int.MAX_VALUE,
) {
    BasicText(
        text = text,
        maxLines = maxLines,
        overflow = TextOverflow.Ellipsis,
        style = TextStyle(color = color, fontSize = size, fontWeight = weight),
    )
}

@Composable
private fun Panel(title: String, badge: String?, modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(36.dp))
            .background(Brush.verticalGradient(listOf(NightTop, NightBottom)))
            .border(2.dp, Edge, RoundedCornerShape(36.dp))
            .padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(18.dp)) {
            CText(title, 30.sp, Ink, FontWeight.Bold)
            if (badge != null) CText(badge, 20.sp, Accent, maxLines = 1)
        }
        content()
    }
}

@Composable
private fun NodeCard(node: ConsoleNode, flashing: Boolean, selected: Boolean) {
    val shape = RoundedCornerShape(24.dp)
    val bg = when {
        flashing -> FlashBg
        node.state == "red" -> RedBg
        node.state == "light_red" -> LightRedBg
        else -> CardBg
    }
    val border = when {
        selected -> Accent
        flashing -> Color.White
        else -> stateColor(node.state)
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(if (selected) FlashBg else bg)
            .border(if (node.state == "none" && !flashing && !selected) 2.dp else 4.dp, border, shape)
            .clickable { ConsoleStore.select(node.label) }
            .padding(horizontal = 22.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) {
            CText(node.label, 28.sp, Ink, FontWeight.Bold, maxLines = 1)
            when (node.state) {
                "red" -> CText("偏离", 22.sp, Red, FontWeight.Bold)
                "light_red" -> CText("已暂缓", 22.sp, LightRed, FontWeight.Bold)
            }
        }
        if (node.sub.isNotBlank()) CText(node.sub, 20.sp, Muted, maxLines = 2)
        if (node.reason.isNotBlank()) CText(node.reason, 20.sp, if (node.state == "red") Red else LightRed, maxLines = 2)
    }
}

@Composable
private fun Chip(text: String, color: Color, hot: Boolean) {
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(14.dp))
            .background(if (hot) FlashBg else CardBg)
            .border(if (hot) 3.dp else 2.dp, color, RoundedCornerShape(14.dp))
            .clickable { ConsoleStore.select(text) }
            .padding(horizontal = 16.dp, vertical = 8.dp),
    ) { CText(text, 20.sp, Ink, FontWeight.SemiBold, maxLines = 1) }
}

/** One dependency as `[from] ──▶ [to]`; a forbidden one is drawn in red. */
@Composable
private fun EdgeRow(edge: ConsoleEdge, selected: String?) {
    val color = when (edge.state) { "red" -> Red; "light_red" -> LightRed; else -> Accent }
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
        Chip(edge.from, if (edge.state == "none") Edge else color, edge.from == selected)
        CText(if (edge.state == "none") "──▶" else "━━▶", 24.sp, color, FontWeight.Bold)
        Chip(edge.to, if (edge.state == "none") Edge else color, edge.to == selected)
        if (edge.label.isNotBlank()) CText(edge.label, 18.sp, Muted, maxLines = 1)
    }
}

/** Center window: what the code actually looks like now. */
@Composable
fun ActualArchitecturePanel(modifier: Modifier = Modifier) {
    val state by ConsoleStore.state.collectAsState()

    Panel("实际架构", if (state.mode == ConsoleMode.Live) "● 实时" else "◌ 模拟后端", modifier) {
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            if (state.actual.isEmpty()) CText(state.sourceLabel, 28.sp, Muted)
            state.actual.forEach { NodeCard(it, it.label in state.flashLabels, it.label == state.selected) }
            if (state.edges.isNotEmpty()) {
                CText("依赖", 22.sp, Muted, FontWeight.Bold)
                state.edges.forEach { EdgeRow(it, state.selected) }
            }
        }
        state.notice?.let { CText(it, 26.sp, Accent, FontWeight.Bold) }
    }
}

/** Left window: what the user intended. */
@Composable
fun IdealArchitecturePanel(modifier: Modifier = Modifier) {
    val state by ConsoleStore.state.collectAsState()
    Panel("理想架构", "你定下的蓝图", modifier) {
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            if (state.ideal.isEmpty()) CText("还没有理想架构", 28.sp, Muted)
            state.ideal.forEach { NodeCard(it, it.label in state.flashLabels, it.label == state.selected) }
        }
    }
}

/** Right window: a real flow the backend tracks in the code. */
@Composable
fun TrackedSequencePanel(modifier: Modifier = Modifier) {
    val state by ConsoleStore.state.collectAsState()
    Panel("追踪时序", null, modifier) {
        if (state.seqTitle.isNotBlank()) CText(state.seqTitle, 20.sp, Accent, maxLines = 2)
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (state.seqRows.isEmpty()) CText("还没有被追踪的流程", 24.sp, Muted)
            state.seqRows.forEachIndexed { index, row ->
                val fresh = index >= state.seqNewFrom
                val redRow = row.from in state.seqRed || row.to in state.seqRed
                val picked = state.selected != null && (row.from == state.selected || row.to == state.selected)
                val color = when {
                    fresh -> Accent
                    redRow -> Red
                    row.isReturn -> Muted
                    else -> Ink
                }
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(16.dp))
                        .background(if (fresh || picked) FlashBg else CardBg)
                        .border(if (picked) 3.dp else 0.dp, if (picked) Accent else Color.Transparent, RoundedCornerShape(16.dp))
                        .padding(horizontal = 18.dp, vertical = 10.dp),
                ) {
                    CText("${row.from} → ${row.to}", 18.sp, if (redRow) Red else Muted, maxLines = 1)
                    CText(row.label, 22.sp, color, if (fresh) FontWeight.Bold else FontWeight.Normal, maxLines = 1)
                }
            }
        }
    }
}

@Composable
private fun DockButton(text: String, enabled: Boolean = true, accent: Color = Accent, onClick: () -> Unit) {
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(22.dp))
            .background(if (enabled) Color(0xFF1B2D4A) else Color(0xFF1A2230))
            .border(2.dp, if (enabled) accent else Edge, RoundedCornerShape(22.dp))
            .clickable(enabled = enabled, onClick = onClick)
            .height(58.dp)
            .padding(horizontal = 22.dp),
        contentAlignment = Alignment.Center,
    ) {
        CText(text, 22.sp, if (enabled) Ink else Muted, FontWeight.SemiBold)
    }
}

/** Bottom window: the story line, the controls and the day/night switch. */
@Composable
fun ControlDockPanel(modifier: Modifier = Modifier, onOpenTree: () -> Unit = {}) {
    val state by ConsoleStore.state.collectAsState()
    val night = LocalSpatialNavigator.current
    var dim by remember { mutableStateOf(true) }
    val scope = rememberCoroutineScope()
    val mock = state.mode == ConsoleMode.Mock
    val accent = when {
        state.redCount > 0 -> Red
        state.lightCount > 0 -> LightRed
        else -> Accent
    }

    Panel(
        title = if (mock && state.stageCount > 0) "${state.stageIndex + 1}/${state.stageCount}  ${state.stageLabel}" else "RepoSpace",
        badge = state.sourceLabel,
        modifier = modifier,
    ) {
        if (state.caption.isNotBlank()) CText(state.caption, 20.sp, Ink, maxLines = 1)
        val line = when {
            state.redCount > 0 -> "偏离 ${state.redCount} 处  ${state.headline}"
            state.lightCount > 0 -> "已暂缓 ${state.lightCount} 处  ${state.headline}"
            else -> "架构与理想一致"
        }
        CText(line, 24.sp, accent, FontWeight.Bold, maxLines = 2)
        state.selected?.let { name ->
            val node = state.actual.firstOrNull { it.label == name } ?: state.ideal.firstOrNull { it.label == name }
            val detail = node?.reason?.ifBlank { node.sub }.orEmpty()
            CText("已选 $name  $detail", 20.sp, Accent, maxLines = 2)
        } ?: CText("点任意卡片，三块面板会一起高亮它", 20.sp, Muted, maxLines = 1)
        Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            if (mock) {
                DockButton("◀", state.stageIndex > 0) { ConsoleStore.prev() }
                DockButton(if (state.playing) "⏸" else "▶") { ConsoleStore.togglePlay() }
                DockButton("▶|", state.stageIndex < state.stageCount - 1) { ConsoleStore.next() }
            }
            DockButton("暂缓", state.redCount > 0, Red) { ConsoleStore.defer() }
            if (mock) DockButton("重连后端") { ConsoleStore.reconnect() }
            DockButton("3D 树") { onOpenTree() }
            DockButton(if (dim) "☀ 日间" else "☾ 夜间") {
                dim = !dim
                // In a coroutine so it compiles whether or not the SDK call suspends.
                scope.launch {
                    runCatching {
                        if (dim) night.openStage(id = NIGHT_STAGE_ID, style = StageStyle.Mixed) else night.closeStage()
                    }
                }
            }
        }
    }
}

/**
 * Main window: the actual architecture and the controls. The ideal architecture and the tracked flow are
 * attached Subwindows, positioned by the system beside it (the SDK's own multi-window mechanism), and the
 * 3D dependency tree opens as a separate window where the system places new windows.
 */
@Composable
fun ConsoleScreen(onOpenTree: () -> Unit) {
    val night = LocalSpatialNavigator.current
    LaunchedEffect(Unit) {
        runCatching { night.openStage(id = NIGHT_STAGE_ID, style = StageStyle.Mixed) }
        delay(1_200)
        onOpenTree()
    }

    Subwindow(placement = SubwindowPlacement.Left) {
        IdealArchitecturePanel(Modifier.fillMaxSize().padding(8.dp))
    }
    Subwindow(placement = SubwindowPlacement.Right) {
        TrackedSequencePanel(Modifier.fillMaxSize().padding(8.dp))
    }

    Column(
        modifier = Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        ActualArchitecturePanel(Modifier.weight(1f).fillMaxWidth())
        ControlDockPanel(Modifier.fillMaxWidth().height(290.dp), onOpenTree)
    }
}
