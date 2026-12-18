package com.example.codegraphandroid.visualization

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.ln
import kotlin.math.sin
import kotlin.math.sqrt

private val cycleAccent = Color(0xFFDB5672)
private val cycleSoft = Color(0xFFFFE7EC)

/** Native Compose circular dependency graph with strongly connected components called out. */
@Composable
internal fun DependencyCycleGraphView(
    diagram: DependencyCycleDiagram,
    modifier: Modifier = Modifier,
) {
    val components = diagram.components
    val moduleToComponent = diagram.moduleToComponent
    var selectedModule by remember(diagram.envelope.rawJson) { mutableStateOf<String?>(null) }
    val selected = diagram.modules.firstOrNull { it.id == selectedModule }
    val orderedModules = remember(diagram.modules, components) {
        val cyclicIds = components.flatMapTo(mutableSetOf(), StrongComponent::moduleIds)
        val cyclic = components.flatMap { component ->
            component.moduleIds.mapNotNull { id -> diagram.modules.firstOrNull { it.id == id } }
        }
        cyclic + diagram.modules.filter { it.id !in cyclicIds }.sortedBy { it.label.lowercase() }
    }

    Column(modifier = modifier.padding(horizontal = 22.dp, vertical = 14.dp)) {
        DiagramSummary(
            title = diagram.envelope.title,
            detail = "箭头从依赖方指向被依赖方 · ${diagram.modules.size} 个模块 · ${diagram.edges.size} 组跨模块依赖",
        )
        Row(
            modifier = Modifier.fillMaxWidth().padding(top = 10.dp, bottom = 10.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            DependencyStat("模块", diagram.modules.size.toString())
            DependencyStat("依赖方向", diagram.edges.size.toString())
            DependencyStat("跨模块引用", diagram.edges.sumOf(ModuleDependency::importCount).toString())
            DependencyStat("循环组件", components.size.toString(), emphasized = components.isNotEmpty())
        }

        BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()) {
            if (maxWidth >= 760.dp) {
                Row(Modifier.fillMaxSize(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    DependencyRing(
                        modules = orderedModules,
                        edges = diagram.edges,
                        moduleToComponent = moduleToComponent,
                        selectedModule = selectedModule,
                        onSelectModule = { selectedModule = it.takeUnless { id -> id == selectedModule } },
                        modifier = Modifier.weight(1f).fillMaxHeight(),
                    )
                    DependencyInsights(
                        modules = orderedModules,
                        edges = diagram.edges,
                        components = components,
                        moduleToComponent = moduleToComponent,
                        selectedModule = selectedModule,
                        selected = selected,
                        onSelectModule = { selectedModule = it.takeUnless { id -> id == selectedModule } },
                        modifier = Modifier.width(310.dp).fillMaxHeight(),
                    )
                }
            } else {
                Column(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    DependencyRing(
                        modules = orderedModules,
                        edges = diagram.edges,
                        moduleToComponent = moduleToComponent,
                        selectedModule = selectedModule,
                        onSelectModule = { selectedModule = it.takeUnless { id -> id == selectedModule } },
                        modifier = Modifier.fillMaxWidth().height(320.dp),
                    )
                    DependencyInsights(
                        modules = orderedModules,
                        edges = diagram.edges,
                        components = components,
                        moduleToComponent = moduleToComponent,
                        selectedModule = selectedModule,
                        selected = selected,
                        onSelectModule = { selectedModule = it.takeUnless { id -> id == selectedModule } },
                        modifier = Modifier.weight(1f).fillMaxWidth(),
                    )
                }
            }
        }
    }
}

@Composable
private fun DependencyStat(label: String, value: String, emphasized: Boolean = false) {
    Surface(
        shape = RoundedCornerShape(13.dp),
        color = if (emphasized) cycleSoft.copy(alpha = if (MaterialTheme.colorScheme.background.luminance() < .5f) .16f else 1f)
        else MaterialTheme.colorScheme.surfaceContainerLow,
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(7.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(
                value,
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.Bold,
                color = if (emphasized) cycleAccent else MaterialTheme.colorScheme.onSurface,
            )
        }
    }
}

@Composable
private fun DependencyRing(
    modules: List<DependencyModule>,
    edges: List<ModuleDependency>,
    moduleToComponent: Map<String, Int>,
    selectedModule: String?,
    onSelectModule: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(22.dp),
        color = MaterialTheme.colorScheme.surface,
    ) {
        if (modules.isEmpty()) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("依赖图没有可显示的模块", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        } else {
            BoxWithConstraints(Modifier.fillMaxSize().padding(10.dp)) {
                val centerX = maxWidth / 2f
                val centerY = maxHeight / 2f
                val radius = minOf(maxWidth, maxHeight) * .365f
                val currentModule = modules.firstOrNull { it.id == selectedModule }
                val positions = remember(modules, maxWidth, maxHeight) {
                    modules.mapIndexed { index, _ ->
                        val angle = -PI / 2.0 + 2.0 * PI * index / modules.size
                        Offset(
                            x = centerX.value + cos(angle).toFloat() * radius.value,
                            y = centerY.value + sin(angle).toFloat() * radius.value,
                        )
                    }
                }
                val positionById = remember(modules, positions) {
                    modules.mapIndexed { index, module -> module.id to positions[index] }.toMap()
                }
                val cycleNodeIds = moduleToComponent.keys
                val colors = MaterialTheme.colorScheme
                Canvas(Modifier.fillMaxSize()) {
                    val center = Offset(size.width / 2f, size.height / 2f)
                    val ringRadius = minOf(size.width, size.height) * .365f
                    drawCircle(
                        color = colors.outlineVariant.copy(alpha = .42f),
                        radius = ringRadius,
                        center = center,
                        style = Stroke(width = 1.dp.toPx()),
                    )
                    val selectedEdges = selectedModule?.let { id ->
                        edges.filter { it.fromModule == id || it.toModule == id }.mapTo(mutableSetOf()) { it.fromModule to it.toModule }
                    }
                    edges.forEachIndexed { edgeIndex, edge ->
                        val fromDp = positionById[edge.fromModule] ?: return@forEachIndexed
                        val toDp = positionById[edge.toModule] ?: return@forEachIndexed
                        val from = Offset(fromDp.x.dp.toPx(), fromDp.y.dp.toPx())
                        val to = Offset(toDp.x.dp.toPx(), toDp.y.dp.toPx())
                        val dx = to.x - from.x
                        val dy = to.y - from.y
                        val length = sqrt(dx * dx + dy * dy).coerceAtLeast(1f)
                        val unitX = dx / length
                        val unitY = dy / length
                        val nodeRadius = 17.dp.toPx()
                        val start = Offset(from.x + unitX * nodeRadius, from.y + unitY * nodeRadius)
                        val end = Offset(to.x - unitX * nodeRadius, to.y - unitY * nodeRadius)
                        val componentEdge = moduleToComponent[edge.fromModule] != null &&
                            moduleToComponent[edge.fromModule] == moduleToComponent[edge.toModule]
                        val isSelected = selectedEdges?.contains(edge.fromModule to edge.toModule) == true
                        val alpha = when {
                            selectedModule != null && isSelected -> .96f
                            selectedModule != null -> .075f
                            componentEdge -> .86f
                            else -> .27f
                        }
                        val color = when {
                            isSelected -> colors.primary
                            componentEdge -> cycleAccent
                            else -> colors.onSurfaceVariant
                        }.copy(alpha = alpha)
                        val perpendicular = Offset(-unitY, unitX)
                        val bend = (((edgeIndex % 7) - 3) * 7.dp.toPx()) + if (edgeIndex % 2 == 0) 14.dp.toPx() else -14.dp.toPx()
                        val control = Offset(
                            x = center.x + perpendicular.x * bend,
                            y = center.y + perpendicular.y * bend,
                        )
                        val path = Path().apply {
                            moveTo(start.x, start.y)
                            quadraticTo(control.x, control.y, end.x, end.y)
                        }
                        val stroke = (1.05f + ln(edge.importCount + 1f) * .78f).coerceAtMost(4.5f).dp.toPx()
                        drawPath(path, color = color, style = Stroke(width = stroke))
                        val tangentX = end.x - control.x
                        val tangentY = end.y - control.y
                        val tangentLength = sqrt(tangentX * tangentX + tangentY * tangentY).coerceAtLeast(1f)
                        val tx = tangentX / tangentLength
                        val ty = tangentY / tangentLength
                        val arrowLength = 7.dp.toPx()
                        val arrowWidth = 4.dp.toPx()
                        val arrowBase = Offset(end.x - tx * arrowLength, end.y - ty * arrowLength)
                        val arrow = Path().apply {
                            moveTo(end.x, end.y)
                            lineTo(arrowBase.x - ty * arrowWidth, arrowBase.y + tx * arrowWidth)
                            lineTo(arrowBase.x + ty * arrowWidth, arrowBase.y - tx * arrowWidth)
                            close()
                        }
                        drawPath(arrow, color)
                    }
                }

                modules.forEachIndexed { index, module ->
                    val point = positions[index]
                    val isCycle = module.id in cycleNodeIds
                    val selected = module.id == selectedModule
                    Surface(
                        modifier = Modifier
                            .offset(x = (point.x - 17).dp,
                                y = (point.y - 17).dp)
                            .size(34.dp)
                            .clickable { onSelectModule(module.id) }
                            .semantics {
                                contentDescription = buildString {
                                    append("${index + 1}. ${module.path}")
                                    append(if (isCycle) "，属于循环组件" else "，无多模块循环")
                                    append("，依赖 ${module.fanOut} 个模块，被依赖 ${module.fanIn} 次")
                                }
                            },
                        shape = CircleShape,
                        color = when {
                            selected -> MaterialTheme.colorScheme.primary
                            isCycle -> cycleAccent
                            else -> MaterialTheme.colorScheme.surfaceContainerHighest
                        },
                        border = androidx.compose.foundation.BorderStroke(
                            width = if (selected) 2.dp else 1.dp,
                            color = if (selected) MaterialTheme.colorScheme.onPrimary
                            else if (isCycle) cycleAccent.copy(alpha = .72f)
                            else MaterialTheme.colorScheme.outlineVariant,
                        ),
                    ) {
                        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            Text(
                                (index + 1).toString().padStart(2, '0'),
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = FontWeight.Bold,
                                color = if (selected) MaterialTheme.colorScheme.onPrimary
                                else if (isCycle) Color.White else MaterialTheme.colorScheme.onSurface,
                            )
                        }
                    }
                }

                Column(
                    modifier = Modifier.align(Alignment.Center)
                        .background(colors.surface.copy(alpha = .94f), RoundedCornerShape(14.dp))
                        .padding(horizontal = 10.dp, vertical = 7.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(3.dp),
                ) {
                    Text(currentModule?.label ?: "模块依赖",
                        style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.onSurface, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text(
                        if (currentModule == null) "编号对应模块列表" else "依赖 ${currentModule.fanOut} · 被依赖 ${currentModule.fanIn}",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
    }
}

@Composable
private fun DependencyInsights(
    modules: List<DependencyModule>,
    edges: List<ModuleDependency>,
    components: List<StrongComponent>,
    moduleToComponent: Map<String, Int>,
    selectedModule: String?,
    selected: DependencyModule?,
    onSelectModule: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(22.dp),
        color = MaterialTheme.colorScheme.surfaceContainerLow,
    ) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text("循环组件", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
            if (components.isEmpty()) {
                Text("当前图中没有多模块循环。", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            } else {
                components.forEachIndexed { index, component ->
                    val labels = component.moduleIds.mapNotNull { id -> modules.firstOrNull { it.id == id }?.label }
                    val count = edges.filter { it.fromModule in component.moduleIds && it.toModule in component.moduleIds }
                        .sumOf(ModuleDependency::importCount)
                    Surface(shape = RoundedCornerShape(15.dp), color = cycleAccent.copy(alpha = .11f)) {
                        Column(Modifier.fillMaxWidth().padding(11.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text("环 ${index + 1} · ${labels.size} 个模块 · $count 次导入", fontWeight = FontWeight.SemiBold,
                                color = cycleAccent, style = MaterialTheme.typography.labelLarge)
                            Text(labels.joinToString(" · "), style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurface, maxLines = 4, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
            Spacer(Modifier.height(3.dp))
            Text("模块列表", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
            modules.forEachIndexed { index, module ->
                val inCycle = module.id in moduleToComponent
                val isSelected = module.id == selectedModule
                Surface(
                    modifier = Modifier.fillMaxWidth().clickable { onSelectModule(module.id) },
                    shape = RoundedCornerShape(13.dp),
                    color = if (isSelected) MaterialTheme.colorScheme.secondaryContainer
                    else MaterialTheme.colorScheme.surface.copy(alpha = .65f),
                ) {
                    Row(Modifier.padding(horizontal = 10.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text((index + 1).toString().padStart(2, '0'), color = if (inCycle) cycleAccent else MaterialTheme.colorScheme.onSurfaceVariant,
                            style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold)
                        Spacer(Modifier.width(9.dp))
                        Column(Modifier.weight(1f)) {
                            Text(module.label, style = MaterialTheme.typography.labelLarge, fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Medium,
                                maxLines = 1, overflow = TextOverflow.Ellipsis, color = MaterialTheme.colorScheme.onSurface)
                            Text("${module.files} 个文件 · 出边 ${module.fanOut} · 入边 ${module.fanIn}",
                                style = MaterialTheme.typography.labelSmall, maxLines = 1,
                                color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        if (inCycle) {
                            Text("环 ${moduleToComponent.getValue(module.id) + 1}", color = cycleAccent,
                                style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
            if (selected != null) {
                Spacer(Modifier.height(4.dp))
                Text("选中 · ${selected.path}", style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold)
                Text("${selected.loc} 行 · ${edges.count { it.fromModule == selected.id || it.toModule == selected.id }} 条相邻模块依赖",
                    style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}
