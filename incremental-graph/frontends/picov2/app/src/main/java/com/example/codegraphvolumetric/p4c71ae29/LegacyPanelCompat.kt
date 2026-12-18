package com.example.codegraphvolumetric.p4c71ae29

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.IntSize
import com.pico.spatial.core.ecs.Entity
import com.pico.spatial.core.ecs.TransformComponent
import com.pico.spatial.core.math.EulerAngles
import com.pico.spatial.core.math.Vector3

/** Id of the dimming stage (see Main.kt); ConsoleUi refers to it. */
internal const val NIGHT_STAGE_ID = "night_dim_mixed_stage"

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
