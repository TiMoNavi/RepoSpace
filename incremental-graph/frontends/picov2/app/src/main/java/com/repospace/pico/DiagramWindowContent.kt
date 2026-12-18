package com.repospace.pico

import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.InfiniteSpatialCanvas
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

    Box(
        modifier = modifier
            .width(1280.dp)
            .height(820.dp)
            .clipToBounds(),
    ) {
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
                    highlightedModules = catalogState.highlightedKeys,
                    newlyAddedKeys = catalogState.newlyAddedKeys,
                    onDeferDrift = { driftId -> DiagramCatalogStore.deferActiveDrift(driftId) },
                )
            }
        }

        // Top floating header + persistent story subtitle banner (with Defer button on violation)
        Column(
            modifier = Modifier
                .align(Alignment.TopCenter)
                .zOffset { 48.dp.toPx() }
                .padding(top = 12.dp, start = 20.dp, end = 20.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(
                modifier = Modifier
                    .widthIn(max = 780.dp)
                    .clip(RoundedCornerShape(28.dp))
                    .backgroundMaterial(true, Material.Thin)
                    .padding(horizontal = 18.dp, vertical = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    modifier = Modifier
                        .size(9.dp)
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
                    text = spec.badge,
                    style = PicoTheme.typography.labelMedium,
                    color = PicoTheme.colorScheme.labelSecondary,
                    maxLines = 1,
                )
                if (catalogState.activeDriftState == "red" || catalogState.activeDriftState == "light_red") {
                    Text(
                        text = if (catalogState.activeDriftState == "red") "● 漂移红灯" else "● 已暂缓",
                        style = PicoTheme.typography.labelMedium,
                        color = if (catalogState.activeDriftState == "red") Color(0xFFFF1E3D) else Color(0xFFFF8A98),
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                    )
                }
            }

            if (catalogState.storyBannerTitle.isNotBlank()) {
                StorySubtitleBanner(
                    title = catalogState.storyBannerTitle,
                    detail = catalogState.storyBannerDetail,
                    driftState = catalogState.activeDriftState,
                    canDefer = catalogState.activeDriftState == "red" && catalogState.activeDriftId != null,
                    onDefer = { DiagramCatalogStore.deferActiveDrift() },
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
                    if (info.explanation.isNotBlank()) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(12.dp))
                                .background(spec.accent.copy(alpha = 0.14f))
                                .padding(horizontal = 10.dp, vertical = 8.dp),
                            verticalArrangement = Arrangement.spacedBy(2.dp),
                        ) {
                            Text(
                                text = "本地小模型 · 模块职责解读",
                                style = PicoTheme.typography.labelSmall,
                                color = spec.accent,
                                fontWeight = FontWeight.Bold,
                            )
                            Text(
                                text = info.explanation,
                                style = PicoTheme.typography.labelMedium,
                                color = PicoTheme.colorScheme.labelPrimary,
                                maxLines = 4,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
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

@Composable
fun StorySubtitleBanner(
    title: String,
    detail: String,
    driftState: String,
    canDefer: Boolean,
    onDefer: () -> Unit,
    modifier: Modifier = Modifier,
    maxBannerWidth: androidx.compose.ui.unit.Dp = 760.dp,
) {
    val isRed = driftState == "red"
    val isLight = driftState == "light_red"
    val bannerBg = when {
        isRed -> Color(0xEA2B060E)
        isLight -> Color(0xE026141A)
        else -> Color(0xDC0A1526)
    }
    val bannerBorder = when {
        isRed -> Color(0xFFFF2442)
        isLight -> Color(0xFFFF8F9C)
        else -> Color(0x665CE1E6)
    }
    val titleColor = when {
        isRed -> Color(0xFFFFECF0)
        isLight -> Color(0xFFFFDCE0)
        else -> Color(0xFFEAF4FF)
    }
    val shape = RoundedCornerShape(20.dp)
    val textMaxWidth = if (canDefer) (maxBannerWidth - 136.dp).coerceAtLeast(320.dp) else (maxBannerWidth - 56.dp).coerceAtLeast(360.dp)
    Row(
        modifier = modifier
            .widthIn(max = maxBannerWidth)
            .clip(shape)
            .background(bannerBg)
            .border(width = if (isRed) 2.dp else 1.2.dp, color = bannerBorder, shape = shape)
            .padding(horizontal = 18.dp, vertical = 9.dp)
            .semantics { contentDescription = "story_subtitle_banner" },
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            modifier = Modifier
                .size(10.dp)
                .clip(CircleShape)
                .background(bannerBorder),
        )
        Column(
            modifier = Modifier.widthIn(max = textMaxWidth),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Text(
                text = title,
                fontSize = 16.sp,
                fontWeight = FontWeight.Bold,
                color = titleColor,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (detail.isNotBlank()) {
                Text(
                    text = detail,
                    style = PicoTheme.typography.labelSmall,
                    color = if (isRed) Color(0xFFFFA8B4) else Color(0xFFB8CCE8),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        if (canDefer) {
            Button(
                onClick = onDefer,
                size = ButtonDefaults.Small,
                modifier = Modifier.semantics { contentDescription = "defer_drift_banner_button" },
            ) {
                Text("暂缓", fontWeight = FontWeight.Bold)
            }
        }
    }
}
