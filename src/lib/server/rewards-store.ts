import "server-only";
import { randomUUID } from "crypto";
import { getAdminSupabase } from "@/lib/supabase/admin";
import { HttpError } from "./http";
import type { VoucherRow } from "./rewards";

/**
 * Where Cultural Winner Rewards keeps its vouchers: one small JSON file per
 * voucher in a private Supabase Storage bucket ("rewards"), which the app
 * creates itself, so no database migration is needed. Only the server (service
 * role) can read or write it.
 *
 * File name: v/<10-digit phone>--<id>.json, so a winner's vouchers are found
 * by listing the phone prefix.
 */
const BUCKET = "rewards";
const DIR = "v";
let bucketReady: Promise<void> | null = null;

function storage() {
  return getAdminSupabase().storage;
}

function ensureBucket() {
  if (!bucketReady) {
    bucketReady = (async () => {
      const { data } = await storage().getBucket(BUCKET);
      if (data) return;
      const { error } = await storage().createBucket(BUCKET, { public: false, fileSizeLimit: 64 * 1024 });
      if (error && !/exist/i.test(error.message)) throw error;
    })();
    bucketReady.catch(() => {
      bucketReady = null;
    });
  }
  return bucketReady;
}

const fileName = (v: Pick<VoucherRow, "phone" | "id">) => `${v.phone}--${v.id}.json`;

async function readFile(name: string): Promise<VoucherRow | null> {
  const { data, error } = await storage().from(BUCKET).download(`${DIR}/${name}`);
  if (error || !data) return null;
  try {
    return JSON.parse(await data.text()) as VoucherRow;
  } catch {
    return null;
  }
}

async function writeFile(v: VoucherRow) {
  const { error } = await storage()
    .from(BUCKET)
    .upload(`${DIR}/${fileName(v)}`, JSON.stringify(v), { contentType: "application/json", upsert: true, cacheControl: "0" });
  if (error) {
    console.error("[rewards] write", error);
    throw new HttpError(500, "Could not save. Please try again.");
  }
}

async function listNames(search?: string): Promise<string[]> {
  await ensureBucket();
  const names: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await storage().from(BUCKET).list(DIR, { limit: 1000, offset, search, sortBy: { column: "name", order: "asc" } });
    if (error) {
      console.error("[rewards] list", error);
      throw new HttpError(500, "Could not load rewards. Please try again.");
    }
    names.push(...(data ?? []).map((f) => f.name).filter((n) => n.endsWith(".json")));
    if (!data || data.length < 1000) break;
  }
  return names;
}

async function readMany(names: string[]) {
  const rows = await Promise.all(names.map(readFile));
  return rows.filter((r): r is VoucherRow => Boolean(r));
}

/** Every voucher, newest first (organisers). */
export async function listVouchers() {
  const rows = await readMany(await listNames());
  return rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/** Vouchers of one phone number (winner lookup; names start with the phone). */
export async function vouchersForPhone(phone: string) {
  const names = (await listNames(`${phone}--`)).filter((n) => n.startsWith(`${phone}--`));
  const rows = await readMany(names);
  return rows.sort((a, b) => a.created_at.localeCompare(b.created_at));
}

async function nameForId(id: string) {
  // Storage search only matches the start of a file name, and the id is at
  // the end, so look through the (small) list of names.
  const names = await listNames();
  return names.find((n) => n.endsWith(`--${id}.json`)) ?? null;
}

export async function getVoucher(id: string, phone?: string) {
  if (phone) return (await readFile(`${phone}--${id}.json`)) ?? null;
  const name = await nameForId(id);
  return name ? readFile(name) : null;
}

export async function createVouchers(rows: Omit<VoucherRow, "id" | "created_at" | "updated_at" | "revealed_at" | "claimed_at">[]) {
  await ensureBucket();
  const now = new Date().toISOString();
  const made = rows.map((r) => ({ ...r, id: randomUUID(), revealed_at: null, claimed_at: null, created_at: now, updated_at: now }) as VoucherRow);
  await Promise.all(made.map(writeFile));
  return made;
}

/** Save changes; moves the file when the phone number changed. */
export async function saveVoucher(next: VoucherRow, previousPhone: string) {
  next.updated_at = new Date().toISOString();
  await writeFile(next);
  if (previousPhone !== next.phone) {
    await storage().from(BUCKET).remove([`${DIR}/${previousPhone}--${next.id}.json`]);
  }
  return next;
}

export async function deleteVoucher(v: VoucherRow) {
  const { error } = await storage().from(BUCKET).remove([`${DIR}/${fileName(v)}`]);
  if (error) throw new HttpError(500, "Could not delete.");
}

/** Wake the function and the storage connection (called when a page opens). */
export async function warmUp() {
  await ensureBucket().catch(() => {});
}
