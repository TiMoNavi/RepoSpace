package com.example.codegraphandroid

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.core.view.WindowCompat
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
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
import androidx.compose.ui.graphics.Color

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
    var darkMode by rememberSaveable { mutableStateOf(false) }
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
                primary = Color(0xFFD0BCFF),
                onPrimary = Color(0xFF382E63),
                secondary = Color(0xFF9ED9E4),
                onSecondary = Color(0xFF00363D),
                background = Color(0xFF101018),
                surface = Color(0xFF171720),
                surfaceContainerLow = Color(0xFF1D1D28),
            )
        } else {
            lightColorScheme(
                primary = Color(0xFF51458A),
                onPrimary = Color.White,
                secondary = Color(0xFF396C78),
                background = Color(0xFFF7F7FB),
                surface = Color(0xFFF7F7FB),
            )
        },
        content = { content(darkMode) { darkMode = !darkMode } },
    )
}

@OptIn(ExperimentalMaterial3Api::class)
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
        if (diagrams.isEmpty()) diagrams = bundled
        backendStatus = "正在连接 Archify 数据接口…"
        val result = withContext(Dispatchers.IO) {
            runCatching { BackendDiagrams.load(cached = bundled) }
        }
        val active = diagrams.getOrNull(selectedIndex)?.let(::diagramIdentity)
        result.onSuccess { remote ->
            val merged = mergeBackendWithBundle(remote, bundled)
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
                diagrams = bundled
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

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Column(verticalArrangement = Arrangement.spacedBy(1.dp)) {
                        Text("代码图谱", fontWeight = FontWeight.Bold)
                        Text(
                            if (showingBackendData) backendStatus else "Android 平板 · Kotlin 原生可视化 · $backendStatus",
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                },
                actions = {
                    TextButton(onClick = onToggleTheme) {
                        Text(if (darkMode) "日间" else "夜间")
                    }
                    TextButton(onClick = { refreshBackend++ }, enabled = !backendStatus.startsWith("正在")) {
                        Text(when {
                            backendStatus.startsWith("正在") -> "加载中…"
                            showingBackendData -> "刷新"
                            else -> "重试后端"
                        })
                    }
                },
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
                    Row(Modifier.fillMaxSize().padding(horizontal = 12.dp, vertical = 10.dp)) {
                        DiagramRail(
                            diagrams = diagrams,
                            selectedIndex = selectedIndex,
                            onSelect = { selectedIndex = it },
                            modifier = Modifier.width(216.dp).fillMaxHeight(),
                        )
                        DiagramPanel(diagrams[visibleIndex], Modifier.weight(1f).fillMaxHeight())
                    }
                } else {
                    Column(Modifier.fillMaxSize()) {
                        Row(
                            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 10.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            diagrams.forEachIndexed { index, diagram ->
                                val selected = index == selectedIndex
                                Surface(
                                    modifier = Modifier.clickable { selectedIndex = index },
                                    shape = RoundedCornerShape(18.dp),
                                    color = if (selected) MaterialTheme.colorScheme.secondaryContainer else Color.Transparent,
                                ) {
                                    Text(
                                        diagramLabel(diagram),
                                        modifier = Modifier.padding(horizontal = 15.dp, vertical = 10.dp),
                                        style = MaterialTheme.typography.labelLarge,
                                        color = if (selected) MaterialTheme.colorScheme.onSecondaryContainer else MaterialTheme.colorScheme.onSurfaceVariant,
                                        maxLines = 1,
                                    )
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
        shape = RoundedCornerShape(22.dp),
        color = MaterialTheme.colorScheme.surfaceContainerLow,
    ) {
        Column(Modifier.fillMaxSize()) {
            Text(
                "图表类型",
                modifier = Modifier.padding(start = 18.dp, top = 18.dp, bottom = 10.dp),
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.SemiBold,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(start = 8.dp, end = 8.dp, bottom = 12.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                itemsIndexed(diagrams) { index, diagram ->
                    val selected = index == selectedIndex
                    Surface(
                        modifier = Modifier.fillMaxWidth().clickable { onSelect(index) },
                        shape = RoundedCornerShape(14.dp),
                        color = if (selected) MaterialTheme.colorScheme.secondaryContainer else Color.Transparent,
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 11.dp),
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = (index + 1).toString().padStart(2, '0'),
                                style = MaterialTheme.typography.labelMedium,
                                color = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            Text(
                                text = diagramLabel(diagram),
                                style = MaterialTheme.typography.labelLarge,
                                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                                color = if (selected) MaterialTheme.colorScheme.onSecondaryContainer else MaterialTheme.colorScheme.onSurface,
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

@Composable
private fun DiagramPanel(diagram: PlanarDiagram, modifier: Modifier = Modifier) {
    Surface(
        modifier = modifier.padding(4.dp),
        shape = RoundedCornerShape(24.dp),
        color = MaterialTheme.colorScheme.surface,
        tonalElevation = 2.dp,
    ) {
        PlanarDiagramView(diagram, Modifier.fillMaxSize())
    }
}

private fun diagramLabel(diagram: PlanarDiagram): String = when (diagram) {
    is DependencyAtlasDiagram -> "Atlas 文件依赖环"
    is DependencyAtlas3DDiagram -> "3D 依赖点云树"
    is CelesketchDiagram -> "空间架构工作台 3D"
    is com.example.codegraphandroid.visualization.GalaxyNebulaDiagram -> "星系星云图 3D"
    is DependencyCycleDiagram -> "依赖环与 SCC"
    is ArchitectureDiagram -> "架构图"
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
