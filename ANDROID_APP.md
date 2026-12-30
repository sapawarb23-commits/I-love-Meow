# I Love Meow — Android app

This branch adds the Capacitor foundation for the Android app while keeping the existing Node.js backend and website architecture.

## Current setup

- Capacitor 8 (matches this repository's Node.js 22 baseline)
- Android application ID: `in.ilovemeow.app`
- Web asset directory: `public/`
- Existing Node.js API, Neon database, and Cloudinary upload flow remain the source of truth.
- Android work is isolated on `feature/android-app`; this does not deploy or modify production.

## Local prerequisites

1. Node.js 22.5+ and npm.
2. Android Studio with an Android SDK installed.
3. Android SDK Platform 26 or newer.
4. A physical Android device with USB debugging or an Android emulator.

## Generate the native Android project

From the repository root:

```bash
npm install
npx cap add android
npx cap sync android
npx cap open android
```

The generated `android/` project is committed after it has been created and reviewed in Android Studio.

## Important next implementation step

The current website makes API requests using relative paths (for example, `/api/auth/me`). A locally bundled Capacitor app has a different origin from the production website. Before enabling production API access from the app, implement and test:

- An explicit API base URL for native builds.
- A narrow CORS allowlist for the Capacitor Android origin.
- Authentication persistence and logout behavior on Android.
- Image picker / camera behavior and Cloudinary upload verification.
- Android back-button navigation and external-link handling.

Do not point a test build at production write endpoints until the API-origin and account-isolation strategy has been reviewed. No production backend or database configuration is changed by this branch.

## Development sequence

1. Generate the Android project.
2. Implement the API-origin bridge and mobile-specific polish.
3. Add native back-button and file-picker behavior.
4. Test login, registration, feed, posts, comments, adoption enquiries, games, and image uploads on emulator and physical device.
5. Prepare a signed Android App Bundle only after the user approves release preparation.
