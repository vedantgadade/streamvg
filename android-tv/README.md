# StreamVG TV (Android APK)

This is a separate Android TV wrapper for the existing StreamVG website.

- App launch URL: https://streamvg.pages.dev/
- Android application ID: com.streamvg.tv
- Minimum Android version: Android 6.0 (API 23)
- TV launcher: Leanback
- Build output: app/build/outputs/apk/debug/app-debug.apk

## Build locally

Install Android Studio with Android SDK 35 and JDK 17, then run:

```bash
cd android-tv
gradle :app:assembleDebug
```

The debug APK can be installed directly on a compatible Android TV after allowing installation from the file manager used to open it.

## Notes

The app loads the existing hosted StreamVG site. It does not copy or rewrite the player, backend, audio engine, subtitle code, or video streaming code.

Actual codec and audio-format support depends on the Android TV device's WebView and media components. Test the APK on the target TV before relying on specific formats.
