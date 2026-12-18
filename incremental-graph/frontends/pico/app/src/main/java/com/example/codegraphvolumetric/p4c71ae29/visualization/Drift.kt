package com.example.codegraphvolumetric.p4c71ae29.visualization

import org.json.JSONObject
import androidx.compose.ui.graphics.Color

internal fun JSONObject.driftState(): String =
    optString("driftState").takeIf { it == "red" || it == "light_red" } ?: "none"

internal fun JSONObject.strings(key: String): List<String> {
    val values = optJSONArray(key) ?: return emptyList()
    return List(values.length()) { values.optString(it) }.filter { it.isNotBlank() && it != "null" }
}

internal fun driftAccent(state: String): Color = when (state) {
    "red" -> Color(0xFFFF465F)
    "light_red" -> Color(0xFFFF929D)
    else -> Color.Transparent
}
