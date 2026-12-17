import com.archify.pico.ArchifyArchitectureBridge
import com.archify.pico.ArchitectureComponent
import com.archify.pico.ArchitectureDiagram
import java.io.File

// JVM contract check only. Dispatch the same handler signature used by ArchifyArchitecturePanel.
private fun select(diagram: ArchitectureDiagram, id: String): Set<String> {
    var selected: String? = null
    val onComponentSelected: (ArchitectureComponent) -> Unit = { selected = it.id }
    onComponentSelected(diagram.componentsById.getValue(id))
    check(selected == id)
    return diagram.connections.filter { it.to == selected }.map { it.from }.toSet()
}

fun main(args: Array<String>) {
    require(args.size == 2) { "Usage: BridgeSmokeKt architecture.example.json changed.json" }
    val sample = ArchifyArchitectureBridge.fromJson(File(args[0]).readText())
    check(sample.components.map { it.id } == listOf("client", "gateway", "service", "store"))
    check(sample.connections.map { it.from to it.to } == listOf(
        "client" to "gateway", "gateway" to "service", "service" to "store"))
    check(sample.boundaries.single().componentIds == listOf("gateway", "service", "store"))
    check(select(sample, "service") == setOf("gateway"))
    println("Archify example OK: 4 components, 3 connections, service <- gateway")

    val changed = ArchifyArchitectureBridge.fromJson(File(args[1]).readText())
    check(changed.components.map { it.id } == listOf("a", "b", "c", "d"))
    check(changed.connections.map { it.from to it.to } == listOf("a" to "c", "b" to "c"))
    check(select(changed, "c") == setOf("a", "b"))
    check(select(changed, "d").isEmpty())
    println("RepoSpace edit OK: 4 components, 2 connections, c <- a,b")
}
