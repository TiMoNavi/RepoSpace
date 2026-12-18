package com.example.codegraphvolumetric.p4c71ae29.visualization.galaxy3d

import org.json.JSONArray
import com.example.codegraphvolumetric.p4c71ae29.visualization.driftState
import com.example.codegraphvolumetric.p4c71ae29.visualization.strings
import org.json.JSONObject
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

internal const val GALAXY_R0 = 14.0f
internal const val GALAXY_FLAT_Y = 0.62f
internal const val GALAXY_L2_SCALE = 1.45f
internal const val GALAXY_COMPACT_K = 0.50f
internal const val GALAXY_SUB_K = 1.90f

internal data class Vec3(var x: Float = 0f, var y: Float = 0f, var z: Float = 0f) {
    fun copyOf(): Vec3 = Vec3(x, y, z)
    fun set(nx: Float, ny: Float, nz: Float): Vec3 { x = nx; y = ny; z = nz; return this }
    fun setFrom(o: Vec3): Vec3 { x = o.x; y = o.y; z = o.z; return this }
    fun lengthSq(): Float = x * x + y * y + z * z
    fun length(): Float = sqrt(lengthSq())
    fun dot(o: Vec3): Float = x * o.x + y * o.y + z * o.z
    fun distanceTo(o: Vec3): Float {
        val dx = x - o.x; val dy = y - o.y; val dz = z - o.z
        return sqrt(dx * dx + dy * dy + dz * dz)
    }
    fun normalized(): Vec3 {
        val l = length()
        return if (l > 1e-6f) Vec3(x / l, y / l, z / l) else Vec3(0f, 1f, 0f)
    }
    fun normalizeInPlace(): Vec3 {
        val l = length()
        if (l > 1e-6f) { x /= l; y /= l; z /= l } else { x = 0f; y = 1f; z = 0f }
        return this
    }
    fun plus(o: Vec3): Vec3 = Vec3(x + o.x, y + o.y, z + o.z)
    fun minus(o: Vec3): Vec3 = Vec3(x - o.x, y - o.y, z - o.z)
    fun times(s: Float): Vec3 = Vec3(x * s, y * s, z * s)
    fun addScaled(o: Vec3, s: Float): Vec3 = Vec3(x + o.x * s, y + o.y * s, z + o.z * s)
    fun addScaledInPlace(o: Vec3, s: Float): Vec3 { x += o.x * s; y += o.y * s; z += o.z * s; return this }
    fun lerpInPlace(target: Vec3, t: Float): Vec3 {
        x += (target.x - x) * t
        y += (target.y - y) * t
        z += (target.z - z) * t
        return this
    }
    fun cross(o: Vec3): Vec3 = Vec3(
        y * o.z - z * o.y,
        z * o.x - x * o.z,
        x * o.y - y * o.x,
    )
    fun projectOnPlane(planeNormal: Vec3): Vec3 {
        val d = dot(planeNormal)
        return Vec3(x - planeNormal.x * d, y - planeNormal.y * d, z - planeNormal.z * d)
    }
    fun applyAxisAngle(axis: Vec3, angleRad: Float): Vec3 {
        val u = axis.normalized()
        val c = cos(angleRad)
        val s = sin(angleRad)
        val kDotV = u.dot(this)
        val kCrossV = u.cross(this)
        return Vec3(
            x * c + kCrossV.x * s + u.x * kDotV * (1f - c),
            y * c + kCrossV.y * s + u.y * kDotV * (1f - c),
            z * c + kCrossV.z * s + u.z * kDotV * (1f - c),
        )
    }
    fun applyQuat(q: Quat4): Vec3 {
        val qx = q.x; val qy = q.y; val qz = q.z; val qw = q.w
        val ix = qw * x + qy * z - qz * y
        val iy = qw * y + qz * x - qx * z
        val iz = qw * z + qx * y - qy * x
        val iw = -qx * x - qy * y - qz * z
        return Vec3(
            ix * qw + iw * -qx + iy * -qz - iz * -qy,
            iy * qw + iw * -qy + iz * -qx - ix * -qz,
            iz * qw + iw * -qz + ix * -qy - iy * -qx,
        )
    }
    companion object {
        val UP = Vec3(0f, 1f, 0f)
        val RIGHT = Vec3(1f, 0f, 0f)
        val FORWARD = Vec3(0f, 0f, 1f)
    }
}

internal data class Quat4(var x: Float = 0f, var y: Float = 0f, var z: Float = 0f, var w: Float = 1f) {
    fun normalizeInPlace(): Quat4 {
        val l = sqrt(x * x + y * y + z * z + w * w)
        if (l > 1e-6f) { x /= l; y /= l; z /= l; w /= l } else { x = 0f; y = 0f; z = 0f; w = 1f }
        return this
    }
    companion object {
        val IDENTITY = Quat4(0f, 0f, 0f, 1f)
        fun fromUnitVectors(from: Vec3, to: Vec3): Quat4 {
            val r = from.dot(to) + 1f
            return if (r < 1e-6f) {
                if (abs(from.x) > abs(from.z)) Quat4(-from.y, from.x, 0f, 0f).normalizeInPlace()
                else Quat4(0f, -from.z, from.y, 0f).normalizeInPlace()
            } else {
                val c = from.cross(to)
                Quat4(c.x, c.y, c.z, r).normalizeInPlace()
            }
        }
    }
}

internal data class RgbColor(val r: Float, val g: Float, val b: Float) {
    fun lerp(target: RgbColor, t: Float): RgbColor {
        val k = t.coerceIn(0f, 1f)
        return RgbColor(
            r + (target.r - r) * k,
            g + (target.g - g) * k,
            b + (target.b - b) * k,
        )
    }
    fun scale(s: Float): RgbColor = RgbColor(r * s, g * s, b * s)
    fun toComposeArgb(): Int {
        val ir = (r.coerceIn(0f, 1f) * 255f).toInt()
        val ig = (g.coerceIn(0f, 1f) * 255f).toInt()
        val ib = (b.coerceIn(0f, 1f) * 255f).toInt()
        return (0xFF shl 24) or (ir shl 16) or (ig shl 8) or ib
    }
    companion object {
        val WHITE = RgbColor(1f, 1f, 1f)
        val WARM = parseHex("#fff2dc")
        val DUSK = parseHex("#7f8fa8")
        val ARM_TINT = parseHex("#d8e8ff")
        val DIM = parseHex("#1e293b")
        val DRIFT_RED = parseHex("#ef4444")
        val DRIFT_LIGHT = parseHex("#fca5a5")
        val AMBER = parseHex("#f59e0b")

        fun parseHex(hex: String, fallback: Int = 0x38C8FF): RgbColor {
            val cleaned = hex.trim().removePrefix("#")
            val rgb = cleaned.toLongOrNull(16)?.toInt() ?: fallback
            return RgbColor(
                ((rgb ushr 16) and 0xFF) / 255f,
                ((rgb ushr 8) and 0xFF) / 255f,
                (rgb and 0xFF) / 255f,
            )
        }
    }
}

/** Deterministic string-seeded pseudo-random in [0, 1), matching Android & Web galaxy-3d-client.js. */
internal fun galaxySeededRand(str: String): Float {
    var h = 2166136261u
    for (i in str.indices) {
        h = h xor str[i].code.toUInt()
        h *= 16777619u
    }
    h = h xor (h shr 13)
    h *= 1274126177u
    h = h xor (h shr 16)
    return (h.toDouble() / 4294967296.0).toFloat()
}

/** Spherical (latDeg, lonDeg) to unit vector on sphere, matching Android & Web sphToUnit. */
internal fun galaxySphToUnit(latDeg: Float, lonDeg: Float): Vec3 {
    val lat = latDeg * (PI.toFloat() / 180f)
    val lon = lonDeg * (PI.toFloat() / 180f)
    val cosLat = cos(lat)
    return Vec3(cosLat * sin(lon), sin(lat), cosLat * cos(lon)).normalizeInPlace()
}

internal fun smoothstep(edge0: Float, edge1: Float, x: Float): Float {
    val t = ((x - edge0) / (edge1 - edge0)).coerceIn(0f, 1f)
    return t * t * (3f - 2f * t)
}

internal data class GalaxyMeta(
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
    val starPath: String,
    val planets: List<String>,
    val planetLinks: List<Pair<Int, Int>>,
    val skills: List<String>,
    val isBlackhole: Boolean,
    val isGhost: Boolean,
    val driftState: String = "none",
    val driftReasons: List<String> = emptyList(),
    val driftIds: List<String> = emptyList(),
)

internal data class GalaxySubGroupDef(
    val id: String,
    val name: String,
    val dx: Float,
    val dy: Float,
    val dr: Float,
    val subScale: Float,
    val miniStars: Int,
    val fileCount: Int,
    val systems: List<GalaxySystemDef>,
    val childGroups: List<GalaxySubGroupDef>,
)

internal data class GalaxyClusterDef(
    val id: String,
    val name: String,
    val colorHex: String,
    val color: RgbColor,
    val latDeg: Float,
    val lonDeg: Float,
    val isGrand: Boolean,
    val scaleFactor: Float,
    val ellipticity: Float,
    val tilt: Float,
    val starCount: Int,
    val groups: List<GalaxySubGroupDef>,
    val internalLinks: List<Pair<String, String>>,
    val containerLinks: Map<String, List<Pair<String, String>>>,
    val driftState: String = "none",
    val driftReasons: List<String> = emptyList(),
    val driftIds: List<String> = emptyList(),
)

internal data class GalaxyRedViolationDef(
    val fromId: String,
    val toId: String,
    val shellIdx: Int,
    val label: String,
)

internal data class GalaxyQueryPreset(
    val key: String,
    val label: String,
    val ids: List<String>,
)

internal data class GalaxyStarLink(
    val fromId: String,
    val toId: String,
    val weight: Float,
)

internal data class GalaxyStar(
    val id: String,
    val path: String,
    val moduleId: String,
    val driftState: String = "none",
    val driftReasons: List<String> = emptyList(),
    val driftIds: List<String> = emptyList(),
)

internal data class GalaxyDocument(
    val rawJson: String,
    val meta: GalaxyMeta,
    val clusters: List<GalaxyClusterDef>,
    val redViolations: List<GalaxyRedViolationDef>,
    val queryPresets: List<GalaxyQueryPreset>,
    val starLinks: List<GalaxyStarLink>,
    val galaxyLinks: List<GalaxyStarLink>,
    val stars: List<GalaxyStar> = emptyList(),
)

internal object GalaxyNebulaDecoder {
    fun decode(rawJson: String): GalaxyDocument {
        val root = JSONObject(rawJson)
        return decodeFromRoot(rawJson, root)
    }

    fun decodeFromRoot(rawJson: String, root: JSONObject): GalaxyDocument {
        val metaObj = root.optJSONObject("meta") ?: JSONObject()
        val liveObj = root.optJSONObject("liveDataset") ?: root
        val clustersArr = liveObj.optJSONArray("clustersDef") ?: JSONArray()
        val clusters = ArrayList<GalaxyClusterDef>(clustersArr.length())
        for (i in 0 until clustersArr.length()) {
            val obj = clustersArr.optJSONObject(i) ?: continue
            val hex = obj.optString("color", "#38c8ff")
            val internalLinks = decodePairs(obj.optJSONArray("internalLinks") ?: obj.optJSONArray("internalArcs"))
            val containerLinks = LinkedHashMap<String, List<Pair<String, String>>>()
            val cLinksObj = obj.optJSONObject("containerLinks")
            if (cLinksObj != null) {
                val keys = cLinksObj.keys()
                while (keys.hasNext()) {
                    val key = keys.next()
                    val pairs = decodePairs(cLinksObj.optJSONArray(key))
                    if (pairs.isNotEmpty()) containerLinks[key] = pairs
                }
            }
            clusters += GalaxyClusterDef(
                id = obj.optString("id", "gal-$i"),
                name = obj.optString("name", "星系 ${i + 1}"),
                colorHex = hex,
                color = RgbColor.parseHex(hex),
                latDeg = obj.optDouble("lat", 0.0).toFloat(),
                lonDeg = obj.optDouble("lon", 0.0).toFloat(),
                isGrand = obj.optBoolean("isGrand", false),
                scaleFactor = obj.optDouble("scaleFactor", 1.0).toFloat().coerceIn(0.5f, 2.2f),
                ellipticity = obj.optDouble("ellipticity", 1.15).toFloat().coerceIn(0.7f, 1.8f),
                tilt = obj.optDouble("tilt", 0.0).toFloat(),
                starCount = obj.optInt("starCount", 340).coerceIn(80, 1400),
                groups = decodeGroups(obj.optJSONArray("groups")),
                internalLinks = internalLinks,
                containerLinks = containerLinks,
                driftState = obj.driftState(),
                driftReasons = obj.strings("driftReasons"),
                driftIds = obj.strings("driftIds"),
            )
        }

        val starArray = liveObj.optJSONArray("stars")
        val stars = (0 until (starArray?.length() ?: 0)).mapNotNull { index ->
            val star = starArray?.optJSONObject(index) ?: return@mapNotNull null
            GalaxyStar(
                id = star.optString("id"),
                path = star.optString("path", star.optString("file")),
                moduleId = star.optString("moduleId", star.optString("clusterId")),
                driftState = star.driftState(),
                driftReasons = star.strings("driftReasons"),
                driftIds = star.strings("driftIds"),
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
                    shellIdx = r.optInt("shellIdx", i % 3),
                    label = r.optString("label", r.optString("reason", "循环越权依赖")),
                )
            }
        }

        val presets = ArrayList<GalaxyQueryPreset>()
        val presetsObj = liveObj.optJSONObject("queryPresets")
        if (presetsObj != null) {
            val keys = presetsObj.keys()
            while (keys.hasNext()) {
                val key = keys.next()
                val pObj = presetsObj.optJSONObject(key) ?: continue
                val idsArr = pObj.optJSONArray("ids") ?: continue
                val ids = ArrayList<String>(idsArr.length())
                for (j in 0 until idsArr.length()) {
                    val id = idsArr.optString(j, "")
                    if (id.isNotBlank()) ids += id
                }
                if (ids.isNotEmpty()) {
                    presets += GalaxyQueryPreset(
                        key = key,
                        label = pObj.optString("label", key),
                        ids = ids,
                    )
                }
            }
        }

        val starLinks = decodeWeightedLinks(liveObj.optJSONArray("starLinks"))
        val galaxyLinks = decodeWeightedLinks(liveObj.optJSONArray("galaxyLinks"))

        return GalaxyDocument(
            rawJson = rawJson,
            meta = GalaxyMeta(
                title = metaObj.optString("title", "星系知识图谱 3D"),
                projectName = metaObj.optString("projectName", "archify"),
                fileCount = metaObj.optInt("fileCount", 0),
                galaxyCount = metaObj.optInt("galaxyCount", clusters.size),
                starCount = metaObj.optInt("starCount", 0),
                cycleCount = metaObj.optInt("cycleCount", redViolations.size),
                datasetLabel = liveObj.optString("label", "星系图谱"),
            ),
            clusters = clusters,
            stars = stars,
            redViolations = redViolations,
            queryPresets = presets,
            starLinks = starLinks,
            galaxyLinks = galaxyLinks,
        )
    }

    private fun decodeGroups(arr: JSONArray?): List<GalaxySubGroupDef> {
        if (arr == null) return emptyList()
        val out = ArrayList<GalaxySubGroupDef>(arr.length())
        for (i in 0 until arr.length()) {
            val g = arr.optJSONObject(i) ?: continue
            val sysArr = g.optJSONArray("systems")
            val systems = ArrayList<GalaxySystemDef>(sysArr?.length() ?: 0)
            if (sysArr != null) {
                for (sIdx in 0 until sysArr.length()) {
                    val s = sysArr.optJSONObject(sIdx) ?: continue
                    val id = s.optString("id", "sys-$i-$sIdx")
                    val planets = decodeStrings(s.optJSONArray("planets"))
                    val pLinks = decodeIntPairs(s.optJSONArray("planetLinks"))
                    val skills = decodeStrings(s.optJSONArray("skills"))
                    systems += GalaxySystemDef(
                        id = id,
                        name = s.optString("name", id),
                        dx = s.optDouble("dx", 0.0).toFloat(),
                        dy = s.optDouble("dy", 0.0).toFloat(),
                        dr = s.optDouble("dr", 0.0).toFloat(),
                        size = s.optDouble("size", 0.50).toFloat().coerceIn(0.25f, 1.5f),
                        starPath = s.optString("star", ""),
                        planets = planets,
                        planetLinks = pLinks,
                        skills = skills,
                        isBlackhole = s.optBoolean("isBlackhole", false) || id == "sys-blackhole",
                        isGhost = s.optBoolean("isGhost", false),
                        driftState = s.driftState(),
                        driftReasons = s.strings("driftReasons"),
                        driftIds = s.strings("driftIds"),
                    )
                }
            }
            val childGroups = decodeGroups(g.optJSONArray("groups"))
            out += GalaxySubGroupDef(
                id = g.optString("id", "grp-$i"),
                name = g.optString("name", "星团 ${i + 1}"),
                dx = g.optDouble("dx", 0.0).toFloat(),
                dy = g.optDouble("dy", 0.0).toFloat(),
                dr = g.optDouble("dr", 0.0).toFloat(),
                subScale = g.optDouble("subScale", 0.72).toFloat().coerceIn(0.4f, 1.35f),
                miniStars = g.optInt("miniStars", 65).coerceIn(20, 240),
                fileCount = g.optInt("fileCount", 0),
                systems = systems,
                childGroups = childGroups,
            )
        }
        return out
    }

    private fun decodeStrings(arr: JSONArray?): List<String> {
        if (arr == null) return emptyList()
        val out = ArrayList<String>(arr.length())
        for (i in 0 until arr.length()) {
            val s = arr.optString(i, "")
            if (s.isNotBlank()) out += s
        }
        return out
    }

    private fun decodeIntPairs(arr: JSONArray?): List<Pair<Int, Int>> {
        if (arr == null) return emptyList()
        val out = ArrayList<Pair<Int, Int>>(arr.length())
        for (i in 0 until arr.length()) {
            val p = arr.optJSONArray(i) ?: continue
            if (p.length() >= 2) out += p.optInt(0, -1) to p.optInt(1, -1)
        }
        return out
    }

    private fun decodePairs(arr: JSONArray?): List<Pair<String, String>> {
        if (arr == null) return emptyList()
        val out = ArrayList<Pair<String, String>>(arr.length())
        for (i in 0 until arr.length()) {
            val p = arr.optJSONArray(i) ?: continue
            if (p.length() >= 2) {
                val a = p.optString(0, "")
                val b = p.optString(1, "")
                if (a.isNotBlank() && b.isNotBlank()) out += a to b
            }
        }
        return out
    }

    private fun decodeWeightedLinks(arr: JSONArray?): List<GalaxyStarLink> {
        if (arr == null) return emptyList()
        val out = ArrayList<GalaxyStarLink>(arr.length())
        for (i in 0 until arr.length()) {
            val p = arr.optJSONArray(i) ?: continue
            if (p.length() >= 2) {
                val a = p.optString(0, "")
                val b = p.optString(1, "")
                val w = if (p.length() >= 3) p.optDouble(2, 1.0).toFloat() else 1f
                if (a.isNotBlank() && b.isNotBlank()) out += GalaxyStarLink(a, b, w)
            }
        }
        return out
    }
}
