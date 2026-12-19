pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
    // Reuse the Android client's version catalog (AGP is kept compatible with Gradle 8.11.1 for CI).
    versionCatalogs {
        create("libs") {
            from(files("incremental-graph/frontends/android/gradle/libs.versions.toml"))
        }
    }
}

rootProject.name = "RepoSpaceAndroid"

// The Android client lives in a monorepo subfolder; expose it as :app so a plain
// `gradle assembleRelease` at the repository root builds the APK (CI / submission harness).
include(":app")
project(":app").projectDir = file("incremental-graph/frontends/android/app")
