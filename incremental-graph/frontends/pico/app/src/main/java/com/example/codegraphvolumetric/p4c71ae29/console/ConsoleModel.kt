package com.example.codegraphvolumetric.p4c71ae29.console

import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.ArchitectureDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.PlanarDiagram
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.SequenceDiagram
import org.json.JSONObject

/** Live = a real backend; Mock = the stand-in backend serving real captured responses. Same data path either way. */
enum class ConsoleMode { Connecting, Live, Mock }

/** One box on an architecture panel. [state] is "red", "light_red" or "none". */
data class ConsoleNode(
    val id: String,
    val label: String,
    val sub: String = "",
    val state: String = "none",
    val reason: String = "",
)

data class ConsoleEdge(val from: String, val to: String, val label: String, val state: String = "none")

data class SeqRow(val from: String, val to: String, val label: String, val isReturn: Boolean)

/**
 * Everything every window draws. Live backend data and the offline demo both end up here, so the
 * windows have exactly one input and cannot disagree with each other.
 */
data class ConsoleState(
    val mode: ConsoleMode = ConsoleMode.Connecting,
    val sourceLabel: String = "正在连接…",
    val stageIndex: Int = 0,
    val stageCount: Int = 0,
    val stageLabel: String = "",
    val caption: String = "",
    val playing: Boolean = false,
    val actual: List<ConsoleNode> = emptyList(),
    val edges: List<ConsoleEdge> = emptyList(),
    val ideal: List<ConsoleNode> = emptyList(),
    val seqTitle: String = "",
    val seqRows: List<SeqRow> = emptyList(),
    val seqRed: Set<String> = emptySet(),
    val seqNewFrom: Int = Int.MAX_VALUE,
    val flashLabels: Set<String> = emptySet(),
    val headline: String = "",
    val redCount: Int = 0,
    val lightCount: Int = 0,
    val driftId: String? = null,
    val notice: String? = null,
    /** Label of the box the user tapped; every window highlights what belongs to it. */
    val selected: String? = null,
)

object ConsoleMapper {
    data class Drift(
        val byModule: Map<String, String>,
        val redCount: Int,
        val lightCount: Int,
        val headline: String,
        val id: String?,
    )

    private fun worst(a: String, b: String): String = when {
        a == "red" || b == "red" -> "red"
        a == "light_red" || b == "light_red" -> "light_red"
        else -> "none"
    }

    private fun clean(path: String) = path.replace('\\', '/').removePrefix("./").trimEnd('/')

    private fun touches(changed: List<String>, module: String): Boolean {
        val m = clean(module)
        if (m.isEmpty()) return false
        return changed.any { c ->
            val f = clean(c)
            f == m || f.startsWith("$m/")
        }
    }

    /** Reads a `/api/drift` body: which modules are red, and the entry a "defer" button should act on. */
    fun parseDrift(raw: String?): Drift {
        val root = raw?.let { runCatching { JSONObject(it) }.getOrNull() }
            ?: return Drift(emptyMap(), 0, 0, "", null)
        val byModule = mutableMapOf<String, String>()
        root.optJSONObject("byModule")?.let { modules ->
            modules.keys().forEach { key ->
                val state = modules.optJSONObject(key)?.optString("visualState").orEmpty()
                if (state == "red" || state == "light_red") byModule[key] = state
            }
        }
        var red = 0
        var light = 0
        var headline = ""
        var id: String? = null
        var lightHeadline = ""
        var lightId: String? = null
        val entries = root.optJSONArray("entries")
        if (entries != null) {
            for (i in 0 until entries.length()) {
                val entry = entries.optJSONObject(i) ?: continue
                val title = entry.optString("title").ifBlank { entry.optString("summary") }
                when (entry.optString("visualState")) {
                    "red" -> {
                        red++
                        if (id == null) { id = entry.optString("id").takeIf { it.isNotBlank() }; headline = title }
                    }
                    "light_red" -> {
                        light++
                        if (lightId == null) { lightId = entry.optString("id").takeIf { it.isNotBlank() }; lightHeadline = title }
                    }
                }
            }
        }
        if (id == null) { id = lightId; headline = lightHeadline }
        return Drift(byModule, red, light, headline, id)
    }

    /** Fills the panels of [base] from decoded diagrams plus the raw `/api/ideal` and `/api/drift` bodies. */
    fun build(
        base: ConsoleState,
        diagrams: List<PlanarDiagram>,
        idealRaw: String?,
        driftRaw: String?,
        changedFiles: List<String>,
    ): ConsoleState {
        val drift = parseDrift(driftRaw)

        // Ideal architecture: boxes and the modules each one owns. Works with or without a drawn diagram.
        val flash = mutableSetOf<String>()
        val ideal = mutableListOf<ConsoleNode>()
        val components = runCatching {
            JSONObject(idealRaw ?: "{}").optJSONArray("plans")?.optJSONObject(0)?.optJSONArray("components")
        }.getOrNull()
        if (components != null) {
            for (i in 0 until components.length()) {
                val c = components.optJSONObject(i) ?: continue
                val modules = c.optJSONArray("modules")
                val moduleIds = if (modules == null) emptyList() else List(modules.length()) { modules.optString(it) }
                var state = "none"
                moduleIds.forEach { state = worst(state, drift.byModule[it] ?: "none") }
                val label = c.optString("label").ifBlank { c.optString("componentId") }
                if (moduleIds.any { touches(changedFiles, it) }) flash += label
                ideal += ConsoleNode(
                    id = c.optString("componentId", label),
                    label = label,
                    sub = c.optString("explanation").ifBlank { c.optString("sublabel") }.ifBlank { moduleIds.joinToString("  ") },
                    state = state,
                )
            }
        }

        // Actual architecture: the functional architecture exactly as the backend served it.
        val arch = diagrams.filterIsInstance<ArchitectureDiagram>().firstOrNull()
        val names = arch?.components?.associate { it.id to it.label }.orEmpty()
        val idealState = ideal.associate { it.label to it.state }
        val actual = arch?.components.orEmpty().map { c ->
            ConsoleNode(
                id = c.id,
                label = c.label,
                sub = c.sublabel,
                state = if (c.driftState != "none") c.driftState else idealState[c.label] ?: "none",
                reason = c.driftReasons.firstOrNull().orEmpty(),
            )
        }
        val edges = arch?.connections.orEmpty().map {
            ConsoleEdge(names[it.from] ?: it.from, names[it.to] ?: it.to, it.label, it.driftState)
        }

        // Tracked flow: prefer the one the user registered, otherwise the local default.
        val sequences = diagrams.filterIsInstance<SequenceDiagram>()
        val seq = sequences.firstOrNull { it.envelope.title.contains("登记") } ?: sequences.lastOrNull()
        val labels = seq?.participants?.associate { it.id to it.label }.orEmpty()
        val rows = seq?.messages.orEmpty().sortedBy { it.y }.map {
            SeqRow(labels[it.from] ?: it.from, labels[it.to] ?: it.to, it.label, it.variant == "return")
        }
        val seqRed = seq?.participants.orEmpty().filter { it.driftState != "none" }.map { it.label }.toSet()

        return base.copy(
            actual = actual,
            edges = edges,
            ideal = ideal,
            seqTitle = seq?.envelope?.title.orEmpty(),
            seqRows = rows,
            seqRed = seqRed,
            flashLabels = flash,
            headline = drift.headline,
            redCount = drift.redCount,
            lightCount = drift.lightCount,
            driftId = drift.id,
        )
    }
}
