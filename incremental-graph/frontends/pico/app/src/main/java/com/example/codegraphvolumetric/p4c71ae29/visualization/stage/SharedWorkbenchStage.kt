package com.example.codegraphvolumetric.p4c71ae29.visualization.stage

import com.example.codegraphvolumetric.p4c71ae29.visualization.celesketch.CelesketchWorkbenchVisuals
import com.example.codegraphvolumetric.p4c71ae29.visualization.celesketch.SpatialAnimationRegistry
import com.pico.spatial.core.ecs.Entity
import com.pico.spatial.core.ecs.TransformComponent
import com.pico.spatial.core.math.EulerAngles
import com.pico.spatial.core.math.Vector3

internal const val SHARED_WORKBENCH_RADIUS = 0.28f
// Calibrated against RepoSpace_PICO's measured horizontal desk plane (Y ≈ -0.68 m, Z = -0.58 m)
// inside the 3000x2200x1800 dp WorldScale.Fixed Volumetric container.
internal const val SHARED_WORKBENCH_TABLETOP_Y = -0.680f
internal const val SHARED_WORKBENCH_FORWARD_Z = 0.100f

/**
 * Reuses Project 1's (`CelesketchWorkbenchVisuals`) dark-fog void hemisphere + radial tech tabletop
 * as the unified MR spatial anchor for Project 2 (Tree Dependency) and Project 3 (Galaxy Nebula).
 *
 * The tabletop and viewer-facing dark-fog backdrop remain level and anchored while `yawPivot` and
 * `pitchPivot` rotate/scale the 3D point-cloud stage above the tabletop with zero per-frame CPU point writes.
 */
internal class SharedWorkbenchStage(
    val root: Entity,
    val scaleStage: Entity,
    val pitchPivot: Entity,
    val yawPivot: Entity,
    val workbench: CelesketchWorkbenchVisuals,
    private val pivotCenterY: Float,
) {
    private var disposed = false

    fun applyTransform(
        yawDeg: Float,
        pitchDeg: Float,
        zoom: Float,
        verticalOffsetMeters: Float = 0f,
    ) {
        if (disposed) return
        val clampedZoom = zoom.coerceIn(0.62f, 1.65f)
        val clampedPitch = pitchDeg.coerceIn(-24f, 46f)
        root.components.get<TransformComponent>()?.setPosition(
            Vector3(0f, verticalOffsetMeters, SHARED_WORKBENCH_FORWARD_Z),
        )
        scaleStage.components.get<TransformComponent>()?.apply {
            setPosition(Vector3(0f, pivotCenterY, 0f))
            setScaleVector(Vector3(clampedZoom))
        }
        pitchPivot.components.get<TransformComponent>()?.apply {
            eulerAngles = EulerAngles(clampedPitch, 0f, 0f)
        }
        yawPivot.components.get<TransformComponent>()?.apply {
            eulerAngles = EulerAngles(0f, yawDeg, 0f)
        }
    }

    fun dispose() {
        if (disposed) return
        disposed = true
        workbench.dispose()
        SpatialAnimationRegistry.release()
        root.removeFromParent()
        if (root.valid) root.destroy()
    }

    companion object {
        fun create(
            stageName: String,
            pivotCenterY: Float,
            radiusMeters: Float = SHARED_WORKBENCH_RADIUS,
            tabletopY: Float = SHARED_WORKBENCH_TABLETOP_Y,
        ): SharedWorkbenchStage {
            SpatialAnimationRegistry.acquire()
            val root = Entity().apply {
                setName(stageName)
                components.set(TransformComponent())
            }
            val workbench = CelesketchWorkbenchVisuals(
                parent = root,
                radiusMeters = radiusMeters,
                tabletopY = tabletopY,
            )
            workbench.build()

            val scaleStage = Entity().apply {
                setName("${stageName}_scale")
                components.set(TransformComponent().setPosition(Vector3(0f, pivotCenterY, 0f)))
            }
            val pitchPivot = Entity().apply {
                setName("${stageName}_pitch")
                components.set(TransformComponent())
            }
            val yawPivot = Entity().apply {
                setName("${stageName}_yaw")
                components.set(TransformComponent())
            }
            root.addChild(scaleStage)
            scaleStage.addChild(pitchPivot)
            pitchPivot.addChild(yawPivot)

            return SharedWorkbenchStage(
                root = root,
                scaleStage = scaleStage,
                pitchPivot = pitchPivot,
                yawPivot = yawPivot,
                workbench = workbench,
                pivotCenterY = pivotCenterY,
            )
        }
    }
}
