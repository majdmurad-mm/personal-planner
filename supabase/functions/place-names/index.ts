// place-names: names for the places the owner has been, server-side. Planner V2.7.
//
// The Places page sends the spots it could not name (no saved place within 150 m, no cached name nearby):
//   POST { spots: [{ lat, lng }] }   (at most 25 per call), with the signed-in user's access token (Authorization).
// For each spot the cache (location_names, keyed by the ~100 m cell) is checked first; only a missing cell is looked up
// at OpenStreetMap's public reverse geocoder (Nominatim, one request a second, as its usage policy asks; Photon when
// Nominatim refuses this server), and the answer
// (street or venue, area, city, country; no house numbers) is cached for that user. Reply: { names: [rows], looked, cached }.
// - No valid token: 401. Wrong method: 405. Too large: 413. More than 6 calls a minute per user: 429.
// - Logs never contain coordinates, names or tokens: only counts and status words.
// V2.9.1: when Nominatim and Photon refuse this server (HTTP 403, as they do for Supabase's cloud addresses), OpenStreetMap's
// Overpass API answers (no key; PPPlaces.overpassQuery / fromOverpass): the nearest named venue or street, the district
// and city, and whether the spot is a passing point (motorway, trunk road, rail line, tunnel), saved as transit.
// Geoapify (GEOAPIFY_KEY) stays the last resort. Each row also keeps the geocoder's class (osm_class).
import { createClient } from "@supabase/supabase-js";
import "../_shared/places.js";
// deno-lint-ignore no-explicit-any
const PP = (globalThis as any).PPPlaces;

const BUILD = "__BUILD_COMMIT__";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const ORIGINS = (Deno.env.get("PLACE_ORIGINS") ?? "https://majdmurad-mm.github.io,http://localhost:8977,http://127.0.0.1:8977").split(",").map((s) => s.trim()).filter(Boolean);
const OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter", "https://overpass.private.coffee/api/interpreter"];
const MAX_SPOTS = 25, MAX_BODY = 16 * 1024, CALLS_PER_MIN = 6, GAP_MS = 1100;
const UA = "personal-planner-place-names/1.0 (private, single-user)";
const calls = new Map<string, number[]>();
// Both free OpenStreetMap geocoders refuse Supabase's cloud addresses (HTTP 403). With a GEOAPIFY_KEY secret the lookups
// work here; without it the reply says blocked: true and the page looks the names up from the owner's browser instead.
const GEOAPIFY = Deno.env.get("GEOAPIFY_KEY") || "";
// deno-lint-ignore no-explicit-any
function fromGeoapify(lat: number, lng: number, j: any) { const a = (j && j.results && j.results[0]) || {}; return { key: PP.key(lat, lng), lat: +(+lat).toFixed(3), lng: +(+lng).toFixed(3), name: a.name && a.result_type === "amenity" ? a.name : a.street || a.suburb || a.name || null, area: a.suburb || a.district || null, city: a.city || a.town || a.village || a.county || null, country: a.country || null, country_code: a.country_code ? String(a.country_code).toUpperCase() : null }; }

function cors(req: Request) {
  const o = req.headers.get("origin") || "";
  return { "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0], "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
}
const reply = (req: Request, status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...cors(req) } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  if (req.method === "GET") return reply(req, 200, { ok: true, build: BUILD });
  if (req.method !== "POST") return reply(req, 405, { error: "POST only" });
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return reply(req, 401, { error: "sign in first" });
  const u = await db.auth.getUser(jwt);
  const uid = u.data?.user?.id; if (!uid) return reply(req, 401, { error: "sign in first" });
  const now = Date.now(), recent = (calls.get(uid) || []).filter((t) => now - t < 60000);
  if (recent.length >= CALLS_PER_MIN) return reply(req, 429, { error: "too many requests; try again in a minute" });
  recent.push(now); calls.set(uid, recent);
  const text = await req.text(); if (text.length > MAX_BODY) return reply(req, 413, { error: "too large" });
  let body: { spots?: { lat: number; lng: number }[]; unnamed?: boolean; min_visits?: number } = {};
  try { body = JSON.parse(text || "{}"); } catch { return reply(req, 400, { error: "send JSON" }); }
  // V2.9.1 { unnamed: true }: the function finds the spots itself: every place in the owner's visits that is still
  // "Unknown place" with min_visits (default 3) or more visits, most visited first, up to 25 per call
  let pending = 0;
  if (body.unnamed) {
    const all = async (t: string, sel: string) => { let rows: unknown[] = []; for (let f = 0; f < 50000; f += 1000) { const r = await db.from(t).select(sel).eq("user_id", uid).range(f, f + 999); if (r.error) throw new Error(t); rows = rows.concat(r.data || []); if (!r.data || r.data.length < 1000) break; } return rows; };
    try {
      const [v, pl, nm] = await Promise.all([all("location_visits", "start_time,end_time,lat,lng,semantic_type,archived_at"), all("points_of_interest", "id,name,lat,lng,category,status,liked,archived_at"), all("location_names", "*")]);
      const min = Math.max(1, Math.min(50, Number(body.min_visits) || 3));
      // deno-lint-ignore no-explicit-any
      const unk = PP.known(v, pl, nm, { min: 1, withTravel: true }).filter((r: any) => r.kind === "unknown" && r.visits >= min);
      pending = Math.max(0, unk.length - MAX_SPOTS);
      // deno-lint-ignore no-explicit-any
      body.spots = unk.slice(0, MAX_SPOTS).map((r: any) => ({ lat: r.lat, lng: r.lng }));
    } catch (_e) { console.log("place-names: could not read the visits"); return reply(req, 500, { error: "the visits could not be read" }); }
  }
  const spots = (Array.isArray(body.spots) ? body.spots : []).filter((s) => s && isFinite(+s.lat) && isFinite(+s.lng) && Math.abs(+s.lat) <= 90 && Math.abs(+s.lng) <= 180).slice(0, MAX_SPOTS);
  if (!spots.length) return reply(req, 200, { names: [], looked: 0, cached: 0 });
  // one lookup per ~100 m cell; cells already cached are answered from the cache
  const cells = new Map<string, { lat: number; lng: number }>(); spots.forEach((s) => { const k = PP.key(+s.lat, +s.lng); if (!cells.has(k)) cells.set(k, { lat: +s.lat, lng: +s.lng }); });
  const have = await db.from("location_names").select("*").eq("user_id", uid).in("key", [...cells.keys()]);
  if (have.error) { console.log("place-names: cache read failed"); return reply(req, 500, { error: "the name cache could not be read" }); }
  // deno-lint-ignore no-explicit-any
  const out: any[] = (have.data || []).filter((r) => r.name || r.area || r.city);
  const done = new Set(out.map((r) => r.key));
  let looked = 0, failed = 0; const why: Record<string, number> = {}; const note = (k: string) => { why[k] = (why[k] || 0) + 1; };
  // V2.9.1: a service that refused this server once (403) is skipped for the rest of the call, and the call stops after
  // 90 seconds (the function's limit is near); what is left is reported as pending for the next call
  const t0 = Date.now(), skip = new Set<string>(); let timedOut = 0;
  const overpass = async (q: string) => { let r: Response | null = null; for (const u of OVERPASS) { try { r = await fetch(u, { method: "POST", headers: { "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: "data=" + encodeURIComponent(q), signal: AbortSignal.timeout(15000) }); } catch { r = null; } if (r && r.ok && /json/.test(r.headers.get("content-type") || "")) return r; /* a busy server answers 200 with an HTML error page */ if (r && r.ok) r = new Response("", { status: 502 }); note("overpass " + (r ? r.status : "unreachable") + (u === OVERPASS[0] ? "" : " (mirror)")); } return r || new Response("", { status: 502 }); };
  for (const [k, s] of cells) {
    if (done.has(k)) continue;
    if (Date.now() - t0 > 90000) { timedOut++; continue; }
    // refused three times in a row by every service (403): blocked; stop early and let the page take over
    if (looked >= 3 && failed === looked && Object.keys(why).every((k) => / 403$/.test(k))) break;
    if (looked) await sleep(GAP_MS);
    looked++;
    try {
      // Nominatim first; when it refuses this server (403) or is busy, Photon (also OpenStreetMap data, no key)
      const refused = new Response("", { status: 403 });
      let res = skip.has("nominatim") ? refused : await fetch(PP.reverseUrl(s.lat, s.lng), { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(15000) }), via = "nominatim";
      if (!res.ok) { if (res.status === 403) skip.add("nominatim"); note("nominatim " + res.status); res = skip.has("photon") ? refused : await fetch(PP.photonReverseUrl(s.lat, s.lng), { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(15000) }); via = "photon"; }
      if (!res.ok) { if (res.status === 403) skip.add("photon"); note("photon " + res.status); res = await overpass(PP.overpassQuery(s.lat, s.lng)); via = "overpass"; }
      if (!res.ok && GEOAPIFY) { note("overpass " + res.status); res = await fetch("https://api.geoapify.com/v1/geocode/reverse?format=json&lat=" + (+s.lat).toFixed(4) + "&lon=" + (+s.lng).toFixed(4) + "&apiKey=" + encodeURIComponent(GEOAPIFY), { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(15000) }); via = "geoapify"; }
      if (!res.ok) { note(via + " " + res.status); failed++; if (res.status === 429) break; continue; }
      const j = await res.json(), row = { ...(via === "photon" ? PP.fromPhoton(s.lat, s.lng, j) : via === "overpass" ? PP.fromOverpass(s.lat, s.lng, j) : via === "geoapify" ? fromGeoapify(s.lat, s.lng, j) : PP.fromNominatim(s.lat, s.lng, j)), user_id: uid, looked_up_at: new Date().toISOString() };
      note("named by " + via);
      const up = await db.from("location_names").upsert(row, { onConflict: "user_id,key" });
      if (up.error) { note("cache write " + (up.error.code || "error")); failed++; continue; }
      if (row.name || row.area || row.city) out.push(row);
    } catch (e) { note("exception " + String((e as Error)?.name || "error")); failed++; }
  }
  console.log("place-names: spots " + spots.length + ", cached " + (cells.size - looked) + ", looked up " + looked + ", failed " + failed + (failed ? " (" + Object.keys(why).map((k) => k + " ×" + why[k]).join(", ") + ")" : ""));
  const blocked = looked > 0 && failed === looked && Object.keys(why).every((k) => / 403$/.test(k));
  // which services answered or refused, as words and counts only (no places): e.g. { "nominatim 403": 3, "named by overpass": 3 }
  return reply(req, 200, { names: out, looked, cached: cells.size - looked, failed, blocked, services: why, pending: pending + timedOut });
});
