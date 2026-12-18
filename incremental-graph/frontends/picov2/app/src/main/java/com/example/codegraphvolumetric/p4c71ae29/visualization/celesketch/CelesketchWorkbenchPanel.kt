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
import com.example.codegraphvolumetric.p4c71ae29.CenterMainSurface
import com.example.codegraphvolumetric.p4c71ae29.DiagramSurface
import com.example.codegraphvolumetric.p4c71ae29.PANEL_ID_LEFT
import com.example.codegraphvolumetric.p4c71ae29.PANEL_ID_MAIN
import com.example.codegraphvolumetric.p4c71ae29.PANEL_ID_RIGHT
import com.example.codegraphvolumetric.p4c71ae29.PANEL_ID_SUBBAR
import com.example.codegraphvolumetric.p4c71ae29.PANEL_SIZE_LEFT
import com.example.codegraphvolumetric.p4c71ae29.PANEL_SIZE_MAIN
import com.example.codegraphvolumetric.p4c71ae29.PANEL_SIZE_RIGHT
import com.example.codegraphvolumetric.p4c71ae29.PANEL_SIZE_SUBBAR
import com.example.codegraphvolumetric.p4c71ae29.WORKSPACE_PANEL_POSES
import com.example.codegraphvolumetric.p4c71ae29.WorkspacePanelFrame
import com.example.codegraphvolumetric.p4c71ae29.applyWorkspacePanelTransform
import com.example.codegraphvolumetric.p4c71ae29.connection.PicoDiagramRepository
import com.example.codegraphvolumetric.p4c71ae29.content.WorkbenchView
import com.pico.spatial.core.ecs.Entity
import com.pico.spatial.ui.design.Chip
import com.pico.spatial.ui.design.Button
import com.pico.spatial.ui.design.PicoTheme
import com.pico.spatial.ui.design.Text
import com.pico.spatial.ui.foundation.content.SpatialView
import com.pico.spatial.ui.foundation.gesture.detectSpatialTapGesture
import com.pico.spatial.ui.foundation.layout.zOffset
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
private const val SHOW_BOTTOM_HUD = false

/**
 * Spatial Celesketch tabletop workbench integrated directly into CodeGraphVolumetric.
 * Consumes unified `celesketch-3d.json` via `PicoDiagramRepository` (shared connection layer)
 * with bundled asset fallback and live SSE incremental sync.
 */
@Composable
fun CelesketchWorkbenchPanel(
    deskOffsetMeters: Float = 0f,
    selectedView: WorkbenchView = WorkbenchView.Sketch,
    onSelectView: (WorkbenchView) -> Unit = {},
    onLowerDesk: () -> Unit = {},
    onRaiseDesk: () -> Unit = {},
    onResetAll: () -> Unit = {},
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var liveConnected by remember { mutableStateOf(false) }
    var documentJson by remember { mutableStateOf<String?>(null) }
    var document by remember { mutableStateOf<GraphDocument?>(null) }
    var world by remember { mutableStateOf<String?>(null) }
    var selectedId by remember { mutableStateOf<String?>(null) }
    var transitioning by remember { mutableStateOf(false) }
    var renderedScene by remember { mutableStateOf<RenderedSpatialScene?>(null) }
    val precomputedWorlds = remember { HashMap<String?, RenderScene>() }
    var projectedScene by remember { mutableStateOf<RenderScene?>(null) }

    // Load 112KB Celesketch JSON + initial root projection off the main thread (prevents ANR freeze).
    LaunchedEffect(context) {
        val (raw, parsed, rootScene) = withContext(Dispatchers.Default) {
            val json = runCatching {
                PicoDiagramRepository.readBundledCelesketchDocumentBlocking(context)
            }.getOrElse { "{\"name\":\"Workspace\",\"theme\":\"celesketch\",\"components\":[],\"connections\":[]}" }
            val doc = parseGraphDocument(JSONObject(json))
            val scene = doc.renderScene(null)
            Triple(json, doc, scene)
        }
        precomputedWorlds.clear()
        precomputedWorlds[null] = rootScene
        documentJson = raw
        document = parsed
        projectedScene = rootScene
    }

    // Live sync against the shared Archify 4173 / MockBackend via PicoDiagramRepository + SSE /events.
    val currentDocJson = rememberUpdatedState(documentJson)
    val currentWorld = rememberUpdatedState(world)
    suspend fun syncLatestFromBackend() {
        val live = PicoDiagramRepository.tryFetchLiveCelesketchDocument()
        if (live != null) {
            liveConnected = true
            val (_, latestDoc) = live
            if (latestDoc != currentDocJson.value) {
                val (newDoc, validWorld, updatedScene) = withContext(Dispatchers.Default) {
                    val doc = parseGraphDocument(JSONObject(latestDoc))
                    val valid = currentWorld.value?.takeIf { id -> doc.componentById.containsKey(id) }
                    val scene = doc.renderScene(valid)
                    Triple(doc, valid, scene)
                }
                precomputedWorlds.clear()
                precomputedWorlds[validWorld] = updatedScene
                documentJson = latestDoc
                document = newDoc
                world = validWorld
                projectedScene = updatedScene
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
        val doc = document ?: return
        if (transitioning) return
        val sceneCtrl = renderedScene ?: return
        transitioning = true
        sceneCtrl.animateExit(drillIn = drillIn)
        scope.launch {
            val targetScene = precomputedWorlds[targetWorld] ?: withContext(Dispatchers.Default) {
                doc.renderScene(targetWorld)
            }.also { precomputedWorlds[targetWorld] = it }
            delay(165L)
            selectedId = null
            world = targetWorld
            projectedScene = targetScene
            sceneCtrl.switchWorld(
                worldId = targetWorld,
                scene = targetScene,
                transition = if (drillIn) SceneTransition.DRILL_IN else SceneTransition.DRILL_OUT,
            )
            transitioning = false
        }
    }

    val onComponentTap = rememberUpdatedState<(String) -> Unit> { id ->
        val doc = document ?: return@rememberUpdatedState
        if (transitioning) return@rememberUpdatedState
        if (selectedId == id && doc.components.any { it.parent == id }) {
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

    val activeDoc = document
    val activeProjected = projectedScene
    if (activeDoc == null || activeProjected == null) {
        Box(modifier = modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Text("正在载入 3D 空间工作台…", color = Paper, style = PicoTheme.typography.bodyMedium)
        }
        return
    }

    val breadcrumb = remember(activeDoc, world) {
        if (world == null) activeDoc.name
        else buildString {
            append(activeDoc.name)
            activeDoc.componentPath(world!!).forEach { node ->
                append("  ›  ")
                append(node.name)
            }
        }
    }
    val selectedComponent = selectedId?.let { id -> activeProjected.components.firstOrNull { it.id == id } }

    Box(modifier = modifier) {
        SpatialView(
            modifier = Modifier
                .fillMaxSize()
                .pointerInput(context) {
                    detectSpatialTapGesture(context = context, targetedToEntity = null) { event ->
                        renderedScene?.activateTarget(event.targetEntity)
                    }
                },
            initial = { content, _ ->
                renderedScene = buildSpatialScene(
                    content = content,
                    scene = activeProjected,
                    transition = SceneTransition.INITIAL,
                ) { id -> onComponentTap.value(id) }
            },
            update = { _, _ -> },
        )

        if (SHOW_BOTTOM_HUD) Row(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .zOffset { 48.dp.toPx() }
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
                        val path = activeDoc.componentPath(world!!)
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
                            "Live · Archify 4173  ·  ${activeProjected.components.size} nodes"
                        else ->
                            "Bundled  ·  ${activeProjected.components.size} nodes  ·  Tap to inspect / drill down"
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
