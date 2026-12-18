package com.example.codegraphandroid.visualization

import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

internal const val CS_CELL_SIZE = 1.7f

internal data class CelesketchComponent(
    val id: String,
    val parent: String?,
    val type: String,
    val name: String,
    val color: RgbColor,
    val gridX: Float,
    val gridY: Float,
    val gridZ: Float,
)

internal data class CelesketchConnection(
    val id: String,
    val fromId: String,
    val toId: String,
    val thickness: String,
)

internal data class CelesketchDocument(
    val name: String,
    val description: String,
    val components: List<CelesketchComponent>,
    val connections: List<CelesketchConnection>,
) {
    val byId: Map<String, CelesketchComponent> = components.associateBy { it.id }
    val childrenByParent: Map<String?, List<CelesketchComponent>> = components.groupBy { it.parent }

    fun componentPath(id: String): List<CelesketchComponent> {
        val out = ArrayList<CelesketchComponent>()
        val seen = HashSet<String>()
        var cur = byId[id]
        while (cur != null && seen.add(cur.id)) {
            out += cur
            cur = cur.parent?.let { byId[it] }
        }
        return out.reversed()
    }

    fun childCount(id: String): Int = childrenByParent[id]?.size ?: 0
}

internal data class ProjectedConnectionEndpoint(
    val isLocal: Boolean,
    val id: String,
    val component: CelesketchComponent?,
)

internal data class ProjectedConnection(
    val connection: CelesketchConnection,
    val from: ProjectedConnectionEndpoint,
    val to: ProjectedConnectionEndpoint,
)

internal data class CelesketchComponentInstance(
    val component: CelesketchComponent,
    val position: Vec3,
    val spinSpeedY: Float,
    val childCount: Int,
    val shellVerts: FloatArray, // stride 7: x, y, z, r, g, b, a (triangles)
    val edgeVerts: FloatArray,  // stride 7: x, y, z, r, g, b, a (lines)
)

/** Sampled orthogonal rounded-corner polyline for animated conduit pulses. */
internal class CelesketchWispCurve(
    val samples: Array<Vec3>,
    val fromColor: RgbColor,
    val toColor: RgbColor,
    var phase: Float,
    val speed: Float,
) {
    fun sample(t: Float): Pair<Vec3, RgbColor> {
        val u = t.coerceIn(0f, 0.9999f)
        val fIdx = u * (samples.size - 1)
        val i0 = fIdx.toInt().coerceIn(0, samples.size - 2)
        val frac = fIdx - i0
        val a = samples[i0]
        val b = samples[i0 + 1]
        val pos = Vec3(
            a.x + (b.x - a.x) * frac,
            a.y + (b.y - a.y) * frac,
            a.z + (b.z - a.z) * frac,
        )
        return pos to fromColor.lerp(toColor, u)
    }
}

internal class CelesketchWorldScene(
    val worldId: String?,
    val instances: List<CelesketchComponentInstance>,
    val connectionCount: Int,
    val tubeTriVerts: FloatArray, // stride 7: x, y, z, r, g, b, a
    val tubeEdgeVerts: FloatArray, // stride 7: x, y, z, r, g, b, a (crisp core centerline)
    val latticeVerts: FloatArray,  // stride 4: x, y, z, seed (3D StarLattice matching Lattice.tsx)
    val latticeLo: Vec3,
    val latticeHi: Vec3,
    val wisps: List<CelesketchWispCurve>,
    val recommendedDist: Float,
)

internal object CelesketchDecoder {
    fun resolveColor(raw: String?): RgbColor = when (raw) {
        "theme-1" -> RgbColor.parseHex("#58e7ff")
        "theme-2" -> RgbColor.parseHex("#90a8ff")
        "theme-3" -> RgbColor.parseHex("#ffbf5e")
        "theme-4" -> RgbColor.parseHex("#45f2c8")
        null, "" -> RgbColor.parseHex("#f2f4f8")
        else -> if (raw.startsWith("#")) RgbColor.parseHex(raw, 0x58E7FF) else RgbColor.parseHex("#58e7ff")
    }

    fun decode(docJson: JSONObject, fallbackTitle: String = "Workspace"): CelesketchDocument {
        val root = docJson.optJSONObject("document") ?: docJson
        val compsArr = root.optJSONArray("components") ?: JSONArray()
        val components = ArrayList<CelesketchComponent>(compsArr.length())
        for (i in 0 until compsArr.length()) {
            val o = compsArr.optJSONObject(i) ?: continue
            val p = o.optJSONArray("position")
            val gx = p?.optDouble(0, 0.0)?.toFloat() ?: 0f
            val gy = p?.optDouble(1, 0.0)?.toFloat() ?: 0f
            val gz = p?.optDouble(2, 0.0)?.toFloat() ?: 0f
            val parent = o.optString("parent", "").takeUnless { it.isBlank() || it == "null" }
            val id = o.optString("id", "comp-$i")
            components += CelesketchComponent(
                id = id,
                parent = parent,
                type = o.optString("type", "module"),
                name = o.optString("name", id),
                color = resolveColor(o.optString("color", "")),
                gridX = gx,
                gridY = gy,
                gridZ = gz,
            )
        }

        val connsArr = root.optJSONArray("connections") ?: JSONArray()
        val connections = ArrayList<CelesketchConnection>(connsArr.length())
        for (i in 0 until connsArr.length()) {
            val o = connsArr.optJSONObject(i) ?: continue
            val fromId = o.optJSONObject("from")?.optString("componentId").orEmpty()
            val toId = o.optJSONObject("to")?.optString("componentId").orEmpty()
            if (fromId.isBlank() || toId.isBlank()) continue
            val thick = o.optJSONObject("traffic")?.optString("thickness", "medium") ?: "medium"
            connections += CelesketchConnection(
                id = o.optString("id", "conn-$i"),
                fromId = fromId,
                toId = toId,
                thickness = thick,
            )
        }

        return CelesketchDocument(
            name = root.optString("name", fallbackTitle).ifBlank { fallbackTitle },
            description = root.optString("description", ""),
            components = components,
            connections = connections,
        )
    }
}

internal object CelesketchGeometryBuilder {
    fun projectWorldConnections(doc: CelesketchDocument, worldId: String?): List<ProjectedConnection> {
        val worldPath = if (worldId != null) doc.componentPath(worldId).map { it.id } else emptyList()
        val kids = doc.childrenByParent[worldId].orEmpty()
        val kidById = kids.associateBy { it.id }

        fun resolveEnd(compId: String): ProjectedConnectionEndpoint? {
            if (compId.isBlank()) return null
            val p = doc.componentPath(compId).map { it.id }
            if (p.size > worldPath.size && worldPath.indices.all { i -> p[i] == worldPath[i] }) {
                val localId = p[worldPath.size]
                val localComp = kidById[localId]
                if (localComp != null) return ProjectedConnectionEndpoint(true, localId, localComp)
            }
            val extComp = doc.byId[compId] ?: return null
            return ProjectedConnectionEndpoint(false, compId, extComp)
        }

        val out = ArrayList<ProjectedConnection>()
        for (conn in doc.connections) {
            val a = resolveEnd(conn.fromId) ?: continue
            val b = resolveEnd(conn.toId) ?: continue
            if (!a.isLocal && !b.isLocal) continue
            if (a.isLocal && b.isLocal && a.id == b.id) continue
            out += ProjectedConnection(conn, a, b)
        }
        return out
    }

    fun buildWorld(doc: CelesketchDocument, worldId: String?): CelesketchWorldScene {
        val kids = doc.childrenByParent[worldId].orEmpty()
        val posMap = HashMap<String, Vec3>(kids.size)
        var minX = Float.POSITIVE_INFINITY
        var maxX = Float.NEGATIVE_INFINITY
        var minY = Float.POSITIVE_INFINITY
        var maxY = Float.NEGATIVE_INFINITY
        var minZ = Float.POSITIVE_INFINITY
        var maxZ = Float.NEGATIVE_INFINITY

        for (comp in kids) {
            val p = Vec3(comp.gridX * CS_CELL_SIZE, comp.gridY * CS_CELL_SIZE, comp.gridZ * CS_CELL_SIZE)
            posMap[comp.id] = p
            minX = min(minX, p.x); maxX = max(maxX, p.x)
            minY = min(minY, p.y); maxY = max(maxY, p.y)
            minZ = min(minZ, p.z); maxZ = max(maxZ, p.z)
        }
        if (kids.isEmpty()) {
            minX = -2f; maxX = 2f; minY = -1f; maxY = 1f; minZ = -2f; maxZ = 2f
        }
        val cx = (minX + maxX) * 0.5f
        val cy = (minY + maxY) * 0.5f
        val cz = (minZ + maxZ) * 0.5f

        val instances = kids.map { comp ->
            val raw = posMap[comp.id]!!
            val centered = Vec3(raw.x - cx, raw.y - cy, raw.z - cz)
            buildComponentInstance(comp, centered, doc.childCount(comp.id))
        }

        // Aggregate parallel connections between the same (from, to) pair
        val projected = projectWorldConnections(doc, worldId)
        data class PipeKey(val fromLocal: Boolean, val fromId: String, val toLocal: Boolean, val toId: String)
        val grouped = LinkedHashMap<PipeKey, MutableList<ProjectedConnection>>()
        for (pc in projected) {
            val key = PipeKey(pc.from.isLocal, pc.from.id, pc.to.isLocal, pc.to.id)
            grouped.getOrPut(key) { ArrayList() }.add(pc)
        }

        val tubeTris = ArrayList<Float>(grouped.size * 384)
        val tubeCoreLines = ArrayList<Float>(grouped.size * 128)
        val wisps = ArrayList<CelesketchWispCurve>(grouped.size)

        var pipeIdx = 0
        for ((_, group) in grouped) {
            val pc = group.first()
            val idx = pipeIdx++
            val pA = if (pc.from.isLocal) posMap[pc.from.id]?.let { Vec3(it.x - cx, it.y - cy, it.z - cz) } else null
            val pB = if (pc.to.isLocal) posMap[pc.to.id]?.let { Vec3(it.x - cx, it.y - cy, it.z - cz) } else null
            var start = pA
            var end = pB
            var fadeFrom = false
            var fadeTo = false
            if (start == null && end != null) {
                val dir = if (end.lengthSq() < 0.01f) Vec3(-1f, 0f, 0f) else Vec3(end.x, 0f, end.z).normalizeInPlace()
                start = end.addScaled(dir, 2.6f)
                fadeFrom = true
            }
            if (end == null && start != null) {
                val dir = if (start.lengthSq() < 0.01f) Vec3(1f, 0f, 0f) else Vec3(start.x, 0f, start.z).normalizeInPlace()
                end = start.addScaled(dir, 2.6f)
                fadeTo = true
            }
            if (start == null || end == null) continue

            // Orthogonal Manhattan 3D route with slight lane offset so parallel pipes never collide
            val lane = ((idx % 5) - 2) * 0.16f
            val waypoints = buildOrthogonalWaypoints(start, end, lane, idx)
            val curvePts = sampleRoundedOrthogonalPath(waypoints, cornerRadius = 0.45f)
            if (curvePts.size < 2) continue

            val colA = pc.from.component?.color ?: RgbColor.parseHex("#58e7ff")
            val colB = pc.to.component?.color ?: RgbColor.parseHex("#90a8ff")
            val radius = when (pc.connection.thickness) {
                "high" -> 0.068f
                "low" -> 0.040f
                else -> 0.052f
            }

            // Delicate dark-glass translucent conduit (matching Celesketch Pipe.tsx body = 0.045..0.14)
            appendGradientTube(tubeTris, curvePts, radius, 8, colA, colB, baseAlpha = 0.15f, fadeFrom = fadeFrom, fadeTo = fadeTo)
            appendGradientPolyline(tubeCoreLines, curvePts, colA, colB, baseAlpha = 0.36f, fadeFrom = fadeFrom, fadeTo = fadeTo)

            wisps += CelesketchWispCurve(
                samples = curvePts,
                fromColor = colA,
                toColor = colB,
                phase = (idx * 0.29f) % 1f,
                speed = 0.19f + (idx % 3) * 0.05f,
            )
        }

        // Build 3D StarLattice matching Celesketch Lattice.tsx (regular integer grid of warm-white stars)
        val padXZ = 6
        val padY = 2
        val loX = floor((minX - cx) / CS_CELL_SIZE).toInt() - padXZ
        val hiX = ceil((maxX - cx) / CS_CELL_SIZE).toInt() + padXZ
        val loY = (floor((minY - cy) / CS_CELL_SIZE).toInt() - padY).coerceAtLeast(-3)
        val hiY = (ceil((maxY - cy) / CS_CELL_SIZE).toInt() + padY).coerceAtMost(3)
        val loZ = floor((minZ - cz) / CS_CELL_SIZE).toInt() - padXZ
        val hiZ = ceil((maxZ - cz) / CS_CELL_SIZE).toInt() + padXZ

        val latList = ArrayList<Float>((hiX - loX + 1) * (hiY - loY + 1) * (hiZ - loZ + 1) * 4)
        for (x in loX..hiX) {
            for (y in loY..hiY) {
                for (z in loZ..hiZ) {
                    latList.add(x * CS_CELL_SIZE)
                    latList.add(y * CS_CELL_SIZE)
                    latList.add(z * CS_CELL_SIZE)
                    val h = abs(((x * 73856093) xor (y * 19349663) xor (z * 83492791)) % 1000) / 1000f
                    latList.add(h)
                }
            }
        }

        val span = max(max(maxX - minX, maxY - minY), max(maxZ - minZ, 4.5f))
        return CelesketchWorldScene(
            worldId = worldId,
            instances = instances,
            connectionCount = projected.size,
            tubeTriVerts = tubeTris.toFloatArray(),
            tubeEdgeVerts = tubeCoreLines.toFloatArray(),
            latticeVerts = latList.toFloatArray(),
            latticeLo = Vec3(loX * CS_CELL_SIZE, loY * CS_CELL_SIZE, loZ * CS_CELL_SIZE),
            latticeHi = Vec3(hiX * CS_CELL_SIZE, hiY * CS_CELL_SIZE, hiZ * CS_CELL_SIZE),
            wisps = wisps,
            recommendedDist = max(9.5f, span * 1.48f),
        )
    }

    /** Builds clean Manhattan 90-degree waypoints (X -> Y -> Z or Z -> Y -> X) like Celesketch routing. */
    private fun buildOrthogonalWaypoints(start: Vec3, end: Vec3, lane: Float, idx: Int): List<Vec3> {
        val pts = ArrayList<Vec3>(5)
        pts += start
        val dx = end.x - start.x
        val dy = end.y - start.y
        val dz = end.z - start.z
        val zFirst = (idx % 2 == 0)
        if (abs(dx) > 0.1f && abs(dz) > 0.1f) {
            if (zFirst) {
                val midZ = start.z + dz * 0.5f + lane
                pts += Vec3(start.x, start.y, midZ)
                if (abs(dy) > 0.1f) pts += Vec3(start.x, end.y, midZ)
                pts += Vec3(end.x, end.y, midZ)
            } else {
                val midX = start.x + dx * 0.5f + lane
                pts += Vec3(midX, start.y, start.z)
                if (abs(dy) > 0.1f) pts += Vec3(midX, end.y, start.z)
                pts += Vec3(midX, end.y, end.z)
            }
        } else if (abs(dy) > 0.1f) {
            val midY = start.y + dy * 0.5f
            pts += Vec3(start.x, midY, start.z)
            pts += Vec3(end.x, midY, end.z)
        } else {
            val bump = (if (idx % 2 == 0) 0.55f else -0.55f) + lane * 0.5f
            if (abs(dx) >= abs(dz)) {
                pts += Vec3(start.x, start.y, start.z + bump)
                pts += Vec3(end.x, end.y, end.z + bump)
            } else {
                pts += Vec3(start.x + bump, start.y, start.z)
                pts += Vec3(end.x + bump, end.y, end.z)
            }
        }
        pts += end
        return pts
    }

    /** Rounds every 90-degree corner with a quadratic Bezier fillet, matching Celesketch `buildCurve` (radius = 0.45). */
    private fun sampleRoundedOrthogonalPath(waypoints: List<Vec3>, cornerRadius: Float): Array<Vec3> {
        if (waypoints.size < 2) return waypoints.toTypedArray()
        // Deduplicate near-identical consecutive points
        val clean = ArrayList<Vec3>(waypoints.size)
        for (p in waypoints) {
            if (clean.isEmpty() || clean.last().distanceTo(p) > 0.05f) clean += p
        }
        if (clean.size < 2) return clean.toTypedArray()

        val out = ArrayList<Vec3>(32)
        out += clean.first()
        for (i in 1 until clean.lastIndex) {
            val prev = clean[i - 1]
            val cur = clean[i]
            val next = clean[i + 1]
            val inVec = cur.minus(prev)
            val outVec = next.minus(cur)
            val inLen = inVec.length()
            val outLen = outVec.length()
            if (inLen < 0.05f || outLen < 0.05f) continue
            val r = min(cornerRadius, min(inLen * 0.45f, outLen * 0.45f))
            val a = cur.addScaled(inVec.normalized(), -r)
            val b = cur.addScaled(outVec.normalized(), r)
            if (out.last().distanceTo(a) > 0.04f) out += a
            val cornerSteps = 5
            for (s in 1..cornerSteps) {
                val u = s.toFloat() / cornerSteps
                val omt = 1f - u
                out += Vec3(
                    omt * omt * a.x + 2f * omt * u * cur.x + u * u * b.x,
                    omt * omt * a.y + 2f * omt * u * cur.y + u * u * b.y,
                    omt * omt * a.z + 2f * omt * u * cur.z + u * u * b.z,
                )
            }
        }
        if (out.last().distanceTo(clean.last()) > 0.04f) out += clean.last()
        return out.toTypedArray()
    }

    /** Crisp Celesketch architectural wireframe silhouettes matching social.png & models.tsx. */
    private fun buildComponentInstance(
        comp: CelesketchComponent,
        pos: Vec3,
        childCount: Int,
    ): CelesketchComponentInstance {
        val tris = ArrayList<Float>(512)
        val lines = ArrayList<Float>(512)
        // Very delicate tinted glass body (matching tintBody opacity ~0.12-0.18) + razor-sharp neon EdgeLines
        val shellCol = comp.color.scale(0.20f)
        val edgeCol = comp.color
        val hiEdge = comp.color.lerp(RgbColor.WHITE, 0.35f)
        val shellA = 0.16f
        var spinY = 0f

        when (comp.type) {
            "sql-database", "nosql-database" -> {
                val segs = if (comp.type == "nosql-database") 6 else 24
                for (i in -1..1) {
                    val y = i * 0.31f
                    appendCylinder(tris, lines, 0f, y, 0f, 0.44f, 0.24f, segs, false, shellCol, shellA, edgeCol, 0.92f)
                    // Glowing horizontal data-band ring on each platter
                    appendRing(lines, 0f, y + 0.05f, 0f, 0.445f, segs, hiEdge, 0.85f)
                }
                spinY = 0.16f
            }
            "cdn" -> {
                appendSphere(tris, lines, 0.48f, 14, 9, shellCol, shellA, edgeCol, 0.78f)
                spinY = 0.22f
            }
            "cluster" -> {
                val offsets = arrayOf(
                    floatArrayOf(-0.26f, -0.22f, -0.26f), floatArrayOf(0.26f, -0.22f, -0.26f),
                    floatArrayOf(-0.26f, -0.22f, 0.26f), floatArrayOf(0.26f, -0.22f, 0.26f),
                    floatArrayOf(-0.26f, 0.24f, -0.26f), floatArrayOf(0.26f, 0.24f, -0.26f),
                    floatArrayOf(-0.26f, 0.24f, 0.26f), floatArrayOf(0.26f, 0.24f, 0.26f),
                )
                for (off in offsets) {
                    appendBox(tris, lines, off[0], off[1], off[2], 0.20f, 0.20f, 0.20f, shellCol, shellA, edgeCol, 0.92f)
                }
                // Inter-node mesh links
                pushLine(lines, -0.26f, -0.22f, -0.26f, 0.26f, 0.24f, 0.26f, hiEdge, 0.45f)
                pushLine(lines, 0.26f, -0.22f, -0.26f, -0.26f, 0.24f, 0.26f, hiEdge, 0.45f)
                spinY = 0.20f
            }
            "server" -> {
                // Architectural server rack tower with 3 glowing horizontal blade slots & LED ticks
                appendBox(tris, lines, 0f, 0f, 0f, 0.68f, 0.96f, 0.68f, shellCol, shellA, edgeCol, 0.94f)
                for (row in -1..1) {
                    val ry = row * 0.26f
                    appendBox(tris, lines, 0f, ry, 0.345f, 0.56f, 0.14f, 0.02f, shellCol, 0.12f, hiEdge, 0.80f)
                    pushLine(lines, -0.22f, ry, 0.36f, 0.08f, ry, 0.36f, hiEdge, 0.95f)
                    pushLine(lines, 0.18f, ry, 0.36f, 0.24f, ry, 0.36f, RgbColor.WHITE, 0.95f)
                }
            }
            "desktop-app" -> {
                // Laptop / desktop silhouette: angled screen frame with chart lines + slim keyboard deck
                appendBox(tris, lines, 0f, 0.14f, -0.14f, 0.96f, 0.62f, 0.06f, shellCol, shellA, edgeCol, 0.95f)
                appendBox(tris, lines, 0f, -0.22f, 0.16f, 0.96f, 0.06f, 0.58f, shellCol, shellA, edgeCol, 0.92f)
                // Screen UI header + mini sparkline graph
                pushLine(lines, -0.40f, 0.34f, -0.10f, 0.40f, 0.34f, -0.10f, hiEdge, 0.85f)
                pushLine(lines, -0.34f, 0.02f, -0.10f, -0.12f, 0.16f, -0.10f, hiEdge, 0.92f)
                pushLine(lines, -0.12f, 0.16f, -0.10f, 0.08f, 0.08f, -0.10f, hiEdge, 0.92f)
                pushLine(lines, 0.08f, 0.08f, -0.10f, 0.34f, 0.24f, -0.10f, RgbColor.WHITE, 0.92f)
            }
            "client" -> {
                // Browser window frame with titlebar dots & content panels (like top-center of social.png)
                appendBox(tris, lines, 0f, 0.06f, 0f, 1.02f, 0.68f, 0.07f, shellCol, shellA, edgeCol, 0.95f)
                pushLine(lines, -0.46f, 0.27f, 0.04f, 0.46f, 0.27f, 0.04f, hiEdge, 0.82f)
                // Left card + right text bars
                appendBox(tris, lines, -0.22f, -0.04f, 0.04f, 0.34f, 0.36f, 0.01f, shellCol, 0.10f, hiEdge, 0.78f)
                pushLine(lines, 0.04f, 0.10f, 0.045f, 0.40f, 0.10f, 0.045f, hiEdge, 0.85f)
                pushLine(lines, 0.04f, -0.02f, 0.045f, 0.34f, -0.02f, 0.045f, hiEdge, 0.72f)
                pushLine(lines, 0.04f, -0.14f, 0.045f, 0.28f, -0.14f, 0.045f, hiEdge, 0.65f)
            }
            "view" -> {
                // Layered UI view frame with inner split pane
                appendBox(tris, lines, 0f, 0.04f, 0f, 0.84f, 0.58f, 0.07f, shellCol, shellA, edgeCol, 0.92f)
                pushLine(lines, -0.36f, 0.22f, 0.04f, 0.36f, 0.22f, 0.04f, hiEdge, 0.78f)
                pushLine(lines, -0.12f, 0.22f, 0.04f, -0.12f, -0.22f, 0.04f, hiEdge, 0.68f)
            }
            "queue" -> {
                // Horizontal translucent conduit drum with internal packet rings (bottom-right of social.png)
                appendCylinder(tris, lines, 0f, 0f, 0f, 0.36f, 0.96f, 18, true, shellCol, shellA, edgeCol, 0.92f)
                for (x in floatArrayOf(-0.24f, 0f, 0.24f)) {
                    appendBox(tris, lines, x, 0f, 0f, 0.12f, 0.12f, 0.12f, shellCol, 0.20f, hiEdge, 0.95f)
                }
            }
            "git" -> {
                // Git repository cube with internal branch/merge graph
                appendBox(tris, lines, 0f, 0f, 0f, 0.74f, 0.74f, 0.74f, shellCol, shellA, edgeCol, 0.88f)
                pushLine(lines, -0.16f, -0.24f, 0f, -0.16f, 0.24f, 0f, RgbColor.WHITE, 0.95f)
                pushLine(lines, -0.16f, -0.10f, 0f, 0.18f, 0.08f, 0f, hiEdge, 0.95f)
                pushLine(lines, 0.18f, 0.08f, 0f, -0.16f, 0.22f, 0f, hiEdge, 0.95f)
            }
            "algorithm", "function" -> {
                // Octahedral logic diamond inside sleek bounding frame
                appendBox(tris, lines, 0f, 0f, 0f, 0.72f, 0.72f, 0.72f, shellCol, 0.10f, edgeCol, 0.55f)
                val r = 0.28f
                pushLine(lines, 0f, r, 0f, r, 0f, 0f, hiEdge, 0.95f)
                pushLine(lines, 0f, r, 0f, -r, 0f, 0f, hiEdge, 0.95f)
                pushLine(lines, 0f, r, 0f, 0f, 0f, r, hiEdge, 0.95f)
                pushLine(lines, 0f, r, 0f, 0f, 0f, -r, hiEdge, 0.95f)
                pushLine(lines, 0f, -r, 0f, r, 0f, 0f, hiEdge, 0.95f)
                pushLine(lines, 0f, -r, 0f, -r, 0f, 0f, hiEdge, 0.95f)
                pushLine(lines, 0f, -r, 0f, 0f, 0f, r, hiEdge, 0.95f)
                pushLine(lines, 0f, -r, 0f, 0f, 0f, -r, hiEdge, 0.95f)
                pushLine(lines, r, 0f, 0f, 0f, 0f, r, hiEdge, 0.95f)
                pushLine(lines, 0f, 0f, r, -r, 0f, 0f, hiEdge, 0.95f)
                pushLine(lines, -r, 0f, 0f, 0f, 0f, -r, hiEdge, 0.95f)
                pushLine(lines, 0f, 0f, -r, r, 0f, 0f, hiEdge, 0.95f)
            }
            "gateway" -> {
                // Architectural temple/gateway pillars + pediment (right-center of social.png)
                appendBox(tris, lines, 0f, -0.34f, 0f, 0.94f, 0.10f, 0.64f, shellCol, shellA, edgeCol, 0.92f)
                appendBox(tris, lines, 0f, 0.24f, 0f, 0.94f, 0.08f, 0.64f, shellCol, shellA, edgeCol, 0.92f)
                for (px in floatArrayOf(-0.34f, -0.11f, 0.11f, 0.34f)) {
                    appendCylinder(tris, lines, px, -0.05f, 0f, 0.06f, 0.48f, 8, false, shellCol, shellA, hiEdge, 0.88f)
                }
                pushLine(lines, -0.47f, 0.28f, 0f, 0f, 0.48f, 0f, hiEdge, 0.95f)
                pushLine(lines, 0.47f, 0.28f, 0f, 0f, 0.48f, 0f, hiEdge, 0.95f)
            }
            "gpu" -> {
                // Twin-fan GPU chassis (far right of social.png)
                appendBox(tris, lines, 0f, -0.06f, 0f, 0.98f, 0.38f, 0.62f, shellCol, shellA, edgeCol, 0.94f)
                appendRing(lines, -0.22f, 0.14f, 0f, 0.20f, 16, hiEdge, 0.92f)
                appendRing(lines, 0.22f, 0.14f, 0f, 0.20f, 16, hiEdge, 0.92f)
            }
            "cache" -> {
                appendBox(tris, lines, 0f, -0.16f, 0f, 0.88f, 0.26f, 0.62f, shellCol, shellA, edgeCol, 0.92f)
                // Lightning bolt motif
                pushLine(lines, 0.04f, 0.36f, 0f, -0.12f, 0.12f, 0f, hiEdge, 0.98f)
                pushLine(lines, -0.12f, 0.12f, 0f, 0.08f, 0.12f, 0f, hiEdge, 0.98f)
                pushLine(lines, 0.08f, 0.12f, 0f, -0.06f, -0.02f, 0f, hiEdge, 0.98f)
            }
            "observability" -> {
                appendBox(tris, lines, 0f, 0f, 0f, 0.84f, 0.62f, 0.50f, shellCol, shellA, edgeCol, 0.90f)
                // Heartbeat pulse trace
                pushLine(lines, -0.34f, 0f, 0.26f, -0.14f, 0f, 0.26f, hiEdge, 0.95f)
                pushLine(lines, -0.14f, 0f, 0.26f, -0.05f, 0.20f, 0.26f, RgbColor.WHITE, 0.98f)
                pushLine(lines, -0.05f, 0.20f, 0.26f, 0.05f, -0.18f, 0.26f, RgbColor.WHITE, 0.98f)
                pushLine(lines, 0.05f, -0.18f, 0.26f, 0.14f, 0f, 0.26f, hiEdge, 0.95f)
                pushLine(lines, 0.14f, 0f, 0.26f, 0.34f, 0f, 0.26f, hiEdge, 0.95f)
            }
            else -> {
                // Module / compute: nested double-wireframe architectural cube
                appendBox(tris, lines, 0f, 0f, 0f, 0.78f, 0.78f, 0.78f, shellCol, shellA, edgeCol, 0.92f)
                appendBox(tris, lines, 0f, 0f, 0f, 0.42f, 0.42f, 0.42f, shellCol, 0.10f, hiEdge, 0.62f)
            }
        }

        return CelesketchComponentInstance(
            component = comp,
            position = pos,
            spinSpeedY = spinY,
            childCount = childCount,
            shellVerts = tris.toFloatArray(),
            edgeVerts = lines.toFloatArray(),
        )
    }

    private fun pushVert(out: ArrayList<Float>, x: Float, y: Float, z: Float, col: RgbColor, a: Float) {
        out.add(x); out.add(y); out.add(z)
        out.add(col.r); out.add(col.g); out.add(col.b); out.add(a)
    }

    private fun pushLine(out: ArrayList<Float>, x0: Float, y0: Float, z0: Float, x1: Float, y1: Float, z1: Float, col: RgbColor, a: Float) {
        pushVert(out, x0, y0, z0, col, a)
        pushVert(out, x1, y1, z1, col, a)
    }

    private fun appendRing(lines: ArrayList<Float>, ox: Float, oy: Float, oz: Float, r: Float, segs: Int, col: RgbColor, a: Float) {
        for (i in 0 until segs) {
            val a0 = (i.toFloat() / segs) * (2f * PI.toFloat())
            val a1 = ((i + 1).toFloat() / segs) * (2f * PI.toFloat())
            pushLine(lines, ox + cos(a0) * r, oy, oz + sin(a0) * r, ox + cos(a1) * r, oy, oz + sin(a1) * r, col, a)
        }
    }

    private fun pushQuad(
        tris: ArrayList<Float>,
        ax: Float, ay: Float, az: Float,
        bx: Float, by: Float, bz: Float,
        cx: Float, cy: Float, cz: Float,
        dx: Float, dy: Float, dz: Float,
        col: RgbColor, a: Float,
    ) {
        pushVert(tris, ax, ay, az, col, a)
        pushVert(tris, bx, by, bz, col, a)
        pushVert(tris, cx, cy, cz, col, a)
        pushVert(tris, ax, ay, az, col, a)
        pushVert(tris, cx, cy, cz, col, a)
        pushVert(tris, dx, dy, dz, col, a)
    }

    private fun appendBox(
        tris: ArrayList<Float>,
        lines: ArrayList<Float>,
        ox: Float, oy: Float, oz: Float,
        w: Float, h: Float, d: Float,
        shellCol: RgbColor, shellA: Float,
        edgeCol: RgbColor, edgeA: Float,
    ) {
        val x0 = ox - w * 0.5f; val x1 = ox + w * 0.5f
        val y0 = oy - h * 0.5f; val y1 = oy + h * 0.5f
        val z0 = oz - d * 0.5f; val z1 = oz + d * 0.5f

        pushQuad(tris, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, shellCol, shellA)
        pushQuad(tris, x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0, shellCol, shellA)
        pushQuad(tris, x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0, shellCol, shellA)
        pushQuad(tris, x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, shellCol, shellA)
        pushQuad(tris, x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1, shellCol, shellA)
        pushQuad(tris, x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0, shellCol, shellA)

        pushLine(lines, x0, y0, z0, x1, y0, z0, edgeCol, edgeA)
        pushLine(lines, x1, y0, z0, x1, y0, z1, edgeCol, edgeA)
        pushLine(lines, x1, y0, z1, x0, y0, z1, edgeCol, edgeA)
        pushLine(lines, x0, y0, z1, x0, y0, z0, edgeCol, edgeA)
        pushLine(lines, x0, y1, z0, x1, y1, z0, edgeCol, edgeA)
        pushLine(lines, x1, y1, z0, x1, y1, z1, edgeCol, edgeA)
        pushLine(lines, x1, y1, z1, x0, y1, z1, edgeCol, edgeA)
        pushLine(lines, x0, y1, z1, x0, y1, z0, edgeCol, edgeA)
        pushLine(lines, x0, y0, z0, x0, y1, z0, edgeCol, edgeA)
        pushLine(lines, x1, y0, z0, x1, y1, z0, edgeCol, edgeA)
        pushLine(lines, x1, y0, z1, x1, y1, z1, edgeCol, edgeA)
        pushLine(lines, x0, y0, z1, x0, y1, z1, edgeCol, edgeA)
    }

    private fun appendCylinder(
        tris: ArrayList<Float>,
        lines: ArrayList<Float>,
        ox: Float, oy: Float, oz: Float,
        r: Float, h: Float, segs: Int, horizontalX: Boolean,
        shellCol: RgbColor, shellA: Float,
        edgeCol: RgbColor, edgeA: Float,
    ) {
        val hh = h * 0.5f
        fun pt(ang: Float, axial: Float): Vec3 {
            val c = cos(ang) * r
            val s = sin(ang) * r
            return if (horizontalX) Vec3(ox + axial, oy + c, oz + s) else Vec3(ox + c, oy + axial, oz + s)
        }
        val topCenter = if (horizontalX) Vec3(ox + hh, oy, oz) else Vec3(ox, oy + hh, oz)
        val botCenter = if (horizontalX) Vec3(ox - hh, oy, oz) else Vec3(ox, oy - hh, oz)

        for (i in 0 until segs) {
            val a0 = (i.toFloat() / segs) * (2f * PI.toFloat())
            val a1 = ((i + 1).toFloat() / segs) * (2f * PI.toFloat())
            val b0 = pt(a0, -hh); val b1 = pt(a1, -hh)
            val t0 = pt(a0, hh); val t1 = pt(a1, hh)

            pushQuad(tris, b0.x, b0.y, b0.z, b1.x, b1.y, b1.z, t1.x, t1.y, t1.z, t0.x, t0.y, t0.z, shellCol, shellA)
            pushVert(tris, topCenter.x, topCenter.y, topCenter.z, shellCol, shellA)
            pushVert(tris, t0.x, t0.y, t0.z, shellCol, shellA)
            pushVert(tris, t1.x, t1.y, t1.z, shellCol, shellA)
            pushVert(tris, botCenter.x, botCenter.y, botCenter.z, shellCol, shellA)
            pushVert(tris, b1.x, b1.y, b1.z, shellCol, shellA)
            pushVert(tris, b0.x, b0.y, b0.z, shellCol, shellA)

            pushLine(lines, b0.x, b0.y, b0.z, b1.x, b1.y, b1.z, edgeCol, edgeA)
            pushLine(lines, t0.x, t0.y, t0.z, t1.x, t1.y, t1.z, edgeCol, edgeA)
            if (segs <= 8 || i % max(1, segs / 4) == 0) {
                pushLine(lines, b0.x, b0.y, b0.z, t0.x, t0.y, t0.z, edgeCol, edgeA * 0.65f)
            }
        }
    }

    private fun appendSphere(
        tris: ArrayList<Float>,
        lines: ArrayList<Float>,
        r: Float, lonSegs: Int, latSegs: Int,
        shellCol: RgbColor, shellA: Float,
        edgeCol: RgbColor, edgeA: Float,
    ) {
        fun sp(lat: Int, lon: Int): Vec3 {
            val phi = (lat.toFloat() / latSegs) * PI.toFloat()
            val th = (lon.toFloat() / lonSegs) * (2f * PI.toFloat())
            return Vec3(r * sin(phi) * cos(th), r * cos(phi), r * sin(phi) * sin(th))
        }
        for (la in 0 until latSegs) {
            for (lo in 0 until lonSegs) {
                val p00 = sp(la, lo)
                val p10 = sp(la + 1, lo)
                val p11 = sp(la + 1, lo + 1)
                val p01 = sp(la, lo + 1)
                pushQuad(tris, p00.x, p00.y, p00.z, p10.x, p10.y, p10.z, p11.x, p11.y, p11.z, p01.x, p01.y, p01.z, shellCol, shellA)
                pushLine(lines, p00.x, p00.y, p00.z, p10.x, p10.y, p10.z, edgeCol, edgeA)
                if (la > 0) pushLine(lines, p00.x, p00.y, p00.z, p01.x, p01.y, p01.z, edgeCol, edgeA)
            }
        }
    }

    private fun appendGradientTube(
        tris: ArrayList<Float>,
        centers: Array<Vec3>,
        radius: Float,
        radialSegs: Int,
        colA: RgbColor,
        colB: RgbColor,
        baseAlpha: Float,
        fadeFrom: Boolean,
        fadeTo: Boolean,
    ) {
        val count = centers.size
        val rings = Array(count) { s ->
            val tang = when (s) {
                0 -> centers[1].minus(centers[0])
                count - 1 -> centers[count - 1].minus(centers[count - 2])
                else -> centers[s + 1].minus(centers[s - 1])
            }.normalizeInPlace()
            val ref = if (abs(tang.y) > 0.9f) Vec3.RIGHT else Vec3.UP
            val uAxis = tang.cross(ref).normalizeInPlace()
            val vAxis = tang.cross(uAxis).normalizeInPlace()
            val c = centers[s]
            Array(radialSegs) { k ->
                val ang = (k.toFloat() / radialSegs) * (2f * PI.toFloat())
                val ca = cos(ang) * radius
                val sa = sin(ang) * radius
                Vec3(
                    c.x + uAxis.x * ca + vAxis.x * sa,
                    c.y + uAxis.y * ca + vAxis.y * sa,
                    c.z + uAxis.z * ca + vAxis.z * sa,
                )
            }
        }
        for (s in 0 until count - 1) {
            val u0 = s.toFloat() / (count - 1)
            val u1 = (s + 1).toFloat() / (count - 1)
            val col0 = colA.lerp(colB, u0)
            val col1 = colA.lerp(colB, u1)
            var a0 = baseAlpha
            var a1 = baseAlpha
            if (fadeFrom) { a0 *= smoothstep(0f, 0.35f, u0); a1 *= smoothstep(0f, 0.35f, u1) }
            if (fadeTo) { a0 *= smoothstep(0f, 0.35f, 1f - u0); a1 *= smoothstep(0f, 0.35f, 1f - u1) }
            val r0 = rings[s]
            val r1 = rings[s + 1]
            for (k in 0 until radialSegs) {
                val kn = (k + 1) % radialSegs
                val p00 = r0[k]; val p01 = r0[kn]; val p11 = r1[kn]; val p10 = r1[k]
                pushVert(tris, p00.x, p00.y, p00.z, col0, a0)
                pushVert(tris, p01.x, p01.y, p01.z, col0, a0)
                pushVert(tris, p11.x, p11.y, p11.z, col1, a1)
                pushVert(tris, p00.x, p00.y, p00.z, col0, a0)
                pushVert(tris, p11.x, p11.y, p11.z, col1, a1)
                pushVert(tris, p10.x, p10.y, p10.z, col1, a1)
            }
        }
    }

    private fun appendGradientPolyline(
        lines: ArrayList<Float>,
        centers: Array<Vec3>,
        colA: RgbColor,
        colB: RgbColor,
        baseAlpha: Float,
        fadeFrom: Boolean,
        fadeTo: Boolean,
    ) {
        val count = centers.size
        for (s in 0 until count - 1) {
            val u0 = s.toFloat() / (count - 1)
            val u1 = (s + 1).toFloat() / (count - 1)
            val col0 = colA.lerp(colB, u0)
            val col1 = colA.lerp(colB, u1)
            var a0 = baseAlpha
            var a1 = baseAlpha
            if (fadeFrom) { a0 *= smoothstep(0f, 0.35f, u0); a1 *= smoothstep(0f, 0.35f, u1) }
            if (fadeTo) { a0 *= smoothstep(0f, 0.35f, 1f - u0); a1 *= smoothstep(0f, 0.35f, 1f - u1) }
            pushVert(lines, centers[s].x, centers[s].y, centers[s].z, col0, a0)
            pushVert(lines, centers[s + 1].x, centers[s + 1].y, centers[s + 1].z, col1, a1)
        }
    }
}
