package com.repospace.pico

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.InfiniteSpatialCanvas
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.LocalMockDriftState
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.NodeInspection
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.PlanarDiagramSpatialStage
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.SpatialLayerZ
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.SpatialLayeredCard
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.rememberInfiniteCanvasState
import com.pico.spatial.ui.design.Button
import com.pico.spatial.ui.design.ButtonDefaults
import com.pico.spatial.ui.design.PicoTheme
import com.pico.spatial.ui.design.Text
import com.pico.spatial.ui.design.ToggleableChip
import com.pico.spatial.ui.foundation.layout.zOffset
import com.pico.spatial.ui.foundation.material.backgroundMaterial
import com.pico.spatial.ui.platform.Material
import kotlin.math.roundToInt

/**
 * Frameless official PICO SpatialUI window hosting a single diagram type.
 * Uses pure transparent canvas + official light frosted glass (`Material.Thin`) floating pills
 * and `PicoTheme` semantic color roles (zero dark-mode overlays).
 */
@Composable
fun DiagramWindowContent(
    spec: DiagramWindowSpec,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    LaunchedEffect(context) { DiagramCatalogStore.ensureStarted(context) }

    val catalogState by DiagramCatalogStore.state.collectAsState()
    val diagram = catalogState.findFor(spec)
    val canvasState = rememberInfiniteCanvasState()
    var depthEnabled by remember { mutableStateOf(true) }
    var showGrid by remember { mutableStateOf(true) }
    var inspectedNode by remember(spec.id) { mutableStateOf<NodeInspection?>(null) }

    Box(modifier = modifier.fillMaxSize()) {
        // Full-bleed frameless transparent spatial canvas with grid
        if (diagram == null) {
            Box(
                modifier = Modifier.fillMaxSize(),
                contentAlignment = Alignment.Center,
            ) {
                Column(
                    modifier = Modifier
                        .clip(RoundedCornerShape(24.dp))
                        .backgroundMaterial(true, Material.Thin)
                        .padding(horizontal = 28.dp, vertical = 20.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Text(
                        text = "正在加载「${spec.title}」…",
                        style = PicoTheme.typography.titleMedium,
                        color = PicoTheme.colorScheme.labelPrimary,
                        fontWeight = FontWeight.Bold,
                    )
                    Text(
                        text = catalogState.error ?: catalogState.statusText,
                        style = PicoTheme.typography.bodyMedium,
                        color = PicoTheme.colorScheme.labelSecondary,
                    )
                }
            }
        } else {
            CompositionLocalProvider(LocalMockDriftState provides catalogState.activeDriftState) {
                InfiniteSpatialCanvas(
                    state = canvasState,
                    depthEnabled = depthEnabled,
                    showGrid = showGrid,
                    modifier = Modifier.fillMaxSize(),
                ) {
                    PlanarDiagramSpatialStage(
                        diagram = diagram,
                        depthEnabled = depthEnabled,
                        onInspectNode = { inspectedNode = it },
                    )
                }
            }
        }

        // Top floating official PICO frosted glass title capsule (elevated above canvas cards)
        Row(
            modifier = Modifier
                .align(Alignment.TopCenter)
                .zOffset { 48.dp.toPx() }
                .padding(top = 14.dp, start = 20.dp, end = 20.dp)
                .clip(RoundedCornerShape(28.dp))
                .backgroundMaterial(true, Material.Thin)
                .padding(horizontal = 22.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier
                    .size(10.dp)
                    .clip(CircleShape)
                    .background(spec.accent),
            )
            Text(
                text = diagram?.envelope?.title?.ifBlank { spec.title } ?: spec.title,
                style = PicoTheme.typography.titleSmall,
                color = PicoTheme.colorScheme.labelPrimary,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = "${spec.badge} · ${catalogState.statusText}",
                style = PicoTheme.typography.labelMedium,
                color = PicoTheme.colorScheme.labelSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (catalogState.activeDriftState == "red" || catalogState.activeDriftState == "light_red") {
                Text(
                    text = if (catalogState.activeDriftState == "red") "● 架构漂移红灯" else "● 漂移观察",
                    style = PicoTheme.typography.labelMedium,
                    color = if (catalogState.activeDriftState == "red") androidx.compose.ui.graphics.Color(0xFFEF4444) else androidx.compose.ui.graphics.Color(0xFFE07070),
                    fontWeight = FontWeight.Bold,
                )
            }
        }

        // Bottom floating official PICO frosted glass control pills (elevated above canvas cards)
        Row(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .zOffset { 48.dp.toPx() }
                .padding(bottom = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(
                modifier = Modifier
                    .clip(RoundedCornerShape(28.dp))
                    .backgroundMaterial(true, Material.Thin)
                    .padding(horizontal = 12.dp, vertical = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Button(
                    onClick = { canvasState.zoomBy(0.84f) },
                    size = ButtonDefaults.Small,
                ) { Text("缩小 −") }
                Button(
                    onClick = { canvasState.reset() },
                    size = ButtonDefaults.Small,
                ) { Text("归位 ${(canvasState.scale * 100f).roundToInt()}%") }
                Button(
                    onClick = { canvasState.zoomBy(1.18f) },
                    size = ButtonDefaults.Small,
                ) { Text("放大 ＋") }
                ToggleableChip(
                    isToggleOn = depthEnabled,
                    onClick = { depthEnabled = !depthEnabled },
                    label = { Text(if (depthEnabled) "多层景深: 开" else "多层景深: 关") },
                )
            }

            Row(
                modifier = Modifier
                    .clip(RoundedCornerShape(28.dp))
                    .backgroundMaterial(true, Material.Thin)
                    .padding(horizontal = 12.dp, vertical = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                ToggleableChip(
                    isToggleOn = showGrid,
                    onClick = { showGrid = !showGrid },
                    label = { Text(if (showGrid) "网格: 开" else "网格: 关") },
                )
                Button(
                    onClick = { DiagramCatalogStore.refresh() },
                    size = ButtonDefaults.Small,
                ) { Text(if (catalogState.isRefreshing) "同步中…" else "同步") }
            }
        }

        // Floating node inspector card in official PICO light frosted glass
        inspectedNode?.let { info ->
            SpatialLayeredCard(
                baseZ = SpatialLayerZ.FloatingHud,
                depthEnabled = depthEnabled,
                accent = spec.accent,
                shape = RoundedCornerShape(20.dp),
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .padding(20.dp)
                    .widthIn(min = 260.dp, max = 380.dp),
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = info.badge,
                            style = PicoTheme.typography.labelSmall,
                            color = spec.accent,
                            fontWeight = FontWeight.Bold,
                        )
                        Button(
                            onClick = { inspectedNode = null },
                            size = ButtonDefaults.Small,
                        ) { Text("关闭") }
                    }
                    Text(
                        text = info.title,
                        style = PicoTheme.typography.titleSmall,
                        color = PicoTheme.colorScheme.labelPrimary,
                        fontWeight = FontWeight.Bold,
                    )
                    if (info.subtitle.isNotBlank()) {
                        Text(
                            text = info.subtitle,
                            style = PicoTheme.typography.labelMedium,
                            color = PicoTheme.colorScheme.labelSecondary,
                            maxLines = 3,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    if (info.metrics.isNotEmpty()) {
                        Spacer(Modifier.height(4.dp))
                        info.metrics.forEach { (k, v) ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Text(
                                    text = k,
                                    style = PicoTheme.typography.labelSmall,
                                    color = PicoTheme.colorScheme.labelSecondary,
                                )
                                Text(
                                    text = v,
                                    style = PicoTheme.typography.labelSmall,
                                    color = PicoTheme.colorScheme.labelPrimary,
                                    fontWeight = FontWeight.SemiBold,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
