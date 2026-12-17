/*
 * Native Spatial SDK code graph preview.
 *
 * Visual sample only. No repository scanning, indexing, listeners, MCP calls,
 * WebView, HTML, JavaScript, or Three.js are used here.
 */
package com.pico.spatial.sample.welcomespace.ui.codegraph

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.pico.spatial.core.ecs.Entity
import com.pico.spatial.core.ecs.ModelEntity
import com.pico.spatial.core.ecs.TransformComponent
import com.pico.spatial.core.ecs.resource.BlendingMode
import com.pico.spatial.core.ecs.resource.MeshResource
import com.pico.spatial.core.ecs.resource.PhysicallyBasedMaterial
import com.pico.spatial.core.ecs.resource.UnlitMaterial
import com.pico.spatial.core.math.Color4
import com.pico.spatial.core.math.Quat
import com.pico.spatial.core.math.Vector3
import com.pico.spatial.sample.welcomespace.ui.common.toRotation3D
import com.pico.spatial.ui.design.Button
import com.pico.spatial.ui.design.ButtonDefaults
import com.pico.spatial.ui.design.Chip
import com.pico.spatial.ui.design.PicoTheme.colorScheme
import com.pico.spatial.ui.design.PicoTheme.typography
import com.pico.spatial.ui.design.Text
import com.pico.spatial.ui.design.TitleAlignment
import com.pico.spatial.ui.design.TitleBar
import com.pico.spatial.ui.foundation.content.SpatialView
import com.pico.spatial.ui.foundation.effect3d.rotate3D
import com.pico.spatial.ui.foundation.gesture.detectSpatialDragGesture
import com.pico.spatial.ui.foundation.gesture.detectSpatialScaleGesture
import com.pico.spatial.ui.geometry.Offset3D

@Composable
fun CodeGraphPage(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    var dragAmount by remember { mutableStateOf(Offset3D.Zero) }
    var graphScale by remember { mutableFloatStateOf(1f) }
    var graphScene by remember { mutableStateOf<GraphScene?>(null) }
    val currentGraphScene = rememberUpdatedState(graphScene)

    DisposableEffect(Unit) { onDispose { currentGraphScene.value?.dispose() } }

    Column(
        modifier = modifier.fillMaxSize(),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        GraphHeader(
            onReset = {
                dragAmount = Offset3D.Zero
                graphScale = 1f
            }
        )
        Box(
            modifier =
                Modifier.fillMaxWidth()
                    .weight(1f)
                    .padding(start = 32.dp, end = 32.dp, bottom = 32.dp)
                    .clip(RoundedCornerShape(24.dp))
                    .semantics { contentDescription = "native_3d_code_graph" }
        ) {
            SpatialView(
                modifier =
                    Modifier.fillMaxSize()
                        .pointerInput(context) {
                            detectSpatialDragGesture(
                                context = context,
                                onDrag = { dragAmount += it.dragAmount },
                            )
                        }
                        .pointerInput(context) {
                            detectSpatialScaleGesture(
                                context = context,
                                onScale = {
                                    graphScale = (graphScale * it.scaleValue).coerceIn(0.7f, 1.6f)
                                },
                            )
                        }
                        .rotate3D { dragAmount.toRotation3D(GRAPH_ROTATION_SENSITIVITY) },
                initial = { content, attachments ->
                    val scene = createGraphScene()
                    graphScene = scene
                    scene.root.components
                        .get<TransformComponent>()
                        ?.setScaleVector(Vector3(graphScale))
                    content.addEntity(scene.root)
                    scene.labels.forEach { label ->
                        attachments.entity(label.id)?.apply {
                            components
                                .get<TransformComponent>()
                                ?.setPosition(label.point.toVector3().plus(Vector3(0f, 0.12f, 0f)))
                            content.addEntity(this)
                        }
                    }
                },
                update = { _, _ ->
                    graphScene
                        ?.root
                        ?.components
                        ?.get<TransformComponent>()
                        ?.setScaleVector(Vector3(graphScale))
                },
                attachments = {
                    GRAPH_NODES.forEach { node ->
                        AttachmentPanel(id = node.id) {
                            GraphNodeLabel(text = node.label, isRoot = node.id == "app")
                        }
                    }
                },
            )
            GraphLegend(modifier = Modifier.align(Alignment.BottomStart).padding(18.dp))
            Chip(
                label = { Text("拖动旋转 · 捏合缩放", style = typography.labelMedium) },
                onClick = null,
                modifier = Modifier.align(Alignment.BottomEnd).padding(18.dp),
            )
        }
    }
}

@Composable
private fun GraphHeader(onReset: () -> Unit) {
    TitleBar(
        modifier = Modifier.fillMaxWidth(),
        titleAlignment = TitleAlignment.CenterInBar,
        title = {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(text = "代码图", fontWeight = FontWeight.Bold)
                Text(
                    text = "空间依赖树 · 模块枝干与文件节点",
                    style = typography.bodyMedium,
                    color = colorScheme.labelSecondary,
                )
            }
        },
        trailingActions = {
            Button(
                modifier = Modifier.semantics { contentDescription = "reset_code_graph_view" },
                size = ButtonDefaults.Regular,
                onClick = onReset,
            ) {
                Text(text = "重置视角")
            }
        },
    )
}

@Composable
private fun GraphNodeLabel(text: String, isRoot: Boolean) {
    Chip(
        label = {
            Text(
                text = text,
                style = if (isRoot) typography.labelLarge else typography.labelMedium,
                fontWeight = if (isRoot) FontWeight.Bold else FontWeight.Medium,
            )
        },
        onClick = null,
    )
}

@Composable
private fun GraphLegend(modifier: Modifier = Modifier) {
    Row(
        modifier = modifier,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        LegendItem("应用", ROOT_COLOR)
        LegendItem("界面", UI_COLOR)
        LegendItem("数据", DATA_COLOR)
        LegendItem("渲染", RENDER_COLOR)
    }
}

@Composable
private fun LegendItem(label: String, color: Color) {
    Chip(
        label = {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Box(modifier = Modifier.size(7.dp).clip(CircleShape).background(color))
                Text(text = label, style = typography.labelMedium)
            }
        },
        onClick = null,
    )
}

private data class GraphPoint(val x: Float, val y: Float, val z: Float)

private data class GraphNode(
    val id: String,
    val label: String,
    val point: GraphPoint,
    val color: Color4,
    val kind: GraphNodeKind,
    val radius: Float = NODE_RADIUS,
)

private enum class GraphNodeKind {
    MODULE,
    FILE,
}

private data class GraphEdge(val from: String, val to: String)

private class GraphScene(
    val root: Entity,
    val labels: List<GraphNode>,
    private val entities: List<Entity>,
    private val meshes: List<MeshResource>,
    private val unlitMaterials: List<UnlitMaterial>,
    private val nodeMaterials: List<PhysicallyBasedMaterial>,
) {
    fun dispose() {
        root.removeFromParent()
        entities.forEach { entity ->
            entity.removeFromParent()
            if (entity.valid) entity.destroy()
        }
        meshes.forEach { if (it.valid) it.close() }
        unlitMaterials.forEach { if (it.valid) it.close() }
        nodeMaterials.forEach { if (it.valid) it.close() }
        if (root.valid) root.destroy()
    }
}

private fun createGraphScene(): GraphScene {
    val root = Entity()
    root.components.set(TransformComponent())
    val nodes = GRAPH_NODES
    val edges =
        listOf(
            GraphEdge("app", "ui"),
            GraphEdge("app", "data"),
            GraphEdge("app", "render"),
            GraphEdge("ui", "home"),
            GraphEdge("ui", "graph"),
            GraphEdge("data", "model"),
            GraphEdge("data", "repo"),
            GraphEdge("render", "canvas"),
            GraphEdge("render", "spatial"),
        )
    val byId = nodes.associateBy { it.id }
    val entities = mutableListOf<Entity>()
    val meshes = mutableListOf<MeshResource>()
    val unlitMaterials = mutableListOf<UnlitMaterial>()
    val nodeMaterials = mutableListOf<PhysicallyBasedMaterial>()

    val sphereMeshes = mutableMapOf<Float, MeshResource>()
    val pbrMaterialsByColor = mutableMapOf<Color4, PhysicallyBasedMaterial>()
    val particleMaterialsByColor = mutableMapOf<Color4, UnlitMaterial>()

    fun pbrMaterial(color: Color4) =
        pbrMaterialsByColor.getOrPut(color) {
            PhysicallyBasedMaterial.create(BlendingMode.OPAQUE).apply {
                setBaseColor(color)
                setEmissiveColor(color)
                setRoughness(0.38f)
            }
        }

    fun particleMaterial(color: Color4) =
        particleMaterialsByColor.getOrPut(color) {
            UnlitMaterial.create(BlendingMode.ADD).apply {
                setBaseColor(color)
                setOpacity(0.42f)
            }
        }

    nodes.forEach { node ->
        val mesh = sphereMeshes.getOrPut(node.radius) { MeshResource.createSphere(node.radius) }
        val material = pbrMaterial(node.color)
        val entity = ModelEntity(mesh, material)
        entity.components.set(TransformComponent().setPosition(node.point.toVector3()))
        root.addChild(entity)
        entities += entity

        if (node.kind == GraphNodeKind.MODULE) {
            val sparkleColor = node.color
            val particleMaterial = particleMaterial(sparkleColor)
            val particleCount = if (node.id == "app") TRUNK_PARTICLE_COUNT else CROWN_PARTICLE_COUNT
            val random = kotlin.random.Random(node.id.hashCode())
            repeat(particleCount) { index ->
                val radius = PARTICLE_RADII[index % PARTICLE_RADII.size]
                val particleMesh =
                    sphereMeshes.getOrPut(radius) { MeshResource.createSphere(radius) }
                val particle = ModelEntity(particleMesh, particleMaterial)
                val spread = if (node.id == "app") 0.18f else CROWN_PARTICLE_SPREAD
                val point =
                    node.point
                        .toVector3()
                        .plus(
                            Vector3(
                                (random.nextFloat() - 0.5f) * spread * 2f,
                                (random.nextFloat() - 0.24f) * spread * 1.5f,
                                (random.nextFloat() - 0.5f) * spread * 2f,
                            )
                        )
                particle.components.set(TransformComponent().setPosition(point))
                root.addChild(particle)
                entities += particle
            }
        }
    }
    meshes += sphereMeshes.values
    nodeMaterials += pbrMaterialsByColor.values
    unlitMaterials += particleMaterialsByColor.values

    val branchMeshes =
        mapOf(
            "module" to MeshResource.createCylinder(MODULE_BRANCH_RADIUS, 1f),
            "file" to MeshResource.createCylinder(FILE_BRANCH_RADIUS, 1f),
        )
    val branchMaterialByColor = mutableMapOf<Color4, UnlitMaterial>()
    fun branchMaterial(color: Color4) =
        branchMaterialByColor.getOrPut(color) {
            UnlitMaterial.create(BlendingMode.TRANSPARENT).apply {
                setBaseColor(color)
                setOpacity(0.86f)
            }
        }
    val trunkMesh = MeshResource.createCylinder(TRUNK_RADIUS, 1f)
    val trunkMaterial = branchMaterial(Color4(0.88f, 0.72f, 0.84f, 0.92f))
    meshes += branchMeshes.values
    meshes += trunkMesh

    addBranch(
        root = root,
        entities = entities,
        mesh = trunkMesh,
        material = trunkMaterial,
        start = Vector3(0f, -0.88f, 0f),
        end = Vector3(0f, -0.47f, 0f),
        control1 = Vector3(-0.035f, -0.72f, 0.02f),
        control2 = Vector3(0.045f, -0.60f, -0.015f),
        radiusScale = 1.25f,
    )
    edges.forEach { edge ->
        val fromNode = byId.getValue(edge.from)
        val toNode = byId.getValue(edge.to)
        val from = fromNode.point.toVector3().plus(Vector3(0f, fromNode.radius * 0.35f, 0f))
        val to = toNode.point.toVector3()
        val delta = to.minus(from)
        val lateral = Vector3(-delta.z, 0f, delta.x).normalize().times(0.13f)
        val branchLift =
            if (fromNode.kind == GraphNodeKind.MODULE && toNode.kind == GraphNodeKind.MODULE) 0.18f
            else 0.10f
        val control1 = from.plus(delta.times(0.32f)).plus(lateral).plus(Vector3(0f, branchLift, 0f))
        val control2 =
            from
                .plus(delta.times(0.70f))
                .minus(lateral.times(0.55f))
                .plus(Vector3(0f, branchLift * 0.68f, 0f))
        val isModuleBranch =
            fromNode.kind == GraphNodeKind.MODULE && toNode.kind == GraphNodeKind.MODULE
        val branchColor = toNode.color
        addBranch(
            root = root,
            entities = entities,
            mesh = branchMeshes.getValue(if (isModuleBranch) "module" else "file"),
            material = branchMaterial(branchColor),
            start = from,
            end = to,
            control1 = control1,
            control2 = control2,
            radiusScale = if (isModuleBranch) 1.25f else 1f,
        )
    }
    unlitMaterials += branchMaterialByColor.values
    return GraphScene(root, nodes, entities, meshes, unlitMaterials, nodeMaterials)
}

private fun addBranch(
    root: Entity,
    entities: MutableList<Entity>,
    mesh: MeshResource,
    material: UnlitMaterial,
    start: Vector3,
    end: Vector3,
    control1: Vector3,
    control2: Vector3,
    radiusScale: Float,
) {
    repeat(EDGE_SEGMENTS) { index ->
        val startT = index.toFloat() / EDGE_SEGMENTS
        val endT = (index + 1f) / EDGE_SEGMENTS
        val segmentStart = cubicBezier(start, control1, control2, end, startT)
        val segmentEnd = cubicBezier(start, control1, control2, end, endT)
        val segment = segmentEnd.minus(segmentStart)
        val taper = (1f - 0.22f * ((startT + endT) * 0.5f)) * radiusScale
        val entity = ModelEntity(mesh, material)
        entity.components.set(
            TransformComponent()
                .setPosition(segmentStart.plus(segmentEnd).times(0.5f))
                .setScaleVector(Vector3(taper, segment.length(), taper))
                .setQuaternion(rotationFromUp(segment)),
        )
        root.addChild(entity)
        entities += entity
    }
}

private val ROOT_COLOR = Color(0xFFC9B8FF)
private val UI_COLOR = Color(0xFFFF8FB1)
private val DATA_COLOR = Color(0xFF70C6D8)
private val RENDER_COLOR = Color(0xFFFF3B6B)
private val FILE_COLOR_4 = Color4(1f, 0.56f, 0.70f, 1f)
private val DATA_COLOR_4 = Color4(0.44f, 0.78f, 0.85f, 1f)
private val RENDER_COLOR_4 = Color4(1f, 0.23f, 0.42f, 1f)

private val GRAPH_NODES =
    listOf(
        GraphNode(
            "app",
            "App",
            GraphPoint(0f, -0.47f, 0f),
            Color4(0.79f, 0.72f, 1f, 1f),
            GraphNodeKind.MODULE,
            0.09f
        ),
        GraphNode(
            "ui",
            "UI",
            GraphPoint(-0.43f, -0.04f, 0.31f),
            Color4(1f, 0.56f, 0.70f, 1f),
            GraphNodeKind.MODULE,
            0.068f
        ),
        GraphNode(
            "data",
            "Data",
            GraphPoint(0.04f, 0.02f, -0.48f),
            Color4(0.79f, 0.72f, 1f, 1f),
            GraphNodeKind.MODULE,
            0.068f
        ),
        GraphNode(
            "render",
            "Render",
            GraphPoint(0.45f, -0.06f, 0.30f),
            Color4(1f, 0.23f, 0.42f, 1f),
            GraphNodeKind.MODULE,
            0.068f
        ),
        GraphNode(
            "home",
            "Home",
            GraphPoint(-0.66f, 0.40f, 0.38f),
            FILE_COLOR_4,
            GraphNodeKind.FILE,
            0.034f
        ),
        GraphNode(
            "graph",
            "Graph",
            GraphPoint(-0.26f, 0.53f, 0.54f),
            FILE_COLOR_4,
            GraphNodeKind.FILE,
            0.034f
        ),
        GraphNode(
            "model",
            "Model",
            GraphPoint(-0.18f, 0.50f, -0.71f),
            DATA_COLOR_4,
            GraphNodeKind.FILE,
            0.034f
        ),
        GraphNode(
            "repo",
            "Repo",
            GraphPoint(0.28f, 0.46f, -0.48f),
            DATA_COLOR_4,
            GraphNodeKind.FILE,
            0.034f
        ),
        GraphNode(
            "canvas",
            "Canvas",
            GraphPoint(0.60f, 0.43f, 0.43f),
            RENDER_COLOR_4,
            GraphNodeKind.FILE,
            0.034f
        ),
        GraphNode(
            "spatial",
            "Spatial",
            GraphPoint(0.77f, 0.40f, 0.05f),
            RENDER_COLOR_4,
            GraphNodeKind.FILE,
            0.034f
        ),
    )

private fun rotationFromUp(direction: Vector3): Quat {
    val normalized = direction.normalize()
    val dot = Vector3.dot(Vector3.UP, normalized).coerceIn(-1f, 1f)
    val axis = Vector3.cross(Vector3.UP, normalized)
    if (axis.length() < ROTATION_EPSILON) {
        return if (dot >= 0f) Quat.identity() else Quat(Vector3.RIGHT, kotlin.math.PI.toFloat())
    }
    return Quat(axis.normalize(), kotlin.math.acos(dot.toDouble()).toFloat())
}

private fun GraphPoint.toVector3() = Vector3(x, y, z)

private fun cubicBezier(
    start: Vector3,
    control1: Vector3,
    control2: Vector3,
    end: Vector3,
    t: Float,
): Vector3 {
    val inverse = 1f - t
    val inverseSquared = inverse * inverse
    val tSquared = t * t
    return start
        .times(inverseSquared * inverse)
        .plus(control1.times(3f * inverseSquared * t))
        .plus(control2.times(3f * inverse * tSquared))
        .plus(end.times(tSquared * t))
}

private const val NODE_RADIUS = 0.034f
private const val MODULE_BRANCH_RADIUS = 0.0085f
private const val FILE_BRANCH_RADIUS = 0.006f
private const val TRUNK_RADIUS = 0.018f
private const val CROWN_PARTICLE_COUNT = 10
private const val CROWN_PARTICLE_SPREAD = 0.19f
private const val TRUNK_PARTICLE_COUNT = 14
private val PARTICLE_RADII = listOf(0.006f, 0.009f, 0.012f)
private const val EDGE_SEGMENTS = 10
private const val ROTATION_EPSILON = 0.0001f
private const val GRAPH_ROTATION_SENSITIVITY = 0.05f
