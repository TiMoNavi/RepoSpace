package com.example.codegraphandroid.visualization

import android.opengl.GLES30
import android.opengl.GLSurfaceView
import android.opengl.Matrix
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import javax.microedition.khronos.egl.EGLConfig
import javax.microedition.khronos.opengles.GL10
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.tan

private const val CS_VERT_STRIDE = 7 // x, y, z, r, g, b, a
private const val CS_SPRITE_STRIDE = 8 // x, y, z, r, g, b, size, alpha
private const val CS_MAX_SPRITES = 1024

internal data class CelesketchHudState(
    val worldId: String? = null,
    val selectedId: String? = null,
    val componentCount: Int = 0,
    val connectionCount: Int = 0,
)

internal data class CelesketchProjectedLabel(
    val id: String,
    val name: String,
    val type: String,
    val childCount: Int,
    val colorArgb: Int,
    val screenX: Float,
    val screenY: Float,
    val isSelected: Boolean,
)

internal class CelesketchRenderer(
    private val document: CelesketchDocument,
    private val density: Float,
    private val onHudChanged: (CelesketchHudState) -> Unit,
    private val onLabelsUpdated: (List<CelesketchProjectedLabel>) -> Unit,
) : GLSurfaceView.Renderer {

    // Damped spherical orbit camera matching Celesketch VIEW_DIR
    private var orbitYaw = 0.62f
    private var orbitPitch = 0.50f
    private var orbitDist = 14.0f
    private var targetYaw = 0.62f
    private var targetPitch = 0.50f
    private var targetDist = 14.0f

    // World & selection state
    private var currentWorldId: String? = null
    private var selectedId: String? = null
    private var worldScene: CelesketchWorldScene = CelesketchGeometryBuilder.buildWorld(document, null)
    private var worldTransitionT = 0f
    private var worldFromScale = 0.88f
    private var worldScale = 0.88f
    private var worldDirtyGpu = true

    // GL state
    private var width = 1
    private var height = 1
    private val fovDeg = 42f
    private val projMatrix = FloatArray(16)
    private val viewMatrix = FloatArray(16)
    private val vpMatrix = FloatArray(16)
    private val modelMatrix = FloatArray(16)
    private val mvpMatrix = FloatArray(16)

    @Volatile
    private var lastVpMatrix = FloatArray(16)

    private var latticeProgram = 0
    private var colorProgram = 0
    private var haloProgram = 0

    private var latticeVbo = 0
    private var latticeCount = 0
    private var tubeVbo = 0
    private var tubeVertCount = 0
    private var tubeCoreVbo = 0
    private var tubeCoreCount = 0
    private var spriteVbo = 0

    private class GpuComponentMesh(
        val instance: CelesketchComponentInstance,
        val shellVbo: Int,
        val shellCount: Int,
        val edgeVbo: Int,
        val edgeCount: Int,
        var spinAngle: Float = 0f,
    )

    private val gpuComponents = ArrayList<GpuComponentMesh>()

    private val spriteData = FloatArray(CS_MAX_SPRITES * CS_SPRITE_STRIDE)
    private val spriteBuf: FloatBuffer = ByteBuffer
        .allocateDirect(spriteData.size * 4)
        .order(ByteOrder.nativeOrder())
        .asFloatBuffer()
    private var spriteCount = 0

    private val pendingActions = ArrayDeque<() -> Unit>()
    private var startTimeNs = 0L
    private var lastFrameNs = 0L
    private var lastLabelEmitNs = 0L
    private val projIn = FloatArray(4)
    private val projOut = FloatArray(4)

    init {
        targetDist = worldScene.recommendedDist
        orbitDist = targetDist
    }

    fun postAction(action: () -> Unit) {
        synchronized(pendingActions) { pendingActions.addLast(action) }
    }

    fun rotateBy(dxPx: Float, dyPx: Float) {
        targetYaw -= dxPx * 0.0065f
        targetPitch = (targetPitch + dyPx * 0.0055f).coerceIn(-0.18f, 1.25f)
    }

    fun zoomByFactor(factor: Float) {
        if (factor <= 0.01f) return
        targetDist = (targetDist / factor).coerceIn(4.5f, 36.0f)
    }

    fun resetCamera() {
        targetYaw = 0.62f
        targetPitch = 0.50f
        targetDist = worldScene.recommendedDist
        worldFromScale = 0.90f
        worldTransitionT = 0f
    }

    fun selectNode(id: String?) {
        selectedId = id
        emitHud()
    }

    fun enterWorld(worldId: String?, transitionKind: String = "in") {
        currentWorldId = worldId
        selectedId = null
        worldScene = CelesketchGeometryBuilder.buildWorld(document, worldId)
        targetDist = worldScene.recommendedDist
        worldFromScale = when (transitionKind) {
            "in" -> 0.22f
            "out" -> 1.55f
            else -> 0.88f
        }
        worldScale = worldFromScale
        worldTransitionT = 0f
        worldDirtyGpu = true
        emitHud()
    }

    fun stepBackWorld() {
        val cur = currentWorldId ?: return
        val path = document.componentPath(cur)
        val parentId = if (path.size > 1) path[path.size - 2].id else null
        enterWorld(parentId, "out")
    }

    fun enterSelectedWorld() {
        val sel = selectedId ?: return
        if (document.childCount(sel) > 0) {
            enterWorld(sel, "in")
        }
    }

    private fun emitHud() {
        onHudChanged(
            CelesketchHudState(
                worldId = currentWorldId,
                selectedId = selectedId,
                componentCount = worldScene.instances.size,
                connectionCount = worldScene.connectionCount,
            ),
        )
    }

    override fun onSurfaceCreated(gl: GL10?, config: EGLConfig?) {
        startTimeNs = System.nanoTime()
        lastFrameNs = startTimeNs
        lastLabelEmitNs = 0L

        latticeProgram = linkProgram(LATTICE_VS, LATTICE_FS)
        colorProgram = linkProgram(COLOR_VS, COLOR_FS)
        haloProgram = linkProgram(HALO_VS, HALO_FS)

        val vbos = IntArray(4)
        GLES30.glGenBuffers(4, vbos, 0)
        latticeVbo = vbos[0]
        tubeVbo = vbos[1]
        tubeCoreVbo = vbos[2]
        spriteVbo = vbos[3]

        GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, spriteVbo)
        GLES30.glBufferData(GLES30.GL_ARRAY_BUFFER, spriteData.size * 4, null, GLES30.GL_DYNAMIC_DRAW)
        GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, 0)

        worldDirtyGpu = true
        GLES30.glEnable(GLES30.GL_BLEND)
        GLES30.glDisable(GLES30.GL_CULL_FACE)
        emitHud()
    }

    override fun onSurfaceChanged(gl: GL10?, w: Int, h: Int) {
        width = w.coerceAtLeast(1)
        height = h.coerceAtLeast(1)
        GLES30.glViewport(0, 0, width, height)
        Matrix.perspectiveM(projMatrix, 0, fovDeg, width.toFloat() / height.toFloat(), 0.1f, 400f)
    }

    private fun uploadWorldMeshesToGpu() {
        if (gpuComponents.isNotEmpty()) {
            val oldIds = IntArray(gpuComponents.size * 2)
            gpuComponents.forEachIndexed { idx, gc ->
                oldIds[idx * 2] = gc.shellVbo
                oldIds[idx * 2 + 1] = gc.edgeVbo
            }
            GLES30.glDeleteBuffers(oldIds.size, oldIds, 0)
            gpuComponents.clear()
        }

        val count = worldScene.instances.size
        if (count > 0) {
            val ids = IntArray(count * 2)
            GLES30.glGenBuffers(ids.size, ids, 0)
            worldScene.instances.forEachIndexed { idx, inst ->
                val sVbo = ids[idx * 2]
                val eVbo = ids[idx * 2 + 1]
                uploadStaticBuffer(sVbo, inst.shellVerts)
                uploadStaticBuffer(eVbo, inst.edgeVerts)
                gpuComponents += GpuComponentMesh(
                    instance = inst,
                    shellVbo = sVbo,
                    shellCount = inst.shellVerts.size / CS_VERT_STRIDE,
                    edgeVbo = eVbo,
                    edgeCount = inst.edgeVerts.size / CS_VERT_STRIDE,
                )
            }
        }

        uploadStaticBuffer(latticeVbo, worldScene.latticeVerts)
        latticeCount = worldScene.latticeVerts.size / 4

        uploadStaticBuffer(tubeVbo, worldScene.tubeTriVerts)
        tubeVertCount = worldScene.tubeTriVerts.size / CS_VERT_STRIDE

        uploadStaticBuffer(tubeCoreVbo, worldScene.tubeEdgeVerts)
        tubeCoreCount = worldScene.tubeEdgeVerts.size / CS_VERT_STRIDE

        worldDirtyGpu = false
    }

    override fun onDrawFrame(gl: GL10?) {
        while (true) {
            val act = synchronized(pendingActions) {
                if (pendingActions.isEmpty()) null else pendingActions.removeFirst()
            } ?: break
            act()
        }

        if (worldDirtyGpu) {
            uploadWorldMeshesToGpu()
        }

        val nowNs = System.nanoTime()
        val dt = ((nowNs - lastFrameNs) / 1_000_000_000.0).toFloat().coerceIn(0.001f, 0.05f)
        val t = ((nowNs - startTimeNs) / 1_000_000_000.0).toFloat()
        lastFrameNs = nowNs

        orbitYaw += (targetYaw - orbitYaw) * min(1f, dt * 8f)
        orbitPitch += (targetPitch - orbitPitch) * min(1f, dt * 8f)
        orbitDist += (targetDist - orbitDist) * min(1f, dt * 7f)

        val camX = orbitDist * cos(orbitPitch) * sin(orbitYaw)
        val camY = orbitDist * sin(orbitPitch)
        val camZ = orbitDist * cos(orbitPitch) * cos(orbitYaw)
        Matrix.setLookAtM(viewMatrix, 0, camX, camY, camZ, 0f, 0f, 0f, 0f, 1f, 0f)
        Matrix.multiplyMM(vpMatrix, 0, projMatrix, 0, viewMatrix, 0)
        lastVpMatrix = vpMatrix.copyOf()

        if (worldTransitionT < 1f) {
            worldTransitionT = min(1f, worldTransitionT + dt * 3.0f)
            val ease = 1f - (1f - worldTransitionT).pow(3)
            worldScale = worldFromScale + (1f - worldFromScale) * ease
        } else {
            worldScale = 1f
        }

        for (gc in gpuComponents) {
            if (gc.instance.spinSpeedY != 0f) {
                gc.spinAngle += gc.instance.spinSpeedY * dt
            }
        }
        for (w in worldScene.wisps) {
            w.phase = (w.phase + dt * w.speed) % 1f
        }

        // Pure obsidian black space matching real Celesketch (social.png & celesketch-3d-client.css #050504)
        GLES30.glClearColor(0.016f, 0.016f, 0.020f, 1f)
        GLES30.glClear(GLES30.GL_COLOR_BUFFER_BIT or GLES30.GL_DEPTH_BUFFER_BIT)
        GLES30.glDisable(GLES30.GL_DEPTH_TEST)

        // Pass 1: 3D StarLattice (regular warm-white twinkling pinprick grid matching Lattice.tsx)
        if (latticeCount > 0) {
            drawStarLattice(t)
        }

        // Pass 2: Delicate dark-glass orthogonal rounded conduits + subtle inner core
        val pipeGain = if (selectedId != null) 0.55f else 1.0f
        if (tubeVertCount > 0) {
            GLES30.glBlendFunc(GLES30.GL_SRC_ALPHA, GLES30.GL_ONE)
            Matrix.setIdentityM(modelMatrix, 0)
            Matrix.scaleM(modelMatrix, 0, worldScale, worldScale, worldScale)
            Matrix.multiplyMM(mvpMatrix, 0, vpMatrix, 0, modelMatrix, 0)
            drawColorBuffer(tubeVbo, tubeVertCount, GLES30.GL_TRIANGLES, mvpMatrix, 1f, pipeGain)
        }
        if (tubeCoreCount > 0) {
            GLES30.glBlendFunc(GLES30.GL_SRC_ALPHA, GLES30.GL_ONE)
            GLES30.glLineWidth((1.2f * density).coerceIn(1f, 2.5f))
            Matrix.setIdentityM(modelMatrix, 0)
            Matrix.scaleM(modelMatrix, 0, worldScale, worldScale, worldScale)
            Matrix.multiplyMM(mvpMatrix, 0, vpMatrix, 0, modelMatrix, 0)
            drawColorBuffer(tubeCoreVbo, tubeCoreCount, GLES30.GL_LINES, mvpMatrix, 1f, pipeGain)
        }

        // Pass 3: Razor-sharp neon wireframe architectural models (subtle tint fill + bright edges)
        GLES30.glLineWidth((1.5f * density).coerceIn(1.2f, 3.0f))
        val hasSelection = selectedId != null
        for (gc in gpuComponents) {
            val inst = gc.instance
            val isSel = inst.component.id == selectedId
            val dim = hasSelection && !isSel
            val nodeScale = if (isSel) 1.08f else 1.0f

            Matrix.setIdentityM(modelMatrix, 0)
            Matrix.scaleM(modelMatrix, 0, worldScale, worldScale, worldScale)
            Matrix.translateM(modelMatrix, 0, inst.position.x, inst.position.y, inst.position.z)
            if (gc.spinAngle != 0f) {
                Matrix.rotateM(modelMatrix, 0, gc.spinAngle * (180f / PI.toFloat()), 0f, 1f, 0f)
            }
            if (nodeScale != 1f) {
                Matrix.scaleM(modelMatrix, 0, nodeScale, nodeScale, nodeScale)
            }
            Matrix.multiplyMM(mvpMatrix, 0, vpMatrix, 0, modelMatrix, 0)

            val level = if (isSel) 1.35f else if (dim) 0.32f else 1.0f
            // Delicate tinted glass shell
            GLES30.glBlendFunc(GLES30.GL_SRC_ALPHA, GLES30.GL_ONE_MINUS_SRC_ALPHA)
            drawColorBuffer(gc.shellVbo, gc.shellCount, GLES30.GL_TRIANGLES, mvpMatrix, level, if (dim) 0.45f else 1f)

            // Crisp luminous wireframe edges
            GLES30.glBlendFunc(GLES30.GL_SRC_ALPHA, GLES30.GL_ONE)
            drawColorBuffer(gc.edgeVbo, gc.edgeCount, GLES30.GL_LINES, mvpMatrix, level * 1.15f, if (dim) 0.38f else 1f)
        }

        // Pass 4: Subtle architectural bloom + wispy light pulses traveling along orthogonal conduits
        buildSprites()
        if (spriteCount > 0) {
            GLES30.glBlendFunc(GLES30.GL_ONE, GLES30.GL_ONE)
            drawSprites()
        }

        if (nowNs - lastLabelEmitNs > 65_000_000L) {
            lastLabelEmitNs = nowNs
            onLabelsUpdated(computeProjectedLabels())
        }
    }

    private fun drawStarLattice(t: Float) {
        GLES30.glBlendFunc(GLES30.GL_ONE, GLES30.GL_ONE)
        GLES30.glUseProgram(latticeProgram)
        GLES30.glUniformMatrix4fv(GLES30.glGetUniformLocation(latticeProgram, "uView"), 1, false, viewMatrix, 0)
        GLES30.glUniformMatrix4fv(GLES30.glGetUniformLocation(latticeProgram, "uProj"), 1, false, projMatrix, 0)
        GLES30.glUniform1f(GLES30.glGetUniformLocation(latticeProgram, "uTime"), t)
        GLES30.glUniform1f(GLES30.glGetUniformLocation(latticeProgram, "uPixelRatio"), density)
        val lo = worldScene.latticeLo
        val hi = worldScene.latticeHi
        GLES30.glUniform3f(GLES30.glGetUniformLocation(latticeProgram, "uLo"), lo.x, lo.y, lo.z)
        GLES30.glUniform3f(GLES30.glGetUniformLocation(latticeProgram, "uHi"), hi.x, hi.y, hi.z)

        GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, latticeVbo)
        enableAttr(latticeProgram, "aPos", 3, 16, 0)
        enableAttr(latticeProgram, "aSeed", 1, 16, 12)
        GLES30.glDrawArrays(GLES30.GL_POINTS, 0, latticeCount)
        disableAttr(latticeProgram, "aPos")
        disableAttr(latticeProgram, "aSeed")
    }

    private fun drawColorBuffer(vbo: Int, count: Int, mode: Int, mvp: FloatArray, colorGain: Float, alphaGain: Float) {
        if (count <= 0) return
        GLES30.glUseProgram(colorProgram)
        GLES30.glUniformMatrix4fv(GLES30.glGetUniformLocation(colorProgram, "uMvp"), 1, false, mvp, 0)
        GLES30.glUniform1f(GLES30.glGetUniformLocation(colorProgram, "uColorGain"), colorGain)
        GLES30.glUniform1f(GLES30.glGetUniformLocation(colorProgram, "uAlphaGain"), alphaGain)
        GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, vbo)
        val stride = CS_VERT_STRIDE * 4
        enableAttr(colorProgram, "aPos", 3, stride, 0)
        enableAttr(colorProgram, "aCol", 3, stride, 12)
        enableAttr(colorProgram, "aAlpha", 1, stride, 24)
        GLES30.glDrawArrays(mode, 0, count)
        disableAttr(colorProgram, "aPos")
        disableAttr(colorProgram, "aCol")
        disableAttr(colorProgram, "aAlpha")
    }

    private fun pushSprite(x: Float, y: Float, z: Float, col: RgbColor, size: Float, alpha: Float) {
        if (spriteCount >= CS_MAX_SPRITES) return
        val o = spriteCount * CS_SPRITE_STRIDE
        spriteData[o] = x; spriteData[o + 1] = y; spriteData[o + 2] = z
        spriteData[o + 3] = col.r; spriteData[o + 4] = col.g; spriteData[o + 5] = col.b
        spriteData[o + 6] = size; spriteData[o + 7] = alpha
        spriteCount++
    }

    private fun buildSprites() {
        spriteCount = 0
        val hasSel = selectedId != null
        // Very subtle neon bloom behind each architectural model (never washes out the wireframe)
        for (gc in gpuComponents) {
            val inst = gc.instance
            val isSel = inst.component.id == selectedId
            val dim = hasSel && !isSel
            pushSprite(
                x = inst.position.x * worldScale,
                y = inst.position.y * worldScale,
                z = inst.position.z * worldScale,
                col = inst.component.color,
                size = (if (isSel) 2.2f else 1.55f) * worldScale,
                alpha = if (isSel) 0.28f else if (dim) 0.05f else 0.13f,
            )
        }
        // Subtle glowing data packets / light wisps flowing along orthogonal rounded conduits
        for (w in worldScene.wisps) {
            val (pt, col) = w.sample(w.phase)
            pushSprite(
                x = pt.x * worldScale,
                y = pt.y * worldScale,
                z = pt.z * worldScale,
                col = col.lerp(RgbColor.WHITE, 0.45f),
                size = 0.28f * worldScale,
                alpha = if (hasSel) 0.35f else 0.72f,
            )
        }
    }

    private fun drawSprites() {
        spriteBuf.position(0)
        spriteBuf.put(spriteData, 0, spriteCount * CS_SPRITE_STRIDE)
        spriteBuf.position(0)

        val uScale = height.toFloat() / (2f * tan((fovDeg * 0.5f) * (PI.toFloat() / 180f)))
        GLES30.glUseProgram(haloProgram)
        GLES30.glUniformMatrix4fv(GLES30.glGetUniformLocation(haloProgram, "uView"), 1, false, viewMatrix, 0)
        GLES30.glUniformMatrix4fv(GLES30.glGetUniformLocation(haloProgram, "uProj"), 1, false, projMatrix, 0)
        GLES30.glUniform1f(GLES30.glGetUniformLocation(haloProgram, "uScale"), uScale)
        GLES30.glUniform1f(GLES30.glGetUniformLocation(haloProgram, "uMaxPx"), 96f * density)
        GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, spriteVbo)
        GLES30.glBufferSubData(GLES30.GL_ARRAY_BUFFER, 0, spriteCount * CS_SPRITE_STRIDE * 4, spriteBuf)
        val stride = CS_SPRITE_STRIDE * 4
        enableAttr(haloProgram, "aPos", 3, stride, 0)
        enableAttr(haloProgram, "aCol", 3, stride, 12)
        enableAttr(haloProgram, "aSize", 1, stride, 24)
        enableAttr(haloProgram, "aAlpha", 1, stride, 28)
        GLES30.glDrawArrays(GLES30.GL_POINTS, 0, spriteCount)
        disableAttr(haloProgram, "aPos")
        disableAttr(haloProgram, "aCol")
        disableAttr(haloProgram, "aSize")
        disableAttr(haloProgram, "aAlpha")
    }

    private fun projectWorld(x: Float, y: Float, z: Float, vp: FloatArray): Pair<Float, Float>? {
        projIn[0] = x; projIn[1] = y; projIn[2] = z; projIn[3] = 1f
        Matrix.multiplyMV(projOut, 0, vp, 0, projIn, 0)
        val w = projOut[3]
        if (w <= 0.1f) return null
        val nx = projOut[0] / w
        val ny = projOut[1] / w
        if (nx < -1.15f || nx > 1.15f || ny < -1.15f || ny > 1.15f) return null
        return ((nx * 0.5f + 0.5f) * width) to ((0.5f - ny * 0.5f) * height)
    }

    private fun computeProjectedLabels(): List<CelesketchProjectedLabel> {
        val out = ArrayList<CelesketchProjectedLabel>(worldScene.instances.size)
        val padX = 48f * density
        val padY = 44f * density
        for (inst in worldScene.instances) {
            val pt = projectWorld(
                inst.position.x * worldScale,
                (inst.position.y - 0.66f) * worldScale,
                inst.position.z * worldScale,
                vpMatrix,
            ) ?: continue
            if (pt.first < padX || pt.first > width - padX || pt.second < padY || pt.second > height - padY) continue
            out += CelesketchProjectedLabel(
                id = inst.component.id,
                name = inst.component.name,
                type = inst.component.type,
                childCount = inst.childCount,
                colorArgb = inst.component.color.toComposeArgb(),
                screenX = pt.first,
                screenY = pt.second,
                isSelected = inst.component.id == selectedId,
            )
        }
        return out
    }

    fun handleTap(xPx: Float, yPx: Float) {
        val vp = lastVpMatrix
        val hitR = 54f * density
        var bestD2 = hitR * hitR
        var hitId: String? = null
        for (inst in worldScene.instances) {
            val pt = projectWorld(
                inst.position.x * worldScale,
                inst.position.y * worldScale,
                inst.position.z * worldScale,
                vp,
            ) ?: continue
            val d2 = (pt.first - xPx) * (pt.first - xPx) + (pt.second - yPx) * (pt.second - yPx)
            if (d2 < bestD2) {
                bestD2 = d2
                hitId = inst.component.id
            }
        }
        if (hitId != null) {
            if (selectedId == hitId && document.childCount(hitId) > 0) {
                enterWorld(hitId, "in")
            } else {
                selectNode(hitId)
            }
        } else {
            selectNode(null)
        }
    }

    private fun uploadStaticBuffer(vbo: Int, data: FloatArray) {
        val fb = ByteBuffer.allocateDirect(max(4, data.size * 4)).order(ByteOrder.nativeOrder()).asFloatBuffer().apply {
            if (data.isNotEmpty()) put(data)
            position(0)
        }
        GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, vbo)
        GLES30.glBufferData(GLES30.GL_ARRAY_BUFFER, data.size * 4, fb, GLES30.GL_STATIC_DRAW)
    }

    private fun enableAttr(prog: Int, name: String, size: Int, stride: Int, offset: Int) {
        val loc = GLES30.glGetAttribLocation(prog, name)
        if (loc >= 0) {
            GLES30.glEnableVertexAttribArray(loc)
            GLES30.glVertexAttribPointer(loc, size, GLES30.GL_FLOAT, false, stride, offset)
        }
    }

    private fun disableAttr(prog: Int, name: String) {
        val loc = GLES30.glGetAttribLocation(prog, name)
        if (loc >= 0) GLES30.glDisableVertexAttribArray(loc)
    }

    private fun linkProgram(vs: String, fs: String): Int {
        fun compile(type: Int, src: String): Int {
            val s = GLES30.glCreateShader(type)
            GLES30.glShaderSource(s, src)
            GLES30.glCompileShader(s)
            val ok = IntArray(1)
            GLES30.glGetShaderiv(s, GLES30.GL_COMPILE_STATUS, ok, 0)
            check(ok[0] != 0) { "Celesketch shader compile error: ${GLES30.glGetShaderInfoLog(s)}" }
            return s
        }
        val v = compile(GLES30.GL_VERTEX_SHADER, vs)
        val f = compile(GLES30.GL_FRAGMENT_SHADER, fs)
        val p = GLES30.glCreateProgram()
        GLES30.glAttachShader(p, v)
        GLES30.glAttachShader(p, f)
        GLES30.glLinkProgram(p)
        val ok = IntArray(1)
        GLES30.glGetProgramiv(p, GLES30.GL_LINK_STATUS, ok, 0)
        check(ok[0] != 0) { "Celesketch program link error: ${GLES30.glGetProgramInfoLog(p)}" }
        GLES30.glDeleteShader(v)
        GLES30.glDeleteShader(f)
        return p
    }

    companion object {
        // Exact GLSL port of Celesketch Lattice.tsx StarLattice
        private const val LATTICE_VS = """#version 300 es
            uniform mat4 uView;
            uniform mat4 uProj;
            uniform float uTime;
            uniform float uPixelRatio;
            uniform vec3 uLo;
            uniform vec3 uHi;
            in vec3 aPos;
            in float aSeed;
            out float vAlpha;
            void main() {
                vec4 mv = uView * vec4(aPos, 1.0);
                float dist = max(-mv.z, 0.1);
                float twinkle = sin(uTime * (aSeed * 1.3 + 0.5) + aSeed * 40.0) * 0.3 + 0.7;
                vec3 mid = (uLo + uHi) * 0.5;
                vec3 halfSpan = max((uHi - uLo) * 0.5, vec3(0.001));
                vec3 q = (aPos - mid) / halfSpan;
                float edge = 1.0 - smoothstep(0.55, 1.0, length(q.xz)) * 0.85;
                float nearFade = smoothstep(3.5, 18.0, dist);
                vAlpha = twinkle * 0.68 * edge * clamp(160.0 / dist, 0.45, 1.0) * nearFade;
                gl_PointSize = 2.1 * uPixelRatio * clamp(45.0 / dist, 0.75, 1.5);
                gl_Position = uProj * mv;
            }
        """

        private const val LATTICE_FS = """#version 300 es
            precision mediump float;
            in float vAlpha;
            out vec4 fragColor;
            void main() {
                float d = length(gl_PointCoord - vec2(0.5));
                if (d >= 0.5) discard;
                float core = 1.0 - smoothstep(0.0, 0.5, d);
                float a = core * core * vAlpha;
                fragColor = vec4(vec3(1.0, 0.97, 0.90) * a, 1.0);
            }
        """

        private const val COLOR_VS = """#version 300 es
            uniform mat4 uMvp;
            uniform float uColorGain;
            uniform float uAlphaGain;
            in vec3 aPos;
            in vec3 aCol;
            in float aAlpha;
            out vec3 vCol;
            out float vAlpha;
            void main() {
                gl_Position = uMvp * vec4(aPos, 1.0);
                vCol = aCol * uColorGain;
                vAlpha = clamp(aAlpha * uAlphaGain, 0.0, 1.0);
            }
        """

        private const val COLOR_FS = """#version 300 es
            precision mediump float;
            in vec3 vCol;
            in float vAlpha;
            out vec4 fragColor;
            void main() {
                fragColor = vec4(vCol, vAlpha);
            }
        """

        private const val HALO_VS = """#version 300 es
            uniform mat4 uView;
            uniform mat4 uProj;
            uniform float uScale;
            uniform float uMaxPx;
            in vec3 aPos;
            in vec3 aCol;
            in float aSize;
            in float aAlpha;
            out vec3 vCol;
            out float vAlpha;
            void main() {
                vec4 mv = uView * vec4(aPos, 1.0);
                float px = aSize * uScale / max(-mv.z, 0.1);
                gl_PointSize = clamp(px, 3.0, uMaxPx);
                gl_Position = uProj * mv;
                vCol = aCol;
                vAlpha = aAlpha;
            }
        """

        private const val HALO_FS = """#version 300 es
            precision mediump float;
            in vec3 vCol;
            in float vAlpha;
            out vec4 fragColor;
            void main() {
                vec2 p = (gl_PointCoord - vec2(0.5)) * 2.0;
                float r = length(p);
                if (r >= 1.0) discard;
                float g = exp(-r * r * 5.8) * (1.0 - r * r);
                fragColor = vec4(vCol * g * vAlpha, 1.0);
            }
        """
    }
}
