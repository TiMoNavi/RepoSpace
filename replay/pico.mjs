// Input is the current Archify module graph. Never promote missing edges to real connections.
export function architecture(graph) {
  return {
    schema_version: 1,
    diagram_type: 'architecture',
    meta: { title: 'RepoSpace · 模块依赖', output: 'architecture.html', viewBox: [940, 420],
      snapshotId: graph.repository.snapshotId },
    components: graph.modules.map(({ id, label, entry }, index) => ({
      id, type: 'backend', label, sublabel: entry[0],
      pos: [48 + (index % 3) * 324, 80 + Math.floor(index / 3) * 160], size: [188, 92],
    })),
    connections: graph.edges.map(({ from, to, weight }) => ({
      id: `${from}-${to}`, from, to, label: `×${weight}`, variant: 'default',
    })),
  };
}
