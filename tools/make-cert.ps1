# 生成中语代码签名证书（自签名，仅用于开发/内部分发）
# 用法：powershell -ExecutionPolicy Bypass -File tools/make-cert.ps1
$ErrorActionPreference = 'Stop'

$certDir = Join-Path $PSScriptRoot 'certs'
$pfxPath = Join-Path $certDir 'zy-codesign.pfx'
$cerPath = Join-Path $certDir 'zy-codesign.cer'
$password = 'zy-lang-2026'

New-Item -ItemType Directory -Path $certDir -Force | Out-Null

if (Test-Path $pfxPath) {
    Write-Host "证书已存在：$pfxPath"
    exit 0
}

$cert = New-SelfSignedCertificate -Type CodeSigningCert -Subject "CN=中语语言项目（Zy Language Project）, O=Zy Language, C=CN" -FriendlyName "中语代码签名（自签名，仅开发）" -CertStoreLocation "Cert:\CurrentUser\My" -KeyUsage DigitalSignature -KeyAlgorithm RSA -KeyLength 2048 -NotAfter (Get-Date).AddYears(10) -TextExtension @("2.5.29.37={text}1.3.6.1.5.5.7.3.3", "2.5.29.19={text}")

Write-Host "已创建证书：$($cert.Thumbprint)"

$securePwd = ConvertTo-SecureString -String $password -Force -AsPlainText
Export-PfxCertificate -Cert $cert -FilePath $pfxPath -Password $securePwd | Out-Null
Export-Certificate -Cert $cert -FilePath $cerPath | Out-Null

Write-Host "已导出 PFX：$pfxPath"
Set-Content -Path (Join-Path $certDir "thumbprint.txt") -Value $cert.Thumbprint -Encoding ASCII
Write-Host "已导出 CER：$cerPath"
Write-Host "密码：$password"
