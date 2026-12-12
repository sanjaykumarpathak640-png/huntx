import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDuration(ms: number, opts: { hours?: boolean } = {}): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (h > 0 || opts.hours) return `${pad(h)}:${pad(m)}:${pad(sec)}`;
  return `${pad(m)}:${pad(sec)}`;
}

/** "12 min 05 sec", "1 hr 02 min 05 sec" — how long a team took. */
export function humanDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (h > 0) return `${h} hr ${pad(m)} min ${pad(sec)} sec`;
  if (m > 0) return `${m} min ${pad(sec)} sec`;
  return `${sec} sec`;
}

export function formatDays(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  return d > 0 ? `${d}d ${formatDuration(ms - d * 86400000, { hours: true })}` : formatDuration(ms, { hours: true });
}

export function timeAgo(iso: string, now = Date.now()): string {
  const diff = Math.max(0, now - Date.parse(iso)) / 1000;
  if (diff < 10) return "just now";
  if (diff < 60) return `${Math.floor(diff)}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}

export function fmtTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
}

/** fetch wrapper for our JSON API: throws Error(message) on non-2xx. */
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * JSON fetch helper.
 * - "Server busy" answers (429 with busy:true, e.g. many teams signing in at
 *   the same moment) are retried automatically after the suggested wait.
 * - GET requests are retried once after a network blip (weak campus signal).
 */
let checking: Promise<void> | null = null;
function passSecurityCheck(): Promise<void> {
  if (typeof document === "undefined") return sleep(1500).then(() => undefined);
  if (!checking) {
    checking = new Promise<void>((resolve) => {
      const f = document.createElement("iframe");
      f.style.display = "none";
      f.src = "/?check=" + Date.now();
      let loads = 0;
      const done = () => {
        f.remove();
        checking = null;
        resolve();
      };
      // the check page loads first, solves itself, then the real page loads
      f.onload = () => {
        loads++;
        let checkpoint = loads < 2;
        try {
          checkpoint = /security checkpoint/i.test(f.contentDocument?.title ?? "");
        } catch {
          /* not readable yet */
        }
        if (!checkpoint) setTimeout(done, 200);
      };
      setTimeout(done, 9000);
      document.body.appendChild(f);
    });
  }
  return checking;
}

export async function api<T = unknown>(url: string, init: RequestInit = {}): Promise<T> {
  const isForm = typeof FormData !== "undefined" && init.body instanceof FormData;
  const isGet = !init.method || init.method.toUpperCase() === "GET";
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        ...init,
        headers: isForm ? init.headers : { "content-type": "application/json", ...(init.headers ?? {}) },
        cache: "no-store",
      });
    } catch (e) {
      if (isGet && attempt === 0) {
        await sleep(1200);
        continue;
      }
      throw new Error("Network problem — check your internet and try again.", { cause: e });
    }
    // Vercel's traffic shield can ask a browser to prove it's real (busy campus
    // Wi-Fi, many phones on one address). Pass the check in a hidden frame and
    // retry once, so a captured photo is never lost.
    if (res.status === 403 && res.headers.get("x-vercel-mitigated") === "challenge" && attempt < 2) {
      await passSecurityCheck();
      continue;
    }
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { error: text };
    }
    const d = data as { error?: string; busy?: boolean; retry_after_s?: number } | null;
    if (res.status === 429 && d?.busy && attempt < 5) {
      await sleep(((d.retry_after_s ?? 8) + Math.random() * 4) * 1000);
      continue;
    }
    if (!res.ok) {
      const err = new Error(d?.error ?? `Request failed (${res.status})`) as Error & {
        status?: number;
        data?: unknown;
      };
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data as T;
  }
}
