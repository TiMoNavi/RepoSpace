package com.example.codegraphvolumetric.p4c71ae29.visualization.dependency3d
import org.json.JSONArray
import com.example.codegraphvolumetric.p4c71ae29.visualization.driftState
import com.example.codegraphvolumetric.p4c71ae29.visualization.strings
import org.json.JSONObject
import kotlin.math.PI
import kotlin.math.acos
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

/** Indexed view of the dependency analysis shared by the ring, component graph and 3D tree. */
data class DependencyAtlas(
    val modules: List<AtlasModule>,
    val files: List<AtlasFile>,
    val edges: List<AtlasEdge>,
    val functions: List<AtlasFunction>,
    val imports: List<AtlasImportFact>,
    val coverage: AtlasCoverage,
    /** Exact backend response retained so new graph/fact fields remain accessible. */
    val rawJson: String,
)

data class AtlasModule(
    val id: String,
    val label: String,
    val path: String,
    val fanIn: Int,
    val fanOut: Int,
    val driftState: String = "none",
    val driftReasons: List<String> = emptyList(),
    val driftIds: List<String> = emptyList(),
)

data class AtlasFile(
    val path: String,
    val moduleIndex: Int,
    val loc: Int,
    val role: String = "source",
)

data class AtlasEdge(
    val fromFile: Int,
    val toFile: Int,
    val importCount: Int = 1,
)

data class AtlasFunction(
    val fileIndex: Int,
    val name: String,
    val line: Int,
    val endLine: Int,
    val complexity: Int,
    val nesting: Int,
    val fingerprint: String,
)

data class AtlasImportFact(
    val fromPath: String,
    val specifier: String,
    val toPath: String?,
    val line: Int,
    val kind: String,
    val resolved: Boolean,
    val bindings: List<String>,
)

data class AtlasCoverage(
    val importRecords: Int,
    val resolvedImports: Int,
    val externalImports: Int,
    val unknownImports: Int,
    val outsideImports: Int,
    val parseErrors: Int,
    val totalLoc: Int,
)

/**
 * Decodes the raw `{ graph, facts }` response produced by Archify. It also accepts
 * the compact Atlas projection used by the browser renderer, which makes the
 * Android endpoint tolerant of either backend representation.
 */
object DependencyAtlasDecoder {
    fun decode(rawJson: String): DependencyAtlas {
        val root = JSONObject(rawJson)
        if (root.has("graph") && root.has("facts")) return decodeFacts(root, rawJson)
        return decodeProjection(root, rawJson)
    }

    private fun decodeFacts(root: JSONObject, rawJson: String): DependencyAtlas {
        val graph = root.optJSONObject("graph") ?: JSONObject()
        val facts = root.optJSONObject("facts") ?: JSONObject()
        val graphModules = graph.objects("modules").sortedWith(compareBy<JSONObject>({ it.optString("path") }, { it.optString("id") }))
        val fileModule = graph.optJSONObject("fileModules")
        // Older graph snapshots predate fileModules. Resolve their deepest enclosing directory.
        val legacyModules = if (fileModule == null) graphModules.sortedByDescending { it.optString("path").length } else emptyList()
        val excludedRoles = graph.optJSONObject("excluded")?.stringSet("roles").orEmpty()
        val factFiles = facts.objects("files")
        val byModuleId = mutableMapOf<String, MutableList<JSONObject>>()
        factFiles.forEach { file ->
            val path = file.optString("path")
            if (file.optString("role", "source") in excludedRoles) return@forEach
            val id = fileModule?.optString(path) ?: legacyModules.firstOrNull { module ->
                val prefix = module.optString("path")
                prefix.isNotEmpty() && (path == prefix || path.startsWith("$prefix/"))
            }?.optString("id")
            if (id.isNullOrBlank()) return@forEach
            byModuleId.getOrPut(id) { mutableListOf() }.add(file)
        }

        val presentModules = graphModules.filter { byModuleId[it.optString("id")].orEmpty().isNotEmpty() }
        val labels = moduleLabels(presentModules.map { module ->
            module.optString("path").ifEmpty { module.optString("label").takeUnless { it == "(root)" }.orEmpty() }
        })
        val modules = presentModules.mapIndexed { index, item ->
            AtlasModule(
                id = item.optString("id"),
                label = labels[index],
                path = item.optString("path"),
                fanIn = item.optInt("fanIn"),
                fanOut = item.optInt("fanOut"),
                driftState = item.driftState(),
                driftReasons = item.strings("driftReasons"),
                driftIds = item.strings("driftIds"),
            )
        }
        val files = mutableListOf<AtlasFile>()
        val fileIndexByPath = mutableMapOf<String, Int>()
        presentModules.forEachIndexed { mi, module ->
            val id = module.optString("id")
            byModuleId[id].orEmpty().sortedBy { it.optString("path") }.forEach { item ->
                val path = item.optString("path")
                fileIndexByPath[path] = files.size
                files += AtlasFile(path, mi, item.optInt("loc"), item.optString("role", "source"))
            }
        }

        val imports = facts.objects("imports").map { item ->
            AtlasImportFact(
                fromPath = item.optString("from"),
                specifier = item.optString("specifier"),
                toPath = item.optString("to").takeIf { it.isNotBlank() && it != "null" },
                line = item.optInt("line"),
                kind = item.optString("kind"),
                resolved = item.optBoolean("resolved"),
                bindings = item.array("bindings").map { value -> value.toString() },
            )
        }
        val uniqueEdges = linkedMapOf<Long, Int>()
        imports.forEach { item ->
            if (!item.resolved) return@forEach
            val from = fileIndexByPath[item.fromPath] ?: return@forEach
            val to = item.toPath?.let(fileIndexByPath::get) ?: return@forEach
            if (from == to) return@forEach
            val key = (from.toLong() shl 32) or (to.toLong() and 0xffffffffL)
            uniqueEdges[key] = (uniqueEdges[key] ?: 0) + 1
        }
        val edges = uniqueEdges.entries.sortedWith(compareBy({ (it.key shr 32).toInt() }, { it.key.toInt() }))
            .map { (key, count) -> AtlasEdge((key shr 32).toInt(), key.toInt(), count) }

        val functions = facts.objects("functions").mapNotNull { item ->
            val fileIndex = fileIndexByPath[item.optString("file")] ?: return@mapNotNull null
            AtlasFunction(
                fileIndex = fileIndex,
                name = item.optString("qualname").ifBlank { item.optString("name") },
                line = item.optInt("line"),
                endLine = item.optInt("endLine", item.optInt("line")),
                complexity = item.optInt("complexity", 1),
                nesting = item.optInt("nesting"),
                fingerprint = item.optString("fingerprint"),
            )
        }.sortedWith(compareBy<AtlasFunction>({ it.fileIndex }, { it.line }, { it.name }))

        val unresolved = facts.optJSONObject("unresolved") ?: graph.optJSONObject("unresolved") ?: JSONObject()
        return DependencyAtlas(
            modules = modules,
            files = files,
            edges = edges,
            functions = functions,
            imports = imports,
            coverage = AtlasCoverage(
                importRecords = imports.size,
                resolvedImports = imports.count(AtlasImportFact::resolved),
                externalImports = unresolved.optInt("external"),
                unknownImports = unresolved.optInt("unknown") + unresolved.optInt("opaque"),
                outsideImports = unresolved.optInt("outside"),
                parseErrors = facts.array("parse_errors").size,
                totalLoc = files.sumOf(AtlasFile::loc),
            ),
            rawJson = rawJson,
        )
    }

    /** Keep full paths for details, but show the shortest unambiguous suffix in graph labels. */
    private fun moduleLabels(paths: List<String>): List<String> {
        val slash = IntArray(paths.size) { paths[it].lastIndexOf('/') }
        val labels = paths.mapIndexed { i, path -> path.substring(slash[i] + 1) }.toMutableList()
        var active = paths.indices.toList()
        while (active.isNotEmpty()) {
            val counts = active.groupingBy { labels[it] }.eachCount()
            active = active.filter { slash[it] >= 0 && counts.getValue(labels[it]) > 1 }
            for (i in active) {
                slash[i] = paths[i].lastIndexOf('/', slash[i] - 1)
                labels[i] = paths[i].substring(slash[i] + 1)
            }
        }
        return labels.mapIndexed { i, label -> if (paths[i].isEmpty()) "." else label }
    }

    private fun decodeProjection(root: JSONObject, rawJson: String): DependencyAtlas {
        val modules = root.objects("modules").map { item ->
            AtlasModule(
                item.optString("id"), item.optString("label"), item.optString("path"),
                item.optInt("fanIn"), item.optInt("fanOut"),
                driftState = item.driftState(),
                driftReasons = item.strings("driftReasons"),
                driftIds = item.strings("driftIds"),
            )
        }
        val files = root.array("files").mapNotNull { value ->
            val item = value as? JSONArray ?: return@mapNotNull null
            AtlasFile(item.optString(0), item.optInt(1), item.optInt(2))
        }
        val edges = root.array("edges").mapNotNull { value ->
            val item = value as? JSONArray ?: return@mapNotNull null
            AtlasEdge(item.optInt(0), item.optInt(1))
        }
        val functions = root.array("functions").mapNotNull { value ->
            val item = value as? JSONArray ?: return@mapNotNull null
            AtlasFunction(
                fileIndex = item.optInt(0), name = item.optString(1), line = item.optInt(2),
                endLine = item.optJSONObject(7)?.optInt("endLine")?.takeIf { it > 0 }
                    ?: item.optInt(2) + item.optInt(5, 1).coerceAtLeast(1) - 1,
                complexity = item.optInt(3, 1), nesting = item.optInt(4), fingerprint = item.optString(8),
            )
        }
        val coverage = root.optJSONObject("coverage") ?: JSONObject()
        return DependencyAtlas(
            modules, files, edges, functions, emptyList(),
            AtlasCoverage(
                coverage.optInt("records"), coverage.optInt("resolved"), coverage.optInt("external"),
                coverage.optInt("unknown"), coverage.optInt("outside"), coverage.optInt("parseErrors"),
                files.sumOf(AtlasFile::loc),
            ), rawJson,
        )
    }
}

data class AtlasVec3(val x: Float, val y: Float, val z: Float)

/** GPU-ready coordinates for the dependency tree, including every function and LOC speck. */
data class DependencyAtlasScene(
    val atlas: DependencyAtlas,
    val trunkIndex: Int,
    val hasCycles: Boolean,
    val trunkDependencyLayer: Int,
    val moduleRanks: IntArray,
    val moduleParents: IntArray,
    val moduleColors: Array<FloatArray>,
    val modulePositions: FloatArray,
    val filePositions: FloatArray,
    val functionPositions: FloatArray,
    val functionModuleIndices: IntArray,
    val importLinePositions: FloatArray,
    val functionCountsByFile: IntArray,
    /** x,y,z,r,g,b,pointSize,alpha,pulsePhase,moduleIndex,axisX,axisY,axisZ for GL_POINTS.
     * The Gaussian's relative covariance is I + axis * transpose(axis) in world space. */
    val pointVertices: FloatArray,
    val pointCount: Int,
    val pointBreakdown: AtlasPointBreakdown,
)

data class AtlasPointBreakdown(
    val functions: Int,
    val files: Int,
    val modules: Int,
    val locHaze: Int,
    val trunkBark: Int,
    val branchParticles: Int,
    val groundDust: Int,
) {
    val total: Int get() = functions + files + modules + locHaze + trunkBark + branchParticles + groundDust
}

/** Deterministic structure-to-space layout that mirrors the browser Atlas tree. */
object DependencyAtlasSceneBuilder {
    fun build(atlas: DependencyAtlas): DependencyAtlasScene {
        val moduleCount = atlas.modules.size
        val fileCount = atlas.files.size
        val moduleEdges = Array(moduleCount) { linkedMapOf<Int, Int>() }
        atlas.edges.forEach { edge ->
            val fromModule = atlas.files.getOrNull(edge.fromFile)?.moduleIndex ?: return@forEach
            val toModule = atlas.files.getOrNull(edge.toFile)?.moduleIndex ?: return@forEach
            if (fromModule != toModule) moduleEdges[fromModule][toModule] = (moduleEdges[fromModule][toModule] ?: 0) + 1
        }

        val components = stronglyConnectedComponents(moduleEdges)
        val componentOf = IntArray(moduleCount)
        components.forEachIndexed { component, members -> members.forEach { componentOf[it] = component } }
        val componentLayer = IntArray(components.size) { -1 }
        fun layerOf(component: Int): Int {
            if (componentLayer[component] >= 0) return componentLayer[component]
            componentLayer[component] = 0
            components[component].forEach { module ->
                moduleEdges[module].keys.forEach { dependency ->
                    val dependencyComponent = componentOf[dependency]
                    if (dependencyComponent != component) {
                        componentLayer[component] = max(componentLayer[component], layerOf(dependencyComponent) + 1)
                    }
                }
            }
            return componentLayer[component]
        }
        components.indices.forEach(::layerOf)
        val layer = IntArray(moduleCount) { componentLayer[componentOf[it]] }

        val locByModule = IntArray(moduleCount)
        atlas.files.forEach { file -> if (file.moduleIndex in 0 until moduleCount) locByModule[file.moduleIndex] += file.loc }
        // The trunk supports the most direct and transitive importers.
        val incoming = Array(moduleCount) { mutableListOf<Int>() }
        moduleEdges.forEachIndexed { from, edges -> edges.keys.forEach { incoming[it].add(from) } }
        val reach = IntArray(moduleCount) { source ->
            val visited = BooleanArray(moduleCount)
            val stack = ArrayDeque<Int>().apply { add(source) }
            visited[source] = true
            while (stack.isNotEmpty()) {
                incoming[stack.removeLast()].forEach { dependency ->
                    if (!visited[dependency]) { visited[dependency] = true; stack.add(dependency) }
                }
            }
            visited.count { it } - 1
        }
        val trunk = (0 until moduleCount).maxWithOrNull(
            compareBy<Int>({ reach[it] }, { atlas.modules[it].fanIn }, { locByModule[it] }),
        ) ?: -1

        val parent = IntArray(moduleCount) { -1 }
        val inTree = BooleanArray(moduleCount)
        val order = mutableListOf<Int>()
        fun addTree(root: Int) {
            if (inTree[root]) return
            inTree[root] = true
            order += root
            while (true) {
                var selected = -1
                var selectedParent = -1
                var selectedWeight = -1
                for (module in 0 until moduleCount) {
                    if (inTree[module]) continue
                    moduleEdges[module].forEach { (dependency, weight) ->
                        if (!inTree[dependency]) return@forEach
                        if (weight > selectedWeight || (weight == selectedWeight &&
                            (reach[dependency] > reach[selectedParent] ||
                                (reach[dependency] == reach[selectedParent] && atlas.modules[module].label < atlas.modules[selected].label)))
                        ) {
                            selected = module
                            selectedParent = dependency
                            selectedWeight = weight
                        }
                    }
                }
                if (selected < 0) break
                parent[selected] = selectedParent
                inTree[selected] = true
                order += selected
            }
        }
        if (moduleCount > 0) addTree(trunk)
        while (order.size < moduleCount) {
            val rest = (0 until moduleCount).filterNot { inTree[it] }
            val roots = rest.filter { module ->
                moduleEdges[module].keys.none { dependency -> dependency in rest && componentOf[dependency] != componentOf[module] }
            }
            val root = (roots.ifEmpty { rest }).maxWithOrNull(compareBy<Int>({ reach[it] }, { locByModule[it] })) ?: break
            addTree(root)
        }

        val children = Array(moduleCount) { mutableListOf<Int>() }
        for (module in order) if (parent[module] >= 0) children[parent[module]] += module
        val subtreeWeight = FloatArray(moduleCount)
        fun weight(module: Int): Float {
            if (subtreeWeight[module] > 0f) return subtreeWeight[module]
            subtreeWeight[module] = sqrt((locByModule[module] + 400).toFloat()) + children[module].sumOf { weight(it).toDouble() }.toFloat()
            return subtreeWeight[module]
        }
        (0 until moduleCount).forEach(::weight)
        val rank = IntArray(moduleCount)
        order.forEach { module ->
            val p = parent[module]
            rank[module] = if (p < 0) 0 else if (componentOf[module] == componentOf[p]) rank[p] + 1 else max(rank[p] + 1, layer[module] - layer[rootOf(module, parent)])
        }
        val positions = FloatArray(moduleCount * 3)
        val trunkY = 1.7f
        fun layerY(value: Int) = if (value <= 0) 0f else trunkY + .25f + (value - 1) * .8f
        fun crownRadius(value: Int): Float = when (value.coerceIn(0, 5)) {
            0 -> 0f; 1 -> 1.20f; 2 -> 1.6f; 3 -> 1.55f; 4 -> 1.25f; else -> 0.9f
        }
        fun place(module: Int, a0: Float, a1: Float) {
            val kids = children[module].sortedWith(compareByDescending<Int> { weight(it) }.thenBy { atlas.modules[it].label })
            if (kids.isEmpty()) return
            val mixed = mutableListOf<Int>()
            var left = 0; var right = kids.lastIndex
            while (left <= right) { mixed += kids[left++]; if (left <= right) mixed += kids[right--] }
            val total = mixed.sumOf { weight(it).toDouble() }.toFloat().coerceAtLeast(1f)
            var angle = a0
            mixed.forEachIndexed { index, child ->
                val span = (a1 - a0) * weight(child) / total
                val mid = angle + span / 2f
                val random = StableRandom(child * 7919 + 13)
                val radius = crownRadius(rank[child]) * (.86f + .28f * random.next())
                val jitter = (random.next() - .5f) * .29f
                put3(positions, child, AtlasVec3(cos(mid) * radius, layerY(rank[child]) + jitter + if (index % 2 == 0) -.13f else .35f, sin(mid) * radius))
                place(child, angle, angle + span)
                angle += span
            }
        }
        if (moduleCount > 0) {
            put3(positions, trunk, AtlasVec3(0f, trunkY, 0f))
            place(trunk, 0f, (PI * 2).toFloat())
            val roots = (0 until moduleCount).filter { parent[it] == -1 && it != trunk }
                .sortedWith(compareByDescending<Int> { reach[it] }.thenByDescending { locByModule[it] })
            roots.forEachIndexed { index, root ->
                val angle = PI.toFloat() * .25f + (index.toFloat() / max(1, roots.size)) * (PI * 2).toFloat()
                put3(positions, root, AtlasVec3(cos(angle) * 1.4f, .2f, sin(angle) * 1.4f))
                place(root, angle - .5f, angle + .5f)
            }
        }

        val filesByModule = Array(moduleCount) { mutableListOf<Int>() }
        atlas.files.forEachIndexed { index, file -> if (file.moduleIndex in 0 until moduleCount) filesByModule[file.moduleIndex] += index }
        val filePositions = FloatArray(fileCount * 3)
        filesByModule.forEachIndexed { module, files ->
            val center = get3(positions, module)
            if (module == trunk) {
                val sorted = files.sortedWith(compareByDescending<Int> { atlas.files[it].loc }.thenBy { atlas.files[it].path })
                sorted.forEachIndexed { index, file ->
                    val y = .12f + (index + .5f) / max(1, sorted.size) * (trunkY - .18f)
                    val angle = index * 2.39996f
                    val radius = (.27f - .13f * (y / trunkY)) * .55f
                    put3(filePositions, file, AtlasVec3(cos(angle) * radius, y, sin(angle) * radius))
                }
            } else {
                val sorted = files.sortedWith(compareByDescending<Int> { atlas.files[it].loc }.thenBy { atlas.files[it].path })
                val radius = .30f + .0068f * sqrt(locByModule[module].toFloat())
                val count = sorted.size
                sorted.forEachIndexed { index, file ->
                    val t = if (count <= 1) .5f else (index + .5f) / count
                    val phi = acos((1f - 2f * t).coerceIn(-1f, 1f))
                    val theta = index * 2.39996f
                    val distance = if (count <= 1) 0f else radius * .62f * kotlin.math.cbrt((index + 1f) / count)
                    put3(filePositions, file, AtlasVec3(
                        center.x + distance * sin(phi) * cos(theta),
                        center.y + distance * cos(phi) * .8f,
                        center.z + distance * sin(phi) * sin(theta),
                    ))
                }
            }
        }

        val functionCounts = IntArray(fileCount)
        val functionPositions = FloatArray(atlas.functions.size * 3)
        val functionModules = IntArray(atlas.functions.size)
        val hazeCount = atlas.files.sumOf { max(1, (it.loc + 3) / 4) }
        val branchParticleCount = (0 until moduleCount).sumOf { child ->
            val p = parent[child]
            if (p < 0) 0 else 160 + 30 * moduleEdges[child].getValue(p)
        }
        val pointBreakdown = AtlasPointBreakdown(
            functions = atlas.functions.size,
            files = fileCount,
            modules = moduleCount,
            locHaze = hazeCount,
            trunkBark = if (moduleCount > 0) 5200 else 0,
            branchParticles = branchParticleCount,
            groundDust = if (moduleCount > 0) 900 else 0,
        )
        val colors = Array(moduleCount) { i ->
            when (atlas.modules[i].driftState) {
                "red" -> floatArrayOf(1.0f, 0.14f, 0.18f)
                "light_red" -> floatArrayOf(1.0f, 0.54f, 0.58f)
                else -> moduleColor(i)
            }
        }
        val pointCloud = FloatAccumulator(pointBreakdown.total)
        // Keep the first three contiguous ranges indexable for GPU selection.
        // Each file owns its random stream. Emit haze directly into the VBO data
        // after the markers, with no second array of haze positions or colors.
        val functionsByFile = Array(fileCount) { mutableListOf<Int>() }
        atlas.functions.forEachIndexed { index, function -> functionsByFile[function.fileIndex].add(index) }
        val hazeStart = atlas.functions.size + fileCount + moduleCount
        var hazeIndex = hazeStart
        atlas.files.forEachIndexed { fileIndex, file ->
            val module = file.moduleIndex
            val center = get3(filePositions, fileIndex)
            val sqrtLoc = sqrt(file.loc.toFloat())
            val spread = if (module == trunk) .06f + .0015f * sqrtLoc else .10f + .0036f * sqrtLoc
            val random = StableRandom(fileIndex * 31 + 7)
            fun scatter(radius: Float) = AtlasVec3(
                center.x + random.gaussian() * radius,
                center.y + random.gaussian() * radius,
                center.z + random.gaussian() * radius,
            )
            functionCounts[fileIndex] = functionsByFile[fileIndex].size
            functionsByFile[fileIndex].forEach { index ->
                val p = scatter(spread * .5f)
                put3(functionPositions, index, p)
                functionModules[index] = module
                val pointSize = 2.6f + sqrt(atlas.functions[index].complexity.coerceAtLeast(0).toFloat()) * .6f
                pointCloud.write(index, p, colors[module], pointSize, .72f, stableUnit(index * 17 + 19), module)
            }
            pointCloud.write(
                atlas.functions.size + fileIndex, center, mixColor(colors[module], .05f, .8f),
                5.4f + min(8f, sqrtLoc * .025f), .92f, stableUnit(fileIndex * 97 + 5), module,
            )
            val hazeColor = mixColor(colors[module], .55f, .58f)
            repeat(max(1, (file.loc + 3) / 4)) {
                pointCloud.write(
                    hazeIndex, scatter(spread * .85f), hazeColor, 1.7f + random.next() * 1.7f,
                    .15f + random.next() * .11f, stableUnit(hazeIndex * 31 + 29), module,
                )
                hazeIndex++
            }
        }
        for (module in 0 until moduleCount) {
            val size = 13f + min(12f, sqrt(locByModule[module].toFloat()) * .018f)
            pointCloud.write(
                atlas.functions.size + fileCount + module, get3(positions, module),
                colors[module], size, .98f, stableUnit(module * 173 + 11), module,
            )
        }
        check(pointCloud.pointCount == hazeIndex)

        // Faint trunk bark and root flare, both as point sprites.
        fun trunkRadius(y: Float) = .27f - .13f * (y / trunkY)
        val barkRandom = StableRandom(99)
        val barkColor = floatArrayOf(.74f, .57f, .65f)
        repeat(pointBreakdown.trunkBark) {
            val y = barkRandom.next() * trunkY
            val angle = barkRandom.next() * (2f * PI.toFloat())
            val radiusScale = .7f + barkRandom.next() * .35f
            val rootSlope = if (y < .25f) 1.4f * barkRandom.next() else 0f
            val radius = trunkRadius(y) * radiusScale + (.25f - y) * rootSlope
            // Differentiate the taper and the root flare with respect to height.
            val dr = -.13f / trunkY * radiusScale - rootSlope
            val axis = scaledAxis(cos(angle) * dr, 1f, sin(angle) * dr, 1.35f)
            pointCloud.write(
                pointCloud.pointCount, AtlasVec3(cos(angle) * radius, y, sin(angle) * radius),
                barkColor, 1.3f + barkRandom.next() * 1.1f, .32f, stableUnit(it + 99), trunk, axis,
            )
        }

        // The spanning tree grows as softly glowing, direction-weighted particle streams.
        (0 until moduleCount).forEach { child ->
            val p = parent[child]
            if (p < 0) return@forEach
            val target = get3(positions, child)
            val from = if (p == trunk) AtlasVec3(target.x * .08f, trunkY - .12f, target.z * .08f) else get3(positions, p)
            val dx = target.x - from.x
            val dz = target.z - from.z
            val c1 = AtlasVec3(from.x + dx * .45f * .3f, from.y + (target.y - from.y) * .55f + .12f, from.z + dz * .45f * .3f)
            val c2 = AtlasVec3(target.x - dx * .45f * .35f, target.y - .22f, target.z - dz * .45f * .35f)
            val random = StableRandom(child * 104729)
            val edgeWeight = moduleEdges[child].getValue(p)
            val thickness = .01f + .011f * sqrt(edgeWeight.toFloat())
            val color = mixColor(colors[child], .16f, .72f)
            repeat(160 + 30 * edgeWeight) {
                val t = random.next()
                val point = cubic(from, c1, c2, target, t)
                val radius = thickness * (1f - .55f * t)
                pointCloud.write(
                    pointCloud.pointCount,
                    AtlasVec3(point.x + random.gaussian() * radius, point.y + random.gaussian() * radius, point.z + random.gaussian() * radius),
                    color, 1.2f + random.next() * 1.1f, .36f, t, child, branchAxis(from, c1, c2, target, t),
                )
            }
        }

        // Faint ground dust anchors the foundation clusters.
        val groundRandom = StableRandom(7)
        val groundColor = floatArrayOf(.48f, .43f, .54f)
        repeat(pointBreakdown.groundDust) {
            val angle = groundRandom.next() * (2f * PI.toFloat())
            val radius = sqrt(groundRandom.next()) * 1.75f
            pointCloud.write(
                pointCloud.pointCount, AtlasVec3(cos(angle) * radius, -.01f + groundRandom.next() * .02f, sin(angle) * radius),
                groundColor, 1.2f, .14f, stableUnit(it + 7), -1,
            )
        }
        check(pointCloud.pointCount == pointBreakdown.total)

        // Browser Atlas threads summarize non-tree module dependencies as curves.
        val threadPairs = moduleEdges.flatMapIndexed { from, dependencies ->
            dependencies.keys.filter { target -> parent[from] != target }.map { from to it }
        }
        val importLines = FloatArray(threadPairs.size * THREAD_SEGMENTS * 6)
        threadPairs.forEachIndexed { index, (from, to) ->
            val a = get3(positions, from)
            val b = get3(positions, to)
            val control = AtlasVec3((a.x + b.x) * .5f, (a.y + b.y) * .5f + .15f + distance(a, b) * .12f, (a.z + b.z) * .5f)
            val base = index * THREAD_SEGMENTS * 6
            for (segment in 0 until THREAD_SEGMENTS) {
                put3(importLines, base / 3 + segment * 2, quadratic(a, control, b, segment.toFloat() / THREAD_SEGMENTS))
                put3(importLines, base / 3 + segment * 2 + 1, quadratic(a, control, b, (segment + 1f) / THREAD_SEGMENTS))
            }
        }
        return DependencyAtlasScene(
            atlas = atlas,
            trunkIndex = trunk,
            hasCycles = components.any { it.size > 1 },
            trunkDependencyLayer = layer.getOrElse(trunk) { 0 },
            moduleRanks = rank,
            moduleParents = parent,
            moduleColors = colors,
            modulePositions = positions,
            filePositions = filePositions,
            functionPositions = functionPositions,
            functionModuleIndices = functionModules,
            importLinePositions = importLines,
            functionCountsByFile = functionCounts,
            pointVertices = pointCloud.values,
            pointCount = pointCloud.pointCount,
            pointBreakdown = pointBreakdown,
        )
    }

    private fun rootOf(start: Int, parent: IntArray): Int {
        var current = start
        while (parent[current] >= 0) current = parent[current]
        return current
    }

    private fun stronglyConnectedComponents(out: Array<LinkedHashMap<Int, Int>>): List<List<Int>> {
        val index = IntArray(out.size) { -1 }
        val low = IntArray(out.size)
        val stack = ArrayDeque<Int>()
        val onStack = BooleanArray(out.size)
        val result = mutableListOf<List<Int>>()
        var nextIndex = 0
        fun visit(vertex: Int) {
            index[vertex] = nextIndex
            low[vertex] = nextIndex++
            stack.addLast(vertex)
            onStack[vertex] = true
            out[vertex].keys.forEach { target ->
                if (index[target] < 0) { visit(target); low[vertex] = min(low[vertex], low[target]) }
                else if (onStack[target]) low[vertex] = min(low[vertex], index[target])
            }
            if (low[vertex] == index[vertex]) {
                val component = mutableListOf<Int>()
                do {
                    val item = stack.removeLast()
                    onStack[item] = false
                    component += item
                } while (item != vertex)
                result += component
            }
        }
        for (vertex in out.indices) if (index[vertex] < 0) visit(vertex)
        return result
    }

    private fun stableUnit(seed: Int): Float {
        var value = seed + 0x6D2B79F5
        value = (value xor (value ushr 15)) * (value or 1)
        value = value xor (value + ((value xor (value ushr 7)) * (value or 61)))
        return ((value xor (value ushr 14)).toLong() and 0xffffffffL).toFloat() / 4294967296f
    }

    private class StableRandom(seed: Int) {
        private var state = seed + 0x6D2B79F5
        fun next(): Float {
            state += 0x6D2B79F5
            var value = state
            value = (value xor (value ushr 15)) * (value or 1)
            value = value xor (value + ((value xor (value ushr 7)) * (value or 61)))
            return ((value xor (value ushr 14)).toLong() and 0xffffffffL).toFloat() / 4294967296f
        }
        fun gaussian(): Float {
            val first = max(.000001f, next())
            val second = next()
            return sqrt(-2f * kotlin.math.ln(first)) * cos((2f * PI.toFloat()) * second)
        }
    }

    private class FloatAccumulator(capacity: Int) {
        val values = FloatArray(capacity * ATLAS_POINT_STRIDE)
        var pointCount: Int = 0
            private set

        fun write(
            index: Int, position: AtlasVec3, color: FloatArray, radius: Float,
            alpha: Float, phase: Float, module: Int, axis: AtlasVec3? = null,
        ) {
            val offset = index * ATLAS_POINT_STRIDE
            values[offset] = position.x
            values[offset + 1] = position.y
            values[offset + 2] = position.z
            values[offset + 3] = color[0]
            values[offset + 4] = color[1]
            values[offset + 5] = color[2]
            values[offset + 6] = radius
            values[offset + 7] = alpha
            values[offset + 8] = phase
            values[offset + 9] = module.toFloat()
            values[offset + 10] = axis?.x ?: 0f
            values[offset + 11] = axis?.y ?: 0f
            values[offset + 12] = axis?.z ?: 0f
            pointCount++
        }
    }

    private fun moduleColor(index: Int): FloatArray {
        val hue = ((index.coerceAtLeast(0) * 137.508f + 198f) % 360f) / 60f
        val saturation = .66f
        val light = .70f
        val chroma = (1f - kotlin.math.abs(2f * light - 1f)) * saturation
        val x = chroma * (1f - kotlin.math.abs(hue % 2f - 1f))
        val base = when (hue.toInt().coerceIn(0, 5)) {
            0 -> floatArrayOf(chroma, x, 0f)
            1 -> floatArrayOf(x, chroma, 0f)
            2 -> floatArrayOf(0f, chroma, x)
            3 -> floatArrayOf(0f, x, chroma)
            4 -> floatArrayOf(x, 0f, chroma)
            else -> floatArrayOf(chroma, 0f, x)
        }
        val offset = light - chroma / 2f
        return floatArrayOf(base[0] + offset, base[1] + offset, base[2] + offset)
    }

    private fun mixColor(source: FloatArray, whiteAmount: Float, saturation: Float): FloatArray {
        val average = (source[0] + source[1] + source[2]) / 3f
        return FloatArray(3) { index ->
            val vivid = average + (source[index] - average) * saturation
            vivid * (1f - whiteAmount) + whiteAmount
        }
    }

    private fun scaledAxis(x: Float, y: Float, z: Float, length: Float): AtlasVec3 {
        val scale = length / sqrt(x * x + y * y + z * z).coerceAtLeast(1e-8f)
        return AtlasVec3(x * scale, y * scale, z * scale)
    }

    private fun branchAxis(a: AtlasVec3, b: AtlasVec3, c: AtlasVec3, d: AtlasVec3, t: Float): AtlasVec3 {
        // Cubic Bézier tangent, omitting the common factor 3 before normalization.
        val u = 1f - t
        fun tangent(p: Float, q: Float, r: Float, s: Float) =
            u * u * (q - p) + 2f * u * t * (r - q) + t * t * (s - r)
        return scaledAxis(
            tangent(a.x, b.x, c.x, d.x),
            tangent(a.y, b.y, c.y, d.y),
            tangent(a.z, b.z, c.z, d.z),
            1.75f,
        )
    }

    private fun cubic(a: AtlasVec3, b: AtlasVec3, c: AtlasVec3, d: AtlasVec3, t: Float): AtlasVec3 {
        val u = 1f - t
        return AtlasVec3(
            u * u * u * a.x + 3f * u * u * t * b.x + 3f * u * t * t * c.x + t * t * t * d.x,
            u * u * u * a.y + 3f * u * u * t * b.y + 3f * u * t * t * c.y + t * t * t * d.y,
            u * u * u * a.z + 3f * u * u * t * b.z + 3f * u * t * t * c.z + t * t * t * d.z,
        )
    }

    private fun quadratic(a: AtlasVec3, b: AtlasVec3, c: AtlasVec3, t: Float): AtlasVec3 {
        val u = 1f - t
        return AtlasVec3(
            u * u * a.x + 2f * u * t * b.x + t * t * c.x,
            u * u * a.y + 2f * u * t * b.y + t * t * c.y,
            u * u * a.z + 2f * u * t * b.z + t * t * c.z,
        )
    }

    private fun distance(a: AtlasVec3, b: AtlasVec3) = sqrt(
        (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y) + (a.z - b.z) * (a.z - b.z),
    )

    private fun put3(array: FloatArray, index: Int, value: AtlasVec3) {
        val offset = index * 3
        if (offset + 2 >= array.size) return
        array[offset] = value.x; array[offset + 1] = value.y; array[offset + 2] = value.z
    }

    private fun get3(array: FloatArray, index: Int) = AtlasVec3(array[index * 3], array[index * 3 + 1], array[index * 3 + 2])
}

internal const val ATLAS_POINT_STRIDE = 13
private const val THREAD_SEGMENTS = 24

private fun JSONObject.objects(key: String): List<JSONObject> = array(key).mapNotNull { it as? JSONObject }
private fun JSONObject.array(key: String): List<Any> {
    val value = optJSONArray(key) ?: return emptyList()
    return (0 until value.length()).mapNotNull { index -> value.opt(index)?.takeUnless { it === JSONObject.NULL } }
}
private fun JSONObject.stringSet(key: String): Set<String> = array(key).map { it.toString() }.toSet()
