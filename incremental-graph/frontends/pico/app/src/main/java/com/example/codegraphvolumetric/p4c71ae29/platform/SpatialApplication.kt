package com.example.codegraphvolumetric.p4c71ae29.platform

import android.app.Application
import android.app.Activity
import android.app.Application.ActivityLifecycleCallbacks
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.widget.Toast
import com.example.codegraphvolumetric.p4c71ae29.connection.PicoDiagramRepository
import com.pico.spatial.ui.foundation.dsl.launch
import com.example.codegraphvolumetric.p4c71ae29.mainApp

class SpatialApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        registerActivityLifecycleCallbacks(object : ActivityLifecycleCallbacks {
            override fun onActivityPreCreated(activity: Activity, savedInstanceState: Bundle?) {
                val intent = activity.intent ?: return
                val requestedUrl = intent.getStringExtra(EXTRA_BACKEND_URL)?.trim()?.trimEnd('/')
                    ?.takeIf { it.startsWith("http://") || it.startsWith("https://") }
                val requestedToken = intent.getStringExtra(EXTRA_AUTH_TOKEN)?.trim()?.takeIf { it.isNotEmpty() }
                val current = PicoDiagramRepository.backendClient.config
                PicoDiagramRepository.backendClient.config = current.copy(
                    candidateBaseUrls = requestedUrl?.let { listOf(it) } ?: current.candidateBaseUrls,
                    authToken = requestedToken ?: current.authToken,
                    onUnauthorized = { statusCode, baseUrl ->
                        Handler(Looper.getMainLooper()).post {
                            Toast.makeText(
                                this@SpatialApplication,
                                "后端认证失败（HTTP $statusCode），请检查 --auth-token。地址：$baseUrl",
                                Toast.LENGTH_LONG,
                            ).show()
                        }
                    },
                )
            }

            override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) = Unit
            override fun onActivityStarted(activity: Activity) = Unit
            override fun onActivityResumed(activity: Activity) = Unit
            override fun onActivityPaused(activity: Activity) = Unit
            override fun onActivityStopped(activity: Activity) = Unit
            override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit
            override fun onActivityDestroyed(activity: Activity) = Unit
        })
        launch(::mainApp)
    }

    companion object {
        const val EXTRA_BACKEND_URL = "com.archify.backend_url"
        const val EXTRA_AUTH_TOKEN = "com.archify.auth_token"
    }
}
