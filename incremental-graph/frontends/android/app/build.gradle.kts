plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.compose.compiler)
}

android {
    namespace = "com.example.codegraphandroid"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.example.codegraphandroid"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "1.0"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }
    kotlinOptions {
        jvmTarget = "11"
    }
    buildFeatures {
        compose = true
    }
    sourceSets {
        getByName("main").java.srcDir("../../shared-kotlin-client/src/main/kotlin")
    }
    testOptions {
        unitTests.isReturnDefaultValues = true
    }
}

tasks.withType<Test>().configureEach {
    doFirst {
        val cleanSysLibPath = (System.getProperty("java.library.path") ?: ".").replace("\"", "")
        System.setProperty("java.library.path", cleanSysLibPath)
        systemProperties["java.library.path"]?.toString()?.let {
            systemProperties["java.library.path"] = it.replace("\"", "")
        }
        setJvmArgs(jvmArgs.orEmpty().map { it.replace("\"", "") })
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.foundation)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.ui.tooling.preview)
    debugImplementation(libs.androidx.compose.ui.tooling)
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}