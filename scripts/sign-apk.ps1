# Signs a built APK with your own permanent key, so it can be given to people.
# The key is created on first use, outside the repository. Keep a copy of it and its password:
# without them, phones that installed the app can never be updated.
#   .\scripts\sign-apk.ps1 -Apk "<path to the built apk>" -App members
param(
  [Parameter(Mandatory)] [string] $Apk,
  [Parameter(Mandatory)] [ValidateSet("members", "coaches")] [string] $App
)
$ErrorActionPreference = "Stop"

if (-not $env:JAVA_HOME) { $env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-17.0.16.8-hotspot" }
$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { "$env:LOCALAPPDATA\Android\Sdk" }
$tools = (Get-ChildItem "$sdk\build-tools" -Directory | Sort-Object { [version]$_.Name } | Select-Object -Last 1).FullName

$apkPath = (Resolve-Path $Apk).Path
$keys = "$env:USERPROFILE\aqa-keys"
$keystore = "$keys\aqa-$App.jks"
if (-not (Test-Path $keystore)) {
  New-Item -ItemType Directory -Force $keys | Out-Null
  Write-Host "Creating your signing key. Choose a password and write it down."
  & "$env:JAVA_HOME\bin\keytool.exe" -genkeypair -keystore $keystore -alias aqa -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=AQA Sports"
  if ($LASTEXITCODE) { throw "The key was not created." }
}

$out = Join-Path (Split-Path $apkPath) "aqa-$App-signed.apk"
$aligned = "$out.aligned"
& "$tools\zipalign.exe" -f -P 16 4 $apkPath $aligned
if ($LASTEXITCODE) { throw "Alignment failed." }
& "$tools\apksigner.bat" sign --ks $keystore --ks-key-alias aqa --out $out $aligned
if ($LASTEXITCODE) { throw "Signing failed." }
Remove-Item -LiteralPath $aligned
& "$tools\apksigner.bat" verify --print-certs $out
if ($LASTEXITCODE) { throw "The signed file did not verify." }
Write-Host "`nSigned app: $out"
Write-Host "Back up $keystore now."
