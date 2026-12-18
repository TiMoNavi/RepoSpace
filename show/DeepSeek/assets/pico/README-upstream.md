# Diagram JSON contract

All bundled snapshots inside `assets/diagrams/` mirror the canonical Archify backend endpoints served from `RepoSpace/incremental-graph` (`port 4173`):

1. **3D Spatial Visualizations (all sharing `CelesketchWorkbenchVisuals` dark-fog void + radial tech tabletop)**:
   - `celesketch-3d.json` (`GET /api/diagrams/celesketch-3d.json`): View 1 (`空间工作台`) spatial sketch workbench.
   - `dependency-3d-atlas.json` (`GET /api/diagrams/dependency-3d.json`): View 2 (`3D 依赖`) single canonical tree code dependency fixture decoded by `DependencyAtlasDecoder`, rendered strictly as node-grouped zero-triangle point clouds (`RawMesh(PrimitiveType.POINTS)` + optional `.ply` 3DGS splats) anchored on the tabletop without outer spherical shells.
   - `galaxy-3d.json` (`GET /api/diagrams/galaxy-3d.json`): View 3 (`星系星云`) celestial galaxy knowledge graph decoded by `GalaxyNebulaDecoder`, combining 3 counter-rotating spherical gravity-field visual-deception shells (`GravityFieldShells.kt`) with galaxy-grouped static `RawMesh(PrimitiveType.POINTS)` & `.ply` 3DGS entities.

2. **2D Planar Diagrams**:
   - `functional-architecture.json`, `file-tree.json`, and `local-sequence.json` decoded by `DiagramJsonDecoder.decode(rawJson)`.

At runtime, Views 1, 2, and 3 load their bundled snapshot immediately for zero-latency startup and probe `http://127.0.0.1:4173` / `http://10.0.2.2:4173` / LAN `4173` in the background for live backend synchronization.
