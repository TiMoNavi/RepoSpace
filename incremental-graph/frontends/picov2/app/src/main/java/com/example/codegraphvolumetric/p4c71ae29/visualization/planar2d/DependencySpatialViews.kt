package com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d

import android.graphics.Paint
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.pico.spatial.ui.design.Button
import com.pico.spatial.ui.design.ButtonDefaults
import com.pico.spatial.ui.design.PicoTheme
import com.pico.spatial.ui.design.Text
import com.pico.spatial.ui.foundation.layout.zOffset
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

private val cycleAccent = Color(0xFFFF6482)

@Composable
internal fun DependencyCycleSpatialView(
    diagram: DependencyCycleDiagram,
    depthEnabled: Boolean,
    onInspectNode: (NodeInspection?) -> Unit,
    modifier: Modifier = Modifier,
) {
    val components = diagram.components
    val moduleToComponent = diagram.moduleToComponent
    var selectedModule by remember(diagram.envelope.rawJson) { mutableStateOf<String?>(null) }
    val orderedModules = remember(diagram.modules, components) {
        val cyclicIds = components.flatMapTo(mutableSetOf(), StrongComponent::moduleIds)
        val cyclic = components.flatMap { comp ->
            comp.moduleIds.mapNotNull { id -> diagram.modules.firstOrNull { it.id == id } }
        }
        cyclic + diagram.modules.filter { it.id !in cyclicIds }.sortedBy { it.label.lowercase() }
    }
    if (orderedModules.isEmpty()) return

    val ringBoxSize = 780.dp
    val centerX = ringBoxSize.value / 2f
    val centerY = ringBoxSize.value / 2f
    val radiusVal = ringBoxSize.value * 0.37f
    val positions = remember(orderedModules) {
        orderedModules.mapIndexed { index, _ ->
            val angle = -PI / 2.0 + 2.0 * PI * index / orderedModules.size
            Offset(
                x = centerX + cos(angle).toFloat() * radiusVal,
                y = centerY + sin(angle).toFloat() * radiusVal,
            )
        }
    }
    val positionById = remember(orderedModules, positions) {
        orderedModules.mapIndexed { index, m -> m.id to positions[index] }.toMap()
    }
    val cycleNodeIds = moduleToComponent.keys
    val ringLineColor = PicoTheme.colorScheme.dividerLine
    val defaultEdgeColor = PicoTheme.colorScheme.labelTertiary
    val activeEdgeColor = PicoTheme.colorScheme.interaction

    Row(
        modifier = modifier,
        horizontalArrangement = Arrangement.spacedBy(28.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(ringBoxSize)) {
            Canvas(
                modifier = Modifier
                    .fillMaxSize()
                    .zOffset { (if (depthEnabled) SpatialLayerZ.EdgeCanvas else 0.dp).toPx() },
            ) {
                val center = Offset(size.width / 2f, size.height / 2f)
                drawCircle(
                    color = ringLineColor,
                    radius = size.minDimension * 0.37f,
                    center = center,
                    style = Stroke(width = 1.4.dp.toPx()),
                )
                val selectedEdges = selectedModule?.let { id ->
                    diagram.edges.filter { it.fromModule == id || it.toModule == id }.mapTo(mutableSetOf()) { it.fromModule to it.toModule }
                }
                diagram.edges.forEachIndexed { edgeIndex, edge ->
                    val fromDp = positionById[edge.fromModule] ?: return@forEachIndexed
                    val toDp = positionById[edge.toModule] ?: return@forEachIndexed
                    val from = Offset(fromDp.x.dp.toPx(), fromDp.y.dp.toPx())
                    val to = Offset(toDp.x.dp.toPx(), toDp.y.dp.toPx())
                    val dx = to.x - from.x
                    val dy = to.y - from.y
                    val len = sqrt(dx * dx + dy * dy).coerceAtLeast(1f)
                    val ux = dx / len
                    val uy = dy / len
                    val nodeRadius = 21.dp.toPx()
                    val start = Offset(from.x + ux * nodeRadius, from.y + uy * nodeRadius)
                    val end = Offset(to.x - ux * nodeRadius, to.y - uy * nodeRadius)
                    val isComponentEdge = moduleToComponent[edge.fromModule] != null &&
                        moduleToComponent[edge.fromModule] == moduleToComponent[edge.toModule]
                    val isSelected = selectedEdges?.contains(edge.fromModule to edge.toModule) == true
                    val alpha = when {
                        selectedModule != null && isSelected -> 0.96f
                        selectedModule != null -> 0.08f
                        isComponentEdge -> 0.88f
                        else -> 0.30f
                    }
                    val color = when {
                        isSelected -> activeEdgeColor
                        isComponentEdge -> cycleAccent
                        else -> defaultEdgeColor
                    }.copy(alpha = alpha)
                    val perp = Offset(-uy, ux)
                    val bend = (((edgeIndex % 7) - 3) * 8.dp.toPx()) + if (edgeIndex % 2 == 0) 16.dp.toPx() else -16.dp.toPx()
                    val ctrl = Offset(center.x + perp.x * bend, center.y + perp.y * bend)
                    val path = Path().apply {
                        moveTo(start.x, start.y)
                        quadraticTo(ctrl.x, ctrl.y, end.x, end.y)
                    }
                    val stroke = (1.2f + ln(edge.importCount + 1f) * 0.82f).coerceAtMost(4.8f).dp.toPx()
                    drawPath(path, color = color, style = Stroke(width = stroke))
                    val txRaw = end.x - ctrl.x
                    val tyRaw = end.y - ctrl.y
                    val tLen = sqrt(txRaw * txRaw + tyRaw * tyRaw).coerceAtLeast(1f)
                    val tx = txRaw / tLen
                    val ty = tyRaw / tLen
                    val arrowBase = Offset(end.x - tx * 8.dp.toPx(), end.y - ty * 8.dp.toPx())
                    val arrow = Path().apply {
                        moveTo(end.x, end.y)
                        lineTo(arrowBase.x - ty * 4.5.dp.toPx(), arrowBase.y + tx * 4.5.dp.toPx())
                        lineTo(arrowBase.x + ty * 4.5.dp.toPx(), arrowBase.y - tx * 4.5.dp.toPx())
                        close()
                    }
                    drawPath(arrow, color)
                }
            }

            orderedModules.forEachIndexed { index, module ->
                val point = positions[index]
                val isCycle = module.id in cycleNodeIds
                val isSelected = module.id == selectedModule
                val accent = if (isCycle) cycleAccent else Color(0xFF7D9BFF)

                val cycleDrift = module.driftState.takeIf { it != "none" }
                    ?: if (isCycle || index % 3 == 0) LocalMockDriftState.current else "none"
                SpatialLayeredCard(
                    selected = isSelected,
                    dimmed = selectedModule != null && !isSelected && diagram.edges.none {
                        (it.fromModule == selectedModule && it.toModule == module.id) ||
                            (it.toModule == selectedModule && it.fromModule == module.id)
                    },
                    depthEnabled = depthEnabled,
                    accent = accent,
                    driftState = cycleDrift,
                    shape = CircleShape,
                    onClick = {
                        val next = if (isSelected) null else module.id
                        selectedModule = next
                        onInspectNode(
                            next?.let {
                                val sccIdx = moduleToComponent[module.id]
                                NodeInspection(
                                    title = module.label,
                                    subtitle = module.path,
                                    badge = if (sccIdx != null) "SCC 环 #${sccIdx + 1}" else "无环模块",
                                    metrics = listOf(
                                        "文件 / 代码行" to "${module.files} 文件 · ${module.loc} LOC",
                                        "主动依赖 (Fan-Out)" to "${module.fanOut} 个模块",
                                        "被依赖 (Fan-In)" to "${module.fanIn} 次",
                                    ),
                                )
                            },
                        )
                    },
                    modifier = Modifier
                        .offset(x = (point.x - 21).dp, y = (point.y - 21).dp)
                        .size(42.dp)
                        .semantics {
                            contentDescription = "${index + 1}. ${module.path}，出边 ${module.fanOut}，入边 ${module.fanIn}"
                        },
                ) {
                    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        Text(
                            text = (index + 1).toString().padStart(2, '0'),
                            style = PicoTheme.typography.labelMedium,
                            fontWeight = FontWeight.Bold,
                            color = if (isCycle) cycleAccent else PicoTheme.colorScheme.labelPrimary,
                        )
                    }
                }
            }

            val current = orderedModules.firstOrNull { it.id == selectedModule }
            SpatialLayeredCard(
                baseZ = SpatialLayerZ.EdgeBadge,
                depthEnabled = depthEnabled,
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.align(Alignment.Center),
            ) {
                Column(
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(3.dp),
                ) {
                    Text(
                        text = current?.label ?: "模块依赖环",
                        style = PicoTheme.typography.titleSmall,
                        fontWeight = FontWeight.Bold,
                        color = PicoTheme.colorScheme.labelPrimary,
                    )
                    Text(
                        text = if (current == null) "${orderedModules.size} 模块 · ${components.size} 组循环" else "出边 ${current.fanOut} · 入边 ${current.fanIn}",
                        style = PicoTheme.typography.labelSmall,
                        color = PicoTheme.colorScheme.labelSecondary,
                    )
                }
            }
        }

        // Floating SCC summary column next to the ring on the infinite canvas
        Column(
            modifier = Modifier.width(310.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            components.forEachIndexed { index, comp ->
                val labels = comp.moduleIds.mapNotNull { id -> orderedModules.firstOrNull { it.id == id }?.label }
                val count = diagram.edges.filter { it.fromModule in comp.moduleIds && it.toModule in comp.moduleIds }
                    .sumOf(ModuleDependency::importCount)
                SpatialLayeredCard(
                    depthEnabled = depthEnabled,
                    accent = cycleAccent,
                    shape = RoundedCornerShape(16.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(
                            text = "强连通环 #${index + 1} · $count 次导入",
                            style = PicoTheme.typography.labelLarge,
                            color = cycleAccent,
                            fontWeight = FontWeight.Bold,
                        )
                        Text(
                            text = labels.joinToString(" · "),
                            style = PicoTheme.typography.bodySmall,
                            color = PicoTheme.colorScheme.labelPrimary,
                            maxLines = 4,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
        }
    }
}

// ---------------- File-Level Radial Dependency Atlas ----------------

private const val FULL_CIRCLE = (2 * PI).toFloat()
private const val MODULE_ARC_R = 1.48f
private const val SPIKE_BASE_R = 1.06f

private data class AtlasFocus(val module: Int = -1, val file: Int = -1, val function: Int = -1) {
    fun matches(index: Int, moduleIndex: Int): Boolean =
        if (file >= 0) file == index else module == moduleIndex
}

private data class AtlasArc(val start: Float, val sweep: Float) {
    val middle get() = start + sweep * 0.5f
}

private data class RadialGeometry(
    val arcs: List<AtlasArc>,
    val fileAngles: FloatArray,
    val functionAngles: FloatArray,
)

@Composable
internal fun DependencyAtlasSpatialView(
    diagram: DependencyAtlasDiagram,
    depthEnabled: Boolean,
    onInspectNode: (NodeInspection?) -> Unit,
    modifier: Modifier = Modifier,
    onDeferDrift: (String) -> Unit = {},
) {
    val atlas = diagram.atlas
    var focus by remember(atlas.rawJson) { mutableStateOf(AtlasFocus()) }
    val geometry = remember(atlas, focus.module) { buildRadialGeometry(atlas, focus.module) }
    val guideRingColor = PicoTheme.colorScheme.dividerLine
    val inboundColor = PicoTheme.colorScheme.labelSecondary
    val highlightTickColor = PicoTheme.colorScheme.labelPrimary

    fun updateFocus(nextRaw: AtlasFocus) {
        val next = if (focus == nextRaw) AtlasFocus() else nextRaw
        focus = next
        val mod = diagram.graph.modules.getOrNull(next.module)
        val file = atlas.files.getOrNull(next.file)
        val fn = atlas.functions.getOrNull(next.function)
        if (mod == null) {
            onInspectNode(null)
        } else {
            val outgoing = atlas.edges.count { next.matches(it.fromFile, atlas.files[it.fromFile].moduleIndex) && !next.matches(it.toFile, atlas.files[it.toFile].moduleIndex) }
            val incoming = atlas.edges.count { next.matches(it.toFile, atlas.files[it.toFile].moduleIndex) && !next.matches(it.fromFile, atlas.files[it.fromFile].moduleIndex) }
            onInspectNode(
                NodeInspection(
                    title = fn?.name ?: file?.path ?: mod.label,
                    subtitle = mod.path,
                    badge = when {
                        fn != null -> "FUNCTION"
                        file != null -> "FILE"
                        else -> "MODULE"
                    },
                    metrics = listOfNotNull(
                        "模块统计" to "${mod.files} 文件 · ${mod.loc} LOC",
                        "跨边界依赖" to "引用 $outgoing · 被引用 $incoming",
                        fn?.let { "函数复杂度" to "第 ${it.line}–${it.endLine} 行 · 复杂度 ${it.complexity}" },
                    ),
                ),
            )
        }
    }

    Row(
        modifier = modifier,
        horizontalArrangement = Arrangement.spacedBy(24.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            modifier = Modifier
                .size(840.dp)
                .zOffset { (if (depthEnabled) SpatialLayerZ.BaseCard else 0.dp).toPx() }
                .semantics { contentDescription = "文件级依赖放射环图，共 ${atlas.files.size} 个文件" }
                .pointerInput(geometry, focus) {
                    detectTapGestures { tap ->
                        val center = Offset(size.width / 2f, size.height / 2f)
                        updateFocus(hitTestAtlas(atlas, geometry, tap - center, atlasRadius(min(size.width, size.height).toFloat())))
                    }
                }
                .drawWithCache {
                    val center = Offset(size.width / 2f, size.height / 2f)
                    val radius = atlasRadius(size.minDimension)
                    fun point(angle: Float, distance: Float) = center + Offset(cos(angle), sin(angle)) * (radius * distance)
                    val palette = atlas.modules.indices.map { atlasPaletteColor(it) }
                    val filtered = focus.module >= 0
                    val ordinary = Array(atlas.modules.size) { Path() }
                    val redDriftEdges = Path()
                    val lightRedDriftEdges = Path()
                    val cycleEdges = Path()
                    val outbound = Path()
                    val inbound = Path()
                    atlas.edges.forEach { edge ->
                        val from = atlas.files[edge.fromFile].moduleIndex
                        val to = atlas.files[edge.toFile].moduleIndex
                        val start = geometry.fileAngles[edge.fromFile]
                        val end = geometry.fileAngles[edge.toFile]
                        val fromComp = diagram.graph.moduleToComponent[atlas.modules[from].id]
                        val toComp = diagram.graph.moduleToComponent[atlas.modules[to].id]
                        val isCycleEdge = from != to && fromComp != null && fromComp == toComp
                        val edgeDriftState = combinedDriftState(atlas.modules[from].driftState, atlas.modules[to].driftState)
                        val isDrifted = edgeDriftState != "none"
                        val path = when {
                            edgeDriftState == "red" -> redDriftEdges
                            edgeDriftState == "light_red" -> lightRedDriftEdges
                            focus.matches(edge.fromFile, from) -> outbound
                            focus.matches(edge.toFile, to) -> inbound
                            isCycleEdge && !filtered -> cycleEdges
                            else -> ordinary[from]
                        }
                        val a = point(start, 0.985f)
                        val b = point(end, 0.985f)
                        val p = if (from == to) point(start, 0.8f) else point(geometry.arcs[from].middle, 0.42f)
                        val q = if (from == to) point(end, 0.8f) else point(geometry.arcs[to].middle, 0.42f)
                        path.moveTo(a.x, a.y)
                        path.cubicTo(p.x, p.y, q.x, q.y, b.x, b.y)
                    }
                    val ticks = Array(atlas.modules.size) { Path() }
                    val spikes = Array(atlas.modules.size) { Path() }
                    val complexSpikes = Array(atlas.modules.size) { Path() }
                    fun mark(path: Path, angle: Float, from: Float, to: Float) {
                        val a = point(angle, from)
                        val b = point(angle, to)
                        path.moveTo(a.x, a.y)
                        path.lineTo(b.x, b.y)
                    }
                    atlas.files.forEachIndexed { idx, f -> mark(ticks[f.moduleIndex], geometry.fileAngles[idx], 1f, 1.045f) }
                    atlas.functions.forEachIndexed { idx, fn ->
                        val mod = atlas.files[fn.fileIndex].moduleIndex
                        val target = if (fn.complexity >= 8) complexSpikes[mod] else spikes[mod]
                        mark(target, geometry.functionAngles[idx], SPIKE_BASE_R, SPIKE_BASE_R + spikeLength(fn.complexity))
                    }
                    val labelPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                        textSize = 12.dp.toPx().coerceAtMost(radius * 0.085f)
                        isFakeBoldText = true
                    }
                    val thinStroke = Stroke(0.85.dp.toPx())
                    val litStroke = Stroke(1.4.dp.toPx())
                    val arcRadius = MODULE_ARC_R * radius
                    val arcSize = Size(arcRadius * 2, arcRadius * 2)
                    val topLeft = center - Offset(arcRadius, arcRadius)

                    onDrawBehind {
                        listOf(0.42f, 0.8f, 1f, 1.42f).forEach { s ->
                            drawCircle(guideRingColor, s * radius, center, style = thinStroke)
                        }
                        ordinary.forEachIndexed { i, p ->
                            drawPath(p, palette[i].copy(alpha = if (filtered) 0.06f else 0.36f), style = thinStroke)
                        }
                        drawPath(lightRedDriftEdges, driftDisplayColor("light_red").copy(alpha = 0.96f), style = Stroke(2.8.dp.toPx()))
                        drawPath(redDriftEdges, driftDisplayColor("red").copy(alpha = 0.96f), style = Stroke(2.8.dp.toPx()))
                        if (!filtered) drawPath(cycleEdges, cycleAccent.copy(alpha = 0.65f), style = litStroke)
                        if (filtered) {
                            drawPath(inbound, inboundColor.copy(alpha = 0.68f), style = litStroke)
                            drawPath(outbound, palette[focus.module].copy(alpha = 0.94f), style = litStroke)
                        }
                        geometry.arcs.forEachIndexed { i, arc ->
                            val state = atlas.modules[i].driftState
                            val color = if (state == "none") palette[i] else driftDisplayColor(state)
                            val active = !filtered || focus.module == i
                            val tone = color.copy(alpha = if (active) 1f else 0.25f)
                            drawPath(ticks[i], tone, style = litStroke)
                            drawPath(spikes[i], color.copy(alpha = if (active) 0.48f else 0.12f), style = thinStroke)
                            drawPath(complexSpikes[i], tone, style = thinStroke)
                            val cyclic = atlas.modules[i].id in diagram.graph.moduleToComponent
                            val arcW = if (focus.module == i) 5.5.dp else if (cyclic) 3.8.dp else 2.2.dp
                            drawArc(tone, arc.start * 360 / FULL_CIRCLE, arc.sweep * 360 / FULL_CIRCLE, false, topLeft, arcSize, style = Stroke(arcW.toPx()))
                            if (arc.sweep * arcRadius < labelPaint.textSize * 1.1f && focus.module != i) return@forEachIndexed
                            val p = point(arc.middle, 1.54f)
                            val flip = cos(arc.middle) < 0f
                            val rawLabel = atlas.modules[i].label
                            val room = radius * 0.42f
                            val txt = if (labelPaint.measureText(rawLabel) <= room) rawLabel else {
                                val keep = labelPaint.breakText(rawLabel, false, room - labelPaint.measureText("…"), null)
                                "…" + rawLabel.takeLast(keep)
                            }
                            labelPaint.color = color.copy(alpha = if (active) 1f else 0.5f).toArgb()
                            labelPaint.textAlign = if (flip) Paint.Align.RIGHT else Paint.Align.LEFT
                            drawIntoCanvas { canvas ->
                                with(canvas.nativeCanvas) {
                                    save()
                                    translate(p.x, p.y)
                                    rotate(arc.middle * 360 / FULL_CIRCLE + if (flip) 180f else 0f)
                                    drawText(txt, 0f, labelPaint.textSize * 0.32f, labelPaint)
                                    restore()
                                }
                            }
                        }
                        if (focus.file >= 0) {
                            val a = geometry.fileAngles[focus.file]
                            drawLine(highlightTickColor, point(a, 0.93f), point(a, 1.07f), 2.6.dp.toPx())
                        }
                        if (focus.function >= 0) {
                            val a = geometry.functionAngles[focus.function]
                            val end = point(a, SPIKE_BASE_R + spikeLength(atlas.functions[focus.function].complexity))
                            drawLine(cycleAccent, point(a, SPIKE_BASE_R), end, 2.2.dp.toPx())
                            drawCircle(cycleAccent, 3.5.dp.toPx(), end)
                        }
                    }
                },
        )

        // Floating module quick-jump chips beside the radial ring
        Column(
            modifier = Modifier.width(280.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            diagram.graph.modules.take(10).forEachIndexed { index, item ->
                val isSel = focus.module == index
                val drift = driftDisplayColor(item.driftState)
                val isDrifted = drift.alpha > 0f
                val color = if (isDrifted) drift else atlasPaletteColor(index)
                SpatialLayeredCard(
                    selected = isSel,
                    depthEnabled = depthEnabled,
                    accent = color,
                    driftState = item.driftState,
                    shape = RoundedCornerShape(13.dp),
                    onClick = { updateFocus(AtlasFocus(module = index)) },
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(9.dp),
                    ) {
                        Box(Modifier.size(9.dp).background(color, CircleShape))
                        Column(Modifier.weight(1f)) {
                            Text(item.label, style = PicoTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold, color = PicoTheme.colorScheme.labelPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            if (isDrifted) {
                                Text("偏离理想架构", style = PicoTheme.typography.labelSmall, color = drift, fontWeight = FontWeight.Bold)
                                item.driftReasons.firstOrNull()?.let { reason ->
                                    Text(reason, style = PicoTheme.typography.labelSmall, color = drift, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                            }
                            Text("${item.files} 文件 · 入 ${item.fanIn} / 出 ${item.fanOut}", style = PicoTheme.typography.labelSmall, color = PicoTheme.colorScheme.labelSecondary, maxLines = 1)
                        }
                        if (item.driftState == "red" && item.driftIds.isNotEmpty()) {
                            Button(onClick = { onDeferDrift(item.driftIds.first()) }, size = ButtonDefaults.Small) { Text("暂缓") }
                        }
                    }
                }
            }
        }
    }
}

private fun buildRadialGeometry(atlas: DependencyAtlas, focus: Int): RadialGeometry {
    val filesByModule = atlas.files.indices.groupBy { atlas.files[it].moduleIndex }
    val fnCounts = IntArray(atlas.files.size)
    atlas.functions.forEach { fnCounts[it.fileIndex]++ }
    val weights = FloatArray(atlas.files.size) { idx ->
        when {
            focus < 0 -> 1f
            atlas.files[idx].moduleIndex == focus -> 2f + min(fnCounts[idx], 45) / 12f
            else -> 0.55f
        }
    }
    val gap = 2.2f
    val unit = FULL_CIRCLE / (weights.sum() + gap * atlas.modules.size).coerceAtLeast(1f)
    var angle = -FULL_CIRCLE / 4
    val fileAngles = FloatArray(atlas.files.size)
    val arcs = atlas.modules.indices.map { mod ->
        val start = angle
        filesByModule[mod].orEmpty().forEach { idx ->
            val sweep = unit * weights[idx]
            fileAngles[idx] = angle + sweep / 2
            angle += sweep
        }
        AtlasArc(start, angle - start).also { angle += gap * unit }
    }
    val pos = IntArray(atlas.files.size)
    val functionAngles = FloatArray(atlas.functions.size) { idx ->
        val file = atlas.functions[idx].fileIndex
        val count = fnCounts[file]
        val shift = if (count <= 1) 0f else pos[file]++ / (count - 1f) - 0.5f
        fileAngles[file] + shift * unit * weights[file] * 0.8f
    }
    return RadialGeometry(arcs, fileAngles, functionAngles)
}

private fun spikeLength(complexity: Int) = 0.36f * (0.06f + 0.94f * complexity.coerceIn(0, 26) / 26f)
private fun atlasRadius(size: Float) = size * 0.275f
private fun angularDistance(a: Float, b: Float): Float {
    val d = abs(a - b) % FULL_CIRCLE
    return min(d, FULL_CIRCLE - d)
}

private fun hitTestAtlas(atlas: DependencyAtlas, geometry: RadialGeometry, relative: Offset, radius: Float): AtlasFocus {
    val dist = relative.getDistance() / radius
    if (dist < 0.78f) return AtlasFocus()
    val angle = atan2(relative.y, relative.x)
    val mod = geometry.arcs.indices.minByOrNull {
        angularDistance(angle, geometry.arcs[it].middle) - geometry.arcs[it].sweep / 2
    } ?: return AtlasFocus()
    if (dist >= 1.425f) return AtlasFocus(mod)
    val file = atlas.files.indices.asSequence().filter { atlas.files[it].moduleIndex == mod }
        .minByOrNull { angularDistance(angle, geometry.fileAngles[it]) } ?: return AtlasFocus(mod)
    val fn = if (dist < 1.07f) -1 else {
        atlas.functions.indices.asSequence().filter { atlas.functions[it].fileIndex == file }
            .minByOrNull {
                val beyond = (dist - SPIKE_BASE_R - spikeLength(atlas.functions[it].complexity)).coerceAtLeast(0f)
                angularDistance(angle, geometry.functionAngles[it]) + beyond
            } ?: -1
    }
    return AtlasFocus(mod, file, fn)
}

private fun atlasPaletteColor(index: Int): Color =
    Color.hsl((215f + index * 137.508f) % 360f, 0.78f, 0.70f)

// ---------------- Celesketch Planar Hierarchical Projection ----------------

private data class CsNode(
    val id: String,
    val name: String,
    val type: String,
    val parent: String?,
    val x: Float,
    val y: Float,
    val z: Float,
    val color: Color,
)

private data class CsEdge(
    val fromId: String,
    val toId: String,
    val thickness: Float,
)

@Composable
internal fun CelesketchSpatialPlanarView(
    diagram: CelesketchDiagram,
    depthEnabled: Boolean,
    onInspectNode: (NodeInspection?) -> Unit,
    modifier: Modifier = Modifier,
) {
    val parsed = remember(diagram.envelope.rawJson) { parseCelesketchDoc(diagram.documentJson) }
    val allNodes = parsed.first
    val allEdges = parsed.second
    val byId = remember(allNodes) { allNodes.associateBy(CsNode::id) }
    val childrenByParent = remember(allNodes) { allNodes.groupBy(CsNode::parent) }

    fun pathOf(id: String): List<CsNode> {
        val out = mutableListOf<CsNode>()
        val seen = HashSet<String>()
        var cur = byId[id]
        while (cur != null && seen.add(cur.id)) {
            out += cur
            cur = cur.parent?.let(byId::get)
        }
        return out.reversed()
    }

    var world by remember(diagram.envelope.rawJson) { mutableStateOf<String?>(null) }
    var selectedId by remember(diagram.envelope.rawJson) { mutableStateOf<String?>(null) }
    val yawDeg by remember { mutableFloatStateOf(-28f) }
    val pitchDeg by remember { mutableFloatStateOf(26f) }
    var projectedPositions by remember { mutableStateOf(emptyMap<String, Offset>()) }

    val visibleNodes = remember(childrenByParent, world) { childrenByParent[world].orEmpty() }
    val visibleById = remember(visibleNodes) { visibleNodes.associateBy(CsNode::id) }
    val worldPathIds = remember(byId, world) { world?.let { pathOf(it).map(CsNode::id) }.orEmpty() }

    val visibleEdges = remember(allEdges, visibleById, worldPathIds) {
        fun projectEnd(id: String): Pair<Boolean, String>? {
            val p = pathOf(id).map(CsNode::id)
            if (p.size > worldPathIds.size && p.take(worldPathIds.size) == worldPathIds) {
                val local = p[worldPathIds.size]
                if (visibleById.containsKey(local)) return true to local
            }
            return if (byId.containsKey(id)) false to id else null
        }
        allEdges.mapNotNull { e ->
            val a = projectEnd(e.fromId) ?: return@mapNotNull null
            val b = projectEnd(e.toId) ?: return@mapNotNull null
            if (!a.first && !b.first) return@mapNotNull null
            if (a.first && b.first && a.second == b.second) return@mapNotNull null
            Triple(e, a, b)
        }
    }

    val selectedNode = selectedId?.let(visibleById::get)
    val selectedHasChildren = selectedNode != null && !childrenByParent[selectedNode.id].isNullOrEmpty()
    val breadcrumb = remember(diagram.envelope.title, world, byId) {
        val rootName = diagram.documentJson.optString("name", diagram.envelope.title)
        if (world == null) rootName else (listOf(rootName) + pathOf(world!!).map(CsNode::name)).joinToString("  ›  ")
    }

    Box(
        modifier = modifier
            .size(1120.dp, 720.dp)
            .pointerInput(world, visibleNodes, selectedId) {
                detectTapGestures { tap ->
                    val hit = projectedPositions.entries.minByOrNull { (_, pos) -> hypot(pos.x - tap.x, pos.y - tap.y) }
                    if (hit != null && hypot(hit.value.x - tap.x, hit.value.y - tap.y) <= 58f) {
                        if (selectedId == hit.key && !childrenByParent[hit.key].isNullOrEmpty()) {
                            world = hit.key
                            selectedId = null
                            onInspectNode(null)
                        } else {
                            selectedId = hit.key
                            visibleById[hit.key]?.let { n ->
                                onInspectNode(
                                    NodeInspection(
                                        title = n.name,
                                        subtitle = breadcrumb,
                                        badge = n.type.uppercase(),
                                        metrics = listOf(
                                            "子节点数量" to "${childrenByParent[n.id].orEmpty().size} 项",
                                            "空间坐标" to "(${String.format(java.util.Locale.US, "%.1f", n.x)}, ${String.format(java.util.Locale.US, "%.1f", n.y)}, ${String.format(java.util.Locale.US, "%.1f", n.z)})",
                                        ),
                                    ),
                                )
                            }
                        }
                    } else {
                        selectedId = null
                        onInspectNode(null)
                    }
                }
            },
    ) {
        Canvas(
            modifier = Modifier
                .fillMaxSize()
                .zOffset { (if (depthEnabled) SpatialLayerZ.BaseCard else 0.dp).toPx() },
        ) {
            val w = size.width
            val h = size.height
            val cxScreen = w * 0.5f
            val cyScreen = h * 0.52f
            val yaw = (yawDeg * PI / 180.0).toFloat()
            val pitch = (pitchDeg * PI / 180.0).toFloat()
            val cosY = cos(yaw); val sinY = sin(yaw)
            val cosP = cos(pitch); val sinP = sin(pitch)

            val cx = if (visibleNodes.isEmpty()) 0f else visibleNodes.map(CsNode::x).average().toFloat()
            val cy = if (visibleNodes.isEmpty()) 0f else visibleNodes.map(CsNode::y).average().toFloat()
            val cz = if (visibleNodes.isEmpty()) 0f else visibleNodes.map(CsNode::z).average().toFloat()
            val span = if (visibleNodes.isEmpty()) 4f else max(4.2f, visibleNodes.maxOf { max(abs(it.x - cx), abs(it.z - cz)) } * 2.2f)
            val pxScale = min(w, h) * 0.68f / span

            fun project3D(px: Float, py: Float, pz: Float): Triple<Float, Float, Float> {
                val dx = px - cx; val dy = py - cy; val dz = pz - cz
                val x1 = dx * cosY + dz * sinY
                val z1 = -dx * sinY + dz * cosY
                val y2 = dy * cosP - z1 * sinP
                val z2 = dy * sinP + z1 * cosP
                return Triple(cxScreen + x1 * pxScale, cyScreen - y2 * pxScale, z2)
            }

            val baseY = (visibleNodes.minOfOrNull(CsNode::y) ?: 0f) - 1.1f
            val ringRadius = span * 0.56f
            val ringPath = Path()
            for (i in 0..48) {
                val a = (i * 2.0 * PI / 48.0).toFloat()
                val (sx, sy, _) = project3D(cx + cos(a) * ringRadius, baseY, cz + sin(a) * ringRadius)
                if (i == 0) ringPath.moveTo(sx, sy) else ringPath.lineTo(sx, sy)
            }
            drawPath(ringPath, color = Color(0xFF58E7FF).copy(alpha = 0.22f), style = Stroke(width = 7f))
            drawPath(ringPath, color = Color(0xFF58E7FF).copy(alpha = 0.68f), style = Stroke(width = 2f))

            visibleEdges.forEach { (edge, endA, endB) ->
                val nodeA = if (endA.first) visibleById[endA.second] else null
                val nodeB = if (endB.first) visibleById[endB.second] else null
                val pA = nodeA?.let { project3D(it.x, it.y, it.z) }
                val pB = nodeB?.let { project3D(it.x, it.y, it.z) }
                val start = pA?.let { Offset(it.first, it.second) } ?: pB?.let { Offset(it.first - 64f, it.second - 42f) } ?: return@forEach
                val end = pB?.let { Offset(it.first, it.second) } ?: pA?.let { Offset(it.first + 64f, it.second - 42f) } ?: return@forEach
                val colA = byId[endA.second]?.color ?: Color(0xFF58E7FF)
                val colB = byId[endB.second]?.color ?: Color(0xFF90A8FF)
                val ctrl = Offset((start.x + end.x) * 0.5f, min(start.y, end.y) - 24f)
                val path = Path().apply { moveTo(start.x, start.y); quadraticTo(ctrl.x, ctrl.y, end.x, end.y) }
                val brush = Brush.linearGradient(
                    colors = listOf(colA.copy(alpha = if (endA.first) 0.85f else 0.08f), colB.copy(alpha = if (endB.first) 0.85f else 0.08f)),
                    start = start,
                    end = end,
                )
                drawPath(path, brush = brush, alpha = 0.26f, style = Stroke(width = edge.thickness * 4f, cap = StrokeCap.Round))
                drawPath(path, brush = brush, alpha = 0.88f, style = Stroke(width = edge.thickness, cap = StrokeCap.Round))
            }

            val projected = visibleNodes.map { n ->
                val (sx, sy, depth) = project3D(n.x, n.y, n.z)
                Triple(n, Offset(sx, sy), depth)
            }.sortedBy { it.third }
            val nextMap = HashMap<String, Offset>(projected.size)
            projected.forEach { (node, pos, _) ->
                nextMap[node.id] = pos
                val isSel = node.id == selectedId
                val r = if (isSel) 28f else 22f
                drawCircle(
                    brush = Brush.radialGradient(listOf(node.color.copy(alpha = if (isSel) 0.68f else 0.44f), Color.Transparent), center = pos, radius = r * 2.5f),
                    radius = r * 2.5f,
                    center = pos,
                )
                drawRoundRect(node.color.copy(alpha = 0.18f), Offset(pos.x - r, pos.y - r * 0.78f), Size(r * 2f, r * 1.56f), CornerRadius(10f, 10f))
                drawRoundRect(node.color.copy(alpha = if (isSel) 1f else 0.9f), Offset(pos.x - r, pos.y - r * 0.78f), Size(r * 2f, r * 1.56f), CornerRadius(10f, 10f), style = Stroke(width = if (isSel) 3.2f else 2f))
            }
            projectedPositions = nextMap
        }

        SpatialLayeredCard(
            baseZ = SpatialLayerZ.HighlightedCard,
            depthEnabled = depthEnabled,
            shape = RoundedCornerShape(22.dp),
            modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = 12.dp),
        ) {
            Row(
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                if (world != null) {
                    Button(
                        onClick = {
                            val p = pathOf(world!!)
                            world = p.dropLast(1).lastOrNull()?.id
                            selectedId = null
                        },
                        size = ButtonDefaults.Small,
                    ) { Text("‹ 返回上层") }
                }
                Column {
                    Text(breadcrumb, style = PicoTheme.typography.titleSmall, fontWeight = FontWeight.Bold, color = PicoTheme.colorScheme.labelPrimary)
                    Text(
                        text = when {
                            selectedNode != null && selectedHasChildren -> "${selectedNode.name} · 再次点击进入子世界"
                            selectedNode != null -> "${selectedNode.name} · ${selectedNode.type.uppercase()}"
                            else -> "点击节点检视 · 双击含子级节点递归下钻"
                        },
                        style = PicoTheme.typography.labelSmall,
                        color = PicoTheme.colorScheme.labelSecondary,
                    )
                }
                if (selectedHasChildren && selectedNode != null) {
                    Button(
                        onClick = { world = selectedNode.id; selectedId = null },
                        size = ButtonDefaults.Small,
                    ) { Text("进入子世界 ›") }
                }
            }
        }
    }
}

private fun parseCelesketchDoc(doc: JSONObject): Pair<List<CsNode>, List<CsEdge>> {
    val nodesArr = doc.optJSONArray("nodes") ?: JSONArray()
    val palette = listOf(Color(0xFF58E7FF), Color(0xFFB388FF), Color(0xFF42D6B8), Color(0xFFFFC184), Color(0xFFFF7A9E))
    val nodes = buildList {
        for (i in 0 until nodesArr.length()) {
            val item = nodesArr.optJSONObject(i) ?: continue
            val pos = item.optJSONArray("pos") ?: item.optJSONArray("position")
            val x = pos?.optDouble(0, 0.0)?.toFloat() ?: item.optDouble("x", (i % 5 - 2) * 1.4).toFloat()
            val y = pos?.optDouble(1, 0.0)?.toFloat() ?: item.optDouble("y", 0.0).toFloat()
            val z = pos?.optDouble(2, 0.0)?.toFloat() ?: item.optDouble("z", (i / 5 - 1) * 1.4).toFloat()
            add(
                CsNode(
                    id = item.optString("id", "node-$i"),
                    name = item.optString("name", item.optString("label", "Node $i")),
                    type = item.optString("type", item.optString("icon", "module")),
                    parent = item.optString("parent").takeIf { it.isNotBlank() && it != "null" },
                    x = x,
                    y = y,
                    z = z,
                    color = palette[i % palette.size],
                ),
            )
        }
    }
    val edgesArr = doc.optJSONArray("edges") ?: doc.optJSONArray("pipes") ?: JSONArray()
    val edges = buildList {
        for (i in 0 until edgesArr.length()) {
            val item = edgesArr.optJSONObject(i) ?: continue
            val from = item.optString("from", item.optString("source"))
            val to = item.optString("to", item.optString("target"))
            if (from.isNotBlank() && to.isNotBlank()) {
                add(CsEdge(from, to, item.optDouble("width", 2.2).toFloat().coerceIn(1.2f, 5f)))
            }
        }
    }
    return nodes to edges
}
