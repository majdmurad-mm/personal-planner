// health-ingest: where the nightly Garmin sync (GitHub Actions, tools/garmin/garmin_sync.py) delivers. Planner V2.8.
//
// Auth: "Authorization: Bearer <sync key>". The key is made in the planner (Settings > Health > Make sync key), shown
// once, and kept by the owner as the GitHub secret PLANNER_SYNC_KEY; sync_keys stores only its SHA-256. With it this
// function can write health_daily, the Garmin sync status and the Garmin session for that one owner, and nothing else.
//   POST /start   which days to fetch (yesterday and today; on the first run also the backfill) + the saved Garmin tokens
//   POST /day     one day in upsert_health's shape (camelCase); saved like upsert_health: replaced, never doubled
//   POST /finish  { ok, days, tokens } or { ok:false, code, final } -> sync_status (+ the refreshed tokens)
// Logs: status words and counts only. Never a health value, a date list, a key or a token.
import { createClient } from "@supabase/supabase-js";
import { healthDayFields, checkHealthFields } from "../_shared/healthday.ts";

const BUILD = "__BUILD_COMMIT__";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const OWNER = Deno.env.get("OWNER_USER_ID") ?? "";
const BACKFILL_FROM = "2026-10-16";   // the first day with Garmin data in the planner
const MAX_BODY = 512 * 1024;
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
export const REASON_WORDS: Record<string, string> = {
  login_expired: "the Garmin login expired",
  changed: "Garmin changed something",
  unreachable: "Garmin could not be reached",
  refused: "the planner refused the data",
  not_connected: "the sync key or the Garmin tokens are missing",
  other: "an unexpected error",
};

const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" });
export const berlinToday = (now = new Date()) => dayFmt.format(now);
export const addDays = (d: string, n: number) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const longDate = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

async function sha256(s: string): Promise<string> {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
}
const fails = new Map<string, { n: number; until: number }>();

// deno-lint-ignore no-explicit-any
async function owner(req: Request): Promise<string | null> {
  const m = /^Bearer\s+(\S{20,200})$/i.exec((req.headers.get("authorization") || "").trim());
  if (!m) return null;
  const h = await sha256(m[1]);
  const r = await db.from("sync_keys").select("user_id").eq("key_hash", h).eq("service", "garmin").maybeSingle();
  if (r.error || !r.data) return null;
  if (OWNER && r.data.user_id !== OWNER) return null;
  await db.from("sync_keys").update({ last_used_at: new Date().toISOString() }).eq("user_id", r.data.user_id).eq("service", "garmin");
  return r.data.user_id as string;
}

// deno-lint-ignore no-explicit-any
async function status(uid: string, patch: Record<string, any>) {
  const cur = await db.from("sync_status").select("*").eq("user_id", uid).eq("service", "garmin").maybeSingle();
  const row = { user_id: uid, service: "garmin", ...(cur.data || {}), ...patch, updated_at: new Date().toISOString() };
  await db.from("sync_status").upsert(row, { onConflict: "user_id,service" });
  return row;
}

// which days the job should fetch: yesterday and today; on the first run every day since BACKFILL_FROM that lacks
// numbers or the stress / Body Battery curves (an early sync without curves is fetched again this way)
export async function planDays(uid: string, today = berlinToday()) {
  const st = await db.from("sync_status").select("meta").eq("user_id", uid).eq("service", "garmin").maybeSingle();
  // deno-lint-ignore no-explicit-any
  const meta = (st.data && st.data.meta) || {} as any;
  const yesterday = addDays(today, -1);
  const backfill: string[] = [];
  if (!meta.backfill_done_at) {
    const rows = await db.from("health_daily").select("date,steps,stress_series,body_battery_curve,archived_at")
      .eq("user_id", uid).gte("date", BACKFILL_FROM).lt("date", yesterday);
    // deno-lint-ignore no-explicit-any
    const have = new Map<string, any>(); (rows.data || []).filter((r: any) => !r.archived_at).forEach((r: any) => have.set(String(r.date).slice(0, 10), r));
    for (let d = BACKFILL_FROM; d < yesterday; d = addDays(d, 1)) {
      const r = have.get(d);
      const curves = (x: unknown) => Array.isArray(x) && x.length > 0;
      if (!r || r.steps == null || !curves(r.stress_series) || !curves(r.body_battery_curve)) backfill.push(d);
    }
  }
  return { dates: [...backfill, yesterday, today], backfill };
}

// deno-lint-ignore no-explicit-any
export async function saveDay(uid: string, a: any): Promise<{ ok: boolean; result?: string; error?: string }> {
  const date = String(a.date || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: "date must be YYYY-MM-DD" };
  if (date < BACKFILL_FROM || date > addDays(berlinToday(), 1)) return { ok: false, error: "date out of range" };
  const fields = healthDayFields({ ...a, source: "garmin" });
  const bad = checkHealthFields(fields);
  if (bad) return { ok: false, error: bad };
  const patch: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== null) patch[k] = v;   // the sync never clears
  const found = await db.from("health_daily").select("*").eq("user_id", uid).eq("date", date).is("archived_at", null).limit(1);
  if (found.error) return { ok: false, error: "read failed" };
  const now = new Date().toISOString();
  const ex = found.data && found.data[0];
  if (!ex) {
    const ins = await db.from("health_daily").insert({ user_id: uid, date, ...patch, synced_at: now });
    return ins.error ? { ok: false, error: "insert failed" } : { ok: true, result: "created" };
  }
  const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y) || (x != null && y != null && String(x).slice(0, 5) === String(y).slice(0, 5) && /^\d\d:\d\d/.test(String(y)));
  const upd: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) if (!same(ex[k], v)) upd[k] = v;
  upd.synced_at = now;
  if (Object.keys(upd).length > 1) upd.updated_at = now;
  const u = await db.from("health_daily").update(upd).eq("id", ex.id).eq("user_id", uid);
  return u.error ? { ok: false, error: "update failed" } : { ok: true, result: Object.keys(upd).length > 1 ? "updated" : "unchanged" };
}

// deno-lint-ignore no-explicit-any
export async function finish(uid: string, b: any) {
  const now = new Date().toISOString();
  if (b.ok) {
    const cur = await db.from("sync_status").select("meta").eq("user_id", uid).eq("service", "garmin").maybeSingle();
    const meta = { ...((cur.data && cur.data.meta) || {}) };
    if (b.backfilled && !meta.backfill_done_at) meta.backfill_done_at = now;
    if (typeof b.tokens === "string" && b.tokens.length > 20 && b.tokens.length < 20000 && b.tokens.trim().startsWith("{")) {
      await db.from("integration_secrets").upsert({ user_id: uid, service: "garmin", secret: b.tokens, updated_at: now }, { onConflict: "user_id,service" });
    }
    await status(uid, { last_ok_at: now, last_attempt_at: now, fail_streak: 0, reason_code: null, reason: null, last_failed_for: null,
      last_days: Number.isFinite(b.days) ? b.days : null, detail: { days: b.days ?? null, backfilled: !!b.backfilled }, meta });
    return { ok: true };
  }
  const code = REASON_WORDS[b.code] ? b.code : "other";
  const forDay = berlinToday();
  const cur = await db.from("sync_status").select("fail_streak").eq("user_id", uid).eq("service", "garmin").maybeSingle();
  const streak = ((cur.data && cur.data.fail_streak) || 0) + 1;
  const reason = "Garmin sync failed on " + longDate(forDay) + ": " + REASON_WORDS[code] + "." +
    " Ask Claude to read Garmin in the browser, or run the login script again if the login expired." + (b.test ? " (This was a test.)" : "");
  await status(uid, { last_failed_at: now, last_attempt_at: now, last_failed_for: forDay, reason_code: code, reason, fail_streak: streak });
  return { ok: true, fail_streak: streak };
}

export async function handle(req: Request): Promise<Response> {
  const url = new URL(req.url);
  if (req.method === "GET" && url.pathname.endsWith("/health")) return reply(200, { ok: true, build: BUILD });
  if (req.method !== "POST") return reply(405, { error: "POST only" });
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
  const f = fails.get(ip);
  if (f && f.until > Date.now()) return reply(429, { error: "too many failed attempts, try later" });
  const uid = await owner(req);
  if (!uid) {
    const n = (f && f.until > Date.now() ? f.n : (f ? f.n : 0)) + 1;
    fails.set(ip, { n, until: n >= 8 ? Date.now() + 15 * 60000 : 0 });
    console.log("refused: no valid sync key");
    return reply(401, { error: "a valid sync key is needed" });
  }
  fails.delete(ip);
  const len = Number(req.headers.get("content-length") || 0);
  if (len > MAX_BODY) return reply(413, { error: "too large" });
  // deno-lint-ignore no-explicit-any
  let body: any = {};
  try { const t = await req.text(); if (t.length > MAX_BODY) return reply(413, { error: "too large" }); body = t ? JSON.parse(t) : {}; } catch { return reply(400, { error: "send JSON" }); }
  const path = url.pathname.replace(/\/+$/, "");
  try {
    if (path.endsWith("/start")) {
      const plan = await planDays(uid);
      const tok = await db.from("integration_secrets").select("secret").eq("user_id", uid).eq("service", "garmin").maybeSingle();
      await status(uid, { last_attempt_at: new Date().toISOString() });
      console.log("start: " + plan.dates.length + " days, backfill " + plan.backfill.length);
      return reply(200, { ...plan, tokens: (tok.data && tok.data.secret) || null });
    }
    if (path.endsWith("/day")) {
      const r = await saveDay(uid, body);
      if (!r.ok) console.log("day refused: " + r.error);
      return reply(r.ok ? 200 : 422, r);
    }
    if (path.endsWith("/finish")) {
      const r = await finish(uid, body);
      console.log("finish: " + (body.ok ? "ok, " + (body.days ?? 0) + " days" : "failed, " + (REASON_WORDS[body.code] ? body.code : "other")));
      return reply(200, r);
    }
    return reply(404, { error: "unknown path" });
  } catch (_e) {
    console.log("error while handling " + path.split("/").pop());
    return reply(500, { error: "the planner could not save this" });
  }
}
Deno.serve(handle);
