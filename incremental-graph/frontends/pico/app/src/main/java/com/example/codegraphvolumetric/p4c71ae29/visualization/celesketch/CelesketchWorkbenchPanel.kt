package com.example.codegraphvolumetric.p4c71ae29.visualization.celesketch

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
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
import androidx.compose.ui.unit.dp
import com.example.codegraphvolumetric.p4c71ae29.connection.PicoDiagramRepository
import com.pico.spatial.ui.design.Button
import com.pico.spatial.ui.design.PicoTheme
import com.pico.spatial.ui.design.Text
import com.pico.spatial.ui.foundation.content.SpatialView
import com.pico.spatial.ui.foundation.gesture.detectSpatialDragGesture
import com.pico.spatial.ui.foundation.gesture.detectSpatialScaleGesture
import com.pico.spatial.ui.foundation.gesture.detectSpatialTapGesture
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

private val Paper = Color(0xFFFCFAF2)
private val Muted = Color(0xFFB4AFA3)
private val Gold = Color(0xFFFEF3C4)
private val LiveGreen = Color(0xFF4ADE80)
private val OfflineDim = Color(0xFF6B7280)
private val GlassPill = Color(0xAA060C16)

/**
 * Spatial Celesketch tabletop workbench integrated directly into CodeGraphVolumetric.
 * Consumes unified `celesketch-3d.json` via `PicoDiagramRepository` (shared connection layer)
 * with bundled asset fallback and live SSE incremental sync.
 */
@Composable
fun CelesketchWorkbenchPanel(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val bundledJson = remember(context) {
        runCatching {
            PicoDiagramRepository.readBundledCelesketchDocumentBlocking(context)
        }.getOrElse { "{\"name\":\"Workspace\",\"theme\":\"celesketch\",\"components\":[],\"connections\":[]}" }
    }

    var liveConnected by remember { mutableStateOf(false) }
    var documentJson by remember { mutableStateOf(bundledJson) }
    var world by remember { mutableStateOf<String?>(null) }
    var selectedId by remember { mutableStateOf<String?>(null) }
    var transitioning by remember { mutableStateOf(false) }
    var renderedScene by remember { mutableStateOf<RenderedSpatialScene?>(null) }

    val document = remember(documentJson) { parseGraphDocument(JSONObject(documentJson)) }
    val precomputedWorlds = remember(document) {
        HashMap<String?, RenderScene>().apply {
            put(null, document.renderScene(null))
        }
    }
    val projectedScene = remember(document, world) {
        precomputedWorlds.getOrPut(world) { document.renderScene(world) }
    }

    // Background preload every container sub-world so recursive drill-down is instant (<1ms).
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

    // Live sync against the shared Archify 4173 backend via PicoDiagramRepository + SSE /events.
    val currentDocJson = rememberUpdatedState(documentJson)
    val currentWorld = rememberUpdatedState(world)
    suspend fun syncLatestFromBackend() {
        val live = PicoDiagramRepository.tryFetchLiveCelesketchDocument()
        if (live != null) {
            liveConnected = true
            val (_, latestDoc) = live
            if (latestDoc != currentDocJson.value) {
                val newDoc = withContext(Dispatchers.Default) { parseGraphDocument(JSONObject(latestDoc)) }
                val validWorld = currentWorld.value?.takeIf { id -> newDoc.componentById.containsKey(id) }
                val updatedScene = withContext(Dispatchers.Default) { newDoc.renderScene(validWorld) }
                documentJson = latestDoc
                world = validWorld
                selectedId = null
                renderedScene?.replaceDocument(validWorld, updatedScene, SceneTransition.SYNC_PULSE)
            }
        } else {
            liveConnected = false
        }
    }

    LaunchedEffect(Unit) {
        syncLatestFromBackend()
        PicoDiagramRepository.observeLiveEvents(
            onConnectionChanged = { connected, _ -> liveConnected = connected },
        ) { event ->
            if (event.event == "update" || event.event == "turn") {
                val views = event.renderedViews()
                if (views.isEmpty() || "celesketch-3d" in views || event.settingsChanged()) {
                    syncLatestFromBackend()
                }
            }
        }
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
        if (selectedId == id && document.components.any { it.parent == id }) {
            navigateToWorld(id, drillIn = true)
        } else {
            selectedId = id
            renderedScene?.setFocusedComponent(id)
        }
    }
    val currentScene = rememberUpdatedState(renderedScene)
    DisposableEffect(Unit) {
        onDispose { currentScene.value?.dispose() }
    }

    val breadcrumb = remember(document, world) {
        if (world == null) document.name
        else buildString {
            append(document.name)
            document.componentPath(world!!).forEach { node ->
                append("  ›  ")
                append(node.name)
            }
        }
    }
    val selectedComponent = selectedId?.let { id -> projectedScene.components.firstOrNull { it.id == id } }

    Box(modifier = modifier) {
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

        Row(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .padding(bottom = 14.dp)
                .clip(RoundedCornerShape(24.dp))
                .background(GlassPill)
                .padding(horizontal = 18.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (world != null) {
                Button(
                    enabled = !transitioning,
                    onClick = {
                        val path = document.componentPath(world!!)
                        navigateToWorld(path.dropLast(1).lastOrNull()?.id, drillIn = false)
                    },
                ) {
                    Text("‹ Back", color = Paper, fontWeight = FontWeight.SemiBold)
                }
            }
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .size(7.dp)
                            .clip(CircleShape)
                            .background(if (liveConnected) LiveGreen else OfflineDim),
                    )
                    Text(
                        breadcrumb,
                        color = Paper,
                        fontWeight = FontWeight.SemiBold,
                        style = PicoTheme.typography.titleSmall,
                    )
                }
                Text(
                    when {
                        selectedComponent != null && selectedComponent.hasChildren ->
                            "${selectedComponent.name}  ·  Tap again or Enter to expand"
                        selectedComponent != null ->
                            "${selectedComponent.name}  ·  ${selectedComponent.type.uppercase()}"
                        liveConnected ->
                            "Live · Archify 4173  ·  ${projectedScene.components.size} nodes"
                        else ->
                            "Bundled  ·  ${projectedScene.components.size} nodes  ·  Drag to orbit"
                    },
                    color = if (selectedComponent != null) Gold else Muted,
                    style = PicoTheme.typography.labelSmall,
                )
            }
            if (selectedComponent?.hasChildren == true) {
                Button(
                    enabled = !transitioning,
                    onClick = { navigateToWorld(selectedComponent.id, drillIn = true) },
                ) {
                    Text("Enter ›", color = Gold, fontWeight = FontWeight.SemiBold)
                }
            }
            Button(onClick = { renderedScene?.resetView() }) {
                Text("Reset", color = Paper)
            }
        }
    }
}
