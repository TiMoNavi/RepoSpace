package com.example.codegraphvolumetric.p4c71ae29

import com.example.codegraphvolumetric.p4c71ae29.visualization.planar2d.*
import com.example.codegraphvolumetric.p4c71ae29.visualization.galaxy3d.GalaxyNebulaDecoder
import com.example.codegraphvolumetric.p4c71ae29.visualization.dependency3d.DependencyAtlasDecoder as SpatialDecoder
import org.junit.Assert.assertEquals
import org.junit.Test

class DriftTest {
    @Test fun decodesOverlayAcrossViews() {
        val red = """{"id":"cli","path":"cli","driftState":"red","driftReasons":["越界"],"driftIds":["d1"]}"""
        fun decode(type: String, fields: String) =
            DiagramJsonDecoder.decode("""{"diagram_type":"$type",$fields}""")
        val arch = decode("architecture", """"components":[$red,{}],"connections":[$red]""") as ArchitectureDiagram
        assertEquals("red", arch.components.first().driftState)
        assertEquals("none", arch.components.last().driftState)
        assertEquals(listOf("越界"), arch.components.first().driftReasons)
        assertEquals(listOf("d1"), arch.connections.single().driftIds)
        assertEquals("red", arch.connections.single().driftState)
        assertEquals("red", (decode("tree", """"nodes":[$red]""") as TreeDiagram).nodes.single().driftState)
        assertEquals("red", (decode("sequence", """"participants":[$red]""") as SequenceDiagram).participants.single().driftState)
        val atlas = """{"graph":{"modules":[$red]},"facts":{"files":[{"path":"cli/x.ts"}]}}"""
        assertEquals("red", DependencyAtlasDecoder.decode(atlas).modules.single().driftState)
        assertEquals("red", SpatialDecoder.decode(atlas).modules.single().driftState)
        val galaxy = GalaxyNebulaDecoder.decode("""{"liveDataset":{"clustersDef":[$red],"stars":[$red]}}""")
        assertEquals("red", galaxy.clusters.single().driftState)
        assertEquals("red", galaxy.stars.single().driftState)
    }
}
