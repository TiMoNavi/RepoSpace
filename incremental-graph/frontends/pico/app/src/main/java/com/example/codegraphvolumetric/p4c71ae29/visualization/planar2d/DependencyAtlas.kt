package com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d

import org.json.JSONArray
import com.example.codegraphvolumetric.p4c71ae29.visualization.driftState
import com.example.codegraphvolumetric.p4c71ae29.visualization.strings
import org.json.JSONObject

data class DependencyAtlas(
    val modules: List<AtlasModule>,
    val files: List<AtlasFile>,
    val edges: List<AtlasEdge>,
    val functions: List<AtlasFunction>,
    val imports: List<AtlasImportFact>,
    val coverage: AtlasCoverage,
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
                fileIndex = item.optInt(0),
                name = item.optString(1),
                line = item.optInt(2),
                endLine = item.optJSONObject(7)?.optInt("endLine")?.takeIf { it > 0 }
                    ?: item.optInt(2) + item.optInt(5, 1).coerceAtLeast(1) - 1,
                complexity = item.optInt(3, 1),
                nesting = item.optInt(4),
                fingerprint = item.optString(8),
            )
        }
        val coverage = root.optJSONObject("coverage") ?: JSONObject()
        return DependencyAtlas(
            modules, files, edges, functions, emptyList(),
            AtlasCoverage(
                coverage.optInt("records"), coverage.optInt("resolved"), coverage.optInt("external"),
                coverage.optInt("unknown"), coverage.optInt("outside"), coverage.optInt("parseErrors"),
                files.sumOf(AtlasFile::loc),
            ),
            rawJson,
        )
    }
}

private fun JSONObject.objects(key: String): List<JSONObject> = buildList {
    val array = optJSONArray(key) ?: return@buildList
    for (i in 0 until array.length()) array.optJSONObject(i)?.let(::add)
}

private fun JSONObject.array(key: String): List<Any> = buildList {
    val array = optJSONArray(key) ?: return@buildList
    for (i in 0 until array.length()) array.opt(i)?.let(::add)
}

private fun JSONObject.stringSet(key: String): Set<String> = buildSet {
    val array = optJSONArray(key) ?: return@buildSet
    for (i in 0 until array.length()) array.optString(i).takeIf(String::isNotBlank)?.let(::add)
}
