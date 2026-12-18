package com.example.codegraphvolumetric.p4c71ae29.content

import android.content.Context
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.example.codegraphvolumetric.p4c71ae29.content.picoblocks.data.BlockRecord
import com.example.codegraphvolumetric.p4c71ae29.content.picoblocks.data.MinecraftBlockCatalogLoader
import com.example.codegraphvolumetric.p4c71ae29.content.picoblocks.render.MinecraftBlockMeshBuilder
import com.pico.spatial.core.ecs.Entity
import com.pico.spatial.core.ecs.Component
import com.pico.spatial.core.ecs.EntityQueryCondition
import com.pico.spatial.core.ecs.ModelEntity
import com.pico.spatial.core.ecs.SceneUpdateContext
import com.pico.spatial.core.ecs.System as SpatialSystem
import com.pico.spatial.core.ecs.TransformComponent
import com.pico.spatial.core.ecs.LoadType
import com.pico.spatial.core.ecs.resource.BlendingMode
import com.pico.spatial.core.ecs.resource.MaterialCullingMode
import com.pico.spatial.core.ecs.resource.MaterialTextureParameter
import com.pico.spatial.core.ecs.resource.MaterialTextureSampler
import com.pico.spatial.core.ecs.resource.MeshResource
import com.pico.spatial.core.ecs.resource.MeshModel
import com.pico.spatial.core.ecs.resource.UnlitMaterial
import com.pico.spatial.core.ecs.resource.PhysicallyBasedMaterial
import com.pico.spatial.core.ecs.resource.SamplerMagFilter
import com.pico.spatial.core.ecs.resource.SamplerMinFilter
import com.pico.spatial.core.ecs.resource.TextureColorSpace
import com.pico.spatial.core.ecs.resource.TextureCreateOption
import com.pico.spatial.core.ecs.resource.TextureEncoding
import com.pico.spatial.core.ecs.resource.TextureResource
import com.pico.spatial.core.math.Color4
import com.pico.spatial.core.math.Vector3
import com.pico.spatial.ui.foundation.content.SpatialView
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlin.math.sin

private val beaconColors = listOf(
    Color4(1f, .12f, .22f, 1f), Color4(1f, .48f, .05f, 1f), Color4(1f, .88f, .10f, 1f),
    Color4(.16f, 1f, .38f, 1f), Color4(.05f, .92f, .78f, 1f), Color4(.10f, .62f, 1f, 1f),
    Color4(.25f, .32f, 1f, 1f), Color4(.65f, .24f, 1f, 1f), Color4(1f, .22f, .68f, 1f),
)

/** Minecraft beacon model and PicoBlocks PBR atlas, decoded from PicoBlocks' catalog. */
@Composable
internal fun BeaconHotbar(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val scene = remember { BeaconHotbarScene() }
    DisposableEffect(scene) {
        BeaconPulseRegistry.acquire()
        onDispose { BeaconPulseRegistry.release(); scene.close() }
    }
    LaunchedEffect(scene, context) { scene.load(context) }
    SpatialView(
        modifier = modifier.fillMaxWidth().height(104.dp),
        initial = { content, _ -> content.addEntity(scene.root) },
    )
}

internal class BeaconHotbarScene {
    val root = Entity().apply {
        setName("picoblocks_minecraft_beacon_inventory")
        components.set(TransformComponent())
    }
    private val resources = mutableListOf<AutoCloseable>()
    private var loaded = false

    suspend fun load(context: Context) {
        if (loaded) return
        val catalog = MinecraftBlockCatalogLoader.load(context)
        val beacon = checkNotNull(catalog.byId["beacon"])
        val atlas = loadAtlas()
        val sampler = MaterialTextureSampler().apply {
            magFilter = SamplerMagFilter.NEAREST
            minFilter = SamplerMinFilter.NEAREST
        }
        val base = MaterialTextureParameter(atlas.base, sampler, 0)
        val normal = MaterialTextureParameter(atlas.normal, sampler, 0)
        val roughness = MaterialTextureParameter(atlas.roughness, sampler, 0)
        val metallic = MaterialTextureParameter(atlas.metallic, sampler, 0)
        val ao = MaterialTextureParameter(atlas.ao, sampler, 0)
        val emissive = MaterialTextureParameter(atlas.emissive, sampler, 0)
        val part = beacon.parts.single()
        val glass = beacon.copy(id = "hotbar_beacon_glass", parts = listOf(part.copy(elements = listOf(part.elements[0]))))
        val obsidianBase = beacon.copy(id = "hotbar_beacon_base", parts = listOf(part.copy(elements = listOf(part.elements[1]))))
        val crystal = beacon.copy(id = "hotbar_beacon_crystal", parts = listOf(part.copy(elements = listOf(part.elements[2]))))

        withContext(Dispatchers.Main) {
            for (slot in 0 until 10) {
                val group = Entity().apply {
                    setName("inventory_slot_${slot + 1}")
                    components.set(TransformComponent().apply {
                        position = Vector3((slot - 4.5f) * .105f, 0f, 0f)
                        scaleVector = Vector3(.075f)
                    })
                }
                root.addChild(group)
                if (slot < beaconColors.size) {
                    addModel(group, glass, catalog, material(base, normal, roughness, metallic, ao, emissive, Color4(1f, 1f, 1f, 1f), true), "beacon_${slot}_glass")
                    addModel(group, obsidianBase, catalog, material(base, normal, roughness, metallic, ao, emissive, Color4(1f, 1f, 1f, 1f), false), "beacon_${slot}_obsidian_base")
                    val crystalMaterial = material(base, normal, roughness, metallic, ao, emissive, beaconColors[slot], false)
                    val crystalEntity = addModel(group, crystal, catalog, crystalMaterial, "beacon_${slot}_crystal")
                    addPicoBlocksGlow(group, beaconColors[slot], crystalEntity, crystalMaterial, slot)
                }
            }
            loaded = true
        }
    }

    private fun addModel(parent: Entity, block: BlockRecord, catalog: com.example.codegraphvolumetric.p4c71ae29.content.picoblocks.data.BlockCatalogData, material: PhysicallyBasedMaterial, name: String): Entity {
        val built = MinecraftBlockMeshBuilder.buildBlockMesh(block, catalog, verticalOffset = -.5f)
        val mesh = MeshResource.createWithMeshModel(built.model, built.bounds, name).also { it.toGlobal(); resources += it }
        val entity = ModelEntity(mesh, material).apply {
            setName(name)
            components.set(TransformComponent())
            parent.addChild(this)
        }
        resources += material
        return entity
    }

    private fun addPicoBlocksGlow(parent: Entity, color: Color4, crystal: Entity, crystalMaterial: PhysicallyBasedMaterial, slot: Int) {
        val mesh = MeshResource.createWithMeshModel(beaconGlowMesh(), null, "beacon_${slot}_pico_glow_mesh").also { it.toGlobal(); resources += it }
        val glowMaterial = UnlitMaterial.create(BlendingMode.ADD).apply {
            setBaseColor(Color4(color.red * 1.35f, color.green * 1.35f, color.blue * 1.35f, 1f))
            setOpacity(.18f)
            setDepthWrite(false)
            setApplyToneMapping(false)
            toGlobal()
        }.also { resources += it }
        parent.addChild(ModelEntity(mesh, glowMaterial).apply {
            setName("beacon_${slot}_pico_soft_glow")
            components.set(TransformComponent().apply { position = Vector3(0f, .03f, 0f) })
        })
        crystal.components.set(BeaconPulseComponent(crystalMaterial, glowMaterial, color, slot * .65f))
    }

    private fun material(base: MaterialTextureParameter, normal: MaterialTextureParameter, roughness: MaterialTextureParameter, metallic: MaterialTextureParameter, ao: MaterialTextureParameter, emissive: MaterialTextureParameter, tint: Color4, transparent: Boolean): PhysicallyBasedMaterial = PhysicallyBasedMaterial.create(if (transparent) BlendingMode.TRANSPARENT else BlendingMode.OPAQUE).apply {
        toGlobal()
        setBaseColor(tint)
        setBaseColorTextureParameter(base)
        setNormalTextureParameter(normal)
        setRoughnessTextureParameter(roughness)
        setMetallicTextureParameter(metallic)
        setAmbientOcclusionTextureParameter(ao)
        setEmissiveTextureParameter(emissive)
        if (!transparent) {
            setEmissiveColor(Color4(tint.red * .72f, tint.green * .72f, tint.blue * .72f, 1f))
        }
        setCullingMode(MaterialCullingMode.BACK)
        setDepthWrite(!transparent)
        setOpacity(if (transparent) .72f else 1f)
        setNormalScale(.65f)
    }

    private suspend fun loadAtlas(): Atlas = withContext(Dispatchers.IO) {
        fun options(color: Boolean) = TextureCreateOption().apply {
            textureEncoding = if (color) TextureEncoding.SRGB else TextureEncoding.LINEAR
            colorSpace = if (color) TextureColorSpace.SRGB else TextureColorSpace.RAW
        }
        Atlas(
            TextureResource.load("mc/packs/vanilla_spbr/base.png", LoadType.FROM_ASSETS, options(true)),
            TextureResource.load("mc/packs/vanilla_spbr/normal.png", LoadType.FROM_ASSETS, options(false)),
            TextureResource.load("mc/packs/vanilla_spbr/roughness.png", LoadType.FROM_ASSETS, options(false)),
            TextureResource.load("mc/packs/vanilla_spbr/metallic.png", LoadType.FROM_ASSETS, options(false)),
            TextureResource.load("mc/packs/vanilla_spbr/ao.png", LoadType.FROM_ASSETS, options(false)),
            TextureResource.load("mc/packs/vanilla_spbr/emissive.png", LoadType.FROM_ASSETS, options(true)),
        ).also { atlas -> resources += atlas }
    }

    fun close() {
        root.destroy(true)
        resources.forEach { runCatching { it.close() } }
        resources.clear()
        loaded = false
    }

    private data class Atlas(val base: TextureResource, val normal: TextureResource, val roughness: TextureResource, val metallic: TextureResource, val ao: TextureResource, val emissive: TextureResource) : AutoCloseable {
        override fun close() { listOf(base, normal, roughness, metallic, ao, emissive).forEach { it.close() } }
    }
}

class BeaconPulseComponent(
    val crystalMaterial: PhysicallyBasedMaterial,
    val glowMaterial: UnlitMaterial,
    val color: Color4,
    val phase: Float,
) : Component() {
    var elapsed = 0f
    override fun clone(): Component = BeaconPulseComponent(crystalMaterial, glowMaterial, color, phase).also { it.elapsed = elapsed }
}

class BeaconPulseSystem : SpatialSystem() {
    override fun update(context: SceneUpdateContext) {
        val query = EntityQueryCondition.hasComponent(BeaconPulseComponent::class.java)
        context.scene.queryEntity(query).forEach { entity ->
            val pulse = entity.components[BeaconPulseComponent::class.java] ?: return@forEach
            pulse.elapsed += context.deltaTime.coerceIn(0f, .1f)
            val wave = (.5f + .5f * sin(pulse.elapsed * 2.2f + pulse.phase)).coerceIn(0f, 1f)
            val gain = .55f + wave * .7f
            pulse.crystalMaterial.setEmissiveColor(Color4(pulse.color.red * gain, pulse.color.green * gain, pulse.color.blue * gain, 1f))
            pulse.glowMaterial.setOpacity(.10f + wave * .18f)
        }
    }
}

internal object BeaconPulseRegistry {
    private var users = 0
    fun acquire() { if (users++ == 0) SpatialSystem.register(BeaconPulseSystem::class.java) }
    fun release() { if (users > 0 && --users == 0) SpatialSystem.unregister(BeaconPulseSystem::class.java) }
}

/** Additive six-face aura, based on PicoBlocks' beacon-cell glow mesh. */
private fun beaconGlowMesh(): MeshModel {
    val positions = mutableListOf<Vector3>()
    val normals = mutableListOf<Vector3>()
    val indices = mutableListOf<Int>()
    for (axis in 0..2) for (sign in listOf(-1f, 1f)) {
        val start = positions.size
        val c = .355f
        val corners = listOf(-c to -c, c to -c, c to c, -c to c)
        for ((u, v) in corners) {
            positions += when (axis) {
                0 -> Vector3(sign * .337f, u, v)
                1 -> Vector3(u, sign * .337f, v)
                else -> Vector3(u, v, sign * .337f)
            }
            normals += when (axis) {
                0 -> Vector3(sign, 0f, 0f)
                1 -> Vector3(0f, sign, 0f)
                else -> Vector3(0f, 0f, sign)
            }
        }
        if (sign > 0f) indices += listOf(start, start + 1, start + 2, start, start + 2, start + 3)
        else indices += listOf(start + 3, start + 2, start + 1, start + 3, start + 1, start)
    }
    return MeshModel(positions, indices, normals)
}
