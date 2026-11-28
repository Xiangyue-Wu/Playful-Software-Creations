ContextSense Anki for Android 1.39
Package ID: com.memorize.anki.drive
Minimum version: Android 10 (API 29) or Android 11 (API 30), depending on the build.

The APK uses the Web directory for the interface and public sample cards. Learning
data is stored privately on the device. Nutstore sync and per-device backups are
available from the app.

Build on Windows with PowerShell 7, JDK 21 and Android SDK build tools 35.0.0.
Set JAVA_HOME and set ANKI_APK_KEYSTORE to your keystore path. The key alias is
anki. Provide its key and store password through ANKI_APK_STORE_PASSWORD.
Use your own signing key when building independently.

  pwsh -File .\build-apk.ps1 -AndroidVersion 10 -SdkRoot PATH_TO_ANDROID_SDK
  pwsh -File .\build-apk.ps1 -AndroidVersion 11 -SdkRoot PATH_TO_ANDROID_SDK

Official updates use the same signing key as previous Nutstore-enabled builds.
To move data from the standalone release with package ID com.memorize.anki,
export a JSON backup in that app and restore it in the new app.
