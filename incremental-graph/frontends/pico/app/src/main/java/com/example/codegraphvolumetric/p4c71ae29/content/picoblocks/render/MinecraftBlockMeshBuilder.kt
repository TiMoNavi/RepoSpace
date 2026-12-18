package com.example.codegraphvolumetric.p4c71ae29.content.picoblocks.render

import com.example.codegraphvolumetric.p4c71ae29.content.picoblocks.data.Aabb
import com.example.codegraphvolumetric.p4c71ae29.content.picoblocks.data.BlockCatalogData
import com.example.codegraphvolumetric.p4c71ae29.content.picoblocks.data.BlockElement
import com.example.codegraphvolumetric.p4c71ae29.content.picoblocks.data.BlockRecord
import com.example.codegraphvolumetric.p4c71ae29.content.picoblocks.data.ElementFace
import com.example.codegraphvolumetric.p4c71ae29.content.picoblocks.data.ElementRotation
import com.pico.spatial.core.ecs.BoundingBox
import com.pico.spatial.core.ecs.resource.MeshModel
import com.pico.spatial.core.math.Color4
import com.pico.spatial.core.math.Vector2
import com.pico.spatial.core.math.Vector3
import com.pico.spatial.core.math.Vector4
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

data class BuiltMeshData(
    val model: MeshModel,
    val bounds: BoundingBox,
)

data class GridCell(val x: Int, val y: Int, val z: Int)

data class BatchedBlockPlacement(
    val block: BlockRecord,
    val positionMeters: Vector3,
    val scaleMeters: Float,
    val yawDegrees: Float = 0f,
    val pitchDegrees: Float = 0f,
    val ambientBrightness: Float = 1.0f,
    val allowMultiBlockFullSize: Boolean = false,
    val cell: GridCell? = null,
)

data class BatchedSceneMeshes(
    val opaque: BuiltMeshData,
    val cutout: BuiltMeshData,
    val transparent: BuiltMeshData,
    val wireframe: BuiltMeshData,
)

/**
 * Converts Minecraft 26.3 JSON block models (0..16 voxel units) and PrismarineJS
 * normalized collision AABBs (0..1) into PICO Spatial SDK right-handed meter MeshModels.
 *
 * Block local coordinates:
 * - X and Z are centered at 0: [-0.5, +0.5]
 * - Y starts at pedestal surface 0: [0.0, 1.0]
 */
object MinecraftBlockMeshBuilder {

    private class LayerBuf {
        val pos = ArrayList<Vector3>(1024)
        val nrm = ArrayList<Vector3>(1024)
        val tan = ArrayList<Vector4>(1024)
        val uv = ArrayList<Vector2>(1024)
        val col = ArrayList<Color4>(1024)
        val idx = ArrayList<Int>(1536)

        fun toBuiltMesh(): BuiltMeshData {
            if (pos.isEmpty()) {
                // Hidden tiny degenerate-free triangle far below y=-100 when layer unused
                val p = listOf(Vector3(0f, -100f, 0f), Vector3(0.0001f, -100f, 0f), Vector3(0f, -99.9999f, 0f))
                val n = listOf(Vector3(0f, 0f, 1f), Vector3(0f, 0f, 1f), Vector3(0f, 0f, 1f))
                val t = listOf(Vector4(1f, 0f, 0f, 1f), Vector4(1f, 0f, 0f, 1f), Vector4(1f, 0f, 0f, 1f))
                val u = listOf(Vector2(0f, 0f), Vector2(0f, 0f), Vector2(0f, 0f))
                val c = listOf(Color4(1f, 1f, 1f, 0f), Color4(1f, 1f, 1f, 0f), Color4(1f, 1f, 1f, 0f))
                return BuiltMeshData(MeshModel(p, listOf(0, 1, 2), n, t, u, null, c), computeBounds(p))
            }
            return BuiltMeshData(MeshModel(pos, idx, nrm, tan, uv, null, col), computeBounds(pos))
        }
    }


    fun buildBlockMesh(
        block: BlockRecord,
        catalog: BlockCatalogData,
        ambientBrightness: Float = 1.0f,
        allowMultiBlockFullSize: Boolean = false,
        verticalOffset: Float = 0f,
    ): BuiltMeshData {
        val buffer = LayerBuf()
        emitBlockIntoBuffers(
            block = block,
            catalog = catalog,
            ambientBrightness = ambientBrightness,
            allowMultiBlockFullSize = allowMultiBlockFullSize,
            worldPos = Vector3(0f, verticalOffset, 0f),
            worldScale = 1f,
            worldYawDeg = 0f,
            worldPitchDeg = 0f,
            bufferFor = { buffer },
        )

        if (buffer.pos.isEmpty()) {
            return buildWireframeMesh(listOf(Aabb(0f, 0f, 0f, 1f, 1f, 1f)))
        }
        return buffer.toBuiltMesh()
    }

    /**
     * Merges dozens of complete 3D blocks into 3 single-draw-call batched meshes
     * (opaque, cutout, transparent) + 1 batched collision wireframe mesh.
     */
    fun buildBatchedSceneMeshes(
        placements: List<BatchedBlockPlacement>,
        catalog: BlockCatalogData,
        includeWireframe: Boolean = true,
    ): BatchedSceneMeshes {
        val opaqueBuf = LayerBuf()
        val cutoutBuf = LayerBuf()
        val transBuf = LayerBuf()

        val wirePos = ArrayList<Vector3>(2048)
        val wireNrm = ArrayList<Vector3>(2048)
        val wireIdx = ArrayList<Int>(3072)

        val grid = placements.mapNotNull { pl -> pl.cell?.let { it to pl } }.toMap()
        for (pl in placements) {
            emitBlockIntoBuffers(
                block = pl.block,
                catalog = catalog,
                ambientBrightness = pl.ambientBrightness,
                allowMultiBlockFullSize = pl.allowMultiBlockFullSize,
                worldPos = pl.positionMeters,
                worldScale = pl.scaleMeters,
                worldYawDeg = pl.yawDegrees,
                worldPitchDeg = pl.pitchDegrees,
                bufferFor = { face ->
                    when {
                        pl.block.renderLayer == 2 -> transBuf
                        face.cutout -> cutoutBuf
                        else -> opaqueBuf
                    }
                },
                hiddenFace = { direction, rotX, rotY ->
                    isHidden(pl, direction, rotX, rotY, grid)
                },
            )

            if (!includeWireframe) continue
            // Append transformed wireframe AABBs
            val localWire = buildWireframeMesh(pl.block.collisionBoxes, beamThickness = 0.020f, pad = 0.005f)
            val baseV = wirePos.size
            val lPos = localWire.model.positions
            val lNrm = localWire.model.normals ?: emptyList()
            for (vIdx in lPos.indices) {
                wirePos.add(transformWorldPoint(lPos[vIdx], pl.positionMeters, pl.scaleMeters, pl.yawDegrees, pl.pitchDegrees))
                wireNrm.add(rotateWorldDir(lNrm.getOrElse(vIdx) { Vector3(0f, 1f, 0f) }, pl.yawDegrees, pl.pitchDegrees))
            }
            for (i in localWire.model.triangleIndices) {
                wireIdx.add(baseV + i)
            }
        }

        val wireBuilt = if (wirePos.isEmpty()) {
            buildWireframeMesh(emptyList())
        } else {
            BuiltMeshData(MeshModel(wirePos, wireIdx, wireNrm), computeBounds(wirePos))
        }

        return BatchedSceneMeshes(
            opaque = opaqueBuf.toBuiltMesh(),
            cutout = cutoutBuf.toBuiltMesh(),
            transparent = transBuf.toBuiltMesh(),
            wireframe = wireBuilt,
        )
    }

    // Grid coordinates are supplied only for aligned, equally spaced terrain cells.
    private fun isHidden(
        placement: BatchedBlockPlacement,
        direction: String,
        rotX: Int,
        rotY: Int,
        grid: Map<GridCell, BatchedBlockPlacement>,
    ): Boolean {
        val cell = placement.cell ?: return false
        val dir = when (direction) {
            "west" -> Vector3(-1f, 0f, 0f)
            "east" -> Vector3(1f, 0f, 0f)
            "north" -> Vector3(0f, 0f, -1f)
            "south" -> Vector3(0f, 0f, 1f)
            "up" -> Vector3(0f, 1f, 0f)
            "down" -> Vector3(0f, -1f, 0f)
            else -> return false
        }
        val local = rotateWorldDir(dir, -rotY.toFloat(), -rotX.toFloat())
        val world = rotateWorldDir(local, placement.yawDegrees, placement.pitchDegrees)
        val neighbor = grid[GridCell(cell.x + world.x.roundToInt(), cell.y + world.y.roundToInt(),
            cell.z + world.z.roundToInt())] ?: return false
        if (neighbor.block.occludesCell) return true
        val id = placement.block.id
        return id == neighbor.block.id && (id == "glass" || id.endsWith("_stained_glass") ||
            (id == "water" || id == "lava") && dir.y == 0f)
    }

    private fun emitBlockIntoBuffers(
        block: BlockRecord,
        catalog: BlockCatalogData,
        ambientBrightness: Float,
        allowMultiBlockFullSize: Boolean,
        worldPos: Vector3,
        worldScale: Float,
        worldYawDeg: Float,
        worldPitchDeg: Float,
        bufferFor: (ElementFace) -> LayerBuf,
        hiddenFace: ((String, Int, Int) -> Boolean)? = null,
    ) {
        val tilePx = catalog.tilePx
        val gutterPx = catalog.gutterPx
        val slotPx = tilePx + 2 * gutterPx
        val atlasW = (catalog.gridCols * slotPx).toFloat()
        val atlasH = (catalog.gridRows * slotPx).toFloat()
        val emittedPlaneKeys = HashSet<Long>()

        for (part in block.parts) {
            val effScale = if (allowMultiBlockFullSize) 1.0f else part.fitScale
            val effCenterX = if (allowMultiBlockFullSize) 0f else part.centerOffsetX
            val effCenterY = if (allowMultiBlockFullSize) 0f else part.centerOffsetY
            val effCenterZ = if (allowMultiBlockFullSize) 0f else part.centerOffsetZ

            for (el in part.elements) {
                val presentDirs = el.faces.mapTo(HashSet()) { it.dir }
                val zeroX = abs(el.toX - el.fromX) < 0.02f
                val zeroY = abs(el.toY - el.fromY) < 0.02f
                val zeroZ = abs(el.toZ - el.fromZ) < 0.02f

                for (face in el.faces) {
                    if (face.cullFace != null && effScale == 1f && part.partOffsetX == 0f &&
                        part.partOffsetY == 0f && part.partOffsetZ == 0f &&
                        hiddenFace?.invoke(face.cullFace, part.rotX, part.rotY) == true) continue
                    val buffer = bufferFor(face)
                    val needsBackFace = when (face.dir) {
                        "north" -> zeroZ && "south" !in presentDirs
                        "south" -> zeroZ && "north" !in presentDirs
                        "west" -> zeroX && "east" !in presentDirs
                        "east" -> zeroX && "west" !in presentDirs
                        "up" -> zeroY && "down" !in presentDirs
                        "down" -> zeroY && "up" !in presentDirs
                        else -> false
                    }
                    emitFace(
                        el = el,
                        face = face,
                        partRotX = part.rotX,
                        partRotY = part.rotY,
                        partOffsetX = part.partOffsetX + effCenterX,
                        partOffsetY = part.partOffsetY + effCenterY,
                        partOffsetZ = part.partOffsetZ + effCenterZ,
                        fitScale = effScale,
                        worldPos = worldPos,
                        worldScale = worldScale,
                        worldYawDeg = worldYawDeg,
                        worldPitchDeg = worldPitchDeg,
                        gridCols = catalog.gridCols,
                        tilePx = tilePx,
                        gutterPx = gutterPx,
                        slotPx = slotPx,
                        atlasW = atlasW,
                        atlasH = atlasH,
                        ambientBrightness = ambientBrightness,
                        redstonePower = if (face.tintType == 6) block.stateDesc.substringAfter("dust:", "").toIntOrNull() else null,
                        synthesizeBackFace = needsBackFace,
                        emittedPlaneKeys = emittedPlaneKeys,
                        positions = buffer.pos,
                        normals = buffer.nrm,
                        tangents = buffer.tan,
                        uvs = buffer.uv,
                        colors = buffer.col,
                        indices = buffer.idx,
                    )
                }
            }
        }
    }

    /**
     * Builds a crisp 12-edge 3D cuboid wireframe mesh for all collision AABBs of a block.
     */
    fun buildWireframeMesh(
        boxes: List<Aabb>,
        beamThickness: Float = 0.015f,
        pad: Float = 0.006f,
    ): BuiltMeshData {
        val positions = ArrayList<Vector3>(boxes.size.coerceAtLeast(1) * 96)
        val normals = ArrayList<Vector3>(boxes.size.coerceAtLeast(1) * 96)
        val indices = ArrayList<Int>(boxes.size.coerceAtLeast(1) * 144)

        if (boxes.isEmpty()) {
            val half = beamThickness * 0.6f
            addBoxGeometry(-0.22f, 0f, -0.22f, 0.22f, half, -0.22f + beamThickness, positions, normals, indices)
            addBoxGeometry(-0.22f, 0f, 0.22f - beamThickness, 0.22f, half, 0.22f, positions, normals, indices)
        } else {
            val r = beamThickness * 0.5f
            for (b in boxes) {
                val x0 = (b.minX - 0.5f) - pad
                val y0 = b.minY - pad
                val z0 = (b.minZ - 0.5f) - pad
                val x1 = (b.maxX - 0.5f) + pad
                val y1 = b.maxY + pad
                val z1 = (b.maxZ - 0.5f) + pad

                addBoxGeometry(x0 - r, y0 - r, z0 - r, x1 + r, y0 + r, z0 + r, positions, normals, indices)
                addBoxGeometry(x0 - r, y1 - r, z0 - r, x1 + r, y1 + r, z0 + r, positions, normals, indices)
                addBoxGeometry(x0 - r, y0 - r, z1 - r, x1 + r, y0 + r, z1 + r, positions, normals, indices)
                addBoxGeometry(x0 - r, y1 - r, z1 - r, x1 + r, y1 + r, z1 + r, positions, normals, indices)

                addBoxGeometry(x0 - r, y0 - r, z0 - r, x0 + r, y1 + r, z0 + r, positions, normals, indices)
                addBoxGeometry(x1 - r, y0 - r, z0 - r, x1 + r, y1 + r, z0 + r, positions, normals, indices)
                addBoxGeometry(x0 - r, y0 - r, z1 - r, x0 + r, y1 + r, z1 + r, positions, normals, indices)
                addBoxGeometry(x1 - r, y0 - r, z1 - r, x1 + r, y1 + r, z1 + r, positions, normals, indices)

                addBoxGeometry(x0 - r, y0 - r, z0 - r, x0 + r, y0 + r, z1 + r, positions, normals, indices)
                addBoxGeometry(x1 - r, y0 - r, z0 - r, x1 + r, y0 + r, z1 + r, positions, normals, indices)
                addBoxGeometry(x0 - r, y1 - r, z0 - r, x0 + r, y1 + r, z1 + r, positions, normals, indices)
                addBoxGeometry(x1 - r, y1 - r, z0 - r, x1 + r, y1 + r, z1 + r, positions, normals, indices)
            }
        }

        val bounds = computeBounds(positions)
        return BuiltMeshData(
            model = MeshModel(positions, indices, normals),
            bounds = bounds,
        )
    }

    private fun emitFace(
        el: BlockElement,
        face: ElementFace,
        partRotX: Int,
        partRotY: Int,
        partOffsetX: Float,
        partOffsetY: Float,
        partOffsetZ: Float,
        fitScale: Float,
        worldPos: Vector3,
        worldScale: Float,
        worldYawDeg: Float,
        worldPitchDeg: Float,
        gridCols: Int,
        tilePx: Int,
        gutterPx: Int,
        slotPx: Int,
        atlasW: Float,
        atlasH: Float,
        ambientBrightness: Float,
        redstonePower: Int?,
        synthesizeBackFace: Boolean,
        emittedPlaneKeys: MutableSet<Long>,
        positions: MutableList<Vector3>,
        normals: MutableList<Vector3>,
        tangents: MutableList<Vector4>,
        uvs: MutableList<Vector2>,
        colors: MutableList<Color4>,
        indices: MutableList<Int>,
    ) {
        val x1 = el.fromX
        val y1 = el.fromY
        val z1 = el.fromZ
        val x2 = el.toX
        val y2 = el.toY
        val z2 = el.toZ

        val c0: FloatArray
        val c1: FloatArray
        val c2: FloatArray
        val c3: FloatArray
        val defUv: FloatArray

        when (face.dir) {
            "south" -> {
                c0 = floatArrayOf(x1, y2, z2)
                c1 = floatArrayOf(x1, y1, z2)
                c2 = floatArrayOf(x2, y1, z2)
                c3 = floatArrayOf(x2, y2, z2)
                defUv = floatArrayOf(x1, 16f - y2, x2, 16f - y1)
            }
            "north" -> {
                c0 = floatArrayOf(x2, y2, z1)
                c1 = floatArrayOf(x2, y1, z1)
                c2 = floatArrayOf(x1, y1, z1)
                c3 = floatArrayOf(x1, y2, z1)
                defUv = floatArrayOf(16f - x2, 16f - y2, 16f - x1, 16f - y1)
            }
            "east" -> {
                c0 = floatArrayOf(x2, y2, z2)
                c1 = floatArrayOf(x2, y1, z2)
                c2 = floatArrayOf(x2, y1, z1)
                c3 = floatArrayOf(x2, y2, z1)
                defUv = floatArrayOf(16f - z2, 16f - y2, 16f - z1, 16f - y1)
            }
            "west" -> {
                c0 = floatArrayOf(x1, y2, z1)
                c1 = floatArrayOf(x1, y1, z1)
                c2 = floatArrayOf(x1, y1, z2)
                c3 = floatArrayOf(x1, y2, z2)
                defUv = floatArrayOf(z1, 16f - y2, z2, 16f - y1)
            }
            "up" -> {
                c0 = floatArrayOf(x1, y2, z1)
                c1 = floatArrayOf(x1, y2, z2)
                c2 = floatArrayOf(x2, y2, z2)
                c3 = floatArrayOf(x2, y2, z1)
                defUv = floatArrayOf(x1, z1, x2, z2)
            }
            "down" -> {
                c0 = floatArrayOf(x1, y1, z2)
                c1 = floatArrayOf(x1, y1, z1)
                c2 = floatArrayOf(x2, y1, z1)
                c3 = floatArrayOf(x2, y1, z2)
                defUv = floatArrayOf(x1, 16f - z2, x2, 16f - z1)
            }
            else -> return
        }

        val corners = arrayOf(c0, c1, c2, c3)
        el.rotation?.let { rot ->
            for (pt in corners) {
                applyElementRotation(pt, rot)
            }
        }
        if (partRotX != 0 || partRotY != 0) {
            for (pt in corners) {
                applyBlockstateRotation(pt, partRotX, partRotY)
            }
        }
        if (partOffsetX != 0f || partOffsetY != 0f || partOffsetZ != 0f || fitScale != 1f) {
            for (pt in corners) {
                val tx = pt[0] + partOffsetX
                val ty = pt[1] + partOffsetY
                val tz = pt[2] + partOffsetZ
                pt[0] = 8f + (tx - 8f) * fitScale
                pt[1] = ty * fitScale
                pt[2] = 8f + (tz - 8f) * fitScale
            }
        }

        val lp0 = toMeterPos(corners[0])
        val lp1 = toMeterPos(corners[1])
        val lp2 = toMeterPos(corners[2])
        val lp3 = toMeterPos(corners[3])

        val p0 = transformWorldPoint(lp0, worldPos, worldScale, worldYawDeg, worldPitchDeg)
        val p1 = transformWorldPoint(lp1, worldPos, worldScale, worldYawDeg, worldPitchDeg)
        val p2 = transformWorldPoint(lp2, worldPos, worldScale, worldYawDeg, worldPitchDeg)
        val p3 = transformWorldPoint(lp3, worldPos, worldScale, worldYawDeg, worldPitchDeg)

        val eDown = Vector3(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z)
        val eRight = Vector3(p3.x - p0.x, p3.y - p0.y, p3.z - p0.z)
        var nx = eDown.y * eRight.z - eDown.z * eRight.y
        var ny = eDown.z * eRight.x - eDown.x * eRight.z
        var nz = eDown.x * eRight.y - eDown.y * eRight.x
        val nLen = sqrt(nx * nx + ny * ny + nz * nz)
        if (nLen > 1e-7f) {
            nx /= nLen
            ny /= nLen
            nz /= nLen
        } else {
            nx = 0f; ny = 1f; nz = 0f
        }
        val normal = Vector3(nx, ny, nz)

        val tLen = sqrt(eRight.x * eRight.x + eRight.y * eRight.y + eRight.z * eRight.z)
        val tangent = if (tLen > 1e-7f) {
            Vector4(eRight.x / tLen, eRight.y / tLen, eRight.z / tLen, 1f)
        } else {
            Vector4(1f, 0f, 0f, 1f)
        }

        val planeDist = ((p0.x * nx + p0.y * ny + p0.z * nz) * 500f).roundToInt().toLong() and 0xFFFFFL
        val qx = ((nx * 20f).roundToInt() + 32).toLong() and 0x7FL
        val qy = ((ny * 20f).roundToInt() + 32).toLong() and 0x7FL
        val qz = ((nz * 20f).roundToInt() + 32).toLong() and 0x7FL
        val planeKey = (qx shl 34) or (qy shl 27) or (qz shl 20) or planeDist
        val nudge = if (!emittedPlaneKeys.add(planeKey)) (0.0009f * worldScale) else 0f

        val fp0 = if (nudge > 0f) Vector3(p0.x + nx * nudge, p0.y + ny * nudge, p0.z + nz * nudge) else p0
        val fp1 = if (nudge > 0f) Vector3(p1.x + nx * nudge, p1.y + ny * nudge, p1.z + nz * nudge) else p1
        val fp2 = if (nudge > 0f) Vector3(p2.x + nx * nudge, p2.y + ny * nudge, p2.z + nz * nudge) else p2
        val fp3 = if (nudge > 0f) Vector3(p3.x + nx * nudge, p3.y + ny * nudge, p3.z + nz * nudge) else p3

        val rawUv = face.uv ?: defUv
        val col = face.tileIndex % gridCols
        val row = face.tileIndex / gridCols
        val tileOriginX = (col * slotPx + gutterPx).toFloat()
        val tileOriginY = (row * slotPx + gutterPx).toFloat()
        val scalePx = tilePx / 16f

        fun mapUv(u16: Float, v16: Float): Vector2 {
            val px = tileOriginX + u16 * scalePx
            val py = tileOriginY + v16 * scalePx
            return Vector2(px / atlasW, 1f - (py / atlasH))
        }

        val u1 = rawUv[0]
        val v1 = rawUv[1]
        val u2 = rawUv[2]
        val v2 = rawUv[3]

        val baseCornersUv = arrayOf(
            mapUv(u1, v1),
            mapUv(u1, v2),
            mapUv(u2, v2),
            mapUv(u2, v1),
        )
        val rotSteps = ((face.uvRotation / 90) % 4 + 4) % 4
        val uv0 = baseCornersUv[(0 - rotSteps + 4) % 4]
        val uv1 = baseCornersUv[(1 - rotSteps + 4) % 4]
        val uv2 = baseCornersUv[(2 - rotSteps + 4) % 4]
        val uv3 = baseCornersUv[(3 - rotSteps + 4) % 4]

        fun vertexColor(localV: Vector3): Color4 {
            val groundAo = if (localV.y < 0.04f && ny < 0.5f) 0.88f else 1.0f
            val s = (groundAo * ambientBrightness).coerceIn(0.25f, 1.0f)
            if (redstonePower != null) {
                val strength = redstonePower / 15f
                val red = if (redstonePower == 0) 0.30f else 0.4f + strength * 0.6f
                val green = (strength * strength * 0.7f - 0.5f).coerceAtLeast(0f)
                val blue = (strength * strength * 0.6f - 0.7f).coerceAtLeast(0f)
                return Color4(red * s, green * s, blue * s, 1f)
            }
            return Color4(s, s, s, 1.0f)
        }

        val baseIdx = positions.size
        positions.add(fp0); positions.add(fp1); positions.add(fp2); positions.add(fp3)
        normals.add(normal); normals.add(normal); normals.add(normal); normals.add(normal)
        tangents.add(tangent); tangents.add(tangent); tangents.add(tangent); tangents.add(tangent)
        uvs.add(uv0); uvs.add(uv1); uvs.add(uv2); uvs.add(uv3)
        val vc0 = vertexColor(lp0)
        val vc1 = vertexColor(lp1)
        val vc2 = vertexColor(lp2)
        val vc3 = vertexColor(lp3)
        colors.add(vc0); colors.add(vc1); colors.add(vc2); colors.add(vc3)

        indices.add(baseIdx)
        indices.add(baseIdx + 1)
        indices.add(baseIdx + 2)
        indices.add(baseIdx)
        indices.add(baseIdx + 2)
        indices.add(baseIdx + 3)

        if (synthesizeBackFace) {
            val bNormal = Vector3(-normal.x, -normal.y, -normal.z)
            val bTangent = Vector4(-tangent.x, -tangent.y, -tangent.z, 1f)
            val bIdx = positions.size
            positions.add(fp3); positions.add(fp2); positions.add(fp1); positions.add(fp0)
            normals.add(bNormal); normals.add(bNormal); normals.add(bNormal); normals.add(bNormal)
            tangents.add(bTangent); tangents.add(bTangent); tangents.add(bTangent); tangents.add(bTangent)
            uvs.add(uv3); uvs.add(uv2); uvs.add(uv1); uvs.add(uv0)
            colors.add(vc3); colors.add(vc2); colors.add(vc1); colors.add(vc0)
            indices.add(bIdx); indices.add(bIdx + 1); indices.add(bIdx + 2)
            indices.add(bIdx); indices.add(bIdx + 2); indices.add(bIdx + 3)
        }
    }

    private fun toMeterPos(pt16: FloatArray): Vector3 =
        Vector3((pt16[0] - 8f) / 16f, pt16[1] / 16f, (pt16[2] - 8f) / 16f)

    private fun transformWorldPoint(
        local: Vector3,
        worldPos: Vector3,
        worldScale: Float,
        yawDeg: Float,
        pitchDeg: Float,
    ): Vector3 {
        var x = local.x * worldScale
        var y = local.y * worldScale
        var z = local.z * worldScale
        if (pitchDeg != 0f) {
            val r = Math.toRadians(pitchDeg.toDouble())
            val c = cos(r).toFloat()
            val s = sin(r).toFloat()
            val ny = y * c - z * s
            val nz = y * s + z * c
            y = ny; z = nz
        }
        if (yawDeg != 0f) {
            val r = Math.toRadians(yawDeg.toDouble())
            val c = cos(r).toFloat()
            val s = sin(r).toFloat()
            val nx = x * c + z * s
            val nz = -x * s + z * c
            x = nx; z = nz
        }
        return Vector3(x + worldPos.x, y + worldPos.y, z + worldPos.z)
    }

    private fun rotateWorldDir(dir: Vector3, yawDeg: Float, pitchDeg: Float): Vector3 {
        var x = dir.x
        var y = dir.y
        var z = dir.z
        if (pitchDeg != 0f) {
            val r = Math.toRadians(pitchDeg.toDouble())
            val c = cos(r).toFloat()
            val s = sin(r).toFloat()
            val ny = y * c - z * s
            val nz = y * s + z * c
            y = ny; z = nz
        }
        if (yawDeg != 0f) {
            val r = Math.toRadians(yawDeg.toDouble())
            val c = cos(r).toFloat()
            val s = sin(r).toFloat()
            val nx = x * c + z * s
            val nz = -x * s + z * c
            x = nx; z = nz
        }
        return Vector3(x, y, z)
    }

    private fun applyElementRotation(pt: FloatArray, rot: ElementRotation) {
        var dx = pt[0] - rot.originX
        var dy = pt[1] - rot.originY
        var dz = pt[2] - rot.originZ
        val rad = Math.toRadians(rot.angleDeg.toDouble())
        val c = cos(rad).toFloat()
        val s = sin(rad).toFloat()
        val scale = if (rot.rescale && abs(c) > 1e-4f) (1f / abs(c)) else 1f

        when (rot.axis) {
            'x' -> {
                val ny = (dy * c - dz * s) * scale
                val nz = (dy * s + dz * c) * scale
                dy = ny; dz = nz
            }
            'y' -> {
                val nx = (dx * c + dz * s) * scale
                val nz = (-dx * s + dz * c) * scale
                dx = nx; dz = nz
            }
            'z' -> {
                val nx = (dx * c - dy * s) * scale
                val ny = (dx * s + dy * c) * scale
                dx = nx; dy = ny
            }
        }
        pt[0] = rot.originX + dx
        pt[1] = rot.originY + dy
        pt[2] = rot.originZ + dz
    }

    private fun applyBlockstateRotation(pt: FloatArray, rotXDeg: Int, rotYDeg: Int) {
        var dx = pt[0] - 8f
        var dy = pt[1] - 8f
        var dz = pt[2] - 8f

        if (rotXDeg != 0) {
            val rad = Math.toRadians((-rotXDeg).toDouble())
            val c = cos(rad).toFloat()
            val s = sin(rad).toFloat()
            val ny = dy * c - dz * s
            val nz = dy * s + dz * c
            dy = ny; dz = nz
        }
        if (rotYDeg != 0) {
            val rad = Math.toRadians((-rotYDeg).toDouble())
            val c = cos(rad).toFloat()
            val s = sin(rad).toFloat()
            val nx = dx * c + dz * s
            val nz = -dx * s + dz * c
            dx = nx; dz = nz
        }

        pt[0] = 8f + dx
        pt[1] = 8f + dy
        pt[2] = 8f + dz
    }

    private fun addBoxGeometry(
        x0: Float,
        y0: Float,
        z0: Float,
        x1: Float,
        y1: Float,
        z1: Float,
        positions: MutableList<Vector3>,
        normals: MutableList<Vector3>,
        indices: MutableList<Int>,
    ) {
        fun quad(v0: Vector3, v1: Vector3, v2: Vector3, v3: Vector3, n: Vector3) {
            val base = positions.size
            positions.add(v0); positions.add(v1); positions.add(v2); positions.add(v3)
            normals.add(n); normals.add(n); normals.add(n); normals.add(n)
            indices.add(base); indices.add(base + 1); indices.add(base + 2)
            indices.add(base); indices.add(base + 2); indices.add(base + 3)
        }
        quad(Vector3(x0, y1, z1), Vector3(x0, y0, z1), Vector3(x1, y0, z1), Vector3(x1, y1, z1), Vector3(0f, 0f, 1f))
        quad(Vector3(x1, y1, z0), Vector3(x1, y0, z0), Vector3(x0, y0, z0), Vector3(x0, y1, z0), Vector3(0f, 0f, -1f))
        quad(Vector3(x1, y1, z1), Vector3(x1, y0, z1), Vector3(x1, y0, z0), Vector3(x1, y1, z0), Vector3(1f, 0f, 0f))
        quad(Vector3(x0, y1, z0), Vector3(x0, y0, z0), Vector3(x0, y0, z1), Vector3(x0, y1, z1), Vector3(-1f, 0f, 0f))
        quad(Vector3(x0, y1, z0), Vector3(x0, y1, z1), Vector3(x1, y1, z1), Vector3(x1, y1, z0), Vector3(0f, 1f, 0f))
        quad(Vector3(x0, y0, z1), Vector3(x0, y0, z0), Vector3(x1, y0, z0), Vector3(x1, y0, z1), Vector3(0f, -1f, 0f))
    }

    private fun computeBounds(positions: List<Vector3>): BoundingBox {
        var minX = Float.POSITIVE_INFINITY
        var minY = Float.POSITIVE_INFINITY
        var minZ = Float.POSITIVE_INFINITY
        var maxX = Float.NEGATIVE_INFINITY
        var maxY = Float.NEGATIVE_INFINITY
        var maxZ = Float.NEGATIVE_INFINITY
        for (p in positions) {
            minX = min(minX, p.x); minY = min(minY, p.y); minZ = min(minZ, p.z)
            maxX = max(maxX, p.x); maxY = max(maxY, p.y); maxZ = max(maxZ, p.z)
        }
        return BoundingBox(
            Vector3((minX + maxX) * 0.5f, (minY + maxY) * 0.5f, (minZ + maxZ) * 0.5f),
            Vector3(
                max(0.005f, (maxX - minX) * 0.5f),
                max(0.005f, (maxY - minY) * 0.5f),
                max(0.005f, (maxZ - minZ) * 0.5f),
            ),
        )
    }
}
