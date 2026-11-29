import type { CaptureMode, MediaKind } from "./types";

/** Which captures a clue needs. `photo_required: false` means no capture at all. */
export function requiredKinds(clue: { photo_required: boolean; capture_mode?: CaptureMode | null }): MediaKind[] {
  if (!clue.photo_required) return [];
  const mode = clue.capture_mode ?? "photo";
  return mode === "both" ? ["photo", "video"] : [mode];
}

export const LIVE_STATUSES = ["pending", "approved", "flagged"] as const;

export const VIDEO_MIME = ["video/mp4", "video/webm", "video/quicktime"] as const;

/** "video/webm;codecs=vp9,opus" → "video/webm" */
export function baseMime(m: string) {
  return m.split(";")[0].trim().toLowerCase();
}
