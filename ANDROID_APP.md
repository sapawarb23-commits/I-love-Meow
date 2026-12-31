# I Love Meow — Android App

This branch builds the Android application for **I Love Meow** using **Capacitor 8**, reusing the existing web frontend (`public/`) and connecting directly to the live production backend (`https://www.ilovemeow.in`) and its existing Neon PostgreSQL database.

## Current Setup

- **Framework:** Capacitor 8 (`@capacitor/core`, `@capacitor/android`, `@capacitor/app`, `@capacitor/cli`, `typescript`)
- **Application ID:** `in.ilovemeow.app`
- **Web assets:** `public/` (synced into `android/app/src/main/assets/public`)
- **Production API target:** `https://www.ilovemeow.in` via Capacitor's built-in `CapacitorHttp` native bridge inside `Meow.api()` (`public/app.js`)
  - Web deployments continue using same-origin relative `/api/...` `fetch()` calls.
  - Native Android routes `/api/...` calls through `CapacitorHttp.request()` so it works against the existing production backend without creating a separate database or redeploying production.
  - Direct Cloudinary image uploads (`XMLHttpRequest` with progress bars) remain untouched.
- **Mobile & Native UX:**
  - Full-width 5-tab mobile bottom navigation (`Feed`, `Explore`, `Arcade`, `Mochi`, `Profile`) + compact mobile top bar (`Breeds`, Dark/Light mode, Log out, Avatar).
  - Edge-to-edge safe-area insets via Capacitor 8 `SystemBars` (`insetsHandling: 'css'`) and `viewport-fit=cover`.
  - Android hardware/gesture Back button wired via `@capacitor/app` (dismisses overlays first, steps back to parent tabs, double-tap to exit from root).
  - Session persistence defaults to Remember Me on native Android, and logged-in users launch directly into `/feed.html`.
- **Branch safety:** Isolated on `feature/android-app`; `main` and production deployment are untouched.

## Local Prerequisites

1. Node.js 22.5+ and npm.
2. JDK 21 (required by Gradle 8.14 / AGP 8.13).
3. Android Studio with Android SDK installed (`platforms/android-36` or newer).
4. A physical Android device with USB debugging enabled or an Android emulator.

## Sync & Build a Debug APK

From the repository root:

```powershell
# 1. Install dependencies (if needed)
npm ci

# 2. Sync web assets and plugins into the Android project
npm run cap:sync

# 3. Build the debug APK (ensure JDK 21 is used)
$env:JAVA_HOME = "C:\Program Files\Java\jdk-21"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
Set-Location android
.\gradlew.bat assembleDebug
```

The debug APK is generated at:
`android/app/build/outputs/apk/debug/app-debug.apk`

To open the project in Android Studio:

```powershell
npm run cap:open:android
```

## Notes

- **PawFind (cat adoption/fostering):** Currently lives on `origin/feature/pawfind-mumbai-adoption` and is not yet merged into `main`. Once PawFind is merged and deployed to production, add its pages and navigation entry to `feature/android-app` and re-run `npm run cap:sync`.
- **Local backend testing (optional):** Inside WebView DevTools (`chrome://inspect`), you can temporarily point native API calls at a local/staging backend via `localStorage.setItem('ilm_api_base', 'https://your-staging-url')` and clear it with `localStorage.removeItem('ilm_api_base')`.
