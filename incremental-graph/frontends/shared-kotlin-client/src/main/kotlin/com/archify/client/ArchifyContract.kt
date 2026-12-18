package com.archify.client

import org.json.JSONArray
import org.json.JSONObject

/**
 * Common Archify JSON contract envelope & payload helpers shared across native frontends.
 * Keeps network/contract extraction decoupled from Compose 2D or PICO Spatial 3D renderers.
 */
data class ArchifyDiagramEnvelope(
    val schemaVersion: Int,
    val diagramType: String,
    val title: String,
    val subtitle: String,
    val layout: JSONObject,
    val rawJson: String,
)

object ArchifyContract {
    val BUILT_IN_DIAGRAM_PATHS: Map<String, String> = linkedMapOf(
        "dependency-3d" to "/api/diagrams/dependency-3d.json",
        "galaxy-3d" to "/api/diagrams/galaxy-3d.json",
        "celesketch-3d" to "/api/diagrams/celesketch-3d.json",
        "functional-architecture" to "/api/diagrams/functional-architecture.json",
        "file-tree" to "/api/diagrams/file-tree.json",
        "local-sequence" to "/api/diagrams/local-sequence.json",
    )

    const val CUSTOM_ID_PREFIX = "custom:"
    private val AUTHORED_ID_REGEX = Regex("[a-z0-9][a-z0-9-]{0,63}")
    private val API_PATH_REGEX = Regex("/api/[A-Za-z0-9._~:/-]+")

    fun stripBom(raw: String): String = raw.removePrefix("\uFEFF")

    fun parseEnvelope(rawJson: String): ArchifyDiagramEnvelope {
        val clean = stripBom(rawJson)
        val root = JSONObject(clean)
        return parseEnvelope(root, clean)
    }

    fun parseEnvelope(root: JSONObject, rawJson: String): ArchifyDiagramEnvelope {
        val meta = root.optJSONObject("meta")
        return ArchifyDiagramEnvelope(
            schemaVersion = root.optInt("schema_version", 1),
            diagramType = root.optString("diagram_type"),
            title = meta?.optString("title").orEmpty(),
            subtitle = meta?.optString("subtitle").orEmpty(),
            layout = root.optJSONObject("layout") ?: JSONObject(),
            rawJson = rawJson,
        )
    }

    fun extractCelesketchDocumentJson(rawJson: String): String {
        val root = JSONObject(stripBom(rawJson))
        val doc = root.optJSONObject("document") ?: root
        return doc.toString()
    }

    /** Accept only local, absolute /api/... paths with no query, fragment, or traversal. */
    fun isSafeApiPath(value: String): Boolean {
        if (value.length !in 6..256 || !value.startsWith("/api/")) return false
        if (value.any { it == '?' || it == '#' || it == '\\' || it.isWhitespace() }) return false
        if (value.contains("..")) return false
        return API_PATH_REGEX.matches(value)
    }

    fun resolveCatalogDiagramPath(
        entry: ArchifyCatalogEntry,
        supportedCustomTypes: Set<String>? = null,
    ): String? {
        entry.endpoint?.takeIf(::isSafeApiPath)?.let { return it }
        BUILT_IN_DIAGRAM_PATHS[entry.id]?.let { return it }
        if (!entry.id.startsWith(CUSTOM_ID_PREFIX)) return null
        if (supportedCustomTypes != null && entry.type !in supportedCustomTypes) return null
        val authoredId = entry.id.removePrefix(CUSTOM_ID_PREFIX)
        if (!AUTHORED_ID_REGEX.matches(authoredId)) {
            throw ArchifyClientException("Catalog contains an invalid authored diagram id: $authoredId")
        }
        return "/api/authored/$authoredId"
    }

    fun parseCatalogEntries(rawCatalogJson: String): List<ArchifyCatalogEntry> {
        val root = JSONObject(stripBom(rawCatalogJson))
        val array: JSONArray = root.optJSONArray("diagrams")
            ?: throw ArchifyClientException("Catalog is missing the diagrams array")
        return buildList {
            for (index in 0 until array.length()) {
                val item = array.optJSONObject(index) ?: continue
                val id = item.optString("id").trim()
                if (id.isEmpty()) continue
                val type = item.optString("type").trim().lowercase()
                val title = item.optString("title").trim().ifEmpty { id }
                val endpoint = item.optString("endpoint").trim().takeIf(::isSafeApiPath)
                    ?: item.optString("path").trim().takeIf(::isSafeApiPath)
                add(ArchifyCatalogEntry(id = id, type = type, title = title, endpoint = endpoint))
            }
        }
    }
}
