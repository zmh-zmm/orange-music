param(
  [switch]$NoBrowser,
  [switch]$DryRun,
  [int]$Port = 5173
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$ProjectDir = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$NodeModulesDir = Join-Path $ProjectDir 'node_modules'

function Get-LocalLanIps {
  $preferred = New-Object System.Collections.Generic.List[string]
  $others = New-Object System.Collections.Generic.List[string]
  $virtualPattern = 'VMware|VirtualBox|Hyper-V|vEthernet|Loopback|TAP|TUN|WSL|ZeroTier|Tailscale'

  foreach ($nic in [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
    if ($nic.OperationalStatus -ne [System.Net.NetworkInformation.OperationalStatus]::Up) { continue }
    if ($nic.NetworkInterfaceType -eq [System.Net.NetworkInformation.NetworkInterfaceType]::Loopback) { continue }
    $isVirtual = ($nic.Name -match $virtualPattern) -or ($nic.Description -match $virtualPattern)
    $ipProps = $nic.GetIPProperties()
    foreach ($ua in $ipProps.UnicastAddresses) {
      if ($ua.Address.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork) { continue }
      $ip = $ua.Address.IPAddressToString
      if ($ip.StartsWith('127.') -or $ip.StartsWith('169.254.')) { continue }
      if (-not $isVirtual -and $nic.NetworkInterfaceType -eq [System.Net.NetworkInformation.NetworkInterfaceType]::Wireless80211) {
        if (-not $preferred.Contains($ip)) { $preferred.Add($ip) }
      } elseif (-not $isVirtual) {
        if (-not $others.Contains($ip)) { $others.Add($ip) }
      }
    }
  }

  $all = New-Object System.Collections.Generic.List[string]
  foreach ($ip in $preferred) { $all.Add($ip) }
  foreach ($ip in $others) { if (-not $all.Contains($ip)) { $all.Add($ip) } }
  return $all
}

function Test-PortListening {
  param([int]$TargetPort)
  try {
    $client = New-Object System.Net.Sockets.TcpClient
    $iar = $client.BeginConnect('127.0.0.1', $TargetPort, $null, $null)
    $ok = $iar.AsyncWaitHandle.WaitOne(350, $false)
    if ($ok -and $client.Connected) {
      $client.EndConnect($iar)
      $client.Close()
      return $true
    }
    $client.Close()
    return $false
  } catch {
    return $false
  }
}

$lanIps = Get-LocalLanIps
$primaryLanIp = if ($lanIps.Count -gt 0) { $lanIps[0] } else { $null }
$localUrl = "http://localhost:$Port/"

Write-Host ''
Write-Host '============================================================' -ForegroundColor DarkYellow
Write-Host '  Orange Music · 智能钢琴练琴工作室（一键启动器）' -ForegroundColor White
Write-Host '============================================================' -ForegroundColor DarkYellow
Write-Host "  项目目录       : $ProjectDir" -ForegroundColor Gray
Write-Host "  本机浏览器地址 : $localUrl" -ForegroundColor Green
if ($primaryLanIp) {
  Write-Host "  手机局域网地址 : http://${primaryLanIp}:$Port/" -ForegroundColor Yellow
} else {
  Write-Host '  手机局域网地址 : 未检测到无线局域网 IP（请连接 Wi-Fi 或热点）' -ForegroundColor DarkYellow
}
Write-Host '============================================================' -ForegroundColor DarkYellow
Write-Host ''

if ($DryRun) {
  Write-Host "[自检模式] 目标端口: $Port | node_modules: $(Test-Path $NodeModulesDir)" -ForegroundColor Cyan
  exit 0
}

if (Test-PortListening -TargetPort $Port) {
  Write-Host "[提示] 检测到端口 $Port 已有 Orange Music 服务在运行，直接为你打开浏览器..." -ForegroundColor Green
  if (-not $NoBrowser) {
    Start-Process $localUrl
  }
  Write-Host '按任意键关闭此提示窗口（后台服务将继续运行）...' -ForegroundColor Gray
  $null = $Host.UI.RawUI.ReadKey('NoEcho,IncludeKeyDown')
  exit 0
}

if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
  throw '未检测到 npm，请先安装 Node.js 后再运行此脚本。'
}

if (-not (Test-Path $NodeModulesDir)) {
  Write-Host '[依赖] 首次运行或 node_modules 缺失，正在执行 npm install ...' -ForegroundColor Yellow
  Push-Location $ProjectDir
  try {
    & npm install
    if ($LASTEXITCODE -ne 0) {
      throw '依赖安装失败，请检查网络与 Node.js 环境。'
    }
  } finally {
    Pop-Location
  }
}

Write-Host "[启动] 正在启动 Vite 开发服务器（端口 $Port，按 Ctrl+C 停止服务）..." -ForegroundColor Cyan

if (-not $NoBrowser) {
  $openCmd = "for (`$i=0; `$i -lt 60; `$i++) { try { `$c = New-Object Net.Sockets.TcpClient('127.0.0.1', $Port); `$c.Close(); Start-Process '$localUrl'; break } catch { Start-Sleep -Milliseconds 300 } }"
  Start-Process powershell.exe -WindowStyle Hidden -ArgumentList @('-NoProfile', '-Command', $openCmd)
}

Push-Location $ProjectDir
try {
  & npm run dev -- --port $Port
} finally {
  Pop-Location
}
