package com.example.codegraphvolumetric.p4c71ae29

import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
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

private const val HOME_CONTAINER_ID = "CodeGraphHome"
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
                DiagramSurface("file-tree.json", Modifier.fillMaxSize())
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
                DiagramSurface("local-sequence.json", Modifier.fillMaxSize())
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
        navigator.openWindowContainer(WORKBENCH_CONTAINER_ID)
    }
}

@Composable
private fun DiagramSurface(assetName: String, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val diagram: PlanarDiagram? = androidx.compose.runtime.remember(context, assetName) {
        runCatching {
            val raw = context.assets.open("diagrams/$assetName")
                .bufferedReader(Charsets.UTF_8)
                .use { it.readText() }
            DiagramJsonDecoder.decode(raw)
        }.getOrNull()
    }
    if (diagram != null) {
        PlanarDiagramView(diagram, modifier)
    }
}
