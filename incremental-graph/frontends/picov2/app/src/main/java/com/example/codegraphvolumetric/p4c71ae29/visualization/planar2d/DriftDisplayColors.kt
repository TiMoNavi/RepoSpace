package com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d

import androidx.compose.ui.graphics.Color

/** Keep the drift treatment consistent across planar cards, edges, and Atlas views. */
internal fun driftDisplayColor(state: String): Color = when (state) {
    "red" -> Color(0xFFFF1736)
    "light_red" -> Color(0xFFFF8A98)
    else -> Color.Transparent
}

internal fun driftEmissiveHotColor(state: String): Color = when (state) {
    "red" -> Color(0xFFFF7A8A)
    "light_red" -> Color(0xFFFFC2CA)
    else -> Color.Transparent
}

internal fun combinedDriftState(vararg states: String): String = when {
    states.any { it == "red" } -> "red"
    states.any { it == "light_red" } -> "light_red"
    else -> "none"
}
