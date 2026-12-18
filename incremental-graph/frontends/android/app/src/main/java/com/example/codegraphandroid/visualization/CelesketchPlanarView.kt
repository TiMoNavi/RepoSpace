package com.example.codegraphandroid.visualization

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

private data class CsNode(
    val id: String,
    val parent: String?,
    val type: String,
    val name: String,
    val color: Color,
    val x: Float,
    val y: Float,
    val z: Float,
)

private data class CsEdge(
    val id: String,
    val fromId: String,
    val toId: String,
    val thickness: Float,
)

private fun parseCsColor(raw: String?): Color = when (raw) {
    "theme-1" -> Color(0xFF58E7FF)
    "theme-2" -> Color(0xFF90A8FF)
    "theme-3" -> Color(0xFFFFBF5E)
    "theme-4" -> Color(0xFF45F2C8)
    else -> Color(0xFFE8EDF5)
}

private fun parseCsDocument(doc: JSONObject): Pair<List<CsNode>, List<CsEdge>> {
    val nodes = mutableListOf<CsNode>()
    val cArr = doc.optJSONArray("components") ?: JSONArray()
    for (i in 0 until cArr.length()) {
        val o = cArr.optJSONObject(i) ?: continue
        val p = o.optJSONArray("position") ?: continue
        if (p.length() < 3) continue
        val parentStr = o.optString("parent").takeUnless { it.isBlank() || it == "null" }
        nodes += CsNode(
            id = o.optString("id"),
            parent = parentStr,
            type = o.optString("type", "module"),
            name = o.optString("name", o.optString("id")),
            color = parseCsColor(o.optString("color")),
            x = p.optDouble(0, 0.0).toFloat() * 1.7f,
            y = p.optDouble(1, 0.0).toFloat() * 1.7f,
            z = p.optDouble(2, 0.0).toFloat() * 1.7f,
        )
    }
    val edges = mutableListOf<CsEdge>()
    val eArr = doc.optJSONArray("connections") ?: JSONArray()
    for (i in 0 until eArr.length()) {
        val o = eArr.optJSONObject(i) ?: continue
        val fromId = o.optJSONObject("from")?.optString("componentId").orEmpty()
        val toId = o.optJSONObject("to")?.optString("componentId").orEmpty()
        if (fromId.isBlank() || toId.isBlank()) continue
        val t = o.optJSONObject("traffic")?.optString("thickness")
        val thick = when (t) { "high" -> 3.6f; "low" -> 1.8f; else -> 2.5f }
        edges += CsEdge(o.optString("id", "e$i"), fromId, toId, thick)
    }
    return nodes to edges
}

/**
 * Native Android planar 2.5D isometric neon Celesketch renderer sharing the exact same
 * recursive `celesketch-3d` document JSON as Web and PICO Spatial.
 */
@Composable
fun CelesketchPlanarView(diagram: CelesketchDiagram, modifier: Modifier = Modifier) {
    val (allNodes, allEdges) = remember(diagram.envelope.rawJson) { parseCsDocument(diagram.documentJson) }
    val byId = remember(allNodes) { allNodes.associateBy { it.id } }
    val childrenByParent = remember(allNodes) { allNodes.groupBy { it.parent } }

    fun pathOf(id: String): List<CsNode> {
        val out = mutableListOf<CsNode>()
        val seen = HashSet<String>()
        var cur = byId[id]
        while (cur != null && seen.add(cur.id)) {
            out += cur
            cur = cur.parent?.let(byId::get)
        }
        return out.reversed()
    }

    var world by remember(diagram.envelope.rawJson) { mutableStateOf<String?>(null) }
    var selectedId by remember(diagram.envelope.rawJson) { mutableStateOf<String?>(null) }
    var yawDeg by remember { mutableFloatStateOf(-28f) }
    var pitchDeg by remember { mutableFloatStateOf(26f) }
    var zoom by remember { mutableFloatStateOf(1f) }
    var projectedPositions by remember { mutableStateOf<Map<String, Offset>>(emptyMap()) }

    val visibleNodes = remember(childrenByParent, world) { childrenByParent[world].orEmpty() }
    val visibleById = remember(visibleNodes) { visibleNodes.associateBy { it.id } }
    val worldPathIds = remember(byId, world) { world?.let { pathOf(it).map(CsNode::id) }.orEmpty() }

    val visibleEdges = remember(allEdges, visibleById, worldPathIds) {
        fun projectEnd(id: String): Pair<Boolean, String>? {
            val p = pathOf(id).map(CsNode::id)
            if (p.size > worldPathIds.size && p.take(worldPathIds.size) == worldPathIds) {
                val local = p[worldPathIds.size]
                if (visibleById.containsKey(local)) return true to local
            }
            return if (byId.containsKey(id)) false to id else null
        }
        allEdges.mapNotNull { e ->
            val a = projectEnd(e.fromId) ?: return@mapNotNull null
            val b = projectEnd(e.toId) ?: return@mapNotNull null
            if (!a.first && !b.first) return@mapNotNull null
            if (a.first && b.first && a.second == b.second) return@mapNotNull null
            Triple(e, a, b)
        }
    }

    val selectedNode = selectedId?.let(visibleById::get)
    val selectedHasChildren = selectedNode != null && !childrenByParent[selectedNode.id].isNullOrEmpty()
    val breadcrumb = remember(diagram.envelope.title, world, byId) {
        val rootName = diagram.documentJson.optString("name", diagram.envelope.title)
        if (world == null) rootName
        else (listOf(rootName) + pathOf(world!!).map(CsNode::name)).joinToString("  ›  ")
    }

    Box(
        modifier = modifier
            .background(Brush.radialGradient(listOf(Color(0xFF0A1424), Color(0xFF050504))))
            .pointerInput(world, visibleNodes) {
                detectDragGestures { change, dragAmount ->
                    change.consume()
                    yawDeg = (yawDeg + dragAmount.x * 0.25f) % 360f
                    pitchDeg = (pitchDeg + dragAmount.y * 0.20f).coerceIn(4f, 68f)
                }
            }
            .pointerInput(world, visibleNodes, selectedId) {
                detectTapGestures { tap ->
                    val hit = projectedPositions.entries.minByOrNull { (_, pos) ->
                        hypot(pos.x - tap.x, pos.y - tap.y)
                    }
                    if (hit != null && hypot(hit.value.x - tap.x, hit.value.y - tap.y) <= 56f) {
                        if (selectedId == hit.key && !childrenByParent[hit.key].isNullOrEmpty()) {
                            world = hit.key
                            selectedId = null
                        } else {
                            selectedId = hit.key
                        }
                    } else {
                        selectedId = null
                    }
                }
            },
    ) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            val w = size.width
            val h = size.height
            val cxScreen = w * 0.5f
            val cyScreen = h * 0.52f

            val yaw = (yawDeg * PI / 180.0).toFloat()
            val pitch = (pitchDeg * PI / 180.0).toFloat()
            val cosY = cos(yaw); val sinY = sin(yaw)
            val cosP = cos(pitch); val sinP = sin(pitch)

            val cx = if (visibleNodes.isEmpty()) 0f else visibleNodes.map(CsNode::x).average().toFloat()
            val cy = if (visibleNodes.isEmpty()) 0f else visibleNodes.map(CsNode::y).average().toFloat()
            val cz = if (visibleNodes.isEmpty()) 0f else visibleNodes.map(CsNode::z).average().toFloat()
            val span = if (visibleNodes.isEmpty()) 4f else max(
                4.2f,
                visibleNodes.maxOf { max(kotlin.math.abs(it.x - cx), kotlin.math.abs(it.z - cz)) } * 2.2f
            )
            val pxScale = (min(w, h) * 0.68f / span) * zoom

            fun project3D(px: Float, py: Float, pz: Float): Triple<Float, Float, Float> {
                val dx = px - cx; val dy = py - cy; val dz = pz - cz
                val x1 = dx * cosY + dz * sinY
                val z1 = -dx * sinY + dz * cosY
                val y2 = dy * cosP - z1 * sinP
                val z2 = dy * sinP + z1 * cosP
                return Triple(cxScreen + x1 * pxScale, cyScreen - y2 * pxScale, z2)
            }

            // Circular workbench ring & subtle grid
            val baseY = (visibleNodes.minOfOrNull { it.y } ?: 0f) - 1.1f
            val ringRadius = span * 0.56f
            val ringPath = Path()
            for (i in 0..48) {
                val a = (i * 2.0 * PI / 48.0).toFloat()
                val (sx, sy, _) = project3D(cx + cos(a) * ringRadius, baseY, cz + sin(a) * ringRadius)
                if (i == 0) ringPath.moveTo(sx, sy) else ringPath.lineTo(sx, sy)
            }
            drawPath(ringPath, color = Color(0xFF58E7FF).copy(alpha = 0.20f), style = Stroke(width = 7f))
            drawPath(ringPath, color = Color(0xFF58E7FF).copy(alpha = 0.62f), style = Stroke(width = 2f))

            // Draw glowing curved pipes
            visibleEdges.forEach { (edge, endA, endB) ->
                val nodeA = if (endA.first) visibleById[endA.second] else null
                val nodeB = if (endB.first) visibleById[endB.second] else null
                val pA = nodeA?.let { project3D(it.x, it.y, it.z) }
                val pB = nodeB?.let { project3D(it.x, it.y, it.z) }
                val start = pA?.let { Offset(it.first, it.second) } ?: pB?.let { Offset(it.first - 64f, it.second - 42f) } ?: return@forEach
                val end = pB?.let { Offset(it.first, it.second) } ?: pA?.let { Offset(it.first + 64f, it.second - 42f) } ?: return@forEach
                val colA = (byId[endA.second]?.color ?: Color(0xFF58E7FF))
                val colB = (byId[endB.second]?.color ?: Color(0xFF90A8FF))
                val ctrl = Offset((start.x + end.x) * 0.5f, min(start.y, end.y) - 24f)
                val path = Path().apply { moveTo(start.x, start.y); quadraticTo(ctrl.x, ctrl.y, end.x, end.y) }
                val brush = Brush.linearGradient(
                    colors = listOf(
                        colA.copy(alpha = if (endA.first) 0.85f else 0.05f),
                        colB.copy(alpha = if (endB.first) 0.85f else 0.05f),
                    ),
                    start = start, end = end,
                )
                drawPath(path, brush = brush, alpha = 0.24f, style = Stroke(width = edge.thickness * 4.2f, cap = StrokeCap.Round))
                drawPath(path, brush = brush, alpha = 0.86f, style = Stroke(width = edge.thickness, cap = StrokeCap.Round))
            }

            // Sort nodes back-to-front and draw neon icons + halos
            val projected = visibleNodes.map { n ->
                val (sx, sy, depth) = project3D(n.x, n.y, n.z)
                Triple(n, Offset(sx, sy), depth)
            }.sortedBy { it.third }

            val nextMap = HashMap<String, Offset>(projected.size)
            projected.forEach { (node, pos, _) ->
                nextMap[node.id] = pos
                val isSel = node.id == selectedId
                val r = (if (isSel) 26f else 21f) * zoom.coerceIn(0.75f, 1.35f)
                // Soft radial bloom halo
                drawCircle(
                    brush = Brush.radialGradient(
                        listOf(node.color.copy(alpha = if (isSel) 0.65f else 0.42f), Color.Transparent),
                        center = pos,
                        radius = r * 2.5f,
                    ),
                    radius = r * 2.5f,
                    center = pos,
                )
                // Dark translucent shell + glowing neon outline
                drawRoundRect(
                    color = node.color.copy(alpha = 0.16f),
                    topLeft = Offset(pos.x - r, pos.y - r * 0.78f),
                    size = Size(r * 2f, r * 1.56f),
                    cornerRadius = CornerRadius(10f, 10f),
                )
                drawRoundRect(
                    color = node.color.copy(alpha = if (isSel) 1f else 0.9f),
                    topLeft = Offset(pos.x - r, pos.y - r * 0.78f),
                    size = Size(r * 2f, r * 1.56f),
                    cornerRadius = CornerRadius(10f, 10f),
                    style = Stroke(width = if (isSel) 3.2f else 2.0f),
                )
            }
            projectedPositions = nextMap
        }

        // Top stats pill
        Row(
            modifier = Modifier
                .align(Alignment.TopStart)
                .padding(16.dp)
                .clip(RoundedCornerShape(999.dp))
                .background(Color(0xB8060C16))
                .padding(horizontal = 14.dp, vertical = 7.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("▦ CELESKETCH", color = Color(0xFFFEF3C4), fontWeight = FontWeight.Bold, fontSize = 12.sp)
            Text(
                "${visibleNodes.size} 节点 · ${visibleEdges.size} 连线",
                color = Color(0xFFB4AFA3),
                fontSize = 12.sp,
            )
        }

        // Bottom control pill (Back / Breadcrumb / Enter / Reset)
        Row(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .padding(bottom = 16.dp)
                .clip(RoundedCornerShape(24.dp))
                .background(Color(0xCC060C16))
                .padding(horizontal = 16.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            if (world != null) {
                Button(
                    onClick = {
                        val p = pathOf(world!!)
                        world = p.dropLast(1).lastOrNull()?.id
                        selectedId = null
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0x33FFFFFF)),
                ) { Text("‹ Back", color = Color(0xFFFCFAF2)) }
            }
            Column {
                Text(breadcrumb, color = Color(0xFFFCFAF2), fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.titleSmall)
                Text(
                    when {
                        selectedNode != null && selectedHasChildren -> "${selectedNode.name} · 再次点击或点 Enter 递归展开"
                        selectedNode != null -> "${selectedNode.name} · ${selectedNode.type.uppercase()}"
                        else -> "拖拽旋转 · 点击节点检查 · 双击递归展开"
                    },
                    color = if (selectedNode != null) Color(0xFFFEF3C4) else Color(0xFFB4AFA3),
                    style = MaterialTheme.typography.labelSmall,
                )
            }
            if (selectedHasChildren && selectedNode != null) {
                Button(
                    onClick = { world = selectedNode.id; selectedId = null },
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0x33FEF3C4)),
                ) { Text("Enter ›", color = Color(0xFFFEF3C4), fontWeight = FontWeight.SemiBold) }
            }
            Button(
                onClick = { yawDeg = -28f; pitchDeg = 26f; zoom = 1f },
                colors = ButtonDefaults.buttonColors(containerColor = Color(0x22FFFFFF)),
            ) { Text("Reset", color = Color(0xFFFCFAF2)) }
        }
    }
}
