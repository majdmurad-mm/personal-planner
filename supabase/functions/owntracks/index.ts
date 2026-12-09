// owntracks: the receiver for the OwnTracks phone app (HTTP mode). Planner V2.3.
//
// OwnTracks posts JSON ({ _type: "location", lat, lon, tst, acc, alt, vel, batt, ... }) with HTTP Basic auth.
// The username is location_settings.owntracks_user; the password is checked against owntracks_token_hash (SHA-256,
// hex), which the owner makes on Places and map (the password is shown once there and never stored).
// - Anything without valid Basic auth: 401. Wrong method: 405. Too large: 413. Too many requests: 429.
// - Paused (location_settings.paused): the ping is accepted and ignored.
// - Location messages are written to gps_pings with source 'owntracks', one row per fix (V2.9.6: a resend of the same
//   fix moves last_seen_at instead of adding a copy). Other message types are acknowledged.
// - Retention: when retention_months is set, raw points older than that are deleted at most once a day, after their
//   stays are kept in location_visits (source 'live'; V2.9.6, was 'owntracks-kept'). Nothing is deleted while it is empty.
// - V2.9.9: every post is counted per Berlin day in owntracks_log (counts only: message types, triggers, how many were
//   saved, rejected, or stale, meaning a fix more than 2 h old on arrival, so the phone re-sent an old position instead
//   of taking a new one). get_sync_status and the Health check read it to say why no new points arrived.
// - Logs never contain coordinates, usernames or passwords: only counts and status words.
// The response is a JSON array ([]), which is what OwnTracks expects.
import { createClient } from "@supabase/supabase-js";
import "../_shared/places.js";
// deno-lint-ignore no-explicit-any
const PP = (globalThis as any).PPPlaces;

const BUILD = "__BUILD_COMMIT__";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const JSON_HEADERS = { "content-type": "application/json" };
const reply = (status: number, body: unknown = []) => new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });

// Rate limits (per function instance): failed logins per address, and accepted posts per user.
const fails = new Map<string, { n: number; until: number }>();
const posts = new Map<string, number[]>();
const MAX_FAILS = 8, LOCK_MS = 15 * 60000, MAX_POSTS_PER_MIN = 30, MAX_BODY = 64 * 1024;

async function sha256(s: string): Promise<string> {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
}
function sameText(a: string, b: string): boolean {   // constant-time compare of two hex strings
  if (a.length !== b.length) return false;
  let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
function basic(req: Request): { user: string; pass: string } | null {
  const h = req.headers.get("authorization") || "";
  const m = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(h.trim()); if (!m) return null;
  let raw = ""; try { raw = atob(m[1]); } catch { return null; }
  const i = raw.indexOf(":"); if (i < 1) return null;
  return { user: raw.slice(0, i).trim().toLowerCase(), pass: raw.slice(i + 1) };
}

// deno-lint-ignore no-explicit-any
async function prune(s: any) {
  if (!s.retention_months) return;
  const dayMs = 86400000, now = Date.now();
  if (s.last_pruned_at && now - Date.parse(s.last_pruned_at) < dayMs) return;
  const cutoff = new Date(now - s.retention_months * 30.44 * dayMs).toISOString();
  // keep the stays of the points about to go (days that have no visits yet)
  const old = await db.from("gps_pings").select("recorded_at,lat,lng,source,last_seen_at").eq("user_id", s.user_id).lt("recorded_at", cutoff).order("recorded_at").limit(20000);
  if (old.error) { console.log("prune: read failed"); return; }
  const pts = old.data || [];
  if (pts.length) {
    // imported points' days already have their visits (location_visits from Google): keep stays of the live points only
    // deno-lint-ignore no-explicit-any
    const g = PP.group(pts.filter((p: any) => p.source !== "import"), { now: Date.parse(cutoff) });
    // deno-lint-ignore no-explicit-any
    const rows = g.stays.map((v: any) => ({ user_id: s.user_id, start_time: new Date(v.start).toISOString(), end_time: new Date(v.end).toISOString(), lat: v.lat, lng: v.lng, source: "live" }));
    for (let i = 0; i < rows.length; i += 500) {
      const up = await db.from("location_visits").upsert(rows.slice(i, i + 500), { onConflict: "user_id,start_time", ignoreDuplicates: true });
      if (up.error) { console.log("prune: keeping stays failed, nothing deleted"); return; }
    }
    // only the points whose stays were just kept (up to the last one read), never anything newer than the cutoff
    const del = await db.from("gps_pings").delete().eq("user_id", s.user_id).lte("recorded_at", pts[pts.length - 1].recorded_at).lt("recorded_at", cutoff);
    if (del.error) { console.log("prune: delete failed"); return; }
    console.log("prune: kept " + rows.length + " stays, removed points older than the retention");
  }
  await db.from("location_settings").update({ last_pruned_at: new Date().toISOString() }).eq("user_id", s.user_id);
}

/* V2.9.9: the day's counts in owntracks_log (types, triggers, new / resent / stale, rejected), added to the stored row */
// deno-lint-ignore no-explicit-any
async function logDay(uid: string, day: string, at: string, n: number, lg: any, added: number, resent: number) {
  const cur = await db.from("owntracks_log").select("counts,first_at").eq("user_id", uid).eq("day", day).maybeSingle();
  if (cur.error) return;
  // deno-lint-ignore no-explicit-any
  const c: any = (cur.data && cur.data.counts) || {};
  const add = (o: Record<string, number> = {}, p: Record<string, number>) => { const x = { ...o }; for (const k of Object.keys(p)) x[k] = (x[k] || 0) + p[k]; return x; };
  const counts = { posts: (c.posts || 0) + 1, messages: (c.messages || 0) + n, new: (c.new || 0) + added, resent: (c.resent || 0) + resent, stale: (c.stale || 0) + lg.stale,
    by_type: add(c.by_type, lg.by_type), by_trigger: add(c.by_trigger, lg.by_trigger), rejected: add(c.rejected, lg.rejected) };
  await db.from("owntracks_log").upsert({ user_id: uid, day, counts, first_at: (cur.data && cur.data.first_at) || at, last_at: at, updated_at: at }, { onConflict: "user_id,day" });
}

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);
  if (req.method === "GET" && url.pathname.endsWith("/health")) return reply(200, { ok: true, build: BUILD });
  if (req.method !== "POST") return reply(405, { error: "POST only" });
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
  const f = fails.get(ip);
  if (f && f.until > Date.now()) return reply(429, { error: "too many failed attempts, try later" });

  const cred = basic(req);
  const fail = () => { const x = fails.get(ip) || { n: 0, until: 0 }; x.n++; if (x.n >= MAX_FAILS) { x.until = Date.now() + LOCK_MS; x.n = 0; } fails.set(ip, x); console.log("auth: rejected"); return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401, headers: { ...JSON_HEADERS, "www-authenticate": 'Basic realm="planner"' } }); };
  if (!cred || !/^[a-z0-9_-]{3,40}$/.test(cred.user) || cred.pass.length < 20 || cred.pass.length > 200) return fail();
  const sr = await db.from("location_settings").select("*").eq("owntracks_user", cred.user).maybeSingle();
  if (sr.error) { console.log("settings: read failed"); return reply(503, { error: "try again" }); }
  const s = sr.data;
  if (!s || !s.owntracks_token_hash || !sameText(await sha256(cred.pass), s.owntracks_token_hash)) return fail();
  fails.delete(ip);

  const now = Date.now(), recent = (posts.get(s.user_id) || []).filter((t) => now - t < 60000);
  if (recent.length >= MAX_POSTS_PER_MIN) return reply(429, { error: "slow down" });
  recent.push(now); posts.set(s.user_id, recent);

  const len = +(req.headers.get("content-length") || 0); if (len > MAX_BODY) return reply(413, { error: "too large" });
  let body: unknown; try { const t = await req.text(); if (t.length > MAX_BODY) return reply(413, { error: "too large" }); body = JSON.parse(t); } catch { return reply(400, { error: "not JSON" }); }
  // deno-lint-ignore no-explicit-any
  const msgs: any[] = (Array.isArray(body) ? body : [body]).filter((m) => m && typeof m === "object").slice(0, 50);
  if (s.paused) { console.log("paused: ignored " + msgs.length); return reply(200); }
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(new Date());

  // V2.9.9: count what arrives (types, triggers, why a location was not kept), never a coordinate
  const lg = { by_type: {} as Record<string, number>, by_trigger: {} as Record<string, number>, rejected: {} as Record<string, number>, stale: 0 };
  const bump = (o: Record<string, number>, k: string) => { o[k] = (o[k] || 0) + 1; };
  for (const m of msgs) bump(lg.by_type, String(m._type || "none").slice(0, 20));
  const rows = msgs.filter((m) => m._type === "location").map((m) => {
    const lat = +m.lat, lng = +m.lon, tst = +m.tst;
    bump(lg.by_trigger, String(m.t || "none").slice(0, 4));
    if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || !isFinite(tst) || tst <= 0) { bump(lg.rejected, "bad_coords"); return null; }
    const t = tst * 1000; if (t > now + 10 * 60000) { bump(lg.rejected, "future"); return null; } if (t < now - 365 * 86400000) { bump(lg.rejected, "too_old"); return null; }   // no future points, nothing older than a year
    if (now - t > 2 * 3600000) lg.stale++;   // a fix taken more than 2 hours before it arrived: the phone is sending an old position
    return { user_id: s.user_id, lat, lng, recorded_at: new Date(t).toISOString(), source: "owntracks", accuracy: isFinite(+m.acc) ? +m.acc : null };
  }).filter(Boolean);
  // V2.9.6: one row per fix. OwnTracks resends the last fix (same tst) while the phone does not move: a resend only
  // moves that row's last_seen_at forward ("still here at"); a new fix is a new row (received_at = its arrival).
  const nowIso = new Date().toISOString();
  let added = 0, resent = 0;
  // deno-lint-ignore no-explicit-any
  for (const row of rows as any[]) {
    const same = await db.from("gps_pings").select("id,lat,lng").eq("user_id", s.user_id).eq("source", "owntracks").eq("recorded_at", row.recorded_at).limit(10);
    if (same.error) { console.log("read: failed"); return reply(500, { error: "could not save" }); }
    // deno-lint-ignore no-explicit-any
    const hit = (same.data || []).find((x: any) => Math.round(x.lat * 1e5) === Math.round(row.lat * 1e5) && Math.round(x.lng * 1e5) === Math.round(row.lng * 1e5));
    if (hit) { await db.from("gps_pings").update({ last_seen_at: nowIso }).eq("id", hit.id); resent++; continue; }
    const ins = await db.from("gps_pings").insert({ ...row, received_at: nowIso, last_seen_at: nowIso });
    if (ins.error) {
      if (ins.error.code === "23505") { await db.from("gps_pings").update({ last_seen_at: nowIso }).eq("user_id", s.user_id).eq("source", "owntracks").eq("recorded_at", row.recorded_at); resent++; continue; }   // a copy arrived at the same moment
      console.log("insert: failed"); return reply(500, { error: "could not save" });
    }
    added++;
  }
  // posts received today (Berlin), for get_sync_status.owntracks
  await db.from("location_settings").update({ last_ping_at: nowIso, post_day: today, post_count: s.post_day === today ? (s.post_count || 0) + 1 : 1 }).eq("user_id", s.user_id);
  try { await logDay(s.user_id, today, nowIso, msgs.length, lg, added, resent); } catch { console.log("log: failed"); }
  console.log("ok: " + added + " new, " + resent + " resent, " + lg.stale + " stale, of " + msgs.length + " (" + Object.entries(lg.by_type).map(([k, v]) => k + " " + v).join(", ") + ")");
  try { await prune(s); } catch { console.log("prune: error"); }
  return reply(200);
});
