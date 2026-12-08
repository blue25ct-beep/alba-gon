# 편의점 알바곤(alba-gon) 로컬 백업 ZIP 생성 스크립트 (비밀번호 제외 · AI 공유 안전 버전)
$ErrorActionPreference = "Stop"

$repoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$backupDir = Join-Path $repoRoot "backups"
New-Item -ItemType Directory -Force -Path $backupDir | Out-Null

$dateTag = Get-Date -Format "yyyy-MM-dd_HHmm"
$staging = Join-Path $backupDir "_staging_$dateTag"
$zipPath = Join-Path $backupDir "alba-gon_backup_$dateTag.zip"

if (Test-Path $staging) { Remove-Item -Recurse -Force $staging }
New-Item -ItemType Directory -Force -Path $staging | Out-Null

# 1. AI 복원 가이드 포함
$guideSrc = Join-Path $backupDir "AI_RESTORE_GUIDE.md"
if (Test-Path $guideSrc) {
    Copy-Item $guideSrc (Join-Path $staging "AI_RESTORE_GUIDE.md")
}

# 2. 루트 필수 파일 복사 (.env 비밀번호 파일 제외)
$rootFiles = @(
    ".env.example", ".gitignore", "GEMINI.md", "README.md",
    "package.json", "package-lock.json",
    "[처음한번만실행]프로그램설치.bat", "[필수]자동발주봇_실행기.bat"
)
foreach ($f in $rootFiles) {
    $src = Join-Path $repoRoot $f
    if (Test-Path $src) { Copy-Item $src (Join-Path $staging $f) }
}

# 3. .github & scripts 폴더 복사
foreach ($dir in @(".github", "scripts")) {
    $src = Join-Path $repoRoot $dir
    if (Test-Path $src) { Copy-Item -Recurse -Force $src (Join-Path $staging $dir) }
}

# 4. client/ 복사 (node_modules, dist 제외)
$clientDst = Join-Path $staging "client"
New-Item -ItemType Directory -Force -Path $clientDst | Out-Null
Get-ChildItem (Join-Path $repoRoot "client") -Force | Where-Object {
    $_.Name -notin @("node_modules", "dist", ".env")
} | ForEach-Object {
    Copy-Item -Recurse -Force $_.FullName (Join-Path $clientDst $_.Name)
}

# 5. bot/ 복사 (node_modules, .env 제외 — JSON 백업 파일 전부 포함!)
$botDst = Join-Path $staging "bot"
New-Item -ItemType Directory -Force -Path $botDst | Out-Null
Get-ChildItem (Join-Path $repoRoot "bot") -Force | Where-Object {
    $_.Name -notin @("node_modules", ".env") -and -not $_.Name.StartsWith(".env.")
} | ForEach-Object {
    Copy-Item -Recurse -Force $_.FullName (Join-Path $botDst $_.Name)
}

# 6. ZIP 압축 생성
if (Test-Path $zipPath) { Remove-Item -Force $zipPath }
Compress-Archive -Path (Join-Path $staging "*") -DestinationPath $zipPath -CompressionLevel Optimal

# 7. 임시 스테이징 폴더 정리
Remove-Item -Recurse -Force $staging

$sizeMB = [math]::Round((Get-Item $zipPath).Length / 1MB, 2)
Write-Output "BACKUP_CREATED: $zipPath ($sizeMB MB)"
