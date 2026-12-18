package com.example.codegraphvolumetric.p4c71ae29.connection

import android.content.Context
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.DiagramJsonDecoder
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.PlanarDiagram
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

/** One captured moment of the demo story (see assets/demo/README.md). */
data class DemoStage(
    val id: String,
    val label: String,
    val caption: String,
    val dir: String,
    val changedFiles: List<String>,
)

/** What a stage looks like to the UI: the diagrams plus the real drift summary of that moment. */
data class DemoFrame(
    val stage: DemoStage,
    val diagrams: List<PlanarDiagram>,
    val redCount: Int,
    val lightRedCount: Int,
    val driftHeadline: String,
    val idealRaw: String?,
    val driftRaw: String?,
)

/**
 * Offline demo mode. Every file under `assets/demo/` is a byte-for-byte response captured from the
 * real backend by `incremental-graph/scripts/capture-pico-demo.mjs`; this object only replays them
 * through the same decoders the live path uses, so the demo cannot drift from the live rendering.
 * It never fabricates data: when the capture is missing, [stages] is empty and demo mode stays off.
 */
object DemoReplay {
    private const val ROOT = "demo"

    fun parseManifest(raw: String): List<DemoStage> {
        val stages = JSONObject(raw).optJSONArray("stages") ?: return emptyList()
        return List(stages.length()) { index ->
            val item = stages.getJSONObject(index)
            val files = item.optJSONArray("changedFiles")
            DemoStage(
                id = item.optString("id"),
                label = item.optString("label", item.optString("id")),
                caption = item.optString("caption"),
                dir = item.optString("dir", item.optString("id")),
                changedFiles = if (files == null) emptyList() else List(files.length()) { files.optString(it) },
            )
        }.filter { it.id.isNotBlank() }
    }

    /** Counts entries whose visualState is red / light_red in a `/api/drift` body. */
    fun summarizeDrift(rawDrift: String?): Triple<Int, Int, String> {
        if (rawDrift.isNullOrBlank()) return Triple(0, 0, "")
        val root = runCatching { JSONObject(rawDrift) }.getOrNull() ?: return Triple(0, 0, "")
        val entries = root.optJSONArray("entries")
        var red = 0
        var light = 0
        var headline = ""
        if (entries != null) {
            for (i in 0 until entries.length()) {
                val entry = entries.optJSONObject(i) ?: continue
                when (entry.optString("visualState")) {
                    "red" -> red++
                    "light_red" -> light++
                }
                if (headline.isEmpty() && entry.optString("visualState") in setOf("red", "light_red")) {
                    headline = entry.optString("summary")
                        .ifBlank { entry.optString("title") }
                        .ifBlank { entry.optString("reason") }
                }
            }
        }
        return Triple(red, light, headline)
    }

    suspend fun stages(context: Context): List<DemoStage> = withContext(Dispatchers.IO) {
        runCatching {
            context.assets.open("$ROOT/manifest.json").bufferedReader(Charsets.UTF_8).use { it.readText() }
        }.mapCatching { parseManifest(it) }.getOrDefault(emptyList())
    }

    suspend fun frame(context: Context, stage: DemoStage): DemoFrame = withContext(Dispatchers.IO) {
        val base = "$ROOT/${stage.dir}"
        val diagrams = mutableListOf<PlanarDiagram>()
        val names = context.assets.list("$base/diagrams").orEmpty().filter { it.endsWith(".json") }.sorted()
        for (name in names) {
            val raw = context.assets.open("$base/diagrams/$name").bufferedReader(Charsets.UTF_8).use { it.readText() }
            val id = name.removeSuffix(".json")
            runCatching {
                if (id == "dependency-3d") diagrams.addAll(DiagramJsonDecoder.decodeDependencyViews(raw))
                else diagrams += DiagramJsonDecoder.decode(raw)
            }
        }
        val drift = runCatching {
            context.assets.open("$base/drift.json").bufferedReader(Charsets.UTF_8).use { it.readText() }
        }.getOrNull()
        val (red, light, headline) = summarizeDrift(drift)
        val ideal = runCatching {
            context.assets.open("$base/ideal.json").bufferedReader(Charsets.UTF_8).use { it.readText() }
        }.getOrNull()
        DemoFrame(stage, diagrams, red, light, headline, ideal, drift)
    }
}
