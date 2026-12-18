package com.archify.client

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import java.net.URLEncoder
import java.util.concurrent.atomic.AtomicReference
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONException
import org.json.JSONObject

/**
 * Unified HTTP connection client shared between Android (2D/Planar) and PICO Spatial (Volumetric 3D + 2D).
 * Handles multi-endpoint probing, sticky active-endpoint caching, path validation, and size-bounded UTF-8 reads.
 */
class ArchifyBackendClient(
    initialConfig: ArchifyEndpointConfig = ArchifyEndpointConfig(),
) {
    private val configRef = AtomicReference(initialConfig)
    private val lastActiveBaseUrl = AtomicReference<String?>(null)

    var config: ArchifyEndpointConfig
        get() = configRef.get()
        set(value) {
            configRef.set(value)
            lastActiveBaseUrl.set(null)
        }

    val activeEndpoint: String?
        get() = lastActiveBaseUrl.get()

    private fun orderedEndpoints(): List<String> {
        val current = configRef.get().withPreferredEndpoint(lastActiveBaseUrl.get())
        return current.normalizedCandidates
    }

    suspend fun fetchApiJson(apiPath: String): ArchifyFetchResult = withContext(Dispatchers.IO) {
        val normalizedPath = if (apiPath.startsWith("/")) apiPath else "/$apiPath"
        if (!ArchifyContract.isSafeApiPath(normalizedPath)) {
            throw ArchifyClientException("Rejected non-local diagram endpoint: $normalizedPath")
        }
        val candidates = orderedEndpoints()
        if (candidates.isEmpty()) {
            throw ArchifyClientException("No valid Archify backend endpoints configured")
        }

        var lastError: ArchifyClientException? = null
        for (baseUrl in candidates) {
            try {
                val body = executeGet(baseUrl, normalizedPath)
                lastActiveBaseUrl.set(baseUrl)
                return@withContext ArchifyFetchResult(
                    baseUrl = baseUrl,
                    path = normalizedPath,
                    rawJson = ArchifyContract.stripBom(body),
                )
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (err: ArchifyClientException) {
                lastError = err
            }
        }
        throw (lastError ?: ArchifyClientException("Unable to connect to Archify backend"))
    }

    suspend fun tryFetchApiJson(apiPath: String): ArchifyFetchResult? =
        try {
            fetchApiJson(apiPath)
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            null
        }

    suspend fun fetchDiagram(diagramId: String): ArchifyFetchResult {
        val path = ArchifyContract.BUILT_IN_DIAGRAM_PATHS[diagramId]
            ?: if (diagramId.startsWith(ArchifyContract.CUSTOM_ID_PREFIX)) {
                "/api/authored/${diagramId.removePrefix(ArchifyContract.CUSTOM_ID_PREFIX)}"
            } else {
                "/api/diagrams/$diagramId.json"
            }
        return fetchApiJson(path)
    }

    suspend fun tryFetchDiagram(diagramId: String): ArchifyFetchResult? =
        try {
            fetchDiagram(diagramId)
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            null
        }

    suspend fun fetchCatalog(): Pair<String, List<ArchifyCatalogEntry>> {
        val response = fetchApiJson("/api/catalog")
        val entries = try {
            ArchifyContract.parseCatalogEntries(response.rawJson)
        } catch (err: JSONException) {
            throw ArchifyClientException("Catalog is not valid JSON", err)
        }
        return response.baseUrl to entries
    }

    suspend fun requestApiJson(
        method: String,
        apiPath: String,
        jsonBody: String? = null,
    ): ArchifyFetchResult = withContext(Dispatchers.IO) {
        val normalizedPath = if (apiPath.startsWith("/")) apiPath else "/$apiPath"
        val pathOnly = normalizedPath.substringBefore('?')
        if (!ArchifyContract.isSafeApiPath(pathOnly)) {
            throw ArchifyClientException("Rejected non-local endpoint: $normalizedPath")
        }
        val candidates = orderedEndpoints()
        if (candidates.isEmpty()) {
            throw ArchifyClientException("No valid Archify backend endpoints configured")
        }
        var lastError: ArchifyClientException? = null
        for (baseUrl in candidates) {
            try {
                val body = executeRequest(baseUrl, method, normalizedPath, jsonBody)
                lastActiveBaseUrl.set(baseUrl)
                return@withContext ArchifyFetchResult(
                    baseUrl = baseUrl,
                    path = normalizedPath,
                    rawJson = ArchifyContract.stripBom(body),
                )
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (err: ArchifyClientException) {
                lastError = err
            }
        }
        throw (lastError ?: ArchifyClientException("Unable to connect to Archify backend"))
    }

    suspend fun fetchWorkspace(): ArchifyFetchResult = requestApiJson("GET", "/api/workspace")

    suspend fun fetchExplain(target: String? = null): ArchifyFetchResult {
        val query = target?.trim()?.takeIf { it.isNotEmpty() }
            ?.let { "?target=" + URLEncoder.encode(it, Charsets.UTF_8.name()) }
            ?: ""
        return requestApiJson("GET", "/api/explain$query")
    }

    suspend fun fetchDrift(): ArchifyFetchResult = requestApiJson("GET", "/api/drift")

    suspend fun deferDrift(driftId: String, reason: String = "用户在空间工作台暂缓处理"): ArchifyFetchResult {
        val payload = JSONObject().put("reason", reason).toString()
        return requestApiJson("POST", "/api/drift/$driftId/defer", payload)
    }

    suspend fun deferDriftEmpty(driftId: String): ArchifyFetchResult =
        requestApiJson("POST", "/api/drift/$driftId/defer", "{}")

    suspend fun undeferDrift(driftId: String): ArchifyFetchResult =
        requestApiJson("POST", "/api/drift/$driftId/undefer", "{}")

    suspend fun fetchPlanProposals(): ArchifyFetchResult =
        requestApiJson("GET", "/api/blueprints/proposals")

    suspend fun fetchWatches(): ArchifyFetchResult =
        requestApiJson("GET", "/api/watches")

    suspend fun fetchWorkbench(clientId: String = "pico"): ArchifyFetchResult {
        val encoded = URLEncoder.encode(clientId, Charsets.UTF_8.name())
        return requestApiJson("GET", "/api/workbench?clientId=$encoded")
    }

    suspend fun placeWorkbenchSlot(
        clientId: String = "pico",
        diagramId: String,
        slotId: String? = null,
        title: String = "",
        pose: JSONObject? = null,
    ): ArchifyFetchResult {
        val body = JSONObject().apply {
            put("clientId", clientId)
            put("diagramId", diagramId)
            if (!slotId.isNullOrBlank()) put("slotId", slotId)
            if (title.isNotBlank()) put("title", title)
            if (pose != null) put("pose", pose)
        }
        return requestApiJson("POST", "/api/workbench/slots", body.toString())
    }

    suspend fun moveWorkbenchSlot(
        clientId: String = "pico",
        slotId: String,
        pose: JSONObject,
    ): ArchifyFetchResult {
        val body = JSONObject().put("clientId", clientId).put("pose", pose)
        return requestApiJson("PUT", "/api/workbench/slots/$slotId", body.toString())
    }

    suspend fun freezeWorkbenchSlot(
        clientId: String = "pico",
        slotId: String,
        eventId: String? = null,
    ): ArchifyFetchResult {
        val body = JSONObject().apply {
            put("clientId", clientId)
            if (!eventId.isNullOrBlank()) put("eventId", eventId)
        }
        return requestApiJson("POST", "/api/workbench/slots/$slotId/freeze", body.toString())
    }

    suspend fun unfreezeWorkbenchSlot(
        clientId: String = "pico",
        slotId: String,
    ): ArchifyFetchResult {
        val body = JSONObject().put("clientId", clientId)
        return requestApiJson("POST", "/api/workbench/slots/$slotId/unfreeze", body.toString())
    }

    suspend fun removeWorkbenchSlot(
        clientId: String = "pico",
        slotId: String,
    ): ArchifyFetchResult {
        val encoded = URLEncoder.encode(clientId, Charsets.UTF_8.name())
        return requestApiJson("DELETE", "/api/workbench/slots/$slotId?clientId=$encoded")
    }

    private fun executeGet(baseUrl: String, path: String): String =
        executeRequest(baseUrl, "GET", path, null)

    private fun executeRequest(baseUrl: String, method: String, path: String, jsonBody: String?): String {
        val currentConfig = configRef.get()
        val connection = try {
            URL("$baseUrl$path").openConnection() as HttpURLConnection
        } catch (error: IOException) {
            throw ArchifyClientException("Unable to connect to $baseUrl", error)
        }

        try {
            connection.requestMethod = method
            connection.connectTimeout = currentConfig.connectTimeoutMs
            connection.readTimeout = currentConfig.readTimeoutMs
            connection.useCaches = false
            connection.instanceFollowRedirects = false
            connection.setRequestProperty("Accept", "application/json")
            currentConfig.authToken?.trim()?.takeIf { it.isNotEmpty() }?.let { token ->
                connection.setRequestProperty("Authorization", "Bearer $token")
                connection.setRequestProperty("X-Archify-Token", token)
            }
            if (jsonBody != null) {
                val bytes = jsonBody.toByteArray(Charsets.UTF_8)
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                connection.outputStream.use { it.write(bytes) }
            }

            val status = try {
                connection.responseCode
            } catch (error: SocketTimeoutException) {
                throw ArchifyClientException("Timed out connecting to $baseUrl", error)
            } catch (error: IOException) {
                throw ArchifyClientException("Unable to reach $baseUrl", error)
            }

            if (status !in 200..299) {
                if (status == HttpURLConnection.HTTP_UNAUTHORIZED || status == HttpURLConnection.HTTP_FORBIDDEN) {
                    currentConfig.onUnauthorized?.invoke(status, baseUrl)
                }
                throw ArchifyClientException("Backend $baseUrl returned HTTP $status for $path")
            }

            val body = try {
                connection.inputStream.use { readLimitedUtf8(it, currentConfig.maxResponseBytes) }
            } catch (error: SocketTimeoutException) {
                throw ArchifyClientException("Timed out reading $path from $baseUrl", error)
            } catch (error: IOException) {
                throw ArchifyClientException("Unable to read $path from $baseUrl", error)
            }
            if (body.isBlank()) {
                throw ArchifyClientException("Backend $baseUrl returned empty payload for $path")
            }
            return body
        } finally {
            connection.disconnect()
        }
    }

    private fun readLimitedUtf8(input: InputStream, maxBytes: Int): String {
        val output = ByteArrayOutputStream()
        val buffer = ByteArray(DEFAULT_BUFFER_SIZE)
        var total = 0
        while (true) {
            val read = input.read(buffer)
            if (read < 0) break
            total += read
            if (total > maxBytes) {
                throw IOException("Diagram response exceeds size limit ($maxBytes bytes)")
            }
            output.write(buffer, 0, read)
        }
        return output.toString(Charsets.UTF_8.name())
    }

    companion object {
        val shared: ArchifyBackendClient = ArchifyBackendClient()
    }
}
