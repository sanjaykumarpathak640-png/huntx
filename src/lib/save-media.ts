"use client";

/**
 * Save a photo/video the team just took to their phone.
 * - iPhone/iPad: the share sheet ("Save Image" / "Save Video" puts it in Photos).
 * - Android & desktop: a normal download (shows up in Gallery → Downloads).
 * Falls back to the other method if the first one isn't available.
 * Returns false if the person closed the share sheet.
 */
export async function saveToPhone(blob: Blob, baseName: string): Promise<boolean> {
  const ext = blob.type.includes("mp4") ? "mp4" : blob.type.includes("webm") ? "webm" : blob.type.includes("quicktime") ? "mov" : blob.type.includes("png") ? "png" : "jpg";
  const name = `${baseName}.${ext}`;
  const file = new File([blob], name, { type: blob.type || "image/jpeg" });
  const isApple = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const canShare = typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });

  if (isApple && canShare) {
    try {
      await navigator.share({ files: [file], title: name });
      return true;
    } catch (e) {
      if ((e as Error).name === "AbortError") return false;
    }
  }
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    return true;
  } catch {
    if (canShare) {
      try {
        await navigator.share({ files: [file], title: name });
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }
}
