package com.example.codegraphvolumetric.p4c71ae29.visualization.galaxy3d

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.acos
import kotlin.math.asin
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

internal enum class GalaxyNavLevel {
    GALAXY,  // L1: Global spherical overview
    CLUSTER, // L2: Spiral galaxy expanded, neighbors pushed aside
    SUB,     // L3: Sub-cluster expanded, direct systems & child sub-clusters spread out
    SYSTEM,  // L4: Star system lifted, full planets + trails + asteroid belt
    PLANET,  // L5: Planet focused + satellites highlighted
}

internal data class GalaxyHudState(
    val level: GalaxyNavLevel = GalaxyNavLevel.GALAXY,
    val activeClusterIndex: Int = -1,
    val activeSubIndex: Int = -1,
    val activeSystemIndex: Int = -1,
    val activePlanetIndex: Int = -1,
    val queryLabel: String = "",
    val querySystemIndices: List<Int> = emptyList(),
    val showLabels: Boolean = true,
)

internal data class GalaxyLabelSlot(
    val slotIndex: Int,
    val id: String,
    val title: String,
    val subtitle: String,
    val colorArgb: Int,
    val kind: Char, // 'g' | 's' | 'y' | 'p'
    val targetIndex: Int,
    val isActive: Boolean,
    val localPosWeb: Vec3,
)

internal const val MAX_GALAXY_LABEL_SLOTS = 12
internal const val DEFAULT_GALAXY_STAGE_YAW = 14f
internal const val DEFAULT_GALAXY_STAGE_PITCH = 12f

internal class GalaxyNebulaController(val scene: GalaxyNebulaScene) {
    // Stage orientation state (replaces Android OrbitCamera so the tabletop hologram rotates to face the user)
    var stageYawDeg: Float = DEFAULT_GALAXY_STAGE_YAW
    var stagePitchDeg: Float = DEFAULT_GALAXY_STAGE_PITCH
    var stageZoom: Float = 1.0f
    var targetStageYawDeg: Float = DEFAULT_GALAXY_STAGE_YAW
    var targetStagePitchDeg: Float = DEFAULT_GALAXY_STAGE_PITCH
    var targetStageZoom: Float = 1.0f

    // Navigation state
    var level: GalaxyNavLevel = GalaxyNavLevel.GALAXY
        private set
    var activeCluster: ClusterRuntime? = null
        private set
    var activeSub: SubClusterRuntime? = null
        private set
    var activeSystem: SystemRuntime? = null
        private set
    var activePlanet: PlanetRuntime? = null
        private set
    var queryIds: List<String> = emptyList()
        private set
    var queryLabel: String = ""
        private set
    var showLabels: Boolean = true

    @Volatile
    var hudSnapshot: GalaxyHudState = GalaxyHudState()
        private set

    private var onHudChanged: ((GalaxyHudState) -> Unit)? = null

    init {
        recomputeTargets()
    }

    fun setHudListener(listener: ((GalaxyHudState) -> Unit)?) {
        onHudChanged = listener
        listener?.invoke(hudSnapshot)
    }

    private fun publishHud() {
        val snap = GalaxyHudState(
            level = level,
            activeClusterIndex = activeCluster?.index ?: -1,
            activeSubIndex = activeSub?.index ?: -1,
            activeSystemIndex = activeSystem?.index ?: -1,
            activePlanetIndex = activePlanet?.index ?: -1,
            queryLabel = queryLabel,
            querySystemIndices = queryIds.mapNotNull { scene.systemById[it]?.index },
            showLabels = showLabels,
        )
        hudSnapshot = snap
        onHudChanged?.invoke(snap)
    }

    fun rotateStageBy(dyawDeg: Float, dpitchDeg: Float) {
        targetStageYawDeg += dyawDeg
        targetStagePitchDeg = (targetStagePitchDeg + dpitchDeg).coerceIn(-24f, 46f)
    }

    fun zoomStageByFactor(factor: Float) {
        if (factor <= 0.01f) return
        targetStageZoom = (targetStageZoom * factor).coerceIn(0.68f, 1.58f)
    }

    /** Rotates the tabletop hologram so `unitDir` smoothly faces the user (+Z). */
    fun orientStageTo(unitDir: Vec3, desiredZoom: Float? = null) {
        val d = unitDir.normalized()
        // In right-handed stage coords (+Z toward user), rotating around Y by -atan2(x, z) brings (x, z) to +Z
        val desiredYaw = (-atan2(d.x, d.z) * (180f / PI.toFloat()))
        var deltaYaw = (desiredYaw - targetStageYawDeg) % 360f
        if (deltaYaw > 180f) deltaYaw -= 360f
        if (deltaYaw < -180f) deltaYaw += 360f
        targetStageYawDeg += deltaYaw

        // Slight pitch tilt so northern/southern hemispheres face comfortably toward seated eye height
        val latDeg = asin(d.y.coerceIn(-0.96f, 0.96f)) * (180f / PI.toFloat())
        targetStagePitchDeg = (10f + latDeg * 0.42f).coerceIn(-22f, 42f)

        if (desiredZoom != null) {
            targetStageZoom = desiredZoom.coerceIn(0.68f, 1.58f)
        }
    }

    fun resetView() {
        selectGalaxy()
        targetStageYawDeg = DEFAULT_GALAXY_STAGE_YAW
        targetStagePitchDeg = DEFAULT_GALAXY_STAGE_PITCH
        targetStageZoom = 1.0f
    }

    fun selectGalaxy() {
        level = GalaxyNavLevel.GALAXY
        activeCluster = null
        activeSub = null
        activeSystem = null
        activePlanet = null
        queryIds = emptyList()
        queryLabel = ""
        targetStageZoom = 1.0f
        recomputeTargets()
    }

    fun selectCluster(cluster: ClusterRuntime) {
        level = GalaxyNavLevel.CLUSTER
        activeCluster = cluster
        activeSub = null
        activeSystem = null
        activePlanet = null
        queryIds = emptyList()
        queryLabel = ""
        orientStageTo(cluster.homeUnit, if (cluster.def.isGrand) 1.18f else 1.26f)
        recomputeTargets()
    }

    fun selectSub(sub: SubClusterRuntime) {
        level = GalaxyNavLevel.SUB
        activeCluster = sub.cluster
        activeSub = sub
        activeSystem = null
        activePlanet = null
        queryIds = emptyList()
        queryLabel = ""
        recomputeTargets()
        orientStageTo(sub.targetPos.normalized(), (1.32f + min(0.18f, (sub.depth - 1) * 0.08f)))
    }

    fun selectSystem(sys: SystemRuntime) {
        level = GalaxyNavLevel.SYSTEM
        activeCluster = sys.cluster
        activeSub = sys.subCluster
        activeSystem = sys
        activePlanet = null
        if (queryIds.isEmpty()) {
            recomputeTargets()
            orientStageTo(sys.homeUnit, 1.38f)
        } else {
            orientStageTo(sys.currentPos.normalized(), 1.24f)
            publishHud()
        }
    }

    fun selectPlanet(planet: PlanetRuntime) {
        level = GalaxyNavLevel.PLANET
        activeCluster = planet.system.cluster
        activeSub = planet.system.subCluster
        activeSystem = planet.system
        activePlanet = planet
        queryIds = emptyList()
        queryLabel = ""
        recomputeTargets()
        orientStageTo(planet.system.homeUnit, 1.48f)
    }

    fun stepUpLevel() {
        if (queryIds.isNotEmpty()) {
            selectGalaxy()
            return
        }
        when (level) {
            GalaxyNavLevel.PLANET -> activeSystem?.let { selectSystem(it) } ?: selectGalaxy()
            GalaxyNavLevel.SYSTEM -> activeSub?.let { selectSub(it) } ?: activeCluster?.let { selectCluster(it) } ?: selectGalaxy()
            GalaxyNavLevel.SUB -> {
                val parent = activeSub?.parent
                if (parent != null) selectSub(parent) else activeCluster?.let { selectCluster(it) } ?: selectGalaxy()
            }
            GalaxyNavLevel.CLUSTER -> selectGalaxy()
            GalaxyNavLevel.GALAXY -> resetView()
        }
    }

    fun runPreset(preset: GalaxyQueryPreset): Boolean {
        val valid = preset.ids.filter { scene.systemById.containsKey(it) }
        if (valid.isEmpty()) return false
        level = GalaxyNavLevel.GALAXY
        activeCluster = null
        activeSub = null
        activeSystem = scene.systemById[valid.first()]
        activePlanet = null
        queryIds = valid
        queryLabel = preset.label
        recomputeTargets()
        return true
    }

    fun runSearch(queryText: String): Boolean {
        val q = queryText.trim().lowercase()
        if (q.isEmpty()) {
            selectGalaxy()
            return true
        }
        val matched = scene.systems.filter { s ->
            s.def.name.lowercase().contains(q) ||
                s.def.starPath.lowercase().contains(q) ||
                s.cluster.def.name.lowercase().contains(q) ||
                s.subCluster.def.name.lowercase().contains(q) ||
                s.def.planets.any { it.lowercase().contains(q) } ||
                s.def.skills.any { it.lowercase().contains(q) }
        }.take(6)
        if (matched.isEmpty()) return false
        level = GalaxyNavLevel.GALAXY
        activeCluster = null
        activeSub = null
        activeSystem = matched.first()
        activePlanet = null
        queryIds = matched.map { it.def.id }
        queryLabel = "检索：$queryText"
        recomputeTargets()
        return true
    }

    fun activeContainerId(): String? {
        if (queryIds.isNotEmpty()) return null
        return when (level) {
            GalaxyNavLevel.CLUSTER -> activeCluster?.def?.id
            GalaxyNavLevel.SUB -> activeSub?.def?.id
            else -> null
        }
    }

    private fun activeContainerIsCluster(): Boolean =
        queryIds.isEmpty() && level == GalaxyNavLevel.CLUSTER && activeCluster != null

    private fun activeContainerIsSub(): Boolean =
        queryIds.isEmpty() && level == GalaxyNavLevel.SUB && activeSub != null

    internal fun tierInfo(kind: Char, cluster: ClusterRuntime, sub: SubClusterRuntime?): Pair<String, Int> {
        val depth = when (kind) {
            'g' -> 0
            's' -> sub!!.depth
            else -> sub!!.depth + 1
        }
        if (activeContainerIsCluster()) {
            val act = activeCluster!!
            if (cluster !== act) return "out" to depth
            return (if (depth == 0) "self" else "in") to depth
        }
        if (activeContainerIsSub()) {
            val act = activeSub!!
            if (cluster !== act.cluster) return "out" to depth
            if (kind == 'g') return "anc" to -act.depth
            val chain = sub!!.chainSubs
            if (chain.contains(act)) {
                val rel = if (kind == 's' && sub === act) "self" else "in"
                return rel to (depth - act.depth)
            }
            if (kind == 's' && act.chainSubs.contains(sub)) {
                return "anc" to (depth - act.depth)
            }
            return "side" to depth
        }
        return "none" to depth
    }

    internal fun nodeWeight(kind: Char, cluster: ClusterRuntime, sub: SubClusterRuntime?, sys: SystemRuntime?): Float {
        if (queryIds.isNotEmpty()) {
            return when (kind) {
                'y' -> if (sys != null && queryIds.contains(sys.def.id)) 1.0f else 0.10f
                'g' -> 0.16f
                else -> 0.12f
            }
        }
        if (level == GalaxyNavLevel.SYSTEM || level == GalaxyNavLevel.PLANET) {
            return if (kind == 'y') (if (sys === activeSystem) 1.0f else 0.10f) else 0.12f
        }
        val (rel, d) = tierInfo(kind, cluster, sub)
        return when (rel) {
            "none" -> when (kind) {
                'g' -> 1.0f
                's' -> if (sub!!.depth == 1) 0.95f else if (sub.depth == 2) 0.40f else 0.08f
                else -> if (sub!!.depth == 1) 0.55f else if (sub.depth == 2) 0.22f else 0.05f
            }
            "out" -> when (kind) { 'g' -> 0.14f; 's' -> 0.10f; else -> 0.08f }
            "self" -> if (kind == 'g') 0.52f else 0.36f
            "anc" -> if (kind == 'g') 0.14f else 0.16f
            "side" -> if (kind == 'y') 0.26f else 0.28f
            else -> when {
                d <= 1 -> 1.0f
                d == 2 -> if (activeContainerIsCluster()) 0.68f else 0.50f
                else -> 0.08f
            }
        }
    }

    internal fun offsetMult(kind: Char, cluster: ClusterRuntime, sub: SubClusterRuntime?, sys: SystemRuntime?): Float {
        val (rel, d) = tierInfo(kind, cluster, sub)
        if (rel == "in") {
            if (d == 1) {
                if (activeContainerIsCluster()) return 1.0f
                return if (kind == 's') GALAXY_SUB_K * 1.25f else GALAXY_SUB_K
            }
            if (d == 2) return if (activeContainerIsCluster()) 0.85f else GALAXY_COMPACT_K
            return 0.36f
        }
        if (rel == "anc") return 0.72f
        if (rel == "side") return 0.85f
        if (kind == 'y') return if (sys?.def?.isBlackhole == true) 1.0f else GALAXY_COMPACT_K
        if (kind == 's' && !activeContainerIsCluster() && !activeContainerIsSub() && sub?.parent != null) return 0.58f
        return 1.0f
    }

    fun recomputeTargets() {
        val hasQuery = queryIds.isNotEmpty()
        val isL2 = !hasQuery && (level == GalaxyNavLevel.CLUSTER || level == GalaxyNavLevel.SUB) && activeCluster != null
        val isL3orL4 = !hasQuery && (level == GalaxyNavLevel.SYSTEM || level == GalaxyNavLevel.PLANET) && activeSystem != null

        var qCenter: Vec3? = null
        var qRight: Vec3? = null
        var qUp: Vec3? = null
        if (hasQuery) {
            val sum = Vec3()
            queryIds.forEach { id ->
                scene.systemById[id]?.let { sum.addScaledInPlace(it.homeUnit, 1f) }
            }
            if (sum.lengthSq() < 0.001f) sum.set(0f, 0f, 1f)
            qCenter = sum.normalizeInPlace()
            val ref = if (abs(qCenter.y) > 0.9f) Vec3.RIGHT else Vec3.UP
            qRight = ref.cross(qCenter).normalizeInPlace()
            qUp = qCenter.cross(qRight).normalizeInPlace()
            orientStageTo(qCenter, 1.18f)
        }

        // 1) Galaxies: elastic yielding when another galaxy is active in L2
        scene.clusters.forEach { c ->
            if (isL2 && c !== activeCluster) {
                val centerU = activeCluster!!.homeUnit
                val dot = c.homeUnit.dot(centerU).coerceIn(-1f, 1f)
                val ang = acos(dot)
                if (ang > 0.001f && ang < 1.75f) {
                    val tan = c.homeUnit.addScaled(centerU, -dot).normalizeInPlace()
                    val pushed = min(ang + (1.75f - ang) * 0.28f, PI.toFloat() - 0.12f)
                    c.targetUnit.setFrom(centerU.times(cos(pushed)).addScaled(tan, sin(pushed)).normalizeInPlace())
                } else {
                    c.targetUnit.setFrom(c.homeUnit)
                }
            } else {
                c.targetUnit.setFrom(c.homeUnit)
            }
        }

        // 2) Sub-clusters
        scene.subClusters.forEach { sc ->
            if (isL2 && sc.cluster === activeCluster) {
                val parT = sc.parent?.targetPos ?: sc.cluster.centerPos
                val parH = sc.parent?.homePos ?: sc.cluster.centerPos
                val mult = GALAXY_L2_SCALE * offsetMult('s', sc.cluster, sc, null)
                sc.targetPos.setFrom(parT.addScaled(sc.homePos.minus(parH), mult))
            } else if (isL2) {
                val centerU = activeCluster!!.homeUnit
                val dot = sc.homeUnit.dot(centerU).coerceIn(-1f, 1f)
                val ang = acos(dot)
                if (ang < 0.0005f) {
                    sc.targetPos.setFrom(sc.homePos)
                } else {
                    val tan = sc.homeUnit.addScaled(centerU, -dot).normalizeInPlace()
                    val newAng = if (ang < 1.72f) min(ang + (1.72f - ang) * 0.28f, PI.toFloat() - 0.12f) else ang
                    val unit = centerU.times(cos(newAng)).addScaled(tan, sin(newAng)).normalizeInPlace()
                    sc.targetPos.setFrom(unit.times(sc.homePos.length()))
                }
            } else if (sc.parent != null) {
                val mult = offsetMult('s', sc.cluster, sc, null)
                sc.targetPos.setFrom(sc.parent.targetPos.addScaled(sc.homePos.minus(sc.parent.homePos), mult))
            } else {
                sc.targetPos.setFrom(sc.homePos)
            }
        }

        // 3) Star systems
        scene.systems.forEach { sys ->
            val qIdx = if (hasQuery) queryIds.indexOf(sys.def.id) else -1
            if (hasQuery && qIdx >= 0 && qCenter != null && qRight != null && qUp != null) {
                val n = queryIds.size
                val t = if (n == 1) 0f else (qIdx.toFloat() / (n - 1)) * 2f - 1f
                val span = min(0.46f, 0.138f * (n - 1))
                val th = t * span
                val arcUp = (cos(t * PI.toFloat() * 0.5f) - 0.52f) * 0.10f
                val dir = qCenter.times(cos(th))
                    .addScaled(qRight, sin(th))
                    .addScaled(qUp, arcUp)
                    .normalizeInPlace()
                sys.targetPos.setFrom(dir.times(GALAXY_R0 + 1.65f))
            } else if (isL2 && sys.cluster === activeCluster) {
                val par = sys.subCluster
                val mult = GALAXY_L2_SCALE * offsetMult('y', sys.cluster, par, sys)
                sys.targetPos.setFrom(par.targetPos.addScaled(sys.homePos.minus(par.homePos), mult))
            } else if (isL2) {
                val centerU = activeCluster!!.homeUnit
                val dot = sys.homeUnit.dot(centerU).coerceIn(-1f, 1f)
                val ang = acos(dot)
                if (ang < 0.0005f) {
                    sys.targetPos.setFrom(sys.homePos)
                } else {
                    val tan = sys.homeUnit.addScaled(centerU, -dot).normalizeInPlace()
                    val newAng = if (ang < 1.72f) min(ang + (1.72f - ang) * 0.28f, PI.toFloat() - 0.12f) else ang
                    val unit = centerU.times(cos(newAng)).addScaled(tan, sin(newAng)).normalizeInPlace()
                    sys.targetPos.setFrom(unit.times(sys.homeRadial))
                }
            } else if (isL3orL4 && activeSystem === sys) {
                sys.targetPos.setFrom(sys.homeUnit.times(GALAXY_R0 + 1.35f))
            } else {
                val par = sys.subCluster
                val mult = offsetMult('y', sys.cluster, par, sys)
                sys.targetPos.setFrom(par.targetPos.addScaled(sys.homePos.minus(par.homePos), mult))
            }
        }

        publishHud()
    }

    /** Advances damped stage transform, galaxy/sub/system positions, scales, weights, and planet orbits. */
    fun step(dtSeconds: Float) {
        val dt = dtSeconds.coerceIn(0.001f, 0.05f)
        val damp = 1f - exp(-dt * 5.6f)

        stageYawDeg += (targetStageYawDeg - stageYawDeg) * damp
        stagePitchDeg += (targetStagePitchDeg - stagePitchDeg) * damp
        stageZoom += (targetStageZoom - stageZoom) * damp

        val hasQuery = queryIds.isNotEmpty()
        val isL1 = !hasQuery && level == GalaxyNavLevel.GALAXY
        val isL2 = !hasQuery && (level == GalaxyNavLevel.CLUSTER || level == GalaxyNavLevel.SUB)
        val isSubLv = !hasQuery && level == GalaxyNavLevel.SUB
        val isL3orL4 = !hasQuery && (level == GalaxyNavLevel.SYSTEM || level == GalaxyNavLevel.PLANET)

        scene.clusters.forEach { c ->
            c.currentUnit.lerpInPlace(c.targetUnit, damp).normalizeInPlace()
            val rad = GALAXY_R0 + c.cDr
            c.currentPos.set(c.currentUnit.x * rad, c.currentUnit.y * rad, c.currentUnit.z * rad)
            val targetW = nodeWeight('g', c, null, null)
            c.wCur += (targetW - c.wCur) * damp
            val targetScale = if (isL2 && c === activeCluster) GALAXY_L2_SCALE else 1.0f
            c.scale += (targetScale - c.scale) * damp
        }

        scene.subClusters.forEach { sc ->
            sc.currentPos.lerpInPlace(sc.targetPos, damp)
            val targetW = nodeWeight('s', sc.cluster, sc, null)
            sc.wCur += (targetW - sc.wCur) * damp
            val isInActiveL2 = isL2 && sc.cluster === activeCluster
            val isActiveSub = isSubLv && sc === activeSub
            val targetSubScale = if (isInActiveL2) {
                GALAXY_L2_SCALE * 0.9f * (if (isActiveSub) 1.75f else max(0.85f, offsetMult('s', sc.cluster, sc, null)))
            } else {
                1.0f
            }
            sc.cloudScale += (targetSubScale - sc.cloudScale) * damp
        }

        scene.systems.forEach { sys ->
            sys.currentPos.lerpInPlace(sys.targetPos, damp)
            val inL2Active = isL2 && sys.cluster === activeCluster
            val inSubActive = isSubLv && sys.subCluster === activeSub
            val isL3Focus = isL3orL4 && activeSystem === sys
            val targetW = nodeWeight('y', sys.cluster, sys.subCluster, sys)
            sys.wCur += (targetW - sys.wCur) * damp
            val targetDustScale = if (inSubActive) 1.6f else if (inL2Active) 0.9f else 1.0f
            sys.dustScale += (targetDustScale - sys.dustScale) * damp
            sys.bodyScale = when {
                isL1 -> 0.82f
                inSubActive || isL3Focus -> 1.06f
                inL2Active -> 0.80f
                else -> 0.74f
            }

            val showPlanets = !hasQuery && (inSubActive || isL3Focus)
            if (showPlanets) {
                val isCompact = inSubActive && !isL3Focus
                val normal = sys.currentPos.normalized()
                val qSys = Quat4.fromUnitVectors(Vec3.UP, normal)
                val uAxis = Vec3.RIGHT.applyQuat(qSys)
                val vAxis = Vec3.FORWARD.applyQuat(qSys)

                sys.planets.forEach { p ->
                    val tgtR = if (isCompact) p.compactOrbitR else p.fullOrbitR
                    p.currentOrbitR += (tgtR - p.currentOrbitR) * damp
                    p.angle += p.orbitSpeed * dt * (if (isCompact) 1.25f else 0.85f)
                    val tgtScale = if (isCompact) 0.56f else if (activePlanet === p) 1.32f else 1.0f
                    p.scale += (tgtScale - p.scale) * damp
                    val lx = cos(p.angle) * p.currentOrbitR * sys.bodyScale
                    val lz = sin(p.angle) * p.currentOrbitR * sys.bodyScale
                    p.worldPos.set(
                        sys.currentPos.x + uAxis.x * lx + vAxis.x * lz,
                        sys.currentPos.y + uAxis.y * lx + vAxis.y * lz,
                        sys.currentPos.z + uAxis.z * lx + vAxis.z * lz,
                    )
                    if (!isCompact) {
                        p.satellites.forEach { sat ->
                            sat.angle += sat.speed * dt
                        }
                    }
                }
                if (isL3Focus) {
                    sys.beltRot += dt * 0.14f
                }
            }
        }
    }

    /** Computes up to MAX_GALAXY_LABEL_SLOTS 3D spatial anchor labels for the current navigation level. */
    fun computeActiveLabelSlots(): List<GalaxyLabelSlot> {
        val out = ArrayList<GalaxyLabelSlot>(MAX_GALAXY_LABEL_SLOTS)
        val hasQuery = queryIds.isNotEmpty()

        when {
            hasQuery -> {
                queryIds.take(MAX_GALAXY_LABEL_SLOTS).forEachIndexed { idx, id ->
                    val sys = scene.systemById[id] ?: return@forEachIndexed
                    out += GalaxyLabelSlot(
                        slotIndex = out.size,
                        id = sys.def.id,
                        title = "${idx + 1}. ${sys.def.name}",
                        subtitle = sys.cluster.def.name,
                        colorArgb = sys.cluster.def.color.toComposeArgb(),
                        kind = 'y',
                        targetIndex = sys.index,
                        isActive = activeSystem === sys,
                        localPosWeb = sys.currentPos.copyOf(),
                    )
                }
            }
            level == GalaxyNavLevel.GALAXY -> {
                scene.clusters.take(MAX_GALAXY_LABEL_SLOTS).forEach { c ->
                    out += GalaxyLabelSlot(
                        slotIndex = out.size,
                        id = c.def.id,
                        title = c.def.name,
                        subtitle = "${c.subClusters.size} 星团 · ${c.systems.size} 恒星",
                        colorArgb = c.def.color.toComposeArgb(),
                        kind = 'g',
                        targetIndex = c.index,
                        isActive = false,
                        localPosWeb = c.currentPos.copyOf(),
                    )
                }
            }
            level == GalaxyNavLevel.CLUSTER -> {
                val active = activeCluster ?: return emptyList()
                active.topSubs.take(MAX_GALAXY_LABEL_SLOTS).forEach { sc ->
                    out += GalaxyLabelSlot(
                        slotIndex = out.size,
                        id = sc.def.id,
                        title = sc.def.name,
                        subtitle = "${sc.allSystems.size} 恒星",
                        colorArgb = active.def.color.toComposeArgb(),
                        kind = 's',
                        targetIndex = sc.index,
                        isActive = false,
                        localPosWeb = sc.currentPos.copyOf(),
                    )
                }
            }
            level == GalaxyNavLevel.SUB -> {
                val active = activeSub ?: return emptyList()
                active.children.forEach { child ->
                    if (out.size >= MAX_GALAXY_LABEL_SLOTS) return@forEach
                    out += GalaxyLabelSlot(
                        slotIndex = out.size,
                        id = child.def.id,
                        title = child.def.name,
                        subtitle = "${child.allSystems.size} 恒星",
                        colorArgb = child.cluster.def.color.toComposeArgb(),
                        kind = 's',
                        targetIndex = child.index,
                        isActive = false,
                        localPosWeb = child.currentPos.copyOf(),
                    )
                }
                active.directSystems.forEach { sys ->
                    if (out.size >= MAX_GALAXY_LABEL_SLOTS) return@forEach
                    out += GalaxyLabelSlot(
                        slotIndex = out.size,
                        id = sys.def.id,
                        title = sys.def.name,
                        subtitle = "${sys.planets.size} 行星",
                        colorArgb = sys.cluster.def.color.toComposeArgb(),
                        kind = 'y',
                        targetIndex = sys.index,
                        isActive = false,
                        localPosWeb = sys.currentPos.copyOf(),
                    )
                }
            }
            level == GalaxyNavLevel.SYSTEM || level == GalaxyNavLevel.PLANET -> {
                val active = activeSystem ?: return emptyList()
                out += GalaxyLabelSlot(
                    slotIndex = out.size,
                    id = active.def.id,
                    title = "★ ${active.def.name}",
                    subtitle = active.subCluster.def.name,
                    colorArgb = active.cluster.def.color.toComposeArgb(),
                    kind = 'y',
                    targetIndex = active.index,
                    isActive = activePlanet == null,
                    localPosWeb = active.currentPos.copyOf(),
                )
                active.planets.forEach { p ->
                    if (out.size >= MAX_GALAXY_LABEL_SLOTS) return@forEach
                    out += GalaxyLabelSlot(
                        slotIndex = out.size,
                        id = "${active.def.id}_p_${p.index}",
                        title = p.name,
                        subtitle = "行星 ${p.index + 1}",
                        colorArgb = p.color.toComposeArgb(),
                        kind = 'p',
                        targetIndex = p.index,
                        isActive = activePlanet === p,
                        localPosWeb = p.worldPos.copyOf(),
                    )
                }
            }
        }
        return out
    }
}
