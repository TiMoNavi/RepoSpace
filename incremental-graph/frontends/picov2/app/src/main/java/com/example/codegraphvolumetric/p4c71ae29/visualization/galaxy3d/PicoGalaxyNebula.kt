package com.example.codegraphvolumetric.p4c71ae29.visualization.galaxy3d

import android.graphics.Bitmap
import android.util.Log
import com.example.codegraphvolumetric.p4c71ae29.visualization.dependency3d.AtlasGaussianEntity
import com.example.codegraphvolumetric.p4c71ae29.visualization.dependency3d.createAtlasGaussianEntity
import com.example.codegraphvolumetric.p4c71ae29.visualization.stage.SHARED_WORKBENCH_TABLETOP_Y
import com.example.codegraphvolumetric.p4c71ae29.visualization.stage.SharedWorkbenchStage
import com.pico.spatial.core.ecs.BoundingBox
import com.pico.spatial.core.ecs.Entity
import com.pico.spatial.core.ecs.LoadType
import com.pico.spatial.core.ecs.LookAtComponent
import com.pico.spatial.core.ecs.ModelEntity
import com.pico.spatial.core.ecs.TransformComponent
import com.pico.spatial.core.ecs.resource.AssetBundle
import com.pico.spatial.core.ecs.resource.BlendingMode
import com.pico.spatial.core.ecs.resource.GaussianSplattingResource
import com.pico.spatial.core.ecs.resource.Material
import com.pico.spatial.core.ecs.resource.MaterialCullingMode
import com.pico.spatial.core.ecs.resource.MeshIndexSizeType
import com.pico.spatial.core.ecs.resource.MeshModel
import com.pico.spatial.core.ecs.resource.MeshResource
import com.pico.spatial.core.ecs.resource.MeshVertexAttribute
import com.pico.spatial.core.ecs.resource.MeshVertexAttributeType
import com.pico.spatial.core.ecs.resource.PrimitiveType
import com.pico.spatial.core.ecs.resource.RawMesh
import com.pico.spatial.core.ecs.resource.RawMeshDescriptorBuilder
import com.pico.spatial.core.ecs.resource.RawMeshStreamAttribute
import com.pico.spatial.core.ecs.resource.RawMeshStreamLayout
import com.pico.spatial.core.ecs.resource.ShaderGraphMaterial
import com.pico.spatial.core.ecs.resource.TextureColorSpace
import com.pico.spatial.core.ecs.resource.TextureCreateOption
import com.pico.spatial.core.ecs.resource.TextureMipmapMode
import com.pico.spatial.core.ecs.resource.TextureResource
import com.pico.spatial.core.ecs.resource.UnlitMaterial
import com.pico.spatial.core.math.Color4
import com.pico.spatial.core.math.EulerAngles
import com.pico.spatial.core.math.Quat
import com.pico.spatial.core.math.Vector2
import com.pico.spatial.core.math.Vector3
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

private const val GALAXY_TAG = "PicoGalaxyNebula"
private const val GALAXY_VERTEX_STRIDE_BYTES = 16
private const val PACKED_PT_STRIDE = 8 // lx, ly, lz, r, g, b, size, alpha
private const val SH_C0 = 0.2820948f
private const val MAX_ACTIVE_PLANETS = 8
private const val MAX_ACTIVE_SATELLITES = 18

// Web/Android galaxy-3d sphere radius R0 = 14.0 -> ~0.96–1.00 m tall floating hologram in the 1600dp Volumetric window
internal const val GALAXY_STAGE_SCALE = 0.034f
internal const val GALAXY_R0_METERS = GALAXY_R0 * GALAXY_STAGE_SCALE
internal const val GALAXY_STAGE_PIVOT_Y = SHARED_WORKBENCH_TABLETOP_Y + 0.49f

internal class PreparedGalaxyNebula(
    val scene: GalaxyNebulaScene,
    val gravityShells: PreparedGravityShellBitmaps?,
    val gaussianResource: GaussianSplattingResource?,
    val gaussianSplatCount: Int,
    val sourceTag: String,
)

private class DynamicPointCollector(initialFloats: Int = 2048) {
    var data = FloatArray(initialFloats)
        private set
    var size = 0
        private set

    fun push(lx: Float, ly: Float, lz: Float, r: Float, g: Float, b: Float, ptSize: Float, alpha: Float) {
        if (size + PACKED_PT_STRIDE > data.size) {
            data = data.copyOf(data.size * 2)
        }
        val base = size
        data[base] = lx
        data[base + 1] = ly
        data[base + 2] = lz
        data[base + 3] = r
        data[base + 4] = g
        data[base + 5] = b
        data[base + 6] = ptSize
        data[base + 7] = alpha
        size += PACKED_PT_STRIDE
    }

    val pointCount: Int get() = size / PACKED_PT_STRIDE
}

/**
 * Encodes Web/Android v2's multi-sized glowing spiral-galaxy stars (`gravityVertices`), star-system
 * cores, and soft spiral-arm nebula mist (`hazeVertices`) into an in-memory binary `.ply` 3D Gaussian
 * Splatting buffer (0 triangles).
 *
 * Because PICO `RawMesh(PrimitiveType.POINTS)` renders fixed 1px dots without per-vertex point size or
 * radial Gaussian shaders, promoting the primary spiral-arm stars and nebula mist into 3DGS restores
 * Web's magnitude-scaled glowing stars and soft volumetric spiral structure without any opaque sphere shells.
 */
internal fun buildGalaxyV2GaussianPlyBuffer(scene: GalaxyNebulaScene): Pair<ByteBuffer, Int> {
    data class SplatSeed(
        val x: Float,
        val y: Float,
        val z: Float,
        val r: Float,
        val g: Float,
        val b: Float,
        val radiusMeters: Float,
        val opacity: Float,
    )

    val seeds = ArrayList<SplatSeed>(512)
    val nodes = scene.fieldNodes
    val haze = scene.hazeVertices

    // Subtle, tight volumetric spiral-arm mist ONLY (no blurry star splats, no grey wisps, no oversized envelopes)
    for (i in 0 until scene.hazePointCount) {
        val base = i * HAZE_POINT_STRIDE
        val owner = haze[base + 9].toInt()
        if (owner !in nodes.indices) continue
        val n = nodes[owner]
        val wx = (n.home.x + haze[base]) * GALAXY_STAGE_SCALE
        val wy = (n.home.y + haze[base + 1]) * GALAXY_STAGE_SCALE
        val wz = (n.home.z + haze[base + 2]) * GALAXY_STAGE_SCALE
        val radius = (haze[base + 6] * GALAXY_STAGE_SCALE * 0.34f).coerceIn(0.015f, 0.044f)
        val alpha = (haze[base + 7] * 0.28f).coerceIn(0.032f, 0.095f)
        seeds += SplatSeed(
            x = wx,
            y = wy,
            z = wz,
            r = haze[base + 3].coerceIn(0.06f, 1.0f),
            g = haze[base + 4].coerceIn(0.06f, 1.0f),
            b = haze[base + 5].coerceIn(0.06f, 1.0f),
            radiusMeters = radius,
            opacity = alpha,
        )
    }

    // Tight, clean warm nucleus mist per galaxy (keeps spiral arms razor-sharp)
    for (c in scene.clusters) {
        val warmCore = c.def.color.lerp(RgbColor.WARM, 0.32f)
        seeds += SplatSeed(
            x = c.centerPos.x * GALAXY_STAGE_SCALE,
            y = c.centerPos.y * GALAXY_STAGE_SCALE,
            z = c.centerPos.z * GALAXY_STAGE_SCALE,
            r = warmCore.r,
            g = warmCore.g,
            b = warmCore.b,
            radiusMeters = (c.rd * GALAXY_STAGE_SCALE * 0.24f).coerceIn(0.016f, 0.036f),
            opacity = 0.11f,
        )
    }

    val splatCount = seeds.size
    val header = buildString {
        append("ply\n")
        append("format binary_little_endian 1.0\n")
        append("element vertex $splatCount\n")
        append("property float x\n")
        append("property float y\n")
        append("property float z\n")
        append("property float nx\n")
        append("property float ny\n")
        append("property float nz\n")
        append("property float f_dc_0\n")
        append("property float f_dc_1\n")
        append("property float f_dc_2\n")
        append("property float opacity\n")
        append("property float scale_0\n")
        append("property float scale_1\n")
        append("property float scale_2\n")
        append("property float rot_0\n")
        append("property float rot_1\n")
        append("property float rot_2\n")
        append("property float rot_3\n")
        append("end_header\n")
    }.toByteArray(Charsets.US_ASCII)

    val buffer = ByteBuffer.allocateDirect(header.size + splatCount * 68)
        .order(ByteOrder.LITTLE_ENDIAN)
    buffer.put(header)

    for (seed in seeds) {
        val logScale = ln(seed.radiusMeters.coerceAtLeast(0.0012f))
        val logitOpacity = ln(seed.opacity / (1f - seed.opacity))
        buffer.putFloat(seed.x)
        buffer.putFloat(seed.y)
        buffer.putFloat(seed.z)
        buffer.putFloat(0f)
        buffer.putFloat(1f)
        buffer.putFloat(0f)
        buffer.putFloat((seed.r - 0.5f) / SH_C0)
        buffer.putFloat((seed.g - 0.5f) / SH_C0)
        buffer.putFloat((seed.b - 0.5f) / SH_C0)
        buffer.putFloat(logitOpacity)
        buffer.putFloat(logScale)
        buffer.putFloat(logScale)
        buffer.putFloat(logScale)
        buffer.putFloat(1f)
        buffer.putFloat(0f)
        buffer.putFloat(0f)
        buffer.putFloat(0f)
    }
    buffer.flip()
    return buffer to splatCount
}

/**
 * Spatial ECS scene rig for Android v2 Galaxy Nebula on PICO OS 6:
 * - Reuses `SharedWorkbenchStage` (identical dark-fog void + radial tabletop as the Dependency Tree).
 * - Renders SpiralDisk galaxies ('g') and Plummer sub-clusters + star systems ('s'/'y') as static
 *   per-node `RawMesh(PrimitiveType.POINTS)` entities driven by `GalaxyNebulaController` (0 CPU vertex writes/frame).
 * - Renders 3 counter-rotating dust shells + 3 spherical `GravityFieldShells` + 3DGS volumetric nebula haze.
 * - Activates a pooled 3D planetary system rig (star core, orbiting planets, moons, orbital rings, 72-rock belt)
 *   when drilled down into L4 `SYSTEM` / L5 `PLANET`.
 */
internal class GalaxyNebulaSpatialScene(
    val stage: SharedWorkbenchStage,
    val gravityShells: GravityShellRig?,
    val gaussianPoints: AtlasGaussianEntity?,
    private val shaderBundle: AssetBundle?,
    private val starGlowTexture: TextureResource,
    private val nebulaHazeTexture: TextureResource,
    private val nebulaHazeHandle: StaticPointHandle?,
    private val clusterHandles: List<ClusterPointHandle>,
    private val subHandles: List<SubClusterPointHandle>,
    private val dustShellHandles: List<StaticPointHandle>,
    private val eqAndGalaxyArcHandle: StaticPointHandle?,
    private val redViolationArcHandle: StaticPointHandle?,
    private val containerArcHandles: Map<String, StaticPointHandle>,
    private val planetaryRig: ActivePlanetaryRig,
) {
    data class ClusterPointHandle(
        val cluster: ClusterRuntime,
        val entity: ModelEntity,
        val mesh: MeshResource,
        val material: Material,
    )

    data class SubClusterPointHandle(
        val sub: SubClusterRuntime,
        val entity: ModelEntity,
        val mesh: MeshResource,
        val material: Material,
    )

    data class StaticPointHandle(
        val entity: ModelEntity,
        val mesh: MeshResource,
        val material: Material,
    )

    class ActivePlanetaryRig(
        val root: Entity,
        val starEntity: ModelEntity,
        val starMaterial: UnlitMaterial,
        val planetEntities: List<ModelEntity>,
        val planetMaterials: List<UnlitMaterial>,
        val satEntities: List<ModelEntity>,
        val satMaterials: List<UnlitMaterial>,
        val beltEntity: ModelEntity,
        val beltMesh: MeshResource,
        val beltMaterial: UnlitMaterial,
        val orbitRingEntity: ModelEntity,
        val orbitRingMesh: MeshResource,
        val orbitRingMaterial: UnlitMaterial,
        private val sharedSphereMesh: MeshResource,
    ) {
        fun hideAll() {
            root.components.get<TransformComponent>()?.setScaleVector(Vector3(0.0001f))
        }

        fun updateForSystem(
            sys: SystemRuntime,
            activePlanet: PlanetRuntime?,
            isCompact: Boolean,
        ) {
            root.components.get<TransformComponent>()?.apply {
                setPosition(sys.currentPos.toMetersVector3())
                setScaleVector(Vector3(1f))
            }

            // Star core sphere
            val starRadius = (sys.def.size * 0.42f * sys.bodyScale * GALAXY_STAGE_SCALE).coerceIn(0.0025f, 0.009f)
            val starCol = if (sys.def.isBlackhole) RgbColor.AMBER else sys.cluster.def.color.lerp(sys.starTint, 0.55f)
            starEntity.components.get<TransformComponent>()?.apply {
                setPosition(Vector3.ZERO)
                setScaleVector(Vector3(starRadius))
            }
            starMaterial.setBaseColor(Color4(starCol.r, starCol.g, starCol.b, 1f))

            // Local tangent basis on the sphere at sys.currentPos
            val normal = sys.currentPos.normalized()
            val qSys = Quat4.fromUnitVectors(Vec3.UP, normal)
            val uAxis = Vec3.RIGHT.applyQuat(qSys)
            val vAxis = Vec3.FORWARD.applyQuat(qSys)
            val sysQuat = Quat(qSys.x, qSys.y, qSys.z, qSys.w)

            // Orbiting planets + satellites
            var satCursor = 0
            for (i in planetEntities.indices) {
                val p = sys.planets.getOrNull(i)
                val pEnt = planetEntities[i]
                if (p == null) {
                    pEnt.components.get<TransformComponent>()?.setScaleVector(Vector3(0.0001f))
                    continue
                }
                val isFocusP = activePlanet === p
                val relPos = p.worldPos.minus(sys.currentPos).toMetersVector3()
                val pScale = (p.radius * 0.72f * p.scale * sys.bodyScale * GALAXY_STAGE_SCALE * (if (isFocusP) 1.30f else 1.0f))
                    .coerceIn(0.0018f, 0.0075f)
                pEnt.components.get<TransformComponent>()?.apply {
                    setPosition(relPos)
                    setScaleVector(Vector3(pScale))
                }
                val boost = if (isFocusP) 1.25f else 1.0f
                planetMaterials[i].setBaseColor(
                    Color4(
                        (p.color.r * boost).coerceAtMost(1f),
                        (p.color.g * boost).coerceAtMost(1f),
                        (p.color.b * boost).coerceAtMost(1f),
                        1f,
                    ),
                )

                if (!isCompact) {
                    for (sat in p.satellites) {
                        if (satCursor >= satEntities.size) break
                        val sx = cos(sat.angle) * sat.orbitR * p.scale * sys.bodyScale
                        val sz = sin(sat.angle) * sat.orbitR * p.scale * sys.bodyScale
                        val sLocal = Vector3(
                            relPos.x + (uAxis.x * sx + vAxis.x * sz) * GALAXY_STAGE_SCALE,
                            relPos.y + (uAxis.y * sx + vAxis.y * sz) * GALAXY_STAGE_SCALE,
                            relPos.z + (uAxis.z * sx + vAxis.z * sz) * GALAXY_STAGE_SCALE,
                        )
                        satEntities[satCursor].components.get<TransformComponent>()?.apply {
                            setPosition(sLocal)
                            setScaleVector(Vector3(if (isFocusP) 0.0016f else 0.0011f))
                        }
                        satMaterials[satCursor].setBaseColor(Color4(sat.color.r, sat.color.g, sat.color.b, 1f))
                        satCursor++
                    }
                }
            }
            for (j in satCursor until satEntities.size) {
                satEntities[j].components.get<TransformComponent>()?.setScaleVector(Vector3(0.0001f))
            }

            // Asteroid belt & orbital rings (rotated in tangent plane)
            val beltScale = if (isCompact) 0.0001f else (sys.szK * sys.bodyScale)
            val spinQ = Quat(Vector3.UP, sys.beltRot)
            beltEntity.components.get<TransformComponent>()?.apply {
                setQuaternion(sysQuat.times(spinQ))
                setScaleVector(Vector3(beltScale))
            }
            orbitRingEntity.components.get<TransformComponent>()?.apply {
                setQuaternion(sysQuat)
                setScaleVector(Vector3(if (isCompact) sys.szK * 0.55f else sys.szK * sys.bodyScale))
            }
            val ringCol = sys.cluster.def.color
            val ringGain = if (isCompact) 0.45f else 0.82f
            orbitRingMaterial.setBaseColor(Color4(ringCol.r * ringGain, ringCol.g * ringGain, ringCol.b * ringGain, 1f))
        }

        fun dispose() {
            planetEntities.forEach { it.removeFromParent(); if (it.valid) it.destroy() }
            planetMaterials.forEach { if (it.valid) it.close() }
            satEntities.forEach { it.removeFromParent(); if (it.valid) it.destroy() }
            satMaterials.forEach { if (it.valid) it.close() }
            starEntity.removeFromParent(); if (starEntity.valid) starEntity.destroy()
            if (starMaterial.valid) starMaterial.close()
            beltEntity.removeFromParent(); if (beltEntity.valid) beltEntity.destroy()
            if (beltMesh.valid) beltMesh.close()
            if (beltMaterial.valid) beltMaterial.close()
            orbitRingEntity.removeFromParent(); if (orbitRingEntity.valid) orbitRingEntity.destroy()
            if (orbitRingMesh.valid) orbitRingMesh.close()
            if (orbitRingMaterial.valid) orbitRingMaterial.close()
            if (sharedSphereMesh.valid) sharedSphereMesh.close()
            root.removeFromParent(); if (root.valid) root.destroy()
        }
    }

    private val labelSlotEntities = arrayOfNulls<Entity>(MAX_GALAXY_LABEL_SLOTS)

    val root: Entity get() = stage.root

    fun attachLabelSlot(slotIndex: Int, panel: Entity) {
        if (slotIndex !in labelSlotEntities.indices) return
        stage.yawPivot.addChild(panel)
        panel.components.get<TransformComponent>()?.setScaleVector(Vector3(0.0001f))
        panel.components.set(LookAtComponent().apply { setViewerAsTarget() })
        labelSlotEntities[slotIndex] = panel
    }

    fun stepFrame(
        controller: GalaxyNebulaController,
        dtSeconds: Float,
        elapsedSeconds: Float,
        deskOffsetMeters: Float,
        showShells: Boolean,
        showSplats: Boolean,
        showPoints: Boolean,
        showLabels: Boolean,
        lodCompact: Boolean,
        activeSlots: List<GalaxyLabelSlot>,
    ) {
        controller.step(dtSeconds)

        stage.applyTransform(
            yawDeg = controller.stageYawDeg,
            pitchDeg = controller.stagePitchDeg,
            zoom = controller.stageZoom,
            verticalOffsetMeters = deskOffsetMeters,
        )

        val hasQuery = controller.queryIds.isNotEmpty()
        val isL1 = !hasQuery && controller.level == GalaxyNavLevel.GALAXY
        val isL2 = !hasQuery && (controller.level == GalaxyNavLevel.CLUSTER || controller.level == GalaxyNavLevel.SUB)
        val isL4orL5 = !hasQuery && (controller.level == GalaxyNavLevel.SYSTEM || controller.level == GalaxyNavLevel.PLANET)

        // 1) Optional gravity shells (disabled by default to match Web's shell-free 3D nebula)
        gravityShells?.let { shells ->
            shells.setVisible(showShells)
            if (showShells) {
                val shellGain = if (isL1) 1.0f else 0.34f
                shells.updateAnimation(elapsedSeconds, shellGain)
            }
        }

        // 2) GPU Camera-Facing Additive Nebula Mist (breathing cosmic flow)
        gaussianPoints?.setVisible(false)
        nebulaHazeHandle?.let { h ->
            val vis = showSplats && isL1
            h.entity.components.get<TransformComponent>()?.setScaleVector(Vector3(if (vis) 1f else 0.0001f))
            if (vis) {
                val pulse = 0.96f + 0.14f * sin(elapsedSeconds * 0.90f)
                setMaterialBrightness(h.material, pulse)
                if (h.material is ShaderGraphMaterial) {
                    runCatching { h.material.setParameter("sizeScale", 1.00f + 0.05f * sin(elapsedSeconds * 0.65f)) }
                }
            }
        }

        // 3) Spiral galaxy cluster fine colored POINTS (gain <= 1.0, relies on 50k point density gradient for silky spiral arms)
        for (h in clusterHandles) {
            val c = h.cluster
            val skip = !showPoints || (lodCompact && isL1 && c.weight01 < 0.18f) ||
                (lodCompact && isL2 && c !== controller.activeCluster)
            if (skip) {
                h.entity.components.get<TransformComponent>()?.setScaleVector(Vector3(0.0001f))
                continue
            }
            val wave = sin(elapsedSeconds * 0.78f + c.index * 1.15f) * 0.0032f
            val pos = c.currentPos.toMetersVector3().plus(c.currentUnit.toRawVector3().times(wave))
            val spinDir = if (c.index % 2 == 0) 1f else -1f
            val spinAngle = elapsedSeconds * (0.068f + (c.index % 3) * 0.015f) * spinDir
            val nAxis = Vector3(c.spiral.diskN.x, c.spiral.diskN.y, c.spiral.diskN.z).normalize()
            h.entity.components.get<TransformComponent>()?.apply {
                setPosition(pos)
                setQuaternion(Quat(nAxis, spinAngle))
                setScaleVector(Vector3(c.scale))
            }
            val shimmer = 0.94f + 0.06f * sin(elapsedSeconds * 1.35f + c.index * 1.7f)
            val gain = ((0.14f + 0.84f * c.wCur) * shimmer).coerceIn(0.10f, 1.00f)
            setMaterialBrightness(h.material, gain)
        }

        // 4) Sub-cluster + star system fine POINTS (gain <= 1.0)
        for (h in subHandles) {
            val sc = h.sub
            val hideDeep = !showPoints ||
                (lodCompact && sc.depth >= 2 && sc.cluster !== controller.activeCluster) ||
                (sc.wCur < 0.04f)
            if (hideDeep) {
                h.entity.components.get<TransformComponent>()?.setScaleVector(Vector3(0.0001f))
                continue
            }
            val bob = sin(elapsedSeconds * 1.05f + sc.index * 0.92f) * 0.0014f
            val pos = sc.currentPos.toMetersVector3().plus(Vector3(0f, bob, 0f))
            h.entity.components.get<TransformComponent>()?.apply {
                setPosition(pos)
                setScaleVector(Vector3(sc.cloudScale.coerceIn(0.45f, 2.2f)))
            }
            val shimmer = 0.94f + 0.06f * sin(elapsedSeconds * 1.6f + sc.index * 1.1f)
            val gain = ((0.14f + 0.84f * sc.wCur) * shimmer).coerceIn(0.08f, 1.00f)
            setMaterialBrightness(h.material, gain)
        }

        // 5) 3 counter-rotating sparse cool dim outer dust shells (far-field depth only)
        dustShellHandles.forEachIndexed { idx, h ->
            val showDust = showPoints && !lodCompact
            h.entity.components.get<TransformComponent>()?.apply {
                setScaleVector(Vector3(if (showDust) 1f else 0.0001f))
                if (showDust) {
                    eulerAngles = EulerAngles(0f, elapsedSeconds * GALAXY_SHELL_SPINS[idx] * 1.65f * (180f / PI.toFloat()), 0f)
                }
            }
            val dustGain = if (isL1) 0.42f else 0.16f
            if (h.material is UnlitMaterial) {
                h.material.setBaseColor(Color4(dustGain * 0.78f, dustGain * 0.88f, dustGain * 1.05f, 1f))
            } else {
                setMaterialBrightness(h.material, dustGain)
            }
        }

        // 6) Structural arcs (equatorial ring + L1 galaxy links + red violations + container-scoped internal arcs)
        eqAndGalaxyArcHandle?.let { h ->
            val vis = showPoints && !(lodCompact && !isL1)
            h.entity.components.get<TransformComponent>()?.setScaleVector(Vector3(if (vis) 1f else 0.0001f))
            val flowPulse = 0.88f + 0.16f * sin(elapsedSeconds * 1.4f)
            val gain = (if (isL1) 1.00f else 0.32f) * flowPulse
            setMaterialBrightness(h.material, gain)
        }
        redViolationArcHandle?.let { h ->
            h.entity.components.get<TransformComponent>()?.setScaleVector(Vector3(if (showPoints) 1f else 0.0001f))
            val pulse = 1.15f + 0.30f * sin(elapsedSeconds * 3.2f)
            val gain = (if (hasQuery) 0.45f else 1.0f) * pulse
            setMaterialBrightness(h.material, gain)
        }
        val activeContId = controller.activeContainerId()
        containerArcHandles.forEach { (contId, h) ->
            val vis = showPoints && isL2 && (contId == activeContId || contId == controller.activeCluster?.def?.id)
            h.entity.components.get<TransformComponent>()?.setScaleVector(Vector3(if (vis) 1f else 0.0001f))
            if (vis) {
                val gain = if (contId == activeContId) 1.0f else 0.36f
                setMaterialBrightness(h.material, gain)
            }
        }

        // 7) Active planetary system rig (L4 SYSTEM / L5 PLANET)
        val focusSys = controller.activeSystem
        if (isL4orL5 && focusSys != null) {
            planetaryRig.updateForSystem(
                sys = focusSys,
                activePlanet = controller.activePlanet,
                isCompact = false,
            )
        } else {
            planetaryRig.hideAll()
        }

        // 8) Update pooled 3D label AttachmentPanels
        for (i in labelSlotEntities.indices) {
            val panel = labelSlotEntities[i] ?: continue
            if (!panel.valid) continue
            val slot = activeSlots.getOrNull(i)
            if (!showLabels || slot == null) {
                panel.components.get<TransformComponent>()?.setScaleVector(Vector3(0.0001f))
            } else {
                val lift = when (slot.kind) {
                    'g' -> 0.028f
                    's' -> 0.020f
                    'y' -> 0.015f
                    else -> 0.011f
                }
                val pos = slot.localPosWeb.toMetersVector3().plus(Vector3(0f, lift, 0f))
                panel.components.get<TransformComponent>()?.apply {
                    setPosition(pos)
                    setScaleVector(Vector3(if (slot.isActive) 0.92f else 0.78f))
                }
            }
        }
    }

    fun dispose(closeGaussianResource: Boolean) {
        labelSlotEntities.forEachIndexed { idx, panel ->
            panel?.removeFromParent()
            if (panel != null && panel.valid) panel.destroy()
            labelSlotEntities[idx] = null
        }
        planetaryRig.dispose()
        gravityShells?.dispose()
        gaussianPoints?.let { gs ->
            gs.entity.removeFromParent()
            if (gs.entity.valid) gs.entity.destroy()
            if (closeGaussianResource && gs.resource.valid) gs.resource.close()
        }
        clusterHandles.forEach { h ->
            h.entity.removeFromParent()
            if (h.entity.valid) h.entity.destroy()
            if (h.mesh.valid) h.mesh.close()
            if (h.material.valid) h.material.close()
        }
        subHandles.forEach { h ->
            h.entity.removeFromParent()
            if (h.entity.valid) h.entity.destroy()
            if (h.mesh.valid) h.mesh.close()
            if (h.material.valid) h.material.close()
        }
        dustShellHandles.forEach { h ->
            h.entity.removeFromParent()
            if (h.entity.valid) h.entity.destroy()
            if (h.mesh.valid) h.mesh.close()
            if (h.material.valid) h.material.close()
        }
        listOfNotNull(eqAndGalaxyArcHandle, redViolationArcHandle).forEach { h ->
            h.entity.removeFromParent()
            if (h.entity.valid) h.entity.destroy()
            if (h.mesh.valid) h.mesh.close()
            if (h.material.valid) h.material.close()
        }
        containerArcHandles.values.forEach { h ->
            h.entity.removeFromParent()
            if (h.entity.valid) h.entity.destroy()
            if (h.mesh.valid) h.mesh.close()
            if (h.material.valid) h.material.close()
        }
        nebulaHazeHandle?.let { h ->
            h.entity.removeFromParent()
            if (h.entity.valid) h.entity.destroy()
            if (h.mesh.valid) h.mesh.close()
            if (h.material.valid) h.material.close()
        }
        if (starGlowTexture.valid) starGlowTexture.close()
        if (nebulaHazeTexture.valid) nebulaHazeTexture.close()
        shaderBundle?.let { if (it.valid) it.close() }
        stage.dispose()
    }
}

internal fun createGalaxyNebulaSpatialScene(prepared: PreparedGalaxyNebula): GalaxyNebulaSpatialScene {
    val stage = SharedWorkbenchStage.create(
        stageName = "galaxy_nebula_v2_workbench_stage",
        pivotCenterY = GALAXY_STAGE_PIVOT_Y,
    )
    val scene = prepared.scene

    // 1) Optional 3-layer spherical gravity shells (null by default, matching Web's shell-free nebula)
    val shellRig = prepared.gravityShells?.let { shells ->
        GravityFieldShellBuilder.createRig(shells).also { stage.yawPivot.addChild(it.root) }
    }

    // 2) Load GPU Camera-Facing Billboard ShaderGraph bundle (`StarBillboard` + `NebulaHazeBillboard`)
    val starGlowTex = createRadialStarTexture()
    val nebulaHazeTex = createNebulaHazeTexture()
    val gsEntity: AtlasGaussianEntity? = null
    val shaderBundle = runCatching {
        AssetBundle.load("nebula-shaders.bundle", LoadType.FROM_ASSETS)
    }.recoverCatching {
        AssetBundle.load("asset://nebula-shaders.bundle", LoadType.FROM_ASSETS)
    }.onFailure { err ->
        Log.e(GALAXY_TAG, "Failed to load nebula-shaders.bundle, falling back to RawMesh POINTS", err)
    }.getOrNull()

    fun createStarMaterial(initialBrightness: Float = 1f, sizeScale: Float = 1f): Material {
        val b = shaderBundle
        if (b != null) {
            runCatching {
                ShaderGraphMaterial.loadFromAssetBundle(b, "Scenes/NebulaMaterials/Root/StarBillboard").apply {
                    setParameter("brightness", initialBrightness)
                    setParameter("sizeScale", sizeScale)
                }
            }.onSuccess { return it }
                .onFailure { Log.w(GALAXY_TAG, "StarBillboard load failed, falling back to UnlitMaterial", it) }
        }
        return UnlitMaterial.create(BlendingMode.ADD).apply {
            setBaseColor(Color4(initialBrightness, initialBrightness, initialBrightness, 1f))
            setDepthWrite(false)
            setApplyToneMapping(false)
        }
    }

    fun createHazeMaterial(initialBrightness: Float = 1f): Material? {
        val b = shaderBundle ?: return null
        return runCatching {
            ShaderGraphMaterial.loadFromAssetBundle(b, "Scenes/NebulaMaterials/Root/NebulaHazeBillboard").apply {
                setParameter("brightness", initialBrightness)
                setParameter("sizeScale", 1f)
            }
        }.onFailure { Log.w(GALAXY_TAG, "NebulaHazeBillboard load failed", it) }.getOrNull()
    }

    val useGpuBillboard = shaderBundle != null
    val nebulaHazeHandle = if (useGpuBillboard) {
        val hazeMat = createHazeMaterial(0.85f)
        val hazeMesh = if (hazeMat != null) buildGpuBillboardHazeMesh(scene) else null
        if (hazeMat != null && hazeMesh != null) {
            val ent = ModelEntity(hazeMesh, hazeMat).apply {
                setName("galaxy_v2_gpu_billboard_haze")
                components.set(TransformComponent())
            }
            stage.yawPivot.addChild(ent)
            GalaxyNebulaSpatialScene.StaticPointHandle(ent, hazeMesh, hazeMat)
        } else null
    } else null

    // 3) Partition v2 gravityVertices into:
    //    - clusterBuckets (one per ClusterRuntime for SpiralDisk points)
    //    - subBuckets (one per SubClusterRuntime for Plummer cloud + its systems' points & star cores)
    //    - dustBuckets (3 concentric counter-rotating dust shells for owner == -1, -2, -3)
    val clusterBuckets = Array(scene.clusters.size) { DynamicPointCollector(4096) }
    val subBuckets = Array(scene.subClusters.size) { DynamicPointCollector(1024) }
    val dustBuckets = Array(3) { DynamicPointCollector(2048) }

    val gv = scene.gravityVertices
    val nodes = scene.fieldNodes
    for (i in 0 until scene.gravityPointCount) {
        val base = i * GRAVITY_POINT_STRIDE
        val lxWeb = gv[base]
        val lyWeb = gv[base + 1]
        val lzWeb = gv[base + 2]
        val r = gv[base + 3]
        val g = gv[base + 4]
        val b = gv[base + 5]
        val sz = gv[base + 6]
        val alpha = gv[base + 7]
        val owner = gv[base + 9].toInt()

        if (owner < 0) {
            val shellIdx = (-owner - 1).coerceIn(0, 2)
            dustBuckets[shellIdx].push(
                lxWeb * GALAXY_STAGE_SCALE,
                lyWeb * GALAXY_STAGE_SCALE,
                lzWeb * GALAXY_STAGE_SCALE,
                r, g, b, sz, alpha,
            )
        } else if (owner in nodes.indices) {
            val n = nodes[owner]
            when (n.kind) {
                'g' -> {
                    val cIdx = n.cluster!!.index
                    clusterBuckets[cIdx].push(
                        lxWeb * GALAXY_STAGE_SCALE,
                        lyWeb * GALAXY_STAGE_SCALE,
                        lzWeb * GALAXY_STAGE_SCALE,
                        r, g, b, sz, alpha,
                    )
                }
                's' -> {
                    val sIdx = n.sub!!.index
                    subBuckets[sIdx].push(
                        lxWeb * GALAXY_STAGE_SCALE,
                        lyWeb * GALAXY_STAGE_SCALE,
                        lzWeb * GALAXY_STAGE_SCALE,
                        r, g, b, sz, alpha,
                    )
                }
                'y' -> {
                    val sys = n.system!!
                    val sc = sys.subCluster
                    val offX = (sys.homePos.x - sc.homePos.x + lxWeb) * GALAXY_STAGE_SCALE
                    val offY = (sys.homePos.y - sc.homePos.y + lyWeb) * GALAXY_STAGE_SCALE
                    val offZ = (sys.homePos.z - sc.homePos.z + lzWeb) * GALAXY_STAGE_SCALE
                    subBuckets[sc.index].push(offX, offY, offZ, r, g, b, sz, alpha)
                }
            }
        }
    }

    // Add bright star system cores, blackhole accretion rings & ghost seeds into their owning subCluster bucket
    for (sys in scene.systems) {
        val sc = sys.subCluster
        val bucket = subBuckets[sc.index]
        val relX = (sys.homePos.x - sc.homePos.x) * GALAXY_STAGE_SCALE
        val relY = (sys.homePos.y - sc.homePos.y) * GALAXY_STAGE_SCALE
        val relZ = (sys.homePos.z - sc.homePos.z) * GALAXY_STAGE_SCALE

        if (sys.def.isBlackhole) {
            val normal = sys.homePos.normalized()
            val qSys = Quat4.fromUnitVectors(Vec3.UP, normal)
            val uAxis = Vec3.RIGHT.applyQuat(qSys)
            val vAxis = Vec3.FORWARD.applyQuat(qSys)
            val ringPts = 42
            val diskR = sys.def.size * 1.45f * GALAXY_STAGE_SCALE
            for (rp in 0 until ringPts) {
                val ang = (rp.toFloat() / ringPts) * (2f * PI.toFloat())
                val band = 1f + ((rp % 3) - 1) * 0.16f
                val rx = (uAxis.x * cos(ang) + vAxis.x * sin(ang)) * diskR * band
                val ry = (uAxis.y * cos(ang) + vAxis.y * sin(ang)) * diskR * band
                val rz = (uAxis.z * cos(ang) + vAxis.z * sin(ang)) * diskR * band
                val doppler = 0.72f + 0.38f * cos(ang)
                bucket.push(
                    relX + rx, relY + ry, relZ + rz,
                    min(1f, doppler), min(1f, 0.56f * doppler), min(1f, 0.22f * doppler),
                    1.2f, 1.0f,
                )
            }
        } else if (sys.def.isGhost) {
            val col = sys.cluster.def.color.lerp(RgbColor.WHITE, 0.35f)
            sys.ghostSeedOffsets.forEach { off ->
                bucket.push(
                    relX + off.x * GALAXY_STAGE_SCALE,
                    relY + off.y * GALAXY_STAGE_SCALE,
                    relZ + off.z * GALAXY_STAGE_SCALE,
                    col.r, col.g, col.b, 1.0f, 0.95f,
                )
            }
        } else {
            val isDrift = sys.def.driftState == "red" || sys.def.driftState == "light_red"
            val col = when (sys.def.driftState) {
                "red" -> RgbColor.DRIFT_RED
                "light_red" -> RgbColor.DRIFT_LIGHT
                else -> sys.cluster.def.color.lerp(sys.starTint, 0.50f)
            }
            bucket.push(relX, relY, relZ, col.r, col.g, col.b, if (isDrift) 1.55f else 1.30f, 1.0f)
        }
    }

    fun buildStarLayerMesh(
        name: String,
        collector: DynamicPointCollector,
        baseRadiusMeters: Float,
        sizeScaleMeters: Float,
        energyScale: Float,
    ): MeshResource = if (useGpuBillboard) {
        buildGpuBillboardStarMesh(name, collector, baseRadiusMeters, sizeScaleMeters, energyScale)
    } else {
        buildRawPointsMesh(name, collector)
    }

    // Role-separated architecture:
    //  1) Dark dust / spiral arms (~50k fine colored RawMesh POINTS, brightness 0.08..0.28, gain <= 1.0)
    //  2) ~650 bright spectral-color stars (GPU Camera-Facing StarBillboard ShaderGraph, ADD, r = 0.9..3.2mm)
    //  3) ~180 soft volumetric nebula haze clouds (GPU Camera-Facing NebulaHazeBillboard ShaderGraph, ADD)
    //  4) Sparse cool dim outer dust shells (RawMesh POINTS, ~1/8 count)
    val brightStarCollector = DynamicPointCollector(1024 * PACKED_PT_STRIDE)
    for (i in 0 until scene.gravityPointCount) {
        val base = i * GRAVITY_POINT_STRIDE
        val ptSize = gv[base + 6]
        val alpha = gv[base + 7]
        val owner = gv[base + 9].toInt()
        if (owner < 0 || owner !in nodes.indices) continue
        if (ptSize < 0.56f) continue
        val n = nodes[owner]
        val wx = (n.home.x + gv[base]) * GALAXY_STAGE_SCALE
        val wy = (n.home.y + gv[base + 1]) * GALAXY_STAGE_SCALE
        val wz = (n.home.z + gv[base + 2]) * GALAXY_STAGE_SCALE
        brightStarCollector.push(wx, wy, wz, gv[base + 3], gv[base + 4], gv[base + 5], ptSize, alpha)
    }
    for (sys in scene.systems) {
        val isDrift = sys.def.driftState == "red" || sys.def.driftState == "light_red"
        val col = when {
            sys.def.isBlackhole -> RgbColor.AMBER
            sys.def.driftState == "red" -> RgbColor.DRIFT_RED
            sys.def.driftState == "light_red" -> RgbColor.DRIFT_LIGHT
            else -> sys.cluster.def.color.lerp(sys.starTint, 0.55f)
        }
        brightStarCollector.push(
            sys.homePos.x * GALAXY_STAGE_SCALE,
            sys.homePos.y * GALAXY_STAGE_SCALE,
            sys.homePos.z * GALAXY_STAGE_SCALE,
            col.r, col.g, col.b,
            if (isDrift || sys.def.isBlackhole) 1.35f else 1.05f,
            1.0f,
        )
    }

    // Mount the ~650 bright GPU Billboard stars as a dedicated crisp luminous layer
    if (useGpuBillboard && brightStarCollector.pointCount > 0) {
        val brightMesh = buildGpuBillboardStarMesh(
            meshName = "galaxy_v2_bright_stars_${brightStarCollector.pointCount}",
            collector = brightStarCollector,
            baseRadiusMeters = 0.0024f,
            sizeScaleMeters = 0.0056f,
            energyScale = 1.35f,
        )
        val brightMat = createStarMaterial(1.45f, 1.0f)
        val brightEnt = ModelEntity(brightMesh, brightMat).apply {
            setName("galaxy_v2_bright_billboard_stars")
            components.set(TransformComponent())
        }
        stage.yawPivot.addChild(brightEnt)
    }

    // 1) Cluster fine colored spiral-arm dust (pure RawMesh POINTS, gain <= 1.0)
    val clusterHandles = scene.clusters.mapNotNull { c ->
        val collector = clusterBuckets[c.index]
        if (collector.pointCount <= 0) return@mapNotNull null
        val mesh = buildRawPointsMesh("galaxy_v2_cluster_${c.index}_${collector.pointCount}", collector)
        val mat = UnlitMaterial.create(BlendingMode.ADD).apply {
            setBaseColor(Color4(1f, 1f, 1f, 1f))
            setDepthWrite(false)
            setApplyToneMapping(false)
        }
        val ent = ModelEntity(mesh, mat).apply {
            setName("galaxy_v2_cluster_${c.def.id}")
            components.set(TransformComponent().setPosition(c.centerPos.toMetersVector3()))
        }
        stage.yawPivot.addChild(ent)
        GalaxyNebulaSpatialScene.ClusterPointHandle(c, ent, mesh, mat)
    }

    // 2) SubCluster fine colored POINTS (pure RawMesh POINTS)
    val subHandles = scene.subClusters.mapNotNull { sc ->
        val collector = subBuckets[sc.index]
        if (collector.pointCount <= 0) return@mapNotNull null
        val mesh = buildRawPointsMesh("galaxy_v2_sub_${sc.index}_${collector.pointCount}", collector)
        val mat = UnlitMaterial.create(BlendingMode.ADD).apply {
            setBaseColor(Color4(1f, 1f, 1f, 1f))
            setDepthWrite(false)
            setApplyToneMapping(false)
        }
        val ent = ModelEntity(mesh, mat).apply {
            setName("galaxy_v2_sub_${sc.def.id}")
            components.set(TransformComponent().setPosition(sc.homePos.toMetersVector3()))
        }
        stage.yawPivot.addChild(ent)
        GalaxyNebulaSpatialScene.SubClusterPointHandle(sc, ent, mesh, mat)
    }

    // 3) Sparse, cool, dim outer dust shells (pure RawMesh POINTS, 1 shared material)
    val sharedDustMat = UnlitMaterial.create(BlendingMode.ADD).apply {
        setBaseColor(Color4(0.32f, 0.38f, 0.48f, 1f))
        setDepthWrite(false)
        setApplyToneMapping(false)
    }
    val dustShellHandles = dustBuckets.mapIndexedNotNull { idx, collector ->
        if (collector.pointCount <= 0) return@mapIndexedNotNull null
        val mesh = buildRawPointsMesh("galaxy_v2_dust_${idx}_${collector.pointCount}", collector)
        val ent = ModelEntity(mesh, sharedDustMat).apply {
            setName("galaxy_v2_dust_shell_$idx")
            components.set(TransformComponent())
        }
        stage.yawPivot.addChild(ent)
        GalaxyNebulaSpatialScene.StaticPointHandle(ent, mesh, sharedDustMat)
    }

    // Equatorial ring + L1 galaxy-to-galaxy arcs (GPU Billboard star beads)
    val eqCollector = DynamicPointCollector(1024)
    val eqPts = 180
    for (i in 0 until eqPts) {
        val a = (i.toFloat() / eqPts) * (2f * PI.toFloat())
        eqCollector.push(cos(a) * GALAXY_R0_METERS, 0f, sin(a) * GALAXY_R0_METERS, 0.22f, 0.52f, 0.82f, 0.55f, 0.55f)
    }
    scene.galaxyArcs.forEach { arc ->
        pushArcPoints(eqCollector, arc.from.centerPos, arc.to.centerPos, arc.shellR, arc.color, 20, 0.45f + 0.35f * arc.strength01)
    }
    val eqHandle = if (eqCollector.pointCount > 0) {
        val mesh = buildStarLayerMesh("galaxy_v2_eq_arcs_${eqCollector.pointCount}", eqCollector, 0.0012f, 0.0016f, 0.72f)
        val mat = createStarMaterial(0.95f, 1.0f)
        val ent = ModelEntity(mesh, mat).apply {
            setName("galaxy_v2_eq_and_links")
            components.set(TransformComponent())
        }
        stage.yawPivot.addChild(ent)
        GalaxyNebulaSpatialScene.StaticPointHandle(ent, mesh, mat)
    } else null

    // Red violation arcs (GPU Billboard star beads)
    val redCollector = DynamicPointCollector(1024)
    scene.redViolations.forEach { rv ->
        pushArcPoints(redCollector, rv.from.homePos, rv.to.homePos, rv.shellR, RgbColor.DRIFT_RED, 34, 1.0f)
    }
    val redHandle = if (redCollector.pointCount > 0) {
        val mesh = buildStarLayerMesh("galaxy_v2_red_arcs_${redCollector.pointCount}", redCollector, 0.0018f, 0.0022f, 0.95f)
        val mat = createStarMaterial(1.25f, 1.0f)
        val ent = ModelEntity(mesh, mat).apply {
            setName("galaxy_v2_red_violations")
            components.set(TransformComponent())
        }
        stage.yawPivot.addChild(ent)
        GalaxyNebulaSpatialScene.StaticPointHandle(ent, mesh, mat)
    } else null

    // Container-scoped internal arcs (GPU Billboard star beads)
    val containerArcMap = LinkedHashMap<String, GalaxyNebulaSpatialScene.StaticPointHandle>()
    val byContainer = LinkedHashMap<String, DynamicPointCollector>()
    scene.clusters.forEach { c ->
        c.internalArcs.forEach { arc ->
            val key = arc.containerId ?: c.def.id
            val col = byContainer.getOrPut(key) { DynamicPointCollector(512) }
            pushArcPoints(col, arc.fromPos(), arc.toPos(), arc.shellR, arc.color, 18, arc.baseOpacity)
        }
    }
    // Container-scoped internal arcs (1 shared StarBillboard material)
    val sharedContArcMat = if (byContainer.isNotEmpty()) createStarMaterial(1.0f, 1.0f) else null
    byContainer.forEach { (contId, collector) ->
        if (collector.pointCount <= 0 || sharedContArcMat == null) return@forEach
        val mesh = buildStarLayerMesh("galaxy_v2_cont_arcs_${contId}_${collector.pointCount}", collector, 0.0012f, 0.0016f, 0.85f)
        val ent = ModelEntity(mesh, sharedContArcMat).apply {
            setName("galaxy_v2_cont_arcs_$contId")
            components.set(TransformComponent().setScaleVector(Vector3(0.0001f)))
        }
        stage.yawPivot.addChild(ent)
        containerArcMap[contId] = GalaxyNebulaSpatialScene.StaticPointHandle(ent, mesh, sharedContArcMat)
    }

    // Active planetary system rig for L4/L5
    val planetaryRig = createActivePlanetaryRig()
    stage.yawPivot.addChild(planetaryRig.root)

    Log.i(
        GALAXY_TAG,
        "mounted v2 GalaxyNebulaSpatialScene (GPU ShaderGraph Billboard=$useGpuBillboard) clusters=${clusterHandles.size} " +
            "subs=${subHandles.size} points=${scene.gravityPointCount} haze=${scene.hazePointCount}",
    )

    return GalaxyNebulaSpatialScene(
        stage = stage,
        gravityShells = shellRig,
        gaussianPoints = gsEntity,
        shaderBundle = shaderBundle,
        starGlowTexture = starGlowTex,
        nebulaHazeTexture = nebulaHazeTex,
        nebulaHazeHandle = nebulaHazeHandle,
        clusterHandles = clusterHandles,
        subHandles = subHandles,
        dustShellHandles = dustShellHandles,
        eqAndGalaxyArcHandle = eqHandle,
        redViolationArcHandle = redHandle,
        containerArcHandles = containerArcMap,
        planetaryRig = planetaryRig,
    )
}

private fun createActivePlanetaryRig(): GalaxyNebulaSpatialScene.ActivePlanetaryRig {
    val root = Entity().apply {
        setName("galaxy_v2_planetary_rig")
        components.set(TransformComponent().setScaleVector(Vector3(0.0001f)))
    }
    val sharedSphere = MeshResource.createSphere(1.0f)

    val starMat = UnlitMaterial.create(BlendingMode.OPAQUE).apply {
        setBaseColor(Color4(1f, 0.94f, 0.82f, 1f))
        setApplyToneMapping(false)
    }
    val starEnt = ModelEntity(sharedSphere, starMat).apply {
        setName("galaxy_v2_active_star")
        components.set(TransformComponent())
    }
    root.addChild(starEnt)

    val planetMats = ArrayList<UnlitMaterial>(MAX_ACTIVE_PLANETS)
    val planetEnts = ArrayList<ModelEntity>(MAX_ACTIVE_PLANETS)
    for (i in 0 until MAX_ACTIVE_PLANETS) {
        val m = UnlitMaterial.create(BlendingMode.OPAQUE).apply {
            setBaseColor(Color4(0.4f, 0.9f, 1f, 1f))
            setApplyToneMapping(false)
        }
        val e = ModelEntity(sharedSphere, m).apply {
            setName("galaxy_v2_planet_$i")
            components.set(TransformComponent().setScaleVector(Vector3(0.0001f)))
        }
        root.addChild(e)
        planetMats += m
        planetEnts += e
    }

    val satMats = ArrayList<UnlitMaterial>(MAX_ACTIVE_SATELLITES)
    val satEnts = ArrayList<ModelEntity>(MAX_ACTIVE_SATELLITES)
    for (i in 0 until MAX_ACTIVE_SATELLITES) {
        val m = UnlitMaterial.create(BlendingMode.OPAQUE).apply {
            setBaseColor(Color4(0.88f, 0.95f, 1f, 1f))
            setApplyToneMapping(false)
        }
        val e = ModelEntity(sharedSphere, m).apply {
            setName("galaxy_v2_sat_$i")
            components.set(TransformComponent().setScaleVector(Vector3(0.0001f)))
        }
        root.addChild(e)
        satMats += m
        satEnts += e
    }

    // 72-rock canonical asteroid belt point cloud (scaled & oriented per active system)
    val beltCol = DynamicPointCollector(72 * PACKED_PT_STRIDE)
    for (b in 0 until 72) {
        val ang = (b.toFloat() / 72f) * (2f * PI.toFloat())
        val rad = (2.45f + ((b * 37) % 100 - 50) * 0.009f) * GALAXY_STAGE_SCALE
        val y = (((b * 19) % 100 - 50) * 0.0032f) * GALAXY_STAGE_SCALE
        val shade = 0.65f + ((b * 13) % 35) * 0.01f
        beltCol.push(cos(ang) * rad, y, sin(ang) * rad, 0.64f * shade, 0.66f * shade, 0.70f * shade, 0.7f, 0.85f)
    }
    val beltMesh = buildRawPointsMesh("galaxy_v2_asteroid_belt_72", beltCol)
    val beltMat = UnlitMaterial.create(BlendingMode.ADD).apply {
        setBaseColor(Color4(0.85f, 0.85f, 0.90f, 1f))
        setDepthWrite(false)
        setApplyToneMapping(false)
    }
    val beltEnt = ModelEntity(beltMesh, beltMat).apply {
        setName("galaxy_v2_asteroid_belt")
        components.set(TransformComponent())
    }
    root.addChild(beltEnt)

    // 4 concentric orbital rings (canonical radii matching fullOrbitR = 1.12 + i*0.46)
    val ringCol = DynamicPointCollector(4 * 64 * PACKED_PT_STRIDE)
    for (ringIdx in 0 until 4) {
        val r = (1.12f + ringIdx * 0.46f) * GALAXY_STAGE_SCALE
        for (k in 0 until 64) {
            val a = (k.toFloat() / 64f) * (2f * PI.toFloat())
            ringCol.push(cos(a) * r, 0f, sin(a) * r, 0.70f, 0.86f, 1.0f, 0.45f, 0.65f)
        }
    }
    val ringMesh = buildRawPointsMesh("galaxy_v2_orbit_rings", ringCol)
    val ringMat = UnlitMaterial.create(BlendingMode.ADD).apply {
        setBaseColor(Color4(0.60f, 0.82f, 1.0f, 1f))
        setDepthWrite(false)
        setApplyToneMapping(false)
    }
    val ringEnt = ModelEntity(ringMesh, ringMat).apply {
        setName("galaxy_v2_orbit_rings")
        components.set(TransformComponent())
    }
    root.addChild(ringEnt)

    return GalaxyNebulaSpatialScene.ActivePlanetaryRig(
        root = root,
        starEntity = starEnt,
        starMaterial = starMat,
        planetEntities = planetEnts,
        planetMaterials = planetMats,
        satEntities = satEnts,
        satMaterials = satMats,
        beltEntity = beltEnt,
        beltMesh = beltMesh,
        beltMaterial = beltMat,
        orbitRingEntity = ringEnt,
        orbitRingMesh = ringMesh,
        orbitRingMaterial = ringMat,
        sharedSphereMesh = sharedSphere,
    )
}

private fun pushArcPoints(
    collector: DynamicPointCollector,
    aWeb: Vec3,
    bWeb: Vec3,
    shellR: Float,
    col: RgbColor,
    steps: Int,
    opacity: Float,
) {
    val mid = aWeb.plus(bWeb).times(0.5f).normalizeInPlace().times(shellR)
    for (s in 1 until steps) {
        val u = s.toFloat() / steps
        val omt = 1f - u
        val wx = omt * omt * aWeb.x + 2f * omt * u * mid.x + u * u * bWeb.x
        val wy = omt * omt * aWeb.y + 2f * omt * u * mid.y + u * u * bWeb.y
        val wz = omt * omt * aWeb.z + 2f * omt * u * mid.z + u * u * bWeb.z
        val edgeFade = sin(u * PI.toFloat()).coerceIn(0.30f, 1f)
        collector.push(
            wx * GALAXY_STAGE_SCALE,
            wy * GALAXY_STAGE_SCALE,
            wz * GALAXY_STAGE_SCALE,
            col.r, col.g, col.b,
            0.85f,
            opacity * edgeFade,
        )
    }
}

private fun buildRawPointsMesh(meshName: String, collector: DynamicPointCollector): MeshResource {
    val count = collector.pointCount
    val pts = collector.data

    val descriptor = RawMeshDescriptorBuilder().use { builder ->
        builder
            .streamLayout(RawMeshStreamLayout(bufferSlot = 0, stride = GALAXY_VERTEX_STRIDE_BYTES))
            .streamAttribute(
                RawMeshStreamAttribute(
                    attribute = MeshVertexAttribute.POSITION,
                    valueType = MeshVertexAttributeType.FLOAT3,
                    recordByteOffset = 0,
                ),
            )
            .streamAttribute(
                RawMeshStreamAttribute(
                    attribute = MeshVertexAttribute.COLOR,
                    valueType = MeshVertexAttributeType.UBYTE4,
                    isNormalized = true,
                    recordByteOffset = 12,
                ),
            )
            .vertexCount(count)
            .indexCount(count)
            .indexType(MeshIndexSizeType.UNSIGNED_INT)
            .addSubMesh(
                indexStart = 0,
                indexCount = count,
                materialIndex = 0,
                name = meshName,
                primitiveType = PrimitiveType.POINTS,
            )
            .build()
    }

    return descriptor.use { meshDescriptor ->
        RawMesh.create(meshDescriptor).use { rawMesh ->
            check(rawMesh.populateVertexBuffer(bufferSlot = 0) { buffer ->
                for (i in 0 until count) {
                    val src = i * PACKED_PT_STRIDE
                    val dst = i * GALAXY_VERTEX_STRIDE_BYTES
                    val lx = pts[src]
                    val ly = pts[src + 1]
                    val lz = pts[src + 2]
                    buffer.putFloat(dst, lx)
                    buffer.putFloat(dst + 4, ly)
                    buffer.putFloat(dst + 8, lz)

                    val ptSize = pts[src + 6]
                    val alpha = pts[src + 7]
                    val isCore = ptSize >= 1.15f
                    // Fine dark-colored stardust (0.08..0.28): relies on 50k point density gradient to reveal silky spiral arms
                    val energy = if (isCore) {
                        0.48f
                    } else {
                        (0.26f + alpha * 0.42f + min(0.18f, ptSize * 0.18f)).coerceIn(0.22f, 0.78f)
                    }
                    buffer.put(dst + 12, toUByte(pts[src + 3] * energy))
                    buffer.put(dst + 13, toUByte(pts[src + 4] * energy))
                    buffer.put(dst + 14, toUByte(pts[src + 5] * energy))
                    buffer.put(dst + 15, 0xFF.toByte())
                }
                true
            }) { "PICO rejected Galaxy v2 RawMesh point vertex buffer" }

            check(rawMesh.populateIndicesBuffer { buffer ->
                for (i in 0 until count) buffer.putInt(i * 4, i)
                true
            }) { "PICO rejected Galaxy v2 RawMesh point index buffer" }

            MeshResource.createWithRawMesh(rawMesh, meshName)
        }
    }
}

private fun createRadialStarTexture(size: Int = 64): TextureResource {
    val pixels = IntArray(size * size)
    for (y in 0 until size) {
        val dy = (y + 0.5f) / size - 0.5f
        for (x in 0 until size) {
            val dx = (x + 0.5f) / size - 0.5f
            val d2 = dx * dx + dy * dy
            val v = if (d2 >= 0.25f) {
                0f
            } else {
                // Radiant star core + strong optical bloom halo (辉光) for vivid MR visibility
                val core = exp(-d2 * 48.0f)
                val glow = exp(-d2 * 9.5f) * (1.0f - d2 * 4.0f)
                (core * 1.0f + glow * 0.58f).coerceIn(0f, 1f)
            }
            val c = (v * 255f).toInt().coerceIn(0, 255)
            pixels[y * size + x] = (0xFF shl 24) or (c shl 16) or (c shl 8) or c
        }
    }
    val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888).apply {
        setPixels(pixels, 0, size, 0, 0, size, size)
    }
    return TextureResource.create(
        bmp,
        TextureCreateOption().apply {
            name = "galaxy_v2_star_glow_64"
            colorSpace = TextureColorSpace.SRGB
            mipmapMode = TextureMipmapMode.GENERATE_ALL
        },
    ).also { bmp.recycle() }
}

private fun createNebulaHazeTexture(size: Int = 64): TextureResource {
    val pixels = IntArray(size * size)
    for (y in 0 until size) {
        val dy = (y + 0.5f) / size - 0.5f
        for (x in 0 until size) {
            val dx = (x + 0.5f) / size - 0.5f
            val d2 = (dx * dx + dy * dy) * 4.0f
            val v = if (d2 >= 1.0f) {
                0f
            } else {
                // Exact Web galaxy-3d-client.js haze fragment falloff: smooth radial cloud, zero hard edge
                (exp(-d2 * 3.2f) * (1.0f - d2)).coerceIn(0f, 1f)
            }
            val c = (v * 255f).toInt().coerceIn(0, 255)
            pixels[y * size + x] = (0xFF shl 24) or (c shl 16) or (c shl 8) or c
        }
    }
    val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888).apply {
        setPixels(pixels, 0, size, 0, 0, size, size)
    }
    return TextureResource.create(
        bmp,
        TextureCreateOption().apply {
            name = "galaxy_v2_nebula_haze_64"
            colorSpace = TextureColorSpace.SRGB
            mipmapMode = TextureMipmapMode.GENERATE_ALL
        },
    ).also { bmp.recycle() }
}

/**
 * Builds an additive star-sprite mesh using crossed radial-Gaussian quads (2 orthogonal quads per
 * star for 360-degree 6DoF visibility, or 1 quad for sparse background dust).
 * Reproduces Web's magnitude-scaled glowing stars with zero per-frame CPU vertex writes.
 */
private fun buildStarSpriteMesh(
    meshName: String,
    collector: DynamicPointCollector,
    crossedQuads: Boolean,
    baseRadiusMeters: Float,
    sizeScaleMeters: Float,
    energyScale: Float,
): MeshResource {
    val count = collector.pointCount
    val pts = collector.data
    val quadsPerStar = if (crossedQuads) 2 else 1
    val positions = ArrayList<Vector3>(count * quadsPerStar * 4)
    val normals = ArrayList<Vector3>(count * quadsPerStar * 4)
    val uvs = ArrayList<Vector2>(count * quadsPerStar * 4)
    val colors = ArrayList<Color4>(count * quadsPerStar * 4)
    val indices = ArrayList<Int>(count * quadsPerStar * 6)

    var minX = Float.POSITIVE_INFINITY
    var minY = Float.POSITIVE_INFINITY
    var minZ = Float.POSITIVE_INFINITY
    var maxX = Float.NEGATIVE_INFINITY
    var maxY = Float.NEGATIVE_INFINITY
    var maxZ = Float.NEGATIVE_INFINITY

    for (i in 0 until count) {
        val src = i * PACKED_PT_STRIDE
        val cx = pts[src]
        val cy = pts[src + 1]
        val cz = pts[src + 2]
        val r = pts[src + 3]
        val g = pts[src + 4]
        val b = pts[src + 5]
        val ptSize = pts[src + 6]
        val alpha = pts[src + 7]

        val isCore = ptSize >= 1.15f
        val half = (baseRadiusMeters + ptSize * sizeScaleMeters)
            .coerceIn(baseRadiusMeters, baseRadiusMeters + sizeScaleMeters * 1.55f)
        val rawEnergy = if (isCore) {
            (0.75f + min(0.25f, alpha * 0.25f)) * energyScale
        } else {
            (0.24f + alpha * 0.56f + min(0.20f, ptSize * 0.18f)) * energyScale
        }
        val energy = rawEnergy.coerceIn(0.18f, 1.0f)
        val coreLift = if (ptSize > 0.55f) ((ptSize - 0.55f) * 0.35f).coerceIn(0f, 0.25f) else 0f
        val col = Color4(
            ((r + (1f - r) * coreLift) * energy).coerceIn(0f, 1f),
            ((g + (1f - g) * coreLift) * energy).coerceIn(0f, 1f),
            ((b + (1f - b) * coreLift) * energy).coerceIn(0f, 1f),
            1f,
        )

        if (cx - half < minX) minX = cx - half
        if (cy - half < minY) minY = cy - half
        if (cz - half < minZ) minZ = cz - half
        if (cx + half > maxX) maxX = cx + half
        if (cy + half > maxY) maxY = cy + half
        if (cz + half > maxZ) maxZ = cz + half

        if (crossedQuads) {
            // Deterministic varied orthonormal basis so stars sparkle evenly from every 6DoF angle
            val yaw = (i * 2.399963f)
            val pitch = ((i * 1.618034f) % 1.0f - 0.5f) * 1.1f
            val cyaw = cos(yaw)
            val syaw = sin(yaw)
            val cp = cos(pitch)
            val sp = sin(pitch)

            val ux = cyaw * half
            val uy = 0f
            val uz = -syaw * half

            val vx = syaw * sp * half
            val vy = cp * half
            val vz = cyaw * sp * half

            val wx = syaw * cp * half
            val wy = -sp * half
            val wz = cyaw * cp * half

            emitSpriteQuad(positions, normals, uvs, colors, indices, cx, cy, cz, ux, uy, uz, vx, vy, vz, col)
            emitSpriteQuad(positions, normals, uvs, colors, indices, cx, cy, cz, ux, uy, uz, wx, wy, wz, col)
        } else {
            // Single quad oriented tangent to the sphere at (cx, cy, cz) for sparse outer dust shells
            val len = sqrt(cx * cx + cy * cy + cz * cz)
            val nx = if (len > 1e-5f) cx / len else 0f
            val ny = if (len > 1e-5f) cy / len else 1f
            val nz = if (len > 1e-5f) cz / len else 0f
            val refX = if (kotlin.math.abs(ny) < 0.9f) 0f else 1f
            val refY = if (kotlin.math.abs(ny) < 0.9f) 1f else 0f
            val refZ = 0f
            var tx = refY * nz - refZ * ny
            var ty = refZ * nx - refX * nz
            var tz = refX * ny - refY * nx
            val tLen = sqrt(tx * tx + ty * ty + tz * tz).coerceAtLeast(1e-5f)
            tx = (tx / tLen) * half
            ty = (ty / tLen) * half
            tz = (tz / tLen) * half
            val bx = (ny * tz - nz * ty)
            val by = (nz * tx - nx * tz)
            val bz = (nx * ty - ny * tx)
            emitSpriteQuad(positions, normals, uvs, colors, indices, cx, cy, cz, tx, ty, tz, bx, by, bz, col)
        }
    }

    val bounds = BoundingBox(
        Vector3((minX + maxX) * 0.5f, (minY + maxY) * 0.5f, (minZ + maxZ) * 0.5f),
        Vector3(
            max((maxX - minX) * 0.5f, 0.001f),
            max((maxY - minY) * 0.5f, 0.001f),
            max((maxZ - minZ) * 0.5f, 0.001f),
        ),
    )
    val model = MeshModel(
        positions = positions,
        triangleIndices = indices,
        normals = normals,
        uv0 = uvs,
        colors = colors,
    )
    return MeshResource.createWithMeshModel(model, bounds, meshName)
}

/**
 * Builds the additive soft spiral-arm nebula mist layer (~200 sprites x 3 crossed quads)
 * directly from Web/Android v2 `hazeVertices` + galaxy core halos.
 */
private fun buildNebulaHazeMesh(scene: GalaxyNebulaScene): MeshResource? {
    val haze = scene.hazeVertices
    val nodes = scene.fieldNodes
    val totalSprites = scene.hazePointCount + scene.clusters.size
    if (totalSprites <= 0) return null

    val positions = ArrayList<Vector3>(totalSprites * 12)
    val normals = ArrayList<Vector3>(totalSprites * 12)
    val uvs = ArrayList<Vector2>(totalSprites * 12)
    val colors = ArrayList<Color4>(totalSprites * 12)
    val indices = ArrayList<Int>(totalSprites * 18)

    var minX = Float.POSITIVE_INFINITY
    var minY = Float.POSITIVE_INFINITY
    var minZ = Float.POSITIVE_INFINITY
    var maxX = Float.NEGATIVE_INFINITY
    var maxY = Float.NEGATIVE_INFINITY
    var maxZ = Float.NEGATIVE_INFINITY

    fun pushTriCross(cx: Float, cy: Float, cz: Float, half: Float, col: Color4, seedIdx: Int) {
        if (cx - half < minX) minX = cx - half
        if (cy - half < minY) minY = cy - half
        if (cz - half < minZ) minZ = cz - half
        if (cx + half > maxX) maxX = cx + half
        if (cy + half > maxY) maxY = cy + half
        if (cz + half > maxZ) maxZ = cz + half

        val yaw = seedIdx * 1.913f
        val cyaw = cos(yaw)
        val syaw = sin(yaw)
        val ux = cyaw * half; val uy = 0f; val uz = -syaw * half
        val vx = 0f; val vy = half; val vz = 0f
        val wx = syaw * half; val wy = 0f; val wz = cyaw * half
        emitSpriteQuad(positions, normals, uvs, colors, indices, cx, cy, cz, ux, uy, uz, vx, vy, vz, col)
        emitSpriteQuad(positions, normals, uvs, colors, indices, cx, cy, cz, wx, wy, wz, vx, vy, vz, col)
        emitSpriteQuad(positions, normals, uvs, colors, indices, cx, cy, cz, ux, uy, uz, wx, wy, wz, col)
    }

    for (i in 0 until scene.hazePointCount) {
        val base = i * HAZE_POINT_STRIDE
        val owner = haze[base + 9].toInt()
        if (owner !in nodes.indices) continue
        val n = nodes[owner]
        val wx = (n.home.x + haze[base]) * GALAXY_STAGE_SCALE
        val wy = (n.home.y + haze[base + 1]) * GALAXY_STAGE_SCALE
        val wz = (n.home.z + haze[base + 2]) * GALAXY_STAGE_SCALE
        val half = (haze[base + 6] * GALAXY_STAGE_SCALE * 0.85f).coerceIn(0.020f, 0.062f)
        val gain = (haze[base + 7] * 0.52f).coerceIn(0.065f, 0.22f)
        val col = Color4(
            (haze[base + 3] * gain).coerceIn(0f, 1f),
            (haze[base + 4] * gain).coerceIn(0f, 1f),
            (haze[base + 5] * gain).coerceIn(0f, 1f),
            1f,
        )
        pushTriCross(wx, wy, wz, half, col, i)
    }

    scene.clusters.forEachIndexed { idx, c ->
        val warm = c.def.color.lerp(RgbColor.WARM, 0.30f)
        val half = (c.rd * GALAXY_STAGE_SCALE * 0.58f).coerceIn(0.024f, 0.052f)
        val gain = 0.24f
        val col = Color4(
            (warm.r * gain).coerceIn(0f, 1f),
            (warm.g * gain).coerceIn(0f, 1f),
            (warm.b * gain).coerceIn(0f, 1f),
            1f,
        )
        pushTriCross(
            c.centerPos.x * GALAXY_STAGE_SCALE,
            c.centerPos.y * GALAXY_STAGE_SCALE,
            c.centerPos.z * GALAXY_STAGE_SCALE,
            half,
            col,
            scene.hazePointCount + idx,
        )
    }

    if (positions.isEmpty()) return null
    val bounds = BoundingBox(
        Vector3((minX + maxX) * 0.5f, (minY + maxY) * 0.5f, (minZ + maxZ) * 0.5f),
        Vector3(
            max((maxX - minX) * 0.5f, 0.001f),
            max((maxY - minY) * 0.5f, 0.001f),
            max((maxZ - minZ) * 0.5f, 0.001f),
        ),
    )
    val model = MeshModel(
        positions = positions,
        triangleIndices = indices,
        normals = normals,
        uv0 = uvs,
        colors = colors,
    )
    return MeshResource.createWithMeshModel(model, bounds, "galaxy_v2_nebula_haze_mesh")
}

private fun emitSpriteQuad(
    positions: ArrayList<Vector3>,
    normals: ArrayList<Vector3>,
    uvs: ArrayList<Vector2>,
    colors: ArrayList<Color4>,
    indices: ArrayList<Int>,
    cx: Float,
    cy: Float,
    cz: Float,
    ux: Float,
    uy: Float,
    uz: Float,
    vx: Float,
    vy: Float,
    vz: Float,
    col: Color4,
) {
    val base = positions.size
    positions.add(Vector3(cx - ux - vx, cy - uy - vy, cz - uz - vz))
    positions.add(Vector3(cx + ux - vx, cy + uy - vy, cz + uz - vz))
    positions.add(Vector3(cx + ux + vx, cy + uy + vy, cz + uz + vz))
    positions.add(Vector3(cx - ux + vx, cy - uy + vy, cz - uz + vz))

    val n = Vector3(0f, 1f, 0f)
    normals.add(n); normals.add(n); normals.add(n); normals.add(n)

    uvs.add(Vector2(0f, 0f))
    uvs.add(Vector2(1f, 0f))
    uvs.add(Vector2(1f, 1f))
    uvs.add(Vector2(0f, 1f))

    colors.add(col); colors.add(col); colors.add(col); colors.add(col)

    indices.add(base)
    indices.add(base + 1)
    indices.add(base + 2)
    indices.add(base)
    indices.add(base + 2)
    indices.add(base + 3)
}

/**
 * Builds crisp, solid 3D octahedron star cores for every galactic nucleus, top sub-cluster core,
 * and star system (1 single batched draw call, ~1,800 triangles total).
 * Unlike 3DGS blobs or flat quads, tiny 3D octahedra are razor-sharp, 100% opaque, luminous,
 * and geometrically undistorted from every 360-degree viewing angle.
 */
private fun buildStarCoresOctahedraMesh(scene: GalaxyNebulaScene): MeshResource? {
    val totalCores = scene.clusters.size + scene.systems.size
    if (totalCores <= 0) return null

    val positions = ArrayList<Vector3>(totalCores * 6)
    val normals = ArrayList<Vector3>(totalCores * 6)
    val colors = ArrayList<Color4>(totalCores * 6)
    val indices = ArrayList<Int>(totalCores * 24)

    var minX = Float.POSITIVE_INFINITY
    var minY = Float.POSITIVE_INFINITY
    var minZ = Float.POSITIVE_INFINITY
    var maxX = Float.NEGATIVE_INFINITY
    var maxY = Float.NEGATIVE_INFINITY
    var maxZ = Float.NEGATIVE_INFINITY

    fun emitOctahedron(cx: Float, cy: Float, cz: Float, r: Float, col: Color4) {
        if (cx - r < minX) minX = cx - r
        if (cy - r < minY) minY = cy - r
        if (cz - r < minZ) minZ = cz - r
        if (cx + r > maxX) maxX = cx + r
        if (cy + r > maxY) maxY = cy + r
        if (cz + r > maxZ) maxZ = cz + r

        val base = positions.size
        // 6 vertices of an octahedron: +Y, -Y, +X, -X, +Z, -Z
        positions.add(Vector3(cx, cy + r, cz)); normals.add(Vector3(0f, 1f, 0f))
        positions.add(Vector3(cx, cy - r, cz)); normals.add(Vector3(0f, -1f, 0f))
        positions.add(Vector3(cx + r, cy, cz)); normals.add(Vector3(1f, 0f, 0f))
        positions.add(Vector3(cx - r, cy, cz)); normals.add(Vector3(-1f, 0f, 0f))
        positions.add(Vector3(cx, cy, cz + r)); normals.add(Vector3(0f, 0f, 1f))
        positions.add(Vector3(cx, cy, cz - r)); normals.add(Vector3(0f, 0f, -1f))
        repeat(6) { colors.add(col) }

        val top = base; val bot = base + 1
        val px = base + 2; val nx = base + 3
        val pz = base + 4; val nz = base + 5
        // Upper 4 faces
        indices.add(top); indices.add(pz); indices.add(px)
        indices.add(top); indices.add(px); indices.add(nz)
        indices.add(top); indices.add(nz); indices.add(nx)
        indices.add(top); indices.add(nx); indices.add(pz)
        // Lower 4 faces
        indices.add(bot); indices.add(px); indices.add(pz)
        indices.add(bot); indices.add(nz); indices.add(px)
        indices.add(bot); indices.add(nx); indices.add(nz)
        indices.add(bot); indices.add(pz); indices.add(nx)
    }

    // 1) Crisp luminous galactic nuclei (warm starlight tinted with galaxy hue)
    for (c in scene.clusters) {
        val coreCol = c.def.color.lerp(RgbColor.WARM, 0.55f)
        val r = (0.0026f + c.def.scaleFactor * 0.0012f).coerceIn(0.0026f, 0.0046f)
        emitOctahedron(
            c.centerPos.x * GALAXY_STAGE_SCALE,
            c.centerPos.y * GALAXY_STAGE_SCALE,
            c.centerPos.z * GALAXY_STAGE_SCALE,
            r,
            Color4(coreCol.r, coreCol.g, coreCol.b, 1f),
        )
    }

    // 2) Crisp star-system cores (jewel-like stars, amber for blackholes, red for drift violations)
    for (sys in scene.systems) {
        val col = when {
            sys.def.isBlackhole -> RgbColor.AMBER
            sys.def.driftState == "red" -> RgbColor.DRIFT_RED
            sys.def.driftState == "light_red" -> RgbColor.DRIFT_LIGHT
            else -> sys.cluster.def.color.lerp(sys.starTint, 0.45f)
        }
        val r = if (sys.def.isBlackhole) {
            0.0028f
        } else {
            (0.0010f + sys.def.size * 0.0011f).coerceIn(0.0010f, 0.0024f)
        }
        emitOctahedron(
            sys.homePos.x * GALAXY_STAGE_SCALE,
            sys.homePos.y * GALAXY_STAGE_SCALE,
            sys.homePos.z * GALAXY_STAGE_SCALE,
            r,
            Color4(col.r, col.g, col.b, 1f),
        )
    }

    if (positions.isEmpty()) return null
    val bounds = BoundingBox(
        Vector3((minX + maxX) * 0.5f, (minY + maxY) * 0.5f, (minZ + maxZ) * 0.5f),
        Vector3(
            max((maxX - minX) * 0.5f, 0.001f),
            max((maxY - minY) * 0.5f, 0.001f),
            max((maxZ - minZ) * 0.5f, 0.001f),
        ),
    )
    val model = MeshModel(
        positions = positions,
        triangleIndices = indices,
        normals = normals,
        colors = colors,
    )
    return MeshResource.createWithMeshModel(model, bounds, "galaxy_v2_crisp_star_cores_mesh")
}

private fun setMaterialBrightness(material: Material, brightness: Float) {
    when (material) {
        is ShaderGraphMaterial -> runCatching { material.setParameter("brightness", brightness) }
        is UnlitMaterial -> material.setBaseColor(Color4(brightness, brightness, brightness, 1f))
    }
}

/**
 * Zero-allocation `RawMesh` GPU Camera-Facing Billboard star mesh builder (32 bytes/vertex):
 * POSITION (FLOAT3 @ 0), UV0 (FLOAT2 @ 12), UV1 (FLOAT2 @ 20), COLOR (UBYTE4 normalized @ 28).
 * Writes directly into native ByteBuffers with zero boxed Vector3/Color4/Int allocations (< 3ms load).
 */
private fun buildGpuBillboardStarMesh(
    meshName: String,
    collector: DynamicPointCollector,
    baseRadiusMeters: Float,
    sizeScaleMeters: Float,
    energyScale: Float,
): MeshResource {
    val count = collector.pointCount
    val pts = collector.data
    val vertCount = count * 4
    val idxCount = count * 6
    val stride = 32

    var minX = Float.POSITIVE_INFINITY
    var minY = Float.POSITIVE_INFINITY
    var minZ = Float.POSITIVE_INFINITY
    var maxX = Float.NEGATIVE_INFINITY
    var maxY = Float.NEGATIVE_INFINITY
    var maxZ = Float.NEGATIVE_INFINITY

    for (i in 0 until count) {
        val src = i * PACKED_PT_STRIDE
        val cx = pts[src]; val cy = pts[src + 1]; val cz = pts[src + 2]
        val half = (baseRadiusMeters + pts[src + 6] * sizeScaleMeters)
            .coerceIn(baseRadiusMeters, baseRadiusMeters + sizeScaleMeters * 1.65f)
        if (cx - half < minX) minX = cx - half
        if (cy - half < minY) minY = cy - half
        if (cz - half < minZ) minZ = cz - half
        if (cx + half > maxX) maxX = cx + half
        if (cy + half > maxY) maxY = cy + half
        if (cz + half > maxZ) maxZ = cz + half
    }

    val bounds = BoundingBox(
        Vector3((minX + maxX) * 0.5f, (minY + maxY) * 0.5f, (minZ + maxZ) * 0.5f),
        Vector3(
            max((maxX - minX) * 0.5f, 0.001f),
            max((maxY - minY) * 0.5f, 0.001f),
            max((maxZ - minZ) * 0.5f, 0.001f),
        ),
    )

    val descriptor = RawMeshDescriptorBuilder().use { b ->
        b.streamLayout(RawMeshStreamLayout(bufferSlot = 0, stride = stride))
            .streamAttribute(RawMeshStreamAttribute(MeshVertexAttribute.POSITION, MeshVertexAttributeType.FLOAT3, recordByteOffset = 0))
            .streamAttribute(RawMeshStreamAttribute(MeshVertexAttribute.UV0, MeshVertexAttributeType.FLOAT2, recordByteOffset = 12))
            .streamAttribute(RawMeshStreamAttribute(MeshVertexAttribute.UV1, MeshVertexAttributeType.FLOAT2, recordByteOffset = 20))
            .streamAttribute(RawMeshStreamAttribute(MeshVertexAttribute.COLOR, MeshVertexAttributeType.UBYTE4, isNormalized = true, recordByteOffset = 28))
            .vertexCount(vertCount)
            .indexCount(idxCount)
            .indexType(MeshIndexSizeType.UNSIGNED_INT)
            .boundingBox(bounds)
            .addSubMesh(0, idxCount, 0, meshName, PrimitiveType.TRIANGLES)
            .build()
    }

    return descriptor.use { meshDesc ->
        RawMesh.create(meshDesc).use { raw ->
            check(raw.populateVertexBuffer(0) { buf ->
                for (i in 0 until count) {
                    val src = i * PACKED_PT_STRIDE
                    val cx = pts[src]; val cy = pts[src + 1]; val cz = pts[src + 2]
                    val r = pts[src + 3]; val g = pts[src + 4]; val b = pts[src + 5]
                    val ptSize = pts[src + 6]; val alpha = pts[src + 7]

                    val isCore = ptSize >= 1.15f
                    val half = (baseRadiusMeters + ptSize * sizeScaleMeters)
                        .coerceIn(baseRadiusMeters, baseRadiusMeters + sizeScaleMeters * 1.65f)
                    val rawEnergy = if (isCore) {
                        (0.80f + min(0.20f, alpha * 0.20f)) * energyScale
                    } else {
                        (0.24f + alpha * 0.56f + min(0.22f, ptSize * 0.20f)) * energyScale
                    }
                    val energy = rawEnergy.coerceIn(0.08f, 1.0f)
                    val br = toUByte(r * energy)
                    val bg = toUByte(g * energy)
                    val bb = toUByte(b * energy)
                    val ba = 0xFF.toByte()

                    val vBase = i * 4 * stride
                    // Corner 0: (0,0)
                    buf.putFloat(vBase, cx); buf.putFloat(vBase + 4, cy); buf.putFloat(vBase + 8, cz)
                    buf.putFloat(vBase + 12, 0f); buf.putFloat(vBase + 16, 0f)
                    buf.putFloat(vBase + 20, half); buf.putFloat(vBase + 24, 0f)
                    buf.put(vBase + 28, br); buf.put(vBase + 29, bg); buf.put(vBase + 30, bb); buf.put(vBase + 31, ba)
                    // Corner 1: (1,0)
                    val v1 = vBase + stride
                    buf.putFloat(v1, cx); buf.putFloat(v1 + 4, cy); buf.putFloat(v1 + 8, cz)
                    buf.putFloat(v1 + 12, 1f); buf.putFloat(v1 + 16, 0f)
                    buf.putFloat(v1 + 20, half); buf.putFloat(v1 + 24, 0f)
                    buf.put(v1 + 28, br); buf.put(v1 + 29, bg); buf.put(v1 + 30, bb); buf.put(v1 + 31, ba)
                    // Corner 2: (1,1)
                    val v2 = vBase + stride * 2
                    buf.putFloat(v2, cx); buf.putFloat(v2 + 4, cy); buf.putFloat(v2 + 8, cz)
                    buf.putFloat(v2 + 12, 1f); buf.putFloat(v2 + 16, 1f)
                    buf.putFloat(v2 + 20, half); buf.putFloat(v2 + 24, 0f)
                    buf.put(v2 + 28, br); buf.put(v2 + 29, bg); buf.put(v2 + 30, bb); buf.put(v2 + 31, ba)
                    // Corner 3: (0,1)
                    val v3 = vBase + stride * 3
                    buf.putFloat(v3, cx); buf.putFloat(v3 + 4, cy); buf.putFloat(v3 + 8, cz)
                    buf.putFloat(v3 + 12, 0f); buf.putFloat(v3 + 16, 1f)
                    buf.putFloat(v3 + 20, half); buf.putFloat(v3 + 24, 0f)
                    buf.put(v3 + 28, br); buf.put(v3 + 29, bg); buf.put(v3 + 30, bb); buf.put(v3 + 31, ba)
                }
                true
            }) { "PICO rejected GPU Billboard RawMesh vertex buffer" }

            check(raw.populateIndicesBuffer { buf ->
                for (i in 0 until count) {
                    val v = i * 4
                    val dst = i * 24
                    buf.putInt(dst, v)
                    buf.putInt(dst + 4, v + 1)
                    buf.putInt(dst + 8, v + 2)
                    buf.putInt(dst + 12, v)
                    buf.putInt(dst + 16, v + 2)
                    buf.putInt(dst + 20, v + 3)
                }
                true
            }) { "PICO rejected GPU Billboard RawMesh index buffer" }

            MeshResource.createWithRawMesh(raw, meshName)
        }
    }
}

/**
 * Builds the GPU Camera-Facing Billboard additive nebula mist layer for `NebulaHazeBillboard`
 * ShaderGraphMaterial (~210 quads, exact Web spiral-arm haze formula, zero alpha grey smudges).
 */
private fun buildGpuBillboardHazeMesh(scene: GalaxyNebulaScene): MeshResource? {
    val haze = scene.hazeVertices
    val nodes = scene.fieldNodes
    val totalSprites = scene.hazePointCount + scene.clusters.size
    if (totalSprites <= 0) return null

    val positions = ArrayList<Vector3>(totalSprites * 4)
    val normals = ArrayList<Vector3>(totalSprites * 4)
    val uvs0 = ArrayList<Vector2>(totalSprites * 4)
    val uvs1 = ArrayList<Vector2>(totalSprites * 4)
    val colors = ArrayList<Color4>(totalSprites * 4)
    val indices = ArrayList<Int>(totalSprites * 6)

    var minX = Float.POSITIVE_INFINITY
    var minY = Float.POSITIVE_INFINITY
    var minZ = Float.POSITIVE_INFINITY
    var maxX = Float.NEGATIVE_INFINITY
    var maxY = Float.NEGATIVE_INFINITY
    var maxZ = Float.NEGATIVE_INFINITY

    val up = Vector3(0f, 1f, 0f)
    val uv00 = Vector2(0f, 0f)
    val uv10 = Vector2(1f, 0f)
    val uv11 = Vector2(1f, 1f)
    val uv01 = Vector2(0f, 1f)

    fun pushBillboard(cx: Float, cy: Float, cz: Float, half: Float, col: Color4) {
        if (cx - half < minX) minX = cx - half
        if (cy - half < minY) minY = cy - half
        if (cz - half < minZ) minZ = cz - half
        if (cx + half > maxX) maxX = cx + half
        if (cy + half > maxY) maxY = cy + half
        if (cz + half > maxZ) maxZ = cz + half

        val base = positions.size
        val center = Vector3(cx, cy, cz)
        val sizeUv = Vector2(half, 0f)
        positions.add(center); positions.add(center); positions.add(center); positions.add(center)
        normals.add(up); normals.add(up); normals.add(up); normals.add(up)
        uvs0.add(uv00); uvs0.add(uv10); uvs0.add(uv11); uvs0.add(uv01)
        uvs1.add(sizeUv); uvs1.add(sizeUv); uvs1.add(sizeUv); uvs1.add(sizeUv)
        colors.add(col); colors.add(col); colors.add(col); colors.add(col)
        indices.add(base); indices.add(base + 1); indices.add(base + 2)
        indices.add(base); indices.add(base + 2); indices.add(base + 3)
    }

    for (i in 0 until scene.hazePointCount) {
        val base = i * HAZE_POINT_STRIDE
        val owner = haze[base + 9].toInt()
        if (owner !in nodes.indices) continue
        val n = nodes[owner]
        val wx = (n.home.x + haze[base]) * GALAXY_STAGE_SCALE
        val wy = (n.home.y + haze[base + 1]) * GALAXY_STAGE_SCALE
        val wz = (n.home.z + haze[base + 2]) * GALAXY_STAGE_SCALE
        val half = (haze[base + 6] * GALAXY_STAGE_SCALE * 0.62f).coerceIn(0.014f, 0.044f)
        val gain = (haze[base + 7] * 0.36f).coerceIn(0.032f, 0.105f)
        pushBillboard(
            wx, wy, wz, half,
            Color4(
                (haze[base + 3] * gain).coerceIn(0f, 1f),
                (haze[base + 4] * gain).coerceIn(0f, 1f),
                (haze[base + 5] * gain).coerceIn(0f, 1f),
                1f,
            ),
        )
    }

    for (c in scene.clusters) {
        val warm = c.def.color.lerp(RgbColor.WARM, 0.35f)
        val half = (c.rd * GALAXY_STAGE_SCALE * 0.44f).coerceIn(0.016f, 0.034f)
        val gain = 0.115f
        pushBillboard(
            c.centerPos.x * GALAXY_STAGE_SCALE,
            c.centerPos.y * GALAXY_STAGE_SCALE,
            c.centerPos.z * GALAXY_STAGE_SCALE,
            half,
            Color4(
                (warm.r * gain).coerceIn(0f, 1f),
                (warm.g * gain).coerceIn(0f, 1f),
                (warm.b * gain).coerceIn(0f, 1f),
                1f,
            ),
        )
    }

    if (positions.isEmpty()) return null
    val bounds = BoundingBox(
        Vector3((minX + maxX) * 0.5f, (minY + maxY) * 0.5f, (minZ + maxZ) * 0.5f),
        Vector3(
            max((maxX - minX) * 0.5f, 0.001f),
            max((maxY - minY) * 0.5f, 0.001f),
            max((maxZ - minZ) * 0.5f, 0.001f),
        ),
    )
    val model = MeshModel(
        positions = positions,
        triangleIndices = indices,
        normals = normals,
        uv0 = uvs0,
        uv1 = uvs1,
        colors = colors,
    )
    return MeshResource.createWithMeshModel(model, bounds, "galaxy_v2_gpu_billboard_haze_mesh")
}

private fun Vec3.toMetersVector3(): Vector3 = Vector3(x * GALAXY_STAGE_SCALE, y * GALAXY_STAGE_SCALE, z * GALAXY_STAGE_SCALE)
private fun Vec3.toRawVector3(): Vector3 = Vector3(x, y, z)
private fun toUByte(value: Float): Byte = (value.coerceIn(0f, 1f) * 255f).toInt().toByte()
