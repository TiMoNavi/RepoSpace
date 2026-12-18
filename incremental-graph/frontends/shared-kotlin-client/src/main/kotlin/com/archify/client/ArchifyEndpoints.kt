package com.archify.client

import java.io.IOException

/**
 * Shared backend endpoint configuration for Android and PICO Spatial frontends.
 * Supports adb reverse (127.0.0.1), Android/PICO emulator host loopback (10.0.2.2),
 * and optional LAN / custom host overrides.
 */
data class ArchifyEndpointConfig(
    val candidateBaseUrls: List<String> = DEFAULT_CANDIDATE_ENDPOINTS,
    val connectTimeoutMs: Int = 2_200,
    val readTimeoutMs: Int = 5_000,
    val maxResponseBytes: Int = 32 * 1024 * 1024,
    val authToken: String? = null,
    val onUnauthorized: ((statusCode: Int, baseUrl: String) -> Unit)? = null,
) {
    val normalizedCandidates: List<String> = candidateBaseUrls
        .map { it.trim().trimEnd('/') }
        .filter { it.startsWith("http://") || it.startsWith("https://") }
        .distinct()

    fun withPreferredEndpoint(preferredBaseUrl: String?): ArchifyEndpointConfig {
        val clean = preferredBaseUrl?.trim()?.trimEnd('/')
        if (clean.isNullOrEmpty()) return this
        return copy(candidateBaseUrls = listOf(clean) + normalizedCandidates.filterNot { it == clean })
    }

    companion object {
        val DEFAULT_CANDIDATE_ENDPOINTS = listOf(
            "http://127.0.0.1:4173",
            "http://10.0.2.2:4173",
            "http://192.168.1.203:4173",
        )
    }
}

data class ArchifyFetchResult(
    val baseUrl: String,
    val path: String,
    val rawJson: String,
)

data class ArchifyCatalogEntry(
    val id: String,
    val type: String,
    val title: String,
    val endpoint: String? = null,
)

class ArchifyClientException(
    message: String,
    cause: Throwable? = null,
) : IOException(message, cause)
