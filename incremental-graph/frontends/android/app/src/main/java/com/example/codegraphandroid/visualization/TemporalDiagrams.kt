package com.example.codegraphandroid.visualization

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import org.json.JSONObject
import java.util.GregorianCalendar
import java.util.Locale
import java.util.TimeZone
import kotlin.math.max

data class TimelineDiagram(
    override val envelope: DiagramEnvelope,
    val lanes: List<TimelineLane>,
    val events: List<TimelineEvent>,
    val timezone: String,
    val evidence: String,
    val axisWidth: Float,
) : PlanarDiagram

data class TimelineLane(val id: String, val label: String)

data class TimelineEvent(
    val id: String,
    val epochMillis: Long,
    val timeLabel: String,
    val title: String,
    val detail: String,
    val laneId: String,
    val kind: String,
)

data class WaterfallDiagram(
    override val envelope: DiagramEnvelope,
    val spans: List<WaterfallSpan>,
    val unit: String,
    val evidence: String,
    val axisWidth: Float,
) : PlanarDiagram

data class WaterfallSpan(
    val id: String,
    val name: String,
    val start: Double,
    val duration: Double,
    val parent: String?,
    val status: String,
    val service: String,
    val detail: String,
)

fun decodeTimeline(root: JSONObject, envelope: DiagramEnvelope): TimelineDiagram {
    val laneArray = root.optJSONArray("lanes")
    val lanes = buildList {
        if (laneArray != null) {
            for (index in 0 until laneArray.length()) {
                val lane = laneArray.optJSONObject(index) ?: continue
                add(TimelineLane(lane.optString("id", "lane-$index"), lane.optString("label", "Lane ${index + 1}")))
            }
        }
    }
    val eventArray = root.optJSONArray("events")
    val parsedEvents = buildList {
        if (eventArray != null) {
            for (index in 0 until eventArray.length()) {
                val event = eventArray.optJSONObject(index) ?: continue
                val at = event.optString("at")
                val timestamp = parseIsoOffsetMillis(at) ?: continue
                add(
                    TimelineEvent(
                        id = event.optString("id", "event-$index"),
                        epochMillis = timestamp,
                        timeLabel = at.replace('T', ' ').take(16),
                        title = event.optString("title", "Event ${index + 1}"),
                        detail = event.optString("detail"),
                        laneId = event.optString("lane"),
                        kind = event.optString("kind", "default"),
                    ),
                )
            }
        }
    }
    val resolvedLanes = when {
        lanes.isNotEmpty() -> lanes
        parsedEvents.isEmpty() -> emptyList()
        else -> listOf(TimelineLane("events", "Events"))
    }
    val validLaneIds = resolvedLanes.mapTo(mutableSetOf(), TimelineLane::id)
    val events = parsedEvents.map { event ->
        if (event.laneId in validLaneIds) event else event.copy(laneId = resolvedLanes.first().id)
    }
    return TimelineDiagram(
        envelope = envelope,
        lanes = resolvedLanes,
        events = events,
        timezone = root.optJSONObject("meta")?.optString("timezone")?.takeIf(String::isNotBlank) ?: "UTC",
        evidence = root.optJSONObject("meta")?.optString("evidence").orEmpty(),
        axisWidth = root.optJSONObject("layout")?.optDouble("width", 1400.0)?.toFloat()?.coerceAtLeast(960f) ?: 1400f,
    )
}

fun decodeWaterfall(root: JSONObject, envelope: DiagramEnvelope): WaterfallDiagram {
    val spansArray = root.optJSONArray("spans")
    val spans = buildList {
        if (spansArray != null) {
            for (index in 0 until spansArray.length()) {
                val span = spansArray.optJSONObject(index) ?: continue
                val start = span.optDouble("start", 0.0).coerceAtLeast(0.0)
                val end = span.optDouble("end", Double.NaN)
                val declaredDuration = span.optDouble("duration", Double.NaN)
                val duration = when {
                    end.isFinite() -> (end - start).coerceAtLeast(0.0)
                    declaredDuration.isFinite() -> declaredDuration.coerceAtLeast(0.0)
                    else -> 0.0
                }
                add(
                    WaterfallSpan(
                        id = span.optString("id", "span-$index"),
                        name = span.optString("name", "Span ${index + 1}"),
                        start = start,
                        duration = duration,
                        parent = span.optString("parent").takeIf(String::isNotBlank),
                        status = span.optString("status", "ok"),
                        service = span.optString("service"),
                        detail = span.optString("detail"),
                    ),
                )
            }
        }
    }
    return WaterfallDiagram(
        envelope = envelope,
        spans = spans,
        unit = root.optJSONObject("meta")?.optString("unit")?.takeIf { it in setOf("us", "ms", "s") } ?: "ms",
        evidence = root.optJSONObject("meta")?.optString("evidence").orEmpty(),
        axisWidth = root.optJSONObject("layout")?.optDouble("width", 1280.0)?.toFloat()?.coerceAtLeast(880f) ?: 1280f,
    )
}

@Composable
fun TimelineDiagramView(diagram: TimelineDiagram, modifier: Modifier = Modifier) {
    val cardWidth = 170.dp
    val trackStep = 72.dp
    val axisInset = 8.dp
    val allTimes = diagram.events.map(TimelineEvent::epochMillis)
    val start = allTimes.minOrNull() ?: 0L
    val end = allTimes.maxOrNull() ?: start + 1L
    val laneLayout = remember(diagram) {
        diagram.lanes.map { lane ->
            val laneEvents = diagram.events.filter { it.laneId == lane.id }.sortedBy(TimelineEvent::epochMillis)
            val trackEnds = mutableListOf<Float>()
            val positioned = laneEvents.map { event ->
                val fraction = if (end == start) 0.5f else (event.epochMillis - start).toFloat() / (end - start).toFloat()
                val x = fraction.coerceIn(0f, 1f)
                val center = axisInset.value + x * (diagram.axisWidth - 2 * axisInset.value)
                val left = (center - cardWidth.value / 2).coerceIn(0f, diagram.axisWidth - cardWidth.value)
                val track = trackEnds.indexOfFirst { previousEnd -> left >= previousEnd }
                    .let { if (it < 0) trackEnds.size else it }
                val right = left + cardWidth.value + 8f
                if (track == trackEnds.size) trackEnds.add(right) else trackEnds[track] = right
                Triple(event, center.dp, track)
            }
            lane to (positioned to max(1, trackEnds.size))
        }
    }
    val scrollState = rememberScrollState()

    Column(modifier = modifier.padding(horizontal = 24.dp, vertical = 16.dp)) {
        TemporalSummary(
            title = diagram.envelope.title,
            detail = "${diagram.events.size} 个事件 · ${diagram.lanes.size} 条泳道 · ${diagram.timezone}",
        )
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("时间", modifier = Modifier.width(164.dp), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Box(Modifier.weight(1f).horizontalScroll(scrollState)) {
                AxisLabels(4, Modifier.width(diagram.axisWidth.dp).padding(horizontal = axisInset).padding(bottom = 6.dp)) { tick ->
                    val time = start + ((end - start) * tick / 4)
                    if (diagram.events.isEmpty()) "—" else formatTimelineTick(time, diagram.timezone)
                }
            }
        }
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            laneLayout.forEach { (lane, layout) ->
                val (positioned, trackCount) = layout
                val laneHeight = 52.dp + trackStep * trackCount
                Row(verticalAlignment = Alignment.Top) {
                    Surface(
                        modifier = Modifier.width(164.dp).height(laneHeight).padding(end = 8.dp),
                        shape = RoundedCornerShape(14.dp),
                        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f),
                    ) {
                        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(lane.label, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            Text("${positioned.size} 个事件", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                    Box(Modifier.weight(1f).horizontalScroll(scrollState)) {
                        BoxWithConstraints(Modifier.width(diagram.axisWidth.dp).height(laneHeight)) {
                            val width = maxWidth
                            Canvas(Modifier.fillMaxSize()) {
                                val baselineY = 22.dp.toPx()
                                val inset = axisInset.toPx()
                                drawLine(Color(0xFFB5BBCB), Offset(inset, baselineY), Offset(size.width - inset, baselineY), 2.dp.toPx())
                                (0..4).forEach { tick ->
                                    val x = inset + (size.width - 2 * inset) * tick / 4f
                                    drawLine(Color(0x1F53617B), Offset(x, 0f), Offset(x, size.height), 1.dp.toPx())
                                }
                                positioned.forEach { (event, center, track) ->
                                    val x = center.toPx()
                                    val cardY = (42.dp + trackStep * track).toPx()
                                    val tint = eventTint(event.kind)
                                    drawLine(tint.copy(alpha = 0.65f), Offset(x, baselineY), Offset(x, cardY), 1.5.dp.toPx())
                                    drawCircle(tint, 6.dp.toPx(), Offset(x, baselineY))
                                }
                            }
                            positioned.forEach { (event, center, track) ->
                                val x = (center - cardWidth / 2).coerceIn(0.dp, width - cardWidth)
                                TimelineEventCard(
                                    event,
                                    eventTint(event.kind),
                                    Modifier.offset(x = x, y = 42.dp + trackStep * track).width(cardWidth).height(64.dp),
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun WaterfallDiagramView(diagram: WaterfallDiagram, modifier: Modifier = Modifier) {
    val depths = remember(diagram.spans) {
        val byId = diagram.spans.associateBy(WaterfallSpan::id)
        fun depth(span: WaterfallSpan, visited: Set<String> = emptySet()): Int {
            val parent = span.parent?.let(byId::get) ?: return 0
            if (parent.id in visited || parent.id == span.id) return 0
            return 1 + depth(parent, visited + span.id)
        }
        diagram.spans.associate { it.id to depth(it) }
    }
    val maxEnd = diagram.spans.maxOfOrNull { it.start + it.duration }?.coerceAtLeast(1.0) ?: 1.0
    val colors = MaterialTheme.colorScheme

    BoxWithConstraints(modifier = modifier.padding(horizontal = 24.dp, vertical = 16.dp)) {
        val labelWidth = (maxWidth * 0.27f).coerceIn(180.dp, 280.dp).coerceAtMost(maxWidth * 0.4f)
        val intervals = ((maxWidth - labelWidth) / 96.dp).toInt().coerceIn(1, 5)
        Column(Modifier.fillMaxSize()) {
            TemporalSummary(
                title = diagram.envelope.title,
                detail = listOf("${diagram.spans.size} 个片段", "${formatMagnitude(maxEnd)} ${diagram.unit}", diagram.evidence)
                    .filter(String::isNotBlank).joinToString(" · "),
            )
            Spacer(Modifier.height(12.dp))
            Row(Modifier.fillMaxWidth().height(38.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("执行片段", modifier = Modifier.width(labelWidth), style = MaterialTheme.typography.labelMedium, color = colors.onSurfaceVariant)
                Box(Modifier.weight(1f).fillMaxSize()) {
                    Canvas(Modifier.fillMaxSize()) {
                        val axisY = size.height - 1.dp.toPx()
                        drawLine(Color(0xFFB5BBCB), Offset(0f, axisY), Offset(size.width, axisY), 1.dp.toPx())
                        (0..intervals).forEach { tick ->
                            val x = size.width * tick / intervals
                            drawLine(Color(0x6653617B), Offset(x, axisY - 6.dp.toPx()), Offset(x, axisY), 1.dp.toPx())
                        }
                    }
                    AxisLabels(intervals, Modifier.fillMaxSize()) { tick ->
                        "${formatMagnitude(maxEnd * tick / intervals)} ${diagram.unit}"
                    }
                }
            }
            WaterfallRows(diagram, depths, maxEnd, labelWidth, intervals)
        }
    }
}

@Composable
private fun WaterfallRows(
    diagram: WaterfallDiagram,
    depths: Map<String, Int>,
    maxEnd: Double,
    labelWidth: androidx.compose.ui.unit.Dp,
    intervals: Int,
) {
    val colors = MaterialTheme.colorScheme
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
            diagram.spans.forEach { span ->
                val depth = depths[span.id] ?: 0
                Row(
                    modifier = Modifier.fillMaxWidth().height(72.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(
                        modifier = Modifier.width(labelWidth).padding(start = (depth * 18).dp, end = 12.dp),
                        verticalArrangement = Arrangement.spacedBy(3.dp),
                    ) {
                        Text(
                            text = span.name,
                            style = MaterialTheme.typography.bodyMedium,
                            fontWeight = if (span.parent == null) FontWeight.SemiBold else FontWeight.Medium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            text = listOf(span.service, "${formatMagnitude(span.duration)} ${diagram.unit}", span.status.takeUnless { it == "ok" }).filterNotNull().filter(String::isNotBlank).joinToString(" · "),
                            style = MaterialTheme.typography.labelSmall,
                            color = colors.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    Box(Modifier.weight(1f).height(72.dp)) {
                        Canvas(Modifier.fillMaxSize()) {
                            val barTop = size.height * 0.32f
                            val barHeight = size.height * 0.38f
                            (0..intervals).forEach { tick ->
                                val x = size.width * tick / intervals
                                drawLine(Color(0x1B53617B), Offset(x, 0f), Offset(x, size.height), 1.dp.toPx())
                            }
                            drawLine(Color(0x1853617B), Offset(0f, size.height - 1f), Offset(size.width, size.height - 1f), 1.dp.toPx())
                            val left = (span.start / maxEnd).toFloat().coerceIn(0f, 1f) * size.width
                            val width = (span.duration / maxEnd).toFloat().coerceAtLeast(0.008f) * size.width
                            drawRoundRect(
                                color = spanTint(span.status),
                                topLeft = Offset(left, barTop),
                                size = Size(width.coerceAtMost(size.width - left), barHeight),
                                cornerRadius = androidx.compose.ui.geometry.CornerRadius(7.dp.toPx()),
                            )
                        }
                    }
                }
            }
    }
}

/** Keep intermediate labels centered on grid lines, and both endpoints inside the visible plot. */
@Composable
private fun AxisLabels(intervals: Int, modifier: Modifier, label: (Int) -> String) {
    Layout(
        modifier = modifier,
        content = {
            for (tick in 0..intervals) {
                Text(
                    label(tick),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                )
            }
        },
    ) { measurables, constraints ->
        val labels = measurables.map { it.measure(constraints.copy(minWidth = 0, minHeight = 0)) }
        val width = constraints.maxWidth
        val height = maxOf(constraints.minHeight, labels.maxOf { it.height })
        layout(width, height) {
            labels.forEachIndexed { index, text ->
                val left = (width * index / intervals - text.width / 2).coerceIn(0, width - text.width)
                text.place(left, (height - text.height) / 2)
            }
        }
    }
}

@Composable
private fun TimelineEventCard(event: TimelineEvent, accent: Color, modifier: Modifier = Modifier) {
    Surface(
        modifier = modifier.semantics {
            contentDescription = buildString {
                append(event.title)
                append("，${event.timeLabel}")
                if (event.detail.isNotBlank()) append("，${event.detail}")
            }
        },
        shape = RoundedCornerShape(10.dp),
        color = accent.copy(alpha = 0.10f).compositeOver(MaterialTheme.colorScheme.surface),
        contentColor = MaterialTheme.colorScheme.onSurface,
        border = androidx.compose.foundation.BorderStroke(1.dp, accent.copy(alpha = 0.45f)),
    ) {
        Column(Modifier.padding(horizontal = 9.dp, vertical = 6.dp), verticalArrangement = Arrangement.spacedBy(1.dp)) {
            Text(event.title, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(event.timeLabel, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
        }
    }
}

@Composable
private fun TemporalSummary(title: String, detail: String) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(detail, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

private fun eventTint(kind: String) = when (kind) {
    "alert" -> Color(0xFFBD4656)
    "recovery" -> Color(0xFF4F7A54)
    "change" -> Color(0xFF8657B8)
    "action" -> Color(0xFF377B91)
    else -> Color(0xFF6D7183)
}

private fun spanTint(status: String) = when (status) {
    "error" -> Color(0xFFD7475F)
    "cancelled" -> Color(0xFF8C7B9F)
    "incomplete" -> Color(0xFFE3A343)
    else -> Color(0xFF4D9C9A)
}

private fun formatMagnitude(value: Double): String = when {
    value % 1.0 == 0.0 -> "%.0f".format(value)
    value >= 100.0 -> "%.0f".format(value)
    value >= 10.0 -> "%.1f".format(value)
    else -> "%.2f".format(value)
}

private fun formatTimelineTick(epochMillis: Long, timezone: String): String {
    val formatter = java.text.SimpleDateFormat("MM-dd HH:mm", Locale.US)
    formatter.timeZone = TimeZone.getTimeZone(timezone)
    return formatter.format(java.util.Date(epochMillis))
}

/** Parses the schema's explicit-offset ISO-8601 timestamp without raising minSdk above 24. */
private fun parseIsoOffsetMillis(value: String): Long? {
    val match = Regex("""^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})$""").matchEntire(value) ?: return null
    return runCatching {
        val parts = match.groupValues
        val calendar = GregorianCalendar(TimeZone.getTimeZone("UTC")).apply {
            isLenient = false
            clear()
            set(parts[1].toInt(), parts[2].toInt() - 1, parts[3].toInt(), parts[4].toInt(), parts[5].toInt(), parts[6].ifBlank { "0" }.toInt())
        }
        val fraction = parts[7].takeIf(String::isNotBlank)?.padEnd(3, '0')?.toInt() ?: 0
        val offset = parts[8]
        val offsetMillis = if (offset == "Z") 0L else {
            val hours = offset.substring(1, 3).toLong()
            val minutes = offset.substring(4, 6).toLong()
            val sign = if (offset[0] == '+') 1L else -1L
            sign * (hours * 60L + minutes) * 60_000L
        }
        calendar.timeInMillis + fraction - offsetMillis
    }.getOrNull()
}
