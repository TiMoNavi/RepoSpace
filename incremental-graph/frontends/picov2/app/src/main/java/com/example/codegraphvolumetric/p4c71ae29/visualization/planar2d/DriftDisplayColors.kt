package com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d

import androidx.compose.ui.graphics.Color

/** Keep the drift treatment consistent across planar cards, edges, and Atlas views. */
internal fun driftDisplayColor(state: String): Color = when (state) {
    "red" -> Color(0xFFEF4444)
    "light_red" -> Color(0xFFFCA5A5)
    else -> Color.Transparent
}

internal fun combinedDriftState(vararg states: String): String = when {
    states.any { it == "red" } -> "red"
    states.any { it == "light_red" } -> "light_red"
    else -> "none"
}
