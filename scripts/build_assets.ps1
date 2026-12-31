# Build web-optimized photos, thumbnails, and yearbook-data.js
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

$workspace = "d:\antigravity\1151231-114學年度投中畢冊"
$photoDir = Join-Path $workspace "assets\photos"
$thumbDir = Join-Path $workspace "assets\thumbs"
$dataDir  = Join-Path $workspace "data"

New-Item -ItemType Directory -Force -Path $photoDir | Out-Null
New-Item -ItemType Directory -Force -Path $thumbDir | Out-Null
New-Item -ItemType Directory -Force -Path $dataDir  | Out-Null

# JPEG Encoder setup
$jpegCodec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }

function Save-ResizedJpeg {
    param(
        [string]$SrcPath,
        [string]$DstPhotoPath,
        [string]$DstThumbPath,
        [int]$MaxPhotoDim = 1600,
        [int]$MaxThumbDim = 560,
        [long]$PhotoQuality = 82,
        [long]$ThumbQuality = 78
    )

    $tempFile = $null
    $loadPath = $SrcPath
    $ext = [System.IO.Path]::GetExtension($SrcPath).ToLower()

    if ($ext -eq ".heic") {
        $tempFile = Join-Path $env:TEMP ("heic_" + [guid]::NewGuid().ToString() + ".jpg")
        & ffmpeg -y -loglevel error -i $SrcPath -frames:v 1 -q:v 2 $tempFile
        if (-not (Test-Path $tempFile)) {
            throw "Failed to convert HEIC: $SrcPath"
        }
        $loadPath = $tempFile
    }

    $img = $null
    try {
        # Load into memory stream to avoid file locks
        $bytes = [System.IO.File]::ReadAllBytes($loadPath)
        $ms = New-Object System.IO.MemoryStream(,$bytes)
        $img = [System.Drawing.Image]::FromStream($ms)

        # Apply EXIF orientation if present (0x0112 = 274)
        if ($img.PropertyIdList -contains 274) {
            $prop = $img.GetPropertyItem(274)
            $orient = [BitConverter]::ToUInt16($prop.Value, 0)
            switch ($orient) {
                2 { $img.RotateFlip([System.Drawing.RotateFlipType]::RotateNoneFlipX) }
                3 { $img.RotateFlip([System.Drawing.RotateFlipType]::Rotate180FlipNone) }
                4 { $img.RotateFlip([System.Drawing.RotateFlipType]::Rotate180FlipX) }
                5 { $img.RotateFlip([System.Drawing.RotateFlipType]::Rotate90FlipX) }
                6 { $img.RotateFlip([System.Drawing.RotateFlipType]::Rotate90FlipNone) }
                7 { $img.RotateFlip([System.Drawing.RotateFlipType]::Rotate270FlipX) }
                8 { $img.RotateFlip([System.Drawing.RotateFlipType]::Rotate270FlipNone) }
            }
        }

        $origW = $img.Width
        $origH = $img.Height

        # Helper to resize & save
        function Write-Scaled([System.Drawing.Image]$source, [string]$outPath, [int]$maxDim, [long]$qual) {
            $w = $source.Width
            $h = $source.Height
            $scale = 1.0
            if ($w -gt $maxDim -or $h -gt $maxDim) {
                $scale = [Math]::Min($maxDim / [double]$w, $maxDim / [double]$h)
            }
            $newW = [Math]::Max(1, [int][Math]::Round($w * $scale))
            $newH = [Math]::Max(1, [int][Math]::Round($h * $scale))

            $bmp = New-Object System.Drawing.Bitmap($newW, $newH)
            try {
                $g = [System.Drawing.Graphics]::FromImage($bmp)
                try {
                    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
                    $g.InterpolationMode  = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
                    $g.SmoothingMode      = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
                    $g.PixelOffsetMode    = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
                    $g.Clear([System.Drawing.Color]::White)
                    $g.DrawImage($source, 0, 0, $newW, $newH)
                } finally {
                    $g.Dispose()
                }
                $ep = New-Object System.Drawing.Imaging.EncoderParameters(1)
                $ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, $qual)
                $bmp.Save($outPath, $jpegCodec, $ep)
                $ep.Dispose()
            } finally {
                $bmp.Dispose()
            }
            return @{ w = $newW; h = $newH }
        }

        $pDims = Write-Scaled $img $DstPhotoPath $MaxPhotoDim $PhotoQuality
        $tDims = Write-Scaled $img $DstThumbPath $MaxThumbDim $ThumbQuality

        $ms.Dispose()
        return @{ w = $pDims.w; h = $pDims.h; origW = $origW; origH = $origH }
    } finally {
        if ($img -ne $null) { $img.Dispose() }
        if ($tempFile -and (Test-Path $tempFile)) { Remove-Item $tempFile -Force }
    }
}

# 1. Process Cover Images
Write-Output "Processing cover images..."
$coverSpreadSrc = "D:\115訓育組\學年度活動\114\封面\封面+封底.jpg"
$coverBackSrc   = "D:\115訓育組\學年度活動\114\封面\封底最後確認.png"

# Save spread & back
$spreadInfo = Save-ResizedJpeg $coverSpreadSrc (Join-Path $photoDir "cover-spread.jpg") (Join-Path $thumbDir "cover-spread.jpg") 1800 720 88 82
$backInfo   = Save-ResizedJpeg $coverBackSrc   (Join-Path $photoDir "cover-back.jpg")   (Join-Path $thumbDir "cover-back.jpg")   1600 640 88 82

# Crop front cover (right half including spine from x=49.5% to 100%) from 封面+封底.jpg
$spreadBytes = [System.IO.File]::ReadAllBytes($coverSpreadSrc)
$spreadMs = New-Object System.IO.MemoryStream(,$spreadBytes)
$spreadImg = [System.Drawing.Image]::FromStream($spreadMs)
$cropX = [int][Math]::Round($spreadImg.Width * 0.495)
$cropW = $spreadImg.Width - $cropX
$cropH = $spreadImg.Height
$frontBmp = New-Object System.Drawing.Bitmap($cropW, $cropH)
$g = [System.Drawing.Graphics]::FromImage($frontBmp)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.DrawImage($spreadImg, (New-Object System.Drawing.Rectangle(0, 0, $cropW, $cropH)), (New-Object System.Drawing.Rectangle($cropX, 0, $cropW, $cropH)), [System.Drawing.GraphicsUnit]::Pixel)
$g.Dispose()
$frontTemp = Join-Path $env:TEMP "front_crop.png"
$frontBmp.Save($frontTemp, [System.Drawing.Imaging.ImageFormat]::Png)
$frontBmp.Dispose()
$spreadImg.Dispose()
$spreadMs.Dispose()
$frontInfo = Save-ResizedJpeg $frontTemp (Join-Path $photoDir "cover-front.jpg") (Join-Path $thumbDir "cover-front.jpg") 1600 640 88 82
Remove-Item $frontTemp -Force

# Natural sort helper
function Sort-Natural {
    param([array]$Items)
    return $Items | Sort-Object { [regex]::Replace($_.Name, '\d+', { $args[0].Value.PadLeft(10, '0') }) }
}

function Clean-Caption {
    param([string]$FileName, [string]$Mode = "general")
    $base = [System.IO.Path]::GetFileNameWithoutExtension($FileName)
    $base = $base -replace '\s+', ' '
    $base = $base.Trim()
    if ($Mode -eq "staff") {
        # Strip leading numbering like "1." or "10."
        $base = $base -replace '^\d+\.\s*', ''
    } elseif ($Mode -eq "activity") {
        # Clean LINE_ALBUM_ prefixes and trailing date codes
        $base = $base -replace '^LINE_ALBUM_', ''
        $base = $base -replace '_\d{6}_\d+$', ''
        $base = $base -replace '^S__\d+(_0)?$', '活動剪影'
        $base = $base -replace '^DSC_\d+$', '精采瞬間'
        $base = $base -replace '^IMG_\d+$', '活動紀錄'
    }
    return $base
}

$imgExts = @(".jpg", ".jpeg", ".png", ".bmp", ".heic")
$counter = 0
$totalBytesOrig = 0L

function Process-Folder {
    param(
        [string]$FolderPath,
        [string]$Prefix,
        [string]$CaptionMode = "general",
        [int]$MaxPhotoDim = 1600,
        [bool]$Deduplicate = $false
    )
    $files = Get-ChildItem -LiteralPath $FolderPath -File | Where-Object { $imgExts -contains $_.Extension.ToLower() }
    $files = Sort-Natural $files
    $seenHashes = @{}
    $results = @()
    $idx = 0

    foreach ($f in $files) {
        if ($Deduplicate) {
            $h = (Get-FileHash -LiteralPath $f.FullName -Algorithm MD5).Hash
            if ($seenHashes.ContainsKey($h)) { continue }
            $seenHashes[$h] = $true
        }
        $idx++
        $script:counter++
        $script:totalBytesOrig += $f.Length
        $slug = "{0}_{1:D3}.jpg" -f $Prefix, $idx
        $dstP = Join-Path $photoDir $slug
        $dstT = Join-Path $thumbDir $slug
        $dims = Save-ResizedJpeg $f.FullName $dstP $dstT $MaxPhotoDim 560 82 78
        $caption = Clean-Caption $f.Name $CaptionMode
        $isGroup = ($f.Name -match '合照|團照|分開\.jpg|^合\.jpg')
        $results += [ordered]@{
            id       = "$Prefix-$idx"
            src      = "assets/photos/$slug"
            thumb    = "assets/thumbs/$slug"
            caption  = $caption
            origName = $f.Name
            w        = $dims.w
            h        = $dims.h
            isGroup  = $isGroup
        }
    }
    return $results
}

$baseCommon = "D:\115訓育組\學年度活動\114\共同頁照片"

Write-Output "Processing common pages..."
$principalPhotos = Process-Folder (Join-Path $baseCommon "4.校長ok") "p04_principal" "staff" 1600
$ptaPhotos       = Process-Folder (Join-Path $baseCommon "5.家長會長ok") "p05_pta" "staff" 1600
$allStaffPhotos  = Process-Folder (Join-Path $baseCommon "6.7.全校教職員合照ok") "p06_allstaff" "general" 2400

$campusPhotos    = Process-Folder (Join-Path $baseCommon "8.9.校園景致ok") "p08_campus" "activity" 1600
$g1TripPhotos    = Process-Folder (Join-Path $baseCommon "10.11.一年級校外教學ok") "p10_g1trip" "activity" 1600
$g2CampPhotos    = Process-Folder (Join-Path $baseCommon "12.13.二年級隔宿露營ok") "p12_g2camp" "activity" 1600
$g3GradPhotos    = Process-Folder (Join-Path $baseCommon "14.15. 三年級畢業旅行ok") "p14_g3grad" "activity" 1600
$modelPhotos     = Process-Folder (Join-Path $baseCommon "16.17.模範生發表") "p16_model" "activity" 1600
$badmintonPhotos = Process-Folder (Join-Path $baseCommon "18.19.班際羽球賽ok") "p18_badminton" "activity" 1600
$musicPhotos     = Process-Folder (Join-Path $baseCommon "20. 國樂口琴ok") "p20_music" "activity" 1600
$talentPhotos    = Process-Folder (Join-Path $baseCommon "21.才藝表演ok") "p21_talent" "activity" 1600

Write-Output "Processing staff & teachers..."
$staffAdminExt   = Process-Folder (Join-Path $baseCommon "22.人事室 會計室 補校ok") "p22_admin_ext" "staff" 1200
$staffAcademic   = Process-Folder (Join-Path $baseCommon "23.教務處ok") "p23_academic" "staff" 1400
$staffStudent    = Process-Folder (Join-Path $baseCommon "24.學務處ok") "p24_student" "staff" 1400
$staffGeneral    = Process-Folder (Join-Path $baseCommon "25.總務處ok") "p25_general" "staff" 1400
$staffCounsel    = Process-Folder (Join-Path $baseCommon "26.輔導室ok") "p26_counsel" "staff" 1400
$staffG3         = Process-Folder (Join-Path $baseCommon "27.三導ok") "p27_g3" "staff" 1200
$staffG2         = Process-Folder (Join-Path $baseCommon "28.二導ok") "p28_g2" "staff" 1200
$staffG1         = Process-Folder (Join-Path $baseCommon "29.一導ok") "p29_g1" "staff" 1200
$staffSubject    = Process-Folder (Join-Path $baseCommon "30.31.專任") "p30_subject" "staff" 1200

Write-Output "Processing evening school (進修部)..."
$eveningAll = Process-Folder "D:\115訓育組\學年度活動\114\進修部畢業紀念冊照片夾" "ev_photo" "activity" 1600 $true

# Group evening school photos by theme
$eveningGroups = [ordered]@{
    "畢業團體照與開學典禮" = @()
    "114上學期成績優良獎" = @()
    "2025.12.06 台南戶外教學" = @()
    "12.23 嘉義台南一日遊" = @()
    "01.27 苗栗快樂一日遊" = @()
    "課堂風采與跨年紀錄" = @()
    "同樂聚餐與活動花絮" = @()
}

foreach ($item in $eveningAll) {
    $n = $item.origName
    if ($n -match '畢業團體照|開學典禮') {
        $eveningGroups["畢業團體照與開學典禮"] += $item
    } elseif ($n -match '成績優良獎') {
        $eveningGroups["114上學期成績優良獎"] += $item
    } elseif ($n -match '台南戶外教學') {
        $eveningGroups["2025.12.06 台南戶外教學"] += $item
    } elseif ($n -match '嘉義台南一日遊') {
        $eveningGroups["12.23 嘉義台南一日遊"] += $item
    } elseif ($n -match '苗栗快樂一日遊') {
        $eveningGroups["01.27 苗栗快樂一日遊"] += $item
    } elseif ($n -match '地理課|國文課|自然課跨年') {
        $eveningGroups["課堂風采與跨年紀錄"] += $item
    } else {
        $eveningGroups["同樂聚餐與活動花絮"] += $item
    }
}

$eveningSections = @()
$evIdx = 0
foreach ($k in $eveningGroups.Keys) {
    $evIdx++
    if ($eveningGroups[$k].Count -gt 0) {
        $eveningSections += [ordered]@{
            id     = "ev-$evIdx"
            title  = $k
            photos = $eveningGroups[$k]
        }
    }
}

# Build manifest object
$data = [ordered]@{
    meta = [ordered]@{
        school       = "南投縣立南投國民中學"
        schoolEn     = "Nantou Junior High School"
        year         = "114 學年度"
        edition      = "第 56 屆暨補校第 51 屆畢業紀念專輯"
        yearAd       = "2026"
        totalPhotos  = $counter + 3
        generatedAt  = (Get-Date -Format "yyyy-MM-dd HH:mm")
    }
    covers = [ordered]@{
        front  = [ordered]@{ src = "assets/photos/cover-front.jpg";  thumb = "assets/thumbs/cover-front.jpg";  w = $frontInfo.w;  h = $frontInfo.h;  caption = "114 學年度畢業紀念冊封面" }
        back   = [ordered]@{ src = "assets/photos/cover-back.jpg";   thumb = "assets/thumbs/cover-back.jpg";   w = $backInfo.w;   h = $backInfo.h;   caption = "114 學年度畢業紀念冊封底" }
        spread = [ordered]@{ src = "assets/photos/cover-spread.jpg"; thumb = "assets/thumbs/cover-spread.jpg"; w = $spreadInfo.w; h = $spreadInfo.h; caption = "封面與封底完整展開圖" }
    }
    history = @(
        "在政府推動一鄉鎮一初中教育政策下，民國 51 年仲夏成立籌備委員會，由縣政府教育科長管叔彬先生兼籌備主任，地方士紳張慶沛、簡清章等百餘人，聯合發動募捐，在現址南投市漳和里祖祠路購山坡地 1.3 甲多。51 年冬完成興建教室 5 間，招收新生 4 班男女共 206 人，於 12 月 27 日由平和國小遷回上課。民國 53 年 4 月 4 日奉准獨立為「南投縣立南投初級中學」，同時派李迫爐先生為首任校長。56 年 2 月改派李恩魁先生接任。翌年，全國實施九年國民教育，易名為「南投縣立南投國民中學」，62 年附設補校，73 年成立美術班，104 年成立體育班，105 年成立技藝班。從民國 63 年 8 月，經歷官鐸先生、廖名塘先生、薛向瑛先生、陳文彥先生、林鴻盛先生、張忠昌先生、馬惠娣女士、戴國華先生、陳振森先生、羅丞書代理校長與陳恆旭先生後，而 114 年 8 月起由劉松彥先生接任本校校長。",
        "本校學區包括平和、漳和、漳興、康壽、新豐、僑建等 6 所小學。現有美術班 3 班、體育班 3 班、資源班 1 班、普通班 17 班及補校 3 班，學生計有 537 人。創校至今 63 年，在歷任校長苦心擘畫，銳意經營，及全體師生同心努力，秉持國家教育政策，正確教育理念，為本校奠定良好基礎。",
        "九二一大地震，教室毀壞 45 間，需整修、補強 27 間。期間停課數週，趕搭臨時教室，勉強復課，教學空間更是嚴重不足，幸獲得聯合報、中視、中廣認養經費 1 億餘元，慈濟功德會參與規劃設計發包興建，於 91 年 4 月 11 日新教室落成。91 年 12 月 12 日舉辦「揮別九二一歡喜慶落成，校園重建落成感恩活動」。",
        "本校環境優美，師資陣容堅強，學生勤奮向學，家長對學校向心力極強，深得地方信任與讚賞。此優質家園，以「勤樸」為主軸，營塑「教學創新、藝文陶冶、多元能力、人文關懷」的美好願景，發揚「牛運堀」——「踏實耕耘、任勞任怨、犧牲奉獻、奮力向前」的在地精神！更以校徽「縣投中——南投首學，南投國中，南投第一！」的精髓，達成「五育均衡育勤樸，多元發展塑全人」的目標。"
    )
    blessings = @(
        [ordered]@{
            role   = "校長祝福語"
            name   = "劉松彥 校長"
            date   = "2026.2.28"
            quote  = "認真。負責。善良。成為更好的自己。"
            photo  = $principalPhotos[0]
        },
        [ordered]@{
            role   = "家長會長祝福語"
            name   = "王錦澔 會長"
            date   = "113 學年度家長會長"
            quote  = "日日無所事事，縱百歲亦屬虛度。`n時時有所作為，縱瞬間也是一生。`n隨時充實所學技能，創造無限大可能。"
            photo  = $ptaPhotos[0]
        }
    )
    allStaff = $allStaffPhotos
    activities = @(
        [ordered]@{ id = "campus";    page = "P.8–9";   title = "校園景致";       subtitle = "光影交錯的投中日常與學生攝影作品";   photos = $campusPhotos },
        [ordered]@{ id = "g1-trip";   page = "P.10–11"; title = "一年級校外教學"; subtitle = "初入投中的歡樂足跡（301–307）";       photos = $g1TripPhotos },
        [ordered]@{ id = "g2-camp";   page = "P.12–13"; title = "二年級隔宿露營"; subtitle = "汗水、營火與並肩作戰的青春記憶";     photos = $g2CampPhotos },
        [ordered]@{ id = "g3-grad";   page = "P.14–15"; title = "三年級畢業旅行"; subtitle = "走遍山海，收藏最燦爛的笑顏（301–307）"; photos = $g3GradPhotos },
        [ordered]@{ id = "model";     page = "P.16–17"; title = "模範生發表與選舉"; subtitle = "民主參與、自信發聲的榮耀時刻";     photos = $modelPhotos },
        [ordered]@{ id = "badminton"; page = "P.18–19"; title = "班際羽球賽";     subtitle = "球場上的熱血對決與團隊默契";         photos = $badmintonPhotos },
        [ordered]@{ id = "music";     page = "P.20";    title = "國樂與口琴比賽"; subtitle = "悠揚樂聲響徹舞台的榮耀篇章";         photos = $musicPhotos },
        [ordered]@{ id = "talent";    page = "P.21";    title = "才藝表演";       subtitle = "閃耀舞台、盡情揮灑青春才華";         photos = $talentPhotos }
    )
    staffGroups = @(
        [ordered]@{ id = "admin-ext"; page = "P.22";    title = "人事室・會計室・進修部"; photos = $staffAdminExt },
        [ordered]@{ id = "academic";  page = "P.23";    title = "教務處";                 photos = $staffAcademic },
        [ordered]@{ id = "student";   page = "P.24";    title = "學務處";                 photos = $staffStudent },
        [ordered]@{ id = "general";   page = "P.25";    title = "總務處";                 photos = $staffGeneral },
        [ordered]@{ id = "counsel";   page = "P.26";    title = "輔導室";                 photos = $staffCounsel },
        [ordered]@{ id = "g3-mentor"; page = "P.27";    title = "三年級導師";             photos = $staffG3 },
        [ordered]@{ id = "g2-mentor"; page = "P.28";    title = "二年級導師";             photos = $staffG2 },
        [ordered]@{ id = "g1-mentor"; page = "P.29";    title = "一年級導師";             photos = $staffG1 },
        [ordered]@{ id = "subject";   page = "P.30–31"; title = "專任教師";               photos = $staffSubject }
    )
    eveningSections = $eveningSections
}

$json = $data | ConvertTo-Json -Depth 10 -Compress
$jsContent = "window.YEARBOOK_DATA = $json;"
[System.IO.File]::WriteAllText((Join-Path $dataDir "yearbook-data.js"), $jsContent, (New-Object System.Text.UTF8Encoding $false))

$totalPhotoBytes = (Get-ChildItem $photoDir -File | Measure-Object Length -Sum).Sum
$totalThumbBytes = (Get-ChildItem $thumbDir -File | Measure-Object Length -Sum).Sum

Write-Output "DONE!"
Write-Output ("Processed photos: {0} (+ 3 covers)" -f $counter)
Write-Output ("Original size: {0:N2} MB" -f ($totalBytesOrig / 1MB))
Write-Output ("Web photos size: {0:N2} MB" -f ($totalPhotoBytes / 1MB))
Write-Output ("Thumbnails size: {0:N2} MB" -f ($totalThumbBytes / 1MB))
