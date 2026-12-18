package com.example.codegraphandroid.visualization

import android.content.Context
import android.opengl.GLES30
import android.opengl.GLSurfaceView
import android.opengl.Matrix
import android.util.Log
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import androidx.compose.foundation.background
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import javax.microedition.khronos.egl.EGLConfig
import javax.microedition.khronos.opengles.GL10
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.sqrt

private const val ATLAS_TAG = "CodeGraphAtlas3D"

enum class AtlasSelectionKind { MODULE, FILE, FUNCTION }

data class AtlasSelection(val kind: AtlasSelectionKind, val moduleIndex: Int, val fileIndex: Int = -1, val functionIndex: Int = -1)

@Composable
fun DependencyAtlasView(
    atlas: DependencyAtlas,
    darkMode: Boolean,
    modifier: Modifier = Modifier,
    onSelectionChanged: (AtlasSelection?) -> Unit = {},
) {
    val lifecycleOwner = LocalLifecycleOwner.current
    var scene by remember(atlas.rawJson) { mutableStateOf<DependencyAtlasScene?>(null) }
    var selected by remember(atlas.rawJson) { mutableStateOf<AtlasSelection?>(null) }
    var surfaceView by remember(atlas.rawJson) { mutableStateOf<AtlasGlSurfaceView?>(null) }
    LaunchedEffect(atlas.rawJson) {
        scene = withContext(Dispatchers.Default) { DependencyAtlasSceneBuilder.build(atlas) }
        selected = null
        onSelectionChanged(null)
    }
    DisposableEffect(lifecycleOwner, surfaceView) {
        val surface = surfaceView
        if (surface == null) return@DisposableEffect onDispose { }
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_RESUME -> surface.onResume()
                Lifecycle.Event.ON_PAUSE -> surface.onPause()
                else -> Unit
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
            surface.onPause()
        }
    }
    Box(modifier.background(if (darkMode) Color(0xFF080A13) else Color(0xFFF3F5FA))) {
        val ready = scene
        if (ready == null) {
            Text("正在准备 ${atlas.functions.size} 个函数点…", Modifier.align(Alignment.Center), color = MaterialTheme.colorScheme.onSurfaceVariant)
        } else {
            AndroidView(
                modifier = Modifier.fillMaxSize(),
                factory = { viewContext ->
                    AtlasGlSurfaceView(viewContext, ready, darkMode).also { surface ->
                        surfaceView = surface
                        surface.setSelectionListener { value -> selected = value; onSelectionChanged(value) }
                    }
                },
                update = { surface ->
                    if (surfaceView !== surface) surfaceView = surface
                    surface.setDarkMode(darkMode)
                    surface.setSelectionListener { value -> selected = value; onSelectionChanged(value) }
                    surface.highlight(selected)
                },
                onRelease = { surface ->
                    if (surfaceView === surface) surfaceView = null
                    surface.onPause()
                },
            )
            surfaceView?.projectionSnapshot?.value?.let { projection ->
                AtlasSpatialLabels(
                    scene = ready,
                    projection = projection,
                    selected = selected,
                    darkMode = darkMode,
                    onSelectModule = { index ->
                        val next = AtlasSelection(AtlasSelectionKind.MODULE, index)
                        selected = if (selected == next) null else next
                        onSelectionChanged(selected)
                        surfaceView?.highlight(selected)
                    },
                )
            }
            Surface(Modifier.align(Alignment.TopStart).padding(12.dp), shape = RoundedCornerShape(15.dp), color = MaterialTheme.colorScheme.surface.copy(alpha = if (darkMode) .88f else .94f), tonalElevation = 4.dp) {
                Column(Modifier.padding(horizontal = 14.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Text("3D 依赖点云树", fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                    Text("${ready.pointBreakdown.functions} 个函数点 · ${ready.pointBreakdown.files} 个文件 · ${ready.pointBreakdown.modules} 个模块", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 10.sp)
                    Text("${ready.pointCount} 个高斯点元 · ${atlas.edges.size} 条文件依赖 · ${crossModuleEdgeCount(atlas)} 条跨模块依赖", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 10.sp)
                }
            }
            Surface(Modifier.align(Alignment.TopEnd).padding(12.dp), shape = RoundedCornerShape(15.dp), color = MaterialTheme.colorScheme.surface.copy(alpha = if (darkMode) .88f else .94f), tonalElevation = 4.dp) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("拖动旋转 · 双指缩放 · 点选", Modifier.padding(start = 12.dp), fontSize = 10.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    TextButton(onClick = { surfaceView?.resetCamera(); selected = null; onSelectionChanged(null) }) { Text("重置") }
                }
            }
            AtlasModuleDirectory(
                scene = ready,
                selectedModule = selected?.moduleIndex,
                darkMode = darkMode,
                onSelect = { index ->
                    val next = AtlasSelection(AtlasSelectionKind.MODULE, index)
                    selected = if (selected == next) null else next
                    onSelectionChanged(selected)
                    surfaceView?.highlight(selected)
                },
                modifier = Modifier.align(Alignment.BottomEnd).padding(14.dp),
            )
            selected?.let { selection ->
                val details = remember(atlas.rawJson, selection) { selectionDetails(atlas, ready, selection) }
                Surface(Modifier.align(Alignment.BottomStart).padding(14.dp).widthIn(max = 390.dp), shape = RoundedCornerShape(18.dp), color = MaterialTheme.colorScheme.surface.copy(alpha = if (darkMode) .94f else .97f), tonalElevation = 8.dp) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                        Text(selection.kind.localizedLabel(), color = MaterialTheme.colorScheme.primary, fontSize = 10.sp, fontWeight = FontWeight.SemiBold)
                        Text(details.first, fontSize = 13.sp, fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        Text(details.second, color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 10.sp, maxLines = 3, overflow = TextOverflow.Ellipsis)
                        TextButton(onClick = { selected = null; onSelectionChanged(null) }, modifier = Modifier.align(Alignment.End)) { Text("关闭") }
                    }
                }
            }
        }
    }
}

private data class AtlasProjection(val matrix: FloatArray, val width: Int, val height: Int)

private data class AtlasLabelPlacement(
    val moduleIndex: Int,
    val xDp: Float,
    val yDp: Float,
    val widthDp: Float,
)

private data class AtlasLayerLabelPlacement(
    val text: String,
    val xDp: Float,
    val yDp: Float,
    val widthDp: Float,
)

private data class AtlasTickPlacement(val x1: Float, val y1: Float, val x2: Float, val y2: Float)

private data class AtlasSpatialLabelLayout(
    val modules: List<AtlasLabelPlacement>,
    val layers: List<AtlasLayerLabelPlacement>,
    val ticks: List<AtlasTickPlacement>,
)

@Composable
private fun AtlasSpatialLabels(
    scene: DependencyAtlasScene,
    projection: AtlasProjection,
    selected: AtlasSelection?,
    darkMode: Boolean,
    onSelectModule: (Int) -> Unit,
) {
    val density = androidx.compose.ui.platform.LocalDensity.current.density
    val textMeasurer = rememberTextMeasurer()
    val boundsHalf = remember(scene) { atlasBoundsHalf(scene) }
    val layout = remember(scene, projection, selected, density, boundsHalf, textMeasurer) {
        buildAtlasSpatialLabelLayout(scene, projection, selected, density, boundsHalf, textMeasurer)
    }
    Box(Modifier.fillMaxSize()) {
        Canvas(Modifier.fillMaxSize()) {
            val tickColor = if (darkMode) Color.White.copy(alpha = .52f) else Color(0xFF34333A).copy(alpha = .52f)
            layout.ticks.forEach { tick ->
                drawLine(
                    color = tickColor,
                    start = Offset(tick.x1, tick.y1),
                    end = Offset(tick.x2, tick.y2),
                    strokeWidth = 1.dp.toPx(),
                )
            }
        }
        layout.layers.forEach { label ->
            Text(
                text = label.text,
                modifier = Modifier
                    .offset(label.xDp.dp, label.yDp.dp)
                    .width(label.widthDp.dp),
                color = if (darkMode) Color.White.copy(alpha = .64f) else Color(0xFF33313A).copy(alpha = .68f),
                fontFamily = FontFamily.Monospace,
                fontSize = 10.sp,
                lineHeight = 12.sp,
                letterSpacing = 0.sp,
                maxLines = 1,
                softWrap = false,
                textAlign = TextAlign.End,
            )
        }
        layout.modules.forEach { label ->
            val module = scene.atlas.modules[label.moduleIndex]
            val isSelected = selected?.kind == AtlasSelectionKind.MODULE && selected.moduleIndex == label.moduleIndex
            val isTrunk = label.moduleIndex == scene.trunkIndex
            Text(
                text = module.label,
                modifier = Modifier
                    .offset(label.xDp.dp, label.yDp.dp)
                    .width(label.widthDp.dp)
                    .background(
                        color = if (isSelected) Color(0xFFF4ECEF) else Color(0x8C0C0A0E),
                        shape = RoundedCornerShape(4.dp),
                    )
                    .clickable { onSelectModule(label.moduleIndex) }
                    .padding(horizontal = 6.dp, vertical = 1.dp),
                color = when {
                    isSelected -> Color(0xFF17131A)
                    isTrunk -> Color(0xFFC9B8FF)
                    else -> Color(0xFFE9DDE2)
                },
                fontFamily = FontFamily.Monospace,
                fontWeight = if (isSelected || isTrunk) FontWeight.SemiBold else FontWeight.Medium,
                fontSize = if (isTrunk) 12.sp else 11.sp,
                lineHeight = if (isTrunk) 14.sp else 13.sp,
                letterSpacing = 0.sp,
                maxLines = 1,
                softWrap = false,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

private fun buildAtlasSpatialLabelLayout(
    scene: DependencyAtlasScene,
    projection: AtlasProjection,
    selected: AtlasSelection?,
    density: Float,
    boundsHalf: Float,
    textMeasurer: TextMeasurer,
): AtlasSpatialLabelLayout {
    if (projection.width <= 0 || projection.height <= 0 || density <= 0f) {
        return AtlasSpatialLabelLayout(emptyList(), emptyList(), emptyList())
    }
    val locByModule = IntArray(scene.atlas.modules.size)
    scene.atlas.files.forEach { file ->
        if (file.moduleIndex in locByModule.indices) locByModule[file.moduleIndex] += file.loc
    }
    val selectedModule = selected?.takeIf { it.kind == AtlasSelectionKind.MODULE }?.moduleIndex ?: -1
    val orderedModules = scene.atlas.modules.indices.sortedWith(
        compareByDescending<Int> { it == selectedModule }
            .thenByDescending { it == scene.trunkIndex }
            .thenByDescending { locByModule[it] },
    )
    val placedBounds = mutableListOf<FloatArray>()
    val moduleLabels = mutableListOf<AtlasLabelPlacement>()
    orderedModules.forEach { moduleIndex ->
        val module = scene.atlas.modules[moduleIndex]
        val isTrunk = moduleIndex == scene.trunkIndex
        val measured = textMeasurer.measure(
            AnnotatedString(module.label),
            style = TextStyle(
                fontFamily = FontFamily.Monospace,
                fontSize = if (isTrunk) 12.sp else 11.sp,
                lineHeight = if (isTrunk) 14.sp else 13.sp,
                fontWeight = if (isTrunk || moduleIndex == selectedModule) FontWeight.SemiBold else FontWeight.Medium,
                letterSpacing = 0.sp,
            ),
            maxLines = 1,
            softWrap = false,
        )
        val widthPx = measured.size.width + 12f * density
        val labelHeightPx = measured.size.height + 2f * density
        val anchor = if (moduleIndex == scene.trunkIndex) {
            floatArrayOf(0f, 1.7f * .42f, 0f)
        } else {
            val offset = moduleIndex * 3
            floatArrayOf(
                scene.modulePositions[offset],
                scene.modulePositions[offset + 1] + .3f + .0068f * sqrt(locByModule[moduleIndex].toFloat()) + .06f,
                scene.modulePositions[offset + 2],
            )
        }
        val screen = projectAtlasPoint(projection, anchor) ?: return@forEach
        val left = screen.x - widthPx / 2f
        val top = screen.y - labelHeightPx
        val right = left + widthPx
        val bottom = top + labelHeightPx
        val hit = placedBounds.any { previous ->
            !(right < previous[0] || left > previous[2] || bottom < previous[1] || top > previous[3])
        }
        val visible = screen.z < 1f && left < projection.width && right > 0f && top < projection.height && bottom > 0f
        if (visible && (!hit || moduleIndex == selectedModule)) {
            moduleLabels += AtlasLabelPlacement(
                moduleIndex = moduleIndex,
                xDp = (screen.x - widthPx / 2f) / density,
                yDp = (screen.y - labelHeightPx) / density,
                widthDp = widthPx / density,
            )
            placedBounds += floatArrayOf(left, top, right, bottom)
        }
    }

    val half = boundsHalf
    val corners = arrayOf(floatArrayOf(-half, -half), floatArrayOf(half, -half), floatArrayOf(half, half), floatArrayOf(-half, half))
    val projectedCorners = corners.map { corner -> projectAtlasPoint(projection, floatArrayOf(corner[0], 0f, corner[1])) }
    val leftCornerIndex = projectedCorners.indices.minByOrNull { projectedCorners[it]?.x ?: Float.POSITIVE_INFINITY } ?: 0
    val corner = corners[leftCornerIndex]
    val inwardLength = sqrt(corner[0] * corner[0] + corner[1] * corner[1]).coerceAtLeast(.0001f)
    val inwardX = -corner[0] / inwardLength * .14f
    val inwardZ = -corner[1] / inwardLength * .14f
    val maxRank = (scene.moduleRanks.maxOrNull() ?: 0).coerceAtLeast(1)
    val layerLabels = mutableListOf<AtlasLayerLabelPlacement>()
    val ticks = mutableListOf<AtlasTickPlacement>()
    for (rank in 0..maxRank) {
        val y = if (rank == 0) .02f else 1.7f + .25f + (rank - 1) * .8f
        val screen = projectAtlasPoint(projection, floatArrayOf(corner[0], y, corner[1])) ?: continue
        val layerText = when {
            scene.hasCycles && rank == 0 -> "层级 0 · 主干与地面"
            scene.hasCycles -> "层级 $rank"
            rank == 0 -> "层 ${scene.trunkDependencyLayer} · 基础"
            else -> "层 ${scene.trunkDependencyLayer + rank}"
        }
        val measured = textMeasurer.measure(
            AnnotatedString(layerText),
            style = TextStyle(fontFamily = FontFamily.Monospace, fontSize = 10.sp, lineHeight = 12.sp, letterSpacing = 0.sp),
            maxLines = 1,
            softWrap = false,
        )
        val widthPx = measured.size.width.toFloat()
        val heightPx = measured.size.height.toFloat()
        if (screen.z < 1f && screen.x >= widthPx + 12f * density) {
            layerLabels += AtlasLayerLabelPlacement(
                text = layerText,
                xDp = (screen.x - 8f * density - widthPx) / density,
                yDp = (screen.y - heightPx / 2f) / density,
                widthDp = widthPx / density,
            )
        }
        val tickEnd = projectAtlasPoint(projection, floatArrayOf(corner[0] + inwardX, y, corner[1] + inwardZ))
        if (screen.z < 1f && tickEnd != null && tickEnd.z < 1f) {
            ticks += AtlasTickPlacement(screen.x, screen.y, tickEnd.x, tickEnd.y)
        }
    }
    return AtlasSpatialLabelLayout(moduleLabels, layerLabels, ticks)
}

private data class AtlasProjectedPoint(val x: Float, val y: Float, val z: Float)

private fun projectAtlasPoint(projection: AtlasProjection, point: FloatArray): AtlasProjectedPoint? {
    val input = floatArrayOf(point[0], point[1], point[2], 1f)
    val output = FloatArray(4)
    Matrix.multiplyMV(output, 0, projection.matrix, 0, input, 0)
    if (output[3] <= .05f) return null
    val reciprocalW = 1f / output[3]
    return AtlasProjectedPoint(
        x = (output[0] * reciprocalW * .5f + .5f) * projection.width,
        y = (.5f - output[1] * reciprocalW * .5f) * projection.height,
        z = output[2] * reciprocalW,
    )
}

private fun atlasBoundsHalf(scene: DependencyAtlasScene): Float {
    var farthest = 0f
    val points = scene.pointVertices
    for (offset in 0 until points.size step ATLAS_POINT_STRIDE) {
        farthest = max(farthest, max(abs(points[offset]), abs(points[offset + 2])))
    }
    return farthest + .18f
}

private data class AtlasDirectoryEntry(val moduleIndex: Int?, val title: String)

@Composable
private fun AtlasModuleDirectory(
    scene: DependencyAtlasScene,
    selectedModule: Int?,
    darkMode: Boolean,
    onSelect: (Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    val entries = remember(scene) {
        buildList {
            val ordered = scene.atlas.modules.indices.sortedWith(
                compareBy<Int>({ scene.moduleRanks[it] }, { if (it == scene.trunkIndex) 0 else 1 }, { scene.atlas.modules[it].label }),
            )
            ordered.groupBy { scene.moduleRanks[it] }.toSortedMap().forEach { (rank, modules) ->
                add(AtlasDirectoryEntry(null, when {
                    rank > 0 -> "第 $rank 层"
                    scene.trunkIndex in modules -> "主干与根模块"
                    else -> "根模块"
                }))
                modules.forEach { add(AtlasDirectoryEntry(it, "")) }
            }
        }
    }
    Surface(
        modifier = modifier.widthIn(min = 212.dp, max = 252.dp),
        shape = RoundedCornerShape(18.dp),
        color = MaterialTheme.colorScheme.surface.copy(alpha = if (darkMode) .91f else .96f),
        tonalElevation = 6.dp,
    ) {
        Column(Modifier.padding(horizontal = 10.dp, vertical = 9.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 3.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text("模块与层级", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                Text("${scene.atlas.modules.size}", fontSize = 10.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            LazyColumn(
                modifier = Modifier.heightIn(max = 410.dp),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                items(entries) { entry ->
                    val moduleIndex = entry.moduleIndex
                    if (moduleIndex == null) {
                        Text(
                            entry.title,
                            modifier = Modifier.padding(start = 5.dp, top = 8.dp, bottom = 3.dp),
                            color = MaterialTheme.colorScheme.primary,
                            fontSize = 9.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                    } else {
                        val module = scene.atlas.modules[moduleIndex]
                        val files = scene.atlas.files.withIndex().filter { it.value.moduleIndex == moduleIndex }
                        val functionCount = scene.functionCountsByFile.indices
                            .filter { scene.atlas.files[it].moduleIndex == moduleIndex }
                            .sumOf { scene.functionCountsByFile[it] }
                        val rank = scene.moduleRanks[moduleIndex]
                        val role = when {
                            moduleIndex == scene.trunkIndex -> "主干"
                            rank == 0 -> "根"
                            else -> "L$rank"
                        }
                        val rgb = scene.moduleColors[moduleIndex]
                        val swatch = Color(rgb[0].coerceIn(0f, 1f), rgb[1].coerceIn(0f, 1f), rgb[2].coerceIn(0f, 1f))
                        val selected = selectedModule == moduleIndex
                        Surface(
                            modifier = Modifier.fillMaxWidth(),
                            onClick = { onSelect(moduleIndex) },
                            shape = RoundedCornerShape(10.dp),
                            color = if (selected) MaterialTheme.colorScheme.secondaryContainer else Color.Transparent,
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 7.dp, vertical = 5.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(7.dp),
                            ) {
                                Box(Modifier.size(9.dp).background(swatch, CircleShape))
                                Column(Modifier.weight(1f)) {
                                    Text(module.label, fontSize = 10.sp, fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text("${files.size} 个文件 · ${functionCount} 个函数", fontSize = 8.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
                                }
                                Text(role, fontSize = 8.sp, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }
            }
        }
    }
}

private fun crossModuleEdgeCount(atlas: DependencyAtlas) = atlas.edges.count { edge ->
    atlas.files.getOrNull(edge.fromFile)?.moduleIndex != atlas.files.getOrNull(edge.toFile)?.moduleIndex
}

private fun AtlasSelectionKind.localizedLabel() = when (this) {
    AtlasSelectionKind.MODULE -> "模块"
    AtlasSelectionKind.FILE -> "文件"
    AtlasSelectionKind.FUNCTION -> "函数"
}

private fun selectionDetails(atlas: DependencyAtlas, scene: DependencyAtlasScene, selection: AtlasSelection): Pair<String, String> = when (selection.kind) {
    AtlasSelectionKind.MODULE -> {
        val module = atlas.modules.getOrNull(selection.moduleIndex)
        if (module == null) "Module" to "" else {
            val indices = atlas.files.indices.filter { atlas.files[it].moduleIndex == selection.moduleIndex }
            val fileSet = indices.toSet()
            val functionCount = atlas.functions.count { it.fileIndex in fileSet }
            val rank = scene.moduleRanks[selection.moduleIndex]
            val layer = when {
                selection.moduleIndex == scene.trunkIndex -> "主干"
                rank == 0 -> "根模块"
                else -> "第 $rank 层"
            }
            module.label to "$layer · ${module.path} · ${indices.size} 个文件 · $functionCount 个函数 · 扇入 ${module.fanIn} / 扇出 ${module.fanOut}"
        }
    }
    AtlasSelectionKind.FILE -> {
        val file = atlas.files.getOrNull(selection.fileIndex)
        if (file == null) "文件" to "" else file.path to "${atlas.modules[file.moduleIndex].label} · ${file.loc} 行代码 · ${atlas.functions.count { it.fileIndex == selection.fileIndex }} 个函数"
    }
    AtlasSelectionKind.FUNCTION -> {
        val function = atlas.functions.getOrNull(selection.functionIndex)
        val file = function?.let { atlas.files.getOrNull(it.fileIndex) }
        if (function == null || file == null) "函数" to "" else function.name to "${file.path}:${function.line} · 复杂度 ${function.complexity} · ${atlas.modules[file.moduleIndex].label}"
    }
}

private class AtlasGlSurfaceView(context: Context, scene: DependencyAtlasScene, darkMode: Boolean) : GLSurfaceView(context) {
    private val atlasRenderer = AtlasGlRenderer(scene, darkMode)
    val projectionSnapshot get() = atlasRenderer.projectionSnapshot
    private var selectionListener: (AtlasSelection?) -> Unit = {}
    private val scaleDetector = ScaleGestureDetector(context, object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
        override fun onScale(detector: ScaleGestureDetector): Boolean {
            atlasRenderer.zoom(detector.scaleFactor); requestRender(); return true
        }
    })
    private var downX = 0f; private var downY = 0f; private var lastX = 0f; private var lastY = 0f
    private var moved = false
    init {
        setEGLContextClientVersion(3)
        preserveEGLContextOnPause = true
        setRenderer(atlasRenderer)
        renderMode = RENDERMODE_CONTINUOUSLY
        isFocusable = true
        isFocusableInTouchMode = true
    }
    fun setSelectionListener(listener: (AtlasSelection?) -> Unit) { selectionListener = listener }
    fun setDarkMode(value: Boolean) { atlasRenderer.setDarkMode(value); requestRender() }
    fun resetCamera() { atlasRenderer.reset(); requestRender() }
    fun highlight(value: AtlasSelection?) { atlasRenderer.setSelection(value); requestRender() }
    fun zoomBy(scale: Float) { atlasRenderer.zoom(scale); requestRender() }
    override fun onTouchEvent(event: MotionEvent): Boolean {
        scaleDetector.onTouchEvent(event)
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> { downX = event.x; downY = event.y; lastX = event.x; lastY = event.y; moved = false; return true }
            MotionEvent.ACTION_POINTER_DOWN -> moved = true
            MotionEvent.ACTION_MOVE -> {
                if (event.pointerCount == 1 && !scaleDetector.isInProgress) {
                    val dx = event.x - lastX; val dy = event.y - lastY
                    if (abs(event.x - downX) + abs(event.y - downY) > 7f) moved = true
                    atlasRenderer.rotate(dx, dy); requestRender()
                }
                lastX = event.x; lastY = event.y
                return true
            }
            MotionEvent.ACTION_UP -> {
                if (!moved && !scaleDetector.isInProgress) {
                    val value = atlasRenderer.pick(event.x, event.y, width, height)
                    atlasRenderer.setSelection(value); selectionListener(value); requestRender()
                }
                performClick(); return true
            }
            MotionEvent.ACTION_CANCEL -> return true
        }
        return true
    }
    override fun performClick(): Boolean { super.performClick(); return true }
}

private class AtlasGlRenderer(private val scene: DependencyAtlasScene, darkMode: Boolean) : GLSurfaceView.Renderer {
    @Volatile private var yaw = 26f
    @Volatile private var pitch = 14f
    @Volatile private var zoomFactor = 1f
    @Volatile private var dark = darkMode
    @Volatile private var selection: AtlasSelection? = null
    @Volatile private var surfaceWidth = 1
    @Volatile private var surfaceHeight = 1
    private var centerY = 0f
    private var pointProgram = 0
    private var lineProgram = 0
    private var pointBuffer = 0
    private var threadBuffer = 0
    private var startNanos = 0L
    private val projection = FloatArray(16)
    private val view = FloatArray(16)
    private val model = FloatArray(16)
    private val viewModel = FloatArray(16)
    private val mvp = FloatArray(16)
    private val points = directFloatBuffer(scene.pointVertices)
    private val threads = directFloatBuffer(scene.importLinePositions)
    private val pointOrder = AtlasDepthOrder(scene)
    private var orderBuffer = 0
    private var lastPitch = Float.NaN
    private var lastYaw = Float.NaN
    private var lastDistance = Float.NaN
    private val growHeight = (scene.moduleRanks.maxOrNull()?.coerceAtLeast(1) ?: 1) * .8f + 2.05f
    private val homeDistance = (growHeight * 1.53f).coerceAtLeast(6.7f)
    val projectionSnapshot = mutableStateOf<AtlasProjection?>(null)

    override fun onSurfaceCreated(gl: GL10?, config: EGLConfig?) {
        pointProgram = linkProgram(POINT_VERTEX_SHADER, POINT_FRAGMENT_SHADER)
        lineProgram = linkProgram(LINE_VERTEX_SHADER, LINE_FRAGMENT_SHADER)
        pointBuffer = uploadBuffer(points)
        threadBuffer = uploadBuffer(threads)
        val names = IntArray(1)
        GLES30.glGenBuffers(1, names, 0)
        orderBuffer = names[0]
        lastYaw = Float.NaN
        GLES30.glEnable(GLES30.GL_BLEND)
        GLES30.glDisable(GLES30.GL_DEPTH_TEST)
        GLES30.glDepthMask(false)
        GLES30.glDisable(GLES30.GL_CULL_FACE)
        startNanos = System.nanoTime()
        Log.i(ATLAS_TAG, "GLES 3 ready, pointCount=${scene.pointCount}, functions=${scene.pointBreakdown.functions}, files=${scene.pointBreakdown.files}, modules=${scene.pointBreakdown.modules}, LOC haze=${scene.pointBreakdown.locHaze}, bark=${scene.pointBreakdown.trunkBark}, branch particles=${scene.pointBreakdown.branchParticles}, ground=${scene.pointBreakdown.groundDust}, module thread vertices=${scene.importLinePositions.size / 3}")
    }

    override fun onSurfaceChanged(gl: GL10?, width: Int, height: Int) {
        surfaceWidth = width.coerceAtLeast(1)
        surfaceHeight = height.coerceAtLeast(1)
        lastYaw = Float.NaN
        GLES30.glViewport(0, 0, surfaceWidth, surfaceHeight)
        updateCenterAndProjection(surfaceWidth, surfaceHeight)
    }

    override fun onDrawFrame(gl: GL10?) {
        if (dark) GLES30.glClearColor(.036f, .041f, .082f, 1f) else GLES30.glClearColor(.955f, .96f, .985f, 1f)
        GLES30.glBlendFunc(GLES30.GL_SRC_ALPHA, GLES30.GL_ONE_MINUS_SRC_ALPHA)
        GLES30.glClear(GLES30.GL_COLOR_BUFFER_BIT)
        val currentYaw = yaw
        val currentPitch = pitch
        val distance = homeDistance / zoomFactor
        val rotated = currentPitch != lastPitch || currentYaw != lastYaw
        if (rotated || distance != lastDistance) {
            updateMatrices(currentYaw, currentPitch, distance)
            if (rotated) {
                GLES30.glBindBuffer(GLES30.GL_ELEMENT_ARRAY_BUFFER, orderBuffer)
                GLES30.glBufferData(GLES30.GL_ELEMENT_ARRAY_BUFFER, scene.pointCount * 4,
                    pointOrder.backToFront(viewModel), GLES30.GL_DYNAMIC_DRAW)
            }
            lastPitch = currentPitch
            lastYaw = currentYaw
            lastDistance = distance
            projectionSnapshot.value = AtlasProjection(mvp.copyOf(), surfaceWidth, surfaceHeight)
        }
        val time = (System.nanoTime() - startNanos) / 1_000_000_000f

        if (scene.importLinePositions.isNotEmpty() && time > 1.4f) {
            GLES30.glUseProgram(lineProgram)
            uniformMatrix(lineProgram, "uMvp", mvp)
            GLES30.glUniform4f(GLES30.glGetUniformLocation(lineProgram, "uTint"), if (dark) .64f else .26f, if (dark) .59f else .24f, if (dark) 1f else .53f, (if (dark) .28f else .21f) * (time - 1.4f).coerceIn(0f, 1f))
            bindLineBuffer(threadBuffer)
            GLES30.glDrawArrays(GLES30.GL_LINES, 0, scene.importLinePositions.size / 3)
        }
        GLES30.glUseProgram(pointProgram)
        uniformMatrix(pointProgram, "uMvp", mvp)
        GLES30.glUniform1f(GLES30.glGetUniformLocation(pointProgram, "uViewportHeight"), surfaceHeight.toFloat())
        GLES30.glUniform1f(GLES30.glGetUniformLocation(pointProgram, "uTime"), time)
        GLES30.glUniform1f(GLES30.glGetUniformLocation(pointProgram, "uDarkMode"), if (dark) 1f else 0f)
        uniformMatrix(pointProgram, "uViewModel", viewModel)
        GLES30.glUniform1f(GLES30.glGetUniformLocation(pointProgram, "uGrowHeight"), growHeight)
        val active = selection
        GLES30.glUniform1f(GLES30.glGetUniformLocation(pointProgram, "uModule"), active?.moduleIndex?.toFloat() ?: -1f)
        GLES30.glUniform1f(GLES30.glGetUniformLocation(pointProgram, "uDistance"), distance)
        val ring = GLES30.glGetUniformLocation(pointProgram, "uRing")
        GLES30.glUniform1i(ring, 0)
        bindPointBuffer(pointBuffer)
        GLES30.glBindBuffer(GLES30.GL_ELEMENT_ARRAY_BUFFER, orderBuffer)
        GLES30.glDrawElements(GLES30.GL_POINTS, scene.pointCount, GLES30.GL_UNSIGNED_INT, 0)
        if (active != null) {
            val first = when (active.kind) {
                AtlasSelectionKind.FUNCTION -> active.functionIndex
                AtlasSelectionKind.FILE -> scene.pointBreakdown.functions + active.fileIndex
                AtlasSelectionKind.MODULE -> scene.pointBreakdown.functions + scene.pointBreakdown.files + active.moduleIndex
            }
            GLES30.glUniform1i(ring, 1)
            GLES30.glDrawArrays(GLES30.GL_POINTS, first, 1)
        }
        GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, 0)
    }

    fun setDarkMode(value: Boolean) { dark = value }
    fun setSelection(value: AtlasSelection?) { selection = value }
    fun reset() { yaw = 26f; pitch = 14f; zoomFactor = 1f; setSelection(null) }
    fun rotate(dx: Float, dy: Float) { yaw += dx * .38f; pitch = (pitch + dy * .32f).coerceIn(-78f, 78f) }
    fun zoom(scale: Float) { if (scale > 0f) zoomFactor = (zoomFactor * scale).coerceIn(.48f, 2.7f) }

    fun pick(x: Float, y: Float, width: Int, height: Int): AtlasSelection? {
        if (width <= 0 || height <= 0) return null
        val matrix = projectionSnapshot.value?.matrix ?: return null
        var bestD2 = 29f * 29f
        var best: AtlasSelection? = null
        fun scan(positions: FloatArray, count: Int, radius: Float, make: (Int) -> AtlasSelection) {
            val input = FloatArray(4)
            val output = FloatArray(4)
            for (index in 0 until count) {
                val o = index * 3
                input[0] = positions[o]; input[1] = positions[o + 1]; input[2] = positions[o + 2]; input[3] = 1f
                Matrix.multiplyMV(output, 0, matrix, 0, input, 0)
                if (output[3] <= .05f) continue
                val sx = (output[0] / output[3] * .5f + .5f) * width
                val sy = (.5f - output[1] / output[3] * .5f) * height
                val dx = sx - x; val dy = sy - y
                val d2 = dx * dx + dy * dy
                if (d2 < bestD2 && d2 <= radius * radius) { bestD2 = d2; best = make(index) }
            }
        }
        scan(scene.modulePositions, scene.atlas.modules.size, 26f) { AtlasSelection(AtlasSelectionKind.MODULE, it) }
        scan(scene.filePositions, scene.atlas.files.size, 20f) { AtlasSelection(AtlasSelectionKind.FILE, scene.atlas.files[it].moduleIndex, fileIndex = it) }
        scan(scene.functionPositions, scene.atlas.functions.size, 16f) { AtlasSelection(AtlasSelectionKind.FUNCTION, scene.functionModuleIndices[it], scene.atlas.functions[it].fileIndex, it) }
        return best
    }

    private fun updateCenterAndProjection(width: Int, height: Int) {
        centerY = (scene.modulePositions.indices.filter { it % 3 == 1 }
            .maxOfOrNull { scene.modulePositions[it] } ?: 3f) * .504f
        Matrix.perspectiveM(projection, 0, 42f, width.toFloat() / height, .05f, 100f)
    }

    private fun updateMatrices(yaw: Float, pitch: Float, distance: Float) {
        Matrix.setLookAtM(view, 0, 0f, centerY, distance, 0f, centerY, 0f, 0f, 1f, 0f)
        Matrix.setIdentityM(model, 0)
        Matrix.translateM(model, 0, 0f, centerY, 0f)
        Matrix.rotateM(model, 0, pitch, 1f, 0f, 0f)
        Matrix.rotateM(model, 0, yaw, 0f, 1f, 0f)
        Matrix.translateM(model, 0, 0f, -centerY, 0f)
        Matrix.multiplyMM(viewModel, 0, view, 0, model, 0)
        Matrix.multiplyMM(mvp, 0, projection, 0, viewModel, 0)
    }

    private fun bindPointBuffer(id: Int) {
        GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, id)
        val stride = ATLAS_POINT_STRIDE * 4
        attribute(pointProgram, "aPosition", 3, stride, 0)
        attribute(pointProgram, "aColor", 3, stride, 12)
        attribute(pointProgram, "aPointSize", 1, stride, 24)
        attribute(pointProgram, "aAlpha", 1, stride, 28)
        attribute(pointProgram, "aPhase", 1, stride, 32)
        attribute(pointProgram, "aModule", 1, stride, 36)
        attribute(pointProgram, "aAxis", 3, stride, 40)
    }

    private fun bindLineBuffer(id: Int) {
        GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, id)
        val position = GLES30.glGetAttribLocation(lineProgram, "aPosition")
        GLES30.glEnableVertexAttribArray(position)
        GLES30.glVertexAttribPointer(position, 3, GLES30.GL_FLOAT, false, 12, 0)
    }

    private fun attribute(program: Int, name: String, size: Int, stride: Int, offset: Int) {
        val location = GLES30.glGetAttribLocation(program, name)
        GLES30.glEnableVertexAttribArray(location)
        GLES30.glVertexAttribPointer(location, size, GLES30.GL_FLOAT, false, stride, offset)
    }

    private fun uniformMatrix(program: Int, name: String, matrix: FloatArray) {
        GLES30.glUniformMatrix4fv(GLES30.glGetUniformLocation(program, name), 1, false, matrix, 0)
    }

    private fun uploadBuffer(source: FloatBuffer): Int {
        val ids = IntArray(1)
        GLES30.glGenBuffers(1, ids, 0)
        GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, ids[0])
        GLES30.glBufferData(GLES30.GL_ARRAY_BUFFER, source.capacity() * 4, source, GLES30.GL_STATIC_DRAW)
        return ids[0]
    }

    private fun linkProgram(vertex: String, fragment: String): Int {
        fun compile(type: Int, source: String): Int {
            val shader = GLES30.glCreateShader(type)
            GLES30.glShaderSource(shader, source.trimStart())
            GLES30.glCompileShader(shader)
            val status = IntArray(1); GLES30.glGetShaderiv(shader, GLES30.GL_COMPILE_STATUS, status, 0)
            if (status[0] == 0) {
                val log = GLES30.glGetShaderInfoLog(shader); GLES30.glDeleteShader(shader)
                throw IllegalStateException("ES shader compile failed: $log")
            }
            return shader
        }
        val vs = compile(GLES30.GL_VERTEX_SHADER, vertex); val fs = compile(GLES30.GL_FRAGMENT_SHADER, fragment)
        val program = GLES30.glCreateProgram()
        GLES30.glAttachShader(program, vs); GLES30.glAttachShader(program, fs); GLES30.glLinkProgram(program)
        GLES30.glDeleteShader(vs); GLES30.glDeleteShader(fs)
        val status = IntArray(1); GLES30.glGetProgramiv(program, GLES30.GL_LINK_STATUS, status, 0)
        if (status[0] == 0) {
            val log = GLES30.glGetProgramInfoLog(program); GLES30.glDeleteProgram(program)
            throw IllegalStateException("ES program link failed: $log")
        }
        return program
    }
}

private fun directFloatBuffer(values: FloatArray): FloatBuffer =
    ByteBuffer.allocateDirect(values.size * Float.SIZE_BYTES).order(ByteOrder.nativeOrder()).asFloatBuffer().apply { put(values); position(0) }

/**
 * Sort only when the camera rotates. Binning by view-space depth keeps the GL
 * vertex buffer immutable. Translation and positive zoom do not change order.
 */
private class AtlasDepthOrder(private val scene: DependencyAtlasScene) {
    private val counts = IntArray(4096)
    private val bins = IntArray(scene.pointCount)
    private val indices = IntArray(scene.pointCount)
    private val output = ByteBuffer.allocateDirect(scene.pointCount * 4).order(ByteOrder.nativeOrder()).asIntBuffer()

    fun backToFront(viewModel: FloatArray): java.nio.IntBuffer {
        val x = viewModel[2]
        val y = viewModel[6]
        val z = viewModel[10]
        val points = scene.pointVertices
        counts.fill(0)
        val extent = 5f + .8f * (scene.moduleRanks.maxOrNull() ?: 0)
        val scale = counts.size / (2f * extent)
        for (i in bins.indices) {
            val offset = i * ATLAS_POINT_STRIDE
            val depth = x * points[offset] + y * points[offset + 1] + z * points[offset + 2]
            val bin = ((depth + extent) * scale).toInt().coerceIn(0, counts.lastIndex)
            bins[i] = bin
            counts[bin]++
        }
        var cursor = 0
        for (j in counts.indices) {
            val n = counts[j]
            counts[j] = cursor
            cursor += n
        }
        for (i in bins.indices) indices[counts[bins[i]]++] = i
        output.rewind()
        output.put(indices)
        output.rewind()
        return output
    }
}

private const val POINT_VERTEX_SHADER = """#version 300 es
precision highp float;
uniform mat4 uMvp;
uniform mat4 uViewModel;
uniform float uViewportHeight;
uniform float uTime;
uniform float uGrowHeight;
uniform float uModule;
uniform float uDistance;
uniform float uDarkMode;
uniform bool uRing;
in vec3 aPosition;
in vec3 aColor;
in float aPointSize;
in float aAlpha;
in float aPhase;
in float aModule;
in vec3 aAxis;
flat out vec3 vConic;
flat out vec3 vColor;
flat out float vAlpha;
void main() {
  vec4 clip = uMvp * vec4(aPosition, 1.0);
  gl_Position = clip;
  float depth = max(clip.w, 0.1);
  // 3D covariance in local space is s^2 (I + axis * axis^T). Apply the
  // perspective Jacobian to both terms, in screen units with y pointing up.
  vec3 axis = mat3(uViewModel) * aAxis;
  vec2 slope = (uViewModel * vec4(aPosition, 1.0)).xy / depth;
  vec2 tangent = axis.xy + slope * axis.z;
  vec2 diag = vec2(1.0) + slope * slope + tangent * tangent;
  float crossTerm = slope.x * slope.y + tangent.x * tangent.y;
  float determinant = diag.x * diag.y - crossTerm * crossTerm;
  float bound = max(diag.x, diag.y);
  vConic = vec3(diag.y, -2.0 * crossTerm, diag.x) * (bound / determinant);
  float delay = clamp((aPosition.y + 0.3) / uGrowHeight, 0.0, 1.0) * 0.85;
  float growth = smoothstep(delay, delay + 0.15, uTime * 0.46);
  float pulse = 0.94 + 0.06 * sin(uTime * 1.35 + aPhase * 6.2831853);
  float focus = uModule < 0.0 ? 1.0 : (aModule == uModule ? 1.14 : 0.12);
  float nearLight = clamp(1.0 + (uDistance - depth) * 0.21, 0.55, 1.35);
  float diameter = aPointSize * uViewportHeight * 0.013 / depth;
  bool wood = dot(aAxis,aAxis) > 0.0;
  gl_PointSize = clamp(diameter * sqrt(bound) * growth * (wood ? 1.22 : 1.0), 1.5, 68.0);
  vec3 tint = clamp((aColor - 0.5) * 1.60 + 0.32, 0.0, 1.0);
  vColor = mix(tint * 0.68 - 0.11, tint, uDarkMode) * nearLight;
  vAlpha = min(1.0, aAlpha * growth * focus * pulse * (wood ? 1.28 : 1.0));
  if (uRing) {
      gl_PointSize = 39.0 + 3.0 * sin(uTime * 3.0);
      vColor = mix(vec3(0.13,0.07,0.40), vec3(1.0,0.94,0.70), uDarkMode);
  }
}
"""

private const val POINT_FRAGMENT_SHADER = """#version 300 es
precision highp float;
uniform bool uRing;
flat in vec3 vConic;
flat in vec3 vColor;
flat in float vAlpha;
out vec4 fragColor;
void main() {
  vec2 p = (gl_PointCoord - 0.5) * vec2(2.0, -2.0);
  if (uRing) {
    fragColor = vec4(vColor, 1.0 - smoothstep(0.045,0.135,abs(length(p)-0.83)));
    return;
  }
  float d2 = dot(vConic, vec3(p.x*p.x, p.x*p.y, p.y*p.y));
  if (d2 > 1.0) discard;
  float weight = exp(-4.5 * d2);
  fragColor = vec4(vColor * (0.90 + 0.4 * weight), weight * vAlpha);
}
"""

private const val LINE_VERTEX_SHADER = """
#version 300 es
precision highp float;
uniform mat4 uMvp;
in vec3 aPosition;
void main() { gl_Position = uMvp * vec4(aPosition, 1.0); }
"""

private const val LINE_FRAGMENT_SHADER = """
#version 300 es
precision highp float;
uniform vec4 uTint;
out vec4 fragColor;
void main() { fragColor = uTint; }
"""

