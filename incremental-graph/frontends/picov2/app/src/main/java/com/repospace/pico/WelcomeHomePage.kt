package com.repospace.pico

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.imageResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.codegraphvolumetric.p4c71ae29.NIGHT_STAGE_ID
import com.pico.spatial.ui.design.Button
import com.pico.spatial.ui.design.ButtonDefaults
import com.pico.spatial.ui.design.Chip
import com.pico.spatial.ui.design.PicoTheme
import com.pico.spatial.ui.design.Text
import com.pico.spatial.ui.foundation.hover.spatialHoverEffect
import com.pico.spatial.ui.foundation.hover.spring as hoverSpring
import com.pico.spatial.ui.platform.containers.LocalSpatialNavigator
import com.pico.spatial.ui.platform.containers.StageStyle

/**
 * Entry screen adapted from the official PICO WelcomeSpace `HomePage`:
 * keeps the dark sci-fi visual style matching the poster artwork (`homepage_poster.png`)
 * and avoids nested `backgroundMaterial` layers so cards and labels never Z-occlude.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun WelcomeHomePage(
    onOpenWindow: (DiagramWindowSpec) -> Unit,
    onOpenCoreSuite: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val posterBitmap = ImageBitmap.imageResource(R.drawable.homepage_poster)
    val catalogState by DiagramCatalogStore.state.collectAsState()
    val spatialNavigator = LocalSpatialNavigator.current
    var nightDimEnabled by remember { mutableStateOf(true) }
    var showMoreDiagrams by remember { mutableStateOf(false) }
    var selectedCategory by remember { mutableStateOf<DiagramWindowCategory?>(null) }

    LaunchedEffect(nightDimEnabled) {
        runCatching {
            if (nightDimEnabled) {
                spatialNavigator.openStage(id = NIGHT_STAGE_ID, style = StageStyle.Mixed)
            } else {
                spatialNavigator.closeStage()
            }
        }
    }

    val coreIds = remember { setOf("win_architecture", "win_tree", "repospace_tree3d") }
    val coreSpecs = remember { ALL_DIAGRAM_WINDOWS.filter { it.id in coreIds } }
    val extraSpecs = remember(selectedCategory) {
        val extras = ALL_DIAGRAM_WINDOWS.filterNot { it.id in coreIds }
        if (selectedCategory == null) extras
        else extras.filter { it.category == selectedCategory }
    }

    Box(
        modifier = modifier
            .fillMaxSize()
            .clip(RoundedCornerShape(24.dp)),
    ) {
        // Full-bleed poster background (from RepoSpace/show/海报_2560x1440.png)
        Image(
            bitmap = posterBitmap,
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = Modifier.matchParentSize(),
        )

        // Subtle scrims for readability on top and bottom without obscuring the center artwork
        Box(
            modifier = Modifier
                .matchParentSize()
                .background(
                    Brush.verticalGradient(
                        0.0f to Color(0xAA060B14),
                        0.28f to Color(0x22060B14),
                        0.55f to Color(0x5A060B14),
                        1.0f to Color(0xE8060B14),
                    ),
                ),
        )

        if (catalogState.backendMode != BackendMode.UNSELECTED) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 36.dp, vertical = 26.dp),
                verticalArrangement = Arrangement.SpaceBetween,
            ) {
                // Top bar: compact dark translucent capsules (fits cleanly within 1600dp width)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier
                                .clip(RoundedCornerShape(22.dp))
                                .background(Color(0xC2091222))
                                .border(1.dp, Color(0x38FFFFFF), RoundedCornerShape(22.dp))
                                .padding(horizontal = 14.dp, vertical = 8.dp),
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(9.dp)
                                    .clip(CircleShape)
                                    .background(
                                        when {
                                            catalogState.backendMode == BackendMode.MOCK_JUDGE -> Color(0xFF5CE1E6)
                                            catalogState.isLive -> Color(0xFF42D6B8)
                                            else -> Color(0xFFFFB04F)
                                        },
                                    ),
                            )
                            Text(
                                text = catalogState.statusText,
                                style = PicoTheme.typography.labelMedium,
                                color = Color(0xFFEAF2FF),
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }

                        if (catalogState.backendMode == BackendMode.MOCK_JUDGE && catalogState.mockStageLabel.isNotBlank()) {
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(22.dp))
                                    .background(Color(0xC20D1B30))
                                    .border(1.dp, Color(0x555CE1E6), RoundedCornerShape(22.dp))
                                    .padding(horizontal = 12.dp, vertical = 5.dp),
                            ) {
                                Text(
                                    text = catalogState.mockStageLabel,
                                    style = PicoTheme.typography.labelSmall,
                                    color = Color(0xFF9CECF0),
                                )
                                Button(
                                    onClick = { DiagramCatalogStore.prevMockStage() },
                                    size = ButtonDefaults.Small,
                                ) { Text("上阶段") }
                                Button(
                                    onClick = { DiagramCatalogStore.nextMockStage() },
                                    size = ButtonDefaults.Small,
                                ) { Text("下阶段") }
                            }
                        }
                    }

                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Button(
                            onClick = { DiagramCatalogStore.reopenModePicker() },
                            size = ButtonDefaults.Small,
                            modifier = Modifier.semantics { contentDescription = "switch_backend_mode_button" },
                        ) {
                            Text("切换模式")
                        }
                        Button(
                            onClick = { DiagramCatalogStore.refresh() },
                            size = ButtonDefaults.Small,
                            modifier = Modifier.semantics { contentDescription = "refresh_diagrams_button" },
                        ) {
                            Text(if (catalogState.isRefreshing) "同步中…" else "刷新")
                        }
                        Button(
                            onClick = { nightDimEnabled = !nightDimEnabled },
                            size = ButtonDefaults.Small,
                            modifier = Modifier.semantics { contentDescription = "toggle_night_dim_button" },
                        ) {
                            Text(if (nightDimEnabled) "恢复透视" else "暗场专注")
                        }
                    }
                }

                // Center-top persistent story subtitle banner with Defer action
                if (catalogState.storyBannerTitle.isNotBlank()) {
                    Box(
                        modifier = Modifier.fillMaxWidth(),
                        contentAlignment = Alignment.Center,
                    ) {
                        StorySubtitleBanner(
                            title = catalogState.storyBannerTitle,
                            detail = catalogState.storyBannerDetail,
                            driftState = catalogState.activeDriftState,
                            canDefer = catalogState.activeDriftState == "red" && catalogState.activeDriftId != null,
                            onDefer = { DiagramCatalogStore.deferActiveDrift() },
                        )
                    }
                }

                // Bottom section: focused Core Suite + Start Demo primary entry, with optional "更多 (12)" drawer
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(24.dp))
                            .background(Color(0xC8081120))
                            .border(1.5.dp, Color(0x665CE1E6), RoundedCornerShape(24.dp))
                            .padding(horizontal = 24.dp, vertical = 18.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(
                            modifier = Modifier.weight(1f),
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Text(
                                text = "RepoSpace 核心空间套件 · 代码在变，多窗同刻联动变红",
                                style = PicoTheme.typography.titleLarge,
                                color = Color.White,
                                fontWeight = FontWeight.Bold,
                            )
                            Text(
                                text = "一键展开「功能架构图 + 源码文件树 + 3D 依赖点云树」，实时同步代码增量与架构规则违规红灯",
                                style = PicoTheme.typography.bodyMedium,
                                color = Color(0xFFC4D6F0),
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        Spacer(Modifier.width(16.dp))
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Button(
                                onClick = onOpenCoreSuite,
                                modifier = Modifier.semantics { contentDescription = "open_core_suite_button" },
                            ) {
                                Text("核心套件（一键开 3 窗）", fontWeight = FontWeight.Bold)
                            }
                            Button(
                                onClick = {
                                    if (catalogState.backendMode != BackendMode.MOCK_JUDGE) {
                                        DiagramCatalogStore.selectBackendMode(context, BackendMode.MOCK_JUDGE)
                                    } else {
                                        DiagramCatalogStore.toggleMockPlay()
                                    }
                                    onOpenCoreSuite()
                                },
                                modifier = Modifier.semantics { contentDescription = "start_demo_replay_button" },
                            ) {
                                Text(
                                    text = if (catalogState.backendMode == BackendMode.MOCK_JUDGE && catalogState.mockPlaying) "暂停演示" else "开始演示",
                                    fontWeight = FontWeight.Bold,
                                )
                            }
                            Button(
                                onClick = { showMoreDiagrams = !showMoreDiagrams },
                                size = ButtonDefaults.Small,
                                modifier = Modifier.semantics { contentDescription = "toggle_more_diagrams_button" },
                            ) {
                                Text(if (showMoreDiagrams) "收起更多 ▲" else "更多 (${ALL_DIAGRAM_WINDOWS.size - coreSpecs.size}) ▼")
                            }
                        }
                    }

                    // Always show the 3 core windows concisely; expand the other 12 only when "更多" is toggled
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        coreSpecs.forEach { spec ->
                            val hasData = spec.isVolumetric || catalogState.findFor(spec) != null
                            WindowLauncherCard(
                                spec = spec,
                                available = hasData,
                                onClick = { onOpenWindow(spec) },
                            )
                        }
                    }

                    if (showMoreDiagrams) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            CategoryChip(
                                label = "全部扩展 (${ALL_DIAGRAM_WINDOWS.size - coreSpecs.size})",
                                selected = selectedCategory == null,
                                onClick = { selectedCategory = null },
                            )
                            DiagramWindowCategory.entries.forEach { category ->
                                val count = ALL_DIAGRAM_WINDOWS.count { it.id !in coreIds && it.category == category }
                                if (count > 0) {
                                    CategoryChip(
                                        label = "${category.label} ($count)",
                                        selected = selectedCategory == category,
                                        onClick = { selectedCategory = category },
                                    )
                                }
                            }
                        }

                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(220.dp)
                                .clip(RoundedCornerShape(22.dp))
                                .background(Color(0xA608101E))
                                .border(1.dp, Color(0x33FFFFFF), RoundedCornerShape(22.dp))
                                .padding(16.dp)
                                .verticalScroll(rememberScrollState()),
                        ) {
                            FlowRow(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(14.dp),
                                verticalArrangement = Arrangement.spacedBy(14.dp),
                            ) {
                                extraSpecs.forEach { spec ->
                                    val hasData = spec.isVolumetric || catalogState.findFor(spec) != null
                                    WindowLauncherCard(
                                        spec = spec,
                                        available = hasData,
                                        onClick = { onOpenWindow(spec) },
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        // Pre-entry modal dialog in sleek dark sci-fi style matching the poster
        if (catalogState.backendMode == BackendMode.UNSELECTED) {
            BackendModeGateDialog(
                onSelectMock = { DiagramCatalogStore.selectBackendMode(context, BackendMode.MOCK_JUDGE) },
                onSelectReal = { DiagramCatalogStore.selectBackendMode(context, BackendMode.REAL_VSCODE) },
            )
        }
    }
}

@Composable
private fun BackendModeGateDialog(
    onSelectMock: () -> Unit,
    onSelectReal: () -> Unit,
) {
    val dialogShape = RoundedCornerShape(28.dp)
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xD4040812))
            .padding(36.dp),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            modifier = Modifier
                .widthIn(min = 860.dp, max = 1060.dp)
                .clip(dialogShape)
                .background(Color(0xEA0B1324))
                .border(1.5.dp, Color(0x557CA5FF), dialogShape)
                .padding(horizontal = 40.dp, vertical = 34.dp),
            verticalArrangement = Arrangement.spacedBy(22.dp),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    text = "评委评审 · 数据后端接入方式",
                    fontSize = 34.sp,
                    fontWeight = FontWeight.Bold,
                    color = Color.White,
                )
                Text(
                    text = "为方便评委免配置快速评审，推荐直接接入内置模拟后端体验完整增量更新与漂移告警；连接真实后端需在 PC 端启动 VS Code 插件并结合本地小模型使用。",
                    style = PicoTheme.typography.bodyLarge,
                    color = Color(0xFFC8D7EE),
                    lineHeight = 26.sp,
                )
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(20.dp),
            ) {
                ModeOptionCard(
                    badge = "推荐 · 评委快捷评审",
                    title = "接入模拟后端（内置循环回放）",
                    description = "无需电脑与 VS Code 环境。启动头显本地模拟 HTTP/SSE 服务（127.0.0.1:4199），自动循环推送全量复杂大仓图谱与 5 阶段增量跳红漂移事件，开箱即用。",
                    buttonLabel = "接入模拟后端并进入",
                    accent = Color(0xFF5CE1E6),
                    recommended = true,
                    semanticsId = "select_mock_backend_button",
                    onClick = onSelectMock,
                    modifier = Modifier.weight(1f),
                )

                ModeOptionCard(
                    badge = "实机开发 · 4173 端口",
                    title = "连接真实后端（VS Code + 小模型）",
                    description = "需在 PC 端打开 VS Code 并运行 RepoSpace 插件，结合本地小模型实时分析工作区代码变更，通过局域网或 ADB 端口转发（4173）推送至头显端。",
                    buttonLabel = "连接真实后端并进入",
                    accent = Color(0xFFA98BFF),
                    recommended = false,
                    semanticsId = "select_real_backend_button",
                    onClick = onSelectReal,
                    modifier = Modifier.weight(1f),
                )
            }

            Text(
                text = "提示：进入海报主界面后，随时可点击右上角「切换模式」在模拟后端与真实后端之间切换。",
                style = PicoTheme.typography.labelLarge,
                color = Color(0xFF8EA5C7),
            )
        }
    }
}

@Composable
private fun ModeOptionCard(
    badge: String,
    title: String,
    description: String,
    buttonLabel: String,
    accent: Color,
    recommended: Boolean,
    semanticsId: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val cardShape = RoundedCornerShape(22.dp)
    Column(
        modifier = modifier
            .clip(cardShape)
            .background(if (recommended) Color(0xCC11233D) else Color(0xB8111A2E))
            .border(
                width = if (recommended) 2.dp else 1.dp,
                color = if (recommended) accent.copy(alpha = 0.85f) else Color(0x40FFFFFF),
                shape = cardShape,
            )
            .spatialHoverEffect { hover ->
                animation(hoverSpring(dampingRatio = 0.78f, stiffness = 900f, delayMillis = 0)) {
                    scale(if (hover.isActive) 1.02f else 1f, origin = TransformOrigin.Center)
                    clipShape(cardShape, size = hover.size)
                }
            }
            .clickable(onClick = onClick)
            .padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier
                    .size(10.dp)
                    .clip(CircleShape)
                    .background(accent),
            )
            Text(
                text = badge,
                style = PicoTheme.typography.labelLarge,
                color = accent,
                fontWeight = FontWeight.Bold,
            )
        }
        Text(
            text = title,
            style = PicoTheme.typography.titleLarge,
            color = Color.White,
            fontWeight = FontWeight.Bold,
        )
        Text(
            text = description,
            style = PicoTheme.typography.bodyMedium,
            color = Color(0xFFBBD0EB),
            lineHeight = 22.sp,
        )
        Spacer(Modifier.height(6.dp))
        Button(
            onClick = onClick,
            modifier = Modifier
                .fillMaxWidth()
                .semantics { contentDescription = semanticsId },
        ) {
            Text(buttonLabel, fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
private fun CategoryChip(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
) {
    Chip(
        onClick = onClick,
        label = {
            Text(
                text = label,
                style = PicoTheme.typography.labelLarge,
                fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                color = if (selected) Color.White else Color(0xFFC8D7EE),
            )
        },
        modifier = Modifier
            .clip(RoundedCornerShape(20.dp))
            .background(if (selected) Color(0xCC2C5DFF) else Color(0x78121C2E))
            .border(
                width = 1.dp,
                color = if (selected) Color(0xFF7CA5FF) else Color(0x38FFFFFF),
                shape = RoundedCornerShape(20.dp),
            ),
    )
}

@Composable
private fun WindowLauncherCard(
    spec: DiagramWindowSpec,
    available: Boolean,
    onClick: () -> Unit,
) {
    val shape = RoundedCornerShape(18.dp)
    Column(
        modifier = Modifier
            .width(276.dp)
            .clip(shape)
            .background(if (spec.isVolumetric) Color(0xD811203A) else Color(0xCC0E182A))
            .border(
                width = if (spec.isVolumetric) 1.5.dp else 1.dp,
                color = if (spec.isVolumetric) spec.accent.copy(alpha = 0.72f) else Color(0x38FFFFFF),
                shape = shape,
            )
            .spatialHoverEffect { hover ->
                animation(hoverSpring(dampingRatio = 0.78f, stiffness = 900f, delayMillis = 0)) {
                    scale(if (hover.isActive) 1.03f else 1f, origin = TransformOrigin.Center)
                    clipShape(shape, size = hover.size)
                }
            }
            .clickable(onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 14.dp)
            .semantics { contentDescription = "open_window_${spec.id}" },
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    modifier = Modifier
                        .size(9.dp)
                        .clip(CircleShape)
                        .background(spec.accent),
                )
                Text(
                    text = spec.badge,
                    style = PicoTheme.typography.labelSmall,
                    color = spec.accent,
                    fontWeight = FontWeight.Bold,
                )
            }
            Text(
                text = if (spec.isVolumetric) "立体窗口 ↗" else if (available) "独立窗口 ↗" else "加载中…",
                style = PicoTheme.typography.labelSmall,
                color = if (available) Color(0xFFB7C9E6) else Color(0xFF7889A6),
            )
        }
        Text(
            text = spec.title,
            style = PicoTheme.typography.titleMedium,
            color = Color.White,
            fontWeight = FontWeight.Bold,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Text(
            text = spec.subtitle,
            style = PicoTheme.typography.labelMedium,
            color = Color(0xFFA9BCD8),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}
