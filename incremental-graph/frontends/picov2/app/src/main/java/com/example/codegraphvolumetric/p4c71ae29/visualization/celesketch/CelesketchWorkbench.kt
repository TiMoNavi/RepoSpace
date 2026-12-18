package com.example.codegraphvolumetric.p4c71ae29.visualization.celesketch

import android.graphics.Bitmap
import com.pico.spatial.core.ecs.Component
import com.pico.spatial.core.ecs.Entity
import com.pico.spatial.core.ecs.LookAtComponent
import com.pico.spatial.core.ecs.ModelEntity
import com.pico.spatial.core.ecs.TransformComponent
import com.pico.spatial.core.ecs.resource.BlendingMode
import com.pico.spatial.core.ecs.resource.MaterialCullingMode
import com.pico.spatial.core.ecs.resource.MeshResource
import com.pico.spatial.core.ecs.resource.TextureResource
import com.pico.spatial.core.ecs.resource.UnlitMaterial
import com.pico.spatial.core.math.Color4
import com.pico.spatial.core.math.EulerAngles
import com.pico.spatial.core.math.Vector3
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Spatial MR Tabletop Workbench + Dark-Fog Void atmosphere.
 * Adapted cleanly from PicoBlocks MR art assets (工作台对象 + 暗雾虚空) for Celesketch.
 * All static grid segments are batched into 3 meshes (instead of 250+ entities) so frame cost
 * stays well under 1ms with zero ANR risk.
 */
class CelesketchWorkbenchVisuals(
    private val parent: Entity,
    val radiusMeters: Float = 0.27f,
    val tabletopY: Float = -0.115f,
    val showTabletopBase: Boolean = true,
) {
    private val bitmaps = mutableListOf<Bitmap>()
    private var boundaryRipple: Entity? = null
    private var rippleMaterial: UnlitMaterial? = null
    private var voidBackdrop: Entity? = null
    // Keep the soft feathered sphere cleanly inside the 1.1m (1600dp) Volumetric bounds so it never clips into a square.
    private val voidFogScale: Float
        get() = (radiusMeters * 2.10f).coerceIn(0.68f, 1.04f)

    fun build(): Entity {
        val workbenchRoot = Entity().apply {
            setName("celesketch_workbench_root")
            components[TransformComponent::class.java]?.setPosition(Vector3(0f, tabletopY, 0f))
        }
        parent.addChild(workbenchRoot)

        val unitPlane = MeshResource.createPlane(1f, 1f)
        buildDarkFogVoid(workbenchRoot, unitPlane)

        // Keep the tabletop base visuals in a toggleable child group (hidden by default, not removed)
        val baseGroup = Entity().apply {
            setName("workbench_tabletop_base_group")
            components.set(TransformComponent())
            enabled = showTabletopBase
        }
        workbenchRoot.addChild(baseGroup)
        buildTabletopMistAndRipple(baseGroup, unitPlane)
        buildBatchedRadialTechGrid(baseGroup)
        buildSubtleRimGlow(baseGroup)

        workbenchRoot.components.set(WorkbenchPulseComponent(this))
        return workbenchRoot
    }

    /**
     * Exact original PicoBlocks VoidFogTexture (0x03080F, 1 - exp(-3.7 * z^7), 384x384)
     * rendered as a symmetric 1:1 viewer-facing dark-fog sphere at 2x radius behind the 3D hologram.
     */
    private fun buildDarkFogVoid(root: Entity, unitPlane: MeshResource) {
        val fogTex = createVoidFogTexture()
        val domeMat = UnlitMaterial.create(BlendingMode.TRANSPARENT).apply {
            setCullingMode(MaterialCullingMode.NONE)
            setBaseColorTexture(fogTex)
            setBaseColor(Color4(0.55f, 0.62f, 0.75f, 1f))
            setOpacity(0.99f)
            setDepthWrite(false)
            setApplyToneMapping(false)
        }

        val backdrop = ModelEntity(unitPlane, domeMat).apply {
            setName("celesketch_void_fog_backdrop")
            components[TransformComponent::class.java]?.apply {
                setPosition(Vector3(0f, -tabletopY, -0.18f))
                setScaleVector(Vector3(voidFogScale, voidFogScale, 1f))
            }
            components.set(LookAtComponent().apply { setViewerAsTarget() })
        }
        voidBackdrop = backdrop
        root.addChild(backdrop)

        // Tabletop charcoal base well (also hidden when showTabletopBase == false)
        val floorFogMat = UnlitMaterial.create(BlendingMode.TRANSPARENT).apply {
            setCullingMode(MaterialCullingMode.NONE)
            setBaseColorTexture(createCharcoalMaskTexture())
            setBaseColor(Color4(0.5f, 0.55f, 0.65f, 1f))
            setOpacity(0.92f)
            setDepthWrite(false)
            setApplyToneMapping(false)
        }
        val floorFog = ModelEntity(unitPlane, floorFogMat).apply {
            setName("tabletop_dark_well")
            enabled = showTabletopBase
            components[TransformComponent::class.java]?.apply {
                setPosition(Vector3(0f, -0.0055f, 0f))
                setScaleVector(Vector3(radiusMeters * 3.4f, radiusMeters * 3.4f, 1f))
                eulerAngles = EulerAngles(-90f, 0f, 0f)
            }
        }
        root.addChild(floorFog)
    }

    /** Circular feathered mist surface and animated expanding boundary ripple (from TabletopEffects). */
    private fun buildTabletopMistAndRipple(root: Entity, unitPlane: MeshResource) {
        val mistMat = UnlitMaterial.create(BlendingMode.TRANSPARENT).apply {
            setBaseColor(Color4(0.28f, 0.44f, 0.62f, 1f))
            setBaseColorTexture(createMistTexture())
            setOpacity(0.42f)
            setDepthWrite(false)
            setCullingMode(MaterialCullingMode.NONE)
            setApplyToneMapping(false)
        }
        val mist = ModelEntity(unitPlane, mistMat).apply {
            setName("tabletop_mist")
            components[TransformComponent::class.java]?.apply {
                setPosition(Vector3(0f, -0.0035f, 0f))
                setScaleVector(Vector3(radiusMeters * 2.10f, radiusMeters * 2.10f, 1f))
                eulerAngles = EulerAngles(-90f, 0f, 0f)
            }
        }
        root.addChild(mist)

        val rMat = UnlitMaterial.create(BlendingMode.ADD).apply {
            setBaseColor(Color4(0.55f, 0.90f, 1.0f, 1f))
            setBaseColorTexture(createRippleTexture())
            setOpacity(0.28f)
            setDepthWrite(false)
            setCullingMode(MaterialCullingMode.NONE)
            setApplyToneMapping(false)
        }
        rippleMaterial = rMat
        val ripple = ModelEntity(unitPlane, rMat).apply {
            setName("boundary_ripple")
            components[TransformComponent::class.java]?.apply {
                setPosition(Vector3(0f, -0.002f, 0f))
                setScaleVector(Vector3(0.01f, 0.01f, 1f))
                eulerAngles = EulerAngles(-90f, 0f, 0f)
            }
        }
        boundaryRipple = ripple
        root.addChild(ripple)
    }

    /**
     * Batched circular-clipped radial feathered tech grid (only 3 entities total for 90fps).
     * Vertex colors bake the radial fade so grid chords dissolve softly into the circular rim.
     */
    private fun buildBatchedRadialTechGrid(root: Entity) {
        val gridR = radiusMeters * 0.90f
        val step = gridR / 6.5f
        val halfSteps = 6

        val minorBuilder = MeshBuilder(colored = true)
        val majorBuilder = MeshBuilder(colored = true)
        val crossBuilder = MeshBuilder(colored = true)

        for (k in -halfSteps..halfSteps) {
            val offset = k * step
            if (abs(offset) >= gridR * 0.96f) continue
            val halfChord = sqrt(max(0f, gridR * gridR - offset * offset))
            val isMajor = k % 3 == 0
            val builder = if (isMajor) majorBuilder else minorBuilder
            val thickness = if (isMajor) 0.0012f else 0.00075f

            val subCount = 5
            val subLen = (halfChord * 2f) / subCount
            if (subLen < 0.012f) continue

            for (s in 0 until subCount) {
                val centerCoord = -halfChord + subLen * (s + 0.5f)
                val radialDist = sqrt(offset * offset + centerCoord * centerCoord)
                val fade = 1f - smoothStep(gridR * 0.48f, gridR * 1.00f, radialDist)
                if (fade <= 0.05f) continue

                val col = if (isMajor) {
                    Color4(0.84f * fade, 0.94f * fade, 1.0f * fade, fade)
                } else {
                    Color4(0.28f * fade, 0.78f * fade, 1.0f * fade, fade)
                }
                builder.box(subLen * 0.95f, 0.0004f, thickness, P3(centerCoord, -0.001f, offset), col)
                builder.box(thickness, 0.0004f, subLen * 0.95f, P3(offset, -0.0009f, centerCoord), col)
            }
        }

        for (kx in -6..6 step 2) {
            for (kz in -6..6 step 2) {
                val cx = kx * step
                val cz = kz * step
                val r = sqrt(cx * cx + cz * cz)
                if (r > gridR * 0.86f) continue
                val fade = 1f - smoothStep(gridR * 0.44f, gridR * 0.92f, r)
                if (fade <= 0.05f) continue
                val col = Color4(0.95f * fade, 0.99f * fade, 1.0f * fade, fade)
                crossBuilder.box(0.0085f, 0.0006f, 0.0013f, P3(cx, -0.0006f, cz), col)
                crossBuilder.box(0.0013f, 0.0006f, 0.0085f, P3(cx, -0.0006f, cz), col)
            }
        }

        fun addGridLayer(builder: MeshBuilder, name: String, opacity: Float) {
            if (builder.triangleCount == 0) return
            val mat = UnlitMaterial.create(BlendingMode.ADD).apply {
                setBaseColor(Color4(1f, 1f, 1f, 1f))
                setOpacity(opacity)
                setDepthWrite(false)
                setApplyToneMapping(false)
            }
            root.addChild(ModelEntity(builder.build(name), mat).apply { setName(name) })
        }

        addGridLayer(minorBuilder, "workbench_grid_minor", 0.36f)
        addGridLayer(majorBuilder, "workbench_grid_major", 0.54f)
        addGridLayer(crossBuilder, "workbench_grid_cross", 0.82f)
    }

    /** Delicate luminous outer tabletop projector ring + soft halo. */
    private fun buildSubtleRimGlow(root: Entity) {
        val rimCore = MeshBuilder().apply { ringY(P3(0f, -0.0012f, 0f), radiusMeters * 0.95f, 0.0015f, 64) }
        val rimBloom = MeshBuilder().apply { ringY(P3(0f, -0.0012f, 0f), radiusMeters * 0.95f, 0.006f, 64) }
        val coreMat = UnlitMaterial.create(BlendingMode.ADD).apply {
            setBaseColor(Color4(0.45f, 0.88f, 1.0f, 1f))
            setOpacity(0.60f)
            setDepthWrite(false)
            setApplyToneMapping(false)
        }
        val bloomMat = UnlitMaterial.create(BlendingMode.ADD).apply {
            setBaseColor(Color4(0.26f, 0.72f, 1.0f, 1f))
            setOpacity(0.22f)
            setDepthWrite(false)
            setApplyToneMapping(false)
        }
        root.addChild(ModelEntity(rimCore.build("tabletop_rim_core"), coreMat).apply { setName("tabletop_rim_core") })
        root.addChild(ModelEntity(rimBloom.build("tabletop_rim_bloom"), bloomMat).apply { setName("tabletop_rim_bloom") })
    }

    /** Lightweight per-frame animation: zero component allocations. */
    fun update(elapsedSec: Float) {
        val phase = (elapsedSec % PULSE_PERIOD_SEC) / PULSE_PERIOD_SEC
        val pulseRadius = phase * radiusMeters
        val envelope = smoothStep(0.08f, 0.30f, phase) * (1f - smoothStep(0.82f, 1f, phase))
        val diameter = (2f * pulseRadius / RIPPLE_PEAK).coerceAtLeast(0.004f)
        boundaryRipple?.components?.get(TransformComponent::class.java)
            ?.setScaleVector(Vector3(diameter, diameter, 1f))
        rippleMaterial?.setOpacity(0.34f * envelope)

        val breathe = 1f + 0.012f * sin(elapsedSec * 1.4f)
        voidBackdrop?.components?.get(TransformComponent::class.java)?.setScaleVector(
            Vector3(voidFogScale * breathe, voidFogScale * breathe, 1f)
        )
    }

    fun dispose() {
        bitmaps.forEach { if (!it.isRecycled) it.recycle() }
        bitmaps.clear()
    }

    /**
     * Exact original PicoBlocks VoidFogTexture formula (0x03080F, 384x384, 1 - exp(-3.7 * z^7)):
     * pure symmetric spherical optical-depth dark fog with zero hard edges or equatorial chop.
     */
    private fun createVoidFogTexture(): TextureResource = radialTexture(384, 0x03080F) { radius, _, _ ->
        val z = sqrt((1f - radius * radius).coerceAtLeast(0f))
        val z2 = z * z
        val z4 = z2 * z2
        1f - exp(-3.7f * z4 * z2 * z)
    }

    private fun createMistTexture(): TextureResource = radialTexture(128, 0xDCE8F0) { radius, _, _ ->
        val feather = smoothStep(0.38f, 0.98f, radius)
        0.65f * (1f - feather) * (1f - 0.12f * radius)
    }

    private fun createRippleTexture(): TextureResource = radialTexture(128, 0xDCECF7) { radius, x, y ->
        val offset = (radius - RIPPLE_PEAK) / 0.074f
        val variation = 0.78f + 0.22f * (x - 0.45f * y)
        0.56f * exp(-offset * offset) * variation * (1f - smoothStep(0.90f, 0.99f, radius))
    }

    /** Expanded charcoalMask formula for a wider soft dark mist beneath the nebula. */
    private fun createCharcoalMaskTexture(): TextureResource = radialTexture(128, 0x0B0E16) { radius, _, _ ->
        0.74f * (1f - smoothStep(0.38f, 0.99f, radius))
    }

    private fun radialTexture(
        size: Int,
        rgb: Int,
        opacity: (radius: Float, x: Float, y: Float) -> Float,
    ): TextureResource {
        val pixels = IntArray(size * size)
        val center = (size - 1) * 0.5f
        for (y in 0 until size) {
            val dy = (y - center) / center
            for (x in 0 until size) {
                val dx = (x - center) / center
                val radius = sqrt(dx * dx + dy * dy)
                val alpha = (255f * opacity(radius, dx, dy).coerceIn(0f, 1f)).toInt()
                pixels[y * size + x] = (alpha shl 24) or rgb
            }
        }
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        bitmap.setPixels(pixels, 0, size, 0, 0, size, size)
        bitmaps += bitmap
        return TextureResource.create(bitmap)
    }

    private companion object {
        const val PULSE_PERIOD_SEC = 5.2f
        const val RIPPLE_PEAK = 0.76f
    }
}

internal class WorkbenchPulseComponent(
    val visuals: CelesketchWorkbenchVisuals,
) : Component() {
    var elapsed = 0f
    override fun clone(): Component = WorkbenchPulseComponent(visuals).also { it.elapsed = elapsed }
}

private fun smoothStep(edge0: Float, edge1: Float, x: Float): Float {
    if (edge1 <= edge0) return if (x >= edge1) 1f else 0f
    val t = ((x - edge0) / (edge1 - edge0)).coerceIn(0f, 1f)
    return t * t * (3f - 2f * t)
}

