package com.example.codegraphvolumetric.p4c71ae29.visualization.galaxy3d

import android.util.Log
import com.example.codegraphvolumetric.p4c71ae29.visualization.dependency3d.AtlasGaussianEntity
import com.example.codegraphvolumetric.p4c71ae29.visualization.dependency3d.createAtlasGaussianEntity
import com.example.codegraphvolumetric.p4c71ae29.visualization.stage.SHARED_WORKBENCH_TABLETOP_Y
import com.example.codegraphvolumetric.p4c71ae29.visualization.stage.SharedWorkbenchStage
import com.pico.spatial.core.ecs.Entity
import com.pico.spatial.core.ecs.ModelEntity
import com.pico.spatial.core.ecs.TransformComponent
import com.pico.spatial.core.ecs.resource.BlendingMode
import com.pico.spatial.core.ecs.resource.GaussianSplattingResource
import com.pico.spatial.core.ecs.resource.MeshIndexSizeType
import com.pico.spatial.core.ecs.resource.MeshResource
import com.pico.spatial.core.ecs.resource.MeshVertexAttribute
import com.pico.spatial.core.ecs.resource.MeshVertexAttributeType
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
import java.util.Random
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.hypot
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt
import org.json.JSONArray
import org.json.JSONObject

private const val GALAXY_TAG = "PicoGalaxyNebula"
private const val GALAXY_VERTEX_STRIDE_BYTES = 16
private const val GALAXY_POINT_STRIDE = 8 // localX, localY, localZ, r, g, b, size, worldZ
private const val SH_C0 = 0.2820948f

// Web galaxy-3d reference sphere radius R0 = 14.0 -> scaled to PICO meters (~0.203m radius, ~0.49m outer shell diameter)
internal const val GALAXY_WEB_R0 = 14.0f
internal const val GALAXY_STAGE_SCALE = 0.0145f
internal const val GALAXY_R0_METERS = GALAXY_WEB_R0 * GALAXY_STAGE_SCALE
internal const val GALAXY_STAGE_PIVOT_Y = SHARED_WORKBENCH_TABLETOP_Y + 0.265f

internal data class GalaxyDiagramMeta(
    val title: String,
    val projectName: String,
    val fileCount: Int,
    val galaxyCount: Int,
    val starCount: Int,
    val cycleCount: Int,
    val datasetLabel: String,
)

internal data class GalaxySystemDef(
    val id: String,
    val name: String,
    val dx: Float,
    val dy: Float,
    val dr: Float,
    val size: Float,
    val isBlackhole: Boolean,
    val isGhost: Boolean,
    val planetCount: Int,
)

internal data class GalaxySubGroupDef(
    val id: String,
    val name: String,
    val dx: Float,
    val dy: Float,
    val dr: Float,
    val subScale: Float,
    val miniStars: Int,
    val systems: List<GalaxySystemDef>,
    val childGroups: List<GalaxySubGroupDef>,
)

internal data class GalaxyClusterDef(
    val id: String,
    val name: String,
    val colorHex: String,
    val colorRgb: FloatArray,
    val latDeg: Float,
    val lonDeg: Float,
    val isGrand: Boolean,
    val scaleFactor: Float,
    val ellipticity: Float,
    val tilt: Float,
    val starCount: Int,
    val groups: List<GalaxySubGroupDef>,
    val internalArcs: List<Pair<String, String>>,
)

internal data class GalaxyRedViolationDef(
    val fromId: String,
    val toId: String,
    val label: String,
)

internal data class GalaxyDiagramDocument(
    val meta: GalaxyDiagramMeta,
    val clusters: List<GalaxyClusterDef>,
    val redViolations: List<GalaxyRedViolationDef>,
)

internal data class GalaxyAnchorLabel(
    val galaxyIndex: Int,
    val id: String,
    val attachmentId: String,
    val name: String,
    val detail: String,
    val centerMeters: Vector3,
    val labelOffsetMeters: Float,
    val isGrand: Boolean,
)

internal data class SampledGalaxyBucket(
    val galaxyIndex: Int,
    val id: String,
    val name: String,
    val centerMeters: Vector3,
    val homeUnit: Vector3,
    val radiusMeters: Float,
    val colorRgb: FloatArray,
    val weight01: Float,
    val subClusterCount: Int,
    val starSystemCount: Int,
    val localPoints: FloatArray, // stride GALAXY_POINT_STRIDE, relative to centerMeters
    val pointCount: Int,
)

internal class BuiltGalaxyNebulaScene(
    val document: GalaxyDiagramDocument,
    val galaxyBuckets: List<SampledGalaxyBucket>,
    val structuralArcPoints: FloatArray, // stride GALAXY_POINT_STRIDE, relative to sphere origin (0,0,0)
    val structuralArcPointCount: Int,
    val gravityWells: List<GravityWellSource>,
    val labels: List<GalaxyAnchorLabel>,
    val minZ: Float,
    val zSpan: Float,
    val totalPointCount: Int,
)

internal class PreparedGalaxyNebula(
    val built: BuiltGalaxyNebulaScene,
    val gravityShells: PreparedGravityShellBitmaps,
    val gaussianResource: GaussianSplattingResource?,
    val gaussianSplatCount: Int,
    val sourceTag: String,
)

internal object GalaxyNebulaDecoder {
    fun decode(rawJson: String): GalaxyDiagramDocument {
        val root = JSONObject(rawJson)
        val metaObj = root.optJSONObject("meta") ?: JSONObject()
        val liveObj = root.optJSONObject("liveDataset") ?: root
        val clustersJson = liveObj.optJSONArray("clustersDef") ?: JSONArray()
        val clusters = ArrayList<GalaxyClusterDef>(clustersJson.length())
        for (i in 0 until clustersJson.length()) {
            val obj = clustersJson.optJSONObject(i) ?: continue
            val hex = obj.optString("color", "#38c8ff")
            clusters += GalaxyClusterDef(
                id = obj.optString("id", "gal-$i"),
                name = obj.optString("name", "星系 ${i + 1}"),
                colorHex = hex,
                colorRgb = parseHexRgb(hex),
                latDeg = obj.optDouble("lat", 0.0).toFloat(),
                lonDeg = obj.optDouble("lon", 0.0).toFloat(),
                isGrand = obj.optBoolean("isGrand", false),
                scaleFactor = obj.optDouble("scaleFactor", 1.0).toFloat().coerceIn(0.5f, 2.2f),
                ellipticity = obj.optDouble("ellipticity", 1.15).toFloat().coerceIn(0.7f, 1.8f),
                tilt = obj.optDouble("tilt", 0.0).toFloat(),
                starCount = obj.optInt("starCount", 340).coerceIn(80, 1400),
                groups = decodeGroups(obj.optJSONArray("groups")),
                internalArcs = decodeArcPairs(obj.optJSONArray("internalArcs")),
            )
        }
        val redArr = liveObj.optJSONArray("redViolations") ?: JSONArray()
        val redViolations = ArrayList<GalaxyRedViolationDef>(redArr.length())
        for (i in 0 until redArr.length()) {
            val r = redArr.optJSONObject(i) ?: continue
            val from = r.optString("from", "")
            val to = r.optString("to", "")
            if (from.isNotBlank() && to.isNotBlank()) {
                redViolations += GalaxyRedViolationDef(
                    fromId = from,
                    toId = to,
                    label = r.optString("label", "循环越权依赖"),
                )
            }
        }
        return GalaxyDiagramDocument(
            meta = GalaxyDiagramMeta(
                title = metaObj.optString("title", "星系知识图谱 3D"),
                projectName = metaObj.optString("projectName", "archify"),
                fileCount = metaObj.optInt("fileCount", 0),
                galaxyCount = metaObj.optInt("galaxyCount", clusters.size),
                starCount = metaObj.optInt("starCount", 0),
                cycleCount = metaObj.optInt("cycleCount", redViolations.size),
                datasetLabel = liveObj.optString("label", "星系图谱"),
            ),
            clusters = clusters,
            redViolations = redViolations,
        )
    }

    private fun decodeGroups(arr: JSONArray?): List<GalaxySubGroupDef> {
        if (arr == null) return emptyList()
        val list = ArrayList<GalaxySubGroupDef>(arr.length())
        for (i in 0 until arr.length()) {
            val g = arr.optJSONObject(i) ?: continue
            val sysArr = g.optJSONArray("systems")
            val systems = ArrayList<GalaxySystemDef>(sysArr?.length() ?: 0)
            if (sysArr != null) {
                for (sIdx in 0 until sysArr.length()) {
                    val s = sysArr.optJSONObject(sIdx) ?: continue
                    val id = s.optString("id", "sys-$i-$sIdx")
                    systems += GalaxySystemDef(
                        id = id,
                        name = s.optString("name", id),
                        dx = s.optDouble("dx", 0.0).toFloat(),
                        dy = s.optDouble("dy", 0.0).toFloat(),
                        dr = s.optDouble("dr", 0.0).toFloat(),
                        size = s.optDouble("size", 0.55).toFloat().coerceIn(0.25f, 1.5f),
                        isBlackhole = s.optBoolean("isBlackhole", false) || id == "sys-blackhole",
                        isGhost = s.optBoolean("isGhost", false),
                        planetCount = s.optJSONArray("planets")?.length() ?: 0,
                    )
                }
            }
            list += GalaxySubGroupDef(
                id = g.optString("id", "grp-$i"),
                name = g.optString("name", "星团 ${i + 1}"),
                dx = g.optDouble("dx", 0.0).toFloat(),
                dy = g.optDouble("dy", 0.0).toFloat(),
                dr = g.optDouble("dr", 0.0).toFloat(),
                subScale = g.optDouble("subScale", 0.72).toFloat().coerceIn(0.4f, 1.35f),
                miniStars = g.optInt("miniStars", 65).coerceIn(20, 240),
                systems = systems,
                childGroups = decodeGroups(g.optJSONArray("groups")),
            )
        }
        return list
    }

    private fun decodeArcPairs(arr: JSONArray?): List<Pair<String, String>> {
        if (arr == null) return emptyList()
        val out = ArrayList<Pair<String, String>>(arr.length())
        for (i in 0 until arr.length()) {
            val pair = arr.optJSONArray(i) ?: continue
            if (pair.length() >= 2) {
                val a = pair.optString(0, "")
                val b = pair.optString(1, "")
                if (a.isNotBlank() && b.isNotBlank()) out += a to b
            }
        }
        return out
    }

    private fun parseHexRgb(hex: String): FloatArray {
        val cleaned = hex.trim().removePrefix("#")
        val rgb = cleaned.toLongOrNull(16)?.toInt() ?: 0x38C8FF
        return floatArrayOf(
            ((rgb ushr 16) and 0xFF) / 255f,
            ((rgb ushr 8) and 0xFF) / 255f,
            (rgb and 0xFF) / 255f,
        )
    }
}

internal object GalaxyNebulaSceneBuilder {
    private const val FLAT_Y = 0.62f
    private val SHELL_R = floatArrayOf(1.0f, 0.76f, 0.60f)
    private val INNER_ARC_SHELLS = floatArrayOf(
        0.76f * GALAXY_WEB_R0,
        0.60f * GALAXY_WEB_R0,
        0.45f * GALAXY_WEB_R0,
    )
    private val SPECTRAL_TINTS = arrayOf(
        floatArrayOf(1.00f, 1.00f, 1.00f),
        floatArrayOf(1.00f, 0.945f, 0.84f),
        floatArrayOf(1.00f, 0.88f, 0.66f),
        floatArrayOf(1.00f, 0.815f, 0.63f),
        floatArrayOf(0.90f, 0.94f, 1.00f),
    )
    private val WARM_CORE = floatArrayOf(1.0f, 0.78f, 0.44f)
    private val GRAVITY_DUST_PALETTE = arrayOf(
        floatArrayOf(0.58f, 0.64f, 0.72f),
        floatArrayOf(0.56f, 0.85f, 1.00f),
        floatArrayOf(1.00f, 0.85f, 0.63f),
        floatArrayOf(0.77f, 0.71f, 0.99f),
        floatArrayOf(0.61f, 0.91f, 0.78f),
    )

    private class SamplingNode(
        val kind: Char, // 'g' galaxy, 'c' nebula clump, 's' sub-cluster, 'y' star system
        val galaxyIndex: Int,
        val homeWeb: Vector3,
        val h: Float,
        val pts: Int,
        val col: FloatArray,
        val warm: Float,
        val flat: Boolean,
        val axX: Vector3?,
        val homeUnit: Vector3?,
        val axZ: Vector3?,
        val ellipticity: Float,
    )

    private class DynamicFloatBuffer(initialFloats: Int = 4096) {
        var data = FloatArray(initialFloats)
            private set
        var size = 0
            private set

        fun pushPoint(
            lx: Float,
            ly: Float,
            lz: Float,
            r: Float,
            g: Float,
            b: Float,
            ptSize: Float,
            worldZ: Float,
        ) {
            if (size + GALAXY_POINT_STRIDE > data.size) {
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
            data[base + 7] = worldZ
            size += GALAXY_POINT_STRIDE
        }

        fun pointCount(): Int = size / GALAXY_POINT_STRIDE
        fun toTrimmedArray(): FloatArray = data.copyOf(size)
    }

    /**
     * Mirrors `galaxy-3d-client.js` multi-shell elliptical galaxy + concentric sub-cluster + star-system
     * Plummer gravity-field sampling, while partitioning every sampled point into its owning Galaxy's
     * static local buffer (zero per-frame CPU writes, O(galaxies) focus/LOD entity transforms).
     */
    fun build(doc: GalaxyDiagramDocument): BuiltGalaxyNebulaScene {
        val clusters = doc.clusters
        val galaxyCount = clusters.size
        val rng = Random(20260417L)

        // 3D voxel density cap matching galaxy-3d-client.js (CELL = 0.30 web units, CAP = 6 points)
        val cellSize = 0.30f
        val cellCap = 6
        val voxelCounts = HashMap<Long, Int>(16_384)
        fun tryPlace(wx: Float, wy: Float, wz: Float): Boolean {
            val ix = kotlin.math.floor((wx / cellSize).toDouble()).toLong() + 512L
            val iy = kotlin.math.floor((wy / cellSize).toDouble()).toLong() + 512L
            val iz = kotlin.math.floor((wz / cellSize).toDouble()).toLong() + 512L
            val key = ((ix * 1024L + iy) * 1024L) + iz
            val cur = voxelCounts[key] ?: 0
            if (cur >= cellCap) return false
            voxelCounts[key] = cur + 1
            return true
        }

        val galaxyCentersWeb = Array(galaxyCount) { Vector3.ZERO }
        val galaxyCentersMeters = Array(galaxyCount) { Vector3.ZERO }
        val galaxyUnits = Array(galaxyCount) { Vector3.UP }
        val galaxyRdWeb = FloatArray(galaxyCount)
        val galaxySubCounts = IntArray(galaxyCount)
        val galaxySysCounts = IntArray(galaxyCount)
        val galaxyRawMass = FloatArray(galaxyCount)
        val galaxyBuffers = Array(galaxyCount) { DynamicFloatBuffer(8192) }
        val arcBuffer = DynamicFloatBuffer(4096)

        val nodes = ArrayList<SamplingNode>(512)
        val gravityWells = ArrayList<GravityWellSource>(64)
        val entityPosWebById = HashMap<String, Vector3>(512)
        val backboneArcsWeb = ArrayList<Triple<Vector3, Vector3, FloatArray>>(256)

        var minZ = Float.POSITIVE_INFINITY
        var maxZ = Float.NEGATIVE_INFINITY
        fun trackZ(zm: Float) {
            if (zm < minZ) minZ = zm
            if (zm > maxZ) maxZ = zm
        }

        clusters.forEachIndexed { cIdx, cDef ->
            val cUnit = sphToUnit(cDef.latDeg, cDef.lonDeg)
            val cDr = (seededRand(cDef.id) - 0.5f) * 0.7f
            val rd = 3.0f * cDef.scaleFactor
            val phase = seededRand(cDef.id + "shell") * (PI.toFloat() * 2f)
            val centerWeb = cUnit.times(GALAXY_WEB_R0 + cDr)
            val centerMeters = centerWeb.times(GALAXY_STAGE_SCALE)

            galaxyUnits[cIdx] = cUnit
            galaxyCentersWeb[cIdx] = centerWeb
            galaxyCentersMeters[cIdx] = centerMeters
            galaxyRdWeb[cIdx] = rd
            entityPosWebById[cDef.id] = centerWeb

            val (axX, axZ) = tangentBasisFromUp(cUnit, cDef.tilt)

            // Top-level elliptical galaxy cloud ('g')
            val galaxyPts = ((cDef.starCount * 2.5f).toInt()).coerceIn(450, 1800)
            nodes += SamplingNode(
                kind = 'g',
                galaxyIndex = cIdx,
                homeWeb = centerWeb,
                h = rd * 0.38f,
                pts = galaxyPts,
                col = cDef.colorRgb,
                warm = 1.0f,
                flat = true,
                axX = axX,
                homeUnit = cUnit,
                axZ = axZ,
                ellipticity = cDef.ellipticity,
            )
            galaxyRawMass[cIdx] += galaxyPts.toFloat()

            // 12 volumetric nebula clumps ('c') across concentric shell thicknesses
            for (k in 0 until 12) {
                val f = SHELL_R[k % 3] + (seededRand("${cDef.id}cl$k") - 0.5f) * 0.14f
                val u = seededRand("${cDef.id}cu$k") * 2f - 1f
                val a = seededRand("${cDef.id}ca$k") * (PI.toFloat() * 2f)
                val r = sqrt(max(0f, 1f - u * u))
                val clumpHome = centerWeb
                    .plus(axX.times(cos(a) * r * f * rd * cDef.ellipticity))
                    .plus(cUnit.times(u * f * rd * FLAT_Y))
                    .plus(axZ.times(sin(a) * r * f * rd))
                nodes += SamplingNode(
                    kind = 'c',
                    galaxyIndex = cIdx,
                    homeWeb = clumpHome,
                    h = rd * (0.055f + seededRand("${cDef.id}ch$k") * 0.045f),
                    pts = 28,
                    col = cDef.colorRgb,
                    warm = 0.24f,
                    flat = false,
                    axX = null,
                    homeUnit = null,
                    axZ = null,
                    ellipticity = 1f,
                )
            }

            // Recursive sub-clusters ('s') and star systems ('y') + planets
            fun traverseGroup(gDef: GalaxySubGroupDef, gIdx: Int, topCount: Int, parentHome: Vector3?, depth: Int) {
                galaxySubCounts[cIdx]++
                val gHomeWeb = if (parentHome == null) {
                    val slot = galaxySlot(gIdx, max(1, topCount), phase, rd)
                    centerWeb
                        .plus(axX.times(slot[0]))
                        .plus(axZ.times(slot[2]))
                        .plus(cUnit.times(slot[1] + gDef.dr * 0.30f))
                } else {
                    val depthScale = 0.74f.pow(max(0, depth - 2).toFloat())
                    val nAz = atan2(
                        if (abs(gDef.dy) < 1e-4f) 0.001f else gDef.dy,
                        if (abs(gDef.dx) < 1e-4f) 0.001f else gDef.dx,
                    )
                    val hypotDxDy = hypot(gDef.dx, gDef.dy)
                    val nR = max(
                        0.78f * depthScale,
                        (hypotDxDy * GALAXY_WEB_R0 * 0.62f * 1.15f + abs(gDef.dr) * 0.35f) * 0.55f * depthScale,
                    )
                    val nEl = (seededRand(gDef.id + "el") - 0.5f) * PI.toFloat() * 0.80f
                    parentHome
                        .plus(axX.times(cos(nEl) * cos(nAz) * nR))
                        .plus(axZ.times(cos(nEl) * sin(nAz) * nR))
                        .plus(cUnit.times(sin(nEl) * nR))
                }
                entityPosWebById[gDef.id] = gHomeWeb
                backboneArcsWeb += Triple(parentHome ?: centerWeb, gHomeWeb, cDef.colorRgb)

                val kids = gDef.childGroups.size
                val subPts = (((gDef.miniStars + kids * 26) * 5.2f).toInt()).coerceIn(140, 960)
                nodes += SamplingNode(
                    kind = 's',
                    galaxyIndex = cIdx,
                    homeWeb = gHomeWeb,
                    h = (0.50f + kids * 0.14f) * gDef.subScale,
                    pts = subPts,
                    col = cDef.colorRgb,
                    warm = 0.38f,
                    flat = false,
                    axX = null,
                    homeUnit = null,
                    axZ = null,
                    ellipticity = 1f,
                )
                galaxyRawMass[cIdx] += subPts * 0.7f

                // Sub-cluster gravity well contribution for outer spherical shells
                val gDir = gHomeWeb.safeNormalized()
                gravityWells += GravityWellSource(
                    dirX = gDir.x,
                    dirY = gDir.y,
                    dirZ = gDir.z,
                    mass = (0.20f + min(0.45f, subPts / 1200f)),
                    r = cDef.colorRgb[0],
                    g = cDef.colorRgb[1],
                    b = cDef.colorRgb[2],
                )

                val sysDepthScale = 0.82f.pow(max(0, depth - 1).toFloat())
                gDef.systems.forEach { sDef ->
                    galaxySysCounts[cIdx]++
                    val sAz = atan2(
                        if (abs(sDef.dy) < 1e-4f) 0.001f else sDef.dy,
                        if (abs(sDef.dx) < 1e-4f) 0.001f else sDef.dx,
                    )
                    var sRr = max(
                        0.50f * sysDepthScale,
                        (hypot(sDef.dx, sDef.dy) * GALAXY_WEB_R0 * 0.62f * 1.15f + abs(sDef.dr) * 0.35f) * sysDepthScale,
                    )
                    if (sDef.isBlackhole) sRr *= 2.4f
                    val sEl = (seededRand(sDef.id + "el") - 0.5f) * PI.toFloat() * 0.95f
                    var offX = cos(sEl) * cos(sAz) * sRr
                    var offZ = cos(sEl) * sin(sAz) * sRr
                    var offY = sin(sEl) * sRr
                    if (sDef.isBlackhole) {
                        offX *= 0.35f
                        offZ *= 0.35f
                        offY = -sRr
                    }
                    val sHomeWeb = gHomeWeb
                        .plus(axX.times(offX))
                        .plus(axZ.times(offZ))
                        .plus(cUnit.times(offY))
                    entityPosWebById[sDef.id] = sHomeWeb

                    val spectral = SPECTRAL_TINTS[(seededRand(sDef.id + "T") * SPECTRAL_TINTS.size).toInt() % SPECTRAL_TINTS.size]
                    val sysPts = (sDef.size * 58f).toInt().coerceIn(22, 110)
                    nodes += SamplingNode(
                        kind = 'y',
                        galaxyIndex = cIdx,
                        homeWeb = sHomeWeb,
                        h = 0.18f + 0.28f * sDef.size,
                        pts = sysPts,
                        col = cDef.colorRgb,
                        warm = 0.25f,
                        flat = false,
                        axX = null,
                        homeUnit = null,
                        axZ = null,
                        ellipticity = 1f,
                    )
                    galaxyRawMass[cIdx] += sysPts * 0.5f

                    // Crisp star core + orbiting planet point sources (pure points, zero triangles)
                    val localStarMeters = sHomeWeb.minus(centerWeb).times(GALAXY_STAGE_SCALE)
                    val worldStarMeters = sHomeWeb.times(GALAXY_STAGE_SCALE)
                    trackZ(worldStarMeters.z)
                    if (sDef.isBlackhole) {
                        // Relativistic accretion ring sampled strictly as dense glowing points (0 triangles)
                        val ringPts = 42
                        val diskR = (sDef.size * 1.45f) * GALAXY_STAGE_SCALE
                        for (rp in 0 until ringPts) {
                            val ang = (rp.toFloat() / ringPts) * (PI.toFloat() * 2f)
                            val band = 1f + ((rp % 3) - 1) * 0.16f
                            val rx = axX.x * cos(ang) * diskR * band + axZ.x * sin(ang) * diskR * band
                            val ry = axX.y * cos(ang) * diskR * band + axZ.y * sin(ang) * diskR * band
                            val rz = axX.z * cos(ang) * diskR * band + axZ.z * sin(ang) * diskR * band
                            val doppler = 0.72f + 0.38f * cos(ang)
                            galaxyBuffers[cIdx].pushPoint(
                                lx = localStarMeters.x + rx,
                                ly = localStarMeters.y + ry,
                                lz = localStarMeters.z + rz,
                                r = (1.0f * doppler).coerceAtMost(1f),
                                g = (0.58f * doppler).coerceAtMost(1f),
                                b = (0.24f * doppler).coerceAtMost(1f),
                                ptSize = 7.4f,
                                worldZ = worldStarMeters.z + rz,
                            )
                        }
                    } else {
                        val coreR = cDef.colorRgb[0] * 0.42f + spectral[0] * 0.58f
                        val coreG = cDef.colorRgb[1] * 0.42f + spectral[1] * 0.58f
                        val coreB = cDef.colorRgb[2] * 0.42f + spectral[2] * 0.58f
                        galaxyBuffers[cIdx].pushPoint(
                            lx = localStarMeters.x,
                            ly = localStarMeters.y,
                            lz = localStarMeters.z,
                            r = coreR,
                            g = coreG,
                            b = coreB,
                            ptSize = if (sDef.isGhost) 6.2f else (7.0f + sDef.size * 4.5f),
                            worldZ = worldStarMeters.z,
                        )
                        val planets = min(6, sDef.planetCount)
                        for (pIdx in 0 until planets) {
                            val pAng = seededRand("${sDef.id}pa$pIdx") * (PI.toFloat() * 2f)
                            val pOrb = (0.22f + pIdx * 0.10f) * GALAXY_STAGE_SCALE
                            val px = axX.x * cos(pAng) * pOrb + axZ.x * sin(pAng) * pOrb
                            val py = axX.y * cos(pAng) * pOrb + axZ.y * sin(pAng) * pOrb
                            val pz = axX.z * cos(pAng) * pOrb + axZ.z * sin(pAng) * pOrb
                            galaxyBuffers[cIdx].pushPoint(
                                lx = localStarMeters.x + px,
                                ly = localStarMeters.y + py,
                                lz = localStarMeters.z + pz,
                                r = cDef.colorRgb[0] * 0.78f + 0.22f,
                                g = cDef.colorRgb[1] * 0.78f + 0.22f,
                                b = cDef.colorRgb[2] * 0.78f + 0.22f,
                                ptSize = 5.4f,
                                worldZ = worldStarMeters.z + pz,
                            )
                        }
                    }
                }

                gDef.childGroups.forEachIndexed { childIdx, child ->
                    traverseGroup(child, childIdx, gDef.childGroups.size, gHomeWeb, depth + 1)
                }
            }

            cDef.groups.forEachIndexed { gIdx, gDef ->
                traverseGroup(gDef, gIdx, cDef.groups.size, null, 1)
            }

            cDef.internalArcs.forEach { (fromId, toId) ->
                val a = entityPosWebById[fromId]
                val b = entityPosWebById[toId]
                if (a != null && b != null) {
                    backboneArcsWeb += Triple(a, b, cDef.colorRgb)
                }
            }
        }

        // Primary galaxy-level gravity wells for the 3-layer spherical visual-deception shells
        val maxRawMass = (galaxyRawMass.maxOrNull() ?: 1f).coerceAtLeast(1f)
        clusters.forEachIndexed { cIdx, cDef ->
            val u = galaxyUnits[cIdx]
            gravityWells += GravityWellSource(
                dirX = u.x,
                dirY = u.y,
                dirZ = u.z,
                mass = 0.52f + 0.48f * (galaxyRawMass[cIdx] / maxRawMass),
                r = cDef.colorRgb[0],
                g = cDef.colorRgb[1],
                b = cDef.colorRgb[2],
            )
        }

        // Fair interleaved Plummer sampling across all nodes with 3D voxel density cap
        val totalOrderCount = nodes.sumOf { it.pts }
        val order = IntArray(totalOrderCount)
        var cursor = 0
        nodes.forEachIndexed { nodeIdx, node ->
            repeat(node.pts) { order[cursor++] = nodeIdx }
        }
        for (i in order.lastIndex downTo 1) {
            val j = rng.nextInt(i + 1)
            val tmp = order[i]
            order[i] = order[j]
            order[j] = tmp
        }

        for (ni in order) {
            val n = nodes[ni]
            for (attempt in 0 until 6) {
                val u = max(0.02f, rng.nextFloat())
                val denom = sqrt((u.toDouble().pow(-2.0 / 3.0) - 1.0).coerceAtLeast(1e-5)).toFloat()
                val r = n.h / denom
                if (r > 3.2f * n.h) continue

                val a = rng.nextFloat() * (PI.toFloat() * 2f)
                val v = rng.nextFloat() * 2f - 1f
                val rr = sqrt(max(0f, 1f - v * v))
                val dx = cos(a) * rr * r * n.ellipticity
                val dy = v * r * (if (n.flat) FLAT_Y else 1f)
                val dz = sin(a) * rr * r

                val wx: Float
                val wy: Float
                val wz: Float
                if (n.axX != null && n.homeUnit != null && n.axZ != null) {
                    wx = n.homeWeb.x + n.axX.x * dx + n.homeUnit.x * dy + n.axZ.x * dz
                    wy = n.homeWeb.y + n.axX.y * dx + n.homeUnit.y * dy + n.axZ.y * dz
                    wz = n.homeWeb.z + n.axX.z * dx + n.homeUnit.z * dy + n.axZ.z * dz
                } else {
                    wx = n.homeWeb.x + dx
                    wy = n.homeWeb.y + dy
                    wz = n.homeWeb.z + dz
                }
                if (!tryPlace(wx, wy, wz)) continue

                val core = exp(-(r / n.h).pow(2) * 1.2f)
                val warmBlend = (n.warm * core * 0.80f).coerceIn(0f, 0.85f)
                val whiteJitter = rng.nextFloat() * 0.12f
                var cr = lerp(n.col[0], WARM_CORE[0], warmBlend)
                var cg = lerp(n.col[1], WARM_CORE[1], warmBlend)
                var cb = lerp(n.col[2], WARM_CORE[2], warmBlend)
                cr = lerp(cr, 1f, whiteJitter)
                cg = lerp(cg, 1f, whiteJitter)
                cb = lerp(cb, 1f, whiteJitter)

                val bright = 0.55f + 0.45f * rng.nextFloat()
                val kindMult = if (n.kind == 's') 1.65f else 1.0f
                val sizeVal = (0.16f + rng.nextFloat().pow(3.2f) * 0.88f) * kindMult * 4.6f

                val gCenter = galaxyCentersWeb[n.galaxyIndex]
                val lx = (wx - gCenter.x) * GALAXY_STAGE_SCALE
                val ly = (wy - gCenter.y) * GALAXY_STAGE_SCALE
                val lz = (wz - gCenter.z) * GALAXY_STAGE_SCALE
                val worldZm = wz * GALAXY_STAGE_SCALE
                trackZ(worldZm)

                galaxyBuffers[n.galaxyIndex].pushPoint(
                    lx = lx,
                    ly = ly,
                    lz = lz,
                    r = cr * bright,
                    g = cg * bright,
                    b = cb * bright,
                    ptSize = sizeVal,
                    worldZ = worldZm,
                )
                break
            }
        }

        // Gravity-captured thick-shell halo stars (thick ±1.35 web-unit band pulled into nearest heavy galaxy;
        // uncaptured outer ambient dust is handled at zero vertex cost by the 3-layer GravityFieldShells)
        val heavyNodes = nodes.filter { it.kind == 'g' || it.kind == 's' }
        val haloSamples = 2_400
        val golden = (PI * (3.0 - sqrt(5.0))).toFloat()
        for (k in 0 until haloSamples) {
            val yy = 1f - ((k + 0.5f) / haloSamples) * 2f
            val rr = sqrt(max(0f, 1f - yy * yy))
            val th = golden * k
            val gaussThickness = ((rng.nextFloat() + rng.nextFloat() + rng.nextFloat()) / 1.5f - 1f) * 1.45f
            val shellR = GALAXY_WEB_R0 + gaussThickness
            var px = cos(th) * rr * shellR
            var py = yy * shellR
            var pz = sin(th) * rr * shellR

            var bestNode: SamplingNode? = null
            var bestW = 0f
            for (hn in heavyNodes) {
                val ddx = px - hn.homeWeb.x
                val ddy = py - hn.homeWeb.y
                val ddz = pz - hn.homeWeb.z
                val dist2 = ddx * ddx + ddy * ddy + ddz * ddz
                val reach = 3.3f * hn.h
                val mass = min(1f, hn.pts / 1600f)
                val w = mass * 0.68f * exp(-dist2 / (reach * reach))
                if (w > bestW) {
                    bestW = w
                    bestNode = hn
                }
            }
            val captured = bestNode
            if (captured == null || bestW < 0.08f) continue
            px = lerp(px, captured.homeWeb.x, bestW)
            py = lerp(py, captured.homeWeb.y, bestW)
            pz = lerp(pz, captured.homeWeb.z, bestW)
            if (!tryPlace(px, py, pz)) continue

            val pal = GRAVITY_DUST_PALETTE[rng.nextInt(GRAVITY_DUST_PALETTE.size)]
            val bright = 0.45f + 0.55f * rng.nextFloat()
            val gCenter = galaxyCentersWeb[captured.galaxyIndex]
            val worldZm = pz * GALAXY_STAGE_SCALE
            trackZ(worldZm)
            galaxyBuffers[captured.galaxyIndex].pushPoint(
                lx = (px - gCenter.x) * GALAXY_STAGE_SCALE,
                ly = (py - gCenter.y) * GALAXY_STAGE_SCALE,
                lz = (pz - gCenter.z) * GALAXY_STAGE_SCALE,
                r = lerp(pal[0], captured.col[0], 0.45f) * bright,
                g = lerp(pal[1], captured.col[1], 0.45f) * bright,
                b = lerp(pal[2], captured.col[2], 0.45f) * bright,
                ptSize = 2.2f + rng.nextFloat() * 3.0f,
                worldZ = worldZm,
            )
        }

        // Structural point streams (0 triangles): equatorial reference ring + internal backbone arcs + red cycle arcs
        val eqPts = 180
        for (i in 0 until eqPts) {
            val ang = (i.toFloat() / eqPts) * (PI.toFloat() * 2f)
            val rx = cos(ang) * GALAXY_R0_METERS
            val rz = sin(ang) * GALAXY_R0_METERS
            trackZ(rz)
            arcBuffer.pushPoint(rx, 0f, rz, 0.24f, 0.46f, 0.72f, 2.5f, rz)
        }

        backboneArcsWeb.forEachIndexed { idx, (aWeb, bWeb, rgb) ->
            val midShell = INNER_ARC_SHELLS[idx % INNER_ARC_SHELLS.size]
            val midDir = aWeb.plus(bWeb).times(0.5f).safeNormalized()
            val ctrlWeb = midDir.times(midShell)
            val steps = 12
            for (s in 1 until steps) {
                val t = s.toFloat() / steps
                val omt = 1f - t
                val wx = omt * omt * aWeb.x + 2f * omt * t * ctrlWeb.x + t * t * bWeb.x
                val wy = omt * omt * aWeb.y + 2f * omt * t * ctrlWeb.y + t * t * bWeb.y
                val wz = omt * omt * aWeb.z + 2f * omt * t * ctrlWeb.z + t * t * bWeb.z
                val mx = wx * GALAXY_STAGE_SCALE
                val my = wy * GALAXY_STAGE_SCALE
                val mz = wz * GALAXY_STAGE_SCALE
                trackZ(mz)
                arcBuffer.pushPoint(mx, my, mz, rgb[0] * 0.55f, rgb[1] * 0.55f, rgb[2] * 0.62f, 2.6f, mz)
            }
        }

        doc.redViolations.forEachIndexed { idx, rv ->
            val aWeb = entityPosWebById[rv.fromId]
            val bWeb = entityPosWebById[rv.toId]
            if (aWeb != null && bWeb != null) {
                val deepShell = INNER_ARC_SHELLS[(idx + 2) % INNER_ARC_SHELLS.size] * 0.85f
                val ctrlWeb = aWeb.plus(bWeb).times(0.5f).safeNormalized().times(deepShell)
                val steps = 34
                for (s in 0..steps) {
                    val t = s.toFloat() / steps
                    val omt = 1f - t
                    val wx = omt * omt * aWeb.x + 2f * omt * t * ctrlWeb.x + t * t * bWeb.x
                    val wy = omt * omt * aWeb.y + 2f * omt * t * ctrlWeb.y + t * t * bWeb.y
                    val wz = omt * omt * aWeb.z + 2f * omt * t * ctrlWeb.z + t * t * bWeb.z
                    val mx = wx * GALAXY_STAGE_SCALE
                    val my = wy * GALAXY_STAGE_SCALE
                    val mz = wz * GALAXY_STAGE_SCALE
                    trackZ(mz)
                    arcBuffer.pushPoint(mx, my, mz, 1.0f, 0.24f, 0.30f, 6.6f, mz)
                }
            }
        }

        if (!minZ.isFinite() || !maxZ.isFinite()) {
            minZ = -GALAXY_R0_METERS
            maxZ = GALAXY_R0_METERS
        }
        val zSpan = (maxZ - minZ).coerceAtLeast(0.06f)

        val buckets = clusters.mapIndexed { cIdx, cDef ->
            SampledGalaxyBucket(
                galaxyIndex = cIdx,
                id = cDef.id,
                name = cDef.name,
                centerMeters = galaxyCentersMeters[cIdx],
                homeUnit = galaxyUnits[cIdx],
                radiusMeters = galaxyRdWeb[cIdx] * GALAXY_STAGE_SCALE,
                colorRgb = cDef.colorRgb,
                weight01 = (galaxyRawMass[cIdx] / maxRawMass).coerceIn(0.10f, 1f),
                subClusterCount = galaxySubCounts[cIdx],
                starSystemCount = galaxySysCounts[cIdx],
                localPoints = galaxyBuffers[cIdx].toTrimmedArray(),
                pointCount = galaxyBuffers[cIdx].pointCount(),
            )
        }
        val labels = buckets.map { bucket ->
            GalaxyAnchorLabel(
                galaxyIndex = bucket.galaxyIndex,
                id = bucket.id,
                attachmentId = "galaxy_anchor_${bucket.galaxyIndex}",
                name = bucket.name,
                detail = "${bucket.subClusterCount} 星团 · ${bucket.starSystemCount} 恒星系",
                centerMeters = bucket.centerMeters,
                labelOffsetMeters = (bucket.radiusMeters * 0.72f).coerceIn(0.024f, 0.055f),
                isGrand = clusters[bucket.galaxyIndex].isGrand,
            )
        }
        val totalPts = buckets.sumOf { it.pointCount } + arcBuffer.pointCount()
        Log.i(
            GALAXY_TAG,
            "built galaxy nebula galaxies=${buckets.size} points=$totalPts wells=${gravityWells.size} cycles=${doc.redViolations.size}",
        )
        return BuiltGalaxyNebulaScene(
            document = doc,
            galaxyBuckets = buckets,
            structuralArcPoints = arcBuffer.toTrimmedArray(),
            structuralArcPointCount = arcBuffer.pointCount(),
            gravityWells = gravityWells,
            labels = labels,
            minZ = minZ,
            zSpan = zSpan,
            totalPointCount = totalPts,
        )
    }

    /**
     * Encodes sparse volumetric 3D Gaussian splats (.ply in memory, 0 triangles) for galaxy cores,
     * sub-cluster centers, and bright star systems so each galaxy has soft internal 3D luminosity.
     */
    fun buildGalaxyGaussianPlyBuffer(built: BuiltGalaxyNebulaScene): Pair<ByteBuffer, Int> {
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
        val seeds = ArrayList<SplatSeed>(4_096)
        for (bucket in built.galaxyBuckets) {
            val cx = bucket.centerMeters.x
            val cy = bucket.centerMeters.y
            val cz = bucket.centerMeters.z
            // Soft galaxy core glow splat
            seeds += SplatSeed(
                x = cx,
                y = cy,
                z = cz,
                r = lerp(bucket.colorRgb[0], 1f, 0.25f),
                g = lerp(bucket.colorRgb[1], 0.90f, 0.25f),
                b = lerp(bucket.colorRgb[2], 0.76f, 0.25f),
                radiusMeters = (bucket.radiusMeters * 0.22f).coerceIn(0.007f, 0.015f),
                opacity = 0.14f,
            )
            val pts = bucket.localPoints
            for (i in 0 until bucket.pointCount) {
                val base = i * GALAXY_POINT_STRIDE
                val ptSize = pts[base + 6]
                val keep = ptSize >= 6.0f || (i % 8 == 0)
                if (!keep) continue
                val isStarAnchor = ptSize >= 6.0f
                seeds += SplatSeed(
                    x = cx + pts[base],
                    y = cy + pts[base + 1],
                    z = cz + pts[base + 2],
                    r = pts[base + 3].coerceIn(0.04f, 1.05f),
                    g = pts[base + 4].coerceIn(0.04f, 1.05f),
                    b = pts[base + 5].coerceIn(0.04f, 1.05f),
                    radiusMeters = if (isStarAnchor) 0.0046f else 0.0030f,
                    opacity = if (isStarAnchor) 0.11f else 0.055f,
                )
            }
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

    private fun galaxySlot(gIdx: Int, n: Int, phase: Float, rd: Float): FloatArray {
        val f = SHELL_R[gIdx % 3] + ((gIdx / 3) % 2) * 0.05f
        val t = ((gIdx + 0.5f) / n) * 2f - 1f
        val az = gIdx * 2.399963f + phase
        val rxz = sqrt(max(0f, 1f - t * t))
        return floatArrayOf(
            cos(az) * rxz * f * rd,
            t * f * rd * FLAT_Y,
            sin(az) * rxz * f * rd,
        )
    }

    private fun sphToUnit(latDeg: Float, lonDeg: Float): Vector3 {
        val lat = (latDeg * PI / 180.0).toFloat()
        val lon = (lonDeg * PI / 180.0).toFloat()
        return Vector3(
            cos(lat) * sin(lon),
            sin(lat),
            cos(lat) * cos(lon),
        ).safeNormalized()
    }

    private fun tangentBasisFromUp(cUnit: Vector3, tiltRad: Float): Pair<Vector3, Vector3> {
        val ref = if (abs(cUnit.y) > 0.92f) Vector3(1f, 0f, 0f) else Vector3.UP
        val rawX = cross(ref, cUnit).safeNormalized()
        val rawZ = cross(cUnit, rawX).safeNormalized()
        if (abs(tiltRad) < 1e-4f) return rawX to rawZ
        val ct = cos(tiltRad)
        val st = sin(tiltRad)
        val rotX = rawX.times(ct).plus(rawZ.times(st)).safeNormalized()
        val rotZ = rawZ.times(ct).minus(rawX.times(st)).safeNormalized()
        return rotX to rotZ
    }

    private fun cross(a: Vector3, b: Vector3): Vector3 = Vector3(
        a.y * b.z - a.z * b.y,
        a.z * b.x - a.x * b.z,
        a.x * b.y - a.y * b.x,
    )

    private fun Vector3.safeNormalized(): Vector3 {
        val len = sqrt(x * x + y * y + z * z)
        return if (len > 1e-5f) Vector3(x / len, y / len, z / len) else Vector3.UP
    }

    private fun seededRand(str: String): Float {
        var h = 2166136261L.toInt()
        for (ch in str) {
            h = h xor ch.code
            h *= 16777619
        }
        val u = h.toLong() and 0xFFFFFFFFL
        return ((u % 10_000L).toFloat() / 10_000f)
    }

    private fun lerp(a: Float, b: Float, t: Float): Float = a + (b - a) * t
}

/**
 * Node-grouped zero-triangle Spatial ECS scene for Project 3 (Galaxy Nebula Knowledge Graph).
 * - Mounts onto `SharedWorkbenchStage` (Project 1's dark-fog void + radial tech tabletop).
 * - Mounts `GravityShellRig` (3 counter-rotating spherical gravity-lens star shells).
 * - Mounts one static `RawMesh(PrimitiveType.POINTS)` entity per Galaxy (positioned at `galaxy.centerMeters`)
 *   so L1 (All Galaxies) <-> L2 (Focused Galaxy expansion & non-focused LOD skipping) only updates
 *   ~7 Entity `TransformComponent`s with zero per-frame CPU vertex writes.
 */
internal class GalaxyNebulaSpatialScene(
    val stage: SharedWorkbenchStage,
    val gravityShells: GravityShellRig,
    val gaussianPoints: AtlasGaussianEntity?,
    private val galaxyEntities: List<GalaxyEntityHandle>,
    private val arcEntity: GalaxyArcHandle?,
) {
    data class GalaxyEntityHandle(
        val bucket: SampledGalaxyBucket,
        val entity: ModelEntity,
        val mesh: MeshResource,
        val material: UnlitMaterial,
    )

    data class GalaxyArcHandle(
        val entity: ModelEntity,
        val mesh: MeshResource,
        val material: UnlitMaterial,
    )

    private val attachedPanels = ArrayList<Triple<Int, Entity, Vector3>>()
    private var showCrispPoints = true
    private var compactLod = false
    private var focusedGalaxyIndex: Int? = null

    val root: Entity get() = stage.root

    fun attachPanel(galaxyIndex: Int, panel: Entity, anchorPos: Vector3) {
        stage.yawPivot.addChild(panel)
        attachedPanels += Triple(galaxyIndex, panel, anchorPos)
    }

    fun updateState(
        yawDeg: Float,
        pitchDeg: Float,
        zoom: Float,
        showShells: Boolean,
        showSplats: Boolean,
        showPoints: Boolean,
        showLabels: Boolean,
        lodCompact: Boolean,
        focusedGalaxy: Int?,
    ) {
        stage.applyTransform(yawDeg, pitchDeg, zoom)
        gravityShells.setVisible(showShells)
        // When focused on a single L2 galaxy, dim outer shells & global 3DGS so the expanded galaxy stands out
        gaussianPoints?.setVisible(showSplats && focusedGalaxy == null)

        if (showCrispPoints != showPoints || compactLod != lodCompact || focusedGalaxyIndex != focusedGalaxy) {
            showCrispPoints = showPoints
            compactLod = lodCompact
            focusedGalaxyIndex = focusedGalaxy
            applyGalaxyTransformsAndLod()
        }

        attachedPanels.forEach { (gIdx, panel, homeAnchor) ->
            val hideByFocus = focusedGalaxy != null && focusedGalaxy != gIdx
            val hideByLod = lodCompact && focusedGalaxy == null &&
                (galaxyEntities.getOrNull(gIdx)?.bucket?.weight01 ?: 1f) < 0.22f
            val visible = showLabels && !hideByFocus && !hideByLod
            val pos = if (focusedGalaxy == gIdx) {
                homeAnchor.times(0.32f).plus(Vector3(0f, 0.025f, 0f))
            } else {
                homeAnchor
            }
            panel.components.get<TransformComponent>()?.apply {
                setPosition(pos)
                setScaleVector(Vector3(if (visible) 1f else 0.0001f))
            }
        }
    }

    fun animateBreathing(elapsedSeconds: Float, showShells: Boolean) {
        val focus = focusedGalaxyIndex
        if (showShells) {
            val shellGain = if (focus == null) 1.0f else 0.36f
            gravityShells.updateAnimation(elapsedSeconds, shellGain)
        }
        if (!showCrispPoints) return
        // Subtle O(galaxies) radial float (~6 entities, 0 vertex writes)
        galaxyEntities.forEachIndexed { idx, handle ->
            if (focus != null && focus != idx && compactLod) return@forEachIndexed
            val wave = sin(elapsedSeconds * 0.75f + idx * 1.15f) * 0.0035f
            val basePos = if (focus == idx) {
                handle.bucket.centerMeters.times(0.26f)
            } else if (focus != null) {
                handle.bucket.centerMeters.times(1.16f)
            } else {
                handle.bucket.centerMeters
            }
            handle.entity.components.get<TransformComponent>()
                ?.setPosition(basePos.plus(handle.bucket.homeUnit.times(wave)))
        }
    }

    private fun applyGalaxyTransformsAndLod() {
        val focus = focusedGalaxyIndex
        for (handle in galaxyEntities) {
            val b = handle.bucket
            val skipByLod = !showCrispPoints ||
                (compactLod && focus == null && b.weight01 < 0.18f) ||
                (compactLod && focus != null && focus != b.galaxyIndex)
            if (skipByLod) {
                handle.entity.components.get<TransformComponent>()?.setScaleVector(Vector3(0.0001f))
                continue
            }
            val pos: Vector3
            val scale: Float
            val gain: Float
            when {
                focus == null -> {
                    pos = b.centerMeters
                    scale = 1.0f
                    gain = 1.0f
                }
                focus == b.galaxyIndex -> {
                    // L2 Galaxy Expansion: pull focused galaxy toward center and expand internal clusters/stars
                    pos = b.centerMeters.times(0.26f)
                    scale = 1.72f
                    gain = 1.22f
                }
                else -> {
                    pos = b.centerMeters.times(1.16f)
                    scale = 0.82f
                    gain = 0.18f
                }
            }
            handle.entity.components.get<TransformComponent>()?.apply {
                setPosition(pos)
                setScaleVector(Vector3(scale))
            }
            handle.material.setBaseColor(Color4(gain, gain, gain, 1f))
        }

        arcEntity?.let { arc ->
            val showArcs = showCrispPoints && !(compactLod && focus != null)
            arc.entity.components.get<TransformComponent>()
                ?.setScaleVector(Vector3(if (showArcs) 1f else 0.0001f))
            val arcGain = if (focus == null) 0.92f else 0.30f
            arc.material.setBaseColor(Color4(arcGain, arcGain, arcGain, 1f))
        }
    }

    fun dispose(closeGaussianResource: Boolean) {
        attachedPanels.forEach { (_, panel, _) ->
            panel.removeFromParent()
            if (panel.valid) panel.destroy()
        }
        attachedPanels.clear()
        gravityShells.dispose()
        gaussianPoints?.let { gs ->
            gs.entity.removeFromParent()
            if (gs.entity.valid) gs.entity.destroy()
            if (closeGaussianResource && gs.resource.valid) gs.resource.close()
        }
        galaxyEntities.forEach { h ->
            h.entity.removeFromParent()
            if (h.entity.valid) h.entity.destroy()
            if (h.mesh.valid) h.mesh.close()
            if (h.material.valid) h.material.close()
        }
        arcEntity?.let { arc ->
            arc.entity.removeFromParent()
            if (arc.entity.valid) arc.entity.destroy()
            if (arc.mesh.valid) arc.mesh.close()
            if (arc.material.valid) arc.material.close()
        }
        stage.dispose()
    }
}

internal fun createGalaxyNebulaSpatialScene(prepared: PreparedGalaxyNebula): GalaxyNebulaSpatialScene {
    val stage = SharedWorkbenchStage.create(
        stageName = "galaxy_nebula_workbench_stage",
        pivotCenterY = GALAXY_STAGE_PIVOT_Y,
    )
    val built = prepared.built

    val shellRig = GravityFieldShellBuilder.createRig(prepared.gravityShells)
    stage.yawPivot.addChild(shellRig.root)

    val gsEntity = prepared.gaussianResource?.let { res ->
        createAtlasGaussianEntity(res, prepared.gaussianSplatCount).also { gs ->
            stage.yawPivot.addChild(gs.entity)
        }
    }

    val galaxyHandles = built.galaxyBuckets.mapNotNull { bucket ->
        if (bucket.pointCount <= 0) return@mapNotNull null
        val mesh = createGalaxyRawPointMesh(
            meshName = "galaxy_points_${bucket.galaxyIndex}_${bucket.pointCount}",
            points = bucket.localPoints,
            pointCount = bucket.pointCount,
            minZ = built.minZ,
            zSpan = built.zSpan,
            antiWhiteoutRadius = (bucket.radiusMeters * 0.75f).coerceAtLeast(0.03f),
        )
        val material = UnlitMaterial.create(BlendingMode.ADD).apply {
            setBaseColor(Color4(1f, 1f, 1f, 1f))
            setDepthWrite(false)
            setApplyToneMapping(false)
        }
        val entity = ModelEntity(mesh, material).apply {
            setName("galaxy_entity_${bucket.id}")
            components.set(TransformComponent().setPosition(bucket.centerMeters))
        }
        stage.yawPivot.addChild(entity)
        GalaxyNebulaSpatialScene.GalaxyEntityHandle(bucket, entity, mesh, material)
    }

    val arcHandle = if (built.structuralArcPointCount > 0) {
        val mesh = createGalaxyRawPointMesh(
            meshName = "galaxy_structural_arcs_${built.structuralArcPointCount}",
            points = built.structuralArcPoints,
            pointCount = built.structuralArcPointCount,
            minZ = built.minZ,
            zSpan = built.zSpan,
            antiWhiteoutRadius = 0.04f,
        )
        val mat = UnlitMaterial.create(BlendingMode.ADD).apply {
            setBaseColor(Color4(0.92f, 0.92f, 0.92f, 1f))
            setDepthWrite(false)
            setApplyToneMapping(false)
        }
        val entity = ModelEntity(mesh, mat).apply {
            setName("galaxy_structural_arcs")
            components.set(TransformComponent())
        }
        stage.yawPivot.addChild(entity)
        GalaxyNebulaSpatialScene.GalaxyArcHandle(entity, mesh, mat)
    } else {
        null
    }

    return GalaxyNebulaSpatialScene(
        stage = stage,
        gravityShells = shellRig,
        gaussianPoints = gsEntity,
        galaxyEntities = galaxyHandles,
        arcEntity = arcHandle,
    )
}

private fun createGalaxyRawPointMesh(
    meshName: String,
    points: FloatArray,
    pointCount: Int,
    minZ: Float,
    zSpan: Float,
    antiWhiteoutRadius: Float,
): MeshResource {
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
            .vertexCount(pointCount)
            .indexCount(pointCount)
            .indexType(MeshIndexSizeType.UNSIGNED_INT)
            .addSubMesh(
                indexStart = 0,
                indexCount = pointCount,
                materialIndex = 0,
                name = meshName,
                primitiveType = PrimitiveType.POINTS,
            )
            .build()
    }

    return descriptor.use { meshDescriptor ->
        RawMesh.create(meshDescriptor).use { rawMesh ->
            check(rawMesh.populateVertexBuffer(bufferSlot = 0) { buffer ->
                for (i in 0 until pointCount) {
                    val src = i * GALAXY_POINT_STRIDE
                    val dst = i * GALAXY_VERTEX_STRIDE_BYTES
                    val lx = points[src]
                    val ly = points[src + 1]
                    val lz = points[src + 2]
                    buffer.putFloat(dst, lx)
                    buffer.putFloat(dst + 4, ly)
                    buffer.putFloat(dst + 8, lz)

                    val ptSize = points[src + 6]
                    val worldZ = points[src + 7]
                    val localR = sqrt(lx * lx + ly * ly + lz * lz)
                    val radialRelief = 0.36f + 0.64f * (localR / antiWhiteoutRadius).coerceIn(0f, 1f)
                    val depth01 = ((worldZ - minZ) / zSpan).coerceIn(0f, 1f)
                    val isAnchor = ptSize >= 5.2f
                    val baseEnergy = if (isAnchor) {
                        0.50f + min(0.42f, ptSize * 0.036f)
                    } else {
                        (0.14f + min(0.32f, ptSize * 0.055f)) * radialRelief
                    }
                    // Depth cue: near warm & bright, far cool & dim
                    val energy = (baseEnergy * (0.58f + 0.56f * depth01)).coerceIn(0.03f, 0.92f)
                    val warmShift = (depth01 - 0.5f) * 0.22f
                    val r = (points[src + 3] * 1.06f + warmShift.coerceAtLeast(0f)) * energy
                    val g = (points[src + 4] * 1.00f + warmShift * 0.25f) * energy
                    val b = (points[src + 5] * 1.10f + (-warmShift).coerceAtLeast(0f) * 1.15f) * energy

                    buffer.put(dst + 12, toUByte(r))
                    buffer.put(dst + 13, toUByte(g))
                    buffer.put(dst + 14, toUByte(b))
                    buffer.put(dst + 15, 0xFF.toByte())
                }
                true
            }) { "PICO rejected Galaxy RawMesh point vertex buffer" }

            check(rawMesh.populateIndicesBuffer { buffer ->
                for (i in 0 until pointCount) buffer.putInt(i * 4, i)
                true
            }) { "PICO rejected Galaxy RawMesh point index buffer" }

            MeshResource.createWithRawMesh(rawMesh, meshName)
        }
    }
}

private fun toUByte(value: Float): Byte = (value.coerceIn(0f, 1f) * 255f).toInt().toByte()
