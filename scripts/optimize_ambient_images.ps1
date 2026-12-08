param(
  [string]$SourceDir = (Join-Path $PSScriptRoot "..\backups\younme_images\ambient"),
  [string]$OutDir = (Join-Path $PSScriptRoot "..\client\public\images\ambient"),
  [int]$Size = 240,
  [long]$Quality = 78
)

$ErrorActionPreference = 'Stop'
if (-not (Test-Path $SourceDir)) {
  throw "SourceDir not found: $SourceDir"
}
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$code = @"
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;

public static class AmbientThumbBuilder
{
    public static string Run(string srcDir, string outDir, int size, long quality)
    {
        var files = Directory.GetFiles(srcDir, "*.jpg");
        var jpgCodec = ImageCodecInfo.GetImageEncoders().First(c => c.FormatID == ImageFormat.Jpeg.Guid);
        int ok = 0;
        int fail = 0;
        long totalBytes = 0;

        Parallel.ForEach(files, new ParallelOptions { MaxDegreeOfParallelism = Environment.ProcessorCount }, file =>
        {
            string outPath = Path.Combine(outDir, Path.GetFileName(file));
            try
            {
                using (var src = Image.FromFile(file))
                using (var bmp = new Bitmap(size, size, PixelFormat.Format24bppRgb))
                using (var g = Graphics.FromImage(bmp))
                {
                    g.Clear(Color.White);
                    g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    g.SmoothingMode = SmoothingMode.HighQuality;
                    g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                    g.CompositingQuality = CompositingQuality.HighQuality;

                    int pad = 8;
                    int inner = size - pad * 2;
                    double scale = Math.Min((double)inner / src.Width, (double)inner / src.Height);
                    int w = Math.Max(1, (int)Math.Round(src.Width * scale));
                    int h = Math.Max(1, (int)Math.Round(src.Height * scale));
                    int x = (size - w) / 2;
                    int y = (size - h) / 2;

                    g.DrawImage(src, x, y, w, h);

                    using (var ep = new EncoderParameters(1))
                    {
                        ep.Param[0] = new EncoderParameter(Encoder.Quality, quality);
                        bmp.Save(outPath, jpgCodec, ep);
                    }
                }
                var fi = new FileInfo(outPath);
                Interlocked.Add(ref totalBytes, fi.Length);
                Interlocked.Increment(ref ok);
            }
            catch
            {
                Interlocked.Increment(ref fail);
            }
        });

        double mb = totalBytes / 1024.0 / 1024.0;
        return string.Format("OK={0}, FAIL={1}, TOTAL_MB={2:F2}", ok, fail, mb);
    }
}
"@

Add-Type -TypeDefinition $code -ReferencedAssemblies System.Drawing, System.Core
$result = [AmbientThumbBuilder]::Run((Resolve-Path $SourceDir).Path, (Resolve-Path $OutDir).Path, $Size, $Quality)
Write-Output "AMBIENT_THUMBS_DONE: $result"
