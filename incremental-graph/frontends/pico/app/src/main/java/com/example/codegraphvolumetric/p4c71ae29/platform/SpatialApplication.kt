package com.example.codegraphvolumetric.p4c71ae29.platform

import android.app.Application
import com.pico.spatial.ui.foundation.dsl.launch
import com.example.codegraphvolumetric.p4c71ae29.mainApp

class SpatialApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        launch(::mainApp)
    }
}
