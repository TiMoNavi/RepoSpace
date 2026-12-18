package com.example.codegraphvolumetric.p4c71ae29.visualization.galaxy3d

import kotlin.math.PI
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.math.tan

internal const val GRAVITY_POINT_STRIDE = 10 // x, y, z, r, g, b, size, alpha, phase, owner
internal const val HAZE_POINT_STRIDE = 10    // x, y, z, r, g, b, size, alpha, phase, owner

internal val GALAXY_SHELL_RADII = floatArrayOf(GALAXY_R0 * 0.80f, GALAXY_R0 * 1.00f, GALAXY_R0 * 1.28f)
internal val GALAXY_SHELL_SIGMAS = floatArrayOf(GALAXY_R0 * 0.045f, GALAXY_R0 * 0.060f, GALAXY_R0 * 0.070f)
internal val GALAXY_SHELL_SHARES = floatArrayOf(0.26f, 0.44f, 0.30f)
internal val GALAXY_SHELL_SPINS = floatArrayOf(0.032f, -0.020f, 0.012f)
internal val INNER_ARC_SHELL_RADII = floatArrayOf(GALAXY_R0 * 0.76f, GALAXY_R0 * 0.60f, GALAXY_R0 * 0.45f)

private val SPECTRAL_TINTS = arrayOf(
    RgbColor.parseHex("#ffffff"),
    RgbColor.parseHex("#fff1d6"),
    RgbColor.parseHex("#ffe0a8"),
    RgbColor.parseHex("#ffd0a0"),
    RgbColor.parseHex("#e6f0ff"),
)

private val PLANET_PALETTE = arrayOf(
    RgbColor.parseHex("#67e8f9"),
    RgbColor.parseHex("#a78bfa"),
    RgbColor.parseHex("#fcd34d"),
    RgbColor.parseHex("#6ee7b7"),
    RgbColor.parseHex("#f472b6"),
    RgbColor.parseHex("#93c5fd"),
)

private val SHELL_DUST_PALETTE = arrayOf(
    RgbColor.parseHex("#8b99b0"),
    RgbColor.parseHex("#9fd4f5"),
    RgbColor.parseHex("#f3d9ad"),
    RgbColor.parseHex("#b9b2ee"),
    RgbColor.parseHex("#a6dcc6"),
)

private val ROCK_TINTS = arrayOf(
    RgbColor.parseHex("#9aa6b4"),
    RgbColor.parseHex("#b0a290"),
    RgbColor.parseHex("#8e99a8"),
    RgbColor.parseHex("#b8aa98"),
    RgbColor.parseHex("#a2a8b0"),
)

internal class SpiralDisk(
    val arms: Int,
    val b: Float,
    val phase: Float,
    val r0: Float,
    val rd: Float,
    val diskX: Vec3,
    val diskZ: Vec3,
    val diskN: Vec3,
) {
    fun at(r: Float, arm: Int, dTheta: Float, y: Float): Vec3 {
        val th = phase + arm * (2f * PI.toFloat()) / arms + ln(max(r, 1e-3f) / r0) / b + dTheta
        val c = cos(th) * r
        val s = sin(th) * r
        return Vec3(
            diskX.x * c + diskZ.x * s + diskN.x * y,
            diskX.y * c + diskZ.y * s + diskN.y * y,
            diskX.z * c + diskZ.z * s + diskN.z * y,
        )
    }

    fun flat(r: Float, th: Float, y: Float): Vec3 {
        val c = cos(th) * r
        val s = sin(th) * r
        return Vec3(
            diskX.x * c + diskZ.x * s + diskN.x * y,
            diskX.y * c + diskZ.y * s + diskN.y * y,
            diskX.z * c + diskZ.z * s + diskN.z * y,
        )
    }
}

internal class RingBasis(
    val u: Vec3,
    val v: Vec3,
    val n: Vec3,
    val phase: Float,
)

internal class AsteroidDot(
    val angle: Float,
    val radius: Float,
    val y: Float,
    val size: Float,
    val color: RgbColor,
)

internal class SatelliteRuntime(
    val orbitR: Float,
    var angle: Float,
    val speed: Float,
    val color: RgbColor,
)

internal class PlanetRuntime(
    val index: Int,
    val name: String,
    val system: SystemRuntime,
    val color: RgbColor,
    val radius: Float,
    val seed: Float,
    val fullOrbitR: Float,
    val compactOrbitR: Float,
    var currentOrbitR: Float,
    var angle: Float,
    val orbitSpeed: Float,
    var scale: Float = 0.56f,
    val worldPos: Vec3 = Vec3(),
    val satellites: List<SatelliteRuntime>,
)

internal class SystemRuntime(
    val index: Int,
    val def: GalaxySystemDef,
    val cluster: ClusterRuntime,
    val subCluster: SubClusterRuntime,
    val starTint: RgbColor,
    val seed: Float,
    val homeUnit: Vec3,
    val homeRadial: Float,
    val homePos: Vec3,
    val currentPos: Vec3,
    val targetPos: Vec3,
    val chainSubs: List<SubClusterRuntime>,
    val szK: Float,
    val planets: MutableList<PlanetRuntime> = ArrayList(),
    val belt: List<AsteroidDot>,
    var wCur: Float = 0.5f,
    var dustScale: Float = 1.0f,
    var bodyScale: Float = 0.8f,
    var beltRot: Float = 0f,
    var nodeIndex: Int = -1,
    val ghostSeedOffsets: List<Vec3> = if (def.isGhost) {
        listOf(
            Vec3(-0.19f, 0.09f, -0.13f),
            Vec3(0.19f, -0.06f, 0.14f),
            Vec3(-0.11f, -0.15f, 0.17f),
            Vec3(0.13f, 0.16f, -0.14f),
        )
    } else {
        emptyList()
    },
)

internal class SubClusterRuntime(
    val index: Int,
    val def: GalaxySubGroupDef,
    val cluster: ClusterRuntime,
    val parent: SubClusterRuntime?,
    val depth: Int,
    val homeUnit: Vec3,
    val homePos: Vec3,
    val currentPos: Vec3,
    val targetPos: Vec3,
    val ringBasis: RingBasis,
    val chainSubs: List<SubClusterRuntime>,
    val children: MutableList<SubClusterRuntime> = ArrayList(),
    val directSystems: MutableList<SystemRuntime> = ArrayList(),
    val allSystems: MutableList<SystemRuntime> = ArrayList(),
    var wCur: Float = 0.8f,
    var cloudScale: Float = 1.0f,
    var nodeIndex: Int = -1,
)

internal class InternalArcRuntime(
    val containerId: String?,
    val fromSub: SubClusterRuntime?,
    val toSub: SubClusterRuntime?,
    val fromSys: SystemRuntime?,
    val toSys: SystemRuntime?,
    val color: RgbColor,
    val shellR: Float,
    val baseOpacity: Float,
) {
    fun fromPos(): Vec3 = fromSub?.currentPos ?: fromSys?.currentPos ?: Vec3()
    fun toPos(): Vec3 = toSub?.currentPos ?: toSys?.currentPos ?: Vec3()
}

internal class ClusterRuntime(
    val index: Int,
    val def: GalaxyClusterDef,
    val homeUnit: Vec3,
    val currentUnit: Vec3,
    val targetUnit: Vec3,
    val cDr: Float,
    val centerPos: Vec3,
    val currentPos: Vec3,
    val rd: Float,
    val axX: Vec3,
    val axZ: Vec3,
    val spiral: SpiralDisk,
    val subClusters: MutableList<SubClusterRuntime> = ArrayList(),
    val topSubs: MutableList<SubClusterRuntime> = ArrayList(),
    val systems: MutableList<SystemRuntime> = ArrayList(),
    val internalArcs: MutableList<InternalArcRuntime> = ArrayList(),
    var wCur: Float = 1.0f,
    var scale: Float = 1.0f,
    var weight01: Float = 1.0f,
    var nodeIndex: Int = -1,
)

internal class GalaxyArcRuntime(
    val from: ClusterRuntime,
    val to: ClusterRuntime,
    val color: RgbColor,
    val shellR: Float,
    val strength01: Float,
)

internal class RedViolationRuntime(
    val from: SystemRuntime,
    val to: SystemRuntime,
    val shellR: Float,
    val label: String,
)

internal class GravityFieldNode(
    val kind: Char, // 'g' | 's' | 'y'
    val cluster: ClusterRuntime?,
    val sub: SubClusterRuntime?,
    val system: SystemRuntime?,
    val home: Vec3,
    val h: Float,
    val mass: Float,
    val color: RgbColor,
    val flat: Boolean,
    var pts: Int = 0,
)

internal class GalaxyNebulaScene(
    val document: GalaxyDocument,
    val clusters: List<ClusterRuntime>,
    val subClusters: List<SubClusterRuntime>,
    val systems: List<SystemRuntime>,
    val subById: Map<String, SubClusterRuntime>,
    val systemById: Map<String, SystemRuntime>,
    val galaxyArcs: List<GalaxyArcRuntime>,
    val redViolations: List<RedViolationRuntime>,
    val fieldNodes: List<GravityFieldNode>,
    val gravityWells: List<GravityWellSource>,
    val gravityVertices: FloatArray, // stride GRAVITY_POINT_STRIDE
    val gravityPointCount: Int,
    val hazeVertices: FloatArray,    // stride HAZE_POINT_STRIDE
    val hazePointCount: Int,
) {
    val totalPointCount: Int get() = gravityPointCount + hazePointCount
}

internal object GalaxyNebulaSceneBuilder {
    private class XorShift32(seed: Int) {
        private var state: UInt = (seed.toUInt()).let { if (it == 0u) 0x9e3779b9u else it }
        fun nextFloat(): Float {
            var x = state
            x = x xor (x shl 13)
            x = x xor (x shr 17)
            x = x xor (x shl 5)
            state = x
            return (x.toDouble() / 4294967296.0).toFloat()
        }
        fun nextGauss(): Float {
            var u = 0f
            while (u <= 1e-7f) u = nextFloat()
            return sqrt(-2f * ln(u)) * cos(2f * PI.toFloat() * nextFloat())
        }
        fun nextInt(bound: Int): Int = if (bound <= 1) 0 else (nextFloat() * bound).toInt().coerceIn(0, bound - 1)
    }

    private fun makeSpiral(cDef: GalaxyClusterDef, cUnit: Vec3, axX: Vec3, rd: Float): SpiralDisk {
        val inc = cDef.tilt * 0.9f + (galaxySeededRand(cDef.id + "inc") - 0.5f) * 0.5f
        val diskX = axX.copyOf()
        val diskN = cUnit.applyAxisAngle(axX, inc).normalizeInPlace()
        val diskZ = diskX.cross(diskN).normalizeInPlace()
        val arms = if (cDef.isGrand) 3 else 2
        val pitch = 0.14f + galaxySeededRand(cDef.id + "pitch") * 0.05f
        return SpiralDisk(
            arms = arms,
            b = tan(pitch),
            phase = galaxySeededRand(cDef.id + "arm") * (2f * PI.toFloat()),
            r0 = 0.22f * rd,
            rd = rd,
            diskX = diskX,
            diskZ = diskZ,
            diskN = diskN,
        )
    }

    private fun armSlot(sp: SpiralDisk, k: Int, n: Int, seed: String): Vec3 {
        val arm = k % sp.arms
        val onArm = ceil((n - arm).toFloat() / sp.arms).toInt().coerceAtLeast(1)
        val t = (floor(k.toFloat() / sp.arms) + 0.55f) / onArm
        val r = sp.rd * (0.20f + 0.40f * t) * (0.90f + galaxySeededRand(seed) * 0.20f)
        val dTh = (galaxySeededRand(seed + "th") - 0.5f) * 0.85f
        val dy = (galaxySeededRand(seed + "y") - 0.5f) * sp.rd * 0.11f
        return sp.at(r, arm, dTh, dy)
    }

    private fun buildRingBasis(subId: String, homeUnit: Vec3, sp: SpiralDisk): RingBasis {
        val tilt = (galaxySeededRand(subId + "ring") - 0.5f) * 0.5f
        val n = homeUnit.applyAxisAngle(sp.diskX, tilt).normalizeInPlace()
        val u = sp.diskX.projectOnPlane(n).normalizeInPlace()
        val v = n.cross(u).normalizeInPlace()
        return RingBasis(u, v, n, galaxySeededRand(subId + "ph") * (2f * PI.toFloat()))
    }

    fun build(doc: GalaxyDocument, budget: Int = 18_000): GalaxyNebulaScene {
        val clusters = ArrayList<ClusterRuntime>(doc.clusters.size)
        val subClusters = ArrayList<SubClusterRuntime>(64)
        val systems = ArrayList<SystemRuntime>(256)
        val subById = HashMap<String, SubClusterRuntime>(64)
        val systemById = HashMap<String, SystemRuntime>(256)
        val gravityWells = ArrayList<GravityWellSource>(64)

        val beltRng = XorShift32(0x51a7b31d)

        doc.clusters.forEachIndexed { cIdx, cDef ->
            val cUnit = galaxySphToUnit(cDef.latDeg, cDef.lonDeg)
            val cDr = (galaxySeededRand(cDef.id) - 0.5f) * 0.7f
            val rd = 3.0f * cDef.scaleFactor
            val centerPos = cUnit.times(GALAXY_R0 + cDr)
            val qBasis = Quat4.fromUnitVectors(Vec3.UP, cUnit)
            val axX = Vec3.RIGHT.applyQuat(qBasis).normalizeInPlace()
            val axZ = Vec3.FORWARD.applyQuat(qBasis).normalizeInPlace()
            val spiral = makeSpiral(cDef, cUnit, axX, rd)

            gravityWells += GravityWellSource(
                dirX = cUnit.x,
                dirY = cUnit.y,
                dirZ = cUnit.z,
                mass = (0.45f + cDef.scaleFactor * 0.42f + if (cDef.isGrand) 0.35f else 0f),
                r = cDef.color.r,
                g = cDef.color.g,
                b = cDef.color.b,
            )

            val clusterRt = ClusterRuntime(
                index = cIdx,
                def = cDef,
                homeUnit = cUnit.copyOf(),
                currentUnit = cUnit.copyOf(),
                targetUnit = cUnit.copyOf(),
                cDr = cDr,
                centerPos = centerPos.copyOf(),
                currentPos = centerPos.copyOf(),
                rd = rd,
                axX = axX,
                axZ = axZ,
                spiral = spiral,
            )

            fun buildGroup(gDef: GalaxySubGroupDef, gIdx: Int, topCount: Int, parentSub: SubClusterRuntime?) {
                val gHomePos = if (parentSub == null) {
                    centerPos.plus(armSlot(spiral, gIdx, max(1, topCount), gDef.id))
                } else {
                    val nSib = max(1, parentSub.def.childGroups.size)
                    val ring = parentSub.ringBasis
                    val nR = parentSub.def.subScale * (0.45f + 0.12f * sqrt(nSib.toFloat())) + gDef.subScale * 0.30f
                    val nAz = ring.phase + (gIdx.toFloat() / nSib) * (2f * PI.toFloat())
                    val nEl = (galaxySeededRand(gDef.id + "el") - 0.5f) * 0.30f
                    parentSub.homePos
                        .addScaled(ring.u, cos(nEl) * cos(nAz) * nR)
                        .addScaled(ring.v, cos(nEl) * sin(nAz) * nR)
                        .addScaled(ring.n, sin(nEl) * nR)
                }
                val gUnit = gHomePos.normalized()
                val ring = buildRingBasis(gDef.id, gUnit, spiral)
                val chain = ArrayList<SubClusterRuntime>((parentSub?.depth ?: 0) + 1)
                if (parentSub != null) chain.addAll(parentSub.chainSubs)
                val subRt = SubClusterRuntime(
                    index = subClusters.size,
                    def = gDef,
                    cluster = clusterRt,
                    parent = parentSub,
                    depth = (parentSub?.depth ?: 0) + 1,
                    homeUnit = gUnit,
                    homePos = gHomePos.copyOf(),
                    currentPos = gHomePos.copyOf(),
                    targetPos = gHomePos.copyOf(),
                    ringBasis = ring,
                    chainSubs = chain,
                )
                chain.add(subRt)
                if (parentSub != null) parentSub.children += subRt else clusterRt.topSubs += subRt
                clusterRt.subClusters += subRt
                subClusters += subRt
                subById[gDef.id] = subRt

                if (parentSub == null) {
                    gravityWells += GravityWellSource(
                        dirX = gUnit.x,
                        dirY = gUnit.y,
                        dirZ = gUnit.z,
                        mass = 0.22f + min(0.38f, gDef.subScale * 0.30f),
                        r = cDef.color.r,
                        g = cDef.color.g,
                        b = cDef.color.b,
                    )
                }

                val hasChildGroups = gDef.childGroups.isNotEmpty()
                val sysList = gDef.systems
                val nSys = max(1, sysList.size)
                val sysOrder = sysList.indices.sortedByDescending { sysList[it].size }
                val rankOf = IntArray(sysList.size)
                sysOrder.forEachIndexed { rank, origIdx -> rankOf[origIdx] = rank }
                val shellR = gDef.subScale * (0.48f + 0.20f * sqrt(nSys.toFloat())) * (if (hasChildGroups) 0.72f else 1.0f)

                sysList.forEachIndexed { sk, sDef ->
                    val rank = rankOf[sk]
                    val t = if (nSys == 1) 0f else (rank + 0.5f) / nSys * 2f - 1f
                    val sAz = ring.phase + rank * 2.399963f
                    val ringK = sqrt(max(0f, 1f - t * t * 0.86f))
                    var sRr = shellR * (if (nSys == 1) 0f else (0.55f + 0.45f * rank / max(1, nSys - 1))) *
                        (0.92f + 0.16f * galaxySeededRand(sDef.id + "r"))
                    if (sDef.isBlackhole) sRr = shellR * 2.2f
                    var offX = cos(sAz) * ringK * sRr
                    var offZ = sin(sAz) * ringK * sRr
                    var offY = t * sRr * 0.55f
                    if (sDef.isBlackhole) {
                        offX *= 0.35f
                        offZ *= 0.35f
                        offY = -sRr
                    }
                    val homePos = gHomePos
                        .addScaled(ring.u, offX)
                        .addScaled(ring.v, offZ)
                        .addScaled(ring.n, offY)
                    val sUnit = homePos.normalized()
                    val sRadial = homePos.length()
                    val starTint = SPECTRAL_TINTS[(galaxySeededRand(sDef.id + "T") * SPECTRAL_TINTS.size).toInt() % SPECTRAL_TINTS.size]
                    val szK = 0.6f + ((sDef.size - 0.34f) / 0.20f).coerceIn(0f, 1f) * 0.8f

                    val beltInnerR = (1.25f + sDef.planets.size * 0.46f + 0.18f) * szK
                    val belt = List(72) { b ->
                        val rock = ROCK_TINTS[beltRng.nextInt(ROCK_TINTS.size)]
                        val shade = 0.7f + beltRng.nextFloat() * 0.4f
                        AsteroidDot(
                            angle = (b.toFloat() / 72f) * (2f * PI.toFloat()) + (beltRng.nextFloat() - 0.5f) * 0.22f,
                            radius = beltInnerR + (beltRng.nextFloat() - 0.5f) * 0.46f,
                            y = (beltRng.nextFloat() - 0.5f) * 0.18f,
                            size = 0.07f + beltRng.nextFloat() * 0.09f,
                            color = rock.scale(shade),
                        )
                    }

                    val sysRt = SystemRuntime(
                        index = systems.size,
                        def = sDef,
                        cluster = clusterRt,
                        subCluster = subRt,
                        starTint = starTint,
                        seed = galaxySeededRand(sDef.id),
                        homeUnit = sUnit,
                        homeRadial = sRadial,
                        homePos = homePos.copyOf(),
                        currentPos = homePos.copyOf(),
                        targetPos = homePos.copyOf(),
                        chainSubs = subRt.chainSubs,
                        szK = szK,
                        belt = belt,
                    )

                    sDef.planets.forEachIndexed { pIdx, pName ->
                        val fullOrbitR = (1.12f + pIdx * 0.46f) * szK
                        val compactOrbitR = (0.50f + pIdx * 0.16f) * (0.75f + 0.25f * szK)
                        val pColor = PLANET_PALETTE[(cIdx + pIdx * 2) % PLANET_PALETTE.size]
                        val pRadius = 0.165f + (pIdx % 2) * 0.045f
                        val satCount = if (pIdx == 0) 3 else 2
                        val sats = List(satCount) { m ->
                            SatelliteRuntime(
                                orbitR = pRadius * 2.3f + m * 0.11f,
                                angle = (m.toFloat() / satCount) * (2f * PI.toFloat()),
                                speed = 1.6f - m * 0.25f,
                                color = if (m == 0) RgbColor.parseHex("#e0f2fe") else RgbColor.parseHex("#c4b5fd"),
                            )
                        }
                        sysRt.planets += PlanetRuntime(
                            index = pIdx,
                            name = pName,
                            system = sysRt,
                            color = pColor,
                            radius = pRadius,
                            seed = galaxySeededRand(sDef.id + pName + "P"),
                            fullOrbitR = fullOrbitR,
                            compactOrbitR = compactOrbitR,
                            currentOrbitR = compactOrbitR,
                            angle = galaxySeededRand(sDef.id + pName) * (2f * PI.toFloat()),
                            orbitSpeed = 0.26f / (1f + pIdx * 0.35f),
                            satellites = sats,
                        )
                    }

                    subRt.directSystems += sysRt
                    subRt.chainSubs.forEach { it.allSystems += sysRt }
                    clusterRt.systems += sysRt
                    systems += sysRt
                    systemById[sDef.id] = sysRt
                }

                gDef.childGroups.forEachIndexed { childIdx, child ->
                    buildGroup(child, childIdx, gDef.childGroups.size, subRt)
                }
            }

            cDef.groups.forEachIndexed { gIdx, gDef ->
                buildGroup(gDef, gIdx, cDef.groups.size, null)
            }

            var arcCounter = 0
            if (cDef.containerLinks.isNotEmpty()) {
                cDef.containerLinks.forEach { (containerId, pairs) ->
                    pairs.forEach { (aId, bId) ->
                        val fSub = subById[aId]; val tSub = subById[bId]
                        val fSys = systemById[aId]; val tSys = systemById[bId]
                        if ((fSub != null || fSys != null) && (tSub != null || tSys != null)) {
                            clusterRt.internalArcs += InternalArcRuntime(
                                containerId = containerId,
                                fromSub = fSub,
                                toSub = tSub,
                                fromSys = fSys,
                                toSys = tSys,
                                color = cDef.color,
                                shellR = INNER_ARC_SHELL_RADII[arcCounter++ % INNER_ARC_SHELL_RADII.size],
                                baseOpacity = 0.68f,
                            )
                        }
                    }
                }
            } else {
                cDef.internalLinks.forEach { (aId, bId) ->
                    val fSub = subById[aId]; val tSub = subById[bId]
                    val fSys = systemById[aId]; val tSys = systemById[bId]
                    if ((fSub != null || fSys != null) && (tSub != null || tSys != null)) {
                        clusterRt.internalArcs += InternalArcRuntime(
                            containerId = null,
                            fromSub = fSub,
                            toSub = tSub,
                            fromSys = fSys,
                            toSys = tSys,
                            color = cDef.color,
                            shellR = INNER_ARC_SHELL_RADII[arcCounter++ % INNER_ARC_SHELL_RADII.size],
                            baseOpacity = 0.62f,
                        )
                    }
                }
            }

            clusters += clusterRt
        }

        val maxClusterStars = clusters.maxOfOrNull { it.def.starCount + it.systems.size * 18 }?.coerceAtLeast(1) ?: 1
        clusters.forEach { c ->
            c.weight01 = ((c.def.starCount + c.systems.size * 18).toFloat() / maxClusterStars).coerceIn(0.12f, 1.0f)
        }

        // L1 Galaxy-to-Galaxy subtle arcs
        val clusterById = clusters.associateBy { it.def.id }
        val galaxyArcs = ArrayList<GalaxyArcRuntime>()
        if (doc.galaxyLinks.isNotEmpty()) {
            val maxW = doc.galaxyLinks.maxOf { it.weight }.coerceAtLeast(1f)
            doc.galaxyLinks.forEachIndexed { idx, link ->
                val a = clusterById[link.fromId]
                val b = clusterById[link.toId]
                if (a != null && b != null && a !== b) {
                    galaxyArcs += GalaxyArcRuntime(
                        from = a,
                        to = b,
                        color = a.def.color.lerp(b.def.color, 0.5f),
                        shellR = INNER_ARC_SHELL_RADII[idx % INNER_ARC_SHELL_RADII.size],
                        strength01 = (link.weight / maxW).coerceIn(0.2f, 1f),
                    )
                }
            }
        } else if (clusters.size > 1) {
            for (i in clusters.indices) {
                val a = clusters[i]
                val b = clusters[(i + 1) % clusters.size]
                galaxyArcs += GalaxyArcRuntime(
                    from = a,
                    to = b,
                    color = a.def.color.lerp(b.def.color, 0.5f),
                    shellR = INNER_ARC_SHELL_RADII[i % INNER_ARC_SHELL_RADII.size],
                    strength01 = 0.45f,
                )
            }
        }

        // Red Violation arcs
        val redViolations = doc.redViolations.mapIndexedNotNull { idx, rv ->
            val a = systemById[rv.fromId]
            val b = systemById[rv.toId]
            if (a != null && b != null) {
                RedViolationRuntime(
                    from = a,
                    to = b,
                    shellR = INNER_ARC_SHELL_RADII[(rv.shellIdx + idx) % INNER_ARC_SHELL_RADII.size] * 0.88f,
                    label = rv.label,
                )
            } else {
                null
            }
        }

        // =========================================================================
        // Gravity-Field Point Cloud v2 (exact port of Android & Web buildGravityField)
        // =========================================================================
        // Keep outer dust shell sparse (~1/8 of previous share) so it acts as a subtle far-field frame
        val shellBudget = (budget * 0.045f).roundToInt().coerceIn(500, 2600)
        val cell = 0.30f
        val defaultCap = 5
        val grid = HashMap<Long, Int>(16_384)
        fun tryPlace(x: Float, y: Float, z: Float, cap: Int = defaultCap): Boolean {
            val ix = floor(x / cell).toLong() + 512L
            val iy = floor(y / cell).toLong() + 512L
            val iz = floor(z / cell).toLong() + 512L
            val key = ((ix * 1024L) + iy) * 1024L + iz
            val n = grid[key] ?: 0
            if (n >= cap) return false
            grid[key] = n + 1
            return true
        }

        val rng = XorShift32((0x9e3779b9L xor (clusters.size.toLong() * 2654435761L)).toInt())

        val fieldNodes = ArrayList<GravityFieldNode>(clusters.size + subClusters.size + systems.size)
        clusters.forEach { c ->
            c.nodeIndex = fieldNodes.size
            fieldNodes += GravityFieldNode(
                kind = 'g',
                cluster = c,
                sub = null,
                system = null,
                home = c.centerPos.copyOf(),
                h = c.rd * 0.40f,
                mass = c.def.starCount.toFloat(),
                color = c.def.color,
                flat = true,
            )
        }
        subClusters.forEach { sc ->
            sc.nodeIndex = fieldNodes.size
            val kids = sc.children.size + sc.directSystems.size
            val h = (0.44f + 0.05f * sqrt(kids.toFloat())) *
                sc.def.subScale.toDouble().pow(1.3).toFloat() *
                (if (sc.parent != null) 0.8f else 1.0f)
            fieldNodes += GravityFieldNode(
                kind = 's',
                cluster = sc.cluster,
                sub = sc,
                system = null,
                home = sc.homePos.copyOf(),
                h = h,
                mass = sc.def.subScale.pow(3) * 400f,
                color = sc.cluster.def.color,
                flat = false,
            )
        }
        systems.forEach { sys ->
            sys.nodeIndex = fieldNodes.size
            fieldNodes += GravityFieldNode(
                kind = 'y',
                cluster = sys.cluster,
                sub = sys.subCluster,
                system = sys,
                home = sys.homePos.copyOf(),
                h = 0.16f + 0.22f * sys.def.size,
                mass = 20f + sys.def.size * 40f,
                color = sys.cluster.def.color,
                flat = false,
            )
        }

        fun allocateKind(kind: Char, share: Float, minPts: Int, maxPts: Int) {
            val list = fieldNodes.filter { it.kind == kind }
            val tot = list.sumOf { sqrt(it.mass.toDouble()) }.toFloat().coerceAtLeast(1f)
            val pool = (budget - shellBudget) * share
            list.forEach { n ->
                n.pts = (pool * sqrt(n.mass) / tot).roundToInt().coerceIn(minPts, maxPts)
            }
        }
        val scaleBudget = (budget / 18_000f).coerceAtLeast(1f)
        allocateKind('g', 0.56f, (950 * scaleBudget).roundToInt(), (3200 * scaleBudget).roundToInt())
        allocateKind('s', 0.34f, (65 * scaleBudget).roundToInt(), (620 * scaleBudget).roundToInt())
        allocateKind('y', 0.10f, (8 * scaleBudget).roundToInt(), (32 * scaleBudget).roundToInt())

        val maxN = fieldNodes.sumOf { it.pts } + shellBudget + 32
        val gData = FloatArray(maxN * GRAVITY_POINT_STRIDE)
        var gCount = 0
        fun pushGravity(x: Float, y: Float, z: Float, owner: Int, size: Float, col: RgbColor, alpha: Float) {
            if (gCount >= maxN) return
            val base = gCount * GRAVITY_POINT_STRIDE
            gData[base] = x
            gData[base + 1] = y
            gData[base + 2] = z
            gData[base + 3] = col.r
            gData[base + 4] = col.g
            gData[base + 5] = col.b
            gData[base + 6] = size
            gData[base + 7] = alpha
            gData[base + 8] = rng.nextFloat() * (2f * PI.toFloat())
            gData[base + 9] = owner.toFloat()
            gCount++
        }

        fun magnitudeSize(): Float {
            val m = rng.nextFloat().pow(4.2f)
            return 0.12f + m * 0.95f
        }
        fun magnitudeBright(mSize: Float): Float {
            val m = ((mSize - 0.12f) / 0.95f).coerceIn(0f, 1f)
            return 0.45f + 0.55f * rng.nextFloat().pow(1.3f) + m * 0.7f
        }

        val totalOrder = fieldNodes.sumOf { it.pts }
        val order = IntArray(totalOrder)
        var cur = 0
        fieldNodes.forEachIndexed { idx, n ->
            repeat(n.pts) { order[cur++] = idx }
        }
        for (i in order.lastIndex downTo 1) {
            val j = rng.nextInt(i + 1)
            val tmp = order[i]; order[i] = order[j]; order[j] = tmp
        }

        fun samplePlummer(h: Float, maxMult: Float, flat: Boolean): FloatArray? {
            for (tries in 0 until 8) {
                val u = max(0.02f, rng.nextFloat())
                val denom = sqrt((u.toDouble().pow(-2.0 / 3.0) - 1.0).coerceAtLeast(1e-5)).toFloat()
                val r = h / denom
                if (r > maxMult * h) continue
                val a = rng.nextFloat() * (2f * PI.toFloat())
                val v = rng.nextFloat() * 2f - 1f
                val rr = sqrt(max(0f, 1f - v * v))
                val dx = cos(a) * rr * r
                val dy = v * r * (if (flat) GALAXY_FLAT_Y else 1f)
                val dz = sin(a) * rr * r
                return floatArrayOf(r, dx, dy, dz)
            }
            return null
        }

        // Spiral galaxy center close-up sampling (18% bulge / 60% spiral arms / 22% disk)
        val crop = 0.45f
        val zk = 1f / crop
        val armMax = crop * 0.84f
        val diskMax = crop * 0.80f

        for (ni in order) {
            val n = fieldNodes[ni]
            if (n.kind == 'g') {
                val sp = n.cluster!!.spiral
                val rd = sp.rd
                for (attempt in 0 until 6) {
                    var sampled: FloatArray? = null
                    for (tries in 0 until 24) {
                        val u = rng.nextFloat()
                        if (u < 0.18f) {
                            val o = samplePlummer(rd * 0.10f, 3.0f, false) ?: continue
                            if (o[0] > rd * diskMax) continue
                            val vx = (sp.diskX.x * o[1] + sp.diskZ.x * o[3] + sp.diskN.x * o[2] * 0.45f) * zk
                            val vy = (sp.diskX.y * o[1] + sp.diskZ.y * o[3] + sp.diskN.y * o[2] * 0.45f) * zk
                            val vz = (sp.diskX.z * o[1] + sp.diskZ.z * o[3] + sp.diskN.z * o[2] * 0.45f) * zk
                            sampled = floatArrayOf(vx, vy, vz, 0f, o[0] * zk / rd)
                            break
                        } else if (u < 0.78f) {
                            val rnF = 0.06f + (armMax - 0.06f) * rng.nextFloat().pow(1.35f)
                            if (rng.nextFloat() < (rnF / armMax).pow(2.6f)) continue
                            val rF = rnF * rd + rng.nextGauss() * rd * 0.02f
                            val v = sp.at(
                                r = max(0.02f, rF * zk),
                                arm = rng.nextInt(sp.arms),
                                dTheta = rng.nextGauss() * (0.12f + 0.08f * rnF),
                                y = rng.nextGauss() * rd * 0.024f * zk,
                            )
                            sampled = floatArrayOf(v.x, v.y, v.z, 1f, rF * zk / rd)
                            break
                        } else {
                            val rnF = -ln(max(1e-4f, rng.nextFloat())) * 0.17f
                            if (rnF > diskMax) continue
                            val v = sp.flat(rnF * rd * zk, rng.nextFloat() * (2f * PI.toFloat()), rng.nextGauss() * rd * 0.028f * zk)
                            sampled = floatArrayOf(v.x, v.y, v.z, 2f, rnF * zk)
                            break
                        }
                    }
                    val o = sampled ?: break
                    val coreCap = (28 * (budget / 18_000f).coerceAtLeast(1f)).roundToInt().coerceAtMost(96)
                    if (!tryPlace(n.home.x + o[0], n.home.y + o[1], n.home.z + o[2], coreCap)) continue
                    val mSize = magnitudeSize()
                    val mBright = magnitudeBright(mSize)
                    val comp = o[3].toInt()
                    val rn = o[4]
                    val col: RgbColor
                    val bright: Float
                    when (comp) {
                        0 -> {
                            col = n.color.lerp(RgbColor.WARM, 0.78f)
                            bright = 0.80f + 0.35f * (1f - min(1f, rn / 0.45f))
                        }
                        1 -> {
                            col = n.color.lerp(RgbColor.ARM_TINT, 0.18f).lerp(RgbColor.WARM, max(0f, 0.45f - rn) * 0.9f)
                            bright = 0.85f + 0.45f * (1f - min(1f, rn))
                        }
                        else -> {
                            col = n.color.lerp(RgbColor.DUSK, 0.45f)
                            bright = 0.22f
                        }
                    }
                    pushGravity(o[0], o[1], o[2], ni, mSize * (if (comp == 2) 0.8f else 1.0f), col, mBright * bright)
                    break
                }
            } else {
                val maxMult = if (n.kind == 's') 2.4f else 3.0f
                val o = samplePlummer(n.h, maxMult, n.flat) ?: continue
                val core = exp(-(o[0] / n.h).pow(2) * 1.1f)
                val mSize = magnitudeSize()
                val mBright = magnitudeBright(mSize)
                val col = if (n.kind == 's') {
                    n.color.lerp(RgbColor.WHITE, 0.12f + core * 0.30f).lerp(RgbColor.WARM, core * 0.25f)
                } else {
                    n.color.lerp(RgbColor.WARM, 0.25f)
                }
                val radial = if (n.kind == 's') (0.55f + 0.55f * core) else (0.42f + 0.58f * core)
                val kindK = if (n.kind == 's') 1.35f else 0.9f
                pushGravity(o[1], o[2], o[3], ni, mSize * (if (n.kind == 's') 1.05f else 1.0f), col, mBright * radial * kindK)
            }
        }

        // 3 Concentric counter-rotating thick spherical dust shells + gravitational attraction on Layer 1
        val heavyIndices = fieldNodes.indices.filter { idx ->
            val fn = fieldNodes[idx]
            fn.kind == 'g' || (fn.kind == 's' && fn.sub?.parent == null)
        }
        for (li in 0 until 3) {
            val count = (shellBudget * GALAXY_SHELL_SHARES[li]).roundToInt()
            val layerR = GALAXY_SHELL_RADII[li]
            val sigma = GALAXY_SHELL_SIGMAS[li]
            for (k in 0 until count) {
                val u = rng.nextFloat() * 2f - 1f
                val a = rng.nextFloat() * (2f * PI.toFloat())
                val rr = sqrt(max(0f, 1f - u * u))
                val rad = layerR + rng.nextGauss() * sigma
                var px = cos(a) * rr * rad
                var py = u * rad
                var pz = sin(a) * rr * rad
                var owner = -(li + 1)

                if (li == 1) {
                    var best = -1
                    var bestW = 0f
                    for (hi in heavyIndices) {
                        val hn = fieldNodes[hi]
                        val ddx = px - hn.home.x
                        val ddy = py - hn.home.y
                        val ddz = pz - hn.home.z
                        val dist2 = ddx * ddx + ddy * ddy + ddz * ddz
                        val reach = 3.0f * hn.h
                        val w = min(1f, hn.pts / 1800f) * 0.55f * exp(-dist2 / (reach * reach))
                        if (w > bestW) { bestW = w; best = hi }
                    }
                    if (best >= 0 && bestW > 0.05f) {
                        val hn = fieldNodes[best]
                        px += (hn.home.x - px) * bestW
                        py += (hn.home.y - py) * bestW
                        pz += (hn.home.z - pz) * bestW
                        if (bestW > 0.14f) {
                            owner = best
                            px -= hn.home.x
                            py -= hn.home.y
                            pz -= hn.home.z
                        }
                    }
                }
                val mSize = magnitudeSize()
                val mBright = magnitudeBright(mSize)
                val depthK = when (li) { 0 -> 0.55f; 2 -> 0.75f; else -> 1.0f }
                val dustCol = SHELL_DUST_PALETTE[rng.nextInt(SHELL_DUST_PALETTE.size)]
                pushGravity(
                    x = px,
                    y = py,
                    z = pz,
                    owner = owner,
                    size = (0.20f + mSize * 0.75f) * (if (li == 2) 1.15f else 1.0f),
                    col = dustCol,
                    alpha = mBright * 0.8f * depthK,
                )
            }
        }

        // Volumetric Nebula Haze sprites (galaxy cores + spiral arms + top-level sub-cluster halos)
        val hazeList = ArrayList<Float>(4096)
        fun pushHaze(x: Float, y: Float, z: Float, owner: Int, size: Float, col: RgbColor, alpha: Float) {
            hazeList.add(x); hazeList.add(y); hazeList.add(z)
            hazeList.add(col.r); hazeList.add(col.g); hazeList.add(col.b)
            hazeList.add(size); hazeList.add(alpha); hazeList.add(rng.nextFloat() * 6.283f); hazeList.add(owner.toFloat())
        }
        fieldNodes.forEachIndexed { ni, n ->
            if (n.kind == 'g') {
                val sp = n.cluster!!.spiral
                val rd = sp.rd
                repeat(4) {
                    pushHaze(
                        x = rng.nextGauss() * rd * 0.10f,
                        y = rng.nextGauss() * rd * 0.06f,
                        z = rng.nextGauss() * rd * 0.10f,
                        owner = ni,
                        size = rd * (1.05f + rng.nextFloat() * 0.35f),
                        col = n.color.lerp(RgbColor.WARM, 0.6f),
                        alpha = 0.20f,
                    )
                }
                val perArm = 11
                for (arm in 0 until sp.arms) {
                    for (k in 0 until perArm) {
                        val rnF = 0.10f + (armMax * 0.94f - 0.10f) * (k + rng.nextFloat() * 0.7f) / perArm
                        val v = sp.at(rnF * zk * rd, arm, rng.nextGauss() * 0.05f, rng.nextGauss() * rd * 0.035f)
                        pushHaze(
                            x = v.x,
                            y = v.y,
                            z = v.z,
                            owner = ni,
                            size = rd * (0.40f + rng.nextFloat() * 0.15f),
                            col = n.color.lerp(RgbColor.WARM, max(0f, 0.36f - rnF) * 0.8f),
                            alpha = 0.12f,
                        )
                    }
                }
            } else if (n.kind == 's' && n.sub?.parent == null) {
                pushHaze(
                    x = 0f,
                    y = 0f,
                    z = 0f,
                    owner = ni,
                    size = n.h * 4.2f,
                    col = n.color.lerp(RgbColor.WHITE, 0.25f),
                    alpha = 0.30f,
                )
            }
        }

        return GalaxyNebulaScene(
            document = doc,
            clusters = clusters,
            subClusters = subClusters,
            systems = systems,
            subById = subById,
            systemById = systemById,
            galaxyArcs = galaxyArcs,
            redViolations = redViolations,
            fieldNodes = fieldNodes,
            gravityWells = gravityWells,
            gravityVertices = gData.copyOf(gCount * GRAVITY_POINT_STRIDE),
            gravityPointCount = gCount,
            hazeVertices = hazeList.toFloatArray(),
            hazePointCount = hazeList.size / HAZE_POINT_STRIDE,
        )
    }
}
