// Maps the boxes of the IDEAL architecture onto the modules of the real code, with Archify's own
// `resolveMapping` (vendor/archify/modules/code-analysis/lib/diagram-mapping.mjs), the same ownership
// rule Archify uses to put findings onto an authored diagram:
//   - a component whose source is a file claims that file's whole module;
//   - a component whose source is a directory claims the modules under it, the most specific directory
//     deciding for each file, so `src` and `src/lib` never fight over `src/lib`;
//   - a component with no source whose id is a module id maps to that module.
// What a box says about itself (label, explanation, the boundary around it) becomes what the module
// is called and explained as in every functional view. A module no box claims is "not in the ideal".
import { createHash } from 'node:crypto';
import { resolveMapping } from '../../vendor/archify/modules/code-analysis/lib/diagram-mapping.mjs';
import { lookupBinding } from './blueprint-alignment.mjs';

const hash = value => createHash('sha256').update(String(value)).digest('hex');
const posix = value => String(value || '').replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').replace(/\/+$/, '');
const list = value => (Array.isArray(value) ? value : value == null ? [] : [value]).map(String).filter(Boolean);

// CodeGraph -> the plain shape resolveMapping reads.
export function graphForMapping(graph) {
  const modules = [...(graph?.modules?.values?.() || [])].map(mod => ({ id: mod.id, path: mod.path ?? (mod.id === '(root)' ? '' : mod.id) }));
  const fileModules = {};
  for (const file of graph?.files?.keys?.() || []) fileModules[file] = graph.moduleOf(file);
  return { modules, fileModules };
}

function sourcesOf(component, bindings) {
  const binding = lookupBinding(bindings, component, component.label, component.id);
  const paths = [
    ...(Array.isArray(component.sources) ? component.sources.map(ref => ref?.path) : []),
    ...list(binding?.paths), ...list(binding?.targetPaths), ...list(binding?.sourceFile),
  ].map(posix).filter(Boolean);
  return [...new Set(paths)].map(path => ({ path }));
}

function domainOf(diagram, componentId) {
  for (const boundary of diagram?.boundaries || []) {
    if (list(boundary?.wraps).includes(componentId) && boundary?.label) return String(boundary.label);
  }
  return '';
}

export function mapIdealPlan(plan, mappingGraph) {
  const components = Array.isArray(plan?.diagram?.components) ? plan.diagram.components.filter(c => c && c.id) : [];
  const ir = { components: components.map(component => ({ id: String(component.id), sources: sourcesOf(component, plan.bindings) })) };
  const resolved = resolveMapping(ir, mappingGraph, null);
  const byModule = new Map(mappingGraph.modules.map(mod => [mod.id, mod]));
  const claimed = new Set();
  const mapped = components.map(component => {
    const modules = (resolved.get(String(component.id)) || []).filter(id => byModule.has(id));
    modules.forEach(id => claimed.add(id));
    return {
      blueprintId: plan.id,
      componentId: String(component.id),
      label: String(component.label || component.id),
      sublabel: String(component.sublabel || ''),
      explanation: String(component.explanation || '').trim(),
      domain: domainOf(plan.diagram, component.id),
      modules,
    };
  });
  const unmapped = mappingGraph.modules.map(mod => mod.id).filter(id => !claimed.has(id)).sort();
  return { blueprintId: plan.id, title: plan.title || plan.id, source: plan.source || 'published', components: mapped, unmapped };
}

// The features every functional view is drawn from, derived from the ideal. First plan wins a module.
export function idealFeatures(plans, graph) {
  if (!plans?.length || !graph?.modules?.size) return [];
  const mappingGraph = graphForMapping(graph);
  const taken = new Set();
  const features = [];
  for (const plan of plans) {
    for (const component of mapIdealPlan(plan, mappingGraph).components) {
      const modules = component.modules.filter(id => !taken.has(id));
      if (!modules.length) continue;
      modules.forEach(id => taken.add(id));
      features.push({
        id: 'ideal-' + hash(plan.id + '\0' + component.componentId).slice(0, 10),
        label: component.label,
        paths: modules,
        ...(component.domain ? { domain: component.domain } : {}),
        ...(component.explanation ? { summary: component.explanation } : {}),
        source: 'ideal',
        blueprintId: plan.id,
        componentId: component.componentId,
      });
    }
  }
  return features;
}

// For the API and for AI: which box owns which modules, and which modules no box owns.
export function describeIdeal(plans, graph) {
  const mappingGraph = graphForMapping(graph);
  const stats = new Map([...(graph?.modules?.values?.() || [])].map(mod => [mod.id, { files: mod.files ?? null, loc: mod.loc ?? null }]));
  return (plans || []).map(plan => {
    const mapped = mapIdealPlan(plan, mappingGraph);
    return {
      ...mapped,
      diagramKey: plan.diagramKey,
      // The boxes and arrows themselves, so a client that cannot render Archify HTML (PICO, Android) can draw them.
      diagram: plan.diagram,
      unmapped: mapped.unmapped.map(id => ({ id, ...(stats.get(id) || {}) })),
    };
  });
}
