# POS 프라이스카드 바코드 자동 입력 매크로
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$ErrorActionPreference = 'Stop'
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$barcodeFile = Join-Path $scriptDir 'barcodes.txt'

function Escape-SendKeys([string]$text) {
    return ($text -replace '([+^%~(){}\[\]])', '{$1}')
}

function Parse-Barcodes([string[]]$rawLines) {
    $result = New-Object System.Collections.Generic.List[string]
    foreach ($line in $rawLines) {
        if ($null -eq $line) { continue }
        $trimmed = $line.Trim()
        if ($trimmed -eq '' -or $trimmed.StartsWith('#')) { continue }
        $result.Add($trimmed)
    }
    return $result
}

Clear-Host
Write-Host "==================================================" -ForegroundColor Cyan
Write-Host "   POS 프라이스카드 바코드 자동 입력 매크로" -ForegroundColor Cyan
Write-Host "==================================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "  [1] barcodes.txt 파일에서 불러오기 (기본: 엔터)"
Write-Host "  [2] 클립보드(Ctrl+C 해둔 바코드 목록)에서 불러오기"
Write-Host ""
$mode = Read-Host "모드 선택 (1 또는 2, 그냥 엔터=1)"
if ([string]::IsNullOrWhiteSpace($mode)) { $mode = '1' }

$rawLines = @()
if ($mode.Trim() -eq '2') {
    $clip = [System.Windows.Forms.Clipboard]::GetText()
    if ([string]::IsNullOrWhiteSpace($clip)) {
        Write-Host "`n[오류] 클립보드가 비어 있습니다. 바코드 목록을 먼저 Ctrl+C 해주세요." -ForegroundColor Red
        Read-Host "종료하려면 엔터를 누르세요"
        exit 1
    }
    $rawLines = $clip -split "`r?`n"
    Write-Host "`n-> 클립보드에서 바코드를 불러왔습니다." -ForegroundColor Green
} else {
    if (-not (Test-Path $barcodeFile)) {
        Write-Host "`n[오류] barcodes.txt 파일이 없습니다: $barcodeFile" -ForegroundColor Red
        Read-Host "종료하려면 엔터를 누르세요"
        exit 1
    }
    $rawLines = Get-Content -Path $barcodeFile -Encoding UTF8
    Write-Host "`n-> barcodes.txt 파일에서 바코드를 불러왔습니다." -ForegroundColor Green
}

$barcodes = Parse-Barcodes $rawLines
$total = $barcodes.Count

if ($total -eq 0) {
    Write-Host "`n[오류] 입력할 바코드가 없습니다." -ForegroundColor Red
    Read-Host "종료하려면 엔터를 누르세요"
    exit 1
}

Write-Host "-> 총 ${total}개 바코드 준비 완료 (첫 번째: $($barcodes[0]) / 마지막: $($barcodes[$total - 1]))" -ForegroundColor Yellow
Write-Host ""
Write-Host "[사용 방법]" -ForegroundColor White
Write-Host "  1. 아래에서 엔터를 누르면 5초 카운트다운이 시작됩니다."
Write-Host "  2. 5초 안에 POS [프라이스카드인쇄] 창의 '품명/바코드' 입력칸을 클릭해 주세요."
Write-Host "  3. 중간에 멈추고 싶으면 마우스를 화면 왼쪽 맨 위 모서리(0,0)로 옮기세요!" -ForegroundColor DarkYellow
Write-Host ""
Read-Host "준비되셨으면 엔터를 누르세요"

for ($sec = 5; $sec -ge 1; $sec--) {
    Write-Host "  ${sec}초 후 자동 입력 시작... (지금 POS 입력칸을 클릭하세요!)" -ForegroundColor Cyan
    if ($sec -le 3) {
        try { [Console]::Beep(700, 90) } catch {}
    }
    Start-Sleep -Seconds 1
}

Write-Host "`n▶ 자동 입력 시작!" -ForegroundColor Green
$completed = 0
$aborted = $false

for ($i = 0; $i -lt $total; $i++) {
    $pos = [System.Windows.Forms.Cursor]::Position
    if ($pos.X -le 10 -and $pos.Y -le 10) {
        Write-Host "`n[긴급 정지] 마우스가 화면 왼쪽 상단 모서리에 있어 중단했습니다. (${completed}/${total} 완료)" -ForegroundColor Red
        $aborted = $true
        break
    }

    $code = $barcodes[$i]
    $safe = Escape-SendKeys $code
    Write-Host ("  [{0}/{1}] {2}" -f ($i + 1), $total, $code)

    [System.Windows.Forms.SendKeys]::SendWait($safe)
    Start-Sleep -Milliseconds 80
    [System.Windows.Forms.SendKeys]::SendWait("{ENTER}")
    Start-Sleep -Milliseconds 450

    $completed++
}

Write-Host ""
if (-not $aborted) {
    try { [Console]::Beep(1000, 180) } catch {}
    Write-Host "✅ 전체 ${completed}/${total}개 바코드 자동 입력 완료!" -ForegroundColor Green
}
Write-Host ""
Write-Host "※ 만약 POS 창에 글자가 안 쳐졌다면, 배치파일을 우클릭 -> [관리자 권한으로 실행]해 주세요." -ForegroundColor DarkGray
Read-Host "창을 닫으려면 엔터를 누르세요"
