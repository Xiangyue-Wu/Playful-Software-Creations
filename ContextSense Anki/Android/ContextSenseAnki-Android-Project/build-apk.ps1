param(
    [ValidateSet(10, 11)]
    [int]$AndroidVersion = 10,
    [string]$SdkRoot
)

$ErrorActionPreference = "Stop"
$PSNativeCommandUseErrorActionPreference = $true

$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$sourceRoot = Split-Path -Parent (Split-Path -Parent $projectRoot)
$webRoot = Join-Path $sourceRoot "Web"
$sourceEntry = @("index.html", "单词Anki.html", "ContextSenseAnki.html") | ForEach-Object { Join-Path $webRoot $_ } | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $sourceEntry) { throw "No web entry file found." }
$assetsRoot = Join-Path $projectRoot "assets-drive"
if (-not $sdkRoot) { $sdkRoot = Join-Path $projectRoot "android-sdk" }
$buildFolder = "build-drive"
$workRoot = Join-Path $projectRoot $buildFolder
$downloadRoot = Join-Path $projectRoot "downloads"
$toolsZip = Join-Path $downloadRoot "commandlinetools-win-15859902_latest.zip"
$toolsUrl = "https://dl.google.com/android/repository/commandlinetools-win-15859902_latest.zip"
$toolsSha256 = "90ae805d20434428bffcb699c290860f19bb5f66a67e6b330067e3de801fb04a"
$cmdlineRoot = Join-Path $sdkRoot "cmdline-tools\latest"
$sdkManager = Join-Path $cmdlineRoot "bin\sdkmanager.bat"
$buildTools = Join-Path $sdkRoot "build-tools\35.0.0"
$androidJar = Join-Path $sdkRoot "platforms\android-35\android.jar"
$javaHome = "C:\Program Files\Eclipse Adoptium\jdk-21.0.9.10-hotspot"
$minSdkVersion = if ($AndroidVersion -eq 10) { 29 } else { 30 }
$versionCode = 41
$versionName = "1.39"
$outputRoot = Join-Path $sourceRoot "Android"
$outputApk = Join-Path $outputRoot "ContextSenseAnki-Android$AndroidVersion.apk"
$webAssets = @("styles.css", "app.js", "sync-core.js", "drive-sync.js", "bundled-backup.js") | ForEach-Object { Join-Path $webRoot $_ }

foreach ($requiredFile in (@($sourceEntry) + $webAssets)) {
    if (-not (Test-Path -LiteralPath $requiredFile)) {
        throw "Missing required source file: $requiredFile"
    }
}

New-Item -ItemType Directory -Force -Path $assetsRoot | Out-Null
Copy-Item -LiteralPath $sourceEntry -Destination (Join-Path $assetsRoot "index.html") -Force
Copy-Item -LiteralPath $webAssets -Destination $assetsRoot -Force
Copy-Item -LiteralPath (Join-Path $projectRoot "THIRD-PARTY-NOTICES.txt") -Destination $assetsRoot -Force

$obsoleteAssets = @("bundled-data.js") + (1..10 | ForEach-Object { "deck{0:D2}.txt" -f $_ })
foreach ($obsoleteAsset in $obsoleteAssets) {
    $obsoletePath = Join-Path $assetsRoot $obsoleteAsset
    if (Test-Path -LiteralPath $obsoletePath) {
        Remove-Item -LiteralPath $obsoletePath -Force
    }
}

New-Item -ItemType Directory -Force -Path $downloadRoot, $sdkRoot | Out-Null

# Android's built-in HTTP URL connection cannot send WebDAV MKCOL.
$libraries = @(
    @{ Group = "com.squareup.okhttp3"; Name = "okhttp"; Version = "4.11.0"; Hash = "EE8F6BD6CD1257013D748330F4CA147638A9FBCB52FB388D5AC93CF53408745D" },
    @{ Group = "com.squareup.okio"; Name = "okio-jvm"; Version = "3.2.0"; Hash = "B642BAEF4C570055DE4CB3D1667B2B16DCED901FF8066345A063691AA06025A4" },
    @{ Group = "org.jetbrains.kotlin"; Name = "kotlin-stdlib"; Version = "1.9.20"; Hash = "28A35BCDFF46D864F80F346A617E486284B208D17378C41900DFB1DE95A90E6C" }
)
$gradleCache = Join-Path $env:USERPROFILE ".gradle\caches\modules-2\files-2.1"
$libraryJars = foreach ($library in $libraries) {
    $jarName = "$($library.Name)-$($library.Version).jar"
    $cachePath = Join-Path $gradleCache "$($library.Group)\$($library.Name)\$($library.Version)"
    $jarPath = Join-Path $downloadRoot $jarName
    if (-not (Test-Path -LiteralPath $jarPath)) {
        $cached = Get-ChildItem -LiteralPath $cachePath -Filter $jarName -Recurse -File -ErrorAction SilentlyContinue |
            Select-Object -First 1
        if ($cached) {
            $jarPath = $cached.FullName
        } else {
            $groupPath = $library.Group.Replace(".", "/")
            Invoke-WebRequest -Uri "https://repo.maven.apache.org/maven2/$groupPath/$($library.Name)/$($library.Version)/$jarName" -OutFile $jarPath
        }
    }
    if ((Get-FileHash -LiteralPath $jarPath -Algorithm SHA256).Hash -ne $library.Hash) {
        throw "Android library checksum mismatch: $jarName"
    }
    $jarPath
}

if (-not (Test-Path -LiteralPath $sdkManager)) {
    if (-not (Test-Path -LiteralPath $toolsZip)) {
        Invoke-WebRequest -Uri $toolsUrl -OutFile $toolsZip
    }
    $actualHash = (Get-FileHash -LiteralPath $toolsZip -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actualHash -ne $toolsSha256) {
        throw "Android command-line tools checksum mismatch."
    }
    $extractRoot = Join-Path $downloadRoot "cmdline-extracted"
    if (Test-Path -LiteralPath $extractRoot) { Remove-Item -LiteralPath $extractRoot -Recurse -Force }
    Expand-Archive -LiteralPath $toolsZip -DestinationPath $extractRoot -Force
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $cmdlineRoot) | Out-Null
    Move-Item -LiteralPath (Join-Path $extractRoot "cmdline-tools") -Destination $cmdlineRoot
}

if ($env:JAVA_HOME) { $javaHome = $env:JAVA_HOME }
$env:JAVA_HOME = $javaHome
$env:PATH = "$javaHome\bin;$env:PATH"
if (-not (Test-Path -LiteralPath $androidJar) -or -not (Test-Path -LiteralPath $buildTools)) {
    $yes = 1..30 | ForEach-Object { "y" }
    $yes | & $sdkManager --sdk_root=$sdkRoot --licenses | Out-Null
    & $sdkManager --sdk_root=$sdkRoot "platforms;android-35" "build-tools;35.0.0"
}
if (-not (Test-Path -LiteralPath $androidJar) -or -not (Test-Path -LiteralPath (Join-Path $buildTools "aapt2.exe"))) {
    throw "Required Android SDK platform or build tools are unavailable."
}

if (Test-Path -LiteralPath $workRoot) {
    $resolvedBuildRoot = (Resolve-Path -LiteralPath $workRoot).Path
    $expectedBuildRoot = [System.IO.Path]::GetFullPath((Join-Path $projectRoot $buildFolder))
    if ($resolvedBuildRoot -ne $expectedBuildRoot) { throw "Unexpected build directory; refusing cleanup." }
    Remove-Item -LiteralPath $resolvedBuildRoot -Recurse -Force
}
$compiled = Join-Path $workRoot "compiled.zip"
$unsigned = Join-Path $workRoot "unsigned.apk"
$aligned = Join-Path $workRoot "aligned.apk"
$generated = Join-Path $workRoot "generated"
$classes = Join-Path $workRoot "classes"
$dex = Join-Path $workRoot "dex"
New-Item -ItemType Directory -Force -Path $workRoot, $generated, $classes, $dex | Out-Null
$manifest = Join-Path $projectRoot "AndroidManifest.xml"
& (Join-Path $buildTools "aapt2.exe") compile --dir (Join-Path $projectRoot "res") -o $compiled
& (Join-Path $buildTools "aapt2.exe") link `
    -o $unsigned `
    -I $androidJar `
    --manifest $manifest `
    --min-sdk-version $minSdkVersion `
    --target-sdk-version 35 `
    --version-code $versionCode `
    --version-name $versionName `
    -A $assetsRoot `
    $compiled `
    --java $generated `
    --auto-add-overlay

$javaSources = @(
    (Join-Path $projectRoot "src\com\memorize\anki\MainActivity.java"),
    (Join-Path $projectRoot "src\com\memorize\anki\SyncTransport.java"),
    (Join-Path $generated "com\memorize\anki\drive\R.java")
)
$classpath = (@($androidJar) + $libraryJars) -join [IO.Path]::PathSeparator
& (Join-Path $javaHome "bin\javac.exe") -encoding UTF-8 -source 8 -target 8 -classpath $classpath -d $classes $javaSources
if ($LASTEXITCODE -ne 0) { throw "Java compilation failed." }
$classFiles = @(Get-ChildItem -LiteralPath $classes -Filter "*.class" -Recurse -File | ForEach-Object FullName)
& (Join-Path $buildTools "d8.bat") --min-api $minSdkVersion --lib $androidJar --output $dex @classFiles @libraryJars
if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath (Join-Path $dex "classes.dex"))) { throw "DEX compilation failed." }
& (Join-Path $javaHome "bin\jar.exe") uf $unsigned -C $dex "classes.dex"
& (Join-Path $buildTools "zipalign.exe") -f 4 $unsigned $aligned

$keystore = $env:ANKI_APK_KEYSTORE
if (-not $keystore -or -not (Test-Path -LiteralPath $keystore) -or -not $env:ANKI_APK_STORE_PASSWORD) {
    throw "Set ANKI_APK_KEYSTORE and ANKI_APK_STORE_PASSWORD to your Android signing key and password."
}

$stagedApk = Join-Path $workRoot "release.apk"
& (Join-Path $buildTools "apksigner.bat") sign `
    --ks $keystore --ks-key-alias anki `
    --ks-pass env:ANKI_APK_STORE_PASSWORD --key-pass env:ANKI_APK_STORE_PASSWORD `
    --out $stagedApk $aligned
if ($LASTEXITCODE -ne 0) { throw "APK signing failed." }
& (Join-Path $buildTools "apksigner.bat") verify --verbose --print-certs $stagedApk
if ($LASTEXITCODE -ne 0) { throw "APK signature verification failed." }
New-Item -ItemType Directory -Force -Path $outputRoot | Out-Null
Copy-Item -LiteralPath $stagedApk -Destination $outputApk -Force
Write-Output "APK=$outputApk"
