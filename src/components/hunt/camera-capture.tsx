"use client";
import { saveToPhone } from "@/lib/save-media";
import type { TeamState } from "@/lib/types";
import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CheckCircle2, Circle, ImageUp, Loader2, MapPin, RefreshCw, RotateCcw, Send, Square, SwitchCamera, X, Download } from "lucide-react";
import { Button } from "@/components/ui";
import { useToast } from "@/components/toast";
import { serverNow } from "@/hooks/use-server-clock";
import { loadBrowserSupabase } from "@/lib/supabase/lazy";
import { api, cn } from "@/lib/utils";

export interface CapturePosition {
  lat: number;
  lng: number;
  accuracy: number;
}

interface Props {
  open: boolean;
  onClose: () => void;
  clue: { id: string; number: number; title: string };
  verified: boolean;
  position: CapturePosition | null;
  allowGallery: boolean;
  maxSizeMb: number;
  /** "video" records a clip (with sound when allowed) instead of a still photo */
  kind?: "photo" | "video";
  maxVideoSeconds?: number;
  maxVideoMb?: number;
  suspendAntiCheat: (ms?: number) => void;
  onSubmitted: (state?: TeamState, media?: { blob: Blob; kind: "photo" | "video" }) => void;
  /** own-clues mode: this upload is final and ends the team's game */
  finalShot?: boolean;
  /** own-clues mode, not the last clue: one upload per clue, it opens the next */
  opensNext?: boolean;
}

function pickRecorderMime(): string {
  if (typeof MediaRecorder === "undefined") return "";
  const options = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
  return options.find((m) => MediaRecorder.isTypeSupported?.(m)) ?? "";
}

// 1600 px at 82% ≈ 350–500 KB: sharp on any phone screen, ~half the upload time of 1920 px/86%
const MAX_EDGE = 1600;

/**
 * Live in-browser camera capture. The camera stream starts only when this
 * screen is opened by the user and is stopped as soon as it closes.
 * Gallery upload is hidden unless the organiser enables it.
 */
export function CameraCapture({
  open,
  onClose,
  clue,
  verified,
  position,
  allowGallery,
  maxSizeMb,
  kind = "photo",
  maxVideoSeconds = 30,
  maxVideoMb = 40,
  suspendAntiCheat,
  onSubmitted,
  finalShot = false,
  opensNext = false,
}: Props) {
  const isVideo = kind === "video";
  const toast = useToast();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [multiCam, setMultiCam] = useState(false);
  const [status, setStatus] = useState<"starting" | "live" | "error">("starting");
  const [error, setError] = useState<string | null>(null);
  const [shot, setShot] = useState<{ blob: Blob; url: string; at: number; source: "camera" | "gallery"; duration?: number } | null>(null);
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recStartRef = useRef(0);
  const [recording, setRecording] = useState(false);
  const [recSecs, setRecSecs] = useState(0);
  const [clock, setClock] = useState(() => serverNow());

  const stop = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.onstop = null;
      recorderRef.current.stop();
    }
    recorderRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  const start = useCallback(
    async (mode: "environment" | "user") => {
      stop();
      setStatus("starting");
      setError(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus("error");
        setError("This browser does not support in-page camera capture. Try Chrome or Safari over HTTPS.");
        return;
      }
      suspendAntiCheat(12000); // permission prompt blurs the window on mobile
      try {
        const video = isVideo
          ? { facingMode: { ideal: mode }, width: { ideal: 1280 }, height: { ideal: 720 } }
          : { facingMode: { ideal: mode }, width: { ideal: 1920 }, height: { ideal: 1080 } };
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video, audio: isVideo });
        } catch (err) {
          // microphone refused/missing → record without sound rather than fail
          if (!isVideo) throw err;
          stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setStatus("live");
        const devices = await navigator.mediaDevices.enumerateDevices();
        setMultiCam(devices.filter((d) => d.kind === "videoinput").length > 1);
      } catch (e) {
        const name = (e as DOMException).name;
        setStatus("error");
        setError(
          name === "NotAllowedError"
            ? "Camera permission was denied. Allow camera access for this site in your browser settings, then retry."
            : name === "NotFoundError"
              ? "No camera found on this device."
              : "Could not start the camera. Close other apps using it and retry.",
        );
      }
    },
    [stop, suspendAntiCheat, isVideo],
  );

  useEffect(() => {
    if (open && !shot) start(facing);
    if (!open) {
      stop();
      setShot(null);
    }
    return () => {
      if (!open) stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => () => stop(), [stop]);

  useEffect(() => {
    if (!open) return;
    const id = setInterval(() => setClock(serverNow()), 1000);
    return () => clearInterval(id);
  }, [open]);

  function capture() {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const scale = Math.min(1, MAX_EDGE / Math.max(v.videoWidth, v.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(v.videoWidth * scale);
    canvas.height = Math.round(v.videoHeight * scale);
    const ctx = canvas.getContext("2d")!;
    if (facing === "user") {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        setShot({ blob, url: URL.createObjectURL(blob), at: serverNow(), source: "camera" });
        stop();
      },
      "image/jpeg",
      0.82,
    );
  }

  function startRecording() {
    const stream = streamRef.current;
    if (!stream || typeof MediaRecorder === "undefined") {
      toast({ kind: "error", title: "Video recording is not supported in this browser. Try Chrome or Safari." });
      return;
    }
    const mimeType = pickRecorderMime();
    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), videoBitsPerSecond: 1_800_000, audioBitsPerSecond: 96_000 });
    } catch {
      rec = new MediaRecorder(stream);
    }
    chunksRef.current = [];
    rec.ondataavailable = (e) => {
      if (e.data.size) chunksRef.current.push(e.data);
    };
    rec.onstop = () => {
      const type = (rec.mimeType || mimeType || "video/webm").split(";")[0];
      const blob = new Blob(chunksRef.current, { type });
      const duration = (performance.now() - recStartRef.current) / 1000;
      setRecording(false);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      if (!blob.size) return toast({ kind: "error", title: "Recording failed. Please try again." });
      setShot({ blob, url: URL.createObjectURL(blob), at: serverNow(), source: "camera", duration });
    };
    recorderRef.current = rec;
    recStartRef.current = performance.now();
    setRecSecs(0);
    rec.start(1000);
    setRecording(true);
  }

  function stopRecording() {
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") rec.stop();
    recorderRef.current = null;
  }

  // recording timer + automatic stop at the limit
  useEffect(() => {
    if (!recording) return;
    const id = setInterval(() => {
      const secs = (performance.now() - recStartRef.current) / 1000;
      setRecSecs(secs);
      if (secs >= maxVideoSeconds) stopRecording();
    }, 250);
    return () => clearInterval(id);
  }, [recording, maxVideoSeconds]);

  function retake() {
    if (shot) URL.revokeObjectURL(shot.url);
    setShot(null);
    start(facing);
  }

  function flip() {
    const next = facing === "environment" ? "user" : "environment";
    setFacing(next);
    start(next);
  }

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    const limit = isVideo ? maxVideoMb : maxSizeMb;
    if (f.size > limit * 1024 * 1024) return toast({ kind: "error", title: `${isVideo ? "Video" : "Image"} must be under ${limit} MB` });
    stop();
    setShot({ blob: f, url: URL.createObjectURL(f), at: serverNow(), source: "gallery" });
  }

  async function submitVideo() {
    if (!shot) return;
    if (shot.blob.size > maxVideoMb * 1024 * 1024) throw new Error(`Video is larger than ${maxVideoMb} MB — record a shorter clip.`);
    setProgress("Preparing upload…");
    const init = await api<{ path: string; token: string; mime: string }>("/api/team/video", {
      method: "POST",
      body: JSON.stringify({ action: "init", clue_id: clue.id, mime: shot.blob.type || "video/webm", size: shot.blob.size }),
    });
    setProgress(`Uploading video (${(shot.blob.size / 1024 / 1024).toFixed(1)} MB)…`);
    const { error } = await (await loadBrowserSupabase()).storage.from("submissions").uploadToSignedUrl(init.path, init.token, shot.blob, { contentType: init.mime });
    if (error) throw new Error("Upload failed — check your connection and retry.");
    setProgress("Saving…");
    return api<{ late: boolean; flagged: boolean; state?: TeamState }>("/api/team/video", {
      method: "POST",
      body: JSON.stringify({
        action: "finalize",
        clue_id: clue.id,
        path: init.path,
        captured_at: Math.round(shot.at),
        duration_s: shot.duration ?? null,
        source: shot.source,
        lat: position?.lat ?? null,
        lng: position?.lng ?? null,
        accuracy: position?.accuracy ?? null,
      }),
    });
  }

  async function submit() {
    if (!shot) return;
    setSending(true);
    try {
      if (isVideo) {
        const r = await submitVideo();
        toast({ kind: "success", title: "🎥 Video submitted", body: r?.late ? "Submitted after the deadline — late penalty applied." : "Waiting for organiser review." });
        URL.revokeObjectURL(shot.url);
        setShot(null);
        onSubmitted(r?.state, { blob: shot.blob, kind: "video" });
        onClose();
        return;
      }
      const fd = new FormData();
      const thumb = await makeThumb(shot.blob);
      if (thumb) fd.append("thumb", thumb, "thumb.jpg");
      fd.append("photo", shot.blob, "capture.jpg");
      fd.append("clue_id", clue.id);
      fd.append("captured_at", String(Math.round(shot.at)));
      fd.append("source", shot.source);
      if (position) {
        fd.append("lat", String(position.lat));
        fd.append("lng", String(position.lng));
        fd.append("accuracy", String(position.accuracy));
      }
      const r = await api<{ late: boolean; flagged: boolean; state?: TeamState }>("/api/team/submit-photo", { method: "POST", body: fd });
      toast({
        kind: r.flagged ? "warning" : "success",
        title: "📸 Photo submitted",
        body: r.flagged ? "Flagged for organiser review." : r.late ? "Submitted after the deadline — late penalty applied." : "Waiting for organiser review.",
      });
      URL.revokeObjectURL(shot.url);
      setShot(null);
      onSubmitted(r.state, { blob: shot.blob, kind: "photo" });
      onClose();
    } catch (e) {
      toast({ kind: "error", title: "Submission failed", body: (e as Error).message });
    } finally {
      setSending(false);
      setProgress(null);
    }
  }

  if (!open) return null;
  const ts = new Date(shot?.at ?? clock);

  return (
    <div className="fixed inset-0 z-[90] flex flex-col bg-black">
      {/* top bar */}
      <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-[max(12px,env(safe-area-inset-top))]">
        <button onClick={onClose} className="rounded-full bg-white/10 p-2 text-white" aria-label="Close camera">
          <X className="h-5 w-5" />
        </button>
        <div className="min-w-0 text-center">
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-slate-400">
            Clue {String(clue.number).padStart(2, "0")} · {isVideo ? "video" : "photo"}
          </p>
          <p className="truncate text-sm font-semibold text-white">{clue.title}</p>
        </div>
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider",
            verified ? "border-neon/40 bg-neon/15 text-neon" : "border-amber/40 bg-amber/15 text-amber",
          )}
        >
          {verified ? <CheckCircle2 className="h-3 w-3" /> : <MapPin className="h-3 w-3" />}
          {verified ? "Location verified" : "Not verified"}
        </span>
      </div>

      {/* viewport */}
      <div className="relative mx-3 flex-1 overflow-hidden rounded-3xl bg-ink-900">
        {shot && isVideo ? (
          <video src={shot.url} controls playsInline className="h-full w-full bg-black object-contain" />
        ) : shot ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={shot.url} alt="Captured preview" className="h-full w-full object-contain" />
        ) : (
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className={cn("h-full w-full object-cover", facing === "user" && "-scale-x-100")}
          />
        )}
        {/* frame overlay */}
        <div className="pointer-events-none absolute inset-5">
          {["left-0 top-0 border-l-2 border-t-2 rounded-tl-xl", "right-0 top-0 border-r-2 border-t-2 rounded-tr-xl", "bottom-0 left-0 border-b-2 border-l-2 rounded-bl-xl", "bottom-0 right-0 border-b-2 border-r-2 rounded-br-xl"].map((c) => (
            <span key={c} className={cn("absolute h-10 w-10 border-neon", c)} />
          ))}
          {!shot && (
            <span className="absolute left-1/2 top-1/2 h-8 w-8 -translate-x-1/2 -translate-y-1/2">
              <span className="absolute left-1/2 top-0 h-full w-px bg-white/40" />
              <span className="absolute left-0 top-1/2 h-px w-full bg-white/40" />
            </span>
          )}
        </div>
        {recording && (
          <div className="pointer-events-none absolute left-1/2 top-4 flex -translate-x-1/2 items-center gap-2 rounded-full bg-black/70 px-3 py-1 font-mono text-sm text-white">
            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-danger" />
            {Math.floor(recSecs)}s / {maxVideoSeconds}s
          </div>
        )}
        {progress && (
          <div className="absolute inset-0 z-10 grid place-items-center bg-black/60">
            <p className="flex items-center gap-2 text-sm text-white">
              <Loader2 className="h-5 w-5 animate-spin text-neon" /> {progress}
            </p>
          </div>
        )}
        <div
          className={cn(
            "pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between bg-gradient-to-t from-black/80 to-transparent p-4 font-mono text-[10px] text-slate-300",
            shot && isVideo && "hidden",
          )}
        >
          <span>
            {ts.toLocaleDateString("en-IN")} {ts.toLocaleTimeString("en-IN")}
            <br />
            {shot ? (shot.source === "camera" ? "LIVE CAPTURE" : "DEVICE UPLOAD") : recording ? "● RECORDING" : "LIVE"}
          </span>
          {position && (
            <span className="text-right">
              {position.lat.toFixed(5)}, {position.lng.toFixed(5)}
              <br />±{Math.round(position.accuracy)} m
            </span>
          )}
        </div>
        {status === "starting" && !shot && (
          <div className="absolute inset-0 grid place-items-center">
            <Loader2 className="h-8 w-8 animate-spin text-neon" />
          </div>
        )}
        {status === "error" && !shot && (
          <div className="absolute inset-0 grid place-items-center p-6 text-center">
            <div>
              <Camera className="mx-auto h-10 w-10 text-slate-600" />
              <p className="mt-3 text-sm text-slate-300">{error}</p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <Button onClick={() => start(facing)} size="sm">
                  <RefreshCw className="h-4 w-4" /> Retry camera
                </Button>
              </div>
              {!allowGallery && <p className="mt-3 text-xs text-slate-500">Gallery uploads are disabled. Contact an organiser if your device can&apos;t use the camera.</p>}
            </div>
          </div>
        )}
      </div>

      {/* controls */}
      {shot && (finalShot || opensNext) && (
        <p className="px-6 pt-4 text-center text-sm text-amber">
          {finalShot
            ? "Last clue! Only ONE upload — submitting this ends your team&apos;s game. Retake first if you&apos;re not happy with it."
            : "Only ONE upload per clue — submitting this opens your next clue. Retake first if you&apos;re not happy with it."}
        </p>
      )}
      <div className="flex items-center justify-around px-6 pb-[max(20px,env(safe-area-inset-bottom))] pt-5">
        {shot ? (
          <>
            <Button variant="secondary" size="lg" onClick={retake} disabled={sending}>
              <RotateCcw className="h-5 w-5" /> Retake
            </Button>
            <button
              onClick={async () => {
                suspendAntiCheat(60000); // the share sheet / download prompt is not leaving the hunt
                const ok = await saveToPhone(shot.blob, `shoot-your-shot-${clue.number}-${Date.now()}`);
                if (ok) toast({ kind: "success", title: isVideo ? "Video saved" : "Photo saved", body: "Check your Gallery / Photos (or Downloads)." });
              }}
              disabled={sending}
              className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20 disabled:opacity-40"
              aria-label={isVideo ? "Save video to phone" : "Save photo to phone"}
              title="Save to phone"
            >
              <Download className="h-5 w-5" />
            </button>
            <Button variant="primary" size="lg" onClick={submit} loading={sending}>
              <Send className="h-5 w-5" /> {finalShot ? `Submit final ${isVideo ? "video" : "photo"}` : `Submit ${isVideo ? "video" : "photo"}`}
            </Button>
          </>
        ) : (
          <>
            <div className="w-14">
              {allowGallery && (
                <>
                  <button
                    onClick={() => {
                      suspendAntiCheat(60000);
                      fileRef.current?.click();
                    }}
                    className="grid h-12 w-12 place-items-center rounded-full bg-white/10 text-white"
                    aria-label="Upload from device"
                  >
                    <ImageUp className="h-5 w-5" />
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept={isVideo ? "video/mp4,video/webm,video/quicktime" : "image/jpeg,image/png,image/webp"}
                    className="hidden"
                    onChange={onFile}
                  />
                </>
              )}
            </div>
            {isVideo ? (
              <button
                onClick={recording ? stopRecording : startRecording}
                disabled={status !== "live"}
                aria-label={recording ? "Stop recording" : "Start recording"}
                className="grid h-20 w-20 place-items-center rounded-full border-4 border-white/80 transition active:scale-95 disabled:opacity-40"
              >
                {recording ? (
                  <Square className="h-8 w-8 fill-danger text-danger" />
                ) : (
                  <Circle className="h-[60px] w-[60px] fill-danger text-danger" />
                )}
              </button>
            ) : (
              <button
                onClick={capture}
                disabled={status !== "live"}
                aria-label="Capture photo"
                className="grid h-20 w-20 place-items-center rounded-full border-4 border-white/80 transition active:scale-95 disabled:opacity-40"
              >
                <span className="h-[60px] w-[60px] rounded-full bg-neon shadow-[0_0_30px_rgba(57,255,136,.6)]" />
              </button>
            )}
            <div className="w-14">
              {multiCam && !recording && (
                <button onClick={flip} className="grid h-12 w-12 place-items-center rounded-full bg-white/10 text-white" aria-label="Switch camera">
                  <SwitchCamera className="h-5 w-5" />
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** ~360px JPEG preview for the organisers' photo grid (about 15-30 KB). Best effort. */
async function makeThumb(blob: Blob): Promise<Blob | null> {
  try {
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(1, 360 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(bmp.width * scale));
    c.height = Math.max(1, Math.round(bmp.height * scale));
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    return await new Promise((res) => c.toBlob((b) => res(b), "image/jpeg", 0.72));
  } catch {
    return null;
  }
}
