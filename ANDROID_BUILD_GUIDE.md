# Aegis Siege — Android APK & Website Publishing Guide

This project includes a complete native Android project in `/android` (Gradle + `MainActivity.java` + `AndroidManifest.xml` + synced game bundle).

## Option 1: Build an `.apk` with Android Studio (Windows / Mac / Linux)
1. Open Android Studio -> **Open** -> select the `/android` folder.
2. Wait for Gradle sync to finish.
3. Click **Build -> Build Bundle(s) / APK(s) -> Build APK(s)**.
   - Output file: `android/app/build/outputs/apk/debug/app-debug.apk`
   - For public website distribution, click **Build -> Generate Signed Bundle / APK -> APK**, create a keystore, and export `app-release.apk`.
4. Upload `aegis-siege.apk` to your website and link it:
   ```html
   <a href="/aegis-siege.apk" download>Download Aegis Siege for Android (.apk)</a>
   ```
   Any Android phone user can tap the link, download `aegis-siege.apk`, allow installation from browser, and install it directly.

## Option 2: Build `.apk` from Terminal (Command Line)
```bash
npm install
npm run android:sync
cd android
./gradlew assembleDebug
```
Output APK: `android/app/build/outputs/apk/debug/app-debug.apk`

## Option 3: Auto-Build `.apk` via GitHub Actions (No Local Android Studio Needed)
1. Push this project to a GitHub repository.
2. Open the **Actions** tab -> select **Build Android APK** (`.github/workflows/build-android-apk.yml`).
3. Download the compiled `aegis-siege-android-apk` artifact containing `app-debug.apk`.
