package com.example.codegraphvolumetric.p4c71ae29.visualization.celesketch

import java.util.PriorityQueue
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

private data class Box3(val min: Vec3, val max: Vec3)
private sealed interface ProjectedEnd {
    data class Component(val id: String, val exact: Boolean) : ProjectedEnd
    data class Loose(val position: Vec3) : ProjectedEnd
    data object Boundary : ProjectedEnd
    data class External(val direction: Vec3) : ProjectedEnd
}
private data class ProjectedConnection(val source: GraphConnection, val from: ProjectedEnd, val to: ProjectedEnd)

internal fun buildRenderScene(graph: GraphDocument, world: String?): RenderScene {
    val kids = graph.childrenByParent[world].orEmpty()
    val boxes = kids.associate { it.id to componentBox(it) }
    val bounds = worldBounds(graph, world)
    val projected = projectWorld(graph, world)
    val slotCounts = HashMap<String, Int>()
    val slots = HashMap<String, Int>()
    projected.forEach { route ->
        listOf("from" to route.from, "to" to route.to).forEach { (side, end) ->
            if (end is ProjectedEnd.External || end is ProjectedEnd.Boundary) {
                val key = if (end is ProjectedEnd.External) {
                    val d = end.direction.normalized()
                    val azimuth = (kotlin.math.atan2(d.z.toDouble(), d.x.toDouble()) / (Math.PI / 12)).roundToInt().let { if (it == -12) 12 else it }
                    "$azimuth|${(kotlin.math.asin(d.y.coerceIn(-1f, 1f).toDouble()) / (Math.PI / 6)).roundToInt()}"
                } else "boundary"
                val index = slotCounts[key] ?: 0
                slotCounts[key] = index + 1
                slots[route.source.id + side] = index
            }
        }
    }
    val routes = projected.mapNotNull { route -> routeConnection(graph, route, kids, boxes, bounds, slots) }
    val childCounts = graph.components.groupingBy { it.parent }.eachCount()
    val rendered = kids.map { c ->
        val center = cellCenter(c.position)
        RenderComponent(
            id = c.id, type = c.type, name = c.name, color = colorArgb(c.color, graph.theme),
            x = center.x, y = center.y, z = center.z, width = COMPONENT_UNIT, depth = COMPONENT_UNIT,
            height = COMPONENT_UNIT, parentId = c.parent, level = graph.componentPath(c.id).size - 1,
            hasChildren = (childCounts[c.id] ?: 0) > 0,
        )
    }
    return RenderScene(graph.name, graph.theme, world, rendered, routes, SceneBounds(bounds.min, bounds.max))
}

private fun projectWorld(graph: GraphDocument, world: String?): List<ProjectedConnection> {
    val worldPath = if (world == null) emptyList() else graph.componentPath(world).map { it.id }
    fun projectEnd(endpoint: Endpoint): ProjectedEnd {
        val path: List<String>
        if (endpoint.componentId != null) path = graph.componentPath(endpoint.componentId).map { it.id }
        else path = (endpoint.parent?.let { graph.componentPath(it).map { c -> c.id } } ?: emptyList())
        if (endpoint.componentId == world && world != null) return ProjectedEnd.Boundary
        if (path.size >= worldPath.size && path.take(worldPath.size) == worldPath) {
            if (endpoint.componentId == null && endpoint.position != null && path.size == worldPath.size)
                return ProjectedEnd.Loose(cellCenter(endpoint.position))
            if (path.size > worldPath.size) return ProjectedEnd.Component(path[worldPath.size], endpoint.componentId != null && path.size == worldPath.size + 1)
        }
        return ProjectedEnd.External(externalDirection(graph, worldPath, path, endpoint))
    }

    val result = ArrayList<ProjectedConnection>()
    graph.connections.forEach { connection ->
        val from = projectEnd(connection.from)
        val to = projectEnd(connection.to)
        val local = { e: ProjectedEnd -> e is ProjectedEnd.Component || e is ProjectedEnd.Loose }
        if (!local(from) && !local(to) && !(from is ProjectedEnd.Boundary && to is ProjectedEnd.External) && !(to is ProjectedEnd.Boundary && from is ProjectedEnd.External)) return@forEach
        if (from is ProjectedEnd.Component && to is ProjectedEnd.Component && from.id == to.id) return@forEach
        if (from is ProjectedEnd.Boundary && to is ProjectedEnd.Boundary) return@forEach
        result += ProjectedConnection(connection, from, to)
    }
    return result
}

private fun externalDirection(graph: GraphDocument, worldPath: List<String>, endpointPath: List<String>, remote: Endpoint): Vec3 {
    var i = 0
    while (i < worldPath.size && i < endpointPath.size && worldPath[i] == endpointPath[i]) i++
    val commonWorld = if (i == 0) null else worldPath[i - 1]
    val localBranch = worldPath.getOrNull(i)
    val remoteBranch = endpointPath.getOrNull(i)
    if (localBranch == null) return Vec3(1f, 0f, 0f)
    val a = componentCenter(graph.componentById[localBranch] ?: return Vec3(1f, 0f, 0f))
    val b = when {
        remoteBranch != null -> graph.componentById[remoteBranch]?.let(::componentCenter)
        remote.position != null && endpointPath.size == i -> cellCenter(remote.position)
        else -> null
    }
    if (b != null) return (b - a).normalized()
    val siblings = graph.childrenByParent[commonWorld].orEmpty()
    val centroid = if (siblings.isEmpty()) Vec3(0f, 0f, 0f) else siblings.map(::componentCenter).reduce(Vec3::plus) * (1f / siblings.size)
    return (a - centroid).normalized(Vec3(-1f, 0f, 0f))
}

private fun componentCenter(c: GraphComponent) = cellCenter(c.position)
private fun componentBox(c: GraphComponent) = Box3(componentCenter(c) - Vec3(HALF_UNIT, HALF_UNIT, HALF_UNIT), componentCenter(c) + Vec3(HALF_UNIT, HALF_UNIT, HALF_UNIT))

private fun worldBounds(graph: GraphDocument, world: String?): Box3 {
    val boxes = graph.childrenByParent[world].orEmpty().map(::componentBox).toMutableList()
    graph.connections.forEach { connection ->
        listOf(connection.from, connection.to).forEach { end ->
            if (end.componentId == null && end.parent == world && end.position != null) {
                val p = cellCenter(end.position)
                boxes += Box3(p - Vec3(HALF_UNIT, HALF_UNIT, HALF_UNIT), p + Vec3(HALF_UNIT, HALF_UNIT, HALF_UNIT))
            }
        }
    }
    if (boxes.isEmpty()) return Box3(Vec3(-4f, -1f, -4f), Vec3(4f, 1f, 4f))
    return Box3(
        Vec3(boxes.minOf { it.min.x }, boxes.minOf { it.min.y }, boxes.minOf { it.min.z }),
        Vec3(boxes.maxOf { it.max.x }, boxes.maxOf { it.max.y }, boxes.maxOf { it.max.z }),
    )
}

private data class RoutePoint(val point: Vec3, val id: String?, val box: Box3?, val direction: Vec3? = null)
private fun routeConnection(graph: GraphDocument, projected: ProjectedConnection, kids: List<GraphComponent>, boxes: Map<String, Box3>, bounds: Box3, slots: Map<String, Int>): RenderConnection? {
    val c = projected.source
    val componentCenters = kids.associate { it.id to componentCenter(it) }
    val center = Vec3((bounds.min.x + bounds.max.x) / 2f, (bounds.min.y + bounds.max.y) / 2f, (bounds.min.z + bounds.max.z) / 2f)
    val half = Vec3((bounds.max.x - bounds.min.x) / 2f + 2f, (bounds.max.y - bounds.min.y) / 2f + 2f, (bounds.max.z - bounds.min.z) / 2f + 2f)
    fun exitDistance(dir: Vec3): Float = (0..2).minOf { axis ->
        val d = abs(dir.component(axis)); if (d < 1e-5f) Float.POSITIVE_INFINITY else half.component(axis) / d
    }
    fun edgePoint(direction: Vec3, local: Vec3, side: String): Vec3 {
        val d = direction.normalized()
        val slot = slots[c.id + side] ?: 0
        val lane = if (slot == 0) 0f else (if (slot % 2 == 1) 1f else -1f) * ceil(slot / 2f) * (CELL_SIZE / 2f)
        if (abs(d.y) > .7f) return Vec3(local.x + lane, center.y + kotlin.math.sign(d.y) * half.y, local.z)
        val flat = Vec3(d.x, 0f, d.z).normalized()
        return Vec3(center.x + flat.x * exitDistance(flat) - flat.z * lane, local.y, center.z + flat.z * exitDistance(flat) + flat.x * lane)
    }
    fun localPos(): Vec3 = when {
        projected.from is ProjectedEnd.Component -> componentCenters[projected.from.id] ?: center
        projected.to is ProjectedEnd.Component -> componentCenters[projected.to.id] ?: center
        projected.from is ProjectedEnd.Loose -> projected.from.position
        projected.to is ProjectedEnd.Loose -> projected.to.position
        else -> center
    }
    fun directionToward(end: ProjectedEnd): Vec3 = when (end) {
        is ProjectedEnd.External -> end.direction
        is ProjectedEnd.Component -> ((componentCenters[end.id] ?: center) - center).normalized(Vec3(-1f, 0f, 0f))
        is ProjectedEnd.Loose -> (end.position - center).normalized(Vec3(-1f, 0f, 0f))
        is ProjectedEnd.Boundary -> Vec3(-1f, 0f, 0f)
    }
    fun resolve(end: ProjectedEnd, side: String, other: ProjectedEnd): RoutePoint = when (end) {
        is ProjectedEnd.Component -> RoutePoint(componentCenters[end.id] ?: center, end.id, boxes[end.id])
        is ProjectedEnd.Loose -> RoutePoint(end.position, null, null)
        is ProjectedEnd.Boundary -> RoutePoint(edgePoint(directionToward(other), localPos(), side), c.from.componentId ?: c.to.componentId, null)
        is ProjectedEnd.External -> {
            val endpoint = if (side == "from") c.from else c.to
            val id = endpoint.componentId
            val local = localPos()
            val direction = end.direction
            if (id != null && id !in boxes) {
                val distance = exitDistance(direction)
                var remoteCenter = center + direction * distance
                val axis = (0..2).maxBy { abs(direction.component(it)) / max(half.component(it), .001f) }
                val sign = kotlin.math.sign(direction.component(axis)).let { if (it == 0f) 1f else it }
                val edge = if (sign > 0) bounds.max.component(axis) else bounds.min.component(axis)
                // Keep external stubs neatly inside the circular tabletop workbench boundary.
                val paddingCells = if (axis == 1) 0.9f else 1.15f
                remoteCenter = remoteCenter.withComponent(axis, edge + sign * CELL_SIZE * paddingCells)
                RoutePoint(remoteCenter, id, Box3(remoteCenter - Vec3(HALF_UNIT, HALF_UNIT, HALF_UNIT), remoteCenter + Vec3(HALF_UNIT, HALF_UNIT, HALF_UNIT)), direction)
            } else RoutePoint(edgePoint(direction, local, side), id, null, direction)
        }
    }
    val a = resolve(projected.from, "from", projected.to)
    val b = resolve(projected.to, "to", projected.from)
    val localBoxes = boxes.values + listOfNotNull(a.box, b.box).filter { box -> boxes.values.none { it === box } }
    val path = routeBetween(a, b, localBoxes)
    val points = simplifyPath(path)
    if (points.size < 2) return null
    val (fromColor, toColor) = pipeColors(c, graph)
    val plugged = points.toMutableList()
    if (projected.from is ProjectedEnd.Component && plugged.size > 1) plugged[0] = (plugged[0] - (plugged[1] - plugged[0]).normalized() * .5f)
    if (projected.to is ProjectedEnd.Component && plugged.size > 1) plugged[plugged.lastIndex] = plugged.last() - (plugged[plugged.lastIndex - 1] - plugged.last()).normalized() * .5f
    if (projected.from is ProjectedEnd.External && a.box == null) plugged.add(0, remoteTail(plugged[0], projected.from.direction, plugged.getOrNull(1)))
    if (projected.to is ProjectedEnd.External && b.box == null) plugged.add(remoteTail(plugged.last(), projected.to.direction, plugged.getOrNull(plugged.lastIndex - 1)))
    val fadeFrom = projected.from is ProjectedEnd.External || projected.from is ProjectedEnd.Boundary
    val fadeTo = projected.to is ProjectedEnd.External || projected.to is ProjectedEnd.Boundary
    val rounded = roundedPath(plugged)
    return RenderConnection(
        c.id, c.name, c.direction, c.traffic, c.from.componentId, c.to.componentId,
        fromColor, toColor, rounded, (stableHash(c.id) % 1000) / 1000f,
        fadeFrom = fadeFrom, fadeTo = fadeTo,
    )
}

private fun stableHash(text: String): Int { var h = 0; text.forEach { h = h * 31 + it.code }; return abs(h) }
private fun remoteTail(point: Vec3, direction: Vec3, previous: Vec3?): Vec3 {
    val d = direction.normalized()
    val stubLen = 1.35f
    if (previous != null) {
        val segment = point - previous
        if (segment.length() > .000001f && (segment.x*d.x + segment.y*d.y + segment.z*d.z) / segment.length() > .3f) return point + d * stubLen
    }
    val axis = (0..2).maxBy { abs(d.component(it)) }
    return point.withComponent(axis, point.component(axis) + kotlin.math.sign(d.component(axis)).let { if (it == 0f) 1f else it } * stubLen)
}
private fun roundedPath(points: List<Vec3>): List<Vec3> {
    if (points.size < 3) return points
    val result = ArrayList<Vec3>()
    var cursor = points.first()
    for (i in 1 until points.lastIndex) {
        val previous = points[i - 1]
        val current = points[i]
        val next = points[i + 1]
        val incoming = current - previous
        val outgoing = next - current
        val inLength = incoming.length()
        val outLength = outgoing.length()
        val radius = minOf(.45f, inLength / 2f, outLength / 2f)
        if (radius < .0001f) continue
        val a = current - incoming.normalized() * radius
        val b = current + outgoing.normalized() * radius
        if ((cursor - a).length() > .0001f) result += cursor
        // Sample the source quadratic corner curve, preserving the same .45 scene-unit radius.
        for (sample in 0..8) {
            val t = sample / 8f
            val u = 1f - t
            result += a * (u*u) + current * (2f*u*t) + b * (t*t)
        }
        cursor = b
    }
    if ((cursor - points.last()).length() > .0001f) result += cursor
    return result
}
private fun simplifyPath(points: List<Vec3>): List<Vec3> {
    val result = ArrayList<Vec3>()
    for (point in points) {
        if (result.isNotEmpty() && (point - result.last()).length() < .0001f) continue
        if (result.size >= 2) {
            val a = result[result.size - 2]; val b = result.last()
            val d1 = b - a; val d2 = point - b
            val cross = Vec3(d1.y * d2.z - d1.z * d2.y, d1.z * d2.x - d1.x * d2.z, d1.x * d2.y - d1.y * d2.x).length()
            if (cross < .0001f && d1.x * d2.x + d1.y * d2.y + d1.z * d2.z > 0f) { result[result.lastIndex] = point; continue }
        }
        result += point
    }
    return result
}

private data class GridPoint(val x: Int, val y: Int, val z: Int) {
    operator fun plus(o: GridPoint) = GridPoint(x + o.x, y + o.y, z + o.z)
}
private data class GridState(val point: GridPoint, val heading: Int)
private data class QueueNode(val state: GridState, val cost: Float, val score: Float)
private val NEIGHBORS = listOf(GridPoint(1,0,0), GridPoint(-1,0,0), GridPoint(0,1,0), GridPoint(0,-1,0), GridPoint(0,0,1), GridPoint(0,0,-1))

/** Bounded 3-D Manhattan A* keeps the source's axis-aligned, obstacle-avoiding route language. */
private fun routeBetween(from: RoutePoint, to: RoutePoint, boxes: Collection<Box3>): List<Vec3> {
    val step = CELL_SIZE / 4f
    val origin = Vec3(
        floor((min(from.point.x, to.point.x) - 4f) / step) * step,
        floor((min(from.point.y, to.point.y) - 3f) / step) * step,
        floor((min(from.point.z, to.point.z) - 4f) / step) * step,
    )
    fun grid(p: Vec3) = GridPoint(((p.x-origin.x)/step).roundToInt(), ((p.y-origin.y)/step).roundToInt(), ((p.z-origin.z)/step).roundToInt())
    fun world(p: GridPoint) = Vec3(origin.x + p.x*step, origin.y + p.y*step, origin.z + p.z*step)
    fun blocked(p: GridPoint): Boolean {
        val point = world(p)
        return boxes.any { point.x >= it.min.x - .16f && point.x <= it.max.x + .16f && point.y >= it.min.y - .16f && point.y <= it.max.y + .16f && point.z >= it.min.z - .16f && point.z <= it.max.z + .16f }
    }
    fun ports(point: RoutePoint, other: Vec3): List<Pair<Vec3, GridPoint>> {
        if (point.box == null) {
            val q = grid(point.point)
            return listOf(point.point to q)
        }
        val c = point.point
        val delta = other - c
        val axes = listOf(0, 1, 2).sortedByDescending { abs(delta.component(it)) }
        val candidates = LinkedHashMap<GridPoint, Vec3>()
        val lateralAxesByAxis = mapOf(0 to (1 to 2), 1 to (0 to 2), 2 to (0 to 1))
        for (axis in axes) for (sign in listOf(-1, 1)) {
            val (u, v) = lateralAxesByAxis.getValue(axis)
            val plane = c.component(axis) + sign * (HALF_UNIT + .16f + .001f)
            for (du in -1..1) for (dv in -1..1) {
                val face = c.withComponent(axis, c.component(axis) + sign * HALF_UNIT)
                    .withComponent(u, c.component(u) + du * step)
                    .withComponent(v, c.component(v) + dv * step)
                if (abs(face.component(u) - c.component(u)) > HALF_UNIT - .05f || abs(face.component(v) - c.component(v)) > HALF_UNIT - .05f) continue
                val stub = face.withComponent(axis, plane).let(::grid)
                if (blocked(stub)) continue
                candidates.putIfAbsent(stub, face)
            }
        }
        return candidates.map { (stub, face) -> face to stub }
    }
    val starts = ports(from, to.point)
    val goals = ports(to, from.point)
    if (starts.isEmpty() || goals.isEmpty()) return listOf(from.point, to.point)
    val goalByNode = goals.associate { it.second to it.first }
    val startByNode = starts.associate { it.second to it.first }
    val target = to.point
    fun heuristic(p: GridPoint): Float = abs(world(p).x - target.x) + abs(world(p).z - target.z) + 1.15f * abs(world(p).y - target.y)
    val queue = PriorityQueue<QueueNode>(compareBy { it.score })
    val previous = HashMap<GridState, GridState>()
    val costs = HashMap<GridState, Float>()
    startByNode.keys.forEach { node ->
        val state = GridState(node, 6)
        costs[state] = 0f
        queue += QueueNode(state, 0f, heuristic(node))
    }
    var found: GridState? = null
    var iterations = 0
    while (queue.isNotEmpty() && iterations++ < 350_000) {
        val item = queue.remove()
        if (item.cost > (costs[item.state] ?: Float.POSITIVE_INFINITY)) continue
        if (item.state.point in goalByNode) { found = item.state; break }
        for ((directionIndex, d) in NEIGHBORS.withIndex()) {
            val n = item.state.point + d
            val start = startByNode.keys.first()
            if (abs(n.x-start.x) > 160 || abs(n.y-start.y) > 96 || abs(n.z-start.z) > 160 || (blocked(n) && n !in goalByNode)) continue
            val vertical = directionIndex == 2 || directionIndex == 3
            val bend = item.state.heading != 6 && item.state.heading != directionIndex
            val next = GridState(n, directionIndex)
            val nextCost = item.cost + step * (if (vertical) 1.15f else 1f) + if (bend) 1.2f else 0f
            if (nextCost < (costs[next] ?: Float.POSITIVE_INFINITY)) {
                costs[next] = nextCost
                previous[next] = item.state
                queue += QueueNode(next, nextCost, nextCost + heuristic(n))
            }
        }
    }
    val end = found ?: return listOf(from.point, to.point)
    val states = ArrayList<GridState>()
    var state = end
    states += state
    while (state in previous) { state = previous.getValue(state); states += state }
    states.reverse()
    val startFace = startByNode[states.first().point] ?: from.point
    val goalFace = goalByNode[end.point] ?: to.point
    return listOf(startFace) + states.map { world(it.point) } + listOf(goalFace)
}

