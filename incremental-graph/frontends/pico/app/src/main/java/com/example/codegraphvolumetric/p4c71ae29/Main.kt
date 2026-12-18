package com.example.codegraphvolumetric.p4c71ae29

import android.util.Log
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import com.example.codegraphvolumetric.p4c71ae29.console.ConsoleScreen
import com.example.codegraphvolumetric.p4c71ae29.console.ConsoleStore
import com.example.codegraphvolumetric.p4c71ae29.content.HomeVolume
import com.example.codegraphvolumetric.p4c71ae29.content.SpatialUnifiedHomePage
import com.example.codegraphvolumetric.p4c71ae29.content.WorkbenchView
import com.pico.spatial.core.ecs.Entity
import com.pico.spatial.core.ecs.ModelEntity
import com.pico.spatial.core.ecs.TransformComponent
import com.pico.spatial.core.ecs.resource.BlendingMode
import com.pico.spatial.core.ecs.resource.MaterialCullingMode
import com.pico.spatial.core.ecs.resource.MeshResource
import com.pico.spatial.core.ecs.resource.UnlitMaterial
import com.pico.spatial.core.math.Color4
import com.pico.spatial.core.math.EulerAngles
import com.pico.spatial.core.math.Vector3
import com.pico.spatial.ui.design.PicoTheme
import com.pico.spatial.ui.foundation.content.SpatialView
import com.pico.spatial.ui.foundation.dsl.Brightness
import com.pico.spatial.ui.foundation.dsl.DefaultWindowContainer
import com.pico.spatial.ui.foundation.dsl.Form
import com.pico.spatial.ui.foundation.dsl.Placement
import com.pico.spatial.ui.foundation.dsl.SpatialAppScope
import com.pico.spatial.ui.foundation.dsl.Stage
import com.pico.spatial.ui.foundation.dsl.WindowContainer
import com.pico.spatial.ui.foundation.dsl.WindowContainerSize
import com.pico.spatial.ui.foundation.dsl.WorldScale
import com.pico.spatial.ui.platform.containers.LocalSpatialNavigator
import com.pico.spatial.ui.platform.containers.LocalWindowContainerParamsUpdater
import com.pico.spatial.ui.platform.resize.ContainerResizeType

internal const val NIGHT_STAGE_ID = "night_dim_mixed_stage"

private const val TREE_ID = "RepoSpaceTree3D"

/** One-line fallback: false brings back the previous home page (it compiled and ran) if the new console fails. */
private const val USE_CONSOLE = true

// Everything the user needs is in the first window. Only the 3D dependency tree is a separate window,
// opened by a button, so a window that lands out of view can never hide the app.
private val TREE_SIZE = WindowContainerSize(width = 420.dp, height = 380.dp, depth = 420.dp)

fun mainApp(scope: SpatialAppScope) = with(scope) {
    DefaultWindowContainer {
        PicoTheme {
            val context = LocalContext.current
            val navigator = LocalSpatialNavigator.current
            val params = LocalWindowContainerParamsUpdater.current
            LaunchedEffect(Unit) {
                if (USE_CONSOLE) ConsoleStore.ensureStarted(context)
                runCatching { params.toggleMaterialBackground(false) }
            }
            if (USE_CONSOLE) {
                ConsoleScreen(onOpenTree = {
                    runCatching { navigator.openWindowContainer(TREE_ID) }
                        .onFailure { Log.w("RepoSpace", "openWindowContainer($TREE_ID) failed", it) }
                })
            } else {
                SpatialUnifiedHomePage()
            }
        }
    }

    WindowContainer(
        id = TREE_ID,
        form = Form.Volumetric,
        defaultSize = TREE_SIZE,
        resizeType = ContainerResizeType.ContentSize,
        worldScale = WorldScale.Fixed,
        enableMaterialBackground = false,
        // No custom offset: the system opens it where it opens any new window, in front of the user.
        placement = { Placement.none() },
    ) {
        PicoTheme { HomeVolume(selectedView = WorkbenchView.Dependency) }
    }

    // Native Mixed-MR night dimming: Brightness.Dark plus a translucent deep-indigo dome around the user,
    // so the real or virtual room visibly dims without going black. The dock switches it on and off.
    Stage(
        id = NIGHT_STAGE_ID,
        brightness = Brightness.Dark,
    ) {
        SpatialView(
            modifier = Modifier.fillMaxSize(),
            initial = { content, _ ->
                val domeMat = UnlitMaterial.create(BlendingMode.TRANSPARENT).apply {
                    setCullingMode(MaterialCullingMode.FRONT)
                    setBaseColor(Color4(0.012f, 0.020f, 0.048f, 1f))
                    setOpacity(0.68f)
                    setDepthWrite(false)
                    setApplyToneMapping(false)
                }
                val domeMesh = MeshResource.createSphere(8.0f)
                val domeEntity = ModelEntity(domeMesh, domeMat).apply {
                    setName("night_dim_360_environment_dome")
                    components[TransformComponent::class.java]?.setPosition(Vector3(0f, 1.35f, 0f))
                }
                content.addEntity(domeEntity)
            },
        )
    }
}

// Legacy panel compatibility symbols kept so dormant Volumetric panel files still compile.
internal const val PANEL_ID_MAIN = "workspace_panel_architecture"
internal const val PANEL_ID_LEFT = "workspace_panel_file_tree"
internal const val PANEL_ID_RIGHT = "workspace_panel_sequence"
internal const val PANEL_ID_SUBBAR = "workspace_panel_subbar"
internal val PANEL_SIZE_MAIN = IntSize(2000, 1120)
internal val PANEL_SIZE_LEFT = IntSize(1160, 1120)
internal val PANEL_SIZE_RIGHT = IntSize(1240, 960)
internal val PANEL_SIZE_SUBBAR = IntSize(2000, 168)

internal data class WorkspacePanelPose(
    val id: String,
    val position: Vector3,
    val yawDeg: Float,
    val scale: Float = 1.0f,
)

internal val WORKSPACE_PANEL_POSES: List<WorkspacePanelPose> = emptyList()

internal fun applyWorkspacePanelTransform(panel: Entity, pose: WorkspacePanelPose, verticalOffsetMeters: Float) {
    panel.components.get<TransformComponent>()?.apply {
        setPosition(Vector3(pose.position.x, pose.position.y + verticalOffsetMeters, pose.position.z))
        eulerAngles = EulerAngles(0f, pose.yawDeg, 0f)
        setScaleVector(Vector3(pose.scale))
    }
}

@Composable
internal fun WorkspacePanelFrame(content: @Composable () -> Unit) {
    Box(modifier = Modifier.fillMaxSize().background(Color(0xE8101824))) { content() }
}

@Composable
internal fun CenterMainSurface() = Unit

@Composable
internal fun DiagramSurface(id: String, framed: Boolean = true) = Unit
