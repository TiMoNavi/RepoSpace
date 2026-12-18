package com.example.codegraphvolumetric.p4c71ae29

import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.example.codegraphvolumetric.p4c71ae29.connection.PicoDiagramRepository
import com.example.codegraphvolumetric.p4c71ae29.content.HomeVolume
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.DiagramJsonDecoder
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.PlanarDiagramView
import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.PlanarDiagram
import com.pico.spatial.ui.design.PicoTheme
import com.pico.spatial.ui.foundation.dsl.DefaultWindowContainer
import com.pico.spatial.ui.foundation.dsl.Form
import com.pico.spatial.ui.foundation.dsl.Placement
import com.pico.spatial.ui.foundation.dsl.SpatialAppScope
import com.pico.spatial.ui.foundation.dsl.WindowContainer
import com.pico.spatial.ui.foundation.dsl.WindowContainerSize
import com.pico.spatial.ui.foundation.dsl.WorldScale
import com.pico.spatial.ui.platform.containers.LocalSpatialNavigator
import com.pico.spatial.ui.platform.resize.ContainerResizeType

// Must match `pico.spatial.windowcontainer.id` declared for LaunchActivity in AndroidManifest.xml:
// ContainerProxy.id is the manifest/DSL container name, not an arbitrary tag.
private const val HOME_CONTAINER_ID = "CodeGraphVolume"
private const val FILE_TREE_CONTAINER_ID = "CodeGraphFileTree"
private const val SEQUENCE_CONTAINER_ID = "CodeGraphSequence"
private const val WORKBENCH_CONTAINER_ID = "CodeGraphWorkbench"

private val SIDE_WINDOW_SIZE = WindowContainerSize(width = 560.dp, height = 420.dp)
private val WORKBENCH_SIZE = WindowContainerSize(width = 1000.dp, height = 820.dp, depth = 1000.dp)

fun mainApp(scope: SpatialAppScope) =
    with(scope) {
        // Main 2D overview, with the other diagram windows arranged around it.
        DefaultWindowContainer {
            PicoTheme {
                DiagramSurface(
                    diagramId = "functional-architecture",
                    assetName = "functional-architecture.json",
                    modifier = Modifier.fillMaxSize(),
                )
                OpenWorkspaceWindows()
            }
        }

        WindowContainer(
            id = FILE_TREE_CONTAINER_ID,
            form = Form.Planar,
            defaultSize = SIDE_WINDOW_SIZE,
            worldScale = WorldScale.Fixed,
            placement = {
                containers.firstOrNull { it.id == HOME_CONTAINER_ID }
                    ?.let { Placement.left(it, offset = 20.dp) }
                    ?: Placement.none()
            },
        ) {
            PicoTheme {
                DiagramSurface("file-tree", "file-tree.json", Modifier.fillMaxSize())
            }
        }

        WindowContainer(
            id = SEQUENCE_CONTAINER_ID,
            form = Form.Planar,
            defaultSize = SIDE_WINDOW_SIZE,
            worldScale = WorldScale.Fixed,
            placement = {
                containers.firstOrNull { it.id == HOME_CONTAINER_ID }
                    ?.let { Placement.right(it, offset = 20.dp) }
                    ?: Placement.none()
            },
        ) {
            PicoTheme {
                DiagramSurface("local-sequence", "local-sequence.json", Modifier.fillMaxSize())
            }
        }

        // Existing 3D workbench becomes a dedicated volume with its own tabletop scene.
        WindowContainer(
            id = WORKBENCH_CONTAINER_ID,
            form = Form.Volumetric,
            defaultSize = WORKBENCH_SIZE,
            resizeType = ContainerResizeType.ContentSize,
            worldScale = WorldScale.Fixed,
            enableMaterialBackground = false,
            placement = {
                containers.firstOrNull { it.id == HOME_CONTAINER_ID }
                    ?.let { Placement.bottom(it, offset = 32.dp) }
                    ?: Placement.none()
            },
        ) {
            PicoTheme {
                HomeVolume()
            }
        }
    }

@Composable
private fun OpenWorkspaceWindows() {
    val navigator = LocalSpatialNavigator.current
    LaunchedEffect(navigator) {
        navigator.openWindowContainer(FILE_TREE_CONTAINER_ID)
        navigator.openWindowContainer(SEQUENCE_CONTAINER_ID)
        // Opening the volumetric workbench makes PICO OS fade the planar windows (observed on the
        // 6.3.1 emulator), so it opens on demand from the "3D 工作台" button in the main header.
    }
}

@Composable
private fun DiagramSurface(diagramId: String, assetName: String, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    fun readBundled(): String = runCatching {
        context.assets.open("diagrams/$assetName")
            .bufferedReader(Charsets.UTF_8)
            .use { it.readText() }
    }.getOrDefault("")
    var raw by remember(context, assetName) { mutableStateOf(readBundled()) }
    // Live sync: pick up the 4173 backend when reachable, keep the bundled asset otherwise.
    LaunchedEffect(diagramId) {
        while (true) {
            runCatching { PicoDiagramRepository.tryFetchLiveDiagram(diagramId) }.getOrNull()?.let { live ->
                if (live.rawJson.isNotBlank() && live.rawJson != raw) raw = live.rawJson
            }
            kotlinx.coroutines.delay(6000)
        }
    }
    val diagram: PlanarDiagram? = remember(raw) {
        if (raw.isBlank()) null else runCatching { DiagramJsonDecoder.decode(raw) }.getOrNull()
    }
    if (diagram != null) {
        PlanarDiagramView(diagram, modifier)
    }
}
