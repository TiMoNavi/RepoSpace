package com.example.codegraphvolumetric.p4c71ae29.visualization.dependency3d

import android.util.Log
import com.example.codegraphvolumetric.p4c71ae29.visualization.stage.SHARED_WORKBENCH_TABLETOP_Y
import com.pico.spatial.core.ecs.Entity
import com.pico.spatial.core.ecs.GaussianSplattingComponent
import com.pico.spatial.core.ecs.ModelEntity
import com.pico.spatial.core.ecs.OpacityControllerComponent
import com.pico.spatial.core.ecs.TransformComponent
import com.pico.spatial.core.ecs.resource.BlendingMode
import com.pico.spatial.core.ecs.resource.GaussianSplattingResource
import com.pico.spatial.core.ecs.resource.MeshIndexSizeType
import com.pico.spatial.core.ecs.resource.MeshResource
import com.pico.spatial.core.ecs.resource.MeshVertexAttribute
import com.pico.spatial.core.ecs.resource.MeshVertexAttributeType
import com.pico.spatial.core.ecs.resource.PhysicallyBasedMaterial
import com.pico.spatial.core.ecs.resource.PrimitiveType
import com.pico.spatial.core.ecs.resource.RawMesh
import com.pico.spatial.core.ecs.resource.RawMeshDescriptorBuilder
import com.pico.spatial.core.ecs.resource.RawMeshStreamAttribute
import com.pico.spatial.core.ecs.resource.RawMeshStreamLayout
import com.pico.spatial.core.ecs.resource.UnlitMaterial
import com.pico.spatial.core.math.Color4
import com.pico.spatial.core.math.Vector3
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

private const val ATLAS_POINT_TAG = "AtlasPointMesh"
private const val VERTEX_STRIDE_BYTES = 16
// Scaled so the 3D dependency point-cloud tree stands ~1.0 meter tall on the shared dark-fog workbench.
internal const val ATLAS_LAYOUT_SCALE = 0.185f
private const val SH_C0 = 0.2820948f

/**
 * Aligns the tree dependency root flare (`y = 0` in Atlas coordinates) with the workbench
 * tabletop in SpatialView-local coordinates. The shared Volumetric container follows the
 * startup viewpoint, so its 74 cm desk reference is 46 cm below the assumed seated eye height.
 */
internal data class AtlasStageAlignment(
    val centerX: Float,
    val pivotLocalY: Float,
    val centerZ: Float,
    val stagePivotLocalY: Float,
) {
    fun toOffsetVector(): Vector3 = Vector3(centerX, pivotLocalY, centerZ)
}

internal fun computeAtlasStageAlignment(
    scene: DependencyAtlasScene,
    tabletopY: Float = SHARED_WORKBENCH_TABLETOP_Y,
): AtlasStageAlignment {
    val count = scene.atlas.modules.size
    if (count == 0) {
        return AtlasStageAlignment(0f, 0.18f, 0f, tabletopY + 0.18f + 0.006f)
    }
    var minX = Float.POSITIVE_INFINITY
    var maxX = Float.NEGATIVE_INFINITY
    var maxY = 0.22f
    var minZ = Float.POSITIVE_INFINITY
    var maxZ = Float.NEGATIVE_INFINITY
    for (i in 0 until count) {
        val x = scene.modulePositions[i * 3] * ATLAS_LAYOUT_SCALE
        val y = scene.modulePositions[i * 3 + 1] * ATLAS_LAYOUT_SCALE
        val z = scene.modulePositions[i * 3 + 2] * ATLAS_LAYOUT_SCALE
        minX = min(minX, x); maxX = max(maxX, x)
        maxY = max(maxY, y)
        minZ = min(minZ, z); maxZ = max(maxZ, z)
    }
    val treeHeight = (maxY + 0.03f).coerceIn(0.24f, 0.34f)
    val halfHeight = treeHeight * 0.5f
    return AtlasStageAlignment(
        centerX = (minX + maxX) * 0.5f,
        pivotLocalY = halfHeight,
        centerZ = (minZ + maxZ) * 0.5f,
        stagePivotLocalY = tabletopY + halfHeight + 0.006f,
    )
}

/**
 * Node-grouped zero-triangle `RawMesh(PrimitiveType.POINTS)` rig for Project 2 (Tree Code Dependency).
 *
 * Performance design:
 * - Points are partitioned once off-thread/init by owning `moduleIndex` (+ cross-module dotted dependency threads),
 *   creating ~N static child entities (one per module + trunk/threads) instead of rewriting 25k+ vertices on CPU.
 * - Low-weight modules or unfocused subtrees can be dimmed/skipped at the entity level (`setFocusedModule` /
 *   `setLodCompact`) in O(modules) with zero per-frame vertex buffer churn.
 * - Preserves Z-depth warm/cool atmospheric color grading and inner-core anti-whiteout radial relief.
 */
internal class AtlasNodePointRig(
    val root: Entity,
    val moduleGroups: List<ModulePointGroup>,
    val threadGroup: ModulePointGroup?,
    val totalActivePoints: Int,
    private val driftBeaconResources: List<AutoCloseable> = emptyList(),
    private val driftBeaconEntities: List<Entity> = emptyList(),
) {
    data class ModulePointGroup(
        val moduleIndex: Int,
        val weightRank01: Float,
        val entity: ModelEntity,
        val mesh: MeshResource,
        val material: UnlitMaterial,
        val pointCount: Int,
        val driftState: String = "none",
    )

    private var visible = true
    private var compactLod = false
    private var focusedModuleIndex: Int? = null

    fun setState(showPoints: Boolean, lodCompact: Boolean, focusedModule: Int?) {
        if (visible == showPoints && compactLod == lodCompact && focusedModuleIndex == focusedModule) return
        visible = showPoints
        compactLod = lodCompact
        focusedModuleIndex = focusedModule
        applyVisibilityAndWeights()
    }

    private fun applyVisibilityAndWeights() {
        val rootScale = if (visible) 1f else 0.0001f
        root.components.get<TransformComponent>()?.setScaleVector(Vector3(rootScale))
        if (!visible) return

        val focus = focusedModuleIndex
        for (group in moduleGroups) {
            // Weight-based LOD: skip minor leaf haze clusters (< 0.16 weight) when compact LOD is active
            val skipByLod = compactLod && group.weightRank01 < 0.16f && group.moduleIndex != focus
            if (skipByLod) {
                group.entity.components.get<TransformComponent>()?.setScaleVector(Vector3(0.0001f))
                continue
            }
            group.entity.components.get<TransformComponent>()?.setScaleVector(Vector3(1f))
            val driftBoost = when (group.driftState) {
                "red" -> 2.4f
                "light_red" -> 1.45f
                else -> 1f
            }
            val gain = when {
                focus == null -> driftBoost
                group.moduleIndex == focus -> 1.35f * driftBoost
                else -> 0.24f
            }
            if (group.driftState == "red") {
                group.material.setBaseColor(Color4(gain * 1.35f, gain * 0.35f, gain * 0.45f, 1f))
            } else {
                group.material.setBaseColor(Color4(gain, gain, gain, 1f))
            }
        }
        threadGroup?.let { tg ->
            val threadScale = if (compactLod && focus == null) 0.0001f else 1f
            tg.entity.components.get<TransformComponent>()?.setScaleVector(Vector3(threadScale))
            val gain = if (focus == null) 0.85f else 0.35f
            tg.material.setBaseColor(Color4(gain, gain, gain, 1f))
        }
    }

    fun dispose() {
        moduleGroups.forEach { group ->
            group.entity.removeFromParent()
            if (group.entity.valid) group.entity.destroy()
            if (group.mesh.valid) group.mesh.close()
            if (group.material.valid) group.material.close()
        }
        threadGroup?.let { tg ->
            tg.entity.removeFromParent()
            if (tg.entity.valid) tg.entity.destroy()
            if (tg.mesh.valid) tg.mesh.close()
            if (tg.material.valid) tg.material.close()
        }
        driftBeaconEntities.forEach { entity ->
            entity.removeFromParent()
            if (entity.valid) entity.destroy()
        }
        driftBeaconResources.forEach { res -> runCatching { res.close() } }
        root.removeFromParent()
        if (root.valid) root.destroy()
    }
}

internal fun createAtlasNodePointRig(
    scene: DependencyAtlasScene,
    centerOffset: Vector3,
): AtlasNodePointRig {
    val points = scene.pointVertices
    val pointCount = scene.pointCount
    require(points.size == pointCount * ATLAS_POINT_STRIDE) {
        "Atlas point buffer size does not match point count"
    }

    val moduleCount = scene.atlas.modules.size
    val locByModule = IntArray(moduleCount)
    scene.atlas.files.forEach { file ->
        if (file.moduleIndex in 0 until moduleCount) locByModule[file.moduleIndex] += file.loc
    }
    val rawWeights = FloatArray(moduleCount) { idx ->
        val mod = scene.atlas.modules[idx]
        val trunkBoost = if (idx == scene.trunkIndex) 2.5f else 1f
        (sqrt((locByModule[idx] + 80).toFloat()) + mod.fanIn * 5f + mod.fanOut * 2f) * trunkBoost
    }
    val maxWeight = (rawWeights.maxOrNull() ?: 1f).coerceAtLeast(1f)

    // Partition kept point indices by owning module (-1 = subtle tabletop root dust)
    val buckets = Array(moduleCount + 1) { IntArrayList() }
    var minZ = Float.POSITIVE_INFINITY
    var maxZ = Float.NEGATIVE_INFINITY
    for (index in 0 until pointCount) {
        val source = index * ATLAS_POINT_STRIDE
        val owner = points[source + 9].toInt()
        val alpha = points[source + 7]
        val phase = points[source + 8]
        // Prune 35% of ultra-faint duplicate LOC haze to reduce additive overdraw while keeping full tree silhouette
        if (owner >= 0 && alpha < 0.21f && phase > 0.64f) continue
        if (owner < 0 && phase > 0.45f) continue

        val z = points[source + 2] * ATLAS_LAYOUT_SCALE - centerOffset.z
        minZ = min(minZ, z)
        maxZ = max(maxZ, z)
        val bucketIdx = if (owner in 0 until moduleCount) owner else moduleCount
        buckets[bucketIdx].add(index)
    }
    val zSpan = (maxZ - minZ).coerceAtLeast(0.05f)

    val root = Entity().apply {
        setName("tree_dependency_point_rig")
        components.set(TransformComponent())
    }
    val groups = ArrayList<AtlasNodePointRig.ModulePointGroup>(moduleCount + 1)
    var totalKept = 0

    for (bucketIdx in buckets.indices) {
        val list = buckets[bucketIdx]
        if (list.size == 0) continue
        val moduleIdx = if (bucketIdx < moduleCount) bucketIdx else -1
        val weight01 = if (moduleIdx >= 0) {
            (rawWeights[moduleIdx] / maxWeight).coerceIn(0.05f, 1f)
        } else {
            0.30f
        }
        val mesh = buildRawPointMeshFromIndices(
            meshName = "atlas-tree-mod-$moduleIdx-${list.size}",
            points = points,
            indices = list.data,
            keptCount = list.size,
            centerOffset = centerOffset,
            minZ = minZ,
            zSpan = zSpan,
        )
        val modDrift = if (moduleIdx >= 0) scene.atlas.modules[moduleIdx].driftState else "none"
        val initGain = when (modDrift) {
            "red" -> 2.4f
            "light_red" -> 1.45f
            else -> 1f
        }
        val material = UnlitMaterial.create(BlendingMode.ADD).apply {
            if (modDrift == "red") {
                setBaseColor(Color4(initGain * 1.35f, initGain * 0.35f, initGain * 0.45f, 1f))
            } else {
                setBaseColor(Color4(initGain, initGain, initGain, 1f))
            }
            setDepthWrite(false)
            setApplyToneMapping(false)
        }
        val entity = ModelEntity(mesh, material).apply {
            setName("atlas_module_points_$moduleIdx")
            components.set(TransformComponent())
        }
        root.addChild(entity)
        groups += AtlasNodePointRig.ModulePointGroup(
            moduleIndex = moduleIdx,
            weightRank01 = weight01,
            entity = entity,
            mesh = mesh,
            material = material,
            pointCount = list.size,
            driftState = modDrift,
        )
        totalKept += list.size
    }

    // Sample non-tree cross-module dependency curves (`importLinePositions`) as zero-triangle dotted point streams
    val threadGroup = buildCrossModuleThreadPointGroup(scene, centerOffset, minZ, zSpan)?.also { tg ->
        root.addChild(tg.entity)
        totalKept += tg.pointCount
    }

    // Metallic PBR core + high-emission additive red bloom beacons for drifted modules
    val beaconEntities = ArrayList<Entity>()
    val beaconResources = ArrayList<AutoCloseable>()
    val driftedIndices = scene.atlas.modules.indices.filter {
        val s = scene.atlas.modules[it].driftState
        s == "red" || s == "light_red"
    }
    if (driftedIndices.isNotEmpty()) {
        val coreSphere = MeshResource.createSphere(0.024f)
        val innerGlowSphere = MeshResource.createSphere(0.042f)
        val outerBloomSphere = MeshResource.createSphere(0.068f)
        beaconResources += AutoCloseable { if (coreSphere.valid) coreSphere.close() }
        beaconResources += AutoCloseable { if (innerGlowSphere.valid) innerGlowSphere.close() }
        beaconResources += AutoCloseable { if (outerBloomSphere.valid) outerBloomSphere.close() }

        for (modIdx in driftedIndices) {
            val isRed = scene.atlas.modules[modIdx].driftState == "red"
            val pos = Vector3(
                scene.modulePositions[modIdx * 3] * ATLAS_LAYOUT_SCALE - centerOffset.x,
                scene.modulePositions[modIdx * 3 + 1] * ATLAS_LAYOUT_SCALE - centerOffset.y,
                scene.modulePositions[modIdx * 3 + 2] * ATLAS_LAYOUT_SCALE - centerOffset.z,
            )
            // 1) Metallic PBR orb with strong self-emissive crimson radiance
            val metalMat = PhysicallyBasedMaterial.create(BlendingMode.OPAQUE).apply {
                setBaseColor(if (isRed) Color4(0.95f, 0.08f, 0.16f, 1f) else Color4(0.85f, 0.36f, 0.42f, 1f))
                setMetallic(0.90f)
                setRoughness(0.14f)
                setEmissiveColor(if (isRed) Color4(3.2f, 0.18f, 0.32f, 1f) else Color4(1.1f, 0.38f, 0.44f, 1f))
            }
            beaconResources += AutoCloseable { if (metalMat.valid) metalMat.close() }
            val metalOrb = ModelEntity(coreSphere, metalMat).apply {
                setName("drift_metallic_core_$modIdx")
                components.get<TransformComponent>()?.setPosition(pos)
                    ?: components.set(TransformComponent().setPosition(pos))
            }
            root.addChild(metalOrb)
            beaconEntities += metalOrb

            // 2) Bright self-emissive additive inner plasma halo
            val hotGlowMat = UnlitMaterial.create(BlendingMode.ADD).apply {
                setBaseColor(if (isRed) Color4(2.8f, 0.22f, 0.36f, 1f) else Color4(1.1f, 0.42f, 0.48f, 1f))
                setOpacity(if (isRed) 0.78f else 0.42f)
                setDepthWrite(false)
                setApplyToneMapping(false)
            }
            beaconResources += AutoCloseable { if (hotGlowMat.valid) hotGlowMat.close() }
            val hotHalo = ModelEntity(innerGlowSphere, hotGlowMat).apply {
                setName("drift_emissive_halo_$modIdx")
                components.get<TransformComponent>()?.setPosition(pos)
                    ?: components.set(TransformComponent().setPosition(pos))
            }
            root.addChild(hotHalo)
            beaconEntities += hotHalo

            // 3) Wide volumetric crimson outer bloom
            val bloomMat = UnlitMaterial.create(BlendingMode.ADD).apply {
                setBaseColor(if (isRed) Color4(2.2f, 0.10f, 0.22f, 1f) else Color4(0.85f, 0.30f, 0.36f, 1f))
                setOpacity(if (isRed) 0.38f else 0.20f)
                setDepthWrite(false)
                setApplyToneMapping(false)
            }
            beaconResources += AutoCloseable { if (bloomMat.valid) bloomMat.close() }
            val outerBloom = ModelEntity(outerBloomSphere, bloomMat).apply {
                setName("drift_emissive_bloom_$modIdx")
                components.get<TransformComponent>()?.setPosition(pos)
                    ?: components.set(TransformComponent().setPosition(pos))
            }
            root.addChild(outerBloom)
            beaconEntities += outerBloom
        }
    }

    Log.i(
        ATLAS_POINT_TAG,
        "created node-grouped tree RawMesh(POINTS) groups=${groups.size} kept=$totalKept/$pointCount driftedBeacons=${driftedIndices.size}",
    )
    return AtlasNodePointRig(
        root = root,
        moduleGroups = groups,
        threadGroup = threadGroup,
        totalActivePoints = totalKept,
        driftBeaconResources = beaconResources,
        driftBeaconEntities = beaconEntities,
    )
}

private fun buildRawPointMeshFromIndices(
    meshName: String,
    points: FloatArray,
    indices: IntArray,
    keptCount: Int,
    centerOffset: Vector3,
    minZ: Float,
    zSpan: Float,
): MeshResource {
    val descriptor = RawMeshDescriptorBuilder().use { builder ->
        builder
            .streamLayout(RawMeshStreamLayout(bufferSlot = 0, stride = VERTEX_STRIDE_BYTES))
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
            .vertexCount(keptCount)
            .indexCount(keptCount)
            .indexType(MeshIndexSizeType.UNSIGNED_INT)
            .addSubMesh(
                indexStart = 0,
                indexCount = keptCount,
                materialIndex = 0,
                name = meshName,
                primitiveType = PrimitiveType.POINTS,
            )
            .build()
    }

    return descriptor.use { meshDescriptor ->
        RawMesh.create(meshDescriptor).use { rawMesh ->
            check(rawMesh.populateVertexBuffer(bufferSlot = 0) { buffer ->
                for (outIdx in 0 until keptCount) {
                    val index = indices[outIdx]
                    val source = index * ATLAS_POINT_STRIDE
                    val target = outIdx * VERTEX_STRIDE_BYTES

                    val px = points[source] * ATLAS_LAYOUT_SCALE - centerOffset.x
                    val py = points[source + 1] * ATLAS_LAYOUT_SCALE - centerOffset.y
                    val pz = points[source + 2] * ATLAS_LAYOUT_SCALE - centerOffset.z
                    buffer.putFloat(target, px)
                    buffer.putFloat(target + 4, py)
                    buffer.putFloat(target + 8, pz)

                    val pointSize = points[source + 6]
                    val alpha = points[source + 7]
                    val radialDist = sqrt(px * px + pz * pz)
                    val radialRelief = (0.34f + 0.66f * (radialDist / 0.16f).coerceIn(0f, 1f))
                    val depth01 = ((pz - minZ) / zSpan).coerceIn(0f, 1f)
                    val isAnchorPoint = pointSize >= 5.2f
                    val baseEnergy = if (isAnchorPoint) {
                        0.46f + min(0.38f, pointSize * 0.032f)
                    } else {
                        (0.065f + alpha * 0.24f) * radialRelief
                    }
                    val energy = (baseEnergy * (0.62f + 0.54f * depth01)).coerceIn(0.025f, 0.86f)

                    val warmMix = (depth01 - 0.5f) * 0.20f
                    val r = (points[source + 3] * 1.08f + warmMix.coerceAtLeast(0f)) * energy
                    val g = (points[source + 4] * 0.98f + warmMix * 0.25f) * energy
                    val b = (points[source + 5] * 1.10f + (-warmMix).coerceAtLeast(0f) * 1.15f) * energy

                    buffer.put(target + 12, toByte(r))
                    buffer.put(target + 13, toByte(g))
                    buffer.put(target + 14, toByte(b))
                    buffer.put(target + 15, 0xFF.toByte())
                }
                true
            }) { "PICO rejected the Atlas point vertex buffer" }

            check(rawMesh.populateIndicesBuffer { buffer ->
                for (outIdx in 0 until keptCount) buffer.putInt(outIdx * 4, outIdx)
                true
            }) { "PICO rejected the Atlas point index buffer" }

            MeshResource.createWithRawMesh(rawMesh, meshName)
        }
    }
}

private fun buildCrossModuleThreadPointGroup(
    scene: DependencyAtlasScene,
    centerOffset: Vector3,
    minZ: Float,
    zSpan: Float,
): AtlasNodePointRig.ModulePointGroup? {
    val lines = scene.importLinePositions
    val segmentCount = lines.size / 6
    if (segmentCount <= 0) return null
    val samplesPerSeg = 3
    val totalPoints = min(6_000, segmentCount * samplesPerSeg)
    val actualSegments = totalPoints / samplesPerSeg
    if (actualSegments <= 0) return null
    val count = actualSegments * samplesPerSeg

    val descriptor = RawMeshDescriptorBuilder().use { builder ->
        builder
            .streamLayout(RawMeshStreamLayout(bufferSlot = 0, stride = VERTEX_STRIDE_BYTES))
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
                name = "atlas-cross-module-thread-points",
                primitiveType = PrimitiveType.POINTS,
            )
            .build()
    }

    val mesh = descriptor.use { meshDescriptor ->
        RawMesh.create(meshDescriptor).use { rawMesh ->
            check(rawMesh.populateVertexBuffer(bufferSlot = 0) { buffer ->
                var outIdx = 0
                for (seg in 0 until actualSegments) {
                    val base = seg * 6
                    val ax = lines[base] * ATLAS_LAYOUT_SCALE - centerOffset.x
                    val ay = lines[base + 1] * ATLAS_LAYOUT_SCALE - centerOffset.y
                    val az = lines[base + 2] * ATLAS_LAYOUT_SCALE - centerOffset.z
                    val bx = lines[base + 3] * ATLAS_LAYOUT_SCALE - centerOffset.x
                    val by = lines[base + 4] * ATLAS_LAYOUT_SCALE - centerOffset.y
                    val bz = lines[base + 5] * ATLAS_LAYOUT_SCALE - centerOffset.z
                    for (s in 0 until samplesPerSeg) {
                        val t = (s + 0.5f) / samplesPerSeg
                        val px = ax + (bx - ax) * t
                        val py = ay + (by - ay) * t
                        val pz = az + (bz - az) * t
                        val target = outIdx * VERTEX_STRIDE_BYTES
                        buffer.putFloat(target, px)
                        buffer.putFloat(target + 4, py)
                        buffer.putFloat(target + 8, pz)
                        val depth01 = ((pz - minZ) / zSpan).coerceIn(0f, 1f)
                        val energy = 0.14f + 0.14f * depth01
                        buffer.put(target + 12, toByte(0.56f * energy))
                        buffer.put(target + 13, toByte(0.80f * energy))
                        buffer.put(target + 14, toByte(1.00f * energy))
                        buffer.put(target + 15, 0xFF.toByte())
                        outIdx++
                    }
                }
                true
            }) { "PICO rejected thread point vertex buffer" }
            check(rawMesh.populateIndicesBuffer { buffer ->
                for (i in 0 until count) buffer.putInt(i * 4, i)
                true
            }) { "PICO rejected thread point index buffer" }
            MeshResource.createWithRawMesh(rawMesh, "atlas-thread-points-$count")
        }
    }
    val mat = UnlitMaterial.create(BlendingMode.ADD).apply {
        setBaseColor(Color4(0.85f, 0.85f, 0.85f, 1f))
        setDepthWrite(false)
        setApplyToneMapping(false)
    }
    val entity = ModelEntity(mesh, mat).apply {
        setName("atlas_cross_module_threads")
        components.set(TransformComponent())
    }
    return AtlasNodePointRig.ModulePointGroup(
        moduleIndex = -2,
        weightRank01 = 0.5f,
        entity = entity,
        mesh = mesh,
        material = mat,
        pointCount = count,
    )
}

private class IntArrayList(initialCapacity: Int = 256) {
    var data = IntArray(initialCapacity)
        private set
    var size = 0
        private set

    fun add(value: Int) {
        if (size == data.size) {
            data = data.copyOf(data.size * 2)
        }
        data[size++] = value
    }
}

/**
 * Encodes anisotropic 3D Gaussian splats in memory (.ply binary_little_endian, zero triangles)
 * so module galaxy cores, file clusters, and Bézier particle streams render with true 3D thickness
 * and soft optical glow without any triangle billboard conversion.
 */
internal fun buildAtlasGaussianPlyBuffer(
    points: FloatArray,
    pointCount: Int,
    centerOffset: Vector3,
): Pair<ByteBuffer, Int> {
    val selected = IntArray(pointCount)
    var splatCount = 0
    for (index in 0 until pointCount) {
        val source = index * ATLAS_POINT_STRIDE
        val owner = points[source + 9].toInt()
        if (owner < 0) continue
        val pointSize = points[source + 6]
        val alpha = points[source + 7]
        val phase = points[source + 8]
        val ax = points[source + 10]
        val ay = points[source + 11]
        val az = points[source + 12]
        val hasAxis = (ax * ax + ay * ay + az * az) > 0.02f
        // Sparse volumetric 3DGS accents (~6k splats) so cores & streams glow with depth without whiteout
        val keep = when {
            pointSize >= 5.2f -> true
            hasAxis -> (index % 7 == 0)
            alpha >= 0.70f -> (index % 9 == 0)
            else -> phase < 0.045f
        }
        if (keep) selected[splatCount++] = index
    }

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

    // 17 float properties * 4 bytes = 68 bytes per vertex
    val vertexBytes = 17 * 4
    val buffer = ByteBuffer.allocateDirect(header.size + splatCount * vertexBytes)
        .order(ByteOrder.LITTLE_ENDIAN)
    buffer.put(header)

    for (i in 0 until splatCount) {
        val source = selected[i] * ATLAS_POINT_STRIDE
        val px = points[source] * ATLAS_LAYOUT_SCALE - centerOffset.x
        val py = points[source + 1] * ATLAS_LAYOUT_SCALE - centerOffset.y
        val pz = points[source + 2] * ATLAS_LAYOUT_SCALE - centerOffset.z

        val pointSize = points[source + 6]
        val alpha = points[source + 7]
        val isMajorCore = pointSize >= 10f
        val isFileCluster = pointSize >= 4.8f && !isMajorCore

        val boost = when {
            isMajorCore -> 1.05f
            isFileCluster -> 0.96f
            else -> 0.88f
        }
        val cr = (points[source + 3] * boost).coerceIn(0.02f, 1.05f)
        val cg = (points[source + 4] * boost).coerceIn(0.02f, 1.05f)
        val cb = (points[source + 5] * boost).coerceIn(0.02f, 1.05f)

        val fDc0 = (cr - 0.5f) / SH_C0
        val fDc1 = (cg - 0.5f) / SH_C0
        val fDc2 = (cb - 0.5f) / SH_C0

        val targetOpacity = when {
            isMajorCore -> 0.14f
            isFileCluster -> 0.085f
            else -> (alpha * 0.075f).coerceIn(0.025f, 0.075f)
        }
        val logitOpacity = ln(targetOpacity / (1f - targetOpacity))

        val baseRadiusMeters = when {
            isMajorCore -> (0.0068f + (pointSize - 10f).coerceAtLeast(0f) * 0.00030f)
            isFileCluster -> 0.0030f
            else -> (0.0013f + pointSize * 0.00028f)
        }

        val ax = points[source + 10]
        val ay = points[source + 11]
        val az = points[source + 12]
        val axisLen = sqrt(ax * ax + ay * ay + az * az)

        val sx: Float
        val sy: Float
        val sz: Float
        val qw: Float
        val qx: Float
        val qy: Float
        val qz: Float

        if (axisLen > 0.05f) {
            val stretch = (1f + axisLen * 1.15f).coerceIn(1.2f, 3.2f)
            sx = ln((baseRadiusMeters * 0.78f).coerceAtLeast(0.0008f))
            sy = ln((baseRadiusMeters * stretch).coerceAtLeast(0.0010f))
            sz = ln((baseRadiusMeters * 0.78f).coerceAtLeast(0.0008f))
            val q = quatFromYTo(ax / axisLen, ay / axisLen, az / axisLen)
            qw = q[0]; qx = q[1]; qy = q[2]; qz = q[3]
        } else {
            val logR = ln(baseRadiusMeters.coerceAtLeast(0.0008f))
            sx = logR; sy = logR; sz = logR
            qw = 1f; qx = 0f; qy = 0f; qz = 0f
        }

        buffer.putFloat(px)
        buffer.putFloat(py)
        buffer.putFloat(pz)
        buffer.putFloat(0f)
        buffer.putFloat(0f)
        buffer.putFloat(0f)
        buffer.putFloat(fDc0)
        buffer.putFloat(fDc1)
        buffer.putFloat(fDc2)
        buffer.putFloat(logitOpacity)
        buffer.putFloat(sx)
        buffer.putFloat(sy)
        buffer.putFloat(sz)
        buffer.putFloat(qw)
        buffer.putFloat(qx)
        buffer.putFloat(qy)
        buffer.putFloat(qz)
    }
    buffer.flip()
    return buffer to splatCount
}

internal fun createAtlasGaussianEntity(
    resource: GaussianSplattingResource,
    splatCount: Int,
): AtlasGaussianEntity {
    val entity = Entity().apply {
        components.set(TransformComponent())
        components.set(
            GaussianSplattingComponent().apply {
                gaussianSplattingResource = resource
                enablePerformanceMode = true
            },
        )
        components.set(OpacityControllerComponent(0.32f))
    }
    Log.i(ATLAS_POINT_TAG, "attached GaussianSplatting point cloud splats=$splatCount triangles=0")
    return AtlasGaussianEntity(entity, resource, splatCount)
}

private fun quatFromYTo(dx: Float, dy: Float, dz: Float): FloatArray {
    if (dy > 0.9995f) return floatArrayOf(1f, 0f, 0f, 0f)
    if (dy < -0.9995f) return floatArrayOf(0f, 1f, 0f, 0f)
    // cross((0,1,0), (dx,dy,dz)) = (dz, 0, -dx)
    val cx = dz
    val cz = -dx
    val w = 1f + dy
    val norm = sqrt(w * w + cx * cx + cz * cz).coerceAtLeast(1e-6f)
    return floatArrayOf(w / norm, cx / norm, 0f, cz / norm)
}

private fun toByte(value: Float) = (value.coerceIn(0f, 1f) * 255f).toInt().toByte()

internal data class AtlasPointEntity(
    val entity: ModelEntity,
    val mesh: MeshResource,
    val material: UnlitMaterial,
    val activePointCount: Int,
) {
    fun setVisible(visible: Boolean) {
        val scale = if (visible) 1f else 0.0001f
        entity.components.get<TransformComponent>()?.setScaleVector(Vector3(scale))
            ?: entity.components.set(TransformComponent().setScaleVector(Vector3(scale)))
    }
}

internal data class AtlasGaussianEntity(
    val entity: Entity,
    val resource: GaussianSplattingResource,
    val splatCount: Int,
) {
    fun setVisible(visible: Boolean) {
        entity.components.get<OpacityControllerComponent>()?.opacity = if (visible) 0.92f else 0f
        val scale = if (visible) 1f else 0.0001f
        entity.components.get<TransformComponent>()?.setScaleVector(Vector3(scale))
    }

    fun dispose() {
        entity.removeFromParent()
        if (entity.valid) entity.destroy()
        if (resource.valid) resource.close()
    }
}
