package com.example.codegraphandroid.visualization

import android.content.Context
import android.opengl.GLSurfaceView
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlin.math.abs
import kotlin.math.roundToInt

@Composable
fun GalaxyNebulaView(diagram: GalaxyNebulaDiagram, modifier: Modifier = Modifier) {
    val owner = LocalLifecycleOwner.current
    val density = LocalDensity.current.density
    val darkMode = MaterialTheme.colorScheme.background.luminance() < 0.5f
    val cardColor = MaterialTheme.colorScheme.surface.copy(alpha = if (darkMode) 0.88f else 0.94f)

    var controller by remember(diagram.envelope.rawJson) { mutableStateOf<GalaxyNebulaController?>(null) }
    var hud by remember(diagram.envelope.rawJson) { mutableStateOf(GalaxyHudState()) }
    var labels by remember(diagram.envelope.rawJson) { mutableStateOf<List<GalaxyProjectedLabel>>(emptyList()) }
    var glView by remember(diagram.envelope.rawJson) { mutableStateOf<GalaxyGlSurfaceView?>(null) }
    var searchText by remember(diagram.envelope.rawJson) { mutableStateOf("") }
    var searchStatus by remember(diagram.envelope.rawJson) { mutableStateOf<String?>(null) }

    LaunchedEffect(diagram.envelope.rawJson) {
        val built = withContext(Dispatchers.Default) {
            val doc = GalaxyNebulaDecoder.decode(diagram.envelope.rawJson)
            val scene = GalaxyNebulaSceneBuilder.build(doc)
            GalaxyNebulaController(scene)
        }
        built.setHudListener { next -> hud = next }
        controller = built
        labels = emptyList()
        searchStatus = null
    }

    DisposableEffect(owner, glView) {
        val surface = glView ?: return@DisposableEffect onDispose { }
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_RESUME -> surface.onResume()
                Lifecycle.Event.ON_PAUSE -> surface.onPause()
                else -> Unit
            }
        }
        owner.lifecycle.addObserver(observer)
        onDispose {
            owner.lifecycle.removeObserver(observer)
            surface.onPause()
        }
    }

    Box(modifier.background(Color(0xFF080A13))) {
        val ctrl = controller
        if (ctrl == null) {
            Text(
                "正在构建 3D 球面星云、旋涡星系与引力场点云…",
                Modifier.align(Alignment.Center),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                fontSize = 13.sp,
            )
            return@Box
        }

        val scene = ctrl.scene

        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { ctx ->
                GalaxyGlSurfaceView(ctx, ctrl, density) { nextLabels ->
                    labels = nextLabels
                }.also { glView = it }
            },
            onRelease = { view ->
                view.onPause()
                if (glView === view) glView = null
            },
        )

        // Minimal, borderless 3D-projected floating typography (matching DependencyAtlasView)
        if (hud.showLabels && labels.isNotEmpty()) {
            Box(Modifier.fillMaxSize()) {
                labels.forEach { label ->
                    GalaxyFloatingLabel(
                        label = label,
                        onClick = {
                            glView?.postSceneAction {
                                when (label.kind) {
                                    'g' -> scene.clusters.getOrNull(label.targetIndex)?.let { ctrl.selectCluster(it) }
                                    's' -> scene.subClusters.getOrNull(label.targetIndex)?.let { ctrl.selectSub(it) }
                                    'y' -> scene.systems.getOrNull(label.targetIndex)?.let { ctrl.selectSystem(it) }
                                    'p' -> ctrl.activeSystem?.planets?.getOrNull(label.targetIndex)?.let { ctrl.selectPlanet(it) }
                                }
                            }
                        },
                    )
                }
            }
        }

        // Top-left Material 3 summary & navigation card
        Column(
            modifier = Modifier
                .align(Alignment.TopStart)
                .padding(12.dp)
                .widthIn(max = 520.dp),
            verticalArrangement = Arrangement.spacedBy(7.dp),
        ) {
            Surface(
                shape = RoundedCornerShape(15.dp),
                color = cardColor,
                tonalElevation = 4.dp,
            ) {
                Column(
                    Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Text(
                            scene.document.meta.title.ifBlank { "星系知识图谱 3D" },
                            color = MaterialTheme.colorScheme.onSurface,
                            fontWeight = FontWeight.SemiBold,
                            fontSize = 13.sp,
                        )
                        Text(
                            "${scene.clusters.size} 星系 · ${scene.subClusters.size} 星团 · ${scene.systems.size} 恒星 · ${scene.totalPointCount} 点元",
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            fontSize = 10.sp,
                        )
                    }

                    GalaxyBreadcrumbRow(
                        scene = scene,
                        hud = hud,
                        onReset = { glView?.postSceneAction { ctrl.selectGalaxy() } },
                        onSelectCluster = { idx ->
                            glView?.postSceneAction { scene.clusters.getOrNull(idx)?.let { ctrl.selectCluster(it) } }
                        },
                        onSelectSub = { idx ->
                            glView?.postSceneAction { scene.subClusters.getOrNull(idx)?.let { ctrl.selectSub(it) } }
                        },
                        onSelectSystem = { idx ->
                            glView?.postSceneAction { scene.systems.getOrNull(idx)?.let { ctrl.selectSystem(it) } }
                        },
                    )

                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Box(
                            modifier = Modifier
                                .width(188.dp)
                                .clip(RoundedCornerShape(10.dp))
                                .background(MaterialTheme.colorScheme.surfaceContainerHighest.copy(alpha = 0.72f))
                                .padding(horizontal = 10.dp, vertical = 6.dp),
                        ) {
                            if (searchText.isEmpty()) {
                                Text(
                                    "搜索星系 / 文件 / 函数…",
                                    color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.72f),
                                    fontSize = 11.sp,
                                )
                            }
                            BasicTextField(
                                value = searchText,
                                onValueChange = { searchText = it; searchStatus = null },
                                singleLine = true,
                                textStyle = TextStyle(color = MaterialTheme.colorScheme.onSurface, fontSize = 11.sp),
                                cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
                                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                                keyboardActions = KeyboardActions(
                                    onSearch = {
                                        glView?.postSceneAction {
                                            val ok = ctrl.runSearch(searchText)
                                            searchStatus = if (ok) null else "未找到 “$searchText”"
                                        }
                                    },
                                ),
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }
                        M3Pill("检索", active = hud.queryLabel.startsWith("检索")) {
                            glView?.postSceneAction {
                                val ok = ctrl.runSearch(searchText)
                                searchStatus = if (ok) null else "未找到 “$searchText”"
                            }
                        }
                        if (hud.queryLabel.isNotEmpty() || hud.level != GalaxyNavLevel.GALAXY) {
                            M3Pill("全景", active = false) {
                                searchText = ""
                                searchStatus = null
                                glView?.postSceneAction { ctrl.selectGalaxy() }
                            }
                        }
                        if (searchStatus != null) {
                            Text(searchStatus!!, color = MaterialTheme.colorScheme.error, fontSize = 10.sp)
                        }
                    }
                }
            }

            // Galaxy quick-focus chips (Material 3 tonal pills)
            Row(
                modifier = Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                scene.clusters.forEach { cluster ->
                    val isSelected = hud.activeClusterIndex == cluster.index && hud.queryLabel.isEmpty()
                    Surface(
                        onClick = {
                            glView?.postSceneAction {
                                if (ctrl.activeCluster === cluster && ctrl.level == GalaxyNavLevel.CLUSTER) {
                                    ctrl.selectGalaxy()
                                } else {
                                    ctrl.selectCluster(cluster)
                                }
                            }
                        },
                        shape = RoundedCornerShape(16.dp),
                        color = if (isSelected) MaterialTheme.colorScheme.secondaryContainer else cardColor,
                        tonalElevation = if (isSelected) 2.dp else 3.dp,
                    ) {
                        Row(
                            Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Box(
                                Modifier
                                    .size(7.dp)
                                    .clip(CircleShape)
                                    .background(Color(cluster.def.color.toComposeArgb())),
                            )
                            Text(
                                cluster.def.name,
                                color = if (isSelected) MaterialTheme.colorScheme.onSecondaryContainer else MaterialTheme.colorScheme.onSurface,
                                fontSize = 10.sp,
                                fontWeight = if (isSelected) FontWeight.SemiBold else FontWeight.Normal,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }
            }

            // Preset query chain chips
            if (scene.document.queryPresets.isNotEmpty()) {
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    scene.document.queryPresets.forEach { preset ->
                        val active = hud.queryLabel == preset.label
                        M3Pill(preset.label, active = active) {
                            glView?.postSceneAction {
                                if (ctrl.queryLabel == preset.label) ctrl.selectGalaxy()
                                else ctrl.runPreset(preset)
                            }
                        }
                    }
                }
            }
        }

        // Top-right compact controls pill (matches DependencyAtlasView)
        Surface(
            modifier = Modifier
                .align(Alignment.TopEnd)
                .padding(12.dp),
            shape = RoundedCornerShape(15.dp),
            color = cardColor,
            tonalElevation = 4.dp,
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(4.dp),
                modifier = Modifier.padding(start = 12.dp, end = 4.dp),
            ) {
                Text(
                    "拖动旋转 · 双指缩放 · 点按钻取",
                    fontSize = 10.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                TextButton(
                    onClick = {
                        glView?.postSceneAction {
                            ctrl.showLabels = !ctrl.showLabels
                            ctrl.recomputeTargets()
                        }
                    },
                ) {
                    Text(if (hud.showLabels) "隐藏标签" else "显示标签", fontSize = 11.sp)
                }
                if (hud.level != GalaxyNavLevel.GALAXY || hud.queryLabel.isNotEmpty()) {
                    TextButton(onClick = { glView?.postSceneAction { ctrl.stepUpLevel() } }) {
                        Text("上一层", fontSize = 11.sp)
                    }
                }
            }
        }

        // Bottom-right Material 3 Archify Inspector Drawer (L4 StarSystem / L5 Planet / Query chain)
        val activeSys = scene.systems.getOrNull(hud.activeSystemIndex)
        if (activeSys != null && (hud.level == GalaxyNavLevel.SYSTEM || hud.level == GalaxyNavLevel.PLANET || hud.querySystemIndices.isNotEmpty())) {
            GalaxyInspectorDrawer(
                scene = scene,
                system = activeSys,
                hud = hud,
                darkMode = darkMode,
                onSelectPlanet = { pIdx ->
                    glView?.postSceneAction {
                        activeSys.planets.getOrNull(pIdx)?.let { ctrl.selectPlanet(it) }
                    }
                },
                onSelectSystem = { sIdx ->
                    glView?.postSceneAction {
                        scene.systems.getOrNull(sIdx)?.let { ctrl.selectSystem(it) }
                    }
                },
                onStepUp = { glView?.postSceneAction { ctrl.stepUpLevel() } },
                onClose = { glView?.postSceneAction { ctrl.selectGalaxy() } },
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .padding(14.dp)
                    .width(280.dp)
                    .fillMaxHeight(0.72f),
            )
        }

        // Bottom-left subtle status note
        if (scene.redViolations.isNotEmpty()) {
            Surface(
                modifier = Modifier
                    .align(Alignment.BottomStart)
                    .padding(14.dp),
                shape = RoundedCornerShape(14.dp),
                color = cardColor,
                tonalElevation = 3.dp,
            ) {
                Row(
                    Modifier.padding(horizontal = 11.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Box(Modifier.size(7.dp).clip(CircleShape).background(Color(0xFFEF4444)))
                    Text(
                        "红色循环越权依赖 ${scene.redViolations.size} 处",
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        fontSize = 10.sp,
                    )
                }
            }
        }
    }
}

@Composable
private fun GalaxyFloatingLabel(
    label: GalaxyProjectedLabel,
    onClick: () -> Unit,
) {
    Row(
        modifier = Modifier
            .offset {
                IntOffset(
                    x = (label.screenX - 44f).roundToInt(),
                    y = (label.screenY - 18f).roundToInt(),
                )
            }
            .clip(RoundedCornerShape(8.dp))
            .background(if (label.isActive) Color(0xCC1E2235) else Color(0x55080A13))
            .clickable(onClick = onClick)
            .padding(horizontal = 7.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        Box(
            Modifier
                .size(6.dp)
                .clip(CircleShape)
                .background(Color(label.colorArgb)),
        )
        Column {
            Text(
                label.text,
                style = TextStyle(
                    color = if (label.isActive || label.kind == 'g') Color.White else Color(0xFFE6E8F2),
                    fontSize = 11.sp,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = if (label.kind == 'g' || label.isActive) FontWeight.SemiBold else FontWeight.Medium,
                    shadow = Shadow(color = Color(0xDD000000), offset = Offset(0f, 1f), blurRadius = 4f),
                ),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (label.subText.isNotBlank() && label.kind == 'g') {
                Text(
                    label.subText,
                    style = TextStyle(
                        color = Color(0xB8CBD5E1),
                        fontSize = 9.sp,
                        shadow = Shadow(color = Color(0xDD000000), offset = Offset(0f, 1f), blurRadius = 3f),
                    ),
                    maxLines = 1,
                )
            }
        }
    }
}

@Composable
private fun GalaxyBreadcrumbRow(
    scene: GalaxyNebulaScene,
    hud: GalaxyHudState,
    onReset: () -> Unit,
    onSelectCluster: (Int) -> Unit,
    onSelectSub: (Int) -> Unit,
    onSelectSystem: (Int) -> Unit,
) {
    Row(
        modifier = Modifier.horizontalScroll(rememberScrollState()),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        BreadcrumbItem("L1 全景", active = hud.level == GalaxyNavLevel.GALAXY && hud.queryLabel.isEmpty(), onClick = onReset)
        if (hud.queryLabel.isNotEmpty()) {
            Text("›", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 10.sp)
            BreadcrumbItem(hud.queryLabel, active = true, onClick = {})
        } else {
            val cluster = scene.clusters.getOrNull(hud.activeClusterIndex)
            if (cluster != null) {
                Text("›", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 10.sp)
                BreadcrumbItem(
                    "L2 ${cluster.def.name}",
                    active = hud.level == GalaxyNavLevel.CLUSTER,
                    onClick = { onSelectCluster(cluster.index) },
                )
            }
            val sub = scene.subClusters.getOrNull(hud.activeSubIndex)
            if (sub != null) {
                Text("›", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 10.sp)
                BreadcrumbItem(
                    "L3 ${sub.def.name}",
                    active = hud.level == GalaxyNavLevel.SUB,
                    onClick = { onSelectSub(sub.index) },
                )
            }
            val sys = scene.systems.getOrNull(hud.activeSystemIndex)
            if (sys != null) {
                Text("›", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 10.sp)
                BreadcrumbItem(
                    "L4 ${sys.def.name}",
                    active = hud.level == GalaxyNavLevel.SYSTEM,
                    onClick = { onSelectSystem(sys.index) },
                )
                val planet = sys.planets.getOrNull(hud.activePlanetIndex)
                if (planet != null) {
                    Text("›", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 10.sp)
                    BreadcrumbItem("L5 ${planet.name}", active = true, onClick = {})
                }
            }
        }
    }
}

@Composable
private fun BreadcrumbItem(text: String, active: Boolean, onClick: () -> Unit) {
    Text(
        text = text,
        color = if (active) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
        fontSize = 10.sp,
        fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
        modifier = Modifier
            .clip(RoundedCornerShape(6.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 4.dp, vertical = 2.dp),
    )
}

@Composable
private fun M3Pill(text: String, active: Boolean, onClick: () -> Unit) {
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(14.dp),
        color = if (active) MaterialTheme.colorScheme.secondaryContainer else MaterialTheme.colorScheme.surface.copy(alpha = 0.88f),
        tonalElevation = if (active) 2.dp else 3.dp,
    ) {
        Text(
            text,
            Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
            color = if (active) MaterialTheme.colorScheme.onSecondaryContainer else MaterialTheme.colorScheme.onSurface,
            fontSize = 10.sp,
            fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
            maxLines = 1,
        )
    }
}

@Composable
private fun GalaxyInspectorDrawer(
    scene: GalaxyNebulaScene,
    system: SystemRuntime,
    hud: GalaxyHudState,
    darkMode: Boolean,
    onSelectPlanet: (Int) -> Unit,
    onSelectSystem: (Int) -> Unit,
    onStepUp: () -> Unit,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(18.dp),
        color = MaterialTheme.colorScheme.surface.copy(alpha = if (darkMode) 0.92f else 0.96f),
        tonalElevation = 6.dp,
    ) {
        Column(
            modifier = Modifier
                .padding(14.dp)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(9.dp),
        ) {
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(7.dp),
                    modifier = Modifier.weight(1f),
                ) {
                    Box(
                        Modifier
                            .size(9.dp)
                            .clip(CircleShape)
                            .background(Color(system.cluster.def.color.toComposeArgb())),
                    )
                    Text(
                        system.def.name,
                        color = MaterialTheme.colorScheme.onSurface,
                        fontWeight = FontWeight.Bold,
                        fontSize = 13.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                TextButton(onClick = onClose) { Text("关闭", fontSize = 11.sp) }
            }

            Text(
                "${system.cluster.def.name} / ${system.subCluster.def.name}",
                color = MaterialTheme.colorScheme.primary,
                fontSize = 10.sp,
                fontWeight = FontWeight.Medium,
            )

            if (system.def.starPath.isNotBlank()) {
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = MaterialTheme.colorScheme.surfaceContainerLow,
                ) {
                    Text(
                        system.def.starPath,
                        Modifier.padding(horizontal = 9.dp, vertical = 7.dp),
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        fontSize = 10.sp,
                        fontFamily = FontFamily.Monospace,
                    )
                }
            }

            if (system.def.skills.isNotEmpty()) {
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    system.def.skills.forEach { skill ->
                        Surface(
                            shape = RoundedCornerShape(8.dp),
                            color = MaterialTheme.colorScheme.surfaceContainerHighest,
                        ) {
                            Text(
                                skill,
                                Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                fontSize = 10.sp,
                            )
                        }
                    }
                }
            }

            if (system.planets.isNotEmpty()) {
                Text(
                    "行星 / 核心符号 (${system.planets.size})",
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.SemiBold,
                )
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    system.planets.forEach { planet ->
                        val activeP = hud.activePlanetIndex == planet.index && hud.level == GalaxyNavLevel.PLANET
                        Surface(
                            onClick = { onSelectPlanet(planet.index) },
                            shape = RoundedCornerShape(10.dp),
                            color = if (activeP) MaterialTheme.colorScheme.secondaryContainer else MaterialTheme.colorScheme.surfaceContainerLow,
                        ) {
                            Row(
                                Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 10.dp, vertical = 7.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(7.dp),
                            ) {
                                Box(
                                    Modifier
                                        .size(8.dp)
                                        .clip(CircleShape)
                                        .background(Color(planet.color.toComposeArgb())),
                                )
                                Text(
                                    planet.name,
                                    color = if (activeP) MaterialTheme.colorScheme.onSecondaryContainer else MaterialTheme.colorScheme.onSurface,
                                    fontSize = 11.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.weight(1f),
                                )
                                Text(
                                    if (activeP) "L5" else "聚焦 ›",
                                    color = MaterialTheme.colorScheme.primary,
                                    fontSize = 9.sp,
                                )
                            }
                        }
                    }
                }
            }

            if (hud.querySystemIndices.size > 1) {
                Text(
                    "链路节点 (${hud.querySystemIndices.size})",
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.SemiBold,
                )
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    hud.querySystemIndices.forEachIndexed { i, idx ->
                        val item = scene.systems.getOrNull(idx) ?: return@forEachIndexed
                        val isCur = idx == system.index
                        Surface(
                            onClick = { onSelectSystem(idx) },
                            shape = RoundedCornerShape(9.dp),
                            color = if (isCur) MaterialTheme.colorScheme.secondaryContainer else MaterialTheme.colorScheme.surfaceContainerLow,
                        ) {
                            Text(
                                "${i + 1}. ${item.def.name}",
                                Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 9.dp, vertical = 6.dp),
                                color = if (isCur) MaterialTheme.colorScheme.onSecondaryContainer else MaterialTheme.colorScheme.onSurface,
                                fontSize = 10.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }
            }

            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                M3Pill("↑ 上一层", active = false, onClick = onStepUp)
                M3Pill("恢复全景", active = false, onClick = onClose)
            }
        }
    }
}

private class GalaxyGlSurfaceView(
    context: Context,
    private val controller: GalaxyNebulaController,
    density: Float,
    onLabelsUpdated: (List<GalaxyProjectedLabel>) -> Unit,
) : GLSurfaceView(context) {

    private val renderer = GalaxyNebulaRenderer(controller, density) { list ->
        post { onLabelsUpdated(list) }
    }

    private val scaleDetector = ScaleGestureDetector(
        context,
        object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
            override fun onScale(detector: ScaleGestureDetector): Boolean {
                val f = detector.scaleFactor
                renderer.postAction { controller.zoomByFactor(f) }
                return true
            }
        },
    )

    private var downX = 0f
    private var downY = 0f
    private var lastX = 0f
    private var lastY = 0f
    private var moved = false

    init {
        setEGLContextClientVersion(3)
        preserveEGLContextOnPause = true
        setRenderer(renderer)
        renderMode = RENDERMODE_CONTINUOUSLY
    }

    fun postSceneAction(action: () -> Unit) {
        renderer.postAction(action)
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        scaleDetector.onTouchEvent(event)
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                downX = event.x
                downY = event.y
                lastX = downX
                lastY = downY
                moved = false
            }
            MotionEvent.ACTION_POINTER_DOWN -> moved = true
            MotionEvent.ACTION_MOVE -> {
                if (event.pointerCount == 1 && !scaleDetector.isInProgress) {
                    val dx = event.x - lastX
                    val dy = event.y - lastY
                    if (abs(event.x - downX) + abs(event.y - downY) > 10f) moved = true
                    renderer.postAction { controller.rotateBy(dx, dy) }
                }
                lastX = event.x
                lastY = event.y
            }
            MotionEvent.ACTION_UP -> {
                if (!moved && !scaleDetector.isInProgress) {
                    val tx = event.x
                    val ty = event.y
                    renderer.postAction { renderer.handleTap(tx, ty) }
                }
                performClick()
            }
        }
        return true
    }

    override fun performClick(): Boolean {
        super.performClick()
        return true
    }
}
