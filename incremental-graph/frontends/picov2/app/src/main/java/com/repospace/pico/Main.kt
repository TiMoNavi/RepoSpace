package com.repospace.pico

import android.util.Log
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.example.codegraphvolumetric.p4c71ae29.NIGHT_STAGE_ID
import com.example.codegraphvolumetric.p4c71ae29.content.HomeVolume
import com.pico.spatial.core.ecs.ModelEntity
import com.pico.spatial.core.ecs.TransformComponent
import com.pico.spatial.core.ecs.resource.BlendingMode
import com.pico.spatial.core.ecs.resource.MaterialCullingMode
import com.pico.spatial.core.ecs.resource.MeshResource
import com.pico.spatial.core.ecs.resource.UnlitMaterial
import com.pico.spatial.core.math.Color4
import com.pico.spatial.core.math.Vector3
import com.pico.spatial.ui.design.PicoTheme
import com.pico.spatial.ui.foundation.content.SpatialView
import com.pico.spatial.ui.foundation.dsl.Brightness
import com.pico.spatial.ui.foundation.dsl.DefaultWindowContainer
import com.pico.spatial.ui.foundation.dsl.Form
import com.pico.spatial.ui.foundation.dsl.SpatialAppScope
import com.pico.spatial.ui.foundation.dsl.Stage
import com.pico.spatial.ui.foundation.dsl.WindowContainer
import com.pico.spatial.ui.foundation.dsl.WindowContainerSize
import com.pico.spatial.ui.foundation.dsl.WorldScale
import com.pico.spatial.ui.platform.containers.LocalSpatialNavigator
import com.pico.spatial.ui.platform.resize.ContainerResizeType

/** Legacy constant kept for external references; matches the first 3D volumetric window in ALL_DIAGRAM_WINDOWS. */
const val TREE_WINDOW_ID = "repospace_tree3d"

private val ENTRY_WIDTH = 1600.dp
private val ENTRY_HEIGHT = 900.dp
private val PLANAR_WIDTH = 1280.dp
private val PLANAR_HEIGHT = 820.dp
private val VOLUMETRIC_SIZE = 1600.dp

private val CORE_SUITE_WINDOW_IDS = listOf(
    "win_architecture",
    "win_tree",
    TREE_WINDOW_ID,
)

fun mainApp(scope: SpatialAppScope) =
    with(scope) {
        // Entry window: adapted from official PICO WelcomeSpace HomePage with custom poster & N-window launcher.
        DefaultWindowContainer {
            PicoTheme {
                val context = LocalContext.current
                val navigator = LocalSpatialNavigator.current
                LaunchedEffect(context) { DiagramCatalogStore.ensureStarted(context) }

                Box(Modifier.windowConstraints(width = ENTRY_WIDTH, height = ENTRY_HEIGHT)) {
                    WelcomeHomePage(
                        onOpenWindow = { spec ->
                            val targetId = if (spec.workbenchView != null) {
                                // Enforce at most 1 active 3D volumetric window at a time by swapping the single 3D slot.
                                DiagramCatalogStore.select3DView(spec.workbenchView)
                                TREE_WINDOW_ID
                            } else {
                                spec.id
                            }
                            runCatching { navigator.openWindowContainer(targetId) }
                                .onFailure { Log.w("RepoSpace", "open $targetId failed", it) }
                        },
                        onOpenCoreSuite = {
                            DiagramCatalogStore.select3DView(com.example.codegraphvolumetric.p4c71ae29.content.WorkbenchView.Dependency)
                            CORE_SUITE_WINDOW_IDS.forEach { windowId ->
                                runCatching { navigator.openWindowContainer(windowId) }
                                    .onFailure { Log.w("RepoSpace", "open $windowId failed", it) }
                            }
                        },
                    )
                }
            }
        }

        // Single exclusive 3D Volumetric window: opening another 3D view automatically disposes and replaces the previous one.
        WindowContainer(
            id = TREE_WINDOW_ID,
            resizeType = ContainerResizeType.ContentSize,
            defaultSize = WindowContainerSize(
                width = VOLUMETRIC_SIZE,
                height = VOLUMETRIC_SIZE,
                depth = VOLUMETRIC_SIZE,
            ),
            form = Form.Volumetric,
            worldScale = WorldScale.Fixed,
            enableMaterialBackground = false,
        ) {
            PicoTheme {
                val active3DView by DiagramCatalogStore.active3DView.collectAsState()
                Box(
                    Modifier.windowConstraints(
                        width = VOLUMETRIC_SIZE,
                        height = VOLUMETRIC_SIZE,
                        depth = VOLUMETRIC_SIZE,
                    ),
                ) {
                    key(active3DView) {
                        HomeVolume(selectedView = active3DView)
                    }
                }
            }
        }

        // Register N independent Planar 2D spatial windows — one per diagram type (12 Planar 2D).
        ALL_DIAGRAM_WINDOWS.filterNot { it.isVolumetric }.forEach { spec ->
            WindowContainer(
                id = spec.id,
                resizeType = ContainerResizeType.ContentMinSize,
                defaultSize = WindowContainerSize(
                    width = PLANAR_WIDTH,
                    height = PLANAR_HEIGHT,
                ),
                form = Form.Planar,
                worldScale = WorldScale.Dynamic,
                enableMaterialBackground = false,
            ) {
                PicoTheme {
                    Box(
                        Modifier.windowConstraints(
                            width = PLANAR_WIDTH,
                            height = PLANAR_HEIGHT,
                        ),
                    ) {
                        DiagramWindowContent(spec = spec)
                    }
                }
            }
        }

        // Optional Mixed-MR dimming stage toggled from the entry window.
        Stage(id = NIGHT_STAGE_ID, brightness = Brightness.Dark) {
            SpatialView(
                modifier = Modifier.fillMaxSize(),
                initial = { content, _ ->
                    val material = UnlitMaterial.create(BlendingMode.TRANSPARENT).apply {
                        setCullingMode(MaterialCullingMode.FRONT)
                        setBaseColor(Color4(0.012f, 0.020f, 0.048f, 1f))
                        setOpacity(0.68f)
                        setDepthWrite(false)
                        setApplyToneMapping(false)
                    }
                    val dome = ModelEntity(MeshResource.createSphere(8.0f), material).apply {
                        setName("night_dim_360_environment_dome")
                        components[TransformComponent::class.java]?.setPosition(Vector3(0f, 1.35f, 0f))
                    }
                    content.addEntity(dome)
                },
            )
        }
    }
