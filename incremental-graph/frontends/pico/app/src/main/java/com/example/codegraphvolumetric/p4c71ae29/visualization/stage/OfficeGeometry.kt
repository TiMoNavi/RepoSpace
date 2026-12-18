package com.example.codegraphvolumetric.p4c71ae29.visualization.stage

import kotlin.math.sqrt

/** Metric design reference for the seated office-desk layout. */
internal object OfficeGeometry {
    const val DESK_WIDTH_METERS = 1.40f
    const val DESK_DEPTH_METERS = 0.75f
    const val DESK_HEIGHT_METERS = 0.74f
    const val SHOULDER_WIDTH_METERS = 0.46f
    const val SEATED_EYE_HEIGHT_METERS = 1.20f
    const val MONITOR_DIAGONAL_METERS = 32f * 0.0254f
    const val MONITOR_ASPECT_RATIO = 16f / 9f
    const val MONITOR_DISTANCE_METERS = 0.65f

    val monitorWidthMeters = MONITOR_DIAGONAL_METERS * 16f / sqrt(337f)
    val monitorHeightMeters = MONITOR_DIAGONAL_METERS * 9f / sqrt(337f)
    val monitorCenterHeightMeters = SEATED_EYE_HEIGHT_METERS - monitorHeightMeters / 2f
    val monitorCenterAboveDeskMeters = monitorCenterHeightMeters - DESK_HEIGHT_METERS
    val deskSurfaceRelativeToEyeMeters = DESK_HEIGHT_METERS - SEATED_EYE_HEIGHT_METERS
    val tabletopRelativeToMonitorMeters = DESK_HEIGHT_METERS - monitorCenterHeightMeters
}
