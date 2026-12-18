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
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.math.tan

private const val NODE_TEX_W = 512
private const val POINT_SOURCE_STRIDE = 14 // x,y,z, cr,cg,cb, tr,tg,tb, size, alpha, halo, coreK, seed (wm packed or fixed)
private const val MAX_POINT_SOURCES = 2048
private const val LINE_VERT_STRIDE = 7     // x,y,z, r,g,b, a
private const val MAX_LINE_VERTS = 16384

internal class GalaxyNebulaRenderer(
    private val controller: GalaxyNebulaController,
    private val density: Float,
    private val onLabelsUpdated: (List<GalaxyProjectedLabel>) -> Unit,
) : GLSurfaceView.Renderer {

    private val scene = controller.scene
    private val nodeCount = scene.fieldNodes.size
    private val texHeight = max(3, ceil(nodeCount.toFloat() / NODE_TEX_W).toInt() * 3)

    private var width = 1
    private var height = 1
    private val fovDeg = 46f

    private val projMatrix = FloatArray(16)
    private val viewMatrix = FloatArray(16)
    private val vpMatrix = FloatArray(16)

    // Snapshot for touch picking on UI thread
    @Volatile
    private var lastVpMatrix = FloatArray(16)

    // GL handles
    private var backdropProgram = 0
    private var backdropVbo = 0

    private var gravityProgram = 0
    private var gravityVbo = 0

    private var hazeProgram = 0
    private var hazeVbo = 0

    private var lineProgram = 0
    private var lineVbo = 0

    private var pointSourceProgram = 0
    private var pointSourceVbo = 0

    private var nodeTexId = 0
    private val nodeTexData = FloatArray(NODE_TEX_W * texHeight * 4)
    private val nodeTexBuffer: FloatBuffer = ByteBuffer
        .allocateDirect(nodeTexData.size * 4)
        .order(ByteOrder.nativeOrder())
        .asFloatBuffer()

    // Dynamic per-frame buffers
    private val pointSourceData = FloatArray(MAX_POINT_SOURCES * POINT_SOURCE_STRIDE)
    private val pointSourceBuf: FloatBuffer = ByteBuffer
        .allocateDirect(pointSourceData.size * 4)
        .order(ByteOrder.nativeOrder())
        .asFloatBuffer()
    private var pointSourceCount = 0

    private val lineData = FloatArray(MAX_LINE_VERTS * LINE_VERT_STRIDE)
    private val lineBuf: FloatBuffer = ByteBuffer
        .allocateDirect(lineData.size * 4)
        .order(ByteOrder.nativeOrder())
        .asFloatBuffer()
    private var lineVertCount = 0

    private var startTimeNs = 0L
    private var lastFrameNs = 0L
    private var lastLabelEmitNs = 0L

    private val shellRot = FloatArray(3)
    private val tmpProjIn = FloatArray(4)
    private val tmpProjOut = FloatArray(4)

    private val pendingActions = ArrayDeque<() -> Unit>()

    fun postAction(action: () -> Unit) {
        synchronized(pendingActions) {
            pendingActions.addLast(action)
        }
    }

    override fun onSurfaceCreated(gl: GL10?, config: EGLConfig?) {
        startTimeNs = System.nanoTime()
        lastFrameNs = startTimeNs
        lastLabelEmitNs = 0L

        backdropProgram = linkProgram(BACKDROP_VS, BACKDROP_FS)
        gravityProgram = linkProgram(GRAVITY_VS, GRAVITY_FS)
        hazeProgram = linkProgram(HAZE_VS, HAZE_FS)
        lineProgram = linkProgram(LINE_VS, LINE_FS)
        pointSourceProgram = linkProgram(POINT_SOURCE_VS, POINT_SOURCE_FS)

        val vbos = IntArray(5)
        GLES30.glGenBuffers(5, vbos, 0)
        backdropVbo = vbos[0]
        gravityVbo = vbos[1]
        hazeVbo = vbos[2]
        lineVbo = vbos[3]
        pointSourceVbo = vbos[4]

        uploadStaticBuffer(backdropVbo, scene.backdropVertices)
        uploadStaticBuffer(gravityVbo, scene.gravityVertices)
        uploadStaticBuffer(hazeVbo, scene.hazeVertices)

        GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, lineVbo)
        GLES30.glBufferData(GLES30.GL_ARRAY_BUFFER, lineData.size * 4, null, GLES30.GL_DYNAMIC_DRAW)

        GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, pointSourceVbo)
        GLES30.glBufferData(GLES30.GL_ARRAY_BUFFER, pointSourceData.size * 4, null, GLES30.GL_DYNAMIC_DRAW)
        GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, 0)

        // Create RGBA32F node transform texture
        val tex = IntArray(1)
        GLES30.glGenTextures(1, tex, 0)
        nodeTexId = tex[0]
        GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, nodeTexId)
        GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_MIN_FILTER, GLES30.GL_NEAREST)
        GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_MAG_FILTER, GLES30.GL_NEAREST)
        GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_WRAP_S, GLES30.GL_CLAMP_TO_EDGE)
        GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_WRAP_T, GLES30.GL_CLAMP_TO_EDGE)
        GLES30.glTexImage2D(
            GLES30.GL_TEXTURE_2D,
            0,
            GLES30.GL_RGBA32F,
            NODE_TEX_W,
            texHeight,
            0,
            GLES30.GL_RGBA,
            GLES30.GL_FLOAT,
            nodeTexBuffer,
        )
        GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, 0)

        GLES30.glDisable(GLES30.GL_DEPTH_TEST)
        GLES30.glEnable(GLES30.GL_BLEND)
    }

    override fun onSurfaceChanged(gl: GL10?, w: Int, h: Int) {
        width = w.coerceAtLeast(1)
        height = h.coerceAtLeast(1)
        GLES30.glViewport(0, 0, width, height)
        Matrix.perspectiveM(projMatrix, 0, fovDeg, width.toFloat() / height.toFloat(), 0.2f, 260f)
    }

    override fun onDrawFrame(gl: GL10?) {
        while (true) {
            val action = synchronized(pendingActions) {
                if (pendingActions.isEmpty()) null else pendingActions.removeFirst()
            } ?: break
            action()
        }

        val nowNs = System.nanoTime()
        val dt = ((nowNs - lastFrameNs) / 1_000_000_000.0).toFloat().coerceIn(0.001f, 0.05f)
        val t = ((nowNs - startTimeNs) / 1_000_000_000.0).toFloat()
        lastFrameNs = nowNs

        controller.step(dt)

        val cam = controller.cameraPos
        val camDir = controller.camDir
        Matrix.setLookAtM(
            viewMatrix, 0,
            cam.x, cam.y, cam.z,
            0f, 0f, 0f,
            0f, 1f, 0f,
        )
        Matrix.multiplyMM(vpMatrix, 0, projMatrix, 0, viewMatrix, 0)
        lastVpMatrix = vpMatrix.copyOf()

        // Deep space clear matching Android DependencyAtlasView (#080A13)
        GLES30.glClearColor(0.031f, 0.039f, 0.075f, 1f)
        GLES30.glClear(GLES30.GL_COLOR_BUFFER_BIT)

        // Update node transform texture
        updateNodeTexture(camDir)
        for (l in 0 until 3) shellRot[l] = t * GALAXY_SHELL_SPINS[l]

        val hasQuery = controller.queryIds.isNotEmpty()
        val isL1 = !hasQuery && controller.level == GalaxyNavLevel.GALAXY
        val ambientDim = if (isL1) 1.0f else 0.42f
        val dustG = controller.dustGain
        val cloudGain = 0.62f + 0.40f * dustG
        val camDist = cam.length()

        // Pass 0: Deep background starfield
        drawBackdrop()

        // Pass 1: Volumetric nebula haze sprites (additive GL_ONE, GL_ONE)
        GLES30.glBlendFunc(GLES30.GL_ONE, GLES30.GL_ONE)
        drawHaze(t, cam, camDist, camDir, dustG, ambientDim, cloudGain)

        // Pass 2: Gravity-field point cloud (spiral galaxies + sub-clusters + 3 dust shells)
        drawGravityField(t, cam, camDist, camDir, dustG, ambientDim, cloudGain)

        // Pass 3: Structural arcs, equatorial ring, red violations, planet trails, query arcs
        buildDynamicLines(t, camDir)
        if (lineVertCount > 0) {
            GLES30.glBlendFunc(GLES30.GL_SRC_ALPHA, GLES30.GL_ONE)
            drawLines()
        }

        // Pass 4: Analytic point-source layer (galaxy cores, sub-clusters, stars, planets, belt, satellites)
        buildDynamicPointSources(t, cam, camDir)
        if (pointSourceCount > 0) {
            GLES30.glBlendFunc(GLES30.GL_ONE, GLES30.GL_ONE)
            drawPointSources(t)
        }

        // Throttled 2D projected label emission (~15 Hz)
        if (controller.showLabels && (nowNs - lastLabelEmitNs) > 65_000_000L) {
            lastLabelEmitNs = nowNs
            onLabelsUpdated(computeProjectedLabels(camDir))
        } else if (!controller.showLabels && lastLabelEmitNs != -1L) {
            lastLabelEmitNs = -1L
            onLabelsUpdated(emptyList())
        }
    }

    private fun updateNodeTexture(camDir: Vec3) {
        val nodes = scene.fieldNodes
        for (i in nodes.indices) {
            val n = nodes[i]
            val p: Vec3
            val s: Float
            val w: Float
            when (n.kind) {
                'g' -> {
                    val c = n.cluster!!
                    p = c.currentPos; s = c.scale; w = c.wCur
                }
                's' -> {
                    val sc = n.sub!!
                    p = sc.currentPos; s = sc.cloudScale; w = sc.wCur
                }
                else -> {
                    val sys = n.system!!
                    p = sys.currentPos; s = sys.dustScale; w = sys.wCur
                }
            }
            val len = max(1e-4f, p.length())
            val facing = (p.x * camDir.x + p.y * camDir.y + p.z * camDir.z) / len
            val hemi = smoothstep(-0.22f, 0.28f, facing)

            val base = (i / NODE_TEX_W) * 3 * NODE_TEX_W + (i % NODE_TEX_W)
            val o0 = base * 4
            val o1 = (base + NODE_TEX_W) * 4
            val o2 = (base + 2 * NODE_TEX_W) * 4

            nodeTexData[o0] = p.x
            nodeTexData[o0 + 1] = p.y
            nodeTexData[o0 + 2] = p.z
            nodeTexData[o0 + 3] = s

            nodeTexData[o1] = w * hemi
            nodeTexData[o1 + 1] = hemi
            nodeTexData[o1 + 2] = 0f
            nodeTexData[o1 + 3] = 0f

            nodeTexData[o2] = 0f
            nodeTexData[o2 + 1] = 0f
            nodeTexData[o2 + 2] = 0f
            nodeTexData[o2 + 3] = 1f
        }
        nodeTexBuffer.position(0)
        nodeTexBuffer.put(nodeTexData)
        nodeTexBuffer.position(0)

        GLES30.glActiveTexture(GLES30.GL_TEXTURE0)
        GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, nodeTexId)
        GLES30.glTexSubImage2D(
            GLES30.GL_TEXTURE_2D,
            0, 0, 0,
            NODE_TEX_W, texHeight,
            GLES30.GL_RGBA,
            GLES30.GL_FLOAT,
            nodeTexBuffer,
        )
    }

    private fun drawBackdrop() {
        GLES30.glBlendFunc(GLES30.GL_SRC_ALPHA, GLES30.GL_ONE)
        GLES30.glUseProgram(backdropProgram)
        GLES30.glUniformMatrix4fv(GLES30.glGetUniformLocation(backdropProgram, "uVp"), 1, false, vpMatrix, 0)
        GLES30.glUniform1f(GLES30.glGetUniformLocation(backdropProgram, "uSize"), (1.9f * density).coerceIn(1.5f, 4.5f))
        GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, backdropVbo)
        val loc = GLES30.glGetAttribLocation(backdropProgram, "aPos")
        GLES30.glEnableVertexAttribArray(loc)
        GLES30.glVertexAttribPointer(loc, 3, GLES30.GL_FLOAT, false, 12, 0)
        GLES30.glDrawArrays(GLES30.GL_POINTS, 0, scene.backdropPointCount)
        GLES30.glDisableVertexAttribArray(loc)
    }

    private fun drawHaze(t: Float, cam: Vec3, camDist: Float, camDir: Vec3, dustG: Float, ambientDim: Float, cloudGain: Float) {
        GLES30.glUseProgram(hazeProgram)
        bindFieldUniforms(hazeProgram, t, cam, camDist, camDir, dustG, ambientDim, cloudGain)
        GLES30.glUniform1f(GLES30.glGetUniformLocation(hazeProgram, "uMaxHazePx"), 96f * density)
        GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, hazeVbo)
        bindFieldAttributes(hazeProgram, HAZE_POINT_STRIDE * 4)
        GLES30.glDrawArrays(GLES30.GL_POINTS, 0, scene.hazePointCount)
        disableFieldAttributes(hazeProgram)
    }

    private fun drawGravityField(t: Float, cam: Vec3, camDist: Float, camDir: Vec3, dustG: Float, ambientDim: Float, cloudGain: Float) {
        GLES30.glUseProgram(gravityProgram)
        bindFieldUniforms(gravityProgram, t, cam, camDist, camDir, dustG, ambientDim, cloudGain)
        GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, gravityVbo)
        bindFieldAttributes(gravityProgram, GRAVITY_POINT_STRIDE * 4)
        GLES30.glDrawArrays(GLES30.GL_POINTS, 0, scene.gravityPointCount)
        disableFieldAttributes(gravityProgram)
    }

    private fun bindFieldUniforms(
        prog: Int,
        t: Float,
        cam: Vec3,
        camDist: Float,
        camDir: Vec3,
        dustG: Float,
        ambientDim: Float,
        cloudGain: Float,
    ) {
        GLES30.glUniformMatrix4fv(GLES30.glGetUniformLocation(prog, "uView"), 1, false, viewMatrix, 0)
        GLES30.glUniformMatrix4fv(GLES30.glGetUniformLocation(prog, "uProj"), 1, false, projMatrix, 0)
        GLES30.glUniform1i(GLES30.glGetUniformLocation(prog, "uNodeTex"), 0)
        GLES30.glUniform1f(GLES30.glGetUniformLocation(prog, "uTime"), t)
        GLES30.glUniform1f(GLES30.glGetUniformLocation(prog, "uPixelRatio"), density)
        GLES30.glUniform3f(GLES30.glGetUniformLocation(prog, "uCamPos"), cam.x, cam.y, cam.z)
        GLES30.glUniform1f(GLES30.glGetUniformLocation(prog, "uCamDist"), camDist)
        GLES30.glUniform3f(GLES30.glGetUniformLocation(prog, "uCamDir"), camDir.x, camDir.y, camDir.z)
        GLES30.glUniform1f(GLES30.glGetUniformLocation(prog, "uDustG"), dustG)
        GLES30.glUniform1f(GLES30.glGetUniformLocation(prog, "uAmbient"), ambientDim)
        GLES30.glUniform1f(GLES30.glGetUniformLocation(prog, "uCloudGain"), cloudGain)
        GLES30.glUniform1fv(GLES30.glGetUniformLocation(prog, "uShellRot"), 3, shellRot, 0)
    }

    private fun bindFieldAttributes(prog: Int, stride: Int) {
        enableAttr(prog, "aPos", 3, stride, 0)
        enableAttr(prog, "aCol", 3, stride, 12)
        enableAttr(prog, "aSize", 1, stride, 24)
        enableAttr(prog, "aAlpha", 1, stride, 28)
        enableAttr(prog, "aPhase", 1, stride, 32)
        enableAttr(prog, "aOwner", 1, stride, 36)
    }

    private fun disableFieldAttributes(prog: Int) {
        disableAttr(prog, "aPos")
        disableAttr(prog, "aCol")
        disableAttr(prog, "aSize")
        disableAttr(prog, "aAlpha")
        disableAttr(prog, "aPhase")
        disableAttr(prog, "aOwner")
    }

    private fun pushLineSegment(a: Vec3, b: Vec3, col: RgbColor, alphaA: Float, alphaB: Float = alphaA) {
        if (lineVertCount + 2 > MAX_LINE_VERTS) return
        val o0 = lineVertCount * LINE_VERT_STRIDE
        lineData[o0] = a.x; lineData[o0 + 1] = a.y; lineData[o0 + 2] = a.z
        lineData[o0 + 3] = col.r; lineData[o0 + 4] = col.g; lineData[o0 + 5] = col.b; lineData[o0 + 6] = alphaA
        val o1 = (lineVertCount + 1) * LINE_VERT_STRIDE
        lineData[o1] = b.x; lineData[o1 + 1] = b.y; lineData[o1 + 2] = b.z
        lineData[o1 + 3] = col.r; lineData[o1 + 4] = col.g; lineData[o1 + 5] = col.b; lineData[o1 + 6] = alphaB
        lineVertCount += 2
    }

    private fun pushInnerShellArc(a: Vec3, b: Vec3, shellR: Float, col: RgbColor, opacity: Float, steps: Int, pulseT: Float = -1f) {
        val mid = a.plus(b).times(0.5f).normalizeInPlace().times(shellR)
        var prev = a
        for (s in 1..steps) {
            val u = s.toFloat() / steps
            val omt = 1f - u
            val cur = Vec3(
                omt * omt * a.x + 2f * omt * u * mid.x + u * u * b.x,
                omt * omt * a.y + 2f * omt * u * mid.y + u * u * b.y,
                omt * omt * a.z + 2f * omt * u * mid.z + u * u * b.z,
            )
            val edgeFade = sin(u * PI.toFloat()).coerceIn(0.25f, 1f)
            val pulse = if (pulseT >= 0f) {
                val d = abs(((u - pulseT) % 1f + 1f) % 1f)
                val dist = min(d, 1f - d)
                1.0f + 0.9f * kotlin.math.exp(-dist * dist * 42f)
            } else {
                1.0f
            }
            pushLineSegment(prev, cur, col, (opacity * edgeFade * pulse).coerceAtMost(1f))
            prev = cur
        }
    }

    private fun buildDynamicLines(t: Float, camDir: Vec3) {
        lineVertCount = 0
        val hasQuery = controller.queryIds.isNotEmpty()
        val isL1 = !hasQuery && controller.level == GalaxyNavLevel.GALAXY
        val isL2 = !hasQuery && (controller.level == GalaxyNavLevel.CLUSTER || controller.level == GalaxyNavLevel.SUB)
        val isSubLv = !hasQuery && controller.level == GalaxyNavLevel.SUB
        val isL3orL4 = !hasQuery && (controller.level == GalaxyNavLevel.SYSTEM || controller.level == GalaxyNavLevel.PLANET)

        // 1) Equatorial reference ring at R0 (subtle cosmic sphere cue)
        val eqColor = RgbColor.parseHex("#38bdf8")
        val eqAlpha = if (isL1) 0.18f else 0.08f
        val eqSegs = 96
        for (i in 0 until eqSegs) {
            val a0 = (i.toFloat() / eqSegs) * (2f * PI.toFloat())
            val a1 = ((i + 1).toFloat() / eqSegs) * (2f * PI.toFloat())
            pushLineSegment(
                Vec3(cos(a0) * GALAXY_R0, 0f, sin(a0) * GALAXY_R0),
                Vec3(cos(a1) * GALAXY_R0, 0f, sin(a1) * GALAXY_R0),
                eqColor,
                eqAlpha,
            )
        }

        // 2) L1 Galaxy-to-Galaxy subtle inner-shell backbone arcs
        if (isL1) {
            scene.galaxyArcs.forEach { arc ->
                val ha = smoothstep(-0.25f, 0.30f, arc.from.currentUnit.dot(camDir))
                val hb = smoothstep(-0.25f, 0.30f, arc.to.currentUnit.dot(camDir))
                val op = (0.06f + 0.16f * arc.strength01) * ha * hb
                if (op > 0.015f) {
                    pushInnerShellArc(arc.from.currentPos, arc.to.currentPos, arc.shellR, arc.color, op, 16, (t * 0.15f) % 1f)
                }
            }
        }

        // 3) L2/L3 Container-scoped internal arcs
        if (isL2 && controller.activeCluster != null) {
            val activeContId = controller.activeContainerId()
            val c = controller.activeCluster!!
            val hemi = smoothstep(-0.22f, 0.28f, c.currentUnit.dot(camDir))
            c.internalArcs.forEach { arc ->
                if (arc.containerId == null || arc.containerId == activeContId) {
                    pushInnerShellArc(
                        a = arc.fromPos(),
                        b = arc.toPos(),
                        shellR = arc.shellR,
                        col = arc.color,
                        opacity = arc.baseOpacity * max(0.35f, hemi),
                        steps = 16,
                        pulseT = (t * 0.32f) % 1f,
                    )
                }
            }
        }

        // 4) Red violation arcs (circular / illegal dependency — always prominent with animated red pulse)
        val redCol = RgbColor.DRIFT_RED
        scene.redViolations.forEachIndexed { idx, rv ->
            val op = if (hasQuery) 0.35f else 0.82f
            pushInnerShellArc(
                a = rv.from.currentPos,
                b = rv.to.currentPos,
                shellR = rv.shellR,
                col = redCol,
                opacity = op,
                steps = 24,
                pulseT = (t * 0.45f + idx * 0.27f) % 1f,
            )
        }

        // 5) Query / Preset foreground constellation arcs + home tether lines
        if (hasQuery) {
            val ordered = controller.queryIds.mapNotNull { scene.systemById[it] }
            val cyan = RgbColor.parseHex("#38bdf8")
            for (i in 0 until ordered.lastIndex) {
                val a = ordered[i].currentPos
                val b = ordered[i + 1].currentPos
                val mid = a.plus(b).times(0.5f).normalizeInPlace().times(GALAXY_R0 + 2.35f)
                var prev = a
                val steps = 14
                for (s in 1..steps) {
                    val u = s.toFloat() / steps
                    val omt = 1f - u
                    val cur = Vec3(
                        omt * omt * a.x + 2f * omt * u * mid.x + u * u * b.x,
                        omt * omt * a.y + 2f * omt * u * mid.y + u * u * b.y,
                        omt * omt * a.z + 2f * omt * u * mid.z + u * u * b.z,
                    )
                    pushLineSegment(prev, cur, cyan, 0.72f)
                    prev = cur
                }
            }
            ordered.forEach { sys ->
                pushLineSegment(sys.homePos, sys.currentPos, sys.cluster.def.color, 0.32f, 0.18f)
            }
        }

        // 6) L3/L4/L5 Planet comet-tail orbital trails + L4/L5 planetLinks arcs
        if (!hasQuery && (isSubLv || isL3orL4)) {
            scene.systems.forEach { sys ->
                val inSubActive = isSubLv && sys.subCluster === controller.activeSub
                val isL3Focus = isL3orL4 && controller.activeSystem === sys
                if (!inSubActive && !isL3Focus) return@forEach

                val isCompact = inSubActive && !isL3Focus
                val normal = sys.currentPos.normalized()
                val hemi = smoothstep(-0.18f, 0.26f, normal.dot(camDir))
                val qSys = Quat4.fromUnitVectors(Vec3.UP, normal)
                val uAxis = Vec3.RIGHT.applyQuat(qSys)
                val vAxis = Vec3.FORWARD.applyQuat(qSys)
                val baseOp = if (isCompact) 0.24f * hemi else 0.56f

                sys.planets.forEach { p ->
                    val segs = 40
                    val r = p.currentOrbitR * sys.bodyScale
                    for (k in 0 until segs) {
                        val a0 = (k.toFloat() / segs) * (2f * PI.toFloat())
                        val a1 = ((k + 1).toFloat() / segs) * (2f * PI.toFloat())
                        // Comet-tail fade behind planet's current angle
                        val behind0 = ((p.angle - a0) % (2f * PI.toFloat()) + 2f * PI.toFloat()) % (2f * PI.toFloat())
                        val behind1 = ((p.angle - a1) % (2f * PI.toFloat()) + 2f * PI.toFloat()) % (2f * PI.toFloat())
                        val tail0 = (1f - behind0 / (2f * PI.toFloat())).let { it * it } * 0.85f + 0.15f
                        val tail1 = (1f - behind1 / (2f * PI.toFloat())).let { it * it } * 0.85f + 0.15f
                        val p0 = Vec3(
                            sys.currentPos.x + uAxis.x * cos(a0) * r + vAxis.x * sin(a0) * r,
                            sys.currentPos.y + uAxis.y * cos(a0) * r + vAxis.y * sin(a0) * r,
                            sys.currentPos.z + uAxis.z * cos(a0) * r + vAxis.z * sin(a0) * r,
                        )
                        val p1 = Vec3(
                            sys.currentPos.x + uAxis.x * cos(a1) * r + vAxis.x * sin(a1) * r,
                            sys.currentPos.y + uAxis.y * cos(a1) * r + vAxis.y * sin(a1) * r,
                            sys.currentPos.z + uAxis.z * cos(a1) * r + vAxis.z * sin(a1) * r,
                        )
                        pushLineSegment(p0, p1, p.color, baseOp * tail0, baseOp * tail1)
                    }
                }

                // L4/L5 planet-to-planet dynamic relation arcs
                if (isL3Focus) {
                    sys.def.planetLinks.forEach { (idxA, idxB) ->
                        if (idxA in sys.planets.indices && idxB in sys.planets.indices) {
                            val pa = sys.planets[idxA].worldPos
                            val pb = sys.planets[idxB].worldPos
                            val mid = pa.plus(pb).times(0.5f).addScaled(normal, 0.45f)
                            var prev = pa
                            for (s in 1..10) {
                                val u = s.toFloat() / 10f
                                val omt = 1f - u
                                val cur = Vec3(
                                    omt * omt * pa.x + 2f * omt * u * mid.x + u * u * pb.x,
                                    omt * omt * pa.y + 2f * omt * u * mid.y + u * u * pb.y,
                                    omt * omt * pa.z + 2f * omt * u * mid.z + u * u * pb.z,
                                )
                                pushLineSegment(prev, cur, sys.cluster.def.color, 0.55f)
                                prev = cur
                            }
                        }
                    }
                }
            }
        }
    }

    private fun drawLines() {
        lineBuf.position(0)
        lineBuf.put(lineData, 0, lineVertCount * LINE_VERT_STRIDE)
        lineBuf.position(0)

        GLES30.glUseProgram(lineProgram)
        GLES30.glUniformMatrix4fv(GLES30.glGetUniformLocation(lineProgram, "uVp"), 1, false, vpMatrix, 0)
        GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, lineVbo)
        GLES30.glBufferSubData(GLES30.GL_ARRAY_BUFFER, 0, lineVertCount * LINE_VERT_STRIDE * 4, lineBuf)
        val stride = LINE_VERT_STRIDE * 4
        enableAttr(lineProgram, "aPos", 3, stride, 0)
        enableAttr(lineProgram, "aCol", 3, stride, 12)
        enableAttr(lineProgram, "aAlpha", 1, stride, 24)
        GLES30.glLineWidth((1.5f * density).coerceIn(1f, 3.5f))
        GLES30.glDrawArrays(GLES30.GL_LINES, 0, lineVertCount)
        disableAttr(lineProgram, "aPos")
        disableAttr(lineProgram, "aCol")
        disableAttr(lineProgram, "aAlpha")
    }

    private fun pushPointSource(
        pos: Vec3,
        col: RgbColor,
        tint: RgbColor,
        size: Float,
        alpha: Float,
        halo: Float,
        coreK: Float,
        seed: Float,
    ) {
        if (pointSourceCount >= MAX_POINT_SOURCES) return
        val o = pointSourceCount * POINT_SOURCE_STRIDE
        pointSourceData[o] = pos.x; pointSourceData[o + 1] = pos.y; pointSourceData[o + 2] = pos.z
        pointSourceData[o + 3] = col.r; pointSourceData[o + 4] = col.g; pointSourceData[o + 5] = col.b
        pointSourceData[o + 6] = tint.r; pointSourceData[o + 7] = tint.g; pointSourceData[o + 8] = tint.b
        pointSourceData[o + 9] = size
        pointSourceData[o + 10] = alpha
        pointSourceData[o + 11] = halo
        pointSourceData[o + 12] = coreK
        pointSourceData[o + 13] = seed
        pointSourceCount++
    }

    private fun buildDynamicPointSources(t: Float, cam: Vec3, camDir: Vec3) {
        pointSourceCount = 0
        val hasQuery = controller.queryIds.isNotEmpty()
        val isL1 = !hasQuery && controller.level == GalaxyNavLevel.GALAXY
        val isL2 = !hasQuery && (controller.level == GalaxyNavLevel.CLUSTER || controller.level == GalaxyNavLevel.SUB)
        val isSubLv = !hasQuery && controller.level == GalaxyNavLevel.SUB
        val isL3orL4 = !hasQuery && (controller.level == GalaxyNavLevel.SYSTEM || controller.level == GalaxyNavLevel.PLANET)
        val bloomG = controller.bloomGain
        val dustG = controller.dustGain
        val warmTint = RgbColor.parseHex("#fff1d6")

        // 1) Galaxy bright central core stars
        scene.clusters.forEach { c ->
            val facing = c.currentUnit.dot(camDir)
            val hemi = smoothstep(-0.22f, 0.28f, facing)
            val focus = when {
                hasQuery || isL3orL4 -> 0f
                isL2 -> if (c === controller.activeCluster) 1f else 0f
                else -> 1f
            }
            val vis = (focus * hemi).coerceIn(0f, 1f)
            val isActiveGal = isL2 && c === controller.activeCluster
            val centerEnergy = (if (isL1) 0.95f else if (isActiveGal) 0.85f else 0.42f) * bloomG
            val alpha = 0.10f * hemi + (centerEnergy - 0.10f * hemi) * vis
            if (alpha > 0.01f) {
                pushPointSource(
                    pos = c.currentPos,
                    col = c.def.color.lerp(RgbColor.DIM, (1f - vis) * 0.88f),
                    tint = warmTint.lerp(RgbColor.DIM, (1f - vis) * 0.80f),
                    size = 1.5f * c.def.scaleFactor * sqrt(c.scale),
                    alpha = alpha,
                    halo = 0.60f,
                    coreK = 360f,
                    seed = galaxySeededRand(c.def.id),
                )
            }
        }

        // 2) Sub-cluster bright centers
        scene.subClusters.forEach { sc ->
            val scNormal = sc.currentPos.normalized()
            val hemi = smoothstep(-0.22f, 0.28f, scNormal.dot(camDir))
            if (sc.wCur * hemi <= 0.02f) return@forEach
            val vis = (max(0.05f, sc.wCur) * hemi).coerceIn(0f, 1f)
            val isInActiveL2 = isL2 && sc.cluster === controller.activeCluster
            val sz = 0.62f * sc.def.subScale * (if (isInActiveL2) min(GALAXY_L2_SCALE * 1.44f, sc.cloudScale) else 1.0f)
            val alpha = (0.05f * hemi + ((if (isL1) 0.62f else 0.70f) - 0.05f * hemi) * vis) * (0.6f + dustG * 0.5f)
            pushPointSource(
                pos = sc.currentPos,
                col = sc.cluster.def.color.lerp(RgbColor.DIM, (1f - vis) * 0.88f),
                tint = warmTint.lerp(RgbColor.DIM, (1f - vis) * 0.80f),
                size = sz,
                alpha = alpha,
                halo = 0.50f,
                coreK = 300f,
                seed = 0.5f,
            )
        }

        // 3) Star systems + blackholes + ghost seeds + planets + asteroid belt + satellites
        scene.systems.forEach { sys ->
            val normal = sys.currentPos.normalized()
            val hemi = smoothstep(-0.18f, 0.26f, normal.dot(camDir))
            val inQuery = hasQuery && controller.queryIds.contains(sys.def.id)
            val inL2Active = isL2 && sys.cluster === controller.activeCluster
            val inSubActive = isSubLv && sys.subCluster === controller.activeSub
            val isL3Focus = isL3orL4 && controller.activeSystem === sys
            val sysTier = if (inL2Active) controller.tierInfo('y', sys.cluster, sys.subCluster) else null
            val isDirectStar = sysTier != null && sysTier.first == "in" && sysTier.second == 1
            val isNextTierStar = sysTier != null && sysTier.first == "in" && sysTier.second == 2
            val topSub = sys.subCluster.chainSubs.firstOrNull()
            val isTopRep = topSub != null && topSub.allSystems.firstOrNull() === sys
            val subRep = sys.subCluster.directSystems.firstOrNull() === sys
            val denseGalaxy = sys.cluster.systems.size > 10
            val crowdDamp = 1f / sqrt(max(1f, sys.subCluster.allSystems.size * 0.45f))

            val focusWeight = when {
                hasQuery -> if (inQuery) 1.0f else 0.0f
                isL3orL4 -> if (isL3Focus) 1.0f else 0.0f
                isL2 -> when {
                    !inL2Active -> 0.0f
                    isDirectStar -> 1.0f
                    isNextTierStar -> if (denseGalaxy) (if (subRep) 0.72f else 0.34f) else 0.92f
                    else -> if (denseGalaxy) 0.16f else 0.55f
                }
                else -> if (!denseGalaxy || isTopRep) 1.0f else 0.24f
            }
            val vis = (focusWeight * hemi).coerceIn(0f, 1f)
            val hideDeep = (isL1 && sys.subCluster.depth >= 3) ||
                (inL2Active && sysTier != null && sysTier.first == "in" && sysTier.second >= 3)
            val presence = if (hideDeep) 0f else hemi

            if (sys.def.isBlackhole) {
                // Relativistic accretion ring as dense luminous point ring
                if (presence > 0.02f || vis > 0.02f || inQuery) {
                    val qSys = Quat4.fromUnitVectors(Vec3.UP, normal)
                    val uAxis = Vec3.RIGHT.applyQuat(qSys)
                    val vAxis = Vec3.FORWARD.applyQuat(qSys)
                    val ringPts = 28
                    val diskR = sys.def.size * 1.45f * sys.bodyScale
                    for (rp in 0 until ringPts) {
                        val ang = (rp.toFloat() / ringPts) * (2f * PI.toFloat()) + t * 0.8f
                        val band = 1f + ((rp % 3) - 1) * 0.16f
                        val rPos = Vec3(
                            sys.currentPos.x + (uAxis.x * cos(ang) + vAxis.x * sin(ang)) * diskR * band,
                            sys.currentPos.y + (uAxis.y * cos(ang) + vAxis.y * sin(ang)) * diskR * band,
                            sys.currentPos.z + (uAxis.z * cos(ang) + vAxis.z * sin(ang)) * diskR * band,
                        )
                        val doppler = 0.72f + 0.38f * cos(ang)
                        pushPointSource(
                            pos = rPos,
                            col = RgbColor(min(1f, doppler), min(1f, 0.56f * doppler), min(1f, 0.22f * doppler)),
                            tint = RgbColor.WARM,
                            size = 0.42f,
                            alpha = max(0.35f, vis),
                            halo = 0.55f,
                            coreK = 220f,
                            seed = rp * 0.1f,
                        )
                    }
                }
            } else if (sys.def.isGhost) {
                if (presence > 0.02f || vis > 0.02f) {
                    val qSys = Quat4.fromUnitVectors(Vec3.UP, normal)
                    val displayCol = sys.cluster.def.color.lerp(RgbColor.WHITE, 0.35f)
                    sys.ghostSeedOffsets.forEachIndexed { idx, off ->
                        val worldOff = off.applyQuat(qSys).times(sys.bodyScale)
                        pushPointSource(
                            pos = sys.currentPos.plus(worldOff),
                            col = displayCol,
                            tint = RgbColor.WHITE,
                            size = 0.55f * sys.bodyScale,
                            alpha = max(0.24f, vis * 0.9f),
                            halo = 0.80f,
                            coreK = 120f,
                            seed = 0.3f + idx * 0.2f,
                        )
                    }
                }
            } else {
                val driftRed = sys.def.driftState == "red"
                val drifting = driftRed || sys.def.driftState == "light_red"
                if (drifting || (!hideDeep && (presence > 0.02f || vis > 0.02f)) || inQuery) {
                    val baseEnergy = when {
                        isL1 -> if (!denseGalaxy || isTopRep) 0.54f else 0.18f * crowdDamp
                        inSubActive -> 1.08f
                        inL2Active -> when {
                            isDirectStar -> 0.95f
                            isNextTierStar -> if (denseGalaxy) 0.42f * crowdDamp else 0.78f
                            else -> 0.16f * crowdDamp
                        }
                        isL3Focus -> 1.18f
                        inQuery -> 1.25f
                        else -> 0.32f
                    } * bloomG
                    val optDiam = sys.def.size * when {
                        isL1 -> if (!denseGalaxy || isTopRep) 2.7f else 1.35f
                        inSubActive -> 6.8f
                        inL2Active -> when {
                            isDirectStar -> 5.6f
                            isNextTierStar -> if (denseGalaxy) 2.2f else 3.1f
                            else -> 1.35f
                        }
                        isL3Focus -> 8.0f
                        inQuery -> 7.0f
                        else -> 2.6f
                    }
                    val camD = cam.distanceTo(sys.currentPos)
                    val nearFade = ((camD - 0.8f) / 6.0f).coerceIn(0f, 1f)
                    val dispCol = if (drifting) {
                        if (driftRed) RgbColor.DRIFT_RED else RgbColor.DRIFT_LIGHT
                    } else {
                        sys.cluster.def.color.lerp(RgbColor.DIM, (1f - vis) * 0.88f)
                    }
                    val tintCol = if (drifting) dispCol else sys.starTint.lerp(RgbColor.DIM, (1f - vis) * 0.85f)
                    val finalAlpha = if (drifting) {
                        max(baseEnergy, if (driftRed) 0.85f else 0.55f) * (if (driftRed) 1.4f * (0.92f + 0.14f * sin(t * 2.4f)) else 1.15f)
                    } else {
                        (0.12f * presence + (baseEnergy - 0.12f * presence) * vis) * (0.45f + 0.55f * nearFade)
                    }
                    pushPointSource(
                        pos = sys.currentPos,
                        col = dispCol,
                        tint = tintCol,
                        size = optDiam * sys.bodyScale * (if (drifting) 1.3f else (0.50f + 0.50f * nearFade)),
                        alpha = finalAlpha,
                        halo = if (drifting) 1.0f else if (isL3Focus) 0.80f else 0.55f,
                        coreK = 520f,
                        seed = sys.seed,
                    )
                }
            }

            // Orbiting planets, satellites, and asteroid belt (L3/L4/L5)
            val showPlanets = !hasQuery && (inSubActive || isL3Focus)
            if (showPlanets) {
                val isCompact = inSubActive && !isL3Focus
                val qSys = Quat4.fromUnitVectors(Vec3.UP, normal)
                val uAxis = Vec3.RIGHT.applyQuat(qSys)
                val vAxis = Vec3.FORWARD.applyQuat(qSys)

                sys.planets.forEach { p ->
                    val isActiveP = controller.activePlanet === p
                    pushPointSource(
                        pos = p.worldPos,
                        col = p.color,
                        tint = p.color,
                        size = p.radius * 2.3f * p.scale * sys.bodyScale * (if (isActiveP) 1.25f else 1.0f),
                        alpha = (if (isCompact) 0.80f * max(0.35f, hemi) else 1.0f) * (if (isActiveP) 1.35f else 1.0f),
                        halo = 0.04f, // solid 3D-lit sphere disc
                        coreK = 46f,
                        seed = p.seed,
                    )
                    if (!isCompact) {
                        p.satellites.forEach { sat ->
                            val sx = cos(sat.angle) * sat.orbitR * p.scale * sys.bodyScale
                            val sz = sin(sat.angle) * sat.orbitR * p.scale * sys.bodyScale
                            val sPos = Vec3(
                                p.worldPos.x + uAxis.x * sx + vAxis.x * sz,
                                p.worldPos.y + uAxis.y * sx + vAxis.y * sz,
                                p.worldPos.z + uAxis.z * sx + vAxis.z * sz,
                            )
                            pushPointSource(
                                pos = sPos,
                                col = sat.color,
                                tint = sat.color,
                                size = 0.14f,
                                alpha = if (isActiveP) 1.0f else 0.72f,
                                halo = 0.04f,
                                coreK = 36f,
                                seed = sat.angle,
                            )
                        }
                    }
                }

                // 72-point asteroid belt in L4/L5
                if (isL3Focus) {
                    sys.belt.forEach { rock ->
                        val ang = rock.angle + sys.beltRot
                        val rx = cos(ang) * rock.radius * sys.bodyScale
                        val rz = sin(ang) * rock.radius * sys.bodyScale
                        val ry = rock.y * sys.bodyScale
                        val bPos = Vec3(
                            sys.currentPos.x + uAxis.x * rx + vAxis.x * rz + normal.x * ry,
                            sys.currentPos.y + uAxis.y * rx + vAxis.y * rz + normal.y * ry,
                            sys.currentPos.z + uAxis.z * rx + vAxis.z * rz + normal.z * ry,
                        )
                        pushPointSource(
                            pos = bPos,
                            col = rock.color,
                            tint = rock.color,
                            size = rock.size * 1.4f,
                            alpha = 0.78f,
                            halo = 0.04f,
                            coreK = 34f,
                            seed = rock.angle,
                        )
                    }
                }
            }
        }
    }

    private fun drawPointSources(t: Float) {
        pointSourceBuf.position(0)
        pointSourceBuf.put(pointSourceData, 0, pointSourceCount * POINT_SOURCE_STRIDE)
        pointSourceBuf.position(0)

        val uScale = height.toFloat() / (2f * tan((fovDeg * 0.5f) * (PI.toFloat() / 180f)))
        GLES30.glUseProgram(pointSourceProgram)
        GLES30.glUniformMatrix4fv(GLES30.glGetUniformLocation(pointSourceProgram, "uView"), 1, false, viewMatrix, 0)
        GLES30.glUniformMatrix4fv(GLES30.glGetUniformLocation(pointSourceProgram, "uProj"), 1, false, projMatrix, 0)
        GLES30.glUniform1f(GLES30.glGetUniformLocation(pointSourceProgram, "uScale"), uScale)
        GLES30.glUniform1f(GLES30.glGetUniformLocation(pointSourceProgram, "uTime"), t)
        GLES30.glUniform1f(GLES30.glGetUniformLocation(pointSourceProgram, "uMaxPx"), 140f * density)

        GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, pointSourceVbo)
        GLES30.glBufferSubData(GLES30.GL_ARRAY_BUFFER, 0, pointSourceCount * POINT_SOURCE_STRIDE * 4, pointSourceBuf)

        val stride = POINT_SOURCE_STRIDE * 4
        enableAttr(pointSourceProgram, "aPos", 3, stride, 0)
        enableAttr(pointSourceProgram, "aCol", 3, stride, 12)
        enableAttr(pointSourceProgram, "aTint", 3, stride, 24)
        enableAttr(pointSourceProgram, "aSize", 1, stride, 36)
        enableAttr(pointSourceProgram, "aAlpha", 1, stride, 40)
        enableAttr(pointSourceProgram, "aHalo", 1, stride, 44)
        enableAttr(pointSourceProgram, "aCoreK", 1, stride, 48)
        enableAttr(pointSourceProgram, "aSeed", 1, stride, 52)
        GLES30.glDrawArrays(GLES30.GL_POINTS, 0, pointSourceCount)
        disableAttr(pointSourceProgram, "aPos")
        disableAttr(pointSourceProgram, "aCol")
        disableAttr(pointSourceProgram, "aTint")
        disableAttr(pointSourceProgram, "aSize")
        disableAttr(pointSourceProgram, "aAlpha")
        disableAttr(pointSourceProgram, "aHalo")
        disableAttr(pointSourceProgram, "aCoreK")
        disableAttr(pointSourceProgram, "aSeed")
    }

    private fun projectWorld(pos: Vec3, matrix: FloatArray): Pair<Float, Float>? {
        tmpProjIn[0] = pos.x; tmpProjIn[1] = pos.y; tmpProjIn[2] = pos.z; tmpProjIn[3] = 1f
        Matrix.multiplyMV(tmpProjOut, 0, matrix, 0, tmpProjIn, 0)
        val w = tmpProjOut[3]
        if (w <= 0.1f) return null
        val ndcX = tmpProjOut[0] / w
        val ndcY = tmpProjOut[1] / w
        if (ndcX < -1.15f || ndcX > 1.15f || ndcY < -1.15f || ndcY > 1.15f) return null
        return ((ndcX * 0.5f + 0.5f) * width) to ((0.5f - ndcY * 0.5f) * height)
    }

    private fun computeProjectedLabels(camDir: Vec3): List<GalaxyProjectedLabel> {
        val candidates = ArrayList<GalaxyProjectedLabel>(32)
        val hasQuery = controller.queryIds.isNotEmpty()
        val isL1 = !hasQuery && controller.level == GalaxyNavLevel.GALAXY
        val isL2 = !hasQuery && controller.level == GalaxyNavLevel.CLUSTER
        val isSub = !hasQuery && controller.level == GalaxyNavLevel.SUB
        val isSys = !hasQuery && (controller.level == GalaxyNavLevel.SYSTEM || controller.level == GalaxyNavLevel.PLANET)

        when {
            hasQuery -> {
                controller.queryIds.forEachIndexed { idx, id ->
                    val sys = scene.systemById[id] ?: return@forEachIndexed
                    val pt = projectWorld(sys.currentPos, vpMatrix) ?: return@forEachIndexed
                    candidates += GalaxyProjectedLabel(
                        id = sys.def.id,
                        text = "${idx + 1}. ${sys.def.name}",
                        subText = sys.cluster.def.name,
                        colorArgb = sys.cluster.def.color.toComposeArgb(),
                        screenX = pt.first,
                        screenY = pt.second,
                        priority = 100 - idx,
                        kind = 'y',
                        targetIndex = sys.index,
                        isActive = controller.activeSystem === sys,
                    )
                }
            }
            isL1 -> {
                scene.clusters.forEach { c ->
                    if (c.currentUnit.dot(camDir) < -0.08f) return@forEach
                    val pt = projectWorld(c.currentPos, vpMatrix) ?: return@forEach
                    candidates += GalaxyProjectedLabel(
                        id = c.def.id,
                        text = c.def.name,
                        subText = "${c.subClusters.size} 星团 · ${c.systems.size} 恒星",
                        colorArgb = c.def.color.toComposeArgb(),
                        screenX = pt.first,
                        screenY = pt.second,
                        priority = if (c.def.isGrand) 100 else 90,
                        kind = 'g',
                        targetIndex = c.index,
                        isActive = false,
                    )
                }
            }
            isL2 -> {
                val active = controller.activeCluster
                if (active != null) {
                    active.topSubs.forEach { sc ->
                        if (sc.currentPos.normalized().dot(camDir) < -0.1f) return@forEach
                        val pt = projectWorld(sc.currentPos, vpMatrix) ?: return@forEach
                        candidates += GalaxyProjectedLabel(
                            id = sc.def.id,
                            text = sc.def.name,
                            subText = "${sc.allSystems.size} 恒星",
                            colorArgb = active.def.color.toComposeArgb(),
                            screenX = pt.first,
                            screenY = pt.second,
                            priority = 95,
                            kind = 's',
                            targetIndex = sc.index,
                            isActive = false,
                        )
                    }
                }
            }
            isSub -> {
                val active = controller.activeSub
                if (active != null) {
                    active.children.forEach { child ->
                        val pt = projectWorld(child.currentPos, vpMatrix) ?: return@forEach
                        candidates += GalaxyProjectedLabel(
                            id = child.def.id,
                            text = child.def.name,
                            subText = "${child.allSystems.size} 恒星",
                            colorArgb = child.cluster.def.color.toComposeArgb(),
                            screenX = pt.first,
                            screenY = pt.second,
                            priority = 96,
                            kind = 's',
                            targetIndex = child.index,
                            isActive = false,
                        )
                    }
                    active.directSystems.forEach { sys ->
                        val pt = projectWorld(sys.currentPos, vpMatrix) ?: return@forEach
                        candidates += GalaxyProjectedLabel(
                            id = sys.def.id,
                            text = sys.def.name,
                            subText = "${sys.planets.size} 行星",
                            colorArgb = sys.cluster.def.color.toComposeArgb(),
                            screenX = pt.first,
                            screenY = pt.second,
                            priority = 88,
                            kind = 'y',
                            targetIndex = sys.index,
                            isActive = false,
                        )
                    }
                }
            }
            isSys -> {
                val active = controller.activeSystem
                if (active != null) {
                    projectWorld(active.currentPos, vpMatrix)?.let { pt ->
                        candidates += GalaxyProjectedLabel(
                            id = active.def.id,
                            text = active.def.name,
                            subText = active.subCluster.def.name,
                            colorArgb = active.cluster.def.color.toComposeArgb(),
                            screenX = pt.first,
                            screenY = pt.second,
                            priority = 100,
                            kind = 'y',
                            targetIndex = active.index,
                            isActive = controller.activePlanet == null,
                        )
                    }
                    active.planets.forEach { p ->
                        val pt = projectWorld(p.worldPos, vpMatrix) ?: return@forEach
                        candidates += GalaxyProjectedLabel(
                            id = "${active.def.id}_p_${p.index}",
                            text = p.name,
                            subText = "行星 ${p.index + 1}",
                            colorArgb = p.color.toComposeArgb(),
                            screenX = pt.first,
                            screenY = pt.second,
                            priority = if (controller.activePlanet === p) 98 else 85,
                            kind = 'p',
                            targetIndex = p.index,
                            isActive = controller.activePlanet === p,
                        )
                    }
                }
            }
        }

        // Greedy 2D collision avoidance
        candidates.sortByDescending { it.priority }
        val accepted = ArrayList<GalaxyProjectedLabel>(min(14, candidates.size))
        val minDx = 92f * density
        val minDy = 34f * density
        val padX = 56f * density
        val padY = 48f * density
        for (c in candidates) {
            if (accepted.size >= 14) break
            if (c.screenX < padX || c.screenX > width - padX || c.screenY < padY || c.screenY > height - padY) continue
            val overlaps = accepted.any { abs(it.screenX - c.screenX) < minDx && abs(it.screenY - c.screenY) < minDy }
            if (!overlaps) accepted += c
        }
        return accepted
    }

    /** Screen-space tap picking respecting the current 4-level hierarchy. */
    fun handleTap(xPx: Float, yPx: Float) {
        val vp = lastVpMatrix
        val hitRadius = 46f * density
        val hitR2 = hitRadius * hitRadius
        val hasQuery = controller.queryIds.isNotEmpty()

        if (hasQuery) {
            var bestSys: SystemRuntime? = null
            var bestD2 = hitR2
            controller.queryIds.forEach { id ->
                val sys = scene.systemById[id] ?: return@forEach
                val pt = projectWorld(sys.currentPos, vp) ?: return@forEach
                val d2 = (pt.first - xPx) * (pt.first - xPx) + (pt.second - yPx) * (pt.second - yPx)
                if (d2 < bestD2) { bestD2 = d2; bestSys = sys }
            }
            if (bestSys != null) controller.selectSystem(bestSys!!) else controller.selectGalaxy()
            return
        }

        when (controller.level) {
            GalaxyNavLevel.GALAXY -> {
                var bestCluster: ClusterRuntime? = null
                var bestD2 = (68f * density) * (68f * density)
                scene.clusters.forEach { c ->
                    if (c.currentUnit.dot(controller.camDir) < -0.15f) return@forEach
                    val pt = projectWorld(c.currentPos, vp) ?: return@forEach
                    val d2 = (pt.first - xPx) * (pt.first - xPx) + (pt.second - yPx) * (pt.second - yPx)
                    if (d2 < bestD2) { bestD2 = d2; bestCluster = c }
                }
                if (bestCluster != null) controller.selectCluster(bestCluster!!)
            }
            GalaxyNavLevel.CLUSTER -> {
                val active = controller.activeCluster
                if (active != null) {
                    var bestSub: SubClusterRuntime? = null
                    var bestD2 = hitR2
                    active.topSubs.forEach { sc ->
                        val pt = projectWorld(sc.currentPos, vp) ?: return@forEach
                        val d2 = (pt.first - xPx) * (pt.first - xPx) + (pt.second - yPx) * (pt.second - yPx)
                        if (d2 < bestD2) { bestD2 = d2; bestSub = sc }
                    }
                    if (bestSub != null) {
                        controller.selectSub(bestSub!!)
                        return
                    }
                }
                controller.stepUpLevel()
            }
            GalaxyNavLevel.SUB -> {
                val active = controller.activeSub
                if (active != null) {
                    var bestSys: SystemRuntime? = null
                    var bestSysD2 = hitR2
                    active.directSystems.forEach { sys ->
                        val pt = projectWorld(sys.currentPos, vp) ?: return@forEach
                        val d2 = (pt.first - xPx) * (pt.first - xPx) + (pt.second - yPx) * (pt.second - yPx)
                        if (d2 < bestSysD2) { bestSysD2 = d2; bestSys = sys }
                    }
                    var bestChild: SubClusterRuntime? = null
                    var bestChildD2 = hitR2
                    active.children.forEach { child ->
                        val pt = projectWorld(child.currentPos, vp) ?: return@forEach
                        val d2 = (pt.first - xPx) * (pt.first - xPx) + (pt.second - yPx) * (pt.second - yPx)
                        if (d2 < bestChildD2) { bestChildD2 = d2; bestChild = child }
                    }
                    if (bestSys != null && bestSysD2 <= bestChildD2) {
                        controller.selectSystem(bestSys!!)
                        return
                    }
                    if (bestChild != null) {
                        controller.selectSub(bestChild!!)
                        return
                    }
                }
                controller.stepUpLevel()
            }
            GalaxyNavLevel.SYSTEM, GalaxyNavLevel.PLANET -> {
                val active = controller.activeSystem
                if (active != null) {
                    var bestPlanet: PlanetRuntime? = null
                    var bestD2 = hitR2
                    active.planets.forEach { p ->
                        val pt = projectWorld(p.worldPos, vp) ?: return@forEach
                        val d2 = (pt.first - xPx) * (pt.first - xPx) + (pt.second - yPx) * (pt.second - yPx)
                        if (d2 < bestD2) { bestD2 = d2; bestPlanet = p }
                    }
                    if (bestPlanet != null) {
                        controller.selectPlanet(bestPlanet!!)
                        return
                    }
                }
                controller.stepUpLevel()
            }
        }
    }

    private fun uploadStaticBuffer(vbo: Int, data: FloatArray) {
        val fb = ByteBuffer.allocateDirect(data.size * 4).order(ByteOrder.nativeOrder()).asFloatBuffer().apply {
            put(data)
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
            check(ok[0] != 0) { "Shader compile error: ${GLES30.glGetShaderInfoLog(s)}" }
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
        check(ok[0] != 0) { "Program link error: ${GLES30.glGetProgramInfoLog(p)}" }
        GLES30.glDeleteShader(v)
        GLES30.glDeleteShader(f)
        return p
    }

    companion object {
        private const val BACKDROP_VS = """#version 300 es
            uniform mat4 uVp;
            uniform float uSize;
            in vec3 aPos;
            void main() {
                gl_Position = uVp * vec4(aPos, 1.0);
                gl_PointSize = uSize;
            }
        """

        private const val BACKDROP_FS = """#version 300 es
            precision mediump float;
            out vec4 fragColor;
            void main() {
                vec2 q = gl_PointCoord - vec2(0.5);
                if (dot(q, q) > 0.25) discard;
                fragColor = vec4(0.58, 0.64, 0.72, 0.28);
            }
        """

        private const val NODE_GLSL_COMMON = """
            uniform mat4 uView;
            uniform mat4 uProj;
            uniform sampler2D uNodeTex;
            uniform float uTime;
            uniform float uPixelRatio;
            uniform vec3 uCamPos;
            uniform float uCamDist;
            uniform vec3 uCamDir;
            uniform float uDustG;
            uniform float uAmbient;
            uniform float uCloudGain;
            uniform float uShellRot[3];

            in vec3 aPos;
            in vec3 aCol;
            in float aSize;
            in float aAlpha;
            in float aPhase;
            in float aOwner;

            float gHemi = 1.0;

            vec4 placeNode(vec3 p) {
                if (aOwner >= 0.0) {
                    int idx = int(aOwner + 0.5);
                    int cx = idx % 512;
                    int cy = (idx / 512) * 3;
                    vec4 n0 = texelFetch(uNodeTex, ivec2(cx, cy), 0);
                    vec4 n1 = texelFetch(uNodeTex, ivec2(cx, cy + 1), 0);
                    gHemi = n1.y;
                    return vec4(n0.xyz + p * n0.w, n1.x);
                }
                float ang = aOwner > -1.5 ? uShellRot[0] : (aOwner > -2.5 ? uShellRot[1] : uShellRot[2]);
                float c = cos(ang);
                float s = sin(ang);
                return vec4(c * p.x + s * p.z, p.y, -s * p.x + c * p.z, -1.0);
            }

            float depthN(vec3 wp) {
                return clamp((distance(wp, uCamPos) - (uCamDist - 18.20)) / 36.40, 0.0, 1.0);
            }
        """

        private const val GRAVITY_VS = """#version 300 es
            $NODE_GLSL_COMMON
            out vec3 vColor;
            out float vAlpha;
            void main() {
                vec4 wp = placeNode(aPos);
                float a;
                if (wp.w >= 0.0) {
                    float keep = mix(0.22, 1.0, smoothstep(0.08, 0.40, wp.w)) * mix(0.25, 1.0, gHemi);
                    if (fract(aPhase * 7.137) > keep) {
                        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
                        gl_PointSize = 0.0;
                        return;
                    }
                    a = (0.06 * mix(0.35, 1.0, gHemi) + 0.84 * wp.w) * aAlpha * uCloudGain;
                } else {
                    float f = dot(normalize(wp.xyz), uCamDir);
                    a = (0.26 + 0.55 * smoothstep(-0.28, 0.35, f) + 0.24 * (1.0 - abs(f))) * aAlpha * uDustG * uAmbient;
                }
                float dn = depthN(wp.xyz);
                a *= mix(1.18, 0.42, dn);
                vColor = mix(aCol * vec3(1.06, 1.0, 0.92), aCol * vec3(0.78, 0.88, 1.08), dn);
                vec4 mv = uView * vec4(wp.xyz, 1.0);
                float px = aSize * uPixelRatio * (175.0 / max(-mv.z, 1.0));
                float minPx = 1.35 * uPixelRatio;
                float maxPx = 5.5 * uPixelRatio;
                a *= 0.88 + 0.12 * sin(uTime * 1.3 + aPhase);
                a *= clamp(px / minPx, 0.0, 1.0);
                a *= mix(1.0, min(1.0, maxPx / max(px, 0.001)), 0.7);
                if (a < 0.004) {
                    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
                    gl_PointSize = 0.0;
                    return;
                }
                vAlpha = a;
                gl_PointSize = clamp(px, minPx, maxPx);
                gl_Position = uProj * mv;
            }
        """

        private const val GRAVITY_FS = """#version 300 es
            precision mediump float;
            in vec3 vColor;
            in float vAlpha;
            out vec4 fragColor;
            void main() {
                vec2 q = gl_PointCoord - vec2(0.5);
                float d2 = dot(q, q);
                if (d2 > 0.25) discard;
                float core = exp(-d2 * 46.0);
                float glow = exp(-d2 * 12.0) * (1.0 - d2 * 4.0);
                vec3 col = mix(vColor, vec3(1.0), core * 0.28);
                fragColor = vec4(col * (core * 0.95 + glow * 0.22) * vAlpha, 1.0);
            }
        """

        private const val HAZE_VS = """#version 300 es
            $NODE_GLSL_COMMON
            uniform float uMaxHazePx;
            out vec3 vColor;
            out float vAlpha;
            void main() {
                vec4 wp = placeNode(aPos);
                float a = aAlpha * smoothstep(0.10, 0.55, wp.w) * uCloudGain;
                float dn = depthN(wp.xyz);
                a *= mix(1.1, 0.5, dn) * (0.92 + 0.08 * sin(uTime * 0.6 + aPhase));
                vec4 mv = uView * vec4(wp.xyz, 1.0);
                float px = aSize * uPixelRatio * 520.0 / max(-mv.z, 1.0);
                float cl = min(px, uMaxHazePx);
                a *= (cl * cl) / max(px * px, 1.0) * 0.6 + 0.4 * cl / max(px, 1.0);
                if (a < 0.002) {
                    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
                    gl_PointSize = 0.0;
                    return;
                }
                vColor = mix(aCol, aCol * vec3(0.8, 0.9, 1.1), dn);
                vAlpha = a;
                gl_PointSize = cl;
                gl_Position = uProj * mv;
            }
        """

        private const val HAZE_FS = """#version 300 es
            precision mediump float;
            in vec3 vColor;
            in float vAlpha;
            out vec4 fragColor;
            void main() {
                vec2 q = gl_PointCoord - vec2(0.5);
                float d2 = dot(q, q) * 4.0;
                if (d2 > 1.0) discard;
                float g = exp(-d2 * 3.2) * (1.0 - d2);
                fragColor = vec4(vColor * g * vAlpha, 1.0);
            }
        """

        private const val LINE_VS = """#version 300 es
            uniform mat4 uVp;
            in vec3 aPos;
            in vec3 aCol;
            in float aAlpha;
            out vec3 vCol;
            out float vAlpha;
            void main() {
                gl_Position = uVp * vec4(aPos, 1.0);
                vCol = aCol;
                vAlpha = aAlpha;
            }
        """

        private const val LINE_FS = """#version 300 es
            precision mediump float;
            in vec3 vCol;
            in float vAlpha;
            out vec4 fragColor;
            void main() {
                fragColor = vec4(vCol, vAlpha);
            }
        """

        private const val POINT_SOURCE_VS = """#version 300 es
            uniform mat4 uView;
            uniform mat4 uProj;
            uniform float uScale;
            uniform float uMaxPx;
            in vec3 aPos;
            in vec3 aCol;
            in vec3 aTint;
            in float aSize;
            in float aAlpha;
            in float aHalo;
            in float aCoreK;
            in float aSeed;
            out vec3 vCol;
            out vec3 vTint;
            out float vA;
            out float vHalo;
            out float vCoreK;
            out float vSeed;
            out float vPx;
            void main() {
                vec4 mv = uView * vec4(aPos, 1.0);
                float px = aSize * uScale / max(-mv.z, 0.05);
                vCol = aCol;
                vTint = aTint;
                vA = aAlpha * clamp(px / 3.0, 0.0, 1.0);
                vHalo = aHalo;
                vCoreK = aCoreK;
                vSeed = aSeed;
                vPx = clamp(px, 3.0, uMaxPx);
                gl_PointSize = vPx;
                gl_Position = uProj * mv;
            }
        """

        private const val POINT_SOURCE_FS = """#version 300 es
            precision mediump float;
            uniform float uTime;
            in vec3 vCol;
            in vec3 vTint;
            in float vA;
            in float vHalo;
            in float vCoreK;
            in float vSeed;
            in float vPx;
            out vec4 fragColor;
            void main() {
                vec2 p = (gl_PointCoord - 0.5) * 2.0;
                p.y = -p.y;
                float r = length(p);
                if (r >= 1.0) discard;

                float rpx = r * 0.5 * vPx;
                float cr = clamp(0.5 * vPx * 1.9 / sqrt(max(vCoreK, 1.0)), 1.2, 15.0);
                float q = rpx / cr;
                float gaussCore = exp(-q * q);
                float solidCore = 1.0 - smoothstep(0.65, 1.0, q);

                float edge = 1.0 - smoothstep(0.55, 1.0, r);
                float glow = pow(1.0 - r, 3.6) * edge;
                float mid = exp(-r * r * 26.0) * edge;
                float breathe = 1.0 + 0.03 * sin(uTime * 1.7 + vSeed * 40.0);

                vec3 white = mix(mix(vCol, vTint, 0.30), vec3(1.0), 0.36);
                vec3 haloCol = mix(white, vCol, smoothstep(0.0, 0.16, r));

                float solidW = 1.0 - smoothstep(0.10, 0.45, vHalo);
                vec2 pn = p * (0.5 * vPx / cr);
                float zz = sqrt(max(0.0, 1.0 - dot(pn, pn)));
                vec3 nrm = vec3(pn, zz);
                float diff = max(dot(nrm, normalize(vec3(-0.55, 0.60, 0.58))), 0.0);
                float rim = pow(1.0 - zz, 3.0) * 0.35;
                vec3 planetCol = vCol * (0.20 + 1.15 * diff) + vCol * rim;

                vec3 col = white * gaussCore * 1.40 * (1.0 - solidW)
                         + planetCol * solidCore * solidW * 1.25
                         + haloCol * (glow * 0.34 + mid * 0.34) * vHalo;
                col *= vA * breathe;
                col = 1.0 - exp(-col * 1.35);
                fragColor = vec4(col, 1.0);
            }
        """
    }
}
