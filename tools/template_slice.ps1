param(
  [string]$RawRoot = "templates\\learning\\raw_refs",
  [int[]]$TargetWidths = @(1000, 750),
  [int]$MaxSlicesPerImage = 30
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Drawing

function New-Dir([string]$Path) {
  if (-not (Test-Path $Path)) { New-Item -ItemType Directory -Path $Path -Force | Out-Null }
}

function Get-JpegEncoder() {
  return [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq "image/jpeg" } | Select-Object -First 1
}

function Save-Jpeg([System.Drawing.Image]$Image, [string]$OutPath, [int]$Quality = 90) {
  $encoder = Get-JpegEncoder
  if (-not $encoder) { $Image.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Jpeg); return }
  $enc = [System.Drawing.Imaging.Encoder]::Quality
  $ep = New-Object System.Drawing.Imaging.EncoderParameters(1)
  $ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter($enc, [int64]$Quality)
  $Image.Save($OutPath, $encoder, $ep)
}

function Resize-ToWidth([System.Drawing.Image]$Img, [int]$TargetW) {
  if ($Img.Width -eq $TargetW) {
    return New-Object System.Drawing.Bitmap($Img)
  }
  $scale = $TargetW / [double]$Img.Width
  $newH = [int][Math]::Round($Img.Height * $scale)
  $bmp = New-Object System.Drawing.Bitmap($TargetW, $newH)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.DrawImage($Img, 0, 0, $TargetW, $newH)
  $g.Dispose()
  return $bmp
}

function Slice-Vertical([System.Drawing.Bitmap]$Bmp, [int]$ChunkH, [int]$MaxSlices) {
  $slices = @()
  $y = 0
  $idx = 1
  while ($y -lt $Bmp.Height -and $idx -le $MaxSlices) {
    $h = [Math]::Min($ChunkH, $Bmp.Height - $y)
    $rect = New-Object System.Drawing.Rectangle(0, $y, $Bmp.Width, $h)
    $slice = $Bmp.Clone($rect, $Bmp.PixelFormat)
    $slices += ,@($idx, $y, $h, $slice)
    $y += $h
    $idx += 1
  }
  return $slices
}

$outRoot = "templates\\learning"
New-Dir "$outRoot\\manifests"

foreach ($w in $TargetWidths) {
  New-Dir "$outRoot\\normalized_w$w"
  New-Dir "$outRoot\\sections_w$w"
}

$images = Get-ChildItem -Path $RawRoot -Recurse -File -Include *.jpg,*.jpeg,*.png
Write-Host ("[template_slice] Found {0} images" -f $images.Count)

foreach ($imgFile in $images) {
  $refId = Split-Path $imgFile.DirectoryName -Leaf
  foreach ($w in $TargetWidths) {
    New-Dir "$outRoot\\normalized_w$w\\$refId"
    New-Dir "$outRoot\\sections_w$w\\$refId"
  }
}

$manifestMap = @{}

foreach ($imgFile in $images) {
  $refId = Split-Path $imgFile.DirectoryName -Leaf
  if (-not $manifestMap.ContainsKey($refId)) { $manifestMap[$refId] = @() }

  $entry = [ordered]@{
    source = $imgFile.FullName
    normalized = @{}
    sections = @{}
  }

  $img = [System.Drawing.Image]::FromFile($imgFile.FullName)

  foreach ($w in $TargetWidths) {
    $normDir = "$outRoot\\normalized_w$w\\$refId"
    $secDir = "$outRoot\\sections_w$w\\$refId"
    $baseName = [IO.Path]::GetFileNameWithoutExtension($imgFile.Name)

    $normBmp = Resize-ToWidth $img $w
    $normPath = Join-Path $normDir ("{0}_w{1}.jpg" -f $baseName, $w)
    Save-Jpeg $normBmp $normPath 92
    $entry.normalized["$w"] = $normPath

    $chunkH = [int][Math]::Round($w * 1.4)
    $slices = Slice-Vertical $normBmp $chunkH $MaxSlicesPerImage

    $secPaths = @()
    foreach ($s in $slices) {
      $idx = $s[0]
      $sliceBmp = $s[3]
      $secPath = Join-Path $secDir ("{0}_w{1}_sec{2:000}.jpg" -f $baseName, $w, $idx)
      Save-Jpeg $sliceBmp $secPath 92
      $sliceBmp.Dispose()
      $secPaths += $secPath
    }
    $entry.sections["$w"] = $secPaths

    $normBmp.Dispose()
  }

  $img.Dispose()
  $manifestMap[$refId] += $entry
}

foreach ($refId in $manifestMap.Keys) {
  $manifestPath = "templates\\learning\\manifests\\$refId.json"
  $payload = [ordered]@{
    refId = $refId
    createdAt = (Get-Date).ToString("s")
    targetWidths = $TargetWidths
    sources = $manifestMap[$refId]
  }
  ($payload | ConvertTo-Json -Depth 6) | Set-Content -Path $manifestPath -Encoding UTF8
  Write-Host ("[template_slice] manifest: {0}" -f $manifestPath)
}

Write-Host "[template_slice] done"

