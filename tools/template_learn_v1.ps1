param(
  [int[]]$TargetWidths = @(1000, 750),
  [string]$LearningRoot = "templates\\learning",
  [int]$TopKClasses = 12,
  [int]$HammingThreshold = 10
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Drawing

function New-Dir([string]$Path) {
  if (-not (Test-Path $Path)) { New-Item -ItemType Directory -Path $Path -Force | Out-Null }
}

$nibblePop = @(0,1,1,2,1,2,2,3,1,2,2,3,2,3,3,4)
function Get-HammingHex([string]$A, [string]$B) {
  if ($A.Length -ne $B.Length) { return 64 }
  $dist = 0
  for ($i = 0; $i -lt $A.Length; $i++) {
    $xa = [Convert]::ToInt32($A.Substring($i, 1), 16)
    $xb = [Convert]::ToInt32($B.Substring($i, 1), 16)
    $x = $xa -bxor $xb
    $dist += $nibblePop[$x]
  }
  return $dist
}

function Get-aHash([System.Drawing.Image]$Img) {
  $small = New-Object System.Drawing.Bitmap 8, 8
  $g = [System.Drawing.Graphics]::FromImage($small)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.DrawImage($Img, 0, 0, 8, 8)
  $g.Dispose()

  $vals = New-Object double[] 64
  $sum = 0.0
  $k = 0
  for ($y = 0; $y -lt 8; $y++) {
    for ($x = 0; $x -lt 8; $x++) {
      $p = $small.GetPixel($x, $y)
      $l = 0.299 * $p.R + 0.587 * $p.G + 0.114 * $p.B
      $vals[$k] = $l
      $sum += $l
      $k++
    }
  }
  $avg = $sum / 64.0

  $bits = New-Object char[] 64
  for ($i = 0; $i -lt 64; $i++) {
    $bits[$i] = if ($vals[$i] -ge $avg) { '1' } else { '0' }
  }
  $small.Dispose()

  # bits(64) -> hex(16)
  $hex = ""
  for ($i = 0; $i -lt 16; $i++) {
    $n = 0
    for ($j = 0; $j -lt 4; $j++) {
      $n = $n * 2 + $(if ($bits[$i * 4 + $j] -eq '1') { 1 } else { 0 })
    }
    $hex += $n.ToString("x")
  }
  return $hex
}

function Get-Features([string]$Path) {
  $img = [System.Drawing.Image]::FromFile($Path)

  # Resize to small grayscale matrix for cheap edge density
  $w = 64
  $h = 64
  $bmp = New-Object System.Drawing.Bitmap $w, $h
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.DrawImage($img, 0, 0, $w, $h)
  $g.Dispose()

  $gray = New-Object double[] ($w * $h)
  $sum = 0.0
  for ($y = 0; $y -lt $h; $y++) {
    for ($x = 0; $x -lt $w; $x++) {
      $p = $bmp.GetPixel($x, $y)
      $l = 0.299 * $p.R + 0.587 * $p.G + 0.114 * $p.B
      $gray[$y * $w + $x] = $l
      $sum += $l
    }
  }
  $mean = $sum / ($w * $h)

  $edgeSum = 0.0
  $edgeN = 0
  for ($y = 0; $y -lt ($h - 1); $y++) {
    for ($x = 0; $x -lt ($w - 1); $x++) {
      $v = $gray[$y * $w + $x]
      $dx = [Math]::Abs($v - $gray[$y * $w + ($x + 1)])
      $dy = [Math]::Abs($v - $gray[($y + 1) * $w + $x])
      $edgeSum += ($dx + $dy)
      $edgeN += 2
    }
  }
  $edgeDensity = if ($edgeN -gt 0) { ($edgeSum / $edgeN) / 255.0 } else { 0.0 }

  $aHash = Get-aHash $img

  $out = [ordered]@{
    width = $img.Width
    height = $img.Height
    meanLuma = [Math]::Round($mean / 255.0, 4)
    edgeDensity = [Math]::Round($edgeDensity, 4)
    aHash = $aHash
  }

  $bmp.Dispose()
  $img.Dispose()

  return $out
}

function Read-Json([string]$Path) {
  if (-not (Test-Path $Path)) { return $null }
  return (Get-Content -Path $Path -Raw) | ConvertFrom-Json
}

function Write-Json([object]$Obj, [string]$Path, [int]$Depth = 10) {
  ($Obj | ConvertTo-Json -Depth $Depth) | Set-Content -Path $Path -Encoding UTF8
}

$featuresDir = Join-Path $LearningRoot "features"
$clustersDir = Join-Path $LearningRoot "clusters"
$reportsDir = Join-Path $LearningRoot "reports"
New-Dir $featuresDir
New-Dir $clustersDir
New-Dir $reportsDir

$runtimeRoot = "templates\\runtime"
New-Dir $runtimeRoot

$registryPath = "templates\\registry.json"
$registry = Read-Json $registryPath
if (-not $registry) {
  $registry = [ordered]@{ version = 1; templates = @() }
}
if (-not $registry.templates) { $registry.templates = @() }

foreach ($tw in $TargetWidths) {
  $secRoot = Join-Path $LearningRoot ("sections_w{0}" -f $tw)
  if (-not (Test-Path $secRoot)) {
    Write-Host ("[template_learn] skip width {0}: missing {1}" -f $tw, $secRoot)
    continue
  }

  $sectionFiles = Get-ChildItem -Path $secRoot -Recurse -File -Include *.jpg,*.jpeg,*.png
  Write-Host ("[template_learn] width {0}: found {1} section images" -f $tw, $sectionFiles.Count)

  $items = @()
  foreach ($f in $sectionFiles) {
    $refId = Split-Path $f.DirectoryName -Leaf
    $feat = Get-Features $f.FullName
    $items += [ordered]@{
      refId = $refId
      path = $f.FullName
      file = $f.Name
      targetWidth = $tw
      features = $feat
    }
  }

  $featuresPath = Join-Path $featuresDir ("sections_w{0}.json" -f $tw)
  Write-Json ([ordered]@{
    targetWidth = $tw
    createdAt = (Get-Date).ToString("s")
    count = $items.Count
    items = $items
  }) $featuresPath 12
  Write-Host ("[template_learn] features: {0}" -f $featuresPath)

  # Clustering by aHash (order-dependent, v1)
  $clusters = @()
  foreach ($it in $items) {
    $hash = $it.features.aHash
    $assigned = $false
    for ($ci = 0; $ci -lt $clusters.Count; $ci++) {
      $rep = $clusters[$ci].repHash
      if ((Get-HammingHex $rep $hash) -le $HammingThreshold) {
        $clusters[$ci].items += $it
        $assigned = $true
        break
      }
    }
    if (-not $assigned) {
      $clusters += [ordered]@{ repHash = $hash; items = @($it) }
    }
  }

  $clusters = $clusters | Sort-Object { $_.items.Count } -Descending

  $classMap = @{}
  for ($i = 0; $i -lt $clusters.Count; $i++) {
    $cls = if ($i -lt $TopKClasses) { ("C{0:00}" -f ($i + 1)) } else { "OTHER" }
    $clusters[$i]["class"] = $cls
    foreach ($it in $clusters[$i].items) {
      $classMap[$it.path] = $cls
    }
  }

  $clusterSummary = @()
  foreach ($c in $clusters) {
    $rep = $c.items[0]
    $clusterSummary += [ordered]@{
      class = $c.class
      repHash = $c.repHash
      count = $c.items.Count
      representative = [ordered]@{
        refId = $rep.refId
        path = $rep.path
        file = $rep.file
      }
    }
  }

  $clustersPath = Join-Path $clustersDir ("clusters_w{0}.json" -f $tw)
  Write-Json ([ordered]@{
    targetWidth = $tw
    createdAt = (Get-Date).ToString("s")
    hammingThreshold = $HammingThreshold
    topK = $TopKClasses
    clusters = $clusterSummary
  }) $clustersPath 8
  Write-Host ("[template_learn] clusters: {0}" -f $clustersPath)

  # L-6: emit minimal DSL for top-K classes + update registry (v1 placeholders)
  $dslOutDir = Join-Path $runtimeRoot ("auto_w{0}" -f $tw)
  New-Dir $dslOutDir

  foreach ($c in ($clusters | Select-Object -First $TopKClasses)) {
    $rep = $c.items[0]
    $tplId = ("AUTO_{0}_w{1}" -f $c.class, $tw)
    $dslPath = Join-Path $dslOutDir ("{0}.json" -f $tplId)

    $dsl = [ordered]@{
      id = $tplId
      version = 1
      class = $c.class
      targetWidth = $tw
      representative = [ordered]@{
        refId = $rep.refId
        path = $rep.path
        aHash = $rep.features.aHash
      }
      slots = @(
        @{ key = "bg"; type = "bg"; required = $true },
        @{ key = "product_cut"; type = "product_cut"; required = $false },
        @{ key = "support"; type = "support"; required = $false },
        @{ key = "text"; type = "text"; required = $true }
      )
      typography = @{
        minFontPx = 14
        lineHeightMin = 1.1
        lineHeightMax = 2.0
      }
      paddingRatio = 0.06
      notes = "Auto-generated v1 (aHash clustering). Layout rules/slot bboxes TBD."
      generatedAt = (Get-Date).ToString("s")
    }

    Write-Json $dsl $dslPath 8

    $existing = $registry.templates | Where-Object { $_.id -eq $tplId } | Select-Object -First 1
    if (-not $existing) {
      $registry.templates += [ordered]@{
        id = $tplId
        class = $c.class
        targetWidth = $tw
        path = $dslPath.Replace("\\", "/")
        generatedAt = $dsl.generatedAt
      }
    }
  }

  # L-7: "reproduction similarity" proxy report (min Hamming distance to any top-K rep)
  $repHashes = @{}
  foreach ($c in ($clusters | Select-Object -First $TopKClasses)) {
    $repHashes[$c.class] = $c.repHash
  }

  $scores = @()
  foreach ($it in $items) {
    $bestCls = $null
    $bestDist = 999
    foreach ($cls in $repHashes.Keys) {
      $d = Get-HammingHex $repHashes[$cls] $it.features.aHash
      if ($d -lt $bestDist) { $bestDist = $d; $bestCls = $cls }
    }
    $scores += [pscustomobject]([ordered]@{
      refId = $it.refId
      path = $it.path
      file = $it.file
      predictedClass = $bestCls
      hamming = $bestDist
      similarity = [Math]::Round(1.0 - ($bestDist / 64.0), 4)
    })
  }

  $avg = 0.0
  if ($scores.Count -gt 0) {
    $avg = ($scores | Measure-Object -Property similarity -Average).Average
  }

  $reportPath = Join-Path $reportsDir ("repro_score_w{0}.json" -f $tw)
  Write-Json ([ordered]@{
    targetWidth = $tw
    createdAt = (Get-Date).ToString("s")
    items = $scores.Count
    avgSimilarity = [Math]::Round($avg, 4)
    note = "v1 proxy metric = 1 - (min aHash hamming / 64). Higher is more visually similar."
  }) $reportPath 6
  Write-Host ("[template_learn] report: {0}" -f $reportPath)
}

# Persist registry (sorted)
$registry.templates = $registry.templates | Sort-Object id
Write-Json $registry $registryPath 6
Write-Host ("[template_learn] registry updated: {0} templates" -f $registry.templates.Count)

Write-Host "[template_learn] done"
