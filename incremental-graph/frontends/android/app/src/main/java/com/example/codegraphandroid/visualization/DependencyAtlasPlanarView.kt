package com.example.codegraphandroid.visualization

import android.graphics.Paint
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin

private val atlasCycleColor = Color(0xFFDB496C)
private val circle = (2 * PI).toFloat()
private const val moduleR = 1.48f
private const val spikeR = 1.06f

private data class Focus(val module: Int = -1, val file: Int = -1, val function: Int = -1) {
    fun matches(index: Int, moduleIndex: Int): Boolean =
        if (file >= 0) file == index else module == moduleIndex
}

/** Native radial Atlas. File and function indices are shared with the 3D view. */
@Composable
internal fun DependencyAtlasPlanarView(diagram: DependencyAtlasDiagram, modifier: Modifier = Modifier) {
    val atlas = diagram.atlas
    val dark = MaterialTheme.colorScheme.background.luminance() < .5f
    var focus by remember(atlas.rawJson) { mutableStateOf(Focus()) }
    val geometry = remember(atlas, focus.module) { buildRadialGeometry(atlas, focus.module) }
    val select: (Focus) -> Unit = { next -> focus = if (focus == next) Focus() else next }
    Column(modifier.padding(horizontal = 20.dp, vertical = 14.dp)) {
        Row(Modifier.fillMaxWidth().height(46.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("文件依赖环图", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                Text(
                    "${atlas.modules.size} 个模块 · ${atlas.files.size} 个文件 · ${atlas.edges.size} 条依赖 · ${atlas.functions.size} 个函数",
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    style = MaterialTheme.typography.labelMedium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            if (focus.module >= 0) TextButton(onClick = { focus = Focus() }) { Text("显示全部") }
        }
        Spacer(Modifier.height(8.dp))
        BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()) {
            val detailWidth = (maxWidth * .29f).coerceIn(206.dp, 292.dp)
            val ring = @Composable { panelModifier: Modifier ->
                Column(panelModifier) {
                    AtlasRing(diagram, geometry, focus, dark, select, Modifier.weight(1f).fillMaxWidth())
                    Text(
                        if (focus.module < 0) "点选外环展开模块 · 刻度代表文件 · 尖峰高度表示函数复杂度"
                        else "彩色为主动引用 · 灰色为被引用 · 点选刻度或尖峰查看详情",
                        modifier = Modifier.align(Alignment.CenterHorizontally).padding(vertical = 5.dp),
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            if (maxWidth >= 580.dp) {
                Row(Modifier.fillMaxSize(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    ring(Modifier.weight(1f).fillMaxHeight())
                    AtlasDetails(diagram, focus, dark, select,
                        Modifier.width(detailWidth).fillMaxHeight())
                }
            } else {
                Column(Modifier.fillMaxSize()) {
                    ring(Modifier.fillMaxWidth().weight(1.6f))
                    AtlasDetails(diagram, focus, dark, select, Modifier.fillMaxWidth().weight(1f))
                }
            }
        }
    }
}

private data class Arc(val start: Float, val sweep: Float) {
    val middle get() = start + sweep * .5f
}
private data class RadialGeometry(
    val arcs: List<Arc>,
    val fileAngles: FloatArray,
    val functionAngles: FloatArray,
)

/** Match Atlas file slots, gaps and focus weighting, so a focused module gains touch space. */
private fun buildRadialGeometry(atlas: DependencyAtlas, focus: Int): RadialGeometry {
    val filesByModule = atlas.files.indices.groupBy { atlas.files[it].moduleIndex }
    val functionCounts = IntArray(atlas.files.size)
    atlas.functions.forEach { functionCounts[it.fileIndex]++ }
    val weights = FloatArray(atlas.files.size) { index ->
        when {
            focus < 0 -> 1f
            atlas.files[index].moduleIndex == focus -> 2f + min(functionCounts[index], 45) / 12f
            else -> .55f
        }
    }
    val gap = 2.2f
    val unit = circle / (weights.sum() + gap * atlas.modules.size).coerceAtLeast(1f)
    var angle = -circle / 4
    val fileAngles = FloatArray(atlas.files.size)
    val arcs = atlas.modules.indices.map { module ->
        val start = angle
        filesByModule[module].orEmpty().forEach { index ->
            val sweep = unit * weights[index]
            fileAngles[index] = angle + sweep / 2
            angle += sweep
        }
        Arc(start, angle - start).also { angle += gap * unit }
    }
    val position = IntArray(atlas.files.size)
    val functionAngles = FloatArray(atlas.functions.size) { index ->
        val file = atlas.functions[index].fileIndex
        val count = functionCounts[file]
        val shift = if (count <= 1) 0f else position[file]++ / (count - 1f) - .5f
        fileAngles[file] + shift * unit * weights[file] * .8f
    }
    return RadialGeometry(arcs, fileAngles, functionAngles)
}

private fun spikeLength(complexity: Int) =
    .36f * (.06f + .94f * complexity.coerceIn(0, 26) / 26f)
private fun atlasRadius(size: Float) = size * .254f
private fun angularDistance(a: Float, b: Float): Float {
    val difference = abs(a - b) % circle
    return min(difference, circle - difference)
}

private fun hitTest(atlas: DependencyAtlas, geometry: RadialGeometry, relative: Offset, radius: Float): Focus {
    val distance = relative.getDistance() / radius
    if (distance < .78f) return Focus()
    val angle = atan2(relative.y, relative.x)
    val module = geometry.arcs.indices.minByOrNull {
        angularDistance(angle, geometry.arcs[it].middle) - geometry.arcs[it].sweep / 2
    } ?: return Focus()
    if (distance >= 1.425f) return Focus(module)
    val file = atlas.files.indices.asSequence().filter { atlas.files[it].moduleIndex == module }
        .minByOrNull { angularDistance(angle, geometry.fileAngles[it]) } ?: return Focus(module)
    val function = if (distance < 1.07f) -1 else {
        atlas.functions.indices.asSequence().filter { atlas.functions[it].fileIndex == file }
            .minByOrNull {
                val beyondSpike = (distance - spikeR - spikeLength(atlas.functions[it].complexity)).coerceAtLeast(0f)
                angularDistance(angle, geometry.functionAngles[it]) + beyondSpike
            } ?: -1
    }
    return Focus(module, file, function)
}

private fun atlasColor(index: Int, dark: Boolean): Color =
    Color.hsl((215f + index * 137.508f) % 360f, if (dark) .79f else .64f, if (dark) .72f else .40f)

@Composable
private fun AtlasRing(
    diagram: DependencyAtlasDiagram,
    geometry: RadialGeometry,
    focus: Focus,
    dark: Boolean,
    select: (Focus) -> Unit,
    modifier: Modifier,
) {
    val atlas = diagram.atlas
    val colors = MaterialTheme.colorScheme
    val description = "依赖环形图，共 ${atlas.files.size} 个文件。也可以在模块列表中选择模块、文件和函数。"
    Box(modifier
        .semantics { contentDescription = description }
        .pointerInput(geometry, focus) {
            detectTapGestures { tap ->
                val center = Offset(size.width / 2f, size.height / 2f)
                select(hitTest(atlas, geometry, tap - center, atlasRadius(min(size.width, size.height).toFloat())))
            }
        }
        .drawWithCache {
            val center = Offset(size.width / 2f, size.height / 2f)
            val radius = atlasRadius(size.minDimension)
            fun point(angle: Float, distance: Float) = center + Offset(cos(angle), sin(angle)) * (radius * distance)
            val palette = atlas.modules.indices.map { atlasColor(it, dark) }
            val filtered = focus.module >= 0
            val ordinary = Array(atlas.modules.size) { Path() }
            val cycleEdges = Path()
            val outbound = Path()
            val inbound = Path()
            // Bundle cross-module imports through the two sector midpoints.
            // Within a module the curve remains close to the file ticks.
            atlas.edges.forEach { edge ->
                val from = atlas.files[edge.fromFile].moduleIndex
                val to = atlas.files[edge.toFile].moduleIndex
                val start = geometry.fileAngles[edge.fromFile]
                val end = geometry.fileAngles[edge.toFile]
                val fromComponent = diagram.graph.moduleToComponent[atlas.modules[from].id]
                val toComponent = diagram.graph.moduleToComponent[atlas.modules[to].id]
                val isCycleEdge = from != to && fromComponent != null && fromComponent == toComponent
                val path = when {
                    focus.matches(edge.fromFile, from) -> outbound
                    focus.matches(edge.toFile, to) -> inbound
                    isCycleEdge && !filtered -> cycleEdges
                    else -> ordinary[from]
                }
                val a = point(start, .985f)
                val b = point(end, .985f)
                val p = if (from == to) point(start, .8f) else point(geometry.arcs[from].middle, .42f)
                val q = if (from == to) point(end, .8f) else point(geometry.arcs[to].middle, .42f)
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
            atlas.files.forEachIndexed { index, file ->
                mark(ticks[file.moduleIndex], geometry.fileAngles[index], 1f, 1.04f)
            }
            atlas.functions.forEachIndexed { index, function ->
                val module = atlas.files[function.fileIndex].moduleIndex
                val path = if (function.complexity >= 8) complexSpikes[module] else spikes[module]
                mark(path, geometry.functionAngles[index], spikeR, spikeR + spikeLength(function.complexity))
            }
            val labelPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                textSize = 11.sp.toPx().coerceAtMost(radius * .085f)
                isFakeBoldText = true
            }
            val line = Stroke(.72.dp.toPx())
            val lit = Stroke(1.25.dp.toPx())
            val arcRadius = moduleR * radius
            val arcSize = Size(arcRadius * 2, arcRadius * 2)
            val topLeft = center - Offset(arcRadius, arcRadius)
            onDrawBehind {
                listOf(.42f, .8f, 1f, 1.42f).forEach { scale ->
                    drawCircle(colors.outlineVariant.copy(alpha = .42f), scale * radius, center, style = line)
                }
                ordinary.forEachIndexed { i, path ->
                    val alpha = if (filtered) .055f else if (dark) .36f else .30f
                    drawPath(path, palette[i].copy(alpha = alpha), style = line)
                }
                if (!filtered) drawPath(cycleEdges, atlasCycleColor.copy(alpha = .58f), style = lit)
                if (filtered) {
                    drawPath(inbound, colors.onSurfaceVariant.copy(alpha = .64f), style = lit)
                    drawPath(outbound, palette[focus.module].copy(alpha = .90f), style = lit)
                }
                geometry.arcs.forEachIndexed { i, arc ->
                    val color = palette[i]
                    val active = !filtered || focus.module == i
                    val tone = color.copy(alpha = if (active) 1f else .24f)
                    drawPath(ticks[i], tone, style = lit)
                    drawPath(spikes[i], color.copy(alpha = if (active) .43f else .10f), style = line)
                    drawPath(complexSpikes[i], tone, style = line)
                    val cyclic = atlas.modules[i].id in diagram.graph.moduleToComponent
                    val arcWidth = if (focus.module == i) 5.dp else if (cyclic) 3.5.dp else 2.dp
                    drawArc(tone, arc.start * 360 / circle, arc.sweep * 360 / circle,
                        false, topLeft, arcSize, style = Stroke(arcWidth.toPx()))
                    if (arc.sweep * arcRadius < labelPaint.textSize * 1.1f && focus.module != i) return@forEachIndexed
                    val p = point(arc.middle, 1.53f)
                    val flip = cos(arc.middle) < 0f
                    val label = atlas.modules[i].label
                    val room = radius * .415f
                    val text = if (labelPaint.measureText(label) <= room) label else {
                        val keep = labelPaint.breakText(label, false, room - labelPaint.measureText("…"), null)
                        "…" + label.takeLast(keep)
                    }
                    labelPaint.color = color.copy(alpha = if (active) 1f else .5f).toArgb()
                    labelPaint.textAlign = if (flip) Paint.Align.RIGHT else Paint.Align.LEFT
                    drawIntoCanvas { canvas ->
                        with(canvas.nativeCanvas) {
                            save()
                            translate(p.x, p.y)
                            rotate(arc.middle * 360 / circle + if (flip) 180f else 0f)
                            drawText(text, 0f, labelPaint.textSize * .32f, labelPaint)
                            restore()
                        }
                    }
                }
                if (focus.file >= 0) {
                    val angle = geometry.fileAngles[focus.file]
                    drawLine(colors.onSurface, point(angle, .94f), point(angle, 1.065f), 2.5.dp.toPx())
                }
                if (focus.function >= 0) {
                    val angle = geometry.functionAngles[focus.function]
                    val end = point(angle, spikeR + spikeLength(atlas.functions[focus.function].complexity))
                    drawLine(atlasCycleColor, point(angle, spikeR), end, 2.dp.toPx())
                    drawCircle(atlasCycleColor, 3.dp.toPx(), end)
                }
            }
        })
}

@Composable
private fun AtlasDetails(
    diagram: DependencyAtlasDiagram,
    focus: Focus,
    dark: Boolean,
    select: (Focus) -> Unit,
    modifier: Modifier,
) {
    val atlas = diagram.atlas
    val graph = diagram.graph
    val colors = MaterialTheme.colorScheme
    val module = graph.modules.getOrNull(focus.module)
    val file = atlas.files.getOrNull(focus.file)
    val function = atlas.functions.getOrNull(focus.function)
    val files = remember(atlas.files, focus.module) {
        atlas.files.indices.filter { atlas.files[it].moduleIndex == focus.module }
    }
    val functions = remember(atlas.functions, focus.file) {
        if (file == null) emptyList() else atlas.functions.indices.filter { atlas.functions[it].fileIndex == focus.file }
            .sortedByDescending { atlas.functions[it].complexity }
    }
    val counts = remember(atlas, focus.module, focus.file) {
        val outgoing = atlas.edges.count { focus.matches(it.fromFile, atlas.files[it.fromFile].moduleIndex) && !focus.matches(it.toFile, atlas.files[it.toFile].moduleIndex) }
        val incoming = atlas.edges.count { focus.matches(it.toFile, atlas.files[it.toFile].moduleIndex) && !focus.matches(it.fromFile, atlas.files[it.fromFile].moduleIndex) }
        "引用 $outgoing · 被引用 $incoming"
    }
    Surface(modifier, shape = RoundedCornerShape(18.dp), color = colors.surfaceContainerLow.copy(alpha = .85f)) {
        Column(Modifier.fillMaxSize().padding(13.dp)) {
            Text(
                function?.name ?: file?.path ?: module?.path ?: "模块索引",
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.Bold,
                maxLines = 3,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                when {
                    function != null -> "第 ${function.line}–${function.endLine} 行 · 复杂度 ${function.complexity} · 嵌套 ${function.nesting}"
                    file != null -> "${file.loc} 行 · ${functions.size} 个函数\n$counts"
                    module != null -> "${module.files} 个文件 · ${module.loc} 行\n$counts"
                    else -> "${atlas.coverage.totalLoc} 行 · 已解析 ${atlas.coverage.resolvedImports} / ${atlas.coverage.importRecords} 条导入"
                },
                style = MaterialTheme.typography.labelSmall,
                color = colors.onSurfaceVariant,
                modifier = Modifier.padding(vertical = 5.dp),
            )
            if (module != null) {
                val parent = when {
                    function != null -> focus.copy(function = -1)
                    file != null -> Focus(focus.module)
                    else -> Focus()
                }
                TextButton(onClick = { select(parent) }) {
                    Text(when {
                        function != null -> "返回文件"
                        file != null -> "返回模块"
                        else -> "全部模块"
                    })
                }
            } else {
                Text(
                    "红色弦线与粗弧段 · ${graph.components.size} 组循环依赖",
                    style = MaterialTheme.typography.labelSmall,
                    color = colors.onSurfaceVariant,
                    modifier = Modifier.padding(bottom = 6.dp),
                )
            }
            key(focus.module, focus.file) {
                LazyColumn(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    when {
                        module == null -> itemsIndexed(graph.modules) { index, item ->
                            val scc = graph.moduleToComponent[item.id]
                            IndexRow(item.label, "${item.files} 个文件 · 入 ${item.fanIn} / 出 ${item.fanOut}",
                                atlasColor(index, dark), scc?.let { "SCC ${it + 1}" }, false) {
                                select(Focus(index))
                            }
                        }
                        file == null -> itemsIndexed(files) { _, index ->
                            val item = atlas.files[index]
                            IndexRow(item.path.removePrefix("${module.path}/"), "${item.loc} 行",
                                atlasColor(focus.module, dark), null, false) {
                                select(Focus(focus.module, index))
                            }
                        }
                        else -> {
                            if (functions.isEmpty()) item {
                                Text("该文件未检测到函数", style = MaterialTheme.typography.bodySmall)
                            }
                            itemsIndexed(functions) { _, index ->
                                val item = atlas.functions[index]
                                IndexRow(item.name, "第 ${item.line} 行 · 复杂度 ${item.complexity}",
                                    atlasColor(focus.module, dark), null, focus.function == index) {
                                    select(focus.copy(function = if (focus.function == index) -1 else index))
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun IndexRow(label: String, detail: String, color: Color, badge: String?, selected: Boolean, click: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Row(
        Modifier.fillMaxWidth().clickable(onClick = click)
            .background(if (selected) colors.secondaryContainer else colors.surface.copy(alpha = .6f), RoundedCornerShape(9.dp))
            .padding(horizontal = 8.dp, vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(8.dp).background(color, CircleShape))
        Column(Modifier.weight(1f).padding(start = 8.dp)) {
            Text(label, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold,
                color = colors.onSurface, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(detail, style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant)
        }
        if (badge != null) Text(badge, color = colors.primary,
            style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold)
    }
}
