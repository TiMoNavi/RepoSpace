package com.example.codegraphvolumetric.p4c71ae29.visualization.celesketch

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import com.example.codegraphvolumetric.p4c71ae29.visualization.celesketch.Vec3 as GraphVec3
import com.pico.spatial.core.container.SpatialViewContent
import com.pico.spatial.core.ecs.AccessibilityComponent
import com.pico.spatial.core.ecs.CollisionComponent
import com.pico.spatial.core.ecs.DirectionalLightComponent
import com.pico.spatial.core.ecs.Entity
import com.pico.spatial.core.ecs.EntityQueryCondition
import com.pico.spatial.core.ecs.HoverEffectComponent
import com.pico.spatial.core.ecs.InteractableComponent
import com.pico.spatial.core.ecs.LookAtComponent
import com.pico.spatial.core.ecs.ModelComponent
import com.pico.spatial.core.ecs.ModelEntity
import com.pico.spatial.core.ecs.resource.PhysicsMaterialResource
import com.pico.spatial.core.ecs.SceneUpdateContext
import com.pico.spatial.core.ecs.System as SpatialSystem
import com.pico.spatial.core.ecs.TransformComponent
import com.pico.spatial.core.ecs.resource.BlendingMode
import com.pico.spatial.core.ecs.resource.Material
import com.pico.spatial.core.ecs.resource.MeshModel
import com.pico.spatial.core.ecs.resource.MeshResource
import com.pico.spatial.core.ecs.resource.MaterialCullingMode
import com.pico.spatial.core.ecs.BoundingBox
import com.pico.spatial.core.ecs.resource.MeshIndexSizeType
import com.pico.spatial.core.ecs.resource.MeshVertexAttribute
import com.pico.spatial.core.ecs.resource.MeshVertexAttributeType
import com.pico.spatial.core.ecs.resource.PrimitiveType
import com.pico.spatial.core.ecs.resource.RawMesh
import com.pico.spatial.core.ecs.resource.RawMeshDescriptorBuilder
import com.pico.spatial.core.ecs.resource.RawMeshStreamAttribute
import com.pico.spatial.core.ecs.resource.RawMeshStreamLayout
import com.pico.spatial.core.ecs.resource.ShapeResource
import com.pico.spatial.core.ecs.resource.PhysicallyBasedMaterial
import com.pico.spatial.core.ecs.resource.TextureResource
import com.pico.spatial.core.ecs.resource.UnlitMaterial
import com.pico.spatial.core.math.Color4
import com.pico.spatial.core.math.EulerAngles
import com.pico.spatial.core.math.Vector3
import java.util.IdentityHashMap
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.random.Random

/**
 * Native Kotlin/ECS rendition of the source Three.js scene. Geometry is procedural on both
 * platforms. The SDK does not expose WebGPU TSL or screen-space Bloom at runtime, so emissive
 * meshes and additive, alpha-textured halos provide the closest public native rendering path.
 */
enum class SceneTransition { INITIAL, DRILL_IN, DRILL_OUT, SYNC_PULSE }

fun buildSpatialScene(
    content: SpatialViewContent,
    scene: RenderScene,
    transition: SceneTransition = SceneTransition.INITIAL,
    initialYawDeg: Float = DEFAULT_YAW_DEG,
    initialPitchDeg: Float = DEFAULT_PITCH_DEG,
    initialZoomFactor: Float = 1f,
    onTap: (String) -> Unit,
): RenderedSpatialScene {
    SpatialAnimationRegistry.acquire()
    val root = Entity().apply { setName("celesketch_workbench_host") }
    val stage = Entity().apply { setName("graph_stage") }
    val yawPivot = Entity().apply { setName("graph_yaw_pivot") }
    root.addChild(stage)
    stage.addChild(yawPivot)

    val resources = SpatialSceneResources()
    addLights(root)
    val workbench = CelesketchWorkbenchVisuals(
        root,
        radiusMeters = WORKBENCH_RADIUS_METERS,
        tabletopY = WORKBENCH_TABLETOP_Y,
    )
    workbench.build()
    addOrbitHitTarget(root, tabletopY = WORKBENCH_TABLETOP_Y, radiusMeters = WORKBENCH_RADIUS_METERS)
    content.addEntity(root)

    val controller = RenderedSpatialScene(
        root = root,
        stage = stage,
        yawPivot = yawPivot,
        initialYawDeg = initialYawDeg,
        initialPitchDeg = initialPitchDeg,
        initialZoomFactor = initialZoomFactor,
        onTap = onTap,
        resources = resources,
        workbench = workbench,
        content = content,
    )
    controller.switchWorld(scene.world, scene, transition)
    return controller
}

private fun attachEnterTransition(
    stage: Entity,
    yawPivot: Entity,
    targetScale: Float,
    targetYawDeg: Float,
    targetPitchDeg: Float,
    transition: SceneTransition,
) {
    val (fromScale, fromY, fromYawOffset, duration) = when (transition) {
        SceneTransition.INITIAL -> Quad(targetScale * 0.84f, STAGE_REST_Y - 0.015f, -10f, 0.34f)
        SceneTransition.DRILL_IN -> Quad(targetScale * 0.22f, STAGE_REST_Y - 0.032f, -20f, 0.38f)
        SceneTransition.DRILL_OUT -> Quad(targetScale * 1.55f, STAGE_REST_Y + 0.035f, 16f, 0.34f)
        SceneTransition.SYNC_PULSE -> Quad(targetScale * 0.94f, STAGE_REST_Y - 0.004f, 0f, 0.22f)
    }
    stage.components[TransformComponent::class.java]?.apply {
        setScaleVector(Vector3(fromScale))
        setPosition(Vector3(0f, fromY, 0f))
        eulerAngles = EulerAngles(targetPitchDeg, 0f, 0f)
    }
    yawPivot.components[TransformComponent::class.java]?.eulerAngles = EulerAngles(0f, targetYawDeg + fromYawOffset, 0f)
    stage.components.set(
        StageTransitionComponent(
            yawPivot = yawPivot,
            fromScale = fromScale,
            toScale = targetScale,
            fromY = fromY,
            toY = STAGE_REST_Y,
            fromYawDeg = targetYawDeg + fromYawOffset,
            toYawDeg = targetYawDeg,
            durationSec = duration,
        )
    )
}

private data class Quad(val a: Float, val b: Float, val c: Float, val d: Float)

private fun addOrbitHitTarget(root: Entity, tabletopY: Float, radiusMeters: Float) {
    val hit = Entity().apply {
        setName(WORKBENCH_ORBIT_TARGET)
        components[TransformComponent::class.java]?.setPosition(Vector3(0f, tabletopY + 0.015f, 0f))
        components.set(InteractableComponent())
        components.set(
            CollisionComponent(
                listOf(ShapeResource.createBox(Vector3(radiusMeters * 2.1f, 0.04f, radiusMeters * 2.1f))),
                PhysicsMaterialResource(),
            )
        )
    }
    root.addChild(hit)
}

internal const val WORKBENCH_ORBIT_TARGET = "workbench_orbit_surface"
internal const val WORKBENCH_RADIUS_METERS = 0.27f
internal const val WORKBENCH_TABLETOP_Y = -0.115f
private const val STAGE_REST_Y = WORKBENCH_TABLETOP_Y + 0.025f

private fun computeGraphFit(scene: RenderScene): Pair<Vector3, Float> {
    val b = scene.bounds
    val cx = (b.min.x + b.max.x) * .5f
    val cz = (b.min.z + b.max.z) * .5f
    val spanX = max((b.max.x - b.min.x) * .5f + 0.95f, 1.5f)
    val spanY = max((b.max.y - b.min.y) + 1.0f, 1.6f)
    val spanZ = max((b.max.z - b.min.z) * .5f + 0.95f, 1.5f)
    val scale = minOf(0.235f / spanX, 0.21f / spanY, 0.235f / spanZ).coerceIn(0.026f, 0.068f)
    return Vector3(-cx, -b.min.y, -cz) to scale
}

internal const val DEFAULT_YAW_DEG = 0.0f
internal const val DEFAULT_PITCH_DEG = 0.0f

private class WorldSlot(
    val graph: Entity,
    val baseScale: Float,
    val components: Map<String, Entity>,
    val labels: Map<String, Entity>,
    val targets: IdentityHashMap<Entity, String>,
)

/**
 * Persistent tabletop workbench controller.
 * Keeps the circular tech grid, Dark-Fog Void hemisphere, lights, and resource cache alive
 * across recursive drill-down and live Windows syncs, preloading sub-worlds for instant switching.
 */
class RenderedSpatialScene internal constructor(
    val root: Entity,
    private val stage: Entity,
    private val yawPivot: Entity,
    initialYawDeg: Float,
    initialPitchDeg: Float,
    initialZoomFactor: Float,
    private val onTap: (String) -> Unit,
    private val resources: SpatialSceneResources,
    private val workbench: CelesketchWorkbenchVisuals,
    private val content: SpatialViewContent,
) {
    private var disposed = false
    private var activeWorldKey: String? = null
    private var activeSlot: WorldSlot? = null
    private var focusedComponentId: String? = null
    private val cachedWorlds = HashMap<String?, WorldSlot>()
    var yawDeg = initialYawDeg
        private set
    var pitchDeg = initialPitchDeg
        private set
    var zoomFactor = initialZoomFactor
        private set

    private val currentBaseScale: Float get() = activeSlot?.baseScale ?: 0.045f

    /** Pre-builds a world's 3D graph subtree once (hidden) so drilling into it takes <1ms. */
    fun preloadWorld(worldId: String?, scene: RenderScene) {
        if (disposed || cachedWorlds.containsKey(worldId)) return
        val slot = buildWorldSlot(scene)
        slot.graph.enabled = false
        yawPivot.addChild(slot.graph)
        cachedWorlds[worldId] = slot
    }

    /** Instantaneously switches the active world (reusing preloaded entities) with smooth transition animation. */
    fun switchWorld(worldId: String?, scene: RenderScene, transition: SceneTransition) {
        if (disposed) return
        setFocusedComponent(null)
        activeSlot?.graph?.enabled = false
        val slot = cachedWorlds.getOrPut(worldId) {
            buildWorldSlot(scene).also { yawPivot.addChild(it.graph) }
        }
        slot.graph.enabled = true
        activeWorldKey = worldId
        activeSlot = slot
        attachEnterTransition(stage, yawPivot, slot.baseScale * zoomFactor, yawDeg, pitchDeg, transition)
    }

    /** Replaces all cached worlds on a live Windows server update without touching the workbench or dark-fog void. */
    fun replaceDocument(activeWorld: String?, activeScene: RenderScene, transition: SceneTransition = SceneTransition.SYNC_PULSE) {
        if (disposed) return
        setFocusedComponent(null)
        cachedWorlds.values.forEach { slot ->
            slot.graph.enabled = false
            slot.graph.destroy()
        }
        cachedWorlds.clear()
        activeSlot = null
        switchWorld(activeWorld, activeScene, transition)
    }

    private fun buildWorldSlot(scene: RenderScene): WorldSlot {
        val graph = Entity().apply { setName("graph_world_" + safeName(scene.world ?: "root")) }
        val targets = IdentityHashMap<Entity, String>()
        val components = LinkedHashMap<String, Entity>()
        val labels = LinkedHashMap<String, Entity>()
        scene.components.forEach { component ->
            val node = Entity().apply { setName("node_" + safeName(component.id)) }
            node.components[TransformComponent::class.java]?.setPosition(Vector3(component.x, component.y, component.z))
            node.components.set(AccessibilityComponent(component.name, "Architecture component"))
            node.components.set(InteractableComponent())
            node.components.set(HoverEffectComponent())
            node.components.set(
                CollisionComponent(
                    listOf(ShapeResource.createBox(Vector3(
                        max(component.width, .16f), max(component.height, .16f), max(component.depth, .16f)
                    ))),
                    PhysicsMaterialResource(),
                )
            )
            graph.addChild(node)
            components[component.id] = node
            targets[node] = component.id
            addComponentModel(node, component, resources)
            labels[component.id] = addLabel(graph, component, resources)
        }
        scene.connections.forEach { addConnection(graph, it, resources) }
        val (offset, baseScale) = computeGraphFit(scene)
        graph.components[TransformComponent::class.java]?.setPosition(offset)
        return WorldSlot(graph, baseScale, components, labels, targets)
    }

    fun orbitBy(deltaYawDeg: Float, deltaPitchDeg: Float) {
        if (disposed) return
        yawDeg = (yawDeg + deltaYawDeg) % 360f
        pitchDeg = (pitchDeg + deltaPitchDeg).coerceIn(-12f, 68f)
        stage.components.remove(StageTransitionComponent::class.java)
        yawPivot.components[TransformComponent::class.java]?.eulerAngles = EulerAngles(0f, yawDeg, 0f)
        stage.components[TransformComponent::class.java]?.eulerAngles = EulerAngles(pitchDeg, 0f, 0f)
    }

    fun zoomBy(factor: Float) {
        if (disposed || !factor.isFinite() || factor <= 0f) return
        zoomFactor = (zoomFactor * factor).coerceIn(0.55f, 1.85f)
        stage.components.remove(StageTransitionComponent::class.java)
        stage.components[TransformComponent::class.java]?.setScaleVector(Vector3(currentBaseScale * zoomFactor))
    }

    fun resetView() {
        if (disposed) return
        val fromYaw = yawDeg
        val fromScale = currentBaseScale * zoomFactor
        yawDeg = DEFAULT_YAW_DEG
        pitchDeg = DEFAULT_PITCH_DEG
        zoomFactor = 1f
        stage.components[TransformComponent::class.java]?.eulerAngles = EulerAngles(pitchDeg, 0f, 0f)
        stage.components.set(
            StageTransitionComponent(
                yawPivot = yawPivot,
                fromScale = fromScale,
                toScale = currentBaseScale,
                fromY = STAGE_REST_Y,
                toY = STAGE_REST_Y,
                fromYawDeg = fromYaw,
                toYawDeg = DEFAULT_YAW_DEG,
                durationSec = 0.28f,
            )
        )
    }

    /** Plays a short exit animation before switching worlds (dive-in when drilling down, shrink when backing out). */
    fun animateExit(drillIn: Boolean) {
        if (disposed) return
        val currentScale = currentBaseScale * zoomFactor
        stage.components.set(
            StageTransitionComponent(
                yawPivot = yawPivot,
                fromScale = currentScale,
                toScale = if (drillIn) currentScale * 1.65f else currentScale * 0.25f,
                fromY = STAGE_REST_Y,
                toY = if (drillIn) STAGE_REST_Y + 0.025f else STAGE_REST_Y - 0.025f,
                fromYawDeg = yawDeg,
                toYawDeg = yawDeg + if (drillIn) 12f else -12f,
                durationSec = 0.17f,
            )
        )
    }

    fun idForTarget(target: Entity?): String? {
        val targets = activeSlot?.targets ?: return null
        var current = target
        while (current != null) {
            targets[current]?.let { return it }
            current = current.getParent()
        }
        return null
    }

    fun activateTarget(target: Entity?) {
        idForTarget(target)?.let { id ->
            setFocusedComponent(id)
            onTap(id)
        }
    }

    /** Source-equivalent label visibility. Call with null to clear component focus. */
    fun setFocusedComponent(id: String?) {
        if (focusedComponentId == id) return
        val labels = activeSlot?.labels ?: emptyMap()
        focusedComponentId?.let(labels::get)?.components?.get(TransformComponent::class.java)
            ?.setScaleVector(Vector3.ZERO)
        focusedComponentId = id?.takeIf(labels::containsKey)
        focusedComponentId?.let(labels::get)?.components?.get(TransformComponent::class.java)
            ?.setScaleVector(Vector3(1f))
    }

    fun dispose() {
        if (disposed) return
        disposed = true
        content.removeEntity(root)
        root.destroy()
        cachedWorlds.clear()
        activeSlot = null
        resources.clear()
        workbench.dispose()
        SpatialAnimationRegistry.release()
    }
}

internal class SpatialSceneResources {
    val meshes = HashMap<String, MeshResource>()
    val pbr = HashMap<Long, PhysicallyBasedMaterial>()
    val shells = HashMap<Long, PhysicallyBasedMaterial>()
    val unlit = HashMap<Long, UnlitMaterial>()
    val halos = HashMap<Long, UnlitMaterial>()
    private val emission = HashMap<Triple<Long,Float,Float>, UnlitMaterial>()
    val pipeMaterials = arrayOfNulls<UnlitMaterial>(3)
    val textures = HashMap<Long, TextureResource>()
    val labels = HashMap<String, TextureResource>()
    val screenTextures = HashMap<String, TextureResource>()
    val screenMaterials = HashMap<String, UnlitMaterial>()
    private var voidFog: TextureResource? = null
    private var voidFogBitmap: Bitmap? = null
    val packetMesh: MeshResource by lazy { createPacketMesh() }
    val glitchMesh: MeshResource by lazy { createGlitchMesh() }
    val wispMesh: MeshResource by lazy { MeshBuilder().apply { sphere(P3(0f,0f,0f),.018f,10,7) }.build("wisp") }

    fun clear() {
        meshes.clear(); pbr.clear(); shells.clear(); unlit.clear()
        emission.clear(); halos.clear(); textures.clear(); labels.clear(); screenTextures.clear(); screenMaterials.clear()
        pipeMaterials.fill(null)
        voidFogBitmap?.recycle()
        voidFogBitmap = null
        voidFog = null
    }

    fun voidFogTexture(): TextureResource {
        voidFog?.let { return it }
        val size = 384
        val pixels = IntArray(size * size)
        val center = (size - 1) * .5f
        for (y in 0 until size) {
            val dy = (y - center) / center
            for (x in 0 until size) {
                val dx = (x - center) / center
                val z = sqrt((1f - dx * dx - dy * dy).coerceAtLeast(0f))
                val alpha = (255f * (1f - kotlin.math.exp(-3.7f * z.pow(7)))).toInt().coerceIn(0, 255)
                pixels[y * size + x] = (alpha shl 24) or 0x0003080F
            }
        }
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        bitmap.setPixels(pixels, 0, size, 0, 0, size, size)
        voidFogBitmap = bitmap
        return TextureResource.create(bitmap).also { voidFog = it }
    }

    fun mesh(builder: MeshBuilder, key: String, wire: Boolean = false) =
        meshes.getOrPut(safeName(key) + "_" + builder.triangleCount + "_solid") {
            builder.build(key)
        }

    fun shell(color: Long, strength: Float = .18f) = shells.getOrPut(color xor (strength.toBits().toLong() shl 32)) {
        PhysicallyBasedMaterial.create(BlendingMode.TRANSPARENT).apply {
            // Source tintBody() is a darkened, translucent surface with depthWrite disabled.
            setBaseColor(scaleColor(color4(color), .16f))
            setOpacity((.16f + .48f * strength).coerceIn(.16f, .52f))
            setMetallic(.12f)
            setRoughness(.35f)
            setDepthWrite(false)
            setEmissiveColor(scaleColor(color4(color), .09f))
        }
    }

    fun unlit(color: Long) = unlit.getOrPut(color) {
        UnlitMaterial.create(BlendingMode.ADD).apply {
            setBaseColor(color4(color))
            setOpacity(.88f)
            setDepthWrite(false)
            setApplyToneMapping(false)
        }
    }

    fun glow(color: Long, gain: Float = 2.0f, opacity: Float = .88f) = emission.getOrPut(Triple(color, gain, opacity)) {
        UnlitMaterial.create(BlendingMode.ADD).apply {
            setBaseColor(scaleColor(color4(color), gain))
            setOpacity(opacity)
            setDepthWrite(false)
            setApplyToneMapping(false)
        }
    }

    fun conduit(layer: Int = 0) = pipeMaterials[layer] ?: UnlitMaterial.create(BlendingMode.ADD).apply {
        setBaseColor(Color4(1f, 1f, 1f, 1f))
        // Layer 0: smooth mid plasma tube, Layer 1: bright inner filament, Layer 2: wide soft outer bloom sheath.
        setOpacity(when (layer) { 1 -> .66f; 2 -> .19f; else -> .32f })
        setDepthWrite(false)
        setApplyToneMapping(false)
    }.also { pipeMaterials[layer] = it }

    fun haloMaterial(color: Long, opacity: Float = .58f) = halos.getOrPut(color xor (opacity.toBits().toLong() shl 32)) {
        UnlitMaterial.create(BlendingMode.ADD).apply {
            setCullingMode(MaterialCullingMode.NONE)
            setBaseColor(Color4(1f, 1f, 1f, 1f))
            setOpacity(opacity)
            setDepthWrite(false)
            setApplyToneMapping(false)
            setBaseColorTexture(texture(color))
        }
    }

    fun labelMaterial(label: String) = halos.getOrPut(0x220000000L xor label.hashCode().toLong()) {
        UnlitMaterial.create(BlendingMode.TRANSPARENT).apply {
            setBaseColor(Color4(1f, 1f, 1f, 1f))
            setDepthWrite(false)
            setApplyToneMapping(false)
            setBaseColorTexture(labels.getOrPut(label) { labelTexture(label) })
        }
    }

    fun screenMaterial(type: String, color: Long): UnlitMaterial {
        val key = "$type:$color"
        return screenMaterials.getOrPut(key) {
            UnlitMaterial.create(BlendingMode.TRANSPARENT).apply {
                setBaseColor(Color4(1f, 1f, 1f, 1f))
                setOpacity(.96f)
                setDepthWrite(false)
                setApplyToneMapping(false)
                setBaseColorTexture(screenTextures.getOrPut(key) { screenTexture(type, color) })
            }
        }
    }

    private fun texture(color: Long) = textures.getOrPut(color) { haloTexture(color) }
}

private fun createPacketMesh(): MeshResource {
    // Source armored packet rail stations and cross-braces from SolidPackets.packetGeometry().
    val packet = MeshBuilder().apply {
        val stations=listOf(
            P3(-1.69f,.46f,.60f), P3(-1.35f,.83f,.56f), P3(.36f,.83f,.51f),
            P3(1.05f,.18f,.44f), P3(1.44f,.18f,.40f), P3(2.03f,-.39f,.28f),
            P3(.76f,-.72f,.62f), P3(-1.19f,-.72f,.68f),
        )
        val outline=listOf(0,1,2,3,4,5,6,7,0)
        for(side in listOf(-1f,1f)) {
            outline.zipWithNext().forEach { (a,b) ->
                val start=stations[a].copy(z=stations[a].z*side)
                val end=stations[b].copy(z=stations[b].z*side)
                tube(listOf(start,end),.09f)
            }
            tube(listOf(stations[2].copy(z=side*stations[2].z),stations[6].copy(z=side*stations[6].z)),.075f)
        }
        listOf(1,2,5,6,7).forEach { i ->
            val s=stations[i]
            box(.16f,.16f,s.z*2f,P3(s.x,s.y,0f))
        }
    }
    return packet.build("armored_flow_packet")
}

private fun createGlitchMesh(): MeshResource = MeshBuilder().apply {
    // Source's unarmored packet is seven separated data blocks rather than a single capsule.
    box(1.76f,.18f,.27f,P3(-.62f,.65f,-.46f))
    box(.30f,.18f,.27f,P3(.87f,.65f,-.46f))
    box(2.16f,.18f,.27f,P3(.44f,.21f,.32f))
    box(.38f,.18f,.27f,P3(-1.35f,.21f,.32f))
    box(1.32f,.18f,.27f,P3(-.89f,-.24f,-.20f))
    box(.62f,.18f,.27f,P3(.66f,-.24f,-.20f))
    box(1.40f,.18f,.27f,P3(.12f,-.63f,.53f))
}.build("glitch_flow_packet")

private fun addLights(root: Entity) {
    fun add(name: String, color: Long, strength: Float, angle: EulerAngles) {
        val e = Entity().apply { setName(name) }
        e.components[TransformComponent::class.java]?.eulerAngles = angle
        e.components.set(DirectionalLightComponent(color4(color), strength, false))
        root.addChild(e)
    }
    add("key_cyan", 0xff58e7ffL, 115f, EulerAngles(-.75f, .55f, .15f))
    add("fill_blue", 0xff789affL, 72f, EulerAngles(.35f, -1.05f, -.2f))
    add("rim_warm", 0xffffc37dL, 38f, EulerAngles(-.35f, 2.25f, .3f))
}

private fun addComponentModel(parent: Entity, c: RenderComponent, r: SpatialSceneResources) {
    val body = MeshBuilder()
    val detail = MeshBuilder()
    val edges = MeshBuilder()
    val edgesBloom = MeshBuilder()
    val shape = ComponentShape(body, detail, edges, edgesBloom, c.width, c.depth, c.height, c.color)
    val databases=setOf("sql-database","nosql-database","timeseries-database")
    if (c.type !in setOf("gpu", "client", "desktop-app", "mobile-app") && c.type !in databases) shape.invoke(c.type)

    val visual = Entity().apply { setName("model_" + safeName(c.type)) }
    parent.addChild(visual)

    // Two-tier neon bloom aura (inner bright glow + wide soft atmospheric halo).
    val haloBase = max(c.width, c.height)
    addHalo(parent, r, c.color, Vector3(0f, 0f, 0f), haloBase * 1.55f, opacity = .78f)
    addHalo(parent, r, c.color, Vector3(0f, 0f, -0.04f), haloBase * 2.95f, opacity = .42f)

    if (body.triangleCount > 0) {
        val geometry = r.mesh(body, "body_" + c.type + "_" + c.width + "_" + c.depth + "_" + c.height)
        addModel(visual, geometry, r.shell(c.color, tintStrength(c.type)), "translucent_body")
    }
    if (detail.triangleCount > 0) addModel(visual, r.mesh(detail, "detail_"+c.type),
        r.glow(c.color, if(c.type=="cluster")1.25f else 1.8f, .88f), "emissive_details")
    if (edges.triangleCount > 0) {
        addModel(visual, r.mesh(edges, "edges_"+c.type),
            r.glow(c.color, if(c.type=="cluster")2.2f else 2.8f, .96f), "glowing_edges")
    }
    if (edgesBloom.triangleCount > 0) {
        addModel(visual, r.mesh(edgesBloom, "edges_bloom_"+c.type),
            r.glow(c.color, 1.35f, .24f), "glowing_edges_bloom")
    }
    if (c.type in setOf("client", "desktop-app", "mobile-app")) {
        visual.components[TransformComponent::class.java]?.eulerAngles = EulerAngles(0f, 22.7f, 0f)
        addDeviceCasing(visual, c, r)
        addScreenFace(visual, c, r)
        if (c.type == "client") addClientMeter(visual, c, r)
        if (c.type == "desktop-app") addDesktopMeter(visual, c, r)
    }
    if (c.type in setOf("cdn", "cluster", "compute", "algorithm")) {
        visual.components.set(MotionComponent(MotionComponent.SPIN_Y, when(c.type) {
            "cdn" -> 6.0f
            "cluster" -> 6.5f
            "algorithm" -> 18.0f
            else -> 10.0f
        }, 1.0f, c.id.hashCode()*.013f, Vector3.ZERO, tilt=if(c.type=="cdn") 10.3f else 0f))
    }
    if (c.type in databases) addDatabaseAssembly(visual,c,r)
    if (c.type == "gpu") addGpuAssembly(visual, c, r)
    if (c.type == "queue") addQueuePackets(visual, c, r)
    if (c.type == "cache") addCachePulse(visual, c, r)
    if (c.type == "payments") addPaymentCoins(visual, c, r)
    if (c.type == "cache") visual.components[TransformComponent::class.java]?.eulerAngles=EulerAngles(0f, 27.5f, 0f)
}

private fun tintStrength(type:String)=when(type) {
    "client","desktop-app" -> .07f
    "mobile-app" -> .18f
    "sql-database","nosql-database","timeseries-database","warehouse","cold-storage" -> .12f
    "cache" -> .13f
    "queue" -> .20f
    "gpu" -> .24f
    "payments" -> .10f
    "cluster" -> .14f
    "server","asset-service","page-service","registry" -> .20f
    "storage" -> .095f
    "iot" -> .11f
    "compute","function" -> .18f
    else -> .18f
}

private fun addScreenFace(parent: Entity, c: RenderComponent, r: SpatialSceneResources) {
    fun pose(name: String, x: Float, y: Float, z: Float, rotation: EulerAngles): Entity = Entity().apply {
        setName(name)
        components[TransformComponent::class.java]?.apply {
            setPosition(Vector3(x,y,z)); eulerAngles=rotation
        }
        parent.addChild(this)
    }
    fun addFace(target: Entity, face: String, width: Float, height: Float, x: Float, y: Float, z: Float) {
        val key = "ui_${face}_${width}_${height}"
        val mesh = r.meshes.getOrPut(key) { MeshResource.createPlane(width, height) }
        val screen = ModelEntity(mesh, r.screenMaterial(face, c.color)).apply { setName("screen_$face") }
        screen.components[TransformComponent::class.java]?.apply {
            setPosition(Vector3(x, y, z))
        }
        target.addChild(screen)
    }
    when (c.type) {
        "client" -> {
            val screen=pose("browser_pose",0f,c.height*.04f,0f,EulerAngles(-7f,0f,0f))
            addFace(screen,"client",c.width*.89f,c.height*.54f,0f,0f,c.depth*.0205f)
        }
        "desktop-app" -> {
            val monitor=pose("monitor_pose",0f,c.height*(.398f*.89f-.5f),-c.depth*.265f*.89f,EulerAngles(-12.6f,0f,0f))
            addFace(monitor,"desktop-app",c.width*.794f*.89f,c.height*.498f*.89f,0f,0f,c.depth*.0235f*.89f)
            val keyboard=pose("keyboard_pose",0f,c.height*(.085f*.89f-.5f),c.depth*.035f*.89f,EulerAngles(-90f,0f,0f))
            addFace(keyboard,"keyboard",c.width*.8f*.89f,c.depth*.49f*.89f,0f,0f,c.depth*.035f*.89f)
        }
        else -> {
            val phone=pose("phone_pose",0f,c.height*.01f,0f,EulerAngles(-9.2f,0f,-2f))
            addFace(phone,"mobile-app",c.width*.392f,c.height*.8f,0f,0f,c.depth*.039f)
        }
    }
}

private fun addDeviceCasing(parent: Entity, c: RenderComponent, r: SpatialSceneResources) {
    fun shellPose(name:String,width:Float,height:Float,depth:Float,radiusX:Float,radiusY:Float,
                  x:Float,y:Float,z:Float,rotation:EulerAngles=EulerAngles(0f,0f,0f)) {
        val body=MeshBuilder().apply { extrudedOctagon(width,height,depth,radiusX,radiusY) }
        val edges=MeshBuilder().apply { extrudedOctagonEdges(width,height,depth,radiusX,radiusY,.0075f) }
        val bloom=MeshBuilder().apply { extrudedOctagonEdges(width,height,depth,radiusX,radiusY,.019f) }
        val entity=Entity().apply { setName(name) }
        val dimensions="${width}_${height}_${depth}_${radiusX}_${radiusY}"
        addModel(entity,r.mesh(body,"casing_body_${name}_$dimensions"),r.shell(c.color, tintStrength(c.type)),"translucent_device_shell")
        addModel(entity,r.mesh(edges,"casing_edges_${name}_$dimensions"),r.glow(c.color,2.6f,.96f),"device_shell_edges")
        addModel(entity,r.mesh(bloom,"casing_bloom_${name}_$dimensions"),r.glow(c.color,1.3f,.22f),"device_shell_bloom")
        entity.components[TransformComponent::class.java]?.apply {
            setPosition(Vector3(x,y,z));eulerAngles=rotation
        }
        parent.addChild(entity)
    }
    when(c.type) {
        "client" -> shellPose("browser_shell",c.width*.91f,c.height*.56f,c.depth*.038f,
            c.width*.028f,c.height*.028f,0f,c.height*.04f,0f,EulerAngles(-7f,0f,0f))
        "desktop-app" -> {
            shellPose("monitor_shell",c.width*.85f*.89f,c.height*.575f*.89f,c.depth*.044f,
                c.width*.029f*.89f,c.height*.029f*.89f,0f,c.height*(.398f*.89f-.5f),-c.depth*.265f*.89f,EulerAngles(-12.6f,0f,0f))
            shellPose("keyboard_shell",c.width*.85f*.89f,c.height*.067f*.89f,c.depth*.55f*.89f,
                c.width*.036f*.89f,c.height*.036f*.89f,0f,c.height*(.085f*.89f-.5f),c.depth*.035f*.89f,EulerAngles(-90f,0f,0f))
        }
        "mobile-app" -> shellPose("phone_shell",c.width*.425f,c.height*.843f,c.depth*.075f,
            c.width*.055f,c.height*.055f,0f,c.height*.01f,0f,EulerAngles(-9.2f,0f,-2f))
    }
}

private fun addClientMeter(parent:Entity,c:RenderComponent,r:SpatialSceneResources) {
    val pose=Entity().apply { setName("browser_pose") }
    pose.components[TransformComponent::class.java]?.apply {
        setPosition(Vector3(0f,c.height*.04f,0f));eulerAngles=EulerAngles(-7f,0f,0f)
    }
    val width=c.width*.89f
    val phase=c.id.hashCode()*.013f
    val initial=.5f-.45f*cos(phase)
    val mesh=MeshResource.createPlane(width,c.height*.011f)
    val bar=ModelEntity(mesh,r.glow(c.color,.75f)).apply { setName("browser_loading_bar") }
    bar.components[TransformComponent::class.java]?.apply {
        setPosition(Vector3(-width*.5f+width*.5f*initial,c.height*.126f,c.depth*.022f))
        setScaleVector(Vector3(initial,1f,1f))
    }
    bar.components.set(MotionComponent(MotionComponent.CLIENT_METER,.75f,width*.5f,phase,
        Vector3(-width*.5f,c.height*.126f,c.depth*.022f),scale=width))
    pose.addChild(bar);parent.addChild(pose)
}

private fun addDesktopMeter(parent:Entity,c:RenderComponent,r:SpatialSceneResources) {
    val monitor=Entity().apply { setName("monitor_meter_pose") }
    monitor.components[TransformComponent::class.java]?.apply {
        setPosition(Vector3(0f,c.height*(.398f*.89f-.5f),-c.depth*.265f*.89f));eulerAngles=EulerAngles(-12.6f,0f,0f)
    }
    val width=c.width*.546f*.89f
    val mesh=MeshResource.createPlane(width,c.height*.016f*.89f)
    val bar=ModelEntity(mesh,r.glow(c.color,.8f)).apply { setName("monitor_activity_meter") }
    val initial=.53f+.39f*sin(c.id.hashCode()*.013f)
    bar.components[TransformComponent::class.java]?.apply {
        setPosition(Vector3(-c.width*.205f*.89f+c.width*.273f*.89f*initial,-c.height*.195f*.89f,c.depth*.025f*.89f))
        setScaleVector(Vector3(initial,1f,1f))
    }
    bar.components.set(MotionComponent(MotionComponent.DESKTOP_METER,.73f,c.width*.273f*.89f,
        c.id.hashCode()*.013f,Vector3(-c.width*.205f*.89f,-c.height*.195f*.89f,c.depth*.025f*.89f),scale=width))
    monitor.addChild(bar);parent.addChild(monitor)
}

private fun addQueuePackets(parent: Entity, c: RenderComponent, r: SpatialSceneResources) {
    val length=c.width*.95f
    val radius=min(c.depth*.3f,c.height*.32f)
    val cy=c.height*.42f-.5f*c.height
    val mesh=r.meshes.getOrPut("queue_octahedron") {
        MeshBuilder().apply { octahedron(P3(0f,0f,0f),1f,Color4(1f,1f,1f,1f)) }.build("queue_octahedron")
    }
    repeat(4) { i ->
        val color=if(i%2==0)0xffe8e8e8L else c.color
        val packet=ModelEntity(mesh,r.glow(color,if(i%2==0).7f else 1.1f,.78f)).apply { setName("queue_orb_$i") }
        packet.components[TransformComponent::class.java]?.apply {
            setScaleVector(Vector3(radius*.24f))
            setPosition(Vector3((i.toFloat()/4f-.5f)*length*.85f,cy,0f))
        }
        packet.components.set(MotionComponent(MotionComponent.QUEUE,1f,radius*.24f,i*.25f,
            Vector3(0f,cy,0f),points=listOf(GraphVec3(-length*.425f,cy,0f),GraphVec3(length*.425f,cy,0f)),scale=radius*.24f))
        parent.addChild(packet)
    }
}

private fun addDatabaseAssembly(parent:Entity,c:RenderComponent,r:SpatialSceneResources) {
    val hex=c.type=="nosql-database"
    val sides=if(hex)6 else 32
    val layers=if(hex||c.type=="timeseries-database")4 else 3
    val radius=min(c.width,c.depth)*.4f
    val pitch=c.height*.86f/layers
    for(i in 0 until layers) {
        val layer=Entity().apply { setName("database_layer_$i") }
        val body=MeshBuilder().apply {
            cylinder(P3(0f,0f,0f),radius,pitch*.83f,sides)
        }
        val edgeRings=MeshBuilder().apply {
            ringY(P3(0f,-pitch*.415f,0f),radius,.008f,sides)
            ringY(P3(0f,pitch*.415f,0f),radius,.008f,sides)
            if(hex) cylinderEdges(P3(0f,0f,0f),radius,pitch*.83f,sides,.0075f)
        }
        val bloomRings=MeshBuilder().apply {
            ringY(P3(0f,-pitch*.415f,0f),radius,.021f,sides)
            ringY(P3(0f,pitch*.415f,0f),radius,.021f,sides)
            if(hex) cylinderEdges(P3(0f,0f,0f),radius,pitch*.83f,sides,.019f)
        }
        layer.addChild(ModelEntity(r.mesh(body,"database_body_${c.type}_${i}_${radius}_${pitch}_${sides}"),r.shell(c.color, .08f)))
        layer.addChild(ModelEntity(r.mesh(edgeRings,"database_edges_${c.type}_${i}_${radius}_${pitch}_${sides}"),r.glow(c.color,2.6f,.96f)))
        layer.addChild(ModelEntity(r.mesh(bloomRings,"database_bloom_${c.type}_${i}_${radius}_${pitch}_${sides}"),r.glow(c.color,1.35f,.24f)))
        if(!hex) for(sector in 0..2) {
            val mark=Entity().apply { setName("database_sector_$sector") }
            val bar=MeshBuilder().apply {
                box(radius*.14f,pitch*.09f,radius*.016f,P3(0f,0f,radius))
            }
            mark.addChild(ModelEntity(r.mesh(bar,"database_mark_${radius}_$pitch"),r.glow(c.color,2.0f,.9f)))
            mark.addChild(ModelEntity(r.mesh(MeshBuilder().apply {
                box(radius*.06f,pitch*.09f,radius*.016f,P3(radius*.14f,0f,radius*.986f))
            },"database_mark_rail_${radius}_$pitch"),r.glow(0xfff2f2f2L,1.8f,.9f)))
            mark.components[TransformComponent::class.java]?.eulerAngles=EulerAngles(0f,sector*120f,0f)
            layer.addChild(mark)
        }
        val initialYaw=i*22.5f
        layer.components[TransformComponent::class.java]?.apply {
            setPosition(Vector3(0f,-c.height*.43f+(i+.5f)*pitch,0f))
            eulerAngles=EulerAngles(0f,initialYaw,0f)
        }
        val direction=if(i%2==0)1f else -1f
        layer.components.set(MotionComponent(MotionComponent.SPIN_Y,direction*if(hex)8f else 11.5f,initialYaw,
            0f,Vector3(0f,-c.height*.43f+(i+.5f)*pitch,0f)))
        parent.addChild(layer)
    }
}

private fun addCachePulse(parent: Entity, c: RenderComponent, r: SpatialSceneResources) {
    // Match Cache.tsx's six face buttons with their phase-shifted depth pulse.
    for (face in 0..1) for (i in -1..1) {
        val index=face*3+i+1
        val x=i*c.width*.20f
        val z=if(face==0)c.depth*.245f else -c.depth*.245f
        val mesh=MeshBuilder().apply { box(c.width*.075f,c.height*.036f,c.depth*.10f,P3(0f,0f,0f)) }
        val button=ModelEntity(r.mesh(mesh,"cache_button"),r.glow(c.color,1.9f,.92f)).apply { setName("cache_button_$index") }
        button.components[TransformComponent::class.java]?.setPosition(Vector3(x,-c.height*.15f,z))
        button.components.set(MotionComponent(MotionComponent.CACHE_BUTTON,.95f,c.depth*.04f,-index*PI.toFloat()/3f,
            Vector3(x,-c.height*.15f,z)))
        parent.addChild(button)
    }
    val lightning=MeshBuilder().apply {
        val points=listOf(P3(.03f,.26f,0f),P3(-.17f,-.035f,0f),P3(-.027f,-.035f,0f),
            P3(-.055f,-.26f,0f),P3(.17f,.067f,0f),P3(.037f,.067f,0f))
        val center=P3(0f,0f,0f)
        for(i in points.indices) triangle(center,points[i],points[(i+1)%points.size])
        tube(points+points.first(),.010f)
    }
    val lightningBloom=MeshBuilder().apply {
        val points=listOf(P3(.03f,.26f,0f),P3(-.17f,-.035f,0f),P3(-.027f,-.035f,0f),
            P3(-.055f,-.26f,0f),P3(.17f,.067f,0f),P3(.037f,.067f,0f))
        tube(points+points.first(),.026f)
    }
    val emblem=Entity().apply { setName("cache_lightning") }
    emblem.addChild(ModelEntity(r.mesh(lightning,"cache_bolt"),r.glow(0xfffff2c6L,2.4f,.96f)))
    emblem.addChild(ModelEntity(r.mesh(lightningBloom,"cache_bolt_bloom"),r.glow(c.color,1.5f,.32f)))
    emblem.components[TransformComponent::class.java]?.setPosition(Vector3(0f,c.height*.20f,-c.depth*.018f))
    emblem.components.set(MotionComponent(MotionComponent.SPIN_Y,18f,0f,c.id.hashCode()*.013f,Vector3(0f,c.height*.20f,-c.depth*.018f)))
    parent.addChild(emblem)
}

private fun addPaymentCoins(parent: Entity, c: RenderComponent, r: SpatialSceneResources) {
    val size=min(c.width,c.depth)
    val coinRadius=c.height*.061f
    val orbitA=.49f*size
    val orbitB=.37f*size
    val y=(.08f+(.12f+.42f+.06f+.2f)*.5f-.5f)*c.height
    val coinMesh=MeshBuilder().apply { cylinder(P3(0f,0f,0f),coinRadius,coinRadius*.28f,12) }
    val coinEdges=MeshBuilder().apply {
        ringZ(P3(0f,0f,coinRadius*.15f),coinRadius*.85f,.005f,12)
        ringZ(P3(0f,0f,-coinRadius*.15f),coinRadius*.85f,.005f,12)
        box(coinRadius*.43f,coinRadius*.43f,.005f,P3(0f,0f,coinRadius*.17f))
    }
    val mesh=r.mesh(coinMesh,"payments_coin")
    val details=r.mesh(coinEdges,"payments_coin_glyph")
    repeat(3) { i ->
        val phase=i*2f*PI.toFloat()/3f
        val coin=Entity().apply { setName("orbiting_coin_$i") }
        val body=ModelEntity(mesh,r.shell(c.color, .18f)).apply { setName("coin_body") }
        body.components[TransformComponent::class.java]?.eulerAngles=EulerAngles(90f,0f,0f)
        coin.addChild(body)
        val glyph=ModelEntity(details,r.glow(c.color,2.2f,.94f)).apply { setName("coin_glyph") }
        glyph.components[TransformComponent::class.java]?.eulerAngles=EulerAngles(0f,0f,45f)
        coin.addChild(glyph)
        coin.components.set(MotionComponent(MotionComponent.ORBIT,2f*PI.toFloat()/16f,orbitA,phase,
            Vector3(0f,y,0f),scale=orbitB))
        parent.addChild(coin)
    }
}

private fun addGpuAssembly(parent: Entity, c: RenderComponent, r: SpatialSceneResources) {
    val w=c.width;val d=c.depth;val h=c.height
    val boardW=w*.86f;val boardD=d*.58f;val boardH=h*.38f
    fun box(name:String,width:Float,height:Float,depth:Float,x:Float,y:Float,z:Float) {
        val b=MeshBuilder().apply { box(width,height,depth,P3(0f,0f,0f)) }
        val e=MeshBuilder().apply { boxEdges(width,height,depth,P3(0f,0f,0f),.0075f) }
        val bl=MeshBuilder().apply { boxEdges(width,height,depth,P3(0f,0f,0f),.019f) }
        val entity=Entity().apply { setName(name) }
        entity.addChild(ModelEntity(r.mesh(b,"gpu_body_$name"),r.shell(c.color, .12f)))
        entity.addChild(ModelEntity(r.mesh(e,"gpu_edge_$name"),r.glow(c.color,2.6f,.96f)))
        entity.addChild(ModelEntity(r.mesh(bl,"gpu_bloom_$name"),r.glow(c.color,1.35f,.24f)))
        entity.components[TransformComponent::class.java]?.setPosition(Vector3(x,y,z))
        parent.addChild(entity)
    }
    val boardBottom=-h*.22f
    box("gpu_board",boardW,boardH,boardD,0f,boardBottom+boardH*.5f,0f)
    val fanY=boardBottom+boardH+.018f
    for(side in listOf(-1f,1f)) {
        val x=side*boardW*.24f
        val radius=boardD*.39f
        val housing=MeshBuilder().apply {
            ringY(P3(0f,0f,0f),radius*.82f,.009f,36)
            ringY(P3(0f,0f,0f),radius*.96f,.007f,36)
        }
        val housingBloom=MeshBuilder().apply {
            ringY(P3(0f,0f,0f),radius*.88f,.022f,36)
        }
        val fan=Entity().apply { setName("gpu_fan_$side") }
        fan.addChild(ModelEntity(r.mesh(housing,"gpu_fan_ring"),r.glow(c.color,2.6f,.96f)))
        fan.addChild(ModelEntity(r.mesh(housingBloom,"gpu_fan_ring_bloom"),r.glow(c.color,1.4f,.28f)))
        val blades=MeshBuilder().apply {
            cylinder(P3(0f,0f,0f),radius*.18f,.016f,16)
            for(i in 0..6) {
                val a=i*2f*PI.toFloat()/7f
                val cx=cos(a)*radius*.48f;val cz=sin(a)*radius*.48f
                box(radius*.50f,.007f,radius*.11f,P3(cx,.006f,cz))
            }
        }
        fan.addChild(ModelEntity(r.mesh(blades,"gpu_fan_blades"),r.glow(c.color,1.8f,.90f)))
        fan.components[TransformComponent::class.java]?.setPosition(Vector3(x,fanY,0f))
        fan.components.set(MotionComponent(MotionComponent.SPIN_Y,side*45f,0f,0f,Vector3(x,fanY,0f)))
        parent.addChild(fan)
    }
    val strip=MeshBuilder().apply { box(boardW*.8f,.028f,.008f,P3(0f,0f,0f)) }
    val stripEntity=Entity().apply { setName("gpu_status_strip") }
    stripEntity.addChild(ModelEntity(r.mesh(strip,"gpu_status_strip"),r.glow(c.color,2.8f,.96f)))
    stripEntity.components[TransformComponent::class.java]?.setPosition(Vector3(0f,boardBottom+boardH*.5f,boardD*.5f+.006f))
    parent.addChild(stripEntity)
}

private class ComponentShape(
    val body: MeshBuilder,
    val detail: MeshBuilder,
    val edges: MeshBuilder,
    val bloom: MeshBuilder,
    val w: Float,
    val d: Float,
    val h: Float,
    val color: Long,
) {
    fun box(builder: MeshBuilder=body, x:Float=w*.78f, y:Float=h*.68f, z:Float=d*.72f,
            cx:Float=0f, cy:Float=0f, cz:Float=0f, edged:Boolean=builder===body) {
        builder.box(x,y,z,P3(cx,cy,cz))
        if(edged) {
            val r = max(.0075f,min(x,min(y,z))*.012f)
            edges.boxEdges(x,y,z,P3(cx,cy,cz),r)
            bloom.boxEdges(x,y,z,P3(cx,cy,cz),r*2.4f)
        }
    }
    fun cylinder(radius:Float,height:Float,cx:Float=0f,cy:Float=0f,cz:Float=0f,sides:Int=24,edged:Boolean=true,builder:MeshBuilder=body,rotation:Float=0f) {
        builder.cylinder(P3(cx,cy,cz),radius,height,sides,rotation)
        if(edged) {
            val r = max(.0075f,radius*.018f)
            edges.ringY(P3(cx,cy-height*.5f,cz),radius,r,sides)
            edges.ringY(P3(cx,cy+height*.5f,cz),radius,r,sides)
            bloom.ringY(P3(cx,cy-height*.5f,cz),radius,r*2.4f,sides)
            bloom.ringY(P3(cx,cy+height*.5f,cz),radius,r*2.4f,sides)
            if(sides<=8) {
                edges.cylinderEdges(P3(cx,cy,cz),radius,height,sides,r,rotation)
                bloom.cylinderEdges(P3(cx,cy,cz),radius,height,sides,r*2.4f,rotation)
            }
        }
    }
    fun line(a:P3,b:P3,radius:Float=.008f,target:MeshBuilder=detail)=target.tube(listOf(a,b),radius)
}

/** Silhouettes below follow the source models.tsx family rather than a universal placeholder box. */
private operator fun ComponentShape.invoke(type:String) {
    val f=d*.5f
    when(type) {
        "view" -> {
            box(x=w*.94f,y=h*.72f,z=d*.14f,cy=0f)
            box(detail,w*.18f,h*.44f,d*.025f,cx=-w*.31f,cy=-h*.05f,cz=d*.065f,edged=false)
            box(detail,w*.57f,h*.44f,d*.025f,cx=w*.12f,cy=-h*.05f,cz=d*.065f,edged=false)
            box(detail,w*.64f,h*.035f,d*.012f,cx=w*.03f,cy=h*.24f,cz=d*.086f,edged=false)
            for(i in 0..2) line(P3(-w*.18f,-h*.09f+i*h*.10f,d*.086f),P3(w*(.18f-i*.04f),-h*.09f+i*h*.10f,d*.086f),.003f)
        }
        "client" -> {
            // WebClient is a thin browser shell. Its interface is the CanvasTexture above.
            box(x=w*.91f,y=h*.56f,z=d*.038f,cy=h*.04f,cz=-d*.019f)
        }
        "desktop-app" -> {
            // The source pairs a tilted monitor with a keyboard lying in the XZ plane.
            box(x=w*.85f,y=h*.575f,z=d*.044f,cy=-h*.102f,cz=-d*.265f)
            box(x=w*.85f,y=h*.067f,z=d*.55f,cy=-h*.415f,cz=d*.035f)
        }
        "mobile-app" -> {
            box(x=w*.425f,y=h*.843f,z=d*.075f,cy=h*.01f,cz=0f)
            cylinder(.043f,.025f,cx=-w*.136f,cy=h*.34f,cz=-d*.047f,sides=24,edged=false,builder=detail)
        }
        "cluster" -> {
            val span=min(w,min(d,h));val a=span*.27f;val nodeR=span*.12f;val nodeH=span*.13f
            // Source ClusterShell is lifted by (h-span)/2. These are its coordinates
            // after moving the shared model origin to the component centre.
            val lowY=-span*.28f;val highY=span*.22f;val outer=a*1.25f
            val p=listOf(P3(-a,lowY,-a),P3(a,lowY,-a),P3(-a,lowY,a),P3(a,lowY,a),
                P3(0f,highY,-outer),P3(outer,highY,0f),P3(0f,highY,outer),P3(-outer,highY,0f))
            val pairs=listOf(0 to 1,1 to 3,3 to 2,2 to 0,4 to 5,5 to 6,6 to 7,7 to 4,0 to 4,1 to 4,1 to 5,3 to 5,3 to 6,2 to 6,2 to 7,0 to 7)
            fun nodePort(from:Int,to:Int):P3 {
                val a0=p[from];val b0=p[to]
                val direction=kotlin.math.atan2(b0.x-a0.x,b0.z-a0.z)
                val step=PI.toFloat()/3f
                val angle=kotlin.math.round((direction-step/2f)/step)*step+step/2f
                return P3(a0.x+nodeR*sin(angle),a0.y+if(b0.y<a0.y)-nodeH/2f else nodeH/2f,a0.z+nodeR*cos(angle))
            }
            pairs.forEach{(a0,b0)->
                edges.tube(listOf(nodePort(a0,b0),nodePort(b0,a0)),max(.007f,span*.008f))
                bloom.tube(listOf(nodePort(a0,b0),nodePort(b0,a0)),max(.017f,span*.019f))
            }
            p.forEachIndexed{i,v->
                // With the builder's +X start vertex, PI/3 matches Three's +Z
                // start vertex after the source Y rotation of PI/6.
                cylinder(nodeR,nodeH,v.x,v.y,v.z,6,rotation=PI.toFloat()/3f)
                detail.diskY(P3(v.x,v.y+nodeH/2f+span*.002f,v.z),nodeR*.38f,6,PI.toFloat()/6f)
            }
        }
        "cdn" -> {
            val radius=min(w,min(d,h))*.40f
            body.sphere(P3(0f,0f,0f),radius,24,16)
            for(lat in -2..2) {
                val phi=lat*PI.toFloat()/6f
                val pts=(0..36).map{j->val a=j*2f*PI.toFloat()/36f;P3(radius*cos(phi)*cos(a),radius*sin(phi),radius*cos(phi)*sin(a))}
                edges.tube(pts,max(.0055f,radius*.012f))
                bloom.tube(pts,max(.014f,radius*.028f))
            }
            for(lon in 0..5) {
                val theta=lon*2f*PI.toFloat()/6f
                val pts=(0..28).map{j->val phi=-PI.toFloat()/2+j*PI.toFloat()/28f;P3(radius*1.005f*cos(phi)*cos(theta),radius*1.005f*sin(phi),radius*1.005f*cos(phi)*sin(theta))}
                edges.tube(pts,max(.0055f,radius*.012f))
                bloom.tube(pts,max(.014f,radius*.028f))
            }
            val continents=listOf(
                listOf(-166f to 65f,-141f to 70f,-121f to 69f,-96f to 75f,-76f to 70f,-57f to 54f,-78f to 44f,-81f to 26f,-98f to 18f,-83f to 9f,-110f to 23f,-125f to 44f,-135f to 56f),
                listOf(-80f to 11f,-65f to 12f,-48f to 2f,-35f to -7f,-47f to -25f,-55f to -35f,-70f to -55f,-75f to -35f,-72f to -18f,-81f to -5f),
                listOf(-73f to 81f,-29f to 83f,-19f to 75f,-43f to 60f,-55f to 64f),
                listOf(-17f to 16f,-10f to 31f,7f to 37f,33f to 31f,43f to 12f,51f to 11f,40f to -9f,34f to -24f,20f to -35f,13f to -20f,8f to 3f,-5f to 5f),
                listOf(-10f to 36f,-9f to 44f,1f to 47f,9f to 55f,5f to 60f,22f to 71f,34f to 69f,29f to 58f,50f to 69f,95f to 77f,123f to 72f,178f to 66f,164f to 54f,143f to 48f,128f to 38f,119f to 24f,106f to 16f,103f to 4f,93f to 20f,78f to 8f,70f to 24f,56f to 26f,47f to 13f,34f to 30f,27f to 40f,15f to 37f,8f to 44f),
                listOf(113f to -22f,122f to -16f,136f to -13f,142f to -10f,153f to -25f,149f to -38f,132f to -32f,115f to -35f),
            )
            for(coast in continents) {
                val points=coast.map { (lon,lat)->
                    val phi=lat*PI.toFloat()/180f;val theta=lon*PI.toFloat()/180f
                    P3(radius*1.010f*cos(phi)*cos(theta),radius*1.010f*sin(phi),radius*1.010f*cos(phi)*sin(theta))
                }
                edges.tube(points+points.first(),max(.0075f,radius*.018f))
                bloom.tube(points+points.first(),max(.017f,radius*.036f))
            }
        }
        "gpu" -> {
            box(x=w*.86f,y=h*.70f,z=d*.18f)
            box(detail,w*.76f,h*.05f,d*.028f,cy=h*.37f,edged=false)
            for(x in listOf(-w*.22f,w*.22f)) {
                val r=min(d,h)*.21f
                cylinder(r,d*.08f,x,0f,d*.05f,32)
                edges.ringZ(P3(x,0f,d*.095f),r,max(.002f,r*.025f),32)
                edges.ringZ(P3(x,0f,d*.096f),r*.60f,max(.0015f,r*.02f),20)
                for(i in 0..3) {val a=i*PI.toFloat()/2f;line(P3(x+cos(a)*r*.14f,sin(a)*r*.14f,d*.105f),P3(x+cos(a+.42f)*r*.78f,sin(a+.42f)*r*.78f,d*.105f),r*.027f)}
            }
            for(i in 0..7){val x=-w*.38f+i*w*.108f;line(P3(x,-h*.39f,d*.1f),P3(x,-h*.32f,d*.1f),.0035f)}
        }
        "sql-database","nosql-database","timeseries-database","warehouse","cold-storage" -> {
            val hex=type=="nosql-database";val radius=min(w,d)*.4f;val layers=if(hex||type=="timeseries-database")4 else 3
            val pitch=h*.86f/layers
            for(i in 0 until layers) {
                val cy=-h*.43f+(i+.5f)*pitch
                cylinder(radius,pitch*.83f,cy=cy,sides=if(hex)6 else 32)
                cylinder(radius*1.006f,max(.006f,pitch*.073f),cy=cy+pitch*.29f,sides=if(hex)6 else 32,edged=false,builder=detail)
                if(type=="warehouse")for(j in 0..5)line(P3(-radius*.72f,cy-pitch*.22f+j*pitch*.08f,radius*.54f),P3(radius*.72f,cy-pitch*.22f+j*pitch*.08f,radius*.54f),.003f)
            }
            if(type=="cold-storage") {
                body.triangle(P3(-radius,-h*.02f,0f),P3(0f,h*.48f,0f),P3(radius,-h*.02f,0f))
                line(P3(-radius,-h*.02f,.03f),P3(0f,h*.48f,.03f),.006f);line(P3(0f,h*.48f,.03f),P3(radius,-h*.02f,.03f),.006f)
            }
        }
        "cache" -> {
            box(x=w*.74f,y=h*.22f,z=d*.50f,cy=-h*.12f)
        }
        "module" -> {
            box(x=w*.74f,y=h*.68f,z=d*.38f,cy=h*.05f)
            box(x=w*.52f,y=h*.32f,z=d*.05f,cy=h*.07f,cz=d*.22f)
            for(x in listOf(-.24f,-.08f,.08f,.24f)) {
                box(detail,w*.054f,h*.23f,d*.09f,cx=x*w,cy=-h*.30f,cz=d*.115f,edged=false)
            }
            box(detail,w*.48f,h*.035f,d*.025f,cy=h*.24f,cz=d*.205f,edged=false)
        }
        "code-dependency" -> {
            val radius=min(w,d)*.282f
            for(side in listOf(-1f,1f)) {
                val pts=(0..32).map { i -> val a=i*2f*PI.toFloat()/32f; P3(cos(a)*radius,side*.16f*h+sin(a)*radius,0f) }
                edges.tube(pts,.012f)
            }
            edges.tube(listOf(P3(-radius*.65f,-h*.06f,0f),P3(-radius*.42f,h*.06f,0f),P3(0f,h*.13f,0f),P3(radius*.42f,-h*.06f,0f),P3(radius*.65f,h*.06f,0f)),.009f)
        }
        "algorithm" -> {
            body.octahedron(P3(0f,h*.22f,0f),min(w,min(d,h))*.20f,color4(color,.32f))
            edges.tube(listOf(P3(0f,h*.08f,0f),P3(0f,-h*.02f,0f),P3(-w*.27f,-h*.02f,0f),P3(-w*.27f,-h*.25f,0f)),.006f)
            edges.tube(listOf(P3(0f,-h*.02f,0f),P3(w*.27f,-h*.02f,0f),P3(w*.27f,-h*.25f,0f)),.006f)
            box(x=w*.20f,y=h*.13f,z=d*.20f,cx=-w*.27f,cy=-h*.31f)
            box(x=w*.20f,y=h*.13f,z=d*.20f,cx=w*.27f,cy=-h*.31f)
        }
        "handler" -> {
            box(x=w*.53f,y=h*.13f,z=d*.36f,cx=w*.12f,cy=-h*.35f)
            box(x=w*.11f,y=h*.72f,z=d*.36f,cx=-w*.34f)
            box(x=w*.11f,y=h*.72f,z=d*.36f,cx=w*.34f)
            box(detail,w*.025f,h*.45f,d*.006f,cx=w*.36f,cz=d*.19f,edged=false)
            body.octahedron(P3(-w*.26f,0f,d*.25f),min(w,h)*.115f,color4(color,.42f))
            line(P3(-w*.18f,-h*.18f,d*.25f),P3(w*.15f,-h*.18f,d*.25f),.004f)
        }
        "file-system" -> {
            box(x=w*.88f,y=h*.53f,z=d*.045f,cy=-h*.24f,cz=-d*.07f)
            box(x=w*.34f,y=h*.14f,z=d*.05f,cx=-w*.23f,cy=h*.035f,cz=-d*.07f)
            box(x=w*.67f,y=h*.12f,z=d*.09f,cy=-h*.19f,cz=d*.05f)
            box(detail,w*.48f,h*.40f,d*.018f,cx=w*.04f,cy=h*.055f,cz=d*.105f,edged=false)
            for(i in 0..1) box(detail,w*(if(i==0).28f else .19f),h*.025f,d*.009f,cx=-w*.13f,cy=h*(.14f-i*.12f),cz=d*.118f,edged=false)
            box(x=w*.88f,y=h*.37f,z=d*.035f,cy=-h*.29f,cz=d*.085f)
        }
        "queue" -> {
            val len=w*.88f;val radius=min(d,h)*.31f;val cy=h*.02f
            // Translucent cyan cylinder shell along X axis
            body.tube(listOf(P3(-len*.5f,cy,0f),P3(len*.5f,cy,0f)),radius)
            for(i in 0..3){
                val a=PI.toFloat()/4+i*PI.toFloat()/2
                val rail=listOf(P3(-len*.5f,cy+sin(a)*radius,cos(a)*radius),P3(len*.5f,cy+sin(a)*radius,cos(a)*radius))
                edges.tube(rail,.0085f); bloom.tube(rail,.020f)
            }
            edges.ringX(P3(-len*.5f,cy,0f),radius,.010f,28); bloom.ringX(P3(-len*.5f,cy,0f),radius,.024f,28)
            edges.ringX(P3(len*.5f,cy,0f),radius,.010f,28); bloom.ringX(P3(len*.5f,cy,0f),radius,.024f,28)
        }
        "payments" -> {
            val bw=w*.76f;box(x=bw,y=.09f,z=d*.56f,cy=-h*.35f)
            val backRoof=listOf(P3(-bw*.52f,h*.23f,-d*.28f),P3(0f,h*.49f,-d*.28f),P3(bw*.52f,h*.23f,-d*.28f))
            val frontRoof=listOf(P3(-bw*.52f,h*.23f,d*.28f),P3(0f,h*.49f,d*.28f),P3(bw*.52f,h*.23f,d*.28f))
            body.triangle(backRoof[0],backRoof[1],backRoof[2])
            body.triangle(frontRoof[0],frontRoof[2],frontRoof[1])
            edges.tube(backRoof+backRoof.first(),.0085f); bloom.tube(backRoof+backRoof.first(),.021f)
            edges.tube(frontRoof+frontRoof.first(),.0085f); bloom.tube(frontRoof+frontRoof.first(),.021f)
            for(i in 0..2) {
                edges.tube(listOf(backRoof[i],frontRoof[i]),.008f)
                bloom.tube(listOf(backRoof[i],frontRoof[i]),.019f)
            }
            for(x in listOf(-bw*.32f,-bw*.11f,bw*.11f,bw*.32f)) {
                cylinder(.036f,h*.48f,x,cy=-h*.02f,sides=12)
                edges.tube(listOf(P3(x,-h*.26f,0f),P3(x,h*.22f,0f)),.008f)
                bloom.tube(listOf(P3(x,-h*.26f,0f),P3(x,h*.22f,0f)),.020f)
            }
        }
        "server","asset-service","page-service","registry" -> {
            box(x=w*.62f,y=h*.78f,z=d*.48f)
            for(i in 0..2){val cy=-h*.26f+i*h*.25f;box(x=w*.54f,y=h*.17f,z=d*.035f,cy=cy,cz=d*.25f);line(P3(-w*.22f,cy,d*.278f),P3(w*.16f,cy,d*.278f),.004f);for(j in 0..2)detail.sphere(P3(w*(.21f+j*.045f),cy,d*.279f),.012f,8,5,color4(color))}
            for(i in 0..7){val x=-w*.24f+i*w*.068f;line(P3(x,-h*.39f,d*.245f),P3(x,-h*.34f,d*.245f),.0025f)}
        }
        "compute" -> {
            val radius=min(w,d)*.34f
            for(i in 0..1){edges.tube((0..72).map{j->val a=j*2f*PI.toFloat()/72f;P3(radius*cos(a),radius*sin(a)*(if(i==0)1f else .72f),radius*sin(a)*(if(i==0).18f else -.18f))},.012f)}
            detail.sphere(P3(0f,0f,0f),.08f,12,8,color4(color))
        }
        "function" -> {
            cylinder(min(w,d)*.30f,h*.58f,sides=6)
            val radius=min(w,d)*.18f;edges.ringY(P3(0f,0f,0f),radius,.009f,6)
            for(i in 0..5){val a=i*PI.toFloat()/3f;detail.sphere(P3(cos(a)*radius,0f,sin(a)*radius),.027f,8,5,color4(color))}
            line(P3(-.05f,h*.12f,.2f),P3(.01f,h*.12f,.2f),.011f);line(P3(.01f,h*.12f,.2f),P3(-.025f,-h*.02f,.2f),.011f);line(P3(-.025f,-h*.02f,.2f),P3(.04f,-h*.02f,.2f),.011f)
        }
        "gateway","load-balancer" -> {
            box(x=w*.66f,y=h*.11f,z=d*.52f,cy=h*.34f);box(x=w*.66f,y=h*.11f,z=d*.52f,cy=-h*.34f)
            line(P3(-w*.26f,h*.22f,0f),P3(-w*.26f,-h*.22f,0f),.012f);line(P3(w*.26f,h*.22f,0f),P3(w*.26f,-h*.22f,0f),.012f)
            detail.sphere(P3(0f,0f,d*.3f),.06f,12,8,color4(color))
            for(i in -1..1)line(P3(i*w*.12f,h*.02f,d*.32f),P3(i*w*.12f,h*.17f,d*.32f),.006f)
        }
        "storage" -> {
            cylinder(min(w,d)*.37f,h*.5f,cy=-h*.10f,sides=28)
            body.triangle(P3(-w*.34f,h*.16f,-d*.2f),P3(0f,h*.47f,-d*.2f),P3(w*.34f,h*.16f,-d*.2f))
            body.triangle(P3(-w*.34f,h*.16f,d*.2f),P3(w*.34f,h*.16f,d*.2f),P3(0f,h*.47f,d*.2f))
        }
        "auth" -> {
            box(x=w*.55f,y=h*.44f,z=d*.22f,cy=-h*.16f)
            val radius=min(w,d)*.22f;edges.tube((0..24).map{i->val a=PI.toFloat()*i/24f;P3(cos(a)*radius,h*.08f+sin(a)*radius,d*.03f)},.013f)
            detail.sphere(P3(0f,-h*.16f,d*.14f),.035f,10,6,color4(color));line(P3(0f,-h*.18f,d*.15f),P3(0f,-h*.28f,d*.15f),.007f)
        }
        "firewall" -> {
            val radius=min(w,d)*.36f;val p=listOf(P3(0f,h*.46f,0f),P3(radius,h*.25f,0f),P3(radius*.78f,-h*.15f,0f),P3(0f,-h*.45f,0f),P3(-radius*.78f,-h*.15f,0f),P3(-radius,h*.25f,0f))
            p.indices.forEach{i->edges.tube(listOf(p[i],p[(i+1)%p.size]),.014f)}
            detail.sphere(P3(0f,0f,d*.08f),.075f,12,8,color4(color))
        }
        "search" -> {
            val radius=min(w,h)*.29f;edges.ringZ(P3(-w*.08f,h*.08f,0f),radius,.013f,32)
            edges.tube(listOf(P3(w*.13f,-h*.12f,0f),P3(w*.37f,-h*.37f,0f)),.028f)
            box(x=w*.34f,y=h*.25f,z=d*.3f,cx=w*.28f,cy=-h*.27f)
        }
        "vector-database" -> {
            for(i in 0..19){val a=i*2.39996f;val y=-h*.3f+(i*7%17)*h*.037f;val rr=min(w,d)*(.12f+(i*11%9)*.023f);detail.sphere(P3(rr*cos(a),y,rr*sin(a)),.025f+(i%3)*.008f,8,6,color4(color,.55f+.08f*(i%5)))}
            cylinder(min(w,d)*.37f,h*.08f,cy=-h*.37f,sides=24)
        }
        "iot" -> {cylinder(min(w,d)*.26f,h*.38f,cy=-h*.08f,sides=20);detail.sphere(P3(0f,h*.19f,0f),.1f,16,10,color4(color));line(P3(0f,h*.30f,0f),P3(0f,h*.46f,0f));edges.ringY(P3(0f,h*.46f,0f),.11f,.004f,24)}
        "observability" -> {
            box(x=w*.72f,y=h*.58f,z=d*.065f,cy=h*.04f,cz=f*.58f)
            box(detail,w*.63f,h*.47f,.004f,cy=h*.04f,cz=f*.62f,edged=false)
            edges.tube(listOf(P3(-w*.28f,0f,f*.65f),P3(-w*.16f,h*.12f,f*.65f),P3(-w*.07f,-h*.13f,f*.65f),P3(w*.02f,h*.18f,f*.65f),P3(w*.1f,-h*.03f,f*.65f),P3(w*.27f,h*.07f,f*.65f)),.009f)
        }
        "messaging" -> {
            val x=w*.36f;val y=h*.26f;box(x=w*.74f,y=h*.52f,z=d*.035f,cz=f*.52f)
            edges.tube(listOf(P3(-x,y,f*.56f),P3(0f,-h*.02f,f*.56f),P3(x,y,f*.56f)),.012f)
            edges.tube(listOf(P3(-x,-y,f*.56f),P3(0f,h*.07f,f*.56f),P3(x,-y,f*.56f)),.006f)
        }
        "cicd" -> {
            for(side in listOf(-1f,1f))edges.tube((0..42).map{i->val a=i*2f*PI.toFloat()/42f;P3(side*w*.20f+cos(a)*w*.22f,sin(a)*h*.24f,0f)},.014f)
        }
        "git" -> {
            val left=P3(-w*.3f,-h*.25f,d*.08f);val right=P3(w*.3f,-h*.25f,d*.08f);val root=P3(0f,-h*.35f,-d*.04f);val branch=P3(0f,h*.08f,-d*.04f)
            edges.tube(listOf(root,branch,left),.012f);edges.tube(listOf(branch,P3(0f,h*.15f,0f)),.012f);edges.tube(listOf(branch,right),.012f)
            listOf(left,right,branch,root).forEach{detail.sphere(it,.043f,10,7,color4(color))}
        }
        "cloud" -> {
            val radius=min(w,d)*.22f
            body.sphere(P3(-radius,-h*.02f,0f),radius,18,12);body.sphere(P3(0f,h*.1f,0f),radius*1.25f,20,14)
            body.sphere(P3(radius,h*.01f,0f),radius*.88f,18,12);body.box(w*.58f,h*.2f,d*.39f,P3(0f,-h*.20f,0f))
            for(i in 0..5)line(P3(-w*.25f+i*w*.10f,-h*.15f,d*.2f),P3(-w*.25f+i*w*.10f,-h*.12f,d*.2f),.003f)
        }
        else -> {
            box()
            for(s in listOf(-1f,1f))for(t in listOf(-1f,1f))line(P3(s*w*.30f-w*.045f,t*h*.27f,f*.72f),P3(s*w*.30f+w*.045f,t*h*.27f,f*.72f),.004f)
            line(P3(-w*.25f,-h*.08f,f*.72f),P3(w*.20f,-h*.08f,f*.72f),.0035f)
            line(P3(-w*.25f,-h*.15f,f*.72f),P3(w*.08f,-h*.15f,f*.72f),.0035f)
        }
    }
}

private fun addConnection(root:Entity,c:RenderConnection,r:SpatialSceneResources) {
    if(c.points.size<2)return
    // SceneProjection already rounds these routes to match the source buildCurve() radius.
    val points=c.points.map(::p3)
    val style=c.visualStyle()
    val midRadius = style.radius * .72f
    val tube=MeshBuilder(true).apply { curvedTube(points,midRadius,c.colorFrom,c.colorTo,12,c.fadeFrom,c.fadeTo) }
    addModel(root,r.mesh(tube,"pipe_"+safeName(c.id)),r.conduit(0),"pipe_"+safeName(c.id))
    val core=MeshBuilder(true).apply { curvedTube(points,max(midRadius*.32f,.016f),c.colorFrom,c.colorTo,6,c.fadeFrom,c.fadeTo) }
    addModel(root,r.mesh(core,"pipe_core_"+safeName(c.id)),r.conduit(1),"pipe_core_"+safeName(c.id))
    val bloomTube=MeshBuilder(true).apply { curvedTube(points,midRadius*2.15f,c.colorFrom,c.colorTo,10,c.fadeFrom,c.fadeTo) }
    addModel(root,r.mesh(bloomTube,"pipe_bloom_"+safeName(c.id)),r.conduit(2),"pipe_bloom_"+safeName(c.id))

    val length=pathLength(points)
    val count=kotlin.math.ceil(length/max(style.spacing,.2f)).toInt().coerceIn(1,48)
    val encrypted=c.traffic?.encrypted
    val directions=when(style.direction){1->listOf(1f);2->listOf(-1f);3->listOf(1f,-1f);else->listOf(0f)}
    val route=points.map(::asGraphVec)
    directions.forEachIndexed{directionIndex,direction->repeat(count){i->
        val phase=i.toFloat()/count+c.phase+directionIndex*.41f
        val p=pointAt(points,phase)
        if (encrypted == null) {
            // The default source pipe is wispy. Tiny traveling light points approximate its
            // moving TSL ribbon while avoiding the solid ship/block packets reserved for traffic.
            // Sample a tapered pulse along the same arc as the conduit, including elbows.
            if (i == 0 && direction != 0f && length > .001f) {
                val radius = style.radius.coerceAtLeast(.012f)
                val stride = min(radius * .96f, length / 18f)
                repeat(6) { sample ->
                    val t = sample / 5f
                    val offset = phase - direction * sample * stride / length
                    val at = pointAt(points, offset - kotlin.math.floor(offset))
                    val size = radius * (.84f - .47f * t) / .018f
                    val light = r.glow(c.colorTo, 1.55f - t, .54f * (1f - .92f * t))
                    val bead = ModelEntity(r.wispMesh, light).apply {
                        setName("wisp_" + safeName(c.id) + "_" + i + "_" + directionIndex + "_" + sample)
                    }
                    bead.components[TransformComponent::class.java]?.apply {
                        setPosition(v3(at))
                        setScaleVector(Vector3(size))
                    }
                    bead.components.set(MotionComponent(MotionComponent.PACKET, style.speed * direction,
                        0f, offset - kotlin.math.floor(offset), v3(at), points=route, scale=size))
                    root.addChild(bead)
                }
            }
        } else {
            val mesh=if(encrypted)r.packetMesh else r.glitchMesh
            val packet=ModelEntity(mesh,r.glow(c.colorTo,2.2f,.78f)).apply { setName("packet_"+safeName(c.id)+"_"+i+"_"+directionIndex) }
            val sourceScale=.069f+style.radius*.64f
            packet.components[TransformComponent::class.java]?.apply { setPosition(v3(p));setScaleVector(Vector3(sourceScale)) }
            packet.components.set(MotionComponent(MotionComponent.PACKET,style.speed*direction,max(style.radius*.2f,.012f),phase,
                Vector3(p.x,p.y,p.z),points=route,scale=sourceScale))
            root.addChild(packet)
        }
    }}
}

private fun addLabel(root:Entity,c:RenderComponent,r:SpatialSceneResources):Entity {
    val name=c.name.trim().ifEmpty{c.type}
    val type=c.type.split('-','_').joinToString(" "){it.replaceFirstChar(Char::uppercase)}
    val text="$name\n$type"
    val width=(name.length.coerceIn(7,25)*.043f).coerceIn(.34f,1.05f)
    val mesh=r.meshes.getOrPut("label_"+safeName(name)) { MeshResource.createPlane(width,.11f) }
    val label=ModelEntity(mesh,r.labelMaterial(text)).apply { setName("label_"+safeName(c.id)) }
    label.components[TransformComponent::class.java]?.apply {
        setPosition(Vector3(c.x,c.y-c.height*.5f-.24f,c.z+c.depth*.5f+.012f))
        // The web source only adds its DOM label while selected or hovered.
        setScaleVector(Vector3.ZERO)
    }
    label.components.set(LookAtComponent().apply { setViewerAsTarget() })
    root.addChild(label)
    return label
}

private fun addHalo(parent:Entity,r:SpatialSceneResources,color:Long,position:Vector3,size:Float,opacity:Float=.58f) {
    val mesh=r.meshes.getOrPut("halo_unit"){MeshResource.createPlane(1f,1f)}
    val e=ModelEntity(mesh,r.haloMaterial(color, opacity)).apply{setName("halo")}
    e.components[TransformComponent::class.java]?.apply{setPosition(position);setScaleVector(Vector3(size))}
    e.components.set(LookAtComponent().apply{setViewerAsTarget()})
    parent.addChild(e)
}

private fun labelTexture(label:String):TextureResource {
    val bitmap=Bitmap.createBitmap(640,136,Bitmap.Config.ARGB_8888)
    val canvas=Canvas(bitmap)
    val parts=label.split('\n',limit=2)
    val p=Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color=android.graphics.Color.rgb(254,243,196);textSize=57f
        typeface=android.graphics.Typeface.create("sans-serif-medium",android.graphics.Typeface.NORMAL)
        isSubpixelText=true
    }
    val measured=p.measureText(parts.first())
    if(measured>610f)p.textSize*=610f/measured
    canvas.drawText(parts.first(),10f,62f,p)
    p.textSize=29f
    p.typeface=android.graphics.Typeface.create("sans-serif",android.graphics.Typeface.NORMAL)
    p.color=android.graphics.Color.rgb(130,157,170)
    canvas.drawText(parts.getOrElse(1){""},11f,111f,p)
    return TextureResource.create(bitmap)
}

/** Recreates the source's CanvasTexture interface panels as native Android bitmap textures. */
private fun screenTexture(type: String, accentArgb: Long): TextureResource {
    val phone = type == "mobile-app"
    val keyboard = type == "keyboard"
    val bitmap = Bitmap.createBitmap(if (phone) 240 else 480, if (phone) 480 else if (keyboard) 220 else 280, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    val hsv = FloatArray(3)
    android.graphics.Color.colorToHSV(android.graphics.Color.rgb(chan(accentArgb,16),chan(accentArgb,8),chan(accentArgb,0)), hsv)
    fun tone(value: Float, saturation: Float = 1f, alpha: Int = 255) = android.graphics.Color.HSVToColor(alpha,
        floatArrayOf(hsv[0], (hsv[1] * saturation).coerceIn(0f,1f), value.coerceIn(0f,1f)))
    val accent = tone(.66f, .92f)
    val ink = tone(.91f, .32f)
    val muted = tone(.61f, .42f)
    val raised = tone(.28f, .56f)
    val panel = tone(.17f, .46f, 173)
    val bg = tone(.075f, .35f, 120)
    val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = 2.2f }
    fun rect(x: Float, y: Float, w: Float, h: Float, color: Int, radius: Float = 5f) {
        fill.color = color
        canvas.drawRoundRect(RectF(x, y, x+w, y+h), radius, radius, fill)
    }
    fun line(x: Float, y: Float, w: Float, color: Int = muted, thick: Float = 4f) {
        fill.color = color
        canvas.drawRoundRect(RectF(x, y, x+w, y+thick), thick/2, thick/2, fill)
    }
    canvas.drawColor(android.graphics.Color.TRANSPARENT, android.graphics.PorterDuff.Mode.CLEAR)
    if (keyboard) {
        for (row in 0..3) for (col in 0..11) rect(16f+col*38f, 13f+row*29f, 32f, 21f, raised, 3f)
        rect(161f, 135f, 158f, 67f, raised, 7f)
        rect(164f, 138f, 152f, 61f, bg, 6f)
    } else if (phone) {
        rect(77f, 10f, 86f, 17f, bg, 9f)
        line(17f, 16f, 29f, ink, 5f)
        rect(198f, 13f, 23f, 10f, ink, 3f)
        line(18f, 61f, 131f, ink, 7f)
        rect(15f, 97f, 210f, 132f, panel, 16f)
        line(33f, 119f, 65f, muted, 5f)
        for (i in 0..2) {
            val top = 249f + i*54f
            rect(16f, top, 35f, 35f, raised, 10f)
            rect(66f, top+5f, 126f-i*11f, 5f, ink, 3f)
            line(66f, top+21f, 76f, muted, 4f)
        }
        rect(0f, 418f, 240f, 62f, panel, 0f)
        for (i in 0..2) rect(42f+i*71f, 431f, 14f, 14f, if(i==0) accent else muted, 5f)
        rect(85f, 463f, 70f, 5f, ink, 3f)
    } else {
        rect(0f, 0f, 480f, 75f, panel, 0f)
        for (i in 0..2) { fill.color = if(i==0) accent else muted; canvas.drawCircle(20f+i*20f, 18f, 5.5f, fill) }
        rect(83f, 8f, 106f, 24f, bg, 6f); line(94f, 17f, 66f, ink, 4f)
        rect(13f, 40f, 454f, 23f, bg, 11f)
        rect(23f, 47f, 9f, 9f, accent, 4f)
        line(44f, 49f, 142f, muted, 5f)
        if (type == "client") {
            rect(16f, 92f, 180f, 169f, panel, 10f)
            fill.color = android.graphics.Color.argb(100, chan(accentArgb,16), chan(accentArgb,8), chan(accentArgb,0))
            val hill = android.graphics.Path().apply { moveTo(22f,231f); lineTo(89f,148f); lineTo(155f,231f); close() }
            canvas.drawPath(hill, fill)
            fill.color = accent
            val secondHill = android.graphics.Path().apply { moveTo(76f,231f); lineTo(137f,166f); lineTo(190f,231f); close() }
            canvas.drawPath(secondHill, fill)
            rect(46f, 115f, 28f, 28f, ink, 14f)
            rect(218f, 103f, 179f, 13f, ink, 4f)
            for (i in 0..2) line(218f, 139f+i*20f, listOf(230f,192f,215f)[i], muted, 5f)
            rect(218f, 216f, 101f, 30f, accent, 8f)
        } else {
            rect(0f, 63f, 95f, 217f, panel, 0f)
            rect(13f, 75f, 27f, 27f, accent, 7f)
            for (i in 0..3) { if(i==0) rect(5f, 113f, 84f, 27f, bg, 4f); fill.color=if(i==0)accent else muted; canvas.drawCircle(19f,151f+i*31f,4f,fill); line(32f,149f+i*31f,44f,muted,4f) }
            rect(113f, 80f, 167f, 13f, ink, 4f)
            rect(113f, 108f, 349f, 116f, panel, 7f)
            for(i in 0..2) line(127f, 134f+i*32f, 320f, raised, 2f)
            stroke.color = accent; stroke.strokeWidth = 6f
            val chart = android.graphics.Path().apply { moveTo(132f,190f); lineTo(172f,181f); lineTo(201f,193f); lineTo(239f,151f); lineTo(275f,164f); lineTo(318f,137f); lineTo(352f,147f); lineTo(411f,122f) }
            canvas.drawPath(chart, stroke)
            line(116f, 225f, 89f, muted, 4f); rect(116f, 245f, 334f, 9f, raised, 4f)
        }
    }
    // Hairline border and lower status signal keep the interface legible over the dark casing.
    stroke.color = android.graphics.Color.argb(155, chan(accentArgb,16), chan(accentArgb,8), chan(accentArgb,0))
    stroke.strokeWidth = 1.6f
    canvas.drawRoundRect(RectF(1f, 1f, bitmap.width-1f, bitmap.height-1f), if(phone)24f else 8f, if(phone)24f else 8f, stroke)
    bitmap.setHasAlpha(true)
    return TextureResource.create(bitmap)
}

private fun haloTexture(argb:Long):TextureResource {
    val bitmap=Bitmap.createBitmap(128,128,Bitmap.Config.ARGB_8888)
    val rgb = android.graphics.Color.rgb(chan(argb,16),chan(argb,8),chan(argb,0)) and 0x00ffffff
    val paint=Paint(Paint.ANTI_ALIAS_FLAG).apply {
        shader=RadialGradient(64f,64f,63f,
            intArrayOf(
                rgb or 0xEE000000.toInt(),
                rgb or 0x99000000.toInt(),
                rgb or 0x3D000000,
                rgb or 0x12000000,
                rgb
            ),
            floatArrayOf(0f, .18f, .44f, .72f, 1f),
            Shader.TileMode.CLAMP)
    }
    Canvas(bitmap).drawCircle(64f,64f,63f,paint)
    return TextureResource.create(bitmap)
}

private fun addModel(parent:Entity,mesh:MeshResource,material:Material,name:String) {
    parent.addChild(ModelEntity(mesh,material).apply{setName(name)})
}

private fun color4(argb:Long,alpha:Float=chan(argb,24)/255f)=Color4(
    linear(chan(argb,16)/255f),linear(chan(argb,8)/255f),linear(chan(argb,0)/255f),alpha)
private fun chan(c:Long,shift:Int)=((c ushr shift) and 255).toInt()
private fun linear(c:Float)=if(c<=.04045f)c/12.92f else (((c+.055f)/1.055f).toDouble().pow(2.4).toFloat())
private fun scaleColor(c:Color4,s:Float)=Color4(c.red*s,c.green*s,c.blue*s,c.alpha)
private fun safeName(s:String)=s.lowercase().map{if(it in 'a'..'z'||it in '0'..'9'||it=='_')it else '_'}.joinToString("").take(52).ifEmpty{"entity"}
private fun p3(v:GraphVec3)=P3(v.x,v.y,v.z)
private fun asGraphVec(v:P3)=GraphVec3(v.x,v.y,v.z)
private fun v3(v:P3)=Vector3(v.x,v.y,v.z)
private fun mix(a:Float,b:Float,t:Float)=a+(b-a)*t
private fun mixColor(a:Long,b:Long,t:Float):Color4 {
    val x=color4(a);val y=color4(b)
    return Color4(mix(x.red,y.red,t),mix(x.green,y.green,t),mix(x.blue,y.blue,t),1f)
}

internal data class P3(val x:Float,val y:Float,val z:Float) {
    operator fun plus(v:P3)=P3(x+v.x,y+v.y,z+v.z)
    operator fun minus(v:P3)=P3(x-v.x,y-v.y,z-v.z)
    operator fun times(s:Float)=P3(x*s,y*s,z*s)
    fun length()=sqrt(x*x+y*y+z*z)
    fun normalized()=if(length()<1e-6f)P3(0f,1f,0f)else this*(1f/length())
}
private fun cross(a:P3,b:P3)=P3(a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x)
private fun pathLength(p:List<P3>)=p.zipWithNext().sumOf{(a,b)->(b-a).length().toDouble()}.toFloat()
private fun pointAt(points:List<P3>,progress:Float):P3 {
    val total=pathLength(points).coerceAtLeast(.001f);var left=((progress%1f+1f)%1f)*total
    points.zipWithNext().forEach{(a,b)->val d=(b-a).length();if(left<=d)return a+(b-a)*(left/d.coerceAtLeast(.0001f));left-=d}
    return points.last()
}
private fun roundedPolyline(points:List<P3>):List<P3> {
    if(points.size<3)return points
    val out=ArrayList<P3>();out+=points.first()
    for(i in 1 until points.lastIndex) {
        val prev=points[i-1];val cur=points[i];val next=points[i+1]
        val a0=cur-prev;val b0=next-cur;val la=a0.length();val lb=b0.length()
        if(la<.002f||lb<.002f){out+=cur;continue}
        val radius=min(.45f,min(la*.5f,lb*.5f));val a=cur-a0*(radius/la);val b=cur+b0*(radius/lb)
        if((out.last()-a).length()>.0001f)out+=a
        for(j in 1..8){val t=j/8f;val q=1f-t;out+=a*(q*q)+cur*(2f*q*t)+b*(t*t)}
    }
    out+=points.last();return out
}

/** Flat-normal procedural mesh builder. Tube/box/cylinder geometry is batched per visual layer. */
internal class MeshBuilder(private val colored:Boolean=false) {
    private val positions=ArrayList<Vector3>()
    private val indices=ArrayList<Int>()
    private val normals=ArrayList<Vector3>()
    private val colors=ArrayList<Color4>()
    private val isolatedPoints=ArrayList<Vector3>()
    private val isolatedColors=ArrayList<Color4>()
    val triangleCount get()=indices.size/3
    val pointCount get()=isolatedPoints.size

    fun point(p:P3,color:Color4?=null) {
        isolatedPoints+=Vector3(p.x,p.y,p.z)
        if(colored) isolatedColors+=color?:Color4(1f,1f,1f,1f)
    }

    fun quadZ(c:P3,halfSize:Float,color:Color4?=null) {
        val a=P3(c.x-halfSize,c.y-halfSize,c.z)
        val b=P3(c.x+halfSize,c.y-halfSize,c.z)
        val d=P3(c.x+halfSize,c.y+halfSize,c.z)
        val e=P3(c.x-halfSize,c.y+halfSize,c.z)
        triangle(a,b,d,color);triangle(a,d,e,color)
    }

    fun box(w:Float,h:Float,d:Float,c:P3,color:Color4?=null) {
        val x=w*.5f;val y=h*.5f;val z=d*.5f
        val v=arrayOf(P3(c.x-x,c.y-y,c.z-z),P3(c.x+x,c.y-y,c.z-z),P3(c.x+x,c.y+y,c.z-z),P3(c.x-x,c.y+y,c.z-z),
            P3(c.x-x,c.y-y,c.z+z),P3(c.x+x,c.y-y,c.z+z),P3(c.x+x,c.y+y,c.z+z),P3(c.x-x,c.y+y,c.z+z))
        val faces=arrayOf(intArrayOf(0,3,2,1),intArrayOf(4,5,6,7),intArrayOf(0,4,7,3),intArrayOf(1,2,6,5),intArrayOf(0,1,5,4),intArrayOf(3,7,6,2))
        faces.forEach{f->triangle(v[f[0]],v[f[1]],v[f[2]],color);triangle(v[f[0]],v[f[2]],v[f[3]],color)}
    }
    fun cylinder(c:P3,r:Float,h:Float,n0:Int,rotation:Float=0f) {
        val n=max(3,n0);val low=c.y-h*.5f;val high=c.y+h*.5f
        for(i in 0 until n) {
            val a=i*2f*PI.toFloat()/n+rotation;val b=(i+1)*2f*PI.toFloat()/n+rotation
            val p0=P3(c.x+cos(a)*r,low,c.z+sin(a)*r);val p1=P3(c.x+cos(b)*r,low,c.z+sin(b)*r)
            val p2=P3(c.x+cos(b)*r,high,c.z+sin(b)*r);val p3=P3(c.x+cos(a)*r,high,c.z+sin(a)*r)
            triangle(p0,p2,p1);triangle(p0,p3,p2)
            triangle(P3(c.x,high,c.z),p2,p3);triangle(P3(c.x,low,c.z),p0,p1)
        }
    }
    fun sphere(c:P3,r:Float,lon:Int,lat:Int,color:Color4?=null) {
        for(y in 0 until max(4,lat))for(x in 0 until max(6,lon)) {
            val p0=-PI.toFloat()/2+y*PI.toFloat()/lat;val p1=-PI.toFloat()/2+(y+1)*PI.toFloat()/lat
            val t0=x*2f*PI.toFloat()/lon;val t1=(x+1)*2f*PI.toFloat()/lon
            fun point(phi:Float,theta:Float)=P3(c.x+r*cos(phi)*cos(theta),c.y+r*sin(phi),c.z+r*cos(phi)*sin(theta))
            val a=point(p0,t0);val b=point(p0,t1);val cc=point(p1,t1);val d=point(p1,t0)
            triangle(a,d,cc,color);triangle(a,cc,b,color)
        }
    }
    fun hemisphereDome(
        c: P3,
        radiusXZ: Float,
        heightY: Float,
        lon: Int,
        lat: Int,
        colorAtElevation: (sinPhi: Float) -> Color4,
    ) {
        val lonSteps = max(12, lon)
        val latSteps = max(6, lat)
        val halfPi = PI.toFloat() * 0.5f
        for (y in 0 until latSteps) {
            val p0 = y * halfPi / latSteps
            val p1 = (y + 1) * halfPi / latSteps
            val c0 = colorAtElevation(sin(p0))
            val c1 = colorAtElevation(sin(p1))
            for (x in 0 until lonSteps) {
                val t0 = x * 2f * PI.toFloat() / lonSteps
                val t1 = (x + 1) * 2f * PI.toFloat() / lonSteps
                fun point(phi: Float, theta: Float) = P3(
                    c.x + radiusXZ * cos(phi) * cos(theta),
                    c.y + heightY * sin(phi),
                    c.z + radiusXZ * cos(phi) * sin(theta),
                )
                val a = point(p0, t0)
                val b = point(p0, t1)
                val cc = point(p1, t1)
                val d = point(p1, t0)
                triangle(a, d, cc, c0, c1, c1)
                triangle(a, cc, b, c0, c1, c0)
            }
        }
    }
    fun octahedron(c:P3,r:Float,color:Color4) {
        val top=P3(c.x,c.y+r,c.z);val bottom=P3(c.x,c.y-r,c.z)
        val ring=listOf(P3(c.x+r,c.y,c.z),P3(c.x,c.y,c.z+r),P3(c.x-r,c.y,c.z),P3(c.x,c.y,c.z-r))
        ring.indices.forEach{i->triangle(top,ring[i],ring[(i+1)%4],color);triangle(bottom,ring[(i+1)%4],ring[i],color)}
    }
    fun tube(p:List<P3>,r:Float) {p.zipWithNext().forEach{(a,b)->cylinderBetween(a,b,r,7)}}
    fun curvedTube(p:List<P3>,r:Float,a:Long,b:Long,n:Int,fadeFrom:Boolean=false,fadeTo:Boolean=false) {
        if (p.size < 2) return
        val total=pathLength(p).coerceAtLeast(.001f)
        val rings=ArrayList<List<P3>>(p.size)
        val ringColors=ArrayList<Color4>(p.size)
        var d=0f
        var prevU:P3?=null
        for(k in p.indices) {
            if(k>0) d+=(p[k]-p[k-1]).length()
            val tangent = when {
                k == 0 -> (p[1]-p[0]).normalized()
                k == p.lastIndex -> (p[k]-p[k-1]).normalized()
                else -> ((p[k+1]-p[k]).normalized() + (p[k]-p[k-1]).normalized()).normalized()
            }
            val u = if(prevU == null) {
                val ref=if(abs(tangent.y)<.86f) P3(0f,1f,0f) else P3(1f,0f,0f)
                cross(tangent,ref).normalized()
            } else {
                val dot = prevU.x*tangent.x + prevU.y*tangent.y + prevU.z*tangent.z
                val proj = prevU - tangent * dot
                if(proj.length() > 1e-4f) proj.normalized() else {
                    val ref=if(abs(tangent.y)<.86f) P3(0f,1f,0f) else P3(1f,0f,0f)
                    cross(tangent,ref).normalized()
                }
            }
            val v = cross(tangent,u).normalized()
            prevU = u
            rings += (0 until n).map { i ->
                val ang = i*2f*PI.toFloat()/n
                p[k] + u*(cos(ang)*r) + v*(sin(ang)*r)
            }
            val frac = (d/total).coerceIn(0f,1f)
            var fade = 1f
            if (fadeFrom) fade *= (frac / 0.30f).coerceIn(0f, 1f).let { it * it * (3f - 2f * it) }
            if (fadeTo) fade *= ((1f - frac) / 0.30f).coerceIn(0f, 1f).let { it * it * (3f - 2f * it) }
            val baseCol = mixColor(a,b,frac)
            ringColors += Color4(baseCol.red * fade, baseCol.green * fade, baseCol.blue * fade, fade)
        }
        for(k in 0 until rings.lastIndex) {
            val rA=rings[k]; val rB=rings[k+1]
            val cA=ringColors[k]; val cB=ringColors[k+1]
            for(i in 0 until n) {
                val j=(i+1)%n
                triangle(rA[i],rA[j],rB[j],cA,cA,cB)
                triangle(rA[i],rB[j],rB[i],cA,cB,cB)
            }
        }
    }
    private fun segment(a:P3,b:P3,r:Float,n:Int,c0:Long,c1:Long,t0:Float,t1:Float) {
        val axis=(b-a).normalized();val ref=if(abs(axis.y)<.86f)P3(0f,1f,0f)else P3(1f,0f,0f)
        val u=cross(axis,ref).normalized();val v=cross(axis,u).normalized()
        for(i in 0 until n) {
            val a0=i*2f*PI.toFloat()/n;val a1=(i+1)*2f*PI.toFloat()/n
            val r0=u*(cos(a0)*r)+v*(sin(a0)*r);val r1=u*(cos(a1)*r)+v*(sin(a1)*r)
            val p0=a+r0;val p1=a+r1;val p2=b+r1;val p3=b+r0
            val ca=mixColor(c0,c1,t0);val cb=mixColor(c0,c1,t1)
            triangle(p0,p1,p2,ca,ca,cb);triangle(p0,p2,p3,ca,cb,cb)
        }
    }
    private fun cylinderBetween(a:P3,b:P3,r:Float,n:Int) {
        val axis=(b-a).normalized();val ref=if(abs(axis.y)<.88f)P3(0f,1f,0f)else P3(1f,0f,0f)
        val u=cross(axis,ref).normalized();val v=cross(axis,u).normalized()
        for(i in 0 until n) {
            val x=i*2f*PI.toFloat()/n;val y=(i+1)*2f*PI.toFloat()/n
            val p0=a+u*(cos(x)*r)+v*(sin(x)*r);val p1=a+u*(cos(y)*r)+v*(sin(y)*r)
            val p2=b+u*(cos(y)*r)+v*(sin(y)*r);val p3=b+u*(cos(x)*r)+v*(sin(x)*r)
            triangle(p0,p1,p2);triangle(p0,p2,p3)
        }
    }
    fun ringY(c:P3,r:Float,t:Float,n:Int)=tube((0..n).map{i->val a=i*2f*PI.toFloat()/n;P3(c.x+cos(a)*r,c.y,c.z+sin(a)*r)},t)
    fun ringZ(c:P3,r:Float,t:Float,n:Int)=tube((0..n).map{i->val a=i*2f*PI.toFloat()/n;P3(c.x+cos(a)*r,c.y+sin(a)*r,c.z)},t)
    fun ringX(c:P3,r:Float,t:Float,n:Int)=tube((0..n).map{i->val a=i*2f*PI.toFloat()/n;P3(c.x,c.y+cos(a)*r,c.z+sin(a)*r)},t)
    fun boxEdges(w:Float,h:Float,d:Float,c:P3,r:Float) {
        val x=w*.5f;val y=h*.5f;val z=d*.5f
        for(a in listOf(-1f,1f))for(b in listOf(-1f,1f))tube(listOf(P3(c.x-x,c.y+a*y,c.z+b*z),P3(c.x+x,c.y+a*y,c.z+b*z)),r)
        for(a in listOf(-1f,1f))for(b in listOf(-1f,1f))tube(listOf(P3(c.x+a*x,c.y-y,c.z+b*z),P3(c.x+a*x,c.y+y,c.z+b*z)),r)
        for(a in listOf(-1f,1f))for(b in listOf(-1f,1f))tube(listOf(P3(c.x+a*x,c.y+b*y,c.z-z),P3(c.x+a*x,c.y+b*y,c.z+z)),r)
    }
    fun cylinderEdges(c:P3,r:Float,h:Float,n:Int,t:Float,rotation:Float=0f) {
        for(i in 0 until n){val a=i*2f*PI.toFloat()/n+rotation;tube(listOf(P3(c.x+cos(a)*r,c.y-h*.5f,c.z+sin(a)*r),P3(c.x+cos(a)*r,c.y+h*.5f,c.z+sin(a)*r)),t)}
    }
    fun diskY(c:P3,r:Float,n:Int,rotation:Float=0f) {
        val vertices=(0 until n).map{i->val a=i*2f*PI.toFloat()/n+rotation;P3(c.x+cos(a)*r,c.y,c.z+sin(a)*r)}
        for(i in vertices.indices) triangle(c,vertices[(i+1)%n],vertices[i])
    }
    fun extrudedOctagon(w:Float,h:Float,d:Float,rx:Float,ry:Float) {
        val x=w*.5f;val y=h*.5f;val z=d*.5f
        val outline=listOf(P3(-x+rx,-y,0f),P3(x-rx,-y,0f),P3(x,-y+ry,0f),P3(x,y-ry,0f),
            P3(x-rx,y,0f),P3(-x+rx,y,0f),P3(-x,y-ry,0f),P3(-x,-y+ry,0f))
        val back=outline.map{it.copy(z=-z)};val front=outline.map{it.copy(z=z)}
        for(i in 1 until outline.lastIndex) {
            triangle(back[0],back[i+1],back[i])
            triangle(front[0],front[i],front[i+1])
        }
        for(i in outline.indices) {
            val j=(i+1)%outline.size
            triangle(back[i],back[j],front[j]);triangle(back[i],front[j],front[i])
        }
    }
    fun extrudedOctagonEdges(w:Float,h:Float,d:Float,rx:Float,ry:Float,t:Float) {
        val x=w*.5f;val y=h*.5f;val z=d*.5f
        val outline=listOf(P3(-x+rx,-y,0f),P3(x-rx,-y,0f),P3(x,-y+ry,0f),P3(x,y-ry,0f),
            P3(x-rx,y,0f),P3(-x+rx,y,0f),P3(-x,y-ry,0f),P3(-x,-y+ry,0f))
        val back=outline.map{it.copy(z=-z)};val front=outline.map{it.copy(z=z)}
        for(i in outline.indices) {
            val j=(i+1)%outline.size
            tube(listOf(back[i],back[j]),t);tube(listOf(front[i],front[j]),t)
            tube(listOf(back[i],front[i]),t)
        }
    }
    fun triangle(a:P3,b:P3,c:P3,color:Color4?=null)=triangle(a,b,c,color,color,color)
    private fun triangle(a:P3,b:P3,c:P3,ca:Color4?,cb:Color4?,cc:Color4?) {
        val normal=cross(b-a,c-a).normalized()
        listOf(a,b,c).forEachIndexed{i,p->
            positions+=Vector3(p.x,p.y,p.z);normals+=Vector3(normal.x,normal.y,normal.z)
            if(colored)colors+=listOf(ca,cb,cc)[i]?:Color4(1f,1f,1f,1f)
            indices+=indices.size
        }
    }
    fun build(name:String):MeshResource {
        require(positions.isNotEmpty()){"empty_mesh"}
        val xs=positions.map{it.x};val ys=positions.map{it.y};val zs=positions.map{it.z}
        val bounds=com.pico.spatial.core.ecs.BoundingBox(
            Vector3((xs.min()+xs.max())*.5f,(ys.min()+ys.max())*.5f,(zs.min()+zs.max())*.5f),
            Vector3(max((xs.max()-xs.min())*.5f,.0001f),max((ys.max()-ys.min())*.5f,.0001f),max((zs.max()-zs.min())*.5f,.0001f)))
        return MeshResource.createWithMeshModel(MeshModel(positions,indices,normals=normals,colors=if(colored)colors else null),bounds,safeName(name))
    }

    fun buildPoints(name:String):MeshResource = buildRawPrimitive(
        name, isolatedPoints, isolatedColors, IntArray(0),
    )

    fun buildPointLine(name:String):MeshResource {
        val vertices=ArrayList<Vector3>()
        val vertexColors=ArrayList<Color4>()
        val vertexMap=HashMap<PointKey,Int>()
        fun intern(position:Vector3,color:Color4?):Int {
            val key=PointKey(position.x.toBits(),position.y.toBits(),position.z.toBits())
            return vertexMap.getOrPut(key) {
                val index=vertices.size
                vertices+=position
                if(colored) vertexColors+=color?:Color4(1f,1f,1f,1f)
                index
            }
        }
        val triangles=ArrayList<Int>(positions.size)
        positions.indices.forEach { i -> triangles+=intern(positions[i],colors.getOrNull(i)) }
        isolatedPoints.indices.forEach { i -> intern(isolatedPoints[i],isolatedColors.getOrNull(i)) }
        val lineIndices=ArrayList<Int>()
        val seenEdges=HashSet<Long>()
        fun addEdge(a:Int,b:Int) {
            if(a==b)return
            val low=min(a,b);val high=max(a,b)
            val key=(low.toLong() shl 32) or (high.toLong() and 0xffffffffL)
            if(seenEdges.add(key)){lineIndices+=low;lineIndices+=high}
        }
        var i=0
        while(i+2<triangles.size) {
            val a=triangles[i];val b=triangles[i+1];val c=triangles[i+2]
            addEdge(a,b);addEdge(b,c);addEdge(c,a)
            i+=3
        }
        return buildRawPrimitive(name,vertices,vertexColors,lineIndices.toIntArray())
    }

    private fun buildRawPrimitive(
        name:String,
        vertices:List<Vector3>,
        vertexColors:List<Color4>,
        lineIndices:IntArray,
    ):MeshResource {
        require(vertices.isNotEmpty()) { "empty_pointline_mesh" }
        val pointIndexCount=vertices.size
        val totalIndexCount=pointIndexCount+lineIndices.size
        val bounds=BoundingBox(
            Vector3(
                (vertices.minOf{it.x}+vertices.maxOf{it.x})*.5f,
                (vertices.minOf{it.y}+vertices.maxOf{it.y})*.5f,
                (vertices.minOf{it.z}+vertices.maxOf{it.z})*.5f,
            ),
            Vector3(
                max((vertices.maxOf{it.x}-vertices.minOf{it.x})*.5f,.0001f),
                max((vertices.maxOf{it.y}-vertices.minOf{it.y})*.5f,.0001f),
                max((vertices.maxOf{it.z}-vertices.minOf{it.z})*.5f,.0001f),
            ),
        )
        val stride=if(colored)28 else 12
        val descriptor=RawMeshDescriptorBuilder().use { builder ->
            builder.streamLayout(RawMeshStreamLayout(bufferSlot=0,stride=stride))
                .streamAttribute(RawMeshStreamAttribute(MeshVertexAttribute.POSITION,MeshVertexAttributeType.FLOAT3))
            if(colored) builder.streamAttribute(RawMeshStreamAttribute(
                MeshVertexAttribute.COLOR,MeshVertexAttributeType.FLOAT4,recordByteOffset=12,
            ))
            builder.vertexCount(vertices.size)
                .indexCount(totalIndexCount)
                .indexType(if(vertices.size>65535) MeshIndexSizeType.UNSIGNED_INT else MeshIndexSizeType.UNSIGNED_SHORT)
                .boundingBox(bounds)
            if(pointIndexCount>0) builder.addSubMesh(0,pointIndexCount,0,"points",PrimitiveType.POINTS)
            if(lineIndices.isNotEmpty()) builder.addSubMesh(pointIndexCount,lineIndices.size,0,"lines",PrimitiveType.LINES)
            builder.build()
        }
        return descriptor.use { meshDescriptor ->
            RawMesh.create(meshDescriptor).use { raw ->
                check(raw.populateVertexBuffer(0) { buffer ->
                    vertices.forEachIndexed { index, position ->
                        val offset=index*stride
                        buffer.putFloat(offset,position.x);buffer.putFloat(offset+4,position.y);buffer.putFloat(offset+8,position.z)
                        if(colored) {
                            val color=vertexColors.getOrElse(index){Color4(1f,1f,1f,1f)}
                            buffer.putFloat(offset+12,color.red);buffer.putFloat(offset+16,color.green)
                            buffer.putFloat(offset+20,color.blue);buffer.putFloat(offset+24,color.alpha)
                        }
                    }
                    true
                })
                check(raw.populateIndicesBuffer { buffer ->
                    var offset=0
                    for(index in 0 until pointIndexCount) {
                        if(vertices.size>65535){buffer.putInt(offset,index);offset+=4}
                        else {buffer.putShort(offset,index.toShort());offset+=2}
                    }
                    lineIndices.forEach { index ->
                        if(vertices.size>65535){buffer.putInt(offset,index);offset+=4}
                        else {buffer.putShort(offset,index.toShort());offset+=2}
                    }
                    true
                })
                MeshResource.createWithRawMesh(raw,safeName(name))
            }
        }
    }

    private data class PointKey(val x:Int,val y:Int,val z:Int)
}

private class MotionComponent(
    var mode:Int=BOB,
    var speed:Float=.4f,
    var amplitude:Float=.02f,
    var phase:Float=0f,
    var basePosition:Vector3=Vector3.ZERO,
    var points:List<GraphVec3> = emptyList(),
    var scale:Float=1f,
    var tilt:Float=0f,
):com.pico.spatial.core.ecs.Component() {
    var elapsed=0f
    override fun clone():com.pico.spatial.core.ecs.Component=MotionComponent(mode,speed,amplitude,phase,basePosition,points.toList(),scale,tilt).also{it.elapsed=elapsed}
    companion object{const val BOB=1;const val PACKET=2;const val SPIN_Y=3;const val CACHE_BUTTON=4;const val QUEUE=5;const val ORBIT=6;const val CLIENT_METER=7;const val DESKTOP_METER=8}
}

private class StageTransitionComponent(
    val yawPivot: Entity,
    val fromScale: Float,
    val toScale: Float,
    val fromY: Float,
    val toY: Float,
    val fromYawDeg: Float,
    val toYawDeg: Float,
    val durationSec: Float,
) : com.pico.spatial.core.ecs.Component() {
    var elapsed = 0f
    override fun clone(): com.pico.spatial.core.ecs.Component =
        StageTransitionComponent(yawPivot, fromScale, toScale, fromY, toY, fromYawDeg, toYawDeg, durationSec).also { it.elapsed = elapsed }
}

class SpatialAnimationSystem:SpatialSystem() {
    override fun update(context:SceneUpdateContext) {
        val dt = context.deltaTime.coerceIn(0f, .1f)
        val pulseQuery = EntityQueryCondition.hasComponent(WorkbenchPulseComponent::class.java)
        context.scene.queryEntity(pulseQuery).forEach { entity ->
            val pulse = entity.components[WorkbenchPulseComponent::class.java] ?: return@forEach
            pulse.elapsed += dt
            pulse.visuals.update(pulse.elapsed)
        }
        val transitionQuery = EntityQueryCondition.hasComponent(StageTransitionComponent::class.java)
            .and(EntityQueryCondition.hasComponent(TransformComponent::class.java))
        context.scene.queryEntity(transitionQuery).forEach { entity ->
            val tr = entity.components[StageTransitionComponent::class.java] ?: return@forEach
            val transform = entity.components[TransformComponent::class.java] ?: return@forEach
            tr.elapsed += dt
            val t = (tr.elapsed / tr.durationSec.coerceAtLeast(0.01f)).coerceIn(0f, 1f)
            // Ease-out-cubic for crisp, physical spatial motion.
            val ease = 1f - (1f - t) * (1f - t) * (1f - t)
            val s = mix(tr.fromScale, tr.toScale, ease)
            val y = mix(tr.fromY, tr.toY, ease)
            val yaw = mix(tr.fromYawDeg, tr.toYawDeg, ease)
            transform.setScaleVector(Vector3(s))
            transform.setPosition(Vector3(0f, y, 0f))
            tr.yawPivot.components[TransformComponent::class.java]?.eulerAngles = EulerAngles(0f, yaw, 0f)
            if (t >= 1f) entity.components.remove(StageTransitionComponent::class.java)
        }
        val query=EntityQueryCondition.hasComponent(MotionComponent::class.java).and(EntityQueryCondition.hasComponent(TransformComponent::class.java))
        context.scene.queryEntity(query).forEach{entity->
            val motion=entity.components[MotionComponent::class.java]?:return@forEach
            val transform=entity.components[TransformComponent::class.java]?:return@forEach
            motion.elapsed+=dt
            val t=motion.elapsed
            if(motion.mode==MotionComponent.BOB) {
                transform.position=Vector3(motion.basePosition.x,motion.basePosition.y+sin(t*motion.speed)*motion.amplitude,motion.basePosition.z)
            } else if(motion.mode==MotionComponent.SPIN_Y) {
                transform.eulerAngles=EulerAngles(0f,motion.amplitude+t*motion.speed,motion.tilt)
            } else if(motion.mode==MotionComponent.CACHE_BUTTON) {
                transform.position=Vector3(motion.basePosition.x,motion.basePosition.y,
                    motion.basePosition.z+cos(t*motion.speed)*motion.amplitude)
            } else if(motion.mode==MotionComponent.ORBIT) {
                val angle=t*motion.speed
                val z=motion.scale*sin(angle)
                transform.position=Vector3(motion.amplitude*cos(angle),motion.basePosition.y-z*.29552f,motion.scale*.95534f*sin(angle))
                transform.eulerAngles=EulerAngles(0f,motion.elapsed*.72f+motion.phase*.5f,0f)
            } else if(motion.mode==MotionComponent.CLIENT_METER) {
                val amount=.5f-.45f*cos(t*motion.speed+motion.phase)
                transform.position=Vector3(motion.basePosition.x+motion.amplitude*amount,motion.basePosition.y,motion.basePosition.z)
                transform.setScaleVector(Vector3(amount,1f,1f))
            } else if(motion.mode==MotionComponent.DESKTOP_METER) {
                val amount=.53f+.39f*sin(t*motion.speed+motion.phase)
                transform.position=Vector3(motion.basePosition.x+motion.amplitude*amount,motion.basePosition.y,motion.basePosition.z)
                transform.setScaleVector(Vector3(amount,1f,1f))
            } else if(motion.points.size>=2) {
                val points=motion.points.map(::p3);val total=pathLength(points).coerceAtLeast(.001f)
                val progress=if(motion.mode==MotionComponent.QUEUE) {
                    (t*motion.speed+motion.phase).mod(1f)
                } else (t*motion.speed/total+motion.phase)
                val p=pointAt(points,progress)
                transform.position=Vector3(p.x,p.y+if(motion.mode==MotionComponent.QUEUE)0f else sin(t*5f)*motion.amplitude,p.z)
                val normalized=(progress%1f+1f)%1f
                val edge=min(normalized,1f-normalized).coerceIn(0f,1f)
                val fade=(edge/.16f).coerceIn(0f,1f)
                val smooth=fade*fade*(3f-2f*fade)
                val pulse=if(motion.mode==MotionComponent.QUEUE).55f+.45f*smooth else .82f+.18f*sin(t*8f)
                transform.setScaleVector(Vector3(motion.scale*pulse))
                val next=pointAt(points,progress+.002f)
                transform.eulerAngles=EulerAngles(0f,kotlin.math.atan2(-(next.z-p.z),next.x-p.x),0f)
            }
        }
    }
}

object SpatialAnimationRegistry {
    private var active=0
    fun acquire(){if(active++==0)SpatialSystem.register(SpatialAnimationSystem::class.java)}
    fun release(){if(active>0&&--active==0)SpatialSystem.unregister(SpatialAnimationSystem::class.java)}
}


