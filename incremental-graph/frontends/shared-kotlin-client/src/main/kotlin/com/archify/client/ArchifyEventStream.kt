package com.archify.client

import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withContext
import org.json.JSONObject

/**
 * Server-Sent Events (/events) listener shared across Android and PICO frontends.
 * Pushes real-time incremental update notifications (`update`, `authored`, `history`, `turn`)
 * so native visualizations stay synchronized with the backend without wasteful blind polling.
 */
data class ArchifyServerEvent(
    val baseUrl: String,
    val id: String?,
    val event: String,
    val data: String,
) {
    fun renderedViews(): Set<String> {
        if (event != "update" || data.isBlank()) return emptySet()
        val obj = runCatching { JSONObject(data) }.getOrNull() ?: return emptySet()
        val arr = obj.optJSONArray("rendered") ?: return emptySet()
        return buildSet {
            for (i in 0 until arr.length()) {
                val name = arr.optString(i).trim()
                if (name.isNotEmpty()) add(name)
            }
        }
    }

    fun settingsChanged(): Boolean {
        if (event != "update" || data.isBlank()) return false
        return runCatching { JSONObject(data).optBoolean("settingsChanged", false) }.getOrDefault(false)
    }
}

object ArchifyEventStream {
    suspend fun observe(
        client: ArchifyBackendClient = ArchifyBackendClient.shared,
        reconnectDelayMs: Long = 3_500L,
        onConnectionChanged: (connected: Boolean, baseUrl: String?) -> Unit = { _, _ -> },
        onEvent: suspend (ArchifyServerEvent) -> Unit,
    ) = withContext(Dispatchers.IO) {
        var lastCursor = 0L
        while (currentCoroutineContext().isActive) {
            val candidates = client.config
                .withPreferredEndpoint(client.activeEndpoint)
                .normalizedCandidates
            var connectedOnce = false

            for (baseUrl in candidates) {
                if (!currentCoroutineContext().isActive) break
                var connection: HttpURLConnection? = null
                try {
                    val token = client.config.authToken?.trim()?.takeIf { it.isNotEmpty() }
                    val tokenSuffix = if (token != null) "&token=" + java.net.URLEncoder.encode(token, Charsets.UTF_8.name()) else ""
                    connection = (URL("$baseUrl/events?since=$lastCursor$tokenSuffix").openConnection() as HttpURLConnection).apply {
                        requestMethod = "GET"
                        connectTimeout = client.config.connectTimeoutMs
                        // SSE connections stay open indefinitely; 0 disables read timeout.
                        readTimeout = 0
                        useCaches = false
                        setRequestProperty("Accept", "text/event-stream")
                        setRequestProperty("Cache-Control", "no-cache")
                        if (token != null) {
                            setRequestProperty("Authorization", "Bearer $token")
                            setRequestProperty("X-Archify-Token", token)
                        }
                    }
                    if (connection.responseCode !in 200..299) {
                        connection.disconnect()
                        continue
                    }
                    connectedOnce = true
                    onConnectionChanged(true, baseUrl)

                    BufferedReader(InputStreamReader(connection.inputStream, Charsets.UTF_8)).use { reader ->
                        var eventId: String? = null
                        var eventName = "message"
                        val dataBuilder = StringBuilder()

                        while (currentCoroutineContext().isActive) {
                            val line = reader.readLine() ?: break
                            if (line.isEmpty()) {
                                if (dataBuilder.isNotEmpty()) {
                                    val payload = dataBuilder.toString().trimEnd('\n')
                                    eventId?.toLongOrNull()?.let { cursor ->
                                        if (cursor > lastCursor) lastCursor = cursor
                                    }
                                    onEvent(
                                        ArchifyServerEvent(
                                            baseUrl = baseUrl,
                                            id = eventId,
                                            event = eventName,
                                            data = payload,
                                        ),
                                    )
                                }
                                eventId = null
                                eventName = "message"
                                dataBuilder.setLength(0)
                            } else if (line.startsWith(":")) {
                                // SSE comment / keep-alive
                            } else if (line.startsWith("id:")) {
                                eventId = line.removePrefix("id:").trim()
                            } else if (line.startsWith("event:")) {
                                eventName = line.removePrefix("event:").trim().ifEmpty { "message" }
                            } else if (line.startsWith("data:")) {
                                dataBuilder.append(line.removePrefix("data:").trimStart()).append('\n')
                            }
                        }
                    }
                    break
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (_: Exception) {
                    // Try next candidate endpoint or wait before reconnect.
                } finally {
                    connection?.disconnect()
                }
            }

            if (!connectedOnce) {
                onConnectionChanged(false, null)
            }
            if (currentCoroutineContext().isActive) {
                delay(reconnectDelayMs)
            }
        }
    }
}
