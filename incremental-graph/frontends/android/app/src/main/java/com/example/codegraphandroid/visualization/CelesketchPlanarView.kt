package com.example.codegraphandroid.visualization

import android.content.Context
import android.opengl.GLSurfaceView
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * Native Android OpenGL ES 3.0 Celesketch 3D architecture workbench renderer sharing the
 * recursive `celesketch-3d` document JSON and unified Material 3 visual style of the Android app.
 */
@Composable
fun CelesketchPlanarView(diagram: CelesketchDiagram, modifier: Modifier = Modifier) {
    val owner = LocalLifecycleOwner.current
    val density = LocalDensity.current.density
    val darkMode = MaterialTheme.colorScheme.background.luminance() < 0.5f
    val cardColor = MaterialTheme.colorScheme.surface.copy(alpha = if (darkMode) 0.88f else 0.94f)

    val doc = remember(diagram.envelope.rawJson) {
        CelesketchDecoder.decode(diagram.documentJson, diagram.envelope.title.ifBlank { "Workspace" })
    }
    var hud by remember(diagram.envelope.rawJson) { mutableStateOf(CelesketchHudState()) }
    var labels by remember(diagram.envelope.rawJson) { mutableStateOf<List<CelesketchProjectedLabel>>(emptyList()) }
    var glView by remember(diagram.envelope.rawJson) { mutableStateOf<CelesketchGlSurfaceView?>(null) }

    DisposableEffect(owner, glView) {
        val surface = glView ?: return@DisposableEffect onDispose { }
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_RESUME -> surface.onResume()
                Lifecycle.Event.ON_PAUSE -> surface.onPause()
                else -> Unit
            }
        }
        owner.lifecycle.addObserver(observer)
        onDispose {
            owner.lifecycle.removeObserver(observer)
            surface.onPause()
        }
    }

    val selectedComp = hud.selectedId?.let { doc.byId[it] }
    val selectedChildren = selectedComp?.let { doc.childrenByParent[it.id].orEmpty() }.orEmpty()
    val worldPath = remember(doc, hud.worldId) {
        hud.worldId?.let { doc.componentPath(it) }.orEmpty()
    }

    Box(modifier.background(Color(0xFF040405))) {
        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { ctx ->
                CelesketchGlSurfaceView(
                    context = ctx,
                    document = doc,
                    density = density,
                    onHudChanged = { next -> hud = next },
                    onLabelsUpdated = { next -> labels = next },
                ).also { glView = it }
            },
            onRelease = { view ->
                view.onPause()
                if (glView === view) glView = null
            },
        )

        // Minimal, borderless 3D-projected floating typography (matching DependencyAtlasView)
        Box(Modifier.fillMaxSize()) {
            labels.forEach { label ->
                Row(
                    modifier = Modifier
                        .offset {
                            IntOffset(
                                x = (label.screenX - 42f).roundToInt(),
                                y = (label.screenY - 18f).roundToInt(),
                            )
                        }
                        .clip(RoundedCornerShape(8.dp))
                        .background(
                            if (label.isSelected) Color(0xCC1E2235)
                            else Color(0x66080A13),
                        )
                        .clickable {
                            glView?.postSceneAction { r ->
                                if (hud.selectedId == label.id && label.childCount > 0) {
                                    r.enterWorld(label.id, "in")
                                } else {
                                    r.selectNode(label.id)
                                }
                            }
                        }
                        .padding(horizontal = 7.dp, vertical = 3.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    Box(
                        Modifier
                            .size(6.dp)
                            .clip(CircleShape)
                            .background(Color(label.colorArgb)),
                    )
                    Text(
                        text = if (label.childCount > 0) "${label.name} (${label.childCount})" else label.name,
                        style = TextStyle(
                            color = if (label.isSelected) Color.White else Color(0xFFE6E8F2),
                            fontSize = 11.sp,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = if (label.isSelected) FontWeight.SemiBold else FontWeight.Medium,
                            shadow = Shadow(color = Color(0xDD000000), offset = Offset(0f, 1f), blurRadius = 4f),
                        ),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }

        // Top-left Material 3 summary card (matches DependencyAtlasView)
        Surface(
            modifier = Modifier
                .align(Alignment.TopStart)
                .padding(12.dp),
            shape = RoundedCornerShape(15.dp),
            color = cardColor,
            tonalElevation = 4.dp,
        ) {
            Column(
                Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                verticalArrangement = Arrangement.spacedBy(3.dp),
            ) {
                Text(
                    "空间架构工作台 3D · ${doc.name}",
                    fontWeight = FontWeight.SemiBold,
                    fontSize = 13.sp,
                    color = MaterialTheme.colorScheme.onSurface,
                )
                Text(
                    "${hud.componentCount} 个组件 · ${hud.connectionCount} 条依赖管道",
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    fontSize = 10.sp,
                )
            }
        }

        // Top-right Material 3 compact action pill (matches DependencyAtlasView)
        Surface(
            modifier = Modifier
                .align(Alignment.TopEnd)
                .padding(12.dp),
            shape = RoundedCornerShape(15.dp),
            color = cardColor,
            tonalElevation = 4.dp,
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(4.dp),
                modifier = Modifier.padding(start = 12.dp, end = 4.dp),
            ) {
                Text(
                    "拖动旋转 · 双指缩放 · 点选展开",
                    fontSize = 10.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                if (hud.worldId != null) {
                    TextButton(onClick = { glView?.postSceneAction { it.stepBackWorld() } }) {
                        Text("返回上层", fontSize = 11.sp)
                    }
                }
                TextButton(onClick = { glView?.postSceneAction { it.resetCamera() } }) {
                    Text("重置", fontSize = 11.sp)
                }
            }
        }

        // Right-bottom Material 3 node inspector card (appears when a node is selected)
        if (selectedComp != null) {
            Surface(
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .padding(14.dp)
                    .width(268.dp)
                    .fillMaxHeight(0.68f),
                shape = RoundedCornerShape(18.dp),
                color = MaterialTheme.colorScheme.surface.copy(alpha = if (darkMode) 0.92f else 0.96f),
                tonalElevation = 6.dp,
            ) {
                Column(
                    Modifier
                        .padding(14.dp)
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Row(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(7.dp),
                            modifier = Modifier.weight(1f),
                        ) {
                            Box(
                                Modifier
                                    .size(9.dp)
                                    .clip(CircleShape)
                                    .background(Color(selectedComp.color.toComposeArgb())),
                            )
                            Text(
                                selectedComp.name,
                                fontWeight = FontWeight.Bold,
                                fontSize = 13.sp,
                                color = MaterialTheme.colorScheme.onSurface,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        TextButton(onClick = { glView?.postSceneAction { it.selectNode(null) } }) {
                            Text("关闭", fontSize = 11.sp)
                        }
                    }

                    Text(
                        "${selectedComp.type.uppercase()} · 坐标 [${selectedComp.gridX.toInt()}, ${selectedComp.gridY.toInt()}, ${selectedComp.gridZ.toInt()}]",
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        fontSize = 10.sp,
                    )

                    if (selectedChildren.isNotEmpty()) {
                        Surface(
                            onClick = { glView?.postSceneAction { it.enterWorld(selectedComp.id, "in") } },
                            shape = RoundedCornerShape(12.dp),
                            color = MaterialTheme.colorScheme.secondaryContainer,
                        ) {
                            Text(
                                "进入内部工作台 (${selectedChildren.size} 子模块)",
                                Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 12.dp, vertical = 8.dp),
                                color = MaterialTheme.colorScheme.onSecondaryContainer,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Medium,
                            )
                        }

                        Text(
                            "子模块列表",
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            selectedChildren.take(14).forEach { child ->
                                Surface(
                                    onClick = {
                                        glView?.postSceneAction { r ->
                                            r.enterWorld(selectedComp.id, "in")
                                            r.selectNode(child.id)
                                        }
                                    },
                                    shape = RoundedCornerShape(10.dp),
                                    color = MaterialTheme.colorScheme.surfaceContainerLow,
                                ) {
                                    Row(
                                        Modifier
                                            .fillMaxWidth()
                                            .padding(horizontal = 10.dp, vertical = 7.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(7.dp),
                                    ) {
                                        Box(
                                            Modifier
                                                .size(7.dp)
                                                .clip(CircleShape)
                                                .background(Color(child.color.toComposeArgb())),
                                        )
                                        Text(
                                            child.name,
                                            color = MaterialTheme.colorScheme.onSurface,
                                            fontSize = 11.sp,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.weight(1f),
                                        )
                                        Text(
                                            child.type,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                            fontSize = 9.sp,
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // Bottom-left Material 3 floating breadcrumb & quick drill pill
        Surface(
            modifier = Modifier
                .align(Alignment.BottomStart)
                .padding(14.dp)
                .widthIn(max = 520.dp),
            shape = RoundedCornerShape(16.dp),
            color = cardColor,
            tonalElevation = 4.dp,
        ) {
            Row(
                modifier = Modifier
                    .horizontalScroll(rememberScrollState())
                    .padding(horizontal = 12.dp, vertical = 7.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                CsCrumb(doc.name, active = hud.worldId == null) {
                    glView?.postSceneAction { it.enterWorld(null, "out") }
                }
                worldPath.forEachIndexed { idx, comp ->
                    Text("›", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 10.sp)
                    CsCrumb(comp.name, active = idx == worldPath.lastIndex) {
                        glView?.postSceneAction { it.enterWorld(comp.id, "out") }
                    }
                }
            }
        }
    }
}

@Composable
private fun CsCrumb(text: String, active: Boolean, onClick: () -> Unit) {
    Text(
        text = text,
        color = if (active) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
        fontSize = 11.sp,
        fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
        modifier = Modifier
            .clip(RoundedCornerShape(6.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 5.dp, vertical = 2.dp),
    )
}

private class CelesketchGlSurfaceView(
    context: Context,
    document: CelesketchDocument,
    density: Float,
    onHudChanged: (CelesketchHudState) -> Unit,
    onLabelsUpdated: (List<CelesketchProjectedLabel>) -> Unit,
) : GLSurfaceView(context) {

    private val renderer = CelesketchRenderer(
        document = document,
        density = density,
        onHudChanged = { next -> post { onHudChanged(next) } },
        onLabelsUpdated = { next -> post { onLabelsUpdated(next) } },
    )

    private val scaleDetector = ScaleGestureDetector(
        context,
        object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
            override fun onScale(detector: ScaleGestureDetector): Boolean {
                val f = detector.scaleFactor
                renderer.postAction { renderer.zoomByFactor(f) }
                return true
            }
        },
    )

    private var downX = 0f
    private var downY = 0f
    private var lastX = 0f
    private var lastY = 0f
    private var moved = false

    init {
        setEGLContextClientVersion(3)
        preserveEGLContextOnPause = true
        setRenderer(renderer)
        renderMode = RENDERMODE_CONTINUOUSLY
    }

    fun postSceneAction(action: (CelesketchRenderer) -> Unit) {
        renderer.postAction { action(renderer) }
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        scaleDetector.onTouchEvent(event)
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                downX = event.x
                downY = event.y
                lastX = downX
                lastY = downY
                moved = false
            }
            MotionEvent.ACTION_POINTER_DOWN -> moved = true
            MotionEvent.ACTION_MOVE -> {
                if (event.pointerCount == 1 && !scaleDetector.isInProgress) {
                    val dx = event.x - lastX
                    val dy = event.y - lastY
                    if (abs(event.x - downX) + abs(event.y - downY) > 10f) moved = true
                    renderer.postAction { renderer.rotateBy(dx, dy) }
                }
                lastX = event.x
                lastY = event.y
            }
            MotionEvent.ACTION_UP -> {
                if (!moved && !scaleDetector.isInProgress) {
                    val tx = event.x
                    val ty = event.y
                    renderer.postAction { renderer.handleTap(tx, ty) }
                }
                performClick()
            }
        }
        return true
    }

    override fun performClick(): Boolean {
        super.performClick()
        return true
    }
}
