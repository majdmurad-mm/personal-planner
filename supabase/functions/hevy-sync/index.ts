// hevy-sync: workouts from Hevy's official API, by themselves (Planner V2.9.6).
//
// Hevy Pro gives an API key (hevy.com/settings?developer). The owner stores it as the Supabase Edge Function secret
// HEVY_API_KEY; it is read here and never printed, logged, stored in a table or sent anywhere but api.hevyapp.com.
// Every hour (pg_cron at :17, x-cron-key) and on "Sync now" in Settings (the owner's sign-in), it:
//   1. reads the routines (titles, for the A → B → C rotation) and keeps them in health_routines;
//   2. reads the workout events since the last run (GET /v1/workouts/events?since=…): an updated workout is saved like
//      upsert_health kind workout (idempotent by Hevy's id: same fields, sets marked superseded, never deleted; a
//      workout saved by hand earlier is matched by day and start time and takes the API id); a deleted one is archived;
//   3. looks up the muscles of exercises it has not seen (GET /v1/exercise_templates/{id}) for the body figure.
// The first run reads everything since 1 Dec 2026 (the last workout before this sync came in by hand on 4 Dec).
// Status: sync_status (service hevy): last run, last workout, failures with a plain reason ("no key", "key rejected").
// Logs: counts and status words only. Never the key, a workout, an exercise or a weight.
import { createClient } from "@supabase/supabase-js";
import "../_shared/hevy.js";
// deno-lint-ignore no-explicit-any
const HV = (globalThis as any).PPHevy;

const BUILD = "__BUILD_COMMIT__";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const OWNER = Deno.env.get("OWNER_USER_ID") ?? "";
const ORIGINS = (Deno.env.get("PLACE_ORIGINS") ?? "https://majdmurad-mm.github.io,http://localhost:8977,http://127.0.0.1:8977").split(",").map((s) => s.trim()).filter(Boolean);
export let API = "https://api.hevyapp.com";
export const setApi = (u: string) => { API = u; };   // tests only
export let keyOf = () => Deno.env.get("HEVY_API_KEY") || "";
export const setKey = (f: () => string) => { keyOf = f; };   // tests only
const FIRST_SINCE = "2026-12-01T00:00:00Z", MAX_PAGES = 60, TEMPLATES_PER_RUN = 40;
class SyncError extends Error { code: string; constructor(code: string) { super(code); this.code = code; } }

function cors(req: Request) {
  const o = req.headers.get("origin") || "";
  return { "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0], "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, GET, OPTIONS", "Vary": "Origin" };
}
const reply = (req: Request, status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...cors(req) } });

// deno-lint-ignore no-explicit-any
async function hevy(path: string): Promise<any> {
  const key = keyOf(); if (!key) throw new SyncError("no_key");
  for (let i = 0; i < 3; i++) {
    let r: Response;
    try { r = await fetch(API + path, { headers: { "api-key": key, accept: "application/json" }, signal: AbortSignal.timeout(20000) }); } catch { throw new SyncError("unreachable"); }
    if (r.status === 429 && i < 2) { await new Promise((z) => setTimeout(z, 2000 * (i + 1))); continue; }
    if (r.status === 401 || r.status === 403) throw new SyncError("key_rejected");
    if (r.status === 404) return null;
    if (r.status >= 500 || r.status === 429) throw new SyncError("unreachable");
    if (!r.ok) throw new SyncError("changed");
    try { return await r.json(); } catch { throw new SyncError("changed"); }
  }
  throw new SyncError("unreachable");
}
// deno-lint-ignore no-explicit-any
async function pages(path: string, field: string): Promise<any[]> {
  // deno-lint-ignore no-explicit-any
  let out: any[] = [];
  for (let p = 1; p <= MAX_PAGES; p++) {
    const j = await hevy(path + (path.includes("?") ? "&" : "?") + "page=" + p + "&pageSize=10");
    if (!j) break;
    if (!Array.isArray(j[field])) throw new SyncError("changed");
    out = out.concat(j[field]);
    if (!j.page_count || p >= j.page_count) break;
  }
  return out;
}

// deno-lint-ignore no-explicit-any
async function getStatus(uid: string): Promise<any> {
  const r = await db.from("sync_status").select("*").eq("user_id", uid).eq("service", "hevy").maybeSingle();
  return r.data || { user_id: uid, service: "hevy", meta: {}, detail: {}, fail_streak: 0 };
}
// deno-lint-ignore no-explicit-any
async function putStatus(uid: string, patch: Record<string, any>) {
  const cur = await getStatus(uid);
  const up = await db.from("sync_status").upsert({ ...cur, ...patch, user_id: uid, service: "hevy", updated_at: new Date().toISOString() }, { onConflict: "user_id,service" });
  if (up.error) console.log("status: not saved");
}

// deno-lint-ignore no-explicit-any
function same(a: any, b: any): boolean {
  if (a == null && b == null) return true;
  if (a == null || b == null) return false;
  if (typeof a === "number" || typeof b === "number") return Number(a) === Number(b);
  if (String(a).includes("T") && String(b).includes("T") && !isNaN(Date.parse(a)) && !isNaN(Date.parse(b))) return Date.parse(a) === Date.parse(b);
  return String(a) === String(b);
}

/* Save one workout (the same rules as upsert_health kind workout). Returns "created" | "updated" | "unchanged". */
// deno-lint-ignore no-explicit-any
export async function saveWorkout(uid: string, wk: any, existing: any[]): Promise<string> {
  const { rows, volume } = HV.setRows(wk);
  // PRs: the best estimated one-rep max of each exercise in earlier workouts (the planner's own history)
  const names = Array.from(new Set(rows.map((r: { exercise: string }) => r.exercise)));
  const earlier = existing.filter((w) => !w.archived_at && String(w.date).slice(0, 10) < wk.date).map((w) => w.id);
  const best: Record<string, number> = {};
  if (names.length && earlier.length) {
    for (let i = 0; i < earlier.length; i += 200) {
      const h = await db.from("workout_sets").select("exercise,weight_kg,reps,set_type").eq("user_id", uid).is("superseded_at", null).in("workout_id", earlier.slice(i, i + 200)).in("exercise", names);
      if (h.error) throw new SyncError("refused");
      // deno-lint-ignore no-explicit-any
      (h.data || []).forEach((s: any) => { if (s.set_type === "warmup") return; const v = HV.e1rm(+s.weight_kg, +s.reps), k = String(s.exercise).toLowerCase(); if (v > (best[k] || 0)) best[k] = v; });
    }
  }
  const prs = HV.markPrs(rows, best);
  const match = HV.matchExisting(wk, existing);
  const fields: Record<string, unknown> = { source: "hevy", source_id: wk.sourceId, date: wk.date, started_at: wk.startedAt, duration_minutes: wk.durationMinutes, routine: wk.routine, title: wk.title, volume_kg: volume, pr_count: prs };
  if (wk.notes) fields.notes = wk.notes;
  let id: string, result = "unchanged";
  if (!match) {
    const ins = await db.from("workouts").insert({ user_id: uid, ...fields }).select("*").single();
    if (ins.error) throw new SyncError("refused");
    id = ins.data.id; result = "created"; existing.push(ins.data);
  } else {
    id = match.id;
    const diff: Record<string, unknown> = {};
    Object.keys(fields).forEach((k) => { if (fields[k] !== undefined && fields[k] !== null && !same(match[k], fields[k])) diff[k] = fields[k]; });
    if (Object.keys(diff).length) {
      const u = await db.from("workouts").update({ ...diff, updated_at: new Date().toISOString() }).eq("id", id).eq("user_id", uid);
      if (u.error) throw new SyncError("refused");
      Object.assign(match, diff); result = "updated";
    }
  }
  const cur = await db.from("workout_sets").select("*").eq("workout_id", id).eq("user_id", uid);
  if (cur.error) throw new SyncError("refused");
  // deno-lint-ignore no-explicit-any
  const byKey: Record<string, any> = {}; (cur.data || []).forEach((r: any) => { byKey[r.exercise_index + ":" + r.set_index] = r; });
  const cols = ["exercise", "exercise_template_id", "set_type", "weight_kg", "reps", "distance_m", "duration_seconds", "rpe", "is_pr"];
  // deno-lint-ignore no-explicit-any
  const toWrite = rows.filter((r: any) => { const e = byKey[r.exercise_index + ":" + r.set_index]; return !e || e.superseded_at || cols.some((c) => !same(e[c], r[c]) && !(e[c] === false && r[c] === false)); });
  if (toWrite.length) {
    // deno-lint-ignore no-explicit-any
    const up = await db.from("workout_sets").upsert(toWrite.map((r: any) => ({ ...r, user_id: uid, workout_id: id, superseded_at: null })), { onConflict: "workout_id,exercise_index,set_index" });
    if (up.error) throw new SyncError("refused");
  }
  // deno-lint-ignore no-explicit-any
  const keep = new Set(rows.map((r: any) => r.exercise_index + ":" + r.set_index));
  // deno-lint-ignore no-explicit-any
  const gone = (cur.data || []).filter((r: any) => !r.superseded_at && !keep.has(r.exercise_index + ":" + r.set_index)).map((r: any) => r.id);
  if (gone.length) await db.from("workout_sets").update({ superseded_at: new Date().toISOString() }).in("id", gone).eq("user_id", uid);
  if (result === "unchanged" && (toWrite.length || gone.length)) result = "updated";
  return result;
}

/* Muscles of exercises not seen before (exercise_muscle_map, by template id). */
async function muscles(uid: string, templateIds: string[]): Promise<number> {
  if (!templateIds.length) return 0;
  const have = await db.from("exercise_muscle_map").select("exercise_template_id").eq("user_id", uid).in("exercise_template_id", templateIds);
  // deno-lint-ignore no-explicit-any
  const known = new Set((have.data || []).map((r: any) => r.exercise_template_id));
  let n = 0;
  for (const id of templateIds.filter((t) => !known.has(t)).slice(0, TEMPLATES_PER_RUN)) {
    const t = await hevy("/v1/exercise_templates/" + encodeURIComponent(id)); if (!t || !t.title) continue;
    const primary = HV.muscle(t.primary_muscle_group); if (!primary) continue;
    const secondary = Array.from(new Set((t.secondary_muscle_groups || []).map(HV.muscle).filter((m: string | null) => m && m !== primary)));
    const key = String(t.title).trim().toLowerCase();
    const ex = await db.from("exercise_muscle_map").select("id").eq("user_id", uid).eq("exercise_key", key).maybeSingle();
    const row = { exercise: t.title, exercise_template_id: id, primary_muscle: primary, secondary_muscles: secondary };
    const w = ex.data ? await db.from("exercise_muscle_map").update(row).eq("id", ex.data.id) : await db.from("exercise_muscle_map").insert({ user_id: uid, exercise_key: key, ...row });
    if (!w.error) n++;
  }
  return n;
}

// deno-lint-ignore no-explicit-any
export async function run(uid: string, o: { cron?: boolean } = {}): Promise<any> {
  const started = new Date().toISOString(), st = await getStatus(uid), detail = st.detail || {};
  await putStatus(uid, { last_attempt_at: started });
  try {
    if (!keyOf()) throw new SyncError("no_key");
    // routines: titles for the rotation
    const routines = await pages("/v1/routines", "routines"), rmap: Record<string, string> = {};
    const hr = await db.from("health_routines").select("id,title,exercises,source_id").eq("user_id", uid).eq("source", "hevy").is("archived_at", null);
    // deno-lint-ignore no-explicit-any
    const have: any[] = hr.data || [];
    for (const r of routines) {
      if (!r || !r.id || !r.title) continue; rmap[r.id] = String(r.title).trim();
      // deno-lint-ignore no-explicit-any
      const exs = (r.exercises || []).map((e: any) => ({ name: e.title, templateId: e.exercise_template_id || undefined, sets: Array.isArray(e.sets) ? e.sets.length : undefined }));
      const cur = have.find((x) => x.source_id === r.id) || have.find((x) => String(x.title).trim().toLowerCase() === rmap[r.id].toLowerCase());
      if (cur) { if (JSON.stringify(cur.exercises || []) !== JSON.stringify(exs) || cur.title !== rmap[r.id] || cur.source_id !== r.id) await db.from("health_routines").update({ title: rmap[r.id], exercises: exs, source_id: r.id, updated_at: new Date().toISOString() }).eq("id", cur.id); }
      else await db.from("health_routines").insert({ user_id: uid, source: "hevy", source_id: r.id, title: rmap[r.id], exercises: exs });
    }
    // workout events since the last run (a little overlap: saving twice changes nothing)
    const since = detail.cursor || FIRST_SINCE;
    const events = HV.orderEvents(await pages("/v1/workouts/events?since=" + encodeURIComponent(since), "events"));
    const ex = await db.from("workouts").select("id,source,source_id,date,started_at,title,routine,archived_at,duration_minutes,volume_kg,pr_count,notes").eq("user_id", uid).gte("date", "2025-01-01").limit(5000);
    if (ex.error) throw new SyncError("refused");
    // deno-lint-ignore no-explicit-any
    const existing: any[] = ex.data || [];
    let created = 0, updated = 0, archived = 0, last: { date: string; title: string | null } | null = detail.last_workout || null;
    const templates: string[] = [];
    for (const e of events) {
      if (e.type === "deleted") {
        const hit = existing.find((w) => w.source === "hevy" && w.source_id === e.id && !w.archived_at);
        if (hit) { const a = await db.from("workouts").update({ archived_at: e.deleted_at || new Date().toISOString() }).eq("id", hit.id).eq("user_id", uid); if (!a.error) { hit.archived_at = new Date().toISOString(); archived++; } }
        continue;
      }
      const wk = HV.toWorkout(e.workout, rmap);
      if (!wk.date || !wk.exercises.length) continue;
      const res = await saveWorkout(uid, wk, existing);
      if (res === "created") created++; else if (res === "updated") updated++;
      wk.exercises.forEach((x: { templateId: string | null }) => { if (x.templateId && !templates.includes(x.templateId)) templates.push(x.templateId); });
      if (!last || wk.date >= last.date) last = { date: wk.date, title: wk.title || wk.routine };
    }
    const mus = await muscles(uid, templates);
    const cursor = new Date(Date.parse(started) - 10 * 60000).toISOString();
    await putStatus(uid, { last_ok_at: new Date().toISOString(), reason_code: null, reason: null, fail_streak: 0, last_days: created + updated,
      detail: { ...detail, cursor, last_workout: last, created, updated, archived, routines: Object.keys(rmap).length, muscles: mus, events: events.length, by: o.cron ? "schedule" : "sync now" } });
    return { ok: true, created, updated, archived, routines: Object.keys(rmap).length, last_workout: last };
  } catch (e) {
    const code = e instanceof SyncError ? e.code : "other";
    await putStatus(uid, { last_failed_at: new Date().toISOString(), reason_code: code === "refused" ? "refused" : code, reason: HV.REASONS[code] || HV.REASONS.other, fail_streak: (st.fail_streak || 0) + 1 });
    return { ok: false, code, reason: HV.REASONS[code] || HV.REASONS.other };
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
  if (req.method === "GET") return reply(req, 200, { ok: true, build: BUILD, key: !!keyOf() });
  if (req.method !== "POST") return reply(req, 405, { error: "POST only" });
  const path = new URL(req.url).pathname.replace(/\/+$/, "");
  if (path.endsWith("/cron")) {
    const k = req.headers.get("x-cron-key") || "", row = await db.from("knowledge_cron_key").select("key").eq("id", 1).maybeSingle();
    if (!row.data || !k || k !== row.data.key) return reply(req, 401, { error: "unauthorized" });
    if (!OWNER) return reply(req, 200, { ok: false, note: "OWNER_USER_ID is unset" });
    const r = await run(OWNER, { cron: true });
    console.log("cron: " + (r.ok ? "ok, " + r.created + " new, " + r.updated + " changed, " + r.archived + " archived" : r.code));
    return reply(req, 200, { ok: r.ok });
  }
  const uid = await ownerOf(req);
  if (!uid) return reply(req, 401, { error: "sign in first" });
  if (path.endsWith("/sync")) {
    const r = await run(uid);
    console.log("sync: " + (r.ok ? "ok, " + r.created + " new, " + r.updated + " changed" : r.code));
    return reply(req, 200, r);
  }
  return reply(req, 404, { error: "unknown path" });
}
Deno.serve(handle);
