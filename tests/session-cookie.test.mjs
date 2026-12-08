// Session cookie parsing must match what @supabase/ssr actually writes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readSessionCookie, needsRefresh, hasSessionCookie } from "../src/lib/session-cookie.ts";

const require = createRequire(import.meta.url);
const { stringToBase64URL, createChunks } = require("@supabase/ssr/dist/main/utils/index.js");

const NAME = "sb-jdxuzebrrklpouonhxsi-auth-token";
const session = (exp) => ({
  access_token: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.sig-" + "x".repeat(1200), // long, like a real JWT
  refresh_token: "r1",
  expires_at: exp,
  user: { id: "u1", email: "t@ëxample.in" }, // non-ASCII survives
});

test("reads a single base64 cookie", () => {
  const s = session(2_000_000_000);
  const v = "base64-" + stringToBase64URL(JSON.stringify(s));
  const got = readSessionCookie([{ name: NAME, value: v }, { name: "other", value: "1" }]);
  assert.equal(got.access_token, s.access_token);
  assert.equal(got.expires_at, 2_000_000_000);
});

test("reads a chunked cookie in any order", () => {
  const s = session(2_000_000_000);
  const v = "base64-" + stringToBase64URL(JSON.stringify(s));
  const chunks = createChunks(NAME, v, 400);
  assert.ok(chunks.length > 2);
  const got = readSessionCookie([...chunks].reverse());
  assert.equal(got.access_token, s.access_token);
});

test("reads raw JSON cookie (older format)", () => {
  const s = session(123);
  assert.equal(readSessionCookie([{ name: NAME, value: JSON.stringify(s) }]).expires_at, 123);
});

test("missing / broken cookies", () => {
  assert.equal(readSessionCookie([]), null);
  assert.equal(readSessionCookie([{ name: NAME, value: "base64-@@@" }]), null);
  assert.equal(readSessionCookie([{ name: NAME + ".1", value: "x" }]), null); // chunk 0 missing
  assert.equal(hasSessionCookie([{ name: NAME + ".0", value: "x" }]), true);
});

test("refresh decision", () => {
  const now = Math.floor(Date.now() / 1000);
  assert.equal(needsRefresh({ access_token: "a", expires_at: now + 3000 }), false);
  assert.equal(needsRefresh({ access_token: "a", expires_at: now + 30 }), true);
  assert.equal(needsRefresh({ access_token: "a", expires_at: now - 10 }), true);
  assert.equal(needsRefresh(null), true);
});
