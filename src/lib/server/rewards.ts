import "server-only";
import { randomInt } from "crypto";
import { HttpError } from "./http";

/** One winner's voucher (stored by rewards-store.ts). */
export interface VoucherRow {
  id: string;
  winner_name: string;
  phone: string;
  competition: string;
  position: number | null;
  reward: string;
  note: string | null;
  code: string;
  revealed_at: string | null;
  claimed_at: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Indian mobile numbers in any common form (+91 98765 43210, 098765-43210,
 * 919876543210) → "9876543210". Anything that isn't 10 digits after that is rejected.
 */
export function normalisePhone(raw: string): string | null {
  let d = raw.replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[0-9]{10}$/.test(d) ? d : null;
}

export function requirePhone(raw: string) {
  const p = normalisePhone(raw);
  if (!p) throw new HttpError(400, "Enter a valid 10-digit mobile number.");
  return p;
}

/** Letters only, lower-case, single spaces: "  Ayush  KUMAR. " → "ayush kumar". */
export function normaliseName(raw: string) {
  return raw
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-zऀ-ॿ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Does what the winner typed match the stored name? The phone number is the
 * real check; the name just has to agree: the full name, or the same first
 * name ("Ayush" matches "Ayush Kumar"; "Rahul" does not).
 */
export function nameMatches(typed: string, stored: string) {
  const a = normaliseName(typed);
  const b = normaliseName(stored);
  if (!a || !b) return false;
  if (a === b) return true;
  return a.split(" ")[0] === b.split(" ")[0];
}

/** Voucher code like CW-7KQ4-M2XP (no 0/O/1/I to avoid misreading). */
export function newVoucherCode() {
  const A = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
  const pick = (n: number) => Array.from({ length: n }, () => A[randomInt(A.length)]).join("");
  return `CW-${pick(4)}-${pick(4)}`;
}

/** What a winner may see about one of their vouchers. The reward only after scratching. */
export function winnerView(v: VoucherRow) {
  return {
    id: v.id,
    winner_name: v.winner_name,
    competition: v.competition,
    position: v.position,
    code: v.code,
    revealed: Boolean(v.revealed_at),
    revealed_at: v.revealed_at,
    claimed: Boolean(v.claimed_at),
    claimed_at: v.claimed_at,
    reward: v.revealed_at ? v.reward : null,
    note: v.revealed_at ? v.note : null,
  };
}
export type WinnerVoucher = ReturnType<typeof winnerView>;
