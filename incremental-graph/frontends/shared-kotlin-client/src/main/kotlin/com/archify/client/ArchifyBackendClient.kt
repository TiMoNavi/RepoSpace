package com.archify.client

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import java.util.concurrent.atomic.AtomicReference
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONException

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

    private fun executeGet(baseUrl: String, path: String): String {
        val currentConfig = configRef.get()
        val connection = try {
            URL("$baseUrl$path").openConnection() as HttpURLConnection
        } catch (error: IOException) {
            throw ArchifyClientException("Unable to connect to $baseUrl", error)
        }

        try {
            connection.requestMethod = "GET"
            connection.connectTimeout = currentConfig.connectTimeoutMs
            connection.readTimeout = currentConfig.readTimeoutMs
            connection.useCaches = false
            connection.instanceFollowRedirects = false
            connection.setRequestProperty("Accept", "application/json")

            val status = try {
                connection.responseCode
            } catch (error: SocketTimeoutException) {
                throw ArchifyClientException("Timed out connecting to $baseUrl", error)
            } catch (error: IOException) {
                throw ArchifyClientException("Unable to reach $baseUrl", error)
            }

            if (status !in 200..299) {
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
