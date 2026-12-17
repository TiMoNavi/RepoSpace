# Archify PICO Spatial Architecture UI

An isolated Kotlin/Jetpack Compose port of Archify's **architecture** diagram surface. It renders architecture components, connections, and boundaries from structured data in a spatially styled panel. Other Archify diagram types and the existing renderer are unchanged.

## Integration

Copy this directory's `src/main/kotlin` sources into a PICO Spatial UI host module and add the PICO Spatial SDK Spatial UI Foundation dependency, Jetpack Compose Foundation/UI, and Android's built-in `org.json` API. The host owns its window, theme, navigation, and business logic.

```kotlin
val diagram = ArchifyArchitectureBridge.fromJson(jsonString)
ArchifyArchitecturePanel(
    diagram = diagram,
    modifier = Modifier.fillMaxSize(),
    onComponentSelected = { component -> /* connect to host logic */ },
)
```

Input is the existing Archify architecture JSON shape (`diagram_type: "architecture"`, `components`, `connections`, and optional `boundaries` / `meta.viewBox`). Explicit `pos` and `size` values are retained. Grid `row` / `col` and layout spacing are used when coordinates are absent. Connection sides, waypoints, variants, and label placement are carried into the view. The `data/architecture.example.json` file is an example payload.

PICO's `spatialHoverEffect` supplies the headset's native near-hand hover response. The component also lifts on hover/focus, exposes layered backing surfaces, and compresses slightly while pressed. Selection is reported through the callback. These composables do not create a PICO application or spatial window.

## Scope

This directory is standalone and does not change or replace Archify's HTML/SVG renderer, schemas, or other diagram types. The bridge deliberately maps only architecture components, connections, and boundaries. Archify metadata and cards remain available to the caller in its original JSON and are not rendered here.
