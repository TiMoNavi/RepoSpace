package com.example.codegraphandroid

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.view.WindowCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import com.example.codegraphandroid.connection.BackendDiagrams
import com.example.codegraphandroid.visualization.ArchitectureDiagram
import com.example.codegraphandroid.visualization.CelesketchDiagram
import com.example.codegraphandroid.visualization.ClassDiagram
import com.example.codegraphandroid.visualization.DataflowDiagram
import com.example.codegraphandroid.visualization.DependencyAtlasDiagram
import com.example.codegraphandroid.visualization.DependencyAtlas3DDiagram
import com.example.codegraphandroid.visualization.DependencyCycleDiagram
import com.example.codegraphandroid.visualization.DiagramJsonDecoder
import com.example.codegraphandroid.visualization.ErdDiagram
import com.example.codegraphandroid.visualization.LifecycleDiagram
import com.example.codegraphandroid.visualization.OpaqueDiagram
import com.example.codegraphandroid.visualization.PlanarDiagram
import com.example.codegraphandroid.visualization.PlanarDiagramView
import com.example.codegraphandroid.visualization.SequenceDiagram
import com.example.codegraphandroid.visualization.TimelineDiagram
import com.example.codegraphandroid.visualization.TreeDiagram
import com.example.codegraphandroid.visualization.WaterfallDiagram
import com.example.codegraphandroid.visualization.WorkflowDiagram
import com.example.codegraphandroid.visualization.VisualizationData

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            CodeGraphAndroidTheme { darkMode, toggleTheme ->
                DiagramBrowser(darkMode = darkMode, onToggleTheme = toggleTheme)
            }
        }
    }
}

@Composable
private fun CodeGraphAndroidTheme(content: @Composable (darkMode: Boolean, onToggleTheme: () -> Unit) -> Unit) {
    // RepoSpace's identity is a dark "空间工作台": default to dark, keep the toggle for bright rooms.
    var darkMode by rememberSaveable { mutableStateOf(true) }
    val view = LocalView.current
    SideEffect {
        val windowInsetsController = WindowCompat.getInsetsController(
            (view.context as ComponentActivity).window,
            view,
        )
        windowInsetsController.isAppearanceLightStatusBars = !darkMode
        windowInsetsController.isAppearanceLightNavigationBars = !darkMode
    }
    MaterialTheme(
        colorScheme = if (darkMode) {
            darkColorScheme(
                primary = Color(0xFFB9A8FF),
                onPrimary = Color(0xFF231A52),
                primaryContainer = Color(0xFF3A2E78),
                onPrimaryContainer = Color(0xFFE7E0FF),
                secondary = Color(0xFF6ED6E8),
                onSecondary = Color(0xFF04363F),
                secondaryContainer = Color(0xFF23355C),
                onSecondaryContainer = Color(0xFFD7ECFF),
                tertiary = Color(0xFFFF8FB1),
                background = Color(0xFF0B0D16),
                onBackground = Color(0xFFE9E8F5),
                surface = Color(0xFF11131F),
                onSurface = Color(0xFFE9E8F5),
                onSurfaceVariant = Color(0xFFA9A7C4),
                surfaceContainerLowest = Color(0xFF0D0F1A),
                surfaceContainerLow = Color(0xFF151827),
                surfaceContainer = Color(0xFF181C2C),
                surfaceContainerHigh = Color(0xFF1C2033),
                surfaceContainerHighest = Color(0xFF242943),
                outline = Color(0xFF6F6D8A),
                outlineVariant = Color(0xFF3A3D57),
                error = Color(0xFFFF6B8B),
            )
        } else {
            lightColorScheme(
                primary = Color(0xFF5B4BD6),
                onPrimary = Color.White,
                primaryContainer = Color(0xFFE6E0FF),
                onPrimaryContainer = Color(0xFF1E1455),
                secondary = Color(0xFF0E8FA8),
                onSecondary = Color.White,
                secondaryContainer = Color(0xFFD3EFF7),
                onSecondaryContainer = Color(0xFF053642),
                background = Color(0xFFF6F6FC),
                onBackground = Color(0xFF1A1A2B),
                surface = Color(0xFFFCFCFF),
                onSurface = Color(0xFF1A1A2B),
                onSurfaceVariant = Color(0xFF5C5B78),
                surfaceContainerLowest = Color(0xFFFFFFFF),
                surfaceContainerLow = Color(0xFFF1F0FA),
                surfaceContainer = Color(0xFFECEAF6),
                surfaceContainerHigh = Color(0xFFE6E3F2),
                surfaceContainerHighest = Color(0xFFDFDCEE),
                outline = Color(0xFF8B89A6),
                outlineVariant = Color(0xFFD5D3E4),
                error = Color(0xFFC81E4A),
            )
        },
        content = { content(darkMode) { darkMode = !darkMode } },
    )
}

@Composable
private fun DiagramBrowser(
    darkMode: Boolean,
    onToggleTheme: () -> Unit,
) {
    val context = LocalContext.current
    var assetResult by remember(context) { mutableStateOf<Result<VisualizationData>?>(null) }
    var diagrams by remember(context) { mutableStateOf(emptyList<PlanarDiagram>()) }
    var selectedIndex by rememberSaveable { mutableIntStateOf(0) }
    var refreshBackend by rememberSaveable { mutableIntStateOf(0) }
    var backendStatus by remember { mutableStateOf("正在载入本地图谱…") }
    var showingBackendData by remember { mutableStateOf(false) }

    LaunchedEffect(context) {
        assetResult = withContext(Dispatchers.Default) {
            runCatching { DiagramJsonDecoder.loadFromAssets(context) }
        }
    }

    LaunchedEffect(Unit) {
        BackendDiagrams.observeLiveUpdates { _ ->
            refreshBackend++
        }
    }

    LaunchedEffect(refreshBackend, assetResult) {
        val loadedAssets = assetResult ?: return@LaunchedEffect
        val bundled = loadedAssets.getOrNull()?.planarDiagrams.orEmpty()
        if (diagrams.isEmpty()) diagrams = orderDiagrams(bundled)
        backendStatus = "正在连接 Archify 数据接口…"
        val result = withContext(Dispatchers.IO) {
            runCatching { BackendDiagrams.load(cached = bundled) }
        }
        val active = diagrams.getOrNull(selectedIndex)?.let(::diagramIdentity)
        result.onSuccess { remote ->
            val merged = orderDiagrams(mergeBackendWithBundle(remote, bundled))
            diagrams = merged
            showingBackendData = true
            val bundledOnly = (merged.size - remote.size).coerceAtLeast(0)
            backendStatus = if (bundledOnly == 0) {
                "后端 · ${remote.size} 个视图"
            } else {
                "后端 ${remote.size} 个视图 · 内建 ${bundledOnly} 个视图"
            }
        }.onFailure {
            if (loadedAssets.isSuccess) {
                diagrams = orderDiagrams(bundled)
                showingBackendData = false
                backendStatus = "离线预览 · ${bundled.size} 个视图"
            } else {
                backendStatus = "数据加载失败 · ${it.message ?: "接口不可用"}"
            }
        }
        if (active != null) {
            selectedIndex = diagrams.indexOfFirst { diagramIdentity(it) == active }.coerceAtLeast(0)
        }
    }

    val loading = backendStatus.startsWith("正在")
    val online = showingBackendData && !loading
    val statusLine = when {
        showingBackendData && !loading -> "实时同步 · $backendStatus"
        loading -> backendStatus
        showingBackendData -> backendStatus
        else -> "Android / 平板副屏 · $backendStatus"
    }
    val refreshLabel = when {
        loading -> "加载中…"
        showingBackendData -> "刷新"
        else -> "重试后端"
    }

    Scaffold(
        topBar = {
            RepoSpaceTopBar(
                darkMode = darkMode,
                onToggleTheme = onToggleTheme,
                statusLine = statusLine,
                online = online,
                loading = loading,
                refreshLabel = refreshLabel,
                onRefresh = { refreshBackend++ },
            )
        },
        containerColor = MaterialTheme.colorScheme.background,
    ) { contentPadding ->
        if (diagrams.isEmpty() && assetResult?.isFailure == true) {
            Box(
                modifier = Modifier.fillMaxSize().padding(contentPadding).padding(24.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    assetResult?.exceptionOrNull()?.message ?: backendStatus,
                    color = MaterialTheme.colorScheme.error,
                )
            }
        } else if (diagrams.isEmpty()) {
            Box(Modifier.fillMaxSize().padding(contentPadding), contentAlignment = Alignment.Center) {
                Text(backendStatus, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        } else {
            // The saved index can outlive a refreshed catalog. Clamp before
            // indexing so a smaller backend response never crashes the activity.
            val visibleIndex = selectedIndex.coerceIn(0, diagrams.lastIndex)
            if (visibleIndex != selectedIndex) selectedIndex = visibleIndex
            BoxWithConstraints(Modifier.fillMaxSize().padding(contentPadding)) {
                if (maxWidth >= 900.dp) {
                    Row(Modifier.fillMaxSize().padding(horizontal = 14.dp, vertical = 10.dp)) {
                        DiagramRail(
                            diagrams = diagrams,
                            selectedIndex = selectedIndex,
                            onSelect = { selectedIndex = it },
                            modifier = Modifier.width(232.dp).fillMaxHeight(),
                        )
                        DiagramPanel(diagrams[visibleIndex], Modifier.weight(1f).fillMaxHeight())
                    }
                } else {
                    Column(Modifier.fillMaxSize()) {
                        Row(
                            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 4.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            diagrams.forEachIndexed { index, diagram ->
                                val selected = index == selectedIndex
                                val accent = diagramAccent(diagram)
                                val container by animateColorAsState(
                                    targetValue = if (selected) MaterialTheme.colorScheme.secondaryContainer else MaterialTheme.colorScheme.surfaceContainerLow,
                                    animationSpec = tween(180),
                                    label = "chip-container",
                                )
                                Surface(
                                    modifier = Modifier.clickable { selectedIndex = index },
                                    shape = RoundedCornerShape(50),
                                    color = container,
                                    border = BorderStroke(
                                        1.dp,
                                        if (selected) MaterialTheme.colorScheme.primary.copy(alpha = 0.55f)
                                        else MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.35f),
                                    ),
                                ) {
                                    Row(
                                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 9.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(7.dp),
                                    ) {
                                        Box(Modifier.size(7.dp).clip(CircleShape).background(accent))
                                        Text(
                                            diagramLabel(diagram),
                                            style = MaterialTheme.typography.labelLarge,
                                            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                                            color = if (selected) MaterialTheme.colorScheme.onSecondaryContainer else MaterialTheme.colorScheme.onSurfaceVariant,
                                            maxLines = 1,
                                        )
                                    }
                                }
                            }
                        }
                        DiagramPanel(diagrams[visibleIndex], Modifier.weight(1f).fillMaxWidth())
                    }
                }
            }
        }
    }
}

@Composable
private fun RepoSpaceTopBar(
    darkMode: Boolean,
    onToggleTheme: () -> Unit,
    statusLine: String,
    online: Boolean,
    loading: Boolean,
    refreshLabel: String,
    onRefresh: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .statusBarsPadding()
            .padding(start = 18.dp, end = 14.dp, top = 10.dp, bottom = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(
            modifier = Modifier
                .size(40.dp)
                .clip(RoundedCornerShape(13.dp))
                .background(Brush.linearGradient(listOf(Color(0xFF7C5CFF), Color(0xFF2BB8E6)))),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                text = "RS",
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.Black,
                color = Color.White,
            )
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                text = "RepoSpace 代码图谱",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Box(
                    Modifier
                        .size(7.dp)
                        .clip(CircleShape)
                        .background(
                            when {
                                online -> Color(0xFF35D0A5)
                                loading -> Color(0xFFF5B44C)
                                else -> Color(0xFF8C8AA8)
                            },
                        ),
                )
                Text(
                    text = statusLine,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        ActionPill(label = if (darkMode) "日间" else "夜间", onClick = onToggleTheme)
        ActionPill(
            label = refreshLabel,
            onClick = onRefresh,
            enabled = !loading,
            emphasized = true,
        )
    }
}

@Composable
private fun ActionPill(
    label: String,
    onClick: () -> Unit,
    enabled: Boolean = true,
    emphasized: Boolean = false,
) {
    Surface(
        onClick = onClick,
        enabled = enabled,
        shape = RoundedCornerShape(50),
        color = if (emphasized) {
            MaterialTheme.colorScheme.primary.copy(alpha = 0.16f)
        } else {
            MaterialTheme.colorScheme.surfaceContainerLow
        },
        border = BorderStroke(
            1.dp,
            if (emphasized) MaterialTheme.colorScheme.primary.copy(alpha = 0.45f)
            else MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f),
        ),
    ) {
        Text(
            text = label,
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
            style = MaterialTheme.typography.labelLarge,
            fontWeight = FontWeight.SemiBold,
            color = if (enabled) {
                if (emphasized) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface
            } else {
                MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.5f)
            },
            maxLines = 1,
        )
    }
}

/** Keeps the AI functional architecture as the first / default view (hero) while preserving the rest. */
private fun orderDiagrams(diagrams: List<PlanarDiagram>): List<PlanarDiagram> {
    if (diagrams.size < 2) return diagrams
    val indexed = diagrams.withIndex()
    val hero = indexed.firstOrNull { (_, diagram) -> diagram is ArchitectureDiagram && diagram.envelope.title.contains("功能架构") }?.index
        ?: indexed.firstOrNull { (_, diagram) -> diagram is ArchitectureDiagram }?.index
        ?: return diagrams
    if (hero == 0) return diagrams
    return buildList {
        add(diagrams[hero])
        diagrams.forEachIndexed { index, item -> if (index != hero) add(item) }
    }
}

private fun mergeBackendWithBundle(
    remote: List<PlanarDiagram>,
    bundled: List<PlanarDiagram>,
): List<PlanarDiagram> {
    if (bundled.isEmpty()) return remote
    val remoteKeys = remote.mapTo(mutableSetOf()) { diagramIdentity(it) }
    return buildList {
        addAll(remote)
        bundled.filter { diagramIdentity(it) !in remoteKeys }.forEach(::add)
    }
}

private fun diagramIdentity(diagram: PlanarDiagram): String =
    "${diagram.envelope.diagramType}\u0000${diagram.envelope.title}"

@Composable
private fun DiagramRail(
    diagrams: List<PlanarDiagram>,
    selectedIndex: Int,
    onSelect: (Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    Surface(
        modifier = modifier.padding(end = 10.dp),
        shape = RoundedCornerShape(24.dp),
        color = MaterialTheme.colorScheme.surfaceContainerLow.copy(alpha = 0.94f),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.35f)),
    ) {
        Column(Modifier.fillMaxSize()) {
            Row(
                modifier = Modifier.fillMaxWidth().padding(start = 18.dp, end = 16.dp, top = 16.dp, bottom = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text(
                    "视图",
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Surface(
                    shape = RoundedCornerShape(50),
                    color = MaterialTheme.colorScheme.surfaceContainerHigh,
                ) {
                    Text(
                        text = "${diagrams.size}",
                        modifier = Modifier.padding(horizontal = 9.dp, vertical = 2.dp),
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(start = 8.dp, end = 8.dp, bottom = 12.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                itemsIndexed(diagrams) { index, diagram ->
                    val selected = index == selectedIndex
                    val accent = diagramAccent(diagram)
                    val container by animateColorAsState(
                        targetValue = if (selected) MaterialTheme.colorScheme.secondaryContainer else Color.Transparent,
                        animationSpec = tween(180),
                        label = "rail-container",
                    )
                    val labelColor by animateColorAsState(
                        targetValue = if (selected) MaterialTheme.colorScheme.onSecondaryContainer else MaterialTheme.colorScheme.onSurface,
                        animationSpec = tween(180),
                        label = "rail-label",
                    )
                    Surface(
                        modifier = Modifier.fillMaxWidth().clickable { onSelect(index) },
                        shape = RoundedCornerShape(14.dp),
                        color = container,
                    ) {
                        Row(
                            modifier = Modifier.padding(start = 10.dp, end = 10.dp, top = 9.dp, bottom = 9.dp),
                            horizontalArrangement = Arrangement.spacedBy(9.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Box(
                                Modifier
                                    .width(3.dp)
                                    .height(26.dp)
                                    .clip(RoundedCornerShape(2.dp))
                                    .background(if (selected) MaterialTheme.colorScheme.primary else Color.Transparent),
                            )
                            Box(Modifier.size(8.dp).clip(CircleShape).background(accent))
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                                Text(
                                    text = diagramLabel(diagram),
                                    style = MaterialTheme.typography.labelLarge,
                                    fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                                    color = labelColor,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    text = diagramKind(diagram),
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                            Text(
                                text = (index + 1).toString().padStart(2, '0'),
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = if (selected) FontWeight.Bold else FontWeight.Normal,
                                color = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun DiagramPanel(diagram: PlanarDiagram, modifier: Modifier = Modifier) {
    val shape = RoundedCornerShape(26.dp)
    Surface(
        modifier = modifier.padding(4.dp).shadow(16.dp, shape, clip = false),
        shape = shape,
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.35f)),
    ) {
        PlanarDiagramView(diagram, Modifier.fillMaxSize())
    }
}

private fun diagramLabel(diagram: PlanarDiagram): String = when (diagram) {
    is DependencyAtlasDiagram -> "Atlas 文件依赖环"
    is DependencyAtlas3DDiagram -> "3D 依赖点云树"
    is CelesketchDiagram -> "空间架构工作台 3D"
    is DependencyCycleDiagram -> "依赖环与 SCC"
    is ArchitectureDiagram -> "功能架构"
    is TreeDiagram -> "文件树"
    is SequenceDiagram -> "调用时序"
    is WorkflowDiagram -> "工作流"
    is DataflowDiagram -> "数据流"
    is LifecycleDiagram -> "生命周期"
    is ErdDiagram -> "ERD"
    is ClassDiagram -> "类图"
    is TimelineDiagram -> "时间轴"
    is WaterfallDiagram -> "性能瀑布"
    is OpaqueDiagram -> diagram.envelope.diagramType.ifBlank { "JSON" }
}

private fun diagramKind(diagram: PlanarDiagram): String = when (diagram) {
    is DependencyAtlasDiagram -> "2D · 环形文件依赖"
    is DependencyAtlas3DDiagram -> "3D · OpenGL 点云"
    is CelesketchDiagram -> "3D · 空间工作台"
    is DependencyCycleDiagram -> "2D · 模块依赖环"
    is ArchitectureDiagram -> "2D · 功能架构"
    is TreeDiagram -> "2D · 目录树"
    is SequenceDiagram -> "2D · 调用时序"
    is WorkflowDiagram -> "2D · 工作流"
    is DataflowDiagram -> "2D · 数据流"
    is LifecycleDiagram -> "2D · 生命周期"
    is ErdDiagram -> "2D · ERD"
    is ClassDiagram -> "2D · 类图"
    is TimelineDiagram -> "2D · 时间轴"
    is WaterfallDiagram -> "2D · 瀑布"
    is OpaqueDiagram -> "JSON · 原始数据"
}

private fun diagramAccent(diagram: PlanarDiagram): Color = when (diagram) {
    is DependencyAtlasDiagram, is DependencyAtlas3DDiagram, is CelesketchDiagram -> Color(0xFF4FC3DC)
    is DependencyCycleDiagram -> Color(0xFF8B7BFF)
    is ArchitectureDiagram -> Color(0xFFB18CFF)
    is TreeDiagram -> Color(0xFF4FD1A5)
    is SequenceDiagram -> Color(0xFFFF8FB1)
    is WorkflowDiagram, is DataflowDiagram, is LifecycleDiagram -> Color(0xFFF5B44C)
    else -> Color(0xFF7AA7FF)
}
