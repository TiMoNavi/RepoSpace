package com.example.codegraphvolumetric.p4c71ae29.visualization.celesketch

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.NodeInspection
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.SpatialLayerZ
import com.pico.spatial.ui.design.PicoTheme
import com.pico.spatial.ui.design.Text
import com.pico.spatial.ui.foundation.content.SpatialView
import com.pico.spatial.ui.foundation.gesture.detectSpatialDragGesture
import com.pico.spatial.ui.foundation.gesture.detectSpatialScaleGesture
import com.pico.spatial.ui.foundation.gesture.detectSpatialTapGesture
import com.pico.spatial.ui.foundation.layout.zOffset
import com.pico.spatial.ui.foundation.material.backgroundMaterial
import com.pico.spatial.ui.platform.Material
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

@Stable
class CelesketchStageController {
    var breadcrumb by mutableStateOf("Celesketch 3D")
        internal set
    var canGoBack by mutableStateOf(false)
        internal set
    var canEnterSelected by mutableStateOf(false)
        internal set
    var selectedLabel by mutableStateOf<String?>(null)
        internal set
    var nodeCount by mutableStateOf(0)
        internal set

    internal var onZoomBy: ((Float) -> Unit)? = null
    internal var onResetView: (() -> Unit)? = null
    internal var onGoBack: (() -> Unit)? = null
    internal var onEnterSelected: (() -> Unit)? = null

    fun zoomOut() {
        onZoomBy?.invoke(0.84f)
    }

    fun zoomIn() {
        onZoomBy?.invoke(1.18f)
    }

    fun resetView() {
        onResetView?.invoke()
    }

    fun goBack() {
        onGoBack?.invoke()
    }

    fun enterSelected() {
        onEnterSelected?.invoke()
    }
}

/**
 * Frameless native 3D Celesketch stage styled to match the unified CodeGraphPlanarCanvas HUD:
 * - Full-bleed native PICO Spatial 3D workbench & buildings (`SpatialSceneRenderer`)
 * - Right-side floating frosted glass component pill stack (matching the radial Atlas card stack)
 * - Unified toolbar callbacks (zoom / reset / drill-in / back) and right Subwindow node inspection
 */
@Composable
fun CelesketchSpatialStage(
    documentJson: JSONObject,
    depthEnabled: Boolean,
    controller: CelesketchStageController,
    onInspectNode: (NodeInspection?) -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    val rawDocString = remember(documentJson) { documentJson.toString() }
    val document = remember(rawDocString) { parseGraphDocument(JSONObject(rawDocString)) }

    var world by remember { mutableStateOf<String?>(null) }
    var selectedId by remember { mutableStateOf<String?>(null) }
    var transitioning by remember { mutableStateOf(false) }
    var renderedScene by remember { mutableStateOf<RenderedSpatialScene?>(null) }

    val precomputedWorlds = remember(document) {
        HashMap<String?, RenderScene>().apply {
            put(null, document.renderScene(null))
        }
    }
    val projectedScene = remember(document, world) {
        val validWorld = world?.takeIf { id -> document.componentById.containsKey(id) }
        precomputedWorlds.getOrPut(validWorld) { document.renderScene(validWorld) }
    }

    // Sync live document updates cleanly into the running 3D SpatialScene without recreating the SpatialView.
    var lastMountedDoc by remember { mutableStateOf(rawDocString) }
    LaunchedEffect(rawDocString, renderedScene) {
        val sceneCtrl = renderedScene ?: return@LaunchedEffect
        if (rawDocString != lastMountedDoc) {
            lastMountedDoc = rawDocString
            val validWorld = world?.takeIf { id -> document.componentById.containsKey(id) }
            val updatedScene = withContext(Dispatchers.Default) { document.renderScene(validWorld) }
            world = validWorld
            selectedId = null
            sceneCtrl.replaceDocument(validWorld, updatedScene, SceneTransition.SYNC_PULSE)
        }
    }

    // Background preload every container sub-world so recursive 3D drill-down is instant (<1ms).
    LaunchedEffect(document, renderedScene) {
        val sceneCtrl = renderedScene ?: return@LaunchedEffect
        val containerIds = document.components.mapNotNull { it.parent }.distinct()
        for (cid in containerIds) {
            if (!isActive) break
            val childScene = precomputedWorlds[cid] ?: withContext(Dispatchers.Default) {
                document.renderScene(cid)
            }.also { precomputedWorlds[cid] = it }
            sceneCtrl.preloadWorld(cid, childScene)
            delay(25L)
        }
    }

    val breadcrumb = remember(document, world) {
        if (world == null) document.name
        else buildString {
            append(document.name)
            document.componentPath(world!!).forEach { node ->
                append(" › ")
                append(node.name)
            }
        }
    }

    fun buildInspection(component: RenderComponent): NodeInspection {
        val childCount = document.childrenByParent[component.id]?.size ?: 0
        val inCount = projectedScene.connections.count { it.toId == component.id }
        val outCount = projectedScene.connections.count { it.fromId == component.id }
        return NodeInspection(
            title = component.name,
            subtitle = if (component.hasChildren) "容器节点 · 再次点击或点底部「进入子层」展开" else "3D 架构组件 · $breadcrumb",
            badge = component.type.uppercase(),
            metrics = buildList {
                add("层级路径" to breadcrumb)
                add("组件类型" to component.type)
                add("子组件数" to if (childCount > 0) "$childCount 个（可下钻）" else "0（叶子节点）")
                add("连接关系" to "入 $inCount / 出 $outCount")
            },
        )
    }

    fun navigateToWorld(targetWorld: String?, drillIn: Boolean) {
        if (transitioning) return
        val sceneCtrl = renderedScene ?: return
        transitioning = true
        sceneCtrl.animateExit(drillIn = drillIn)
        scope.launch {
            val targetScene = precomputedWorlds[targetWorld] ?: withContext(Dispatchers.Default) {
                document.renderScene(targetWorld)
            }.also { precomputedWorlds[targetWorld] = it }
            delay(165L)
            selectedId = null
            onInspectNode(null)
            world = targetWorld
            sceneCtrl.switchWorld(
                worldId = targetWorld,
                scene = targetScene,
                transition = if (drillIn) SceneTransition.DRILL_IN else SceneTransition.DRILL_OUT,
            )
            transitioning = false
        }
    }

    val onComponentTap = rememberUpdatedState<(String) -> Unit> { id ->
        if (transitioning) return@rememberUpdatedState
        val tapped = projectedScene.components.firstOrNull { it.id == id }
        if (selectedId == id && tapped?.hasChildren == true) {
            navigateToWorld(id, drillIn = true)
        } else {
            selectedId = id
            renderedScene?.setFocusedComponent(id)
            if (tapped != null) {
                onInspectNode(buildInspection(tapped))
            }
        }
    }

    val selectedComponent = selectedId?.let { id -> projectedScene.components.firstOrNull { it.id == id } }

    // Wire state and actions into the unified Toolbar controller.
    LaunchedEffect(breadcrumb, world, selectedComponent, projectedScene.components.size, renderedScene) {
        controller.breadcrumb = breadcrumb
        controller.canGoBack = world != null
        controller.canEnterSelected = selectedComponent?.hasChildren == true
        controller.selectedLabel = selectedComponent?.name
        controller.nodeCount = projectedScene.components.size
        controller.onZoomBy = { factor -> renderedScene?.zoomBy(factor) }
        controller.onResetView = {
            selectedId = null
            onInspectNode(null)
            renderedScene?.setFocusedComponent(null)
            renderedScene?.resetView()
        }
        controller.onGoBack = {
            world?.let { activeWorld ->
                val path = document.componentPath(activeWorld)
                navigateToWorld(path.dropLast(1).lastOrNull()?.id, drillIn = false)
            }
        }
        controller.onEnterSelected = {
            selectedComponent?.takeIf { it.hasChildren }?.let { comp ->
                navigateToWorld(comp.id, drillIn = true)
            }
        }
    }

    val currentScene = rememberUpdatedState(renderedScene)
    DisposableEffect(Unit) {
        onDispose {
            controller.onZoomBy = null
            controller.onResetView = null
            controller.onGoBack = null
            controller.onEnterSelected = null
            currentScene.value?.dispose()
        }
    }

    Box(modifier = modifier.fillMaxSize()) {
        // Native PICO Spatial 3D Celesketch Workbench & Architectural Entities
        SpatialView(
            modifier = Modifier
                .fillMaxSize()
                .pointerInput(context) {
                    detectSpatialTapGesture(context = context, targetedToEntity = null) { event ->
                        renderedScene?.activateTarget(event.targetEntity)
                    }
                }
                .pointerInput(context) {
                    detectSpatialDragGesture(context = context, targetedToEntity = null) { drag ->
                        val dx = drag.dragAmount.x
                        val dy = drag.dragAmount.y
                        if (dx.isFinite() && dy.isFinite()) {
                            renderedScene?.orbitBy(deltaYawDeg = dx * 0.28f, deltaPitchDeg = dy * 0.20f)
                        }
                    }
                }
                .pointerInput(context) {
                    detectSpatialScaleGesture(context = context, targetedToEntity = null) { scale ->
                        renderedScene?.zoomBy(scale.scaleValue)
                    }
                },
            initial = { content, _ ->
                renderedScene = buildSpatialScene(
                    content = content,
                    scene = projectedScene,
                    transition = SceneTransition.INITIAL,
                ) { id -> onComponentTap.value(id) }
            },
        )

        // Right-side floating frosted glass component pill stack (matching the CodeGraphPlanarCanvas look)
        if (projectedScene.components.isNotEmpty()) {
            val childCounts = remember(document) {
                document.components.groupingBy { it.parent }.eachCount()
            }
            Column(
                modifier = Modifier
                    .align(Alignment.CenterEnd)
                    .padding(top = 88.dp, bottom = 24.dp, end = 24.dp)
                    .width(248.dp)
                    .zOffset { (if (depthEnabled) SpatialLayerZ.FloatingHud else 0.dp).toPx() }
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                projectedScene.components.forEach { comp ->
                    val isSelected = selectedId == comp.id
                    val childCount = childCounts[comp.id] ?: 0
                    val inCount = projectedScene.connections.count { it.toId == comp.id }
                    val outCount = projectedScene.connections.count { it.fromId == comp.id }
                    val dotColor = Color(0xFF000000L or (comp.color and 0x00FFFFFFL))
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(18.dp))
                            .backgroundMaterial(
                                enable = true,
                                style = if (isSelected) Material.Thick else Material.Regular,
                            )
                            .then(
                                if (isSelected) {
                                    Modifier.background(PicoTheme.colorScheme.interaction.copy(alpha = 0.24f))
                                } else {
                                    Modifier
                                },
                            )
                            .clickable { onComponentTap.value(comp.id) }
                            .padding(horizontal = 16.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Box(
                            modifier = Modifier
                                .size(11.dp)
                                .clip(CircleShape)
                                .background(dotColor),
                        )
                        Column(
                            modifier = Modifier.weight(1f),
                            verticalArrangement = Arrangement.spacedBy(2.dp),
                        ) {
                            Text(
                                text = comp.name,
                                style = PicoTheme.typography.titleSmall,
                                fontWeight = FontWeight.Bold,
                                color = PicoTheme.colorScheme.labelPrimary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            val detail = if (childCount > 0) {
                                "${comp.type} · $childCount 子层 · 入 $inCount / 出 $outCount"
                            } else {
                                "${comp.type} · 入 $inCount / 出 $outCount"
                            }
                            Text(
                                text = detail,
                                style = PicoTheme.typography.labelSmall,
                                color = PicoTheme.colorScheme.labelSecondary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }
            }
        }
    }
}
