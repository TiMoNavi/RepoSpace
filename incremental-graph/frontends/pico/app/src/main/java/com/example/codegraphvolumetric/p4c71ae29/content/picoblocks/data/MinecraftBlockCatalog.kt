package com.example.codegraphvolumetric.p4c71ae29.content.picoblocks.data

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

data class Aabb(val minX: Float, val minY: Float, val minZ: Float, val maxX: Float, val maxY: Float, val maxZ: Float)
data class ElementRotation(val originX: Float, val originY: Float, val originZ: Float, val axis: Char, val angleDeg: Float, val rescale: Boolean)
data class ElementFace(val dir: String, val tileIndex: Int, val uv: FloatArray?, val uvRotation: Int, val tintType: Int, val cullFace: String?, val cutout: Boolean)
data class BlockElement(val fromX: Float, val fromY: Float, val fromZ: Float, val toX: Float, val toY: Float, val toZ: Float, val rotation: ElementRotation?, val shade: Boolean, val faces: List<ElementFace>)
data class ModelPart(val rotX: Int, val rotY: Int, val uvLock: Boolean, val partOffsetX: Float, val partOffsetY: Float, val partOffsetZ: Float, val centerOffsetX: Float, val centerOffsetY: Float, val centerOffsetZ: Float, val fitScale: Float, val elements: List<BlockElement>)
data class BlockRecord(val id: String, val renderLayer: Int, val parts: List<ModelPart>, val collisionBoxes: List<Aabb>, val stateDesc: String = "") {
    val occludesCell = renderLayer != 2 && parts.any { part ->
        part.fitScale == 1f && part.partOffsetX == 0f && part.partOffsetY == 0f && part.partOffsetZ == 0f &&
            part.centerOffsetX == 0f && part.centerOffsetY == 0f && part.centerOffsetZ == 0f &&
            part.elements.any { element -> element.rotation == null && element.fromX == 0f && element.fromY == 0f && element.fromZ == 0f && element.toX == 16f && element.toY == 16f && element.toZ == 16f && element.faces.size == 6 }
    }
}
data class BlockCatalogData(val gridCols: Int, val gridRows: Int, val tilePx: Int, val gutterPx: Int, val byId: Map<String, BlockRecord>)

object MinecraftBlockCatalogLoader {
    private val dirs = arrayOf("down", "up", "north", "south", "west", "east")

    suspend fun load(context: Context): BlockCatalogData = withContext(Dispatchers.IO) {
        val root = JSONObject(context.assets.open("mc/blocks_catalog.json").bufferedReader().use { it.readText() })
        val blocks = root.getJSONArray("blocks")
        val result = (0 until blocks.length()).map { index ->
            val block = blocks.getJSONObject(index)
            val partsJson = block.getJSONArray("parts")
            val parts = (0 until partsJson.length()).map { readPart(partsJson.getJSONObject(it)) }
            val boxesJson = block.optJSONArray("aabb")
            val boxes = if (boxesJson == null) emptyList() else (0 until boxesJson.length()).map {
                val b = boxesJson.getJSONArray(it)
                Aabb(b.getDouble(0).toFloat(), b.getDouble(1).toFloat(), b.getDouble(2).toFloat(), b.getDouble(3).toFloat(), b.getDouble(4).toFloat(), b.getDouble(5).toFloat())
            }
            BlockRecord(block.getString("id"), block.optInt("ly", 0), parts, boxes, block.optString("st", ""))
        }.associateBy { it.id }
        BlockCatalogData(root.getInt("gridCols"), root.getInt("gridRows"), root.getInt("tilePx"), root.getInt("gutterPx"), result)
    }

    private fun readPart(json: JSONObject): ModelPart {
        val elements = json.getJSONArray("els")
        val parsed = (0 until elements.length()).map { index ->
            val element = elements.getJSONObject(index)
            val from = element.getJSONArray("f"); val to = element.getJSONArray("t")
            val rotation = element.optJSONObject("rot")?.let { r ->
                val origin = r.getJSONArray("o")
                ElementRotation(origin.getDouble(0).toFloat(), origin.getDouble(1).toFloat(), origin.getDouble(2).toFloat(), r.getString("ax")[0], r.getDouble("an").toFloat(), r.optBoolean("rs", false))
            }
            val facesJson = element.getJSONObject("fc")
            val faces = dirs.mapNotNull { dir ->
                val face = facesJson.optJSONObject(dir) ?: return@mapNotNull null
                val uvJson = face.optJSONArray("uv")
                val uv = uvJson?.let { floatArrayOf(it.getDouble(0).toFloat(), it.getDouble(1).toFloat(), it.getDouble(2).toFloat(), it.getDouble(3).toFloat()) }
                ElementFace(dir, face.getInt("ti_idx"), uv, face.optInt("r", 0), face.optInt("ti", 0), if (face.has("cf")) face.getString("cf") else null, face.optBoolean("cut", false))
            }
            BlockElement(from.getDouble(0).toFloat(), from.getDouble(1).toFloat(), from.getDouble(2).toFloat(), to.getDouble(0).toFloat(), to.getDouble(1).toFloat(), to.getDouble(2).toFloat(), rotation, !element.optBoolean("ns", false), faces)
        }
        val partOffset = json.optJSONArray("po"); val centerOffset = json.optJSONArray("co")
        return ModelPart(json.optInt("rx", 0), json.optInt("ry", 0), json.optBoolean("uvl", false), partOffset?.optDouble(0, 0.0)?.toFloat() ?: 0f, partOffset?.optDouble(1, 0.0)?.toFloat() ?: 0f, partOffset?.optDouble(2, 0.0)?.toFloat() ?: 0f, centerOffset?.optDouble(0, 0.0)?.toFloat() ?: 0f, centerOffset?.optDouble(1, 0.0)?.toFloat() ?: 0f, centerOffset?.optDouble(2, 0.0)?.toFloat() ?: 0f, json.optDouble("sc", 1.0).toFloat(), parsed)
    }
}
