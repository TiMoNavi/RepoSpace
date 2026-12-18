package com.example.codegraphvolumetric.p4c71ae29.visualization.galaxy3d

import android.graphics.Bitmap
import android.util.Log
import com.pico.spatial.core.ecs.Entity
import com.pico.spatial.core.ecs.ModelEntity
import com.pico.spatial.core.ecs.TransformComponent
import com.pico.spatial.core.ecs.resource.BlendingMode
import com.pico.spatial.core.ecs.resource.MaterialCullingMode
import com.pico.spatial.core.ecs.resource.MeshResource
import com.pico.spatial.core.ecs.resource.TextureColorSpace
import com.pico.spatial.core.ecs.resource.TextureCreateOption
import com.pico.spatial.core.ecs.resource.TextureMipmapMode
import com.pico.spatial.core.ecs.resource.TextureResource
import com.pico.spatial.core.ecs.resource.UnlitMaterial
import com.pico.spatial.core.math.Color4
import com.pico.spatial.core.math.Quat
import com.pico.spatial.core.math.Vector3
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.acos
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

private const val GRAVITY_SHELL_TAG = "GravityFieldShells"

internal data class GravityWellSource(
    val dirX: Float,
    val dirY: Float,
    val dirZ: Float,
    val mass: Float,
    val r: Float,
    val g: Float,
    val b: Float,
)

internal data class ShellLayerSpec(
    val name: String,
    val radiusMeters: Float,
    val width: Int,
    val height: Int,
    val gridU: Int,
    val gridV: Int,
    val pullStrength: Float,
    val softening: Float,
    val baseTint: FloatArray,
    val spinSpeedRadPerSec: Float,
    val tiltAxis: Vector3,
    val tiltAngleRad: Float,
    val seed: Int,
)

/**
 * Precomputed equirectangular bitmaps where 2D surface light points are gravitationally
 * pulled, lens-streaked, and density-amplified toward the projected 3D module gravity wells.
 */
internal class PreparedGravityShellBitmaps(
    val specs: List<ShellLayerSpec>,
    val bitmaps: List<Bitmap>,
    val wellCount: Int,
)

internal class GravityShellRig(
    val root: Entity,
    private val shellEntities: List<ModelEntity>,
    private val shellMeshes: List<MeshResource>,
    private val shellMaterials: List<UnlitMaterial>,
    private val shellTextures: List<TextureResource>,
    private val specs: List<ShellLayerSpec>,
) {
    fun setVisible(visible: Boolean) {
        val scale = if (visible) 1f else 0.0001f
        root.components.get<TransformComponent>()?.setScaleVector(Vector3(scale))
    }

    fun updateAnimation(timeSeconds: Float, intensityScale: Float = 1f) {
        val clamped = intensityScale.coerceIn(0.20f, 1.8f)
        shellEntities.forEachIndexed { index, entity ->
            val spec = specs[index]
            val spin = Quat(Vector3.UP, timeSeconds * spec.spinSpeedRadPerSec)
            val tilt = Quat(spec.tiltAxis, spec.tiltAngleRad)
            entity.components.get<TransformComponent>()?.setQuaternion(tilt.times(spin))
            shellMaterials[index].setBaseColor(Color4(clamped, clamped, clamped, 1f))
        }
    }

    fun dispose() {
        shellEntities.forEach {
            it.removeFromParent()
            if (it.valid) it.destroy()
        }
        root.removeFromParent()
        if (root.valid) root.destroy()

        shellMeshes.forEach { if (it.valid) it.close() }
        shellMaterials.forEach { if (it.valid) it.close() }
        shellTextures.forEach { if (it.valid) it.close() }
    }
}

internal object GravityFieldShellBuilder {
    /**
     * Evaluates the 2D spherical gravity-field visual-deception shader off the main thread for Project 3 (Galaxy Nebula).
     * Uses three concentric counter-rotating additive shells (0.80R, 1.00R, 1.20R) with no opaque sphere backdrop
     * so it blends naturally inside the shared Celesketch dark-fog void hemisphere.
     */
    fun prepareBitmapsFromWells(
        wells: List<GravityWellSource>,
        baseRadius: Float = 0.195f,
    ): PreparedGravityShellBitmaps {
        val specs = listOf(
            // Inner shell: warm rose/gold micro-clusters pulled tightly toward heavy galaxy cores
            ShellLayerSpec(
                name = "gravity-shell-inner",
                radiusMeters = baseRadius * 0.80f,
                width = 896,
                height = 448,
                gridU = 76,
                gridV = 38,
                pullStrength = 0.092f,
                softening = 0.036f,
                baseTint = floatArrayOf(1.00f, 0.76f, 0.60f),
                spinSpeedRadPerSec = 0.048f,
                tiltAxis = Vector3(0.22f, 0.95f, -0.21f).normalize(),
                tiltAngleRad = 0.18f,
                seed = 1301,
            ),
            // Mid shell: primary gravity-attracted stardust & tangential lensing streaks
            ShellLayerSpec(
                name = "gravity-shell-mid",
                radiusMeters = baseRadius * 1.01f,
                width = 1024,
                height = 512,
                gridU = 118,
                gridV = 59,
                pullStrength = 0.108f,
                softening = 0.046f,
                baseTint = floatArrayOf(0.50f, 0.86f, 1.00f),
                spinSpeedRadPerSec = -0.032f,
                tiltAxis = Vector3(-0.18f, 0.96f, 0.19f).normalize(),
                tiltAngleRad = -0.14f,
                seed = 2707,
            ),
            // Outer shell: cool deep-space outer stardust replacing ~25% CPU placeholder points
            ShellLayerSpec(
                name = "gravity-shell-outer",
                radiusMeters = baseRadius * 1.22f,
                width = 1024,
                height = 512,
                gridU = 156,
                gridV = 78,
                pullStrength = 0.064f,
                softening = 0.070f,
                baseTint = floatArrayOf(0.56f, 0.66f, 1.00f),
                spinSpeedRadPerSec = 0.019f,
                tiltAxis = Vector3(0.12f, 0.98f, 0.15f).normalize(),
                tiltAngleRad = 0.10f,
                seed = 4909,
            ),
        )
        val bitmaps = specs.map { spec -> bakeShellBitmap(spec, wells) }
        Log.i(
            GRAVITY_SHELL_TAG,
            "baked ${bitmaps.size} gravity-attracted spherical shells against ${wells.size} galaxy gravity wells",
        )
        return PreparedGravityShellBitmaps(specs, bitmaps, wells.size)
    }

    /** Uploads prepared shell bitmaps into Spatial ECS entities on the main thread. */
    fun createRig(prepared: PreparedGravityShellBitmaps): GravityShellRig {
        val root = Entity().apply {
            setName("galaxy_gravity_shells_root")
            components.set(TransformComponent())
        }

        val entities = ArrayList<ModelEntity>(prepared.specs.size)
        val meshes = ArrayList<MeshResource>(prepared.specs.size)
        val materials = ArrayList<UnlitMaterial>(prepared.specs.size)
        val textures = ArrayList<TextureResource>(prepared.specs.size)

        prepared.specs.forEachIndexed { index, spec ->
            val texture = TextureResource.create(
                prepared.bitmaps[index],
                TextureCreateOption().apply {
                    name = spec.name
                    colorSpace = TextureColorSpace.SRGB
                    mipmapMode = TextureMipmapMode.GENERATE_ALL
                },
            )
            val mesh = MeshResource.createSphere(spec.radiusMeters)
            val material = UnlitMaterial.create(BlendingMode.ADD).apply {
                setBaseColorTexture(texture)
                setBaseColor(Color4(1f, 1f, 1f, 1f))
                setCullingMode(MaterialCullingMode.NONE)
                setDepthWrite(false)
                setApplyToneMapping(false)
            }
            val entity = ModelEntity(mesh, material).apply {
                setName(spec.name)
                components.set(
                    TransformComponent()
                        .setQuaternion(Quat(spec.tiltAxis, spec.tiltAngleRad)),
                )
            }
            root.addChild(entity)
            entities += entity
            meshes += mesh
            materials += material
            textures += texture
        }

        return GravityShellRig(
            root = root,
            shellEntities = entities,
            shellMeshes = meshes,
            shellMaterials = materials,
            shellTextures = textures,
            specs = prepared.specs,
        )
    }

    /**
     * Fast tangent-space spherical gravity-field shader:
     * 1. Precomputes sin/cos tables and tangent basis (e_theta, e_phi) to avoid per-pixel inverse trig.
     * 2. Projects 3D module gravity wells onto the local sphere tangent plane to obtain tangential pull (gu, gv).
     * 3. Inverse-advects (u, v) along -(gu, gv) so virtual light points visibly congregate around each gravity well,
     *    and anisotropically elongates pulled stars along the gravity streamline for a clear gravitational-infall look.
     */
    private fun bakeShellBitmap(spec: ShellLayerSpec, wells: List<GravityWellSource>): Bitmap {
        val w = spec.width
        val h = spec.height
        val pixels = IntArray(w * h)
        val twoPi = (PI * 2.0).toFloat()
        val pi = PI.toFloat()
        val wellCount = wells.size
        val wDirX = FloatArray(wellCount) { wells[it].dirX }
        val wDirY = FloatArray(wellCount) { wells[it].dirY }
        val wDirZ = FloatArray(wellCount) { wells[it].dirZ }
        val wMass = FloatArray(wellCount) { wells[it].mass }
        val wR = FloatArray(wellCount) { wells[it].r }
        val wG = FloatArray(wellCount) { wells[it].g }
        val wB = FloatArray(wellCount) { wells[it].b }

        val cosThetaTab = FloatArray(w)
        val sinThetaTab = FloatArray(w)
        for (px in 0 until w) {
            val theta = ((px + 0.5f) / w - 0.5f) * twoPi
            cosThetaTab[px] = cos(theta)
            sinThetaTab[px] = sin(theta)
        }
        val rowLatScale = FloatArray(spec.gridV) { cy ->
            sin(((cy + 0.5f) / spec.gridV) * pi).coerceAtLeast(0.24f)
        }
        val fineGridU = (spec.gridU * 16) / 10
        val fineGridV = (spec.gridV * 16) / 10
        val fineLatScale = FloatArray(fineGridV) { cy ->
            sin(((cy + 0.5f) / fineGridV) * pi).coerceAtLeast(0.24f)
        }

        val soft = spec.softening
        val invHaloDenom = 1f / (soft * 2.8f)

        for (py in 0 until h) {
            val v = (py + 0.5f) / h
            val phi = v * pi
            val sinPhi = sin(phi)
            val cosPhi = cos(phi)
            val poleFade = sinPhi.coerceIn(0f, 1f)
            val invSinPhi = 1f / sinPhi.coerceAtLeast(0.22f)

            for (px in 0 until w) {
                val u = (px + 0.5f) / w
                val cosT = cosThetaTab[px]
                val sinT = sinThetaTab[px]
                val dx = sinPhi * cosT
                val dy = cosPhi
                val dz = sinPhi * sinT

                // Unit tangent vectors on sphere: eTheta (east/+u), ePhi (south/+v)
                val eThetaX = -sinT
                val eThetaZ = cosT
                val ePhiX = cosPhi * cosT
                val ePhiY = -sinPhi
                val ePhiZ = cosPhi * sinT

                var pullTheta = 0f
                var pullPhi = 0f
                var potential = 0f
                var wellR = 0f
                var wellG = 0f
                var wellB = 0f
                var colorWeight = 0f

                for (i in 0 until wellCount) {
                    val wx = wDirX[i]
                    val wy = wDirY[i]
                    val wz = wDirZ[i]
                    val dot = dx * wx + dy * wy + dz * wz
                    val dist2 = max(0f, 2f * (1f - dot))
                    val mass = wMass[i]
                    val kernel = mass / (dist2 + soft)
                    pullTheta += (wx * eThetaX + wz * eThetaZ) * kernel
                    pullPhi += (wx * ePhiX + wy * ePhiY + wz * ePhiZ) * kernel

                    // Rational halo falloff (faster than exp, smooth astrophysical profile)
                    val t = dist2 * invHaloDenom
                    val halo = mass / (1f + t + 0.48f * t * t)
                    potential += halo
                    wellR += wR[i] * halo
                    wellG += wG[i] * halo
                    wellB += wB[i] * halo
                    colorWeight += halo
                }

                val du = (pullTheta * spec.pullStrength * invSinPhi / twoPi).coerceIn(-0.18f, 0.18f)
                val dv = (pullPhi * spec.pullStrength / pi).coerceIn(-0.14f, 0.14f)
                var wu = u - du
                wu -= floor(wu)
                val wv = (v - dv).coerceIn(0.002f, 0.998f)

                val pullMag = sqrt(pullTheta * pullTheta + pullPhi * pullPhi)
                val flowX = if (pullMag > 1e-4f) pullTheta / pullMag else 1f
                val flowY = if (pullMag > 1e-4f) pullPhi / pullMag else 0f
                val streak = (pullMag * spec.pullStrength * 3.4f).coerceIn(0f, 1.45f)
                val normPot = (potential * 0.48f).coerceIn(0f, 1.65f)

                val tintR: Float
                val tintG: Float
                val tintB: Float
                if (colorWeight > 1e-4f) {
                    val blend = (normPot * 0.76f).coerceIn(0f, 0.88f)
                    val invW = 1f / colorWeight
                    tintR = spec.baseTint[0] * (1f - blend) + (wellR * invW) * blend
                    tintG = spec.baseTint[1] * (1f - blend) + (wellG * invW) * blend
                    tintB = spec.baseTint[2] * (1f - blend) + (wellB * invW) * blend
                } else {
                    tintR = spec.baseTint[0]
                    tintG = spec.baseTint[1]
                    tintB = spec.baseTint[2]
                }

                val starPrimary = sampleWarpedStarGrid(
                    wu = wu,
                    wv = wv,
                    gridU = spec.gridU,
                    gridV = spec.gridV,
                    latScaleTable = rowLatScale,
                    potential = normPot,
                    flowX = flowX,
                    flowY = flowY,
                    streak = streak,
                    seed = spec.seed,
                )
                val starFine = if (normPot > 0.18f) {
                    var wu2 = wu + 0.37f
                    if (wu2 >= 1f) wu2 -= 1f
                    sampleWarpedStarGrid(
                        wu = wu2,
                        wv = wv,
                        gridU = fineGridU,
                        gridV = fineGridV,
                        latScaleTable = fineLatScale,
                        potential = normPot * 1.25f,
                        flowX = flowX,
                        flowY = flowY,
                        streak = streak * 0.75f,
                        seed = spec.seed + 911,
                    ) * min(1f, normPot * 0.9f)
                } else {
                    0f
                }

                // Subtle gravity-lensing filament glow (kept low so crisp gravity-pulled star points stand out)
                val arcWave = 0.50f + 0.50f * sin(wu * twoPi * 16f + wv * pi * 10f)
                val nebulaGlow = (normPot * normPot * 0.085f * arcWave).coerceAtMost(0.18f)

                val energy = ((starPrimary * 1.85f + starFine * 1.45f) * (0.35f + 0.65f * poleFade) + nebulaGlow)
                    .coerceIn(0f, 1.45f)

                val coreWhiten = ((energy - 0.52f) * 0.78f).coerceIn(0f, 0.62f)
                val outR = ((tintR * (1f - coreWhiten) + coreWhiten) * energy).coerceIn(0f, 1f)
                val outG = ((tintG * (1f - coreWhiten) + coreWhiten) * energy).coerceIn(0f, 1f)
                val outB = ((tintB * (1f - coreWhiten) + coreWhiten) * energy).coerceIn(0f, 1f)

                val ir = (outR * 255f).toInt().coerceIn(0, 255)
                val ig = (outG * 255f).toInt().coerceIn(0, 255)
                val ib = (outB * 255f).toInt().coerceIn(0, 255)
                pixels[py * w + px] = (0xFF shl 24) or (ir shl 16) or (ig shl 8) or ib
            }
        }

        return Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).apply {
            setPixels(pixels, 0, w, 0, 0, w, h)
        }
    }

    private fun sampleWarpedStarGrid(
        wu: Float,
        wv: Float,
        gridU: Int,
        gridV: Int,
        latScaleTable: FloatArray,
        potential: Float,
        flowX: Float,
        flowY: Float,
        streak: Float,
        seed: Int,
    ): Float {
        val gx = wu * gridU
        val gy = wv * gridV
        val baseCellX = gx.toInt().coerceIn(0, gridU - 1)
        val baseCellY = gy.toInt().coerceIn(0, gridV - 1)
        val fx = gx - baseCellX
        val fy = gy - baseCellY

        // Sparse in deep voids, richly clustered inside gravitational wells
        val densityThreshold = (0.13f + potential * 0.52f).coerceIn(0.11f, 0.88f)
        val alongScale = 1f / (1f + streak)
        var accum = 0f

        for (oy in -1..1) {
            val cy = baseCellY + oy
            if (cy < 0 || cy >= gridV) continue
            val latScale = latScaleTable[cy]
            for (ox in -1..1) {
                var cx = baseCellX + ox
                if (cx < 0) cx += gridU else if (cx >= gridU) cx -= gridU
                val h0 = cellHash(cx, cy, seed)
                if (h0 > densityThreshold) continue

                val jx = 0.16f + 0.68f * cellHash(cx, cy, seed + 101)
                val jy = 0.16f + 0.68f * cellHash(cx, cy, seed + 211)
                val starSizeRank = cellHash(cx, cy, seed + 307)

                val metricDx = ((ox + jx) - fx) * latScale
                val metricDy = (oy + jy) - fy
                // Crisp pinpoint star core + elongated gravitational-infall streak tail
                val along = (metricDx * flowX + metricDy * flowY) * alongScale
                val perp = -metricDx * flowY + metricDy * flowX
                val dist2 = along * along + perp * perp

                val radius = 0.052f + 0.068f * starSizeRank + min(0.035f, potential * 0.022f)
                val r2 = radius * radius
                if (dist2 < r2 * 6.0f) {
                    val normD2 = dist2 / r2
                    val core = 1f / (1f + normD2 * 5.8f + normD2 * normD2 * 4.5f)
                    val halo = 0.28f / (1f + normD2 * 1.35f)
                    val amp = 0.52f + 0.78f * starSizeRank + potential * 0.48f
                    accum += (core + halo) * amp
                }
            }
        }
        return accum
    }

    private fun createDeepSpaceCavityBitmap(w: Int, h: Int): Bitmap {
        val pixels = IntArray(w * h)
        for (y in 0 until h) {
            val v = (y + 0.5f) / h
            val eq = sin(v * PI.toFloat())
            for (x in 0 until w) {
                // Rich dark cosmic indigo/obsidian interior so additive stars & splats have high contrast
                val r = (5f + 6f * eq).toInt().coerceIn(0, 255)
                val g = (8f + 9f * eq).toInt().coerceIn(0, 255)
                val b = (18f + 18f * eq).toInt().coerceIn(0, 255)
                pixels[y * w + x] = (0xFF shl 24) or (r shl 16) or (g shl 8) or b
            }
        }
        return Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).apply {
            setPixels(pixels, 0, w, 0, 0, w, h)
        }
    }

    private fun cellHash(cx: Int, cy: Int, seed: Int): Float {
        var n = cx * 374761393 + cy * 668265263 + seed * 1442695041
        n = (n xor (n ushr 13)) * 1274126177
        n = n xor (n ushr 16)
        return ((n.toLong() and 0xffffffffL).toFloat() / 4294967296f)
    }
}
