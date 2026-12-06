// music-sync: Music from Spotify (Planner V2.8).
//
// The owner signs in to Spotify once (Authorization Code with PKCE, scopes user-read-recently-played and user-top-read
// only). The page sends the one-time code here; this function swaps it for tokens and keeps the refresh token in
// integration_secrets (no page can read it). Then, every two hours (pg_cron, x-cron-key), it:
//   1. refreshes the access token (keeps the new refresh token when Spotify sends one);
//   2. reads the last 50 played tracks and saves the new plays (unique on time and track: never doubled);
//   3. reads the genres of artists it has not looked up yet (one request per artist: Spotify removed the batch call
//      for personal apps in 2026), and slowly resolves artists that only came from the history upload;
//   4. once a week keeps a snapshot of Spotify's own top artists and tracks (short, medium, long term).
// Routes: POST /connect, /sync, /disconnect (the owner's sign-in), POST /cron (x-cron-key).
// Failures go to sync_status (service spotify) with a plain reason, shown on the Music page and in Settings.
// Logs: counts and status words only. Never a token, a track or an artist.
import { createClient } from "@supabase/supabase-js";
import "../_shared/music.js";
// deno-lint-ignore no-explicit-any
const PM = (globalThis as any).PPMusic;

const BUILD = "__BUILD_COMMIT__";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const OWNER = Deno.env.get("OWNER_USER_ID") ?? "";
const ORIGINS = (Deno.env.get("PLACE_ORIGINS") ?? "https://majdmurad-mm.github.io,http://localhost:8977,http://127.0.0.1:8977").split(",").map((s) => s.trim()).filter(Boolean);
export let API = "https://api.spotify.com/v1", ACCOUNTS = "https://accounts.spotify.com/api/token";
export const setEndpoints = (api: string, acc: string) => { API = api; ACCOUNTS = acc; };   // tests only
const ARTISTS_PER_RUN = 25, RESOLVE_PER_RUN = 10, TOP_EVERY_DAYS = 7;
export const REASONS: Record<string, string> = {
  login_expired: "the Spotify sign-in expired",
  changed: "Spotify changed something",
  unreachable: "Spotify could not be reached",
  refused: "the planner refused the data",
  not_connected: "Spotify is not connected",
  other: "an unexpected error",
};
class SyncError extends Error { code: string; constructor(code: string) { super(code); this.code = code; } }

function cors(req: Request) {
  const o = req.headers.get("origin") || "";
  return { "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0], "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
}
const reply = (req: Request, status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...cors(req) } });
const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" });
const today = () => dayFmt.format(new Date());
const longDate = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

// deno-lint-ignore no-explicit-any
async function getStatus(uid: string): Promise<any> {
  const r = await db.from("sync_status").select("*").eq("user_id", uid).eq("service", "spotify").maybeSingle();
  return r.data || { user_id: uid, service: "spotify", meta: {}, fail_streak: 0 };
}
// deno-lint-ignore no-explicit-any
async function putStatus(uid: string, patch: Record<string, any>) {
  const cur = await getStatus(uid);
  await db.from("sync_status").upsert({ ...cur, ...patch, user_id: uid, service: "spotify", updated_at: new Date().toISOString() }, { onConflict: "user_id,service" });
}
async function secret(uid: string): Promise<string | null> {
  const r = await db.from("integration_secrets").select("secret").eq("user_id", uid).eq("service", "spotify").maybeSingle();
  return (r.data && r.data.secret) || null;
}
async function keepSecret(uid: string, value: string | null) {
  await db.from("integration_secrets").upsert({ user_id: uid, service: "spotify", secret: value, updated_at: new Date().toISOString() }, { onConflict: "user_id,service" });
}

// deno-lint-ignore no-explicit-any
async function tokenCall(form: Record<string, string>): Promise<any> {
  let r: Response;
  try { r = await fetch(ACCOUNTS, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form).toString() }); }
  catch { throw new SyncError("unreachable"); }
  // deno-lint-ignore no-explicit-any
  let j: any = {}; try { j = await r.json(); } catch { /* not JSON */ }
  if (r.ok && j.access_token) return j;
  if (j.error === "invalid_grant" || j.error === "invalid_client" || r.status === 401) throw new SyncError("login_expired");
  if (r.status >= 500 || r.status === 429) throw new SyncError("unreachable");
  throw new SyncError("changed");
}
// deno-lint-ignore no-explicit-any
async function api(token: string, path: string): Promise<any> {
  for (let i = 0; i < 2; i++) {
    let r: Response;
    try { r = await fetch(API + path, { headers: { authorization: "Bearer " + token } }); } catch { throw new SyncError("unreachable"); }
    if (r.status === 429 && i === 0) { const wait = Math.min(10, +(r.headers.get("retry-after") || 2)); await new Promise((res) => setTimeout(res, wait * 1000)); continue; }
    if (r.status === 401) throw new SyncError("login_expired");
    if (r.status === 429 || r.status >= 500) throw new SyncError("unreachable");
    if (r.status === 204) return null;
    if (!r.ok) throw new SyncError("changed");
    return await r.json();
  }
  throw new SyncError("unreachable");
}

// deno-lint-ignore no-explicit-any
export async function sync(uid: string, opts: { cron?: boolean } = {}): Promise<any> {
  const st = await getStatus(uid), clientId = st.meta && st.meta.client_id, refresh = await secret(uid);
  if (!clientId || !refresh) return { ok: false, code: "not_connected" };
  // after an expired sign-in the schedule waits for a new sign-in instead of failing every two hours
  if (opts.cron && st.reason_code === "login_expired" && st.fail_streak > 0 && (!st.last_ok_at || st.last_failed_at > st.last_ok_at)) return { ok: false, code: "login_expired", skipped: true };
  const t = await tokenCall({ grant_type: "refresh_token", refresh_token: refresh, client_id: clientId });
  if (t.refresh_token && t.refresh_token !== refresh) await keepSecret(uid, t.refresh_token);
  const token = t.access_token as string;

  // 1. recently played (Spotify keeps the last 50)
  const rp = await api(token, "/me/player/recently-played?limit=50");
  // deno-lint-ignore no-explicit-any
  const rows = ((rp && rp.items) || []).map(PM.fromRecent).filter(Boolean).map((r: any) => ({ ...r, user_id: uid }));
  let added = 0;
  if (rows.length) {
    const up = await db.from("music_plays").upsert(rows, { onConflict: "user_id,played_at,track_key", ignoreDuplicates: true }).select("id");
    if (up.error) throw new SyncError("refused");
    added = (up.data || []).length;
  }
  // 2. artists: a row per artist, genres looked up once
  const seen = new Map<string, { id: string; name: string; at: string }>();
  // deno-lint-ignore no-explicit-any
  rows.forEach((r: any) => r.artist_names.forEach((n: string, i: number) => { const k = PM.artistKey(n); const o = seen.get(k); if (!o || r.played_at < o.at) seen.set(k, { id: r.artist_ids[i] || "", name: n, at: r.played_at }); }));
  let fetched = 0, withGenres = 0;
  if (seen.size) {
    const have = await db.from("music_artists").select("artist_key,artist_id,fetched_at,first_played_at").eq("user_id", uid).in("artist_key", [...seen.keys()]);
    // deno-lint-ignore no-explicit-any
    const hm = new Map<string, any>(((have.data || []) as any[]).map((a) => [a.artist_key, a]));
    // deno-lint-ignore no-explicit-any
    const ups: any[] = [];
    for (const [k, a] of seen) {
      const h = hm.get(k);
      // deno-lint-ignore no-explicit-any
      const row: any = { user_id: uid, artist_key: k, name: a.name, artist_id: a.id || (h && h.artist_id) || null, first_played_at: h && h.first_played_at && h.first_played_at < a.at ? h.first_played_at : a.at, updated_at: new Date().toISOString() };
      if ((!h || !h.fetched_at) && row.artist_id && fetched < ARTISTS_PER_RUN) {
        const ar = await api(token, "/artists/" + encodeURIComponent(row.artist_id)).catch((e) => { if (e.code === "changed") return null; throw e; });
        if (ar) { row.genres = Array.isArray(ar.genres) ? ar.genres.slice(0, 12) : []; row.image_url = (ar.images && ar.images[ar.images.length - 1] && ar.images[ar.images.length - 1].url) || null; if (row.genres.length) withGenres++; }
        row.fetched_at = new Date().toISOString(); fetched++;
      }
      ups.push(row);
    }
    for (const r of ups) { const u = await db.from("music_artists").upsert(r, { onConflict: "user_id,artist_key" }); if (u.error) throw new SyncError("refused"); }
  }
  // 3. artists that only came from the history upload: find their Spotify id through one of their tracks
  const pending = await db.from("music_artists").select("artist_key,name").eq("user_id", uid).is("artist_id", null).is("fetched_at", null).limit(RESOLVE_PER_RUN);
  let resolved = 0;
  // deno-lint-ignore no-explicit-any
  for (const a of ((pending.data || []) as any[])) {
    const p = await db.from("music_plays").select("track_id").eq("user_id", uid).contains("artist_names", [a.name]).not("track_id", "is", null).limit(1);
    const tid = p.data && p.data[0] && p.data[0].track_id;
    // deno-lint-ignore no-explicit-any
    const patch: any = { fetched_at: new Date().toISOString(), updated_at: new Date().toISOString() };
    if (tid) {
      const tr = await api(token, "/tracks/" + encodeURIComponent(tid)).catch((e) => { if (e.code === "changed") return null; throw e; });
      // deno-lint-ignore no-explicit-any
      const art = tr && (tr.artists || []).find((x: any) => PM.artistKey(x.name) === a.artist_key) || (tr && tr.artists && tr.artists[0]);
      if (art && art.id) {
        patch.artist_id = art.id;
        const ar = await api(token, "/artists/" + encodeURIComponent(art.id)).catch((e) => { if (e.code === "changed") return null; throw e; });
        if (ar) { patch.genres = Array.isArray(ar.genres) ? ar.genres.slice(0, 12) : []; patch.image_url = (ar.images && ar.images[ar.images.length - 1] && ar.images[ar.images.length - 1].url) || null; }
        resolved++;
      }
    }
    await db.from("music_artists").update(patch).eq("user_id", uid).eq("artist_key", a.artist_key);
  }
  // 4. the weekly top lists
  let top = false;
  const last = await db.from("music_top").select("taken_on").eq("user_id", uid).order("taken_on", { ascending: false }).limit(1);
  const lastDay = last.data && last.data[0] && String(last.data[0].taken_on).slice(0, 10);
  const due = !lastDay || (Date.parse(today()) - Date.parse(lastDay)) / 86400000 >= TOP_EVERY_DAYS;
  if (due) {
    for (const kind of ["artists", "tracks"]) for (const term of ["short_term", "medium_term", "long_term"]) {
      const j = await api(token, "/me/top/" + kind + "?limit=50&time_range=" + term);
      // deno-lint-ignore no-explicit-any
      const items = ((j && j.items) || []).map((x: any, i: number) => kind === "artists" ? { rank: i + 1, id: x.id, name: x.name, genres: (x.genres || []).slice(0, 5) } : { rank: i + 1, id: x.id, name: x.name, artists: (x.artists || []).map((a: any) => a.name), album: x.album && x.album.name });
      const u = await db.from("music_top").upsert({ user_id: uid, taken_on: today(), kind, term, items }, { onConflict: "user_id,taken_on,kind,term" });
      if (u.error) throw new SyncError("refused");
    }
    top = true;
  }
  const now = new Date().toISOString();
  await putStatus(uid, { last_ok_at: now, last_attempt_at: now, fail_streak: 0, reason_code: null, reason: null, last_failed_for: null, last_days: added, detail: { new_plays: added, artists_looked_up: fetched, artists_with_genres: withGenres, artists_resolved: resolved, top_snapshot: top } });
  return { ok: true, added, artists: fetched, resolved, top };
}

async function failed(uid: string, code: string) {
  const st = await getStatus(uid), now = new Date().toISOString(), d = today();
  const reason = "Spotify sync failed on " + longDate(d) + ": " + (REASONS[code] || REASONS.other) + "." + (code === "login_expired" || code === "not_connected" ? " Connect Spotify again in Settings › Music." : " It tries again in two hours.");
  await putStatus(uid, { last_failed_at: now, last_attempt_at: now, last_failed_for: d, reason_code: REASONS[code] ? code : "other", reason, fail_streak: (st.fail_streak || 0) + 1 });
}

export async function run(uid: string, opts: { cron?: boolean } = {}) {
  try {
    const r = await sync(uid, opts);
    if (!r.ok && !r.skipped && r.code !== "not_connected") await failed(uid, r.code);
    return r;
  } catch (e) {
    const code = e instanceof SyncError ? e.code : "other";
    await failed(uid, code).catch(() => null);
    return { ok: false, code };
  }
}

async function ownerOf(req: Request): Promise<string | null> {
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return null;
  const u = await db.auth.getUser(jwt);
  const uid = u.data?.user?.id || null;
  if (!uid || (OWNER && uid !== OWNER)) return null;
  return uid;
}

export async function handle(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  if (req.method === "GET") return reply(req, 200, { ok: true, build: BUILD });
  if (req.method !== "POST") return reply(req, 405, { error: "POST only" });
  const path = new URL(req.url).pathname.replace(/\/+$/, "");
  if (path.endsWith("/cron")) {
    const k = req.headers.get("x-cron-key") || "", row = await db.from("knowledge_cron_key").select("key").eq("id", 1).maybeSingle();
    if (!row.data || !k || k !== row.data.key) return reply(req, 401, { error: "unauthorized" });
    if (!OWNER) return reply(req, 200, { ok: false, note: "OWNER_USER_ID is unset" });
    const r = await run(OWNER, { cron: true });
    console.log("cron: " + (r.ok ? "ok, " + r.added + " new plays" : (r.skipped ? "waiting for a new sign-in" : r.code)));
    return reply(req, 200, { ok: r.ok });
  }
  const uid = await ownerOf(req);
  if (!uid) return reply(req, 401, { error: "sign in first" });
  // deno-lint-ignore no-explicit-any
  let body: any = {};
  try { const t = await req.text(); if (t.length > 8192) return reply(req, 413, { error: "too large" }); body = t ? JSON.parse(t) : {}; } catch { return reply(req, 400, { error: "send JSON" }); }
  if (path.endsWith("/connect")) {
    const cid = String(body.client_id || ""), code = String(body.code || ""), ver = String(body.verifier || ""), redir = String(body.redirect_uri || "");
    if (!/^[A-Za-z0-9]{16,64}$/.test(cid) || !code || code.length > 2000 || !/^[A-Za-z0-9._~-]{43,128}$/.test(ver) || !/^https?:\/\/[^\s]{3,300}$/.test(redir)) return reply(req, 400, { error: "the sign-in answer is incomplete" });
    try {
      const t = await tokenCall({ grant_type: "authorization_code", code, redirect_uri: redir, client_id: cid, code_verifier: ver });
      const scopes = String(t.scope || "").split(/\s+/).filter(Boolean);
      if (!t.refresh_token) return reply(req, 502, { error: "Spotify sent no refresh token" });
      await keepSecret(uid, t.refresh_token);
      const st = await getStatus(uid);
      await putStatus(uid, { meta: { ...(st.meta || {}), client_id: cid, connected_at: new Date().toISOString(), scopes }, reason_code: null, reason: null, fail_streak: 0 });
    } catch (e) {
      const c = e instanceof SyncError ? e.code : "other";
      console.log("connect: failed, " + c);
      return reply(req, 400, { error: c === "login_expired" ? "Spotify did not accept the sign-in (the code may have expired, or the redirect address is not registered in the Spotify app). Try again." : "Spotify " + (REASONS[c] || "failed") + "." });
    }
    const r = await run(uid);
    console.log("connect: ok, first sync " + (r.ok ? "ok" : r.code));
    return reply(req, 200, { ok: true, first: r });
  }
  if (path.endsWith("/sync")) {
    const r = await run(uid);
    console.log("sync: " + (r.ok ? "ok, " + r.added + " new plays" : r.code));
    return reply(req, 200, r);
  }
  if (path.endsWith("/disconnect")) {
    await keepSecret(uid, null);
    const st = await getStatus(uid);
    await putStatus(uid, { meta: { ...(st.meta || {}), connected_at: null, disconnected_at: new Date().toISOString() }, reason_code: "not_connected", reason: null, fail_streak: 0 });
    console.log("disconnect: ok");
    return reply(req, 200, { ok: true });
  }
  return reply(req, 404, { error: "unknown path" });
}
Deno.serve(handle);
