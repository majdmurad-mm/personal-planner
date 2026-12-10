// ============================================================================
// planner-mcp — a remote MCP server that exposes this personal planner's data
// to Claude Cowork (or any MCP client) as a custom connector.
//
// Runs as a Supabase Edge Function, sitting right next to the Postgres data it
// serves. It authenticates ONE way: a fixed bearer token checked against the
// MCP_TOKEN secret (see auth middleware at the bottom). In Cowork you paste
//   Authorization: Bearer <that token>
// into the connector's "Request headers" field — no OAuth server to stand up.
//
// Because the whole app is single-user with per-user RLS (auth.uid() = user_id),
// this function talks to Postgres with the SERVICE ROLE key (which bypasses RLS)
// and manually scopes EVERY read and write to one owner id (the OWNER_USER_ID
// secret). The service key never leaves the server; Cowork only ever sees the
// bearer token and the tool results.
//
// Endpoint (after deploy):
//   https://<project-ref>.supabase.co/functions/v1/planner-mcp/mcp
//
// The tool surface mirrors the app's own in-page "Agent" tools (create/edit
// goals, projects, actions, events, notes, people, decisions) plus read
// tools for pulling the current state. Like the in-app agent, it can create and
// edit but NEVER delete — deletion stays a manual action in the app. That
// includes scenarios and the links between them: link_scenarios can remove an
// arrow (a link is an edit to a row, not a row), but nothing here drops a row.
// ============================================================================

import { Hono } from "hono";
import { McpServer, StreamableHttpTransport } from "mcp-lite";
import { z } from "zod";
import { createClient } from "@supabase/supabase-js";
import { AsyncLocalStorage } from "node:async_hooks";
import "../_shared/freetime.js"; // sets globalThis.PPFree: the same free-time function the page uses
import "../_shared/fin.js"; // sets globalThis.PPFin: finance by bank and account (the Finance page uses the same code)
import "../_shared/mood.js"; // sets globalThis.PPMood: THE day mood (the Day page, Spirit and the Year grid use the same function)
import "../_shared/day.js"; // sets globalThis.PPDay: one day built from the planner's tables (the Day page uses the same code)
import "../_shared/time.js"; // sets globalThis.PPTime: hours per area, free hours and the life timeline (the Time page uses the same code)
import "../_shared/pillars.js"; // sets globalThis.PPPillars: the pillars, the area → pillar reading and the stat contract (Home uses the same code)
import "../_shared/planner.js"; // sets globalThis.PPPlan: the Planner week, counters and stat (the Planner page uses the same code)
import "../_shared/spirit.js"; // sets globalThis.PPSpirit: mood, life force and lifts (the Spirit page uses the same code)
import "../_shared/people.js"; // sets globalThis.PPPeopleScore: the connection score and bands (the People page uses the same code)
import "../_shared/places.js"; // sets globalThis.PPPlaces: stays, trips and days away (the Day timeline and the Life map use the same code)
import "../_shared/work.js"; // sets globalThis.PPWork: Work's two sides and the standard project template (the Work page uses the same code)
import "../_shared/music.js"; // V2.8: sets globalThis.PPMusic: top lists, a day's plays and an artist's history (the Music page uses the same code)
import "../_shared/healthscore.js"; // V2.9.1: sets globalThis.PPHealthScore: the Health score, its four parts and muscle recovery (the Health page and Home use the same code)
import "../_shared/colour.js"; // V2.9.2: sets globalThis.PPColour: colour names and hex, shades, tints (the pages use the same code)
import "../_shared/home.js"; // V2.9.1: sets globalThis.PPHomeBrief: Home's three answers (how am I, what needs me, the week by pillar); the Home page uses the same code
import "../_shared/match.js"; // V2.9.9: sets globalThis.PPMatch: find the task a phrase means, read where "add" files a task (voice and the tests use the same code)
import "../_shared/scores.js"; // V2.9.3: sets globalThis.PPScores: the seven pillar scores, their parts and weights (Home, the pillar pages and the Character view use the same code)
import { healthDayFields } from "../_shared/healthday.ts"; // V2.8: one Garmin day -> health_daily, shared with the nightly sync (health-ingest)
import { openPdf, scanPages, imageFileMime, isPdf, b64, MAX_IMAGE_BYTES } from "../_shared/scanpages.ts"; // scanned pages as pictures
// deno-lint-ignore no-explicit-any
const PPPlaces = (globalThis as any).PPPlaces;

// ---- Secrets / environment -------------------------------------------------
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are injected automatically into
// every Edge Function; OWNER_USER_ID and MCP_TOKEN you set yourself via
// `supabase secrets set` (see the README).
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const OWNER = Deno.env.get("OWNER_USER_ID") ?? "";
const MCP_TOKEN = Deno.env.get("MCP_TOKEN") ?? "";
// Optional second token for agents (Agent PgM). Unset = agents can't connect at all.
const AGENT_TOKEN = Deno.env.get("AGENT_TOKEN") ?? "";

// Every write runs as the service role; the activity log names that "claude". Calls from the voice
// endpoint run inside actorStore with a client that also sends x-planner-actor: voice, so the log trigger
// (with _Memory/migration_voice_actor.sql applied) records them as "voice". Same key, same rights.
const dbBase = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const dbVoice = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { "x-planner-actor": "voice" } } });
const actorStore = new AsyncLocalStorage<typeof dbBase>();
// deno-lint-ignore no-explicit-any
const db: typeof dbBase = new Proxy({} as any, { get: (_t, p) => { const c: any = actorStore.getStore() || dbBase; const v = c[p]; return typeof v === "function" ? v.bind(c) : v; } });

// ---- Vocabulary (kept in lockstep with index.html's own constants) ---------
const PRIORITIES = ["P0", "P1", "P2", "P3"] as const;
const CATEGORIES = ["Health", "Finance", "Career", "Maintenance", "Growth", "Relationships", "Sol"] as const;
// The pages carry friendlier names than the stored areas; both are accepted everywhere and stored as the area.
const AREA_ALIASES: Record<string, string> = { Money: "Finance", Work: "Career", People: "Relationships", Home: "Maintenance", Admin: "Maintenance", Learning: "Growth", Self: "Growth", Life: "Sol" };
const AREA_INPUT = [...CATEGORIES, ...Object.keys(AREA_ALIASES)] as unknown as readonly [string, ...string[]];
// Which area to set (the Command Center colours follow it): yellow tasks & money, orange work, green health, purple growth, blue people, white Sol.
const AREA_GUIDE = "area (sets the colour): Finance = money, bills, banking (yellow); Admin = admin, home, paperwork, errands, appointments that are chores (yellow; stored as 'Maintenance', which is still accepted); Career = job, client work, career (orange); Health = sleep, workouts, gym, energy, body, medical (green only for health); Growth = learning, reading, papers, concerts, club nights, culture, hobbies, events you go to for yourself (purple); Relationships = family, friends, calls, messages, meetings and meals with people, birthdays (blue); Sol = the owner's own Sol category (white). Page names also work: Money, Work, People, Home, Admin, Learning, Self, Life.";
const normArea = (a: unknown) => typeof a === "string" && AREA_ALIASES[a] ? AREA_ALIASES[a] : a;
// Stamped by .github/workflows/deploy-connector.yml at deploy time; left as placeholders for a dashboard deploy.
const BUILD_COMMIT = "__BUILD_COMMIT__", BUILD_TIME = "__BUILD_TIME__";
const BOOTED_AT = new Date().toISOString();
const OWNER_TOOLS: string[] = [];
const ACTION_TYPES = ["Call", "Email", "Meeting", "Research", "Write", "Review", "Task", "Follow-up"] as const;
const RELATIONSHIPS = ["Family", "Friend", "Colleague", "Mentor", "Partner", "Ex", "Acquaintance", "Other"] as const;
const LINK_KINDS = ["parent_of", "spouse", "partner", "ex_partner", "sibling", "other"] as const;
// For parent_of, from_person is the parent (personA unless parent names personB). Other kinds have no direction.
async function linkDirection(kind: string, aId: string, bId: string, parentRef?: string): Promise<{ from?: string | null; error?: string }> {
  if (kind !== "parent_of") return { from: null };
  if (!parentRef) return { from: aId };
  const f = await findPerson(parentRef); if (!f.person) return { error: f.error };
  if (f.person.id !== aId && f.person.id !== bId) return { error: "parent must be one of the two people" };
  return { from: f.person.id };
}
const NOTE_TYPES = ["reflection", "reference", "idea", "decision"] as const;
const WEEKDAY_ABBR = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// Decision-canvas layout constants, mirrored from index.html's own (SC_ORIGIN_X etc).
// A scenario created through this connector has to land somewhere sensible on the
// canvas — without this every one would stack at 0,0 in the corner and the user
// would have to drag them apart by hand before the tree was readable.
const SC_ORIGIN_X = 1500, SC_ORIGIN_Y = 1000, SC_COL_W = 260, SC_ROW_H = 200;

// ---- Small helpers ---------------------------------------------------------
function ok(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
}
function fail(message: string) {
  return { content: [{ type: "text" as const, text: JSON.stringify({ error: message }) }] };
}
// Server-side "today" is UTC. The user's local date can differ near midnight, so
// tools that default to today also accept an explicit `date` the caller can pass.
// The user's calendar day (Berlin). The main thing is set per day, so UTC would be wrong near midnight.
function berlinToday(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Berlin" });
}
// Kept under its old name: every "today" default is the user's Berlin day.
function todayUTC(): string {
  return berlinToday();
}

// A scoped SELECT: every read is pinned to the owner's rows.
function owned(table: string) {
  return db.from(table).select("*").eq("user_id", OWNER);
}

// ---- Geocoding -------------------------------------------------------------
// Same Nominatim endpoint the app's own address autocomplete uses, so a place added
// here resolves exactly the way it would if you'd typed it into the app.
//
// This exists because the alternative is unusable: every location column is lat/lng,
// and a model asked for coordinates will invent plausible-looking ones rather than
// admit it doesn't know — silently dropping a pin in the wrong country. Callers pass
// an address; the server resolves it or fails loudly.
//
// Nominatim's usage policy wants a descriptive User-Agent (browsers send their own,
// so the in-app calls don't set one; a server has to) and caps traffic at ~1 req/sec.
// Fine for one person's connector, but a model creating places in a tight loop can
// still get throttled — hence the explicit "pass lat/lng instead" escape hatch in the
// failure message rather than a silent null.
const NOMINATIM_UA = "personal-planner-mcp/1.0 (single-user personal planner connector)";
type GeoHit = { lat: number; lng: number; displayName: string };
async function geocode(query: string, limit = 1): Promise<{ hits: GeoHit[]; error?: string }> {
  try {
    const res = await fetch(
      "https://nominatim.openstreetmap.org/search?format=json&limit=" + limit + "&q=" + encodeURIComponent(query),
      { headers: { "Accept": "application/json", "User-Agent": NOMINATIM_UA } },
    );
    if (!res.ok) return photon(query, limit, "Nominatim (openstreetmap.org) returned HTTP " + res.status);
    const rows = await res.json();
    if (!Array.isArray(rows)) return photon(query, limit, "Nominatim (openstreetmap.org) returned an unexpected response");
    return {
      hits: rows.map((r: any) => ({
        lat: Number(r.lat), lng: Number(r.lon), displayName: String(r.display_name || query),
      })).filter((h: GeoHit) => Number.isFinite(h.lat) && Number.isFinite(h.lng)),
    };
  } catch (e) {
    return photon(query, limit, "Nominatim (openstreetmap.org) was unreachable (" + ((e as Error).message || String(e)) + ")");
  }
}
// V2.7: Nominatim refuses some cloud servers with HTTP 403 (the 5 Dec failure: no key or quota involved, the server's
// address was blocked). Photon (photon.komoot.io, the same OpenStreetMap data, no key) answers instead. When both fail
// the error names both services. Nothing here is a secret; queries are never logged.
async function photon(query: string, limit: number, why: string): Promise<{ hits: GeoHit[]; error?: string }> {
  try {
    const res = await fetch("https://photon.komoot.io/api/?lang=en&limit=" + limit + "&q=" + encodeURIComponent(query), { headers: { "Accept": "application/json", "User-Agent": NOMINATIM_UA } });
    if (!res.ok) return geoLast(query, limit, why + ", and Photon (photon.komoot.io) returned HTTP " + res.status);
    const j = await res.json();
    // deno-lint-ignore no-explicit-any
    const hits = ((j && j.features) || []).map((f: any) => { const p = f.properties || {}, c = (f.geometry && f.geometry.coordinates) || []; return { lat: Number(c[1]), lng: Number(c[0]), displayName: [p.name, p.street && p.housenumber ? p.street + " " + p.housenumber : p.street, p.city || p.town || p.village, p.country].filter(Boolean).join(", ") || query }; })
      .filter((h: GeoHit) => Number.isFinite(h.lat) && Number.isFinite(h.lng));
    return hits.length ? { hits } : geoLast(query, limit, why + "; Photon found no match");
  } catch (e) {
    return geoLast(query, limit, why + ", and Photon (photon.komoot.io) was unreachable");
  }
}
// Both free OpenStreetMap geocoders refuse Supabase's cloud addresses (HTTP 403, seen 5 Dec). With a GEOAPIFY_KEY
// secret (Geoapify, free tier) full addresses work again; without it, Open-Meteo (keyless, cloud-friendly) still finds
// towns and cities by name. The key is read from the environment and never logged or returned.
async function geoLast(query: string, limit: number, why: string): Promise<{ hits: GeoHit[]; error?: string }> {
  const key = Deno.env.get("GEOAPIFY_KEY") || "";
  try {
    if (key) {
      const r = await fetch("https://api.geoapify.com/v1/geocode/search?format=json&limit=" + limit + "&text=" + encodeURIComponent(query) + "&apiKey=" + encodeURIComponent(key), { headers: { Accept: "application/json" } });
      if (r.ok) { const j = await r.json(); const hits = ((j && j.results) || []).map((x: any) => ({ lat: Number(x.lat), lng: Number(x.lon), displayName: String(x.formatted || query) })).filter((h: GeoHit) => Number.isFinite(h.lat) && Number.isFinite(h.lng)); if (hits.length) return { hits }; why += "; Geoapify found no match"; }
      else why += "; Geoapify returned HTTP " + r.status;
    }
    // V2.9.1: a street address ("Street 12, 10115 Town" or "Street, Town") through OpenStreetMap's Overpass API (no key,
    // and it answers cloud servers): the building with that street and house number (or the street itself) in that town
    const ov = await overpassAddress(query, limit);
    if (ov.hits.length) return { hits: ov.hits };
    if (ov.why) why += "; " + ov.why;
    const name = String(query).split(",")[0].trim();
    const r2 = await fetch("https://geocoding-api.open-meteo.com/v1/search?count=" + limit + "&language=en&format=json&name=" + encodeURIComponent(name), { headers: { Accept: "application/json" } });
    if (r2.ok) { const j2 = await r2.json(); const hits = ((j2 && j2.results) || []).map((x: any) => ({ lat: Number(x.latitude), lng: Number(x.longitude), displayName: [x.name, x.admin1, x.country].filter(Boolean).join(", ") + " (town only: Open-Meteo)" })).filter((h: GeoHit) => Number.isFinite(h.lat) && Number.isFinite(h.lng));
      if (hits.length && !/\d/.test(query)) return { hits };
      return { hits: [], error: "address lookup failed: " + why + (key ? "" : " (no GEOAPIFY_KEY set)") + "; Open-Meteo finds towns only" + (hits.length ? ", not street addresses" : " and found none") + ". Pass lat and lng instead." };
    }
    return { hits: [], error: "address lookup failed: " + why + "; Open-Meteo returned HTTP " + r2.status + ". Pass lat and lng instead." };
  } catch {
    return { hits: [], error: "address lookup failed: " + why + "; Open-Meteo was unreachable. Pass lat and lng instead." };
  }
}
// V2.9.1: "Street 12, 10115 Town", "Street 12, Town" or "Street, Town" -> Overpass. Quotes in the query are dropped.
export function parseAddress(q: string): { street: string; number: string | null; town: string } | null {
  const parts = String(q || "").replace(/["\\]/g, "").split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  const m = /^(.+?)\s+(\d+\s?[a-zA-Z]?(?:-\d+)?)$/.exec(parts[0]);
  const town = parts.slice(1).map((p) => p.replace(/^\d{4,5}\s+/, "").trim()).filter((p) => p && !/^(germany|deutschland)$/i.test(p))[0];
  if (!town) return null;
  return m ? { street: m[1].trim(), number: m[2].replace(/\s/g, ""), town } : { street: parts[0], number: null, town };
}
async function overpassAddress(query: string, limit: number): Promise<{ hits: GeoHit[]; why?: string }> {
  const a = parseAddress(query);
  if (!a) return { hits: [] };
  const esc = (s: string) => s.replace(/[\\"]/g, "");
  const area = 'area[name="' + esc(a.town) + '"][boundary=administrative]->.t;';
  const q = "[out:json][timeout:20];" + area + (a.number
    ? 'nwr(area.t)["addr:street"="' + esc(a.street) + '"]["addr:housenumber"="' + esc(a.number) + '"];out center ' + limit + ";"
    : 'way(area.t)[highway][name="' + esc(a.street) + '"];out center 1;');
  try {
    // V2.9.1: the main Overpass server, then a mirror (the main one can refuse a busy or unknown client)
    let r: Response | null = null, codes: string[] = [];
    for (const u of ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter", "https://overpass.private.coffee/api/interpreter"]) {
      try { r = await fetch(u, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json", "User-Agent": NOMINATIM_UA }, body: "data=" + encodeURIComponent(q), signal: AbortSignal.timeout(15000) }); } catch { r = null; }
      if (r && r.ok && /json/.test(r.headers.get("content-type") || "")) break;
      codes.push(r ? (r.ok ? "200 with an error page" : String(r.status)) : "unreachable"); r = null;
    }
    if (!r || !r.ok) return { hits: [], why: "the Overpass servers are busy or refused (" + codes.join(", ") + ")" };
    const j = await r.json();
    // deno-lint-ignore no-explicit-any
    const hits = ((j && j.elements) || []).map((e: any) => { const lat = e.lat ?? e.center?.lat, lng = e.lon ?? e.center?.lon; return { lat: Number(lat), lng: Number(lng), displayName: a.street + (a.number ? " " + a.number : "") + ", " + a.town + " (OpenStreetMap)" }; })
      .filter((h: GeoHit) => Number.isFinite(h.lat) && Number.isFinite(h.lng)).slice(0, limit);
    return hits.length ? { hits } : { hits: [], why: "Overpass found no such address" };
  } catch {
    return { hits: [], why: "Overpass (overpass-api.de) was unreachable" };
  }
}
function validCoords(lat: unknown, lng: unknown): boolean {
  return Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) &&
    Number(lat) >= -90 && Number(lat) <= 90 && Number(lng) >= -180 && Number(lng) <= 180;
}
// Shared by every tool that accepts a place: explicit coordinates always win (the caller
// already knows exactly where it is), otherwise the address is geocoded. Returns null
// coords with no error when neither was supplied — "no location given" is not a failure.
async function resolvePlace(
  args: { address?: string; lat?: number; lng?: number },
): Promise<{ address: string | null; lat: number | null; lng: number | null; error?: string; resolvedFrom?: string }> {
  if (args.lat !== undefined && args.lng !== undefined) {
    if (!validCoords(args.lat, args.lng)) {
      return { address: null, lat: null, lng: null, error: "lat must be between -90 and 90 and lng between -180 and 180" };
    }
    return { address: args.address || null, lat: Number(args.lat), lng: Number(args.lng) };
  }
  if (!args.address) return { address: null, lat: null, lng: null };
  const { hits, error } = await geocode(args.address, 1);
  if (error) return { address: args.address, lat: null, lng: null, error: error + " — pass lat and lng explicitly to skip geocoding" };
  if (!hits.length) {
    return { address: args.address, lat: null, lng: null, error: 'could not find "' + args.address + '" — try a fuller address, or pass lat and lng explicitly' };
  }
  // The typed address is kept, not the geocoder's display_name: it's what the user
  // wrote and what the app shows back in the field, same as the in-app autocomplete.
  return { address: args.address, lat: hits[0].lat, lng: hits[0].lng, resolvedFrom: hits[0].displayName };
}

// ---- Decision-canvas scoring -----------------------------------------------
// Mirrors index.html's scenarioNetScore / scenarioIsScored / scenarioRankMap — MUST
// stay in step with them.
// reported here that disagrees with what the user sees on the canvas is worse than
// no number at all.
type WeightEntry = { text?: string; weight?: number };
function weightSum(list: WeightEntry[] | null | undefined): number {
  return (list || []).reduce((t, e) => t + (Number(e && e.weight) || 0), 0);
}
function scenarioNetScore(s: any): number {
  return weightSum(s.advantages) - weightSum(s.disadvantages);
}
// A scenario with nothing weighed scores 0, which would otherwise let an empty branch
// outrank a genuinely negative one purely by saying nothing. Unscored ones are reported
// as scored:false and left out of the ranking rather than competing on a score they
// never earned.
function scenarioIsScored(s: any): boolean {
  return ((s.advantages || []).length + (s.disadvantages || []).length) > 0;
}
// Entries arrive from a model, so they're clamped rather than trusted: a weight of 40
// (or "high", or a missing one) would quietly distort every ranking that reads it.
// Blank text is dropped, matching the app's own readScWeightList.
function normalizeWeights(list: any): WeightEntry[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((e) => e && typeof e.text === "string" && e.text.trim())
    .map((e) => {
      // A number that's merely OUT of range is clamped; only a non-number falls back to
      // the middle. `Math.round(n) || 3` would conflate the two and turn a weight of 0 —
      // "this barely matters" — into 3, tripling something the caller called negligible.
      const raw = Number(e.weight);
      return {
        text: String(e.text).trim(),
        weight: Number.isFinite(raw) ? Math.max(1, Math.min(5, Math.round(raw))) : 3,
      };
    });
}
const WEIGHT_ENTRY = z.object({
  text: z.string().describe("what the advantage or disadvantage actually is"),
  weight: z.number().optional().describe("1-5, how much it MATTERS (not how likely). Defaults to 3."),
});
function scenarioRankMap(list: any[]): Record<string, { rank: number; of: number }> {
  const scored = list.filter(scenarioIsScored).sort((a, b) => scenarioNetScore(b) - scenarioNetScore(a));
  const map: Record<string, { rank: number; of: number }> = {};
  let lastScore: number | null = null, lastRank = 0;
  scored.forEach((s, i) => {
    const sc = scenarioNetScore(s);
    // Ties share a rank — two branches that weigh out identically genuinely are tied.
    if (lastScore === null || sc !== lastScore) { lastRank = i + 1; lastScore = sc; }
    map[s.id] = { rank: lastRank, of: scored.length };
  });
  return map;
}
// Does `fromId` already reach `toId` by following links? Mirrors scenarioLinksTo — the
// guard that keeps the branching hierarchy from closing into a loop.
function scenarioLinksTo(all: any[], fromId: string, toId: string, seen: Record<string, boolean> = {}): boolean {
  if (seen[fromId]) return false;
  seen[fromId] = true;
  const s = all.find((x) => x.id === fromId);
  return !!s && (s.links || []).some((id: string) => id === toId || scenarioLinksTo(all, id, toId, seen));
}

// Mirrors the app's own safeWrite: run a write, and if the database rejects it for a
// column it doesn't have yet (a migration that wasn't run), drop that column and retry.
// Keeps the connector working against a database that's behind on migrations — the same
// reason SELECT * reads already tolerate missing columns, but a raw insert would not.
function missingColumn(error: any): string | null {
  const msg = String((error && error.message) || "") + " " + String((error && error.details) || "");
  let m = msg.match(/Could not find the '([^']+)' column/);
  if (m) return m[1];
  m = msg.match(/column "([^"]+)"[^"]*does not exist/);
  if (m) return m[1];
  return null;
}
async function safeWrite(op: (p: Record<string, unknown>) => any, payload: Record<string, unknown>) {
  const p: Record<string, unknown> = { ...payload };
  for (let i = 0; i < 15; i++) {
    const res = await op(p);
    if (!res.error) return res;
    const col = missingColumn(res.error);
    if (col && Object.prototype.hasOwnProperty.call(p, col)) { delete p[col]; continue; }
    return res;
  }
  return await op(p);
}

// ---- MCP servers -----------------------------------------------------------
// Two servers over the same tool definitions, chosen per request by which token was presented:
//
//   mcp       — the OWNER (you, via Cowork / claude.ai). Every tool, including direct writes.
//   mcpAgent  — AGENTS (Agent PgM's bots, via AGENT_TOKEN). Reads, plus propose_* and
//               post_report. An agent cannot write to your real lists directly: everything it
//               wants to change becomes a pending row in agent_proposals that you approve in the
//               app's Inbox. Finance, location history and anything that reveals where people
//               live are deliberately not readable with the agent token at all.
//
// A separate token also means agents can be revoked (unset AGENT_TOKEN, redeploy) without
// breaking your own connector.
const schemaAdapter = (schema: unknown) => z.toJSONSchema(schema as z.ZodType);
const mcp = new McpServer({ name: "personal-planner", version: "1.1.0", schemaAdapter });
const mcpAgent = new McpServer({ name: "personal-planner-agents", version: "1.1.0", schemaAdapter });

// Read tools the agent token may use. Everything not listed here is owner-only unless a tool is
// registered with an explicit audience.
const AGENT_READABLE = new Set([
  "get_agenda", "list_goals", "list_projects", "list_actions", "list_events",
  "list_notes", "list_people", "list_decisions", "get_decision", "list_pois", "get_tracker",
  "geocode_address",
]);
type Audience = "owner" | "agent" | "both";
// Served on the owner endpoint only through a merged tool (see MERGED TOOLS below). The agent endpoint
// keeps every tool under its own name.
const FOLD = new Set([
  "archive_action", "archive_goal", "archive_project", "archive_item", "archive_record", "restore_item", "restore_record",
  "complete_action", "complete_item", "uncomplete_item",
  "save_note", "save_idea", "save_link", "save_quote", "save_author", "add_note",
  "list_actions", "list_events", "list_goals", "list_items", "list_notes", "list_people", "list_projects", "list_decisions", "list_proposals", "list_agent_reports", "list_pois", "list_places", "list_located_items", "list_recent_knowledge", "get_tracker",
  "link_item", "link_people", "set_link_kind", "link_scenarios", "link_knowledge", "add_dependency", "remove_dependency",
  "set_recurrence", "end_recurrence", "skip_occurrence", "edit_occurrence",
  "reschedule", "snooze", "make_someday",
  "get_planner_settings", "set_planner_settings", "get_reminder_settings", "set_reminder_settings", "set_reminders", "list_upcoming_reminders",
  "set_health_condition", "set_health_flag", "set_health_status",
  "log_metric", "log_body_metric",
  "upsert_health_day", "upsert_workout", "upsert_activity", "upsert_routine",
  "list_topics", "rename_topic", "merge_topics",
  "add_knowledge_source", "set_source_privacy", "remove_knowledge_source", "sync_source",
  "memory_get", "memory_search", "memory_overview", "memory_topics",
  "create_place", "edit_place", "merge_place", "create_scenario", "edit_scenario",
  "get_finance", "get_finance_snapshot", "get_finance_accounts", "finance_freshness",
  "get_finance_net_worth", "get_finance_spending", "get_finance_loans", "get_finance_investments",
  "get_communication_status", "get_whatsapp_sync_state",
]);
// deno-lint-ignore no-explicit-any
const LEGACY: Record<string, any> = {};   // folded owner tools, by old name
// deno-lint-ignore no-explicit-any
const ALL_DEFS: Record<string, any> = {}; // every tool, by name (the voice tools reuse them)
// ---- Work project fields (Planner V2 step 4): the standard project template's fields, accepted by create_project,
// edit_project and project. Defined here because tool() below extends those tools' schemas with them.
const PROJECT_EXTRA = {
  side: z.enum(["google", "ardform"]).nullable().optional().describe("which side of Work: google or ardform (null: not Work)"),
  status: z.enum(["active", "waiting", "paused", "done"]).optional(),
  start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD").nullable().optional(), end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD").nullable().optional(),
  client: z.string().max(120).nullable().optional().describe("client or partner"),
  aim: z.string().max(600).nullable().optional().describe("the project's goal, in a sentence"),
  summary: z.string().max(1500).nullable().optional().describe("short description"),
  key_links: z.array(z.object({ label: z.string().max(80).optional(), url: z.string().url().max(500) })).max(20).optional(),
  info_fields: z.array(z.enum(["status", "client", "hours", "money", "progress"])).max(5).optional().describe("which small fields the project's info bar shows (money is never shown for Google work)"),
  icon: z.string().max(40).nullable().optional().describe("the project's icon on the Work map, a key: ticket, signal, mapsect, merge, enter, citygrid, browser, parcel, layers, briefcase, flag, chart, doc, code, people, globe, gear, star, box, pen (null: the default icon)"),
  width: z.union([z.string().max(40), z.number().int().min(160).max(1200)]).nullable().optional().describe("V2.9.3: the card's width in the trees (Work, Admin › Projects, Admin › Everything): wider, narrower (a bit / much), normal, or a width in px (160-1200); null or normal goes back to the normal width"),
  colour: z.string().max(40).nullable().optional().describe("V2.9.2: the project's colour in the trees and the Work timeline: a colour name (orange, terracotta, gold …), #RRGGBB, or darker / lighter (one step from its colour now); null or \"automatic\" goes back to its automatic shade of the goal's colour"),
};
// The Work map's icon keys (work/icons.js draws them; an uploaded image is set on the page).
const WORK_ICON_KEYS = ["ticket", "signal", "mapsect", "merge", "enter", "citygrid", "browser", "parcel", "layers", "briefcase", "flag", "chart", "doc", "code", "people", "globe", "gear", "star", "box", "pen", "ardform"];
const GOAL_MAP_FIELDS = {
  width: z.union([z.string().max(40), z.number().int().min(160).max(1200)]).nullable().optional().describe("V2.9.3: the card's width in the trees (Work, Admin › Projects, Admin › Everything): wider, narrower (a bit / much), normal, or a width in px (160-1200); null or normal goes back to the normal width"),
  icon: z.string().max(40).nullable().optional().describe("the goal's badge on the Work map: an icon key (as for projects, or ardform), null for an automatic monogram"),
  colour: z.string().max(40).nullable().optional().describe("the goal's colour in the trees (Work, Admin, Everything); its projects take shades close to it. A colour name (orange, terracotta, gold …), #RRGGBB, or darker / lighter (one step from its colour now); null or \"automatic\" goes back to its automatic shade of the pillar's colour"),
};
// V2.9.2: a colour said in words, for a goal or a project, against its colour now (stored, else its computed shade).
// deno-lint-ignore no-explicit-any
async function colourFor(kind: "goal" | "project", id: string | null, spec: any): Promise<{ hex?: string | null; said?: string; error?: string }> {
  // deno-lint-ignore no-explicit-any
  const W: any = (globalThis as any).PPWork;
  if (spec === null || spec === "") return { hex: null, said: "the automatic shade" };
  let current: string | null = null;
  if (id && /^(much\s+|a bit\s+|slightly\s+|a little\s+)?(a\s+)?(darker|deeper|lighter|paler|brighter)/i.test(String(spec).trim())) {
    // deno-lint-ignore no-explicit-any
    const rows = async (q: any) => { const r = await q; return r.error ? [] : (r.data || []); };
    const [goals, projects] = await Promise.all([rows(db.from("goals").select("id,title,category,pillar,side,colour,created_at,archived_at").eq("user_id", OWNER)), rows(db.from("projects").select("id,title,goal_id,categories,pillar,side,colour,created_at,archived_at").eq("user_id", OWNER).is("archived_at", null))]);
    current = W.colourOf({ goals, projects, actions: [] }, kind, id);
  }
  return W.resolveColour(spec, current);
}
// Clean the template fields of a project before they are written. Returns the patch and notes for the caller.
// deno-lint-ignore no-explicit-any
function projectPatch(a: any, side: string | null): { p: Record<string, unknown>; notes: string[] } {
  const p: Record<string, unknown> = {}, notes: string[] = [];
  if (a.colour !== undefined) { if (a._colour) { if (a._colour.error) notes.push(a._colour.error); else p.colour = a._colour.hex; } else { const r = (globalThis as any).PPWork.resolveColour(a.colour, null); if (r.error) notes.push(r.error); else p.colour = r.hex; } }
  for (const k of ["side", "status", "start_date", "end_date", "client", "aim", "summary", "key_links", "info_fields"]) if (a[k] !== undefined) p[k] = a[k];
  if (a.width !== undefined) { const r = (globalThis as any).PPWork.resolveWidth(a.width, a._curWidth ?? null, "project"); if (r.error) notes.push(r.error); else p.card_width = r.width; }   // V2.9.3
  if (a.icon !== undefined) { if (a.icon === null || a.icon === "") p.map_icon = null; else if (WORK_ICON_KEYS.includes(a.icon)) p.map_icon = a.icon; else notes.push("unknown icon \"" + a.icon + "\"; keys: " + WORK_ICON_KEYS.join(", ")); }
  const s = p.side !== undefined ? p.side : side;
  if (Array.isArray(p.info_fields) && s === "google" && (p.info_fields as string[]).includes("money")) { p.info_fields = (p.info_fields as string[]).filter((x) => x !== "money"); notes.push("money is not shown for Google work, so it was left out of the info bar"); }
  if (s === "google" && (a.client || a.aim || a.summary) && /\b(confidential|internal only|do not share)\b/i.test([a.client, a.aim, a.summary].join(" "))) notes.push("reminder: keep internal Google content out of the planner");
  return { p, notes };
}

// ---- Pillars (Planner V2): goals, projects, tasks, events and notes carry a pillar link next to the old area text.
// The create and edit tools below accept pillar and second_pillars; an old area name still works and the link
// follows it. The tool itself is unchanged: the link is written after it has saved.
// deno-lint-ignore no-explicit-any
const PPPillars: any = (globalThis as any).PPPillars;
const PILLAR_TOOLS: Record<string, string> = { create_goal: "goals", edit_goal: "goals", create_project: "projects", edit_project: "projects", create_action: "actions", edit_action: "actions",
  create_event: "events", edit_event: "events", save_note: "journal", edit_note: "journal", create_item: "item", edit_item: "item" };
const PILLAR_FIELDS = {
  pillar: z.string().max(20).optional().describe("health, money, time, work, people, spirit or admin (planner works too, as does an old area name)"),
  second_pillars: z.array(z.string().max(20)).max(5).optional().describe("other pillars this also feeds"),
};
// deno-lint-ignore no-explicit-any
function pillarWrap(name: string, inner: (args: any, ctx: any) => any, needArea = false) {
  // deno-lint-ignore no-explicit-any
  return async (args: any, ctx: any) => {
    const P = PPPillars; let pillar: string | undefined, seconds: string[] | undefined, table = PILLAR_TOOLS[name];
    // deno-lint-ignore no-explicit-any
    const extra: Record<string, any> = {};
    if (args && typeof args === "object") {
      if (args.pillar !== undefined && args.pillar !== null) { pillar = P.parse(args.pillar); if (!pillar) return fail("unknown pillar \"" + args.pillar + "\"; use health, money, time, work, people, spirit or admin"); }
      if (Array.isArray(args.second_pillars)) { seconds = args.second_pillars.map((x: string) => P.parse(x)); if ((seconds as (string | null)[]).some((x) => !x)) return fail("unknown pillar in second_pillars; use health, money, time, work, people, spirit or planner"); }
      args = { ...args }; delete args.pillar; delete args.second_pillars;
      if (table === "projects") { for (const k of Object.keys(PROJECT_EXTRA)) if (args[k] !== undefined) { extra[k] = args[k]; delete args[k]; } }
      const area = typeof args.area === "string" ? args.area : Array.isArray(args.areas) && args.areas.length ? args.areas[0] : undefined;
      if (pillar === undefined && area) pillar = P.fromArea(area) || undefined;                                   // the link follows the area
      else if (pillar && area === undefined && /^create_/.test(name)) args.area = P.areaFor(pillar);              // and a new row keeps an area text too
      if (needArea && args.area === undefined) return fail("give a pillar (health, money, time, work, people, spirit, admin) or an area");
    }
    // an edit that only changes the pillar link: nothing for the tool itself to do
    const hasExtra = Object.keys(extra).length > 0;
    const onlyLink = /^edit_/.test(name) && (pillar !== undefined || seconds !== undefined || hasExtra) && args && Object.keys(args).filter((k) => k !== "id" && args[k] !== undefined).length === 0;
    const res = onlyLink ? ok({ ok: true, id: args.id }) : await inner(args, ctx);
    if (pillar === undefined && seconds === undefined && !hasExtra) return res;
    // deno-lint-ignore no-explicit-any
    let out: any; try { out = JSON.parse(res.content[0].text); } catch { return res; }
    if (!out || out.error) return res;
    const id = out.id || (out.item && out.item.id) || (out.note && out.note.id) || (args && args.id);
    if (!id) return res;
    if (table === "item") { if (out.item && out.item.kind) table = out.item.kind === "event" ? "events" : "actions"; else { const f = await itemFind(String(id)); if (!f) return onlyLink ? fail("no item with that id") : res; table = f.table; } }
    const p: Record<string, unknown> = {}; if (pillar !== undefined) p.pillar = pillar; if (seconds !== undefined) p.second_pillars = Array.from(new Set(seconds.filter((x) => x !== pillar)));
    if (hasExtra && extra.width !== undefined) { const cw = await db.from("projects").select("card_width").eq("id", id).maybeSingle(); extra._curWidth = cw.data ? cw.data.card_width : null; }   // V2.9.3: wider / narrower from its width now
    if (hasExtra) { const cur = (await db.from("projects").select("side,goal_id").eq("id", id).maybeSingle()).data || {}; const gl = cur.goal_id ? (await db.from("goals").select("side").eq("id", cur.goal_id).maybeSingle()).data : null; const pp = projectPatch(extra, cur.side || (gl && gl.side) || null); Object.assign(p, pp.p); if (pp.notes.length) out.notes = pp.notes; if (p.side && pillar === undefined) p.pillar = "work"; }
    const up = await db.from(table).update(p).eq("id", id).eq("user_id", OWNER).select("id");
    if (onlyLink && !up.error && !(up.data || []).length) return fail("nothing found with that id");
    if (up.error) out.pillar_note = "saved, but the pillar link or project fields were not written: " + up.error.message; else { if (p.pillar !== undefined) out.pillar = p.pillar; if (seconds !== undefined) out.second_pillars = p.second_pillars; if (hasExtra) out.project_fields = Object.keys(extra); }
    return ok(out);
  };
}
const READ_ONLY_NAME = /^(get_|list_|search_|explain_|connector_info|mail_search|mail_get|mail_folders|map_knowledge|memory_read|memory_overview)/;
// deno-lint-ignore no-explicit-any
function tool(name: string, def: any, audience?: Audience) {
  const who = audience || (AGENT_READABLE.has(name) ? "both" : "owner");
  if (PILLAR_TOOLS[name] && def.handler && def.inputSchema && typeof def.inputSchema.extend === "function") {
    // a required area becomes optional: a pillar alone is enough, and the wrapper refuses a call with neither
    const shape = def.inputSchema.shape || {}, needArea = !!shape.area && typeof shape.area.isOptional === "function" && !shape.area.isOptional();
    const fields = PILLAR_TOOLS[name] === "projects" ? { ...PILLAR_FIELDS, ...PROJECT_EXTRA } : PILLAR_FIELDS;
    def = { ...def, inputSchema: def.inputSchema.extend(needArea ? { ...fields, area: shape.area.optional() } : fields), handler: pillarWrap(name, def.handler, needArea) };
  }
  const inner = def.handler;
  // deno-lint-ignore no-explicit-any
  if (inner) def = { ...def, handler: (args: any, ctx: any) => {
    if (args && typeof args === "object") {
      for (const k of ["area"]) if (k in args) args[k] = normArea(args[k]);
      for (const k of ["areas", "secondaryAreas", "secondary_areas"]) if (Array.isArray(args[k])) args[k] = Array.from(new Set(args[k].map(normArea)));
    }
    // V2.9.9: a write drops the score cache, so the next score, get_character or voice answer is worked out afresh
    if (!READ_ONLY_NAME.test(name)) { const r = inner(args, ctx); return Promise.resolve(r).finally(() => { try { (globalThis as any).PPScores?.invalidate(); } catch { /* fine */ } }); }
    return inner(args, ctx);
  } };
  ALL_DEFS[name] = def;
  if (who !== "agent") {
    if (FOLD.has(name)) LEGACY[name] = def;
    else { if (!OWNER_TOOLS.includes(name)) OWNER_TOOLS.push(name); mcp.tool(name, def); }
  }
  if (who !== "owner") mcpAgent.tool(name, def);
}

// ============================ READ TOOLS ====================================

// ---- V2.9.1: Home's three answers (PPHomeBrief, _shared/home.js; the Home page builds them with the same code) ----
// deno-lint-ignore no-explicit-any
const PPHomeBrief: any = (globalThis as any).PPHomeBrief;
// deno-lint-ignore no-explicit-any
async function homeBrief(c: { date: string; evs: any[]; due: any[]; overdue: any[]; main: any; health: any; sync: any[] }): Promise<any> {
  const B = PPHomeBrief, today = c.date, now = berlinNow(new Date()), P = PPPillars;
  // deno-lint-ignore no-explicit-any
  const rows = async (q: any) => { try { const r = await q; return r.error ? [] : (r.data || []); } catch { return []; } };
  const mon = B.monday(today), from = B.addDays(mon, -7 * B.WEEKS), yday = B.addDays(today, -1) + "T00:00:00";
  const [sRaw, tRaw, spend, moments, pillars, props, mail, summaries, newExp, newTrips, newArtists, hs, stats, waitingTasks, pset] = await Promise.all([
    spiritRaw(60).catch(() => null), timeRaw().catch(() => null),
    rows(owned("fin_transactions").select("date,amount,kind,internal,archived_at").is("archived_at", null).gte("date", from).limit(5000)),
    rows(owned("person_moments").select("date,person_id,is_contact,kind,archived_at").is("archived_at", null).gte("date", from).limit(5000)),
    pillarRows().catch(() => PPPillars.LIST),
    rows(owned("agent_proposals").select("id,status").eq("status", "pending")),
    rows(owned("comm_accounts").select("id,provider,address,label,status,last_error,last_ok_at,last_failed_at,archived_at").is("archived_at", null)),
    rows(owned("day_summaries").select("date,cards,archived_at").is("archived_at", null).eq("date", today)),
    // V2.9.2: since yesterday goes by the date a thing happened, not the date its record was saved
    rows(owned("experiences").select("id,title,date,status,created_at,archived_at").is("archived_at", null).gte("date", B.addDays(today, -1)).lte("date", today)),
    rows(owned("milestones").select("id,title,kind,date,created_at,archived_at").is("archived_at", null).gte("date", B.addDays(today, -1)).lte("date", today)),
    rows(owned("music_artists").select("name,first_played_at").gte("first_played_at", yday).limit(5)),
    healthScoreNow().catch(() => null),
    pillarStatsNow().catch(() => ({})),
    // V2.9.8: tasks waiting on someone, and after how many days they count
    rows(owned("actions").select("id,title,done,status,waiting_on,waiting_since,status_changed_at,archived_at").eq("status", "waiting").eq("done", false).is("archived_at", null)),
    rows(owned("planner_settings").select("waiting_days").limit(1)),
  ]);
  // 1. how am I
  let mood = null, curveWord = null;
  try { if (sRaw) { mood = PPSpirit.moods(sRaw)[today] || null; const st = PPSpirit.stat(sRaw, today); curveWord = st.curve ? st.curve.word : null; } } catch { /* not in yet */ }
  let score = null; try { score = hs && hs.result ? PPHealthScore.out(hs.result) : null; } catch { score = null; }
  const how = B.howAmI({ health: c.health, mood, curveWord, score });
  // 2. what needs me
  const occs = [
    ...c.evs.map((e) => ({ id: e.id, title: e.title, kind: "event", time: e.all_day ? null : hhmm(e.time_of_day), minutes: e.duration_minutes || null, allDay: !!e.all_day, pillar: P.of(e), done: false, table: "events" })),
    ...c.due.map((a) => ({ id: a.id, title: a.title, kind: ccKind(a, "actions"), time: a.all_day ? null : hhmm(a.time_of_day), minutes: a.duration_minutes || null, allDay: !!a.all_day, pillar: P.of(a), done: a.recurrence ? (a.recurrence_done || []).includes(today) : !!a.done, repeats: !!a.recurrence, table: "actions" })),
  ];
  const ts = tRaw ? PPTime.settings(tRaw.settings) : null, wd = new Date(today + "T12:00:00Z").getUTCDay() || 7;
  const work = ts && ts.workSet && ts.workDays.includes(wd) ? { start: PPTime.hhmm(ts.workStart), end: PPTime.hhmm(ts.workEnd) } : null;
  // deno-lint-ignore no-explicit-any
  const waiting: any[] = [];
  if (props.length) waiting.push(props.length + (props.length === 1 ? " suggestion to approve" : " suggestions to approve"));
  // deno-lint-ignore no-explicit-any
  // V2.9.8: tasks waiting on someone longer than the days set in Settings
  // deno-lint-ignore no-explicit-any
  B.waitingOver(waitingTasks as any[], today, ((pset as any[])[0] || {}).waiting_days).forEach((w: any) => waiting.push(w));
  // V2.9.8: only a current failure (newer than the last successful read), with its date
  const badMail = (mail as any[]).filter((m) => B.mailFailing(m));
  // V2.9.2: each failing mail account by name, with where it is fixed (Communication)
  // deno-lint-ignore no-explicit-any
  (badMail as any[]).forEach((m) => waiting.push({ text: "the mail account " + (m.label || m.address || m.provider || "without a name") + " could not be read" + (m.last_failed_at ? " on " + new Date(m.last_failed_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Europe/Berlin" }) : ""), go: "comm", label: "Fix in Communication" }));
  const syncLine = B.syncProblem(c.sync);
  // deno-lint-ignore no-explicit-any
  (c.sync || []).forEach((s: any) => { if (B.failing(s) && !B.manual(s.service) && !/^(garmin|spotify)$/.test(s.service) && !/bank|fin|gocardless|enable/i.test(s.service)) waiting.push("the " + s.service + " sync failed"); });
  const needs = B.needsMe({ today, nowMin: today === now.today ? now.nowMin : null, occs, overdue: c.overdue.map((a) => ({ id: a.id, title: a.title, date: a.date, priority: a.priority, pillar: P.of(a) })), work, waiting, main: c.main ? { id: c.main.id, title: c.main.title } : null });
  // 3. the week by pillar
  const week = B.week({ today, pillars, stats, raw: { workouts: tRaw ? tRaw.workouts : [], spend, moments, experiences: sRaw ? sRaw.experiences : [], actions: tRaw ? tRaw.actions : [], projects: tRaw ? tRaw.projects : [], goals: tRaw ? tRaw.goals : [], T: tRaw }, T: PPTime });
  // since yesterday, at most one line
  const since = B.sinceYesterday([
    // deno-lint-ignore no-explicit-any
    ...(newExp as any[]).filter((e) => e.status !== "planned").map((e) => ({ kind: "experience", text: "a new experience, " + e.title, at: e.date })),
    // deno-lint-ignore no-explicit-any
    ...(newTrips as any[]).filter((m) => /trip|travel/i.test(String(m.kind || ""))).map((m) => ({ kind: "trip", text: "a trip, " + m.title, at: m.date })),
    // deno-lint-ignore no-explicit-any
    ...(newArtists as any[]).map((a) => ({ kind: "music", text: "new music, " + a.name, at: a.first_played_at ? new Date(a.first_played_at).toLocaleDateString("en-CA", { timeZone: "Europe/Berlin" }) : null })),
  ], today);
  const nudge = today === now.today ? B.summaryNudge({ nowMin: now.nowMin, summaries }) : null;
  const brief = { how_am_i: how, needs_me: needs, week, since_yesterday: since, sync_problem: syncLine, summary_nudge: nudge };
  return { ...brief, say: B.say(brief) };
}

// One small call for a spoken or quick check-in ("what's my day?"): times and titles only, no ids
// beyond the main thing, so a voice answer can be read straight from it.
tool("get_today_overview", {
  description:
    "The day at a glance in ONE small call: the main thing, the timed schedule (events, blocks and timed tasks in order), untimed tasks due, how many things are overdue, last night's sleep and the next gym session. Use this first for 'what's my day', morning check-ins and voice conversations; use get_agenda only when you need every detail or ids.",
  inputSchema: z.object({
    date: z.string().optional().describe("YYYY-MM-DD; defaults to today (Berlin)"),
  }),
  handler: async (args: { date?: string }) => {
    const date = args.date || berlinToday();
    const [actionsR, eventsR, sleepR, next, syncR] = await Promise.all([
      owned("actions"), owned("events"), owned("health_daily").eq("date", date).maybeSingle(),
      date === berlinToday() ? hvNextSession().catch(() => null) : Promise.resolve(null),
      owned("sync_status").select("service,reason,fail_streak,last_failed_at,last_ok_at,meta").then((r: any) => r, () => ({ data: [] })),
    ]);
    // V2.8: a sync that failed after its last success is part of the morning overview
    // deno-lint-ignore no-explicit-any
    // V2.9.8: never Garmin or Hevy (read by Claude in the browser now; their automatic syncs are off)
    const syncNotices = (((syncR && syncR.data) || []) as any[]).filter((s) => !PPHomeBrief.manual(s.service) && s.fail_streak > 0 && s.reason && (!s.last_ok_at || s.last_failed_at > s.last_ok_at))
      .map((s) => ({ service: s.service, notice: s.reason, failuresInARow: s.fail_streak }));
    if (actionsR.error) return fail(actionsR.error.message);
    const acts = (actionsR.data || []).filter((a: any) => !a.archived_at && !a.someday);
    const due = acts.filter((a: any) => a.recurrence ? ccDates(a, date, date).length > 0 && !(a.recurrence_done || []).includes(date) : a.date === date && !a.done);
    const evs = eventsR.error ? [] : (eventsR.data || []).filter((e: any) => !e.archived_at && ccDates(e, date, date).length);
    const hhmm = (t: any) => t ? String(t).slice(0, 5) : null;
    const schedule = [
      ...evs.filter((e: any) => e.time_of_day && !e.all_day).map((e: any) => ({ time: hhmm(e.time_of_day), minutes: e.duration_minutes || null, title: e.title, kind: "event" })),
      ...due.filter((a: any) => a.time_of_day && !a.all_day).map((a: any) => ({ time: hhmm(a.time_of_day), minutes: a.duration_minutes || null, title: a.title, kind: ccKind(a, "actions") })),
    ].sort((p, q) => String(p.time).localeCompare(String(q.time)));
    const allDay = evs.filter((e: any) => !e.time_of_day || e.all_day).map((e: any) => e.title);
    const untimed = due.filter((a: any) => !a.time_of_day || a.all_day);
    const overdue = acts.filter((a: any) => a.date && a.date < date && !a.done && !a.recurrence);
    const open = acts.filter((a: any) => !a.done);
    const focused = open.find((a: any) => a.focus_date === date);
    const main = focused || due.filter((a: any) => !a.done).sort((a: any, b: any) => String(a.priority).localeCompare(String(b.priority)))[0] || null;
    const n: any = sleepR && !sleepR.error ? sleepR.data : null;
    const mins = n ? (n.sleep_minutes_corrected != null ? n.sleep_minutes_corrected : n.sleep_minutes) : null;
    const sleep = n && (mins != null || n.bed_time) ? {
      asleep: mins != null ? Math.floor(mins / 60) + "h " + String(mins % 60).padStart(2, "0") + "m" : null,
      bed: hhmm(n.bed_time_corrected || n.bed_time), wake: hhmm(n.wake_time_corrected || n.wake_time), score: n.sleep_score ?? null,
    } : null;
    const nx: any = next;
    // V2.9.1: Home's three answers, in Home's order (how am I, what needs me, the week by pillar), for today only
    // deno-lint-ignore no-explicit-any
    let home: any = null;
    if (date === berlinToday()) { try { home = await homeBrief({ date, evs, due, overdue, main, health: n, sync: (syncR && syncR.data) || [] }); } catch (e) { home = { error: "Home's answers could not be built: " + String((e as Error).message || e).slice(0, 120) }; } }
    const say = [
      schedule.length ? schedule.length + (schedule.length === 1 ? " timed thing" : " timed things") + ", first at " + schedule[0].time : "nothing at a fixed time",
      untimed.length ? untimed.length + (untimed.length === 1 ? " task" : " tasks") + " without a time" : "",
      overdue.length ? overdue.length + " overdue" : "",
    ].filter(Boolean).join(", ") + ".";
    return ok({
      date, weekday: new Date(date + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" }),
      ...(home && !home.error ? { how_am_i: home.how_am_i, needs_me: home.needs_me, week: home.week, since_yesterday: home.since_yesterday, sync_problem: home.sync_problem, summary_nudge: home.summary_nudge, home_say: home.say } : home ? { home_error: home.error } : {}),
      summary: say.charAt(0).toUpperCase() + say.slice(1),
      mainThing: main ? { id: main.id, title: main.title, time: hhmm(main.time_of_day), chosen: !!focused } : null,
      schedule: schedule.slice(0, 15), allDay: allDay.slice(0, 6),
      tasks: untimed.slice(0, 8).map((a: any) => a.title), moreTasks: Math.max(0, untimed.length - 8),
      overdue: { count: overdue.length, oldest: overdue.sort((a: any, b: any) => String(a.date).localeCompare(String(b.date))).slice(0, 3).map((a: any) => a.title) },
      sleep,
      nextGym: nx && nx.date ? { date: nx.date, time: nx.time, routine: nx.routine, trainedToday: nx.trainedToday } : null,
      syncProblems: syncNotices.length ? syncNotices : undefined,
    });
  },
});

tool("get_agenda", {
  description:
    "The user's plan for one day (defaults to today, Berlin). Returns actions due that day, overdue open actions, undated open actions (backlog), the events happening that day, and any notes written that day. Start here to understand what's on the user's plate.",
  inputSchema: z.object({
    date: z.string().optional().describe("YYYY-MM-DD; defaults to today (Berlin). Pass the user's local date if it might differ."),
  }),
  handler: async (args: { date?: string }) => {
    const date = args.date || todayUTC();
    const [actionsR, notesR, eventsR] = await Promise.all([
      owned("actions"),
      owned("journal").eq("date", date).order("created_at"),
      owned("events"),
    ]);
    if (actionsR.error) return fail(actionsR.error.message);
    if (notesR.error) return fail(notesR.error.message);
    // Events are tolerated as missing rather than fatal: the table only exists once
    // migration_events.sql has been run, and an agenda without events is still useful.
    const events = eventsR.error ? [] : (eventsR.data || []).filter((e) => !e.archived_at && ccDates(e, date, date).length);

    const actions = (actionsR.data || []).filter((a) => !a.archived_at);
    const slimAction = (a: any) => ({
      id: a.id, title: a.title, type: a.type, priority: a.priority,
      date: a.date, timeOfDay: a.time_of_day, area: a.category,
      parentType: a.parent_type, parentId: a.parent_id, done: a.done,
      isMilestone: !!a.is_milestone, isDecision: !!a.is_decision,
      kind: ccKind(a, "actions"), recurrence: a.recurrence || null,
    });

    const openActions = actions.filter((a) => !a.done);
    const focused = openActions.find((a) => a.focus_date === date);
    const autoMain = focused ? null : openActions.filter((a) => a.date === date).sort((a, b) => String(a.priority).localeCompare(String(b.priority)))[0];

    return ok({
      date,
      // The one thing the Today page shows large: chosen with set_main_thing, else the top action due that day.
      mainThing: focused || autoMain ? { ...slimAction(focused || autoMain), chosen: !!focused } : null,
      actions: {
        dueToday: actions.filter((a) => !a.someday && (a.recurrence ? ccDates(a, date, date).length > 0 && !(a.recurrence_done || []).includes(date) : a.date === date && !a.done)).map(slimAction),
        overdue: actions.filter((a) => a.date && a.date < date && !a.done && !a.recurrence && !a.someday).map(slimAction),
        backlog: actions.filter((a) => !a.date && !a.done && !a.someday).map(slimAction),
      },
      // Events are things that HAPPEN at a time (a meeting, an appointment, a trip) —
      // they are not tasks and have no done state or priority, so they're reported as
      // their own list rather than folded in among the actions.
      events: events
        .sort((a, b) => String(a.time_of_day || "99:99").localeCompare(String(b.time_of_day || "99:99")))
        .map((e) => ({
          id: e.id, title: e.title, timeOfDay: e.time_of_day, durationMinutes: e.duration_minutes,
          area: e.category, locationAddress: e.location_address || null,
        })),
      notes: (notesR.data || []).map((n) => ({
        id: n.id, title: n.title, text: n.text, areas: n.categories || [],
        priority: n.priority, timeOfDay: n.time_of_day, sentiment: n.sentiment || [],
      })),
    });
  },
});

// ---- Goal scores (0-100). score_mode: manual | sleep | workout | net_zero | tasks (default).
//   sleep    7-day average Garmin sleep score (a corrected night wins)
//   workout  workout days ÷ planned gym days over the last 28 days, capped at 100
//   net_zero V2.9.10: from live net worth, the Money page's own figure (PPFin.model(...).netWorth: every account and
//            investment balance minus every open loan, Bauspar in its loan phase included). At or above zero = 100 (done);
//            below zero = the share of the starting debt that is covered: (debt0 − what is still short) ÷ debt0.
//            debt0 = the debt at the first finance snapshot, stored in score_baseline. Refreshed on every balance push.
//   tasks    done ÷ all tasks under the goal (directly or through its projects)
//   manual   whatever the owner or Claude set
// Refreshed by pg_cron each morning, after a health day or workout is saved, and after a finance snapshot.
const SCORE_MODES = ["manual", "sleep", "workout", "net_zero", "tasks"] as const;
// deno-lint-ignore no-explicit-any
const scoreHist = (h: any, day: string, v: number | null) => { const a = (Array.isArray(h) ? h : []).filter((x: any) => x && x.d !== day); if (v != null) a.push({ d: day, s: Math.round(v * 10) / 10 }); return a.slice(-35); };
async function refreshGoalScores(): Promise<{ updated: number; error?: string }> {
  const g = await db.from("goals").select("*").eq("user_id", OWNER).is("archived_at", null);
  if (g.error) return { updated: 0, error: g.error.message };
  // deno-lint-ignore no-explicit-any
  const goals = (g.data || []).filter((x: any) => x.score_mode !== undefined);
  if (!goals.length) return { updated: 0 };
  const today = berlinToday(), d28 = ccAdd(today, -27), d7 = ccAdd(today, -6);
  // deno-lint-ignore no-explicit-any
  const need = (m: string) => goals.some((x: any) => x.score_mode === m);
  const [days, wks, set, snaps, acts, projs] = await Promise.all([
    need("sleep") ? db.from("health_daily").select("date,sleep_score").eq("user_id", OWNER).is("archived_at", null).gte("date", d7) : Promise.resolve({ data: [] }),
    need("workout") ? db.from("workouts").select("date").eq("user_id", OWNER).is("archived_at", null).gte("date", d28).lte("date", today) : Promise.resolve({ data: [] }),
    need("workout") ? db.from("planner_settings").select("gym_days").eq("user_id", OWNER).maybeSingle() : Promise.resolve({ data: null }),
    need("net_zero") ? db.from("finance_snapshots").select("as_of,snapshot").eq("user_id", OWNER).order("as_of") : Promise.resolve({ data: [] }),
    need("tasks") ? db.from("actions").select("id,done,parent_type,parent_id,recurrence,archived_at").eq("user_id", OWNER).is("archived_at", null) : Promise.resolve({ data: [] }),
    need("tasks") ? db.from("projects").select("id,goal_id").eq("user_id", OWNER).is("archived_at", null) : Promise.resolve({ data: [] }),
  ]);
  // deno-lint-ignore no-explicit-any
  const sl = ((days as any).data || []).map((r: any) => r.sleep_score).filter((v: any) => typeof v === "number");
  const sleep = sl.length ? sl.reduce((a: number, b: number) => a + b, 0) / sl.length : null;
  // deno-lint-ignore no-explicit-any
  const doneDays = new Set(((wks as any).data || []).map((w: any) => String(w.date).slice(0, 10)));
  // deno-lint-ignore no-explicit-any
  const gym: number[] = ((set as any).data && (set as any).data.gym_days && (set as any).data.gym_days.length) ? (set as any).data.gym_days : [1, 3, 5];
  let planned = 0; for (let i = 0; i < 28; i++) { const d = ccAdd(d28, i), w = new Date(d + "T12:00:00Z").getUTCDay() || 7; if (gym.includes(w)) planned++; }
  const workout = planned ? Math.min(100, doneDays.size / planned * 100) : null;
  // deno-lint-ignore no-explicit-any
  const debtOf = (sn: any) => { const L = sn && Array.isArray(sn.loans) ? sn.loans : []; const v = L.map((l: any) => typeof l.balance === "number" ? l.balance : null).filter((x: any) => x != null); return v.length ? v.reduce((a: number, b: number) => a + b, 0) : null; };
  // deno-lint-ignore no-explicit-any
  const S = ((snaps as any).data || []) as any[], first = S.find((x) => debtOf(x.snapshot) != null), last = S.slice().reverse().find((x) => debtOf(x.snapshot) != null);
  // deno-lint-ignore no-explicit-any
  const A = ((acts as any).data || []) as any[], P = ((projs as any).data || []) as any[];
  const finDebt = need("net_zero") ? await finLoanDebt() : null;   // real loan balances, once bank accounts exist
  const finNw = need("net_zero") ? await finNetWorth() : null;      // V2.9.10: the Money page's net worth
  let updated = 0;
  for (const goal of goals) {
    let v: number | null = null, base = goal.score_baseline || null;
    if (goal.score_mode === "sleep") v = sleep;
    else if (goal.score_mode === "workout") v = workout;
    else if (goal.score_mode === "net_zero") {
      const d0 = base && typeof base.debt0 === "number" ? base.debt0 : first ? debtOf(first.snapshot) : null, cur = finDebt != null ? finDebt : last ? debtOf(last.snapshot) : null;
      const cur0 = { debt0: d0, as_of0: base && base.as_of0 || (first && first.as_of), currency: (last && last.snapshot && last.snapshot.currency) || (base && base.currency) || "EUR" };
      const nz = netZeroScore(finNw, d0);
      if (nz) { v = nz.score; base = { ...cur0, basis: "net_worth", debt: cur, as_of: today, cleared: nz.cleared, at_or_above_zero: nz.done }; }
      else if (d0 && cur != null) { v = Math.max(0, Math.min(100, (d0 - cur) / d0 * 100)); base = { ...cur0, basis: "loans", debt: cur, as_of: last && last.as_of, cleared: Math.max(0, d0 - cur), at_or_above_zero: false }; }
    } else if (goal.score_mode === "tasks") {
      // deno-lint-ignore no-explicit-any
      const pids = new Set(P.filter((p: any) => p.goal_id === goal.id).map((p: any) => p.id));
      // deno-lint-ignore no-explicit-any
      const mine = A.filter((a: any) => !a.recurrence && ((a.parent_type === "goal" && a.parent_id === goal.id) || (a.parent_type === "project" && pids.has(a.parent_id))));
      v = mine.length ? mine.filter((a: any) => a.done).length / mine.length * 100 : null;
    } else continue;   // manual: left as it is
    const patch: Record<string, unknown> = { score: v == null ? null : Math.round(v * 10) / 10, score_history: scoreHist(goal.score_history, today, v), score_updated_at: new Date().toISOString() };
    if (goal.score_mode === "net_zero") patch.score_baseline = base;
    const u = await db.from("goals").update(patch).eq("id", goal.id).eq("user_id", OWNER);
    if (!u.error) updated++;
  }
  return { updated };
}
const scoreOut = (g: any) => ({ score: g.score ?? null, scoreMode: g.score_mode || "tasks", scoreHistory: (g.score_history || []).slice(-28), netZero: g.score_mode === "net_zero" && g.score_baseline ? { cleared: g.score_baseline.cleared, of: g.score_baseline.debt0, currency: g.score_baseline.currency || "EUR", basis: g.score_baseline.basis || "loans", done: !!g.score_baseline.at_or_above_zero } : undefined });
/* V2.9.10: Net 0 from net worth. nw = the Money page's net worth (null = no accounts read), d0 = the starting debt.
   At or above zero: 100, done. Below: the share of d0 that is covered, 0 when even more is short than d0. */
// V2.9.10: the Net 0 goals as get_character and voice give them (the stored score, refreshed on every balance push)
async function netZeroGoals(): Promise<{ id: string; title: string; score: number | null; done: boolean }[]> {
  const r = await db.from("goals").select("id,title,score,score_baseline").eq("user_id", OWNER).eq("score_mode", "net_zero").is("archived_at", null);
  // deno-lint-ignore no-explicit-any
  return r.error ? [] : (r.data || []).map((g: any) => ({ id: g.id, title: g.title, score: g.score == null ? null : Number(g.score), done: !!(g.score_baseline && g.score_baseline.at_or_above_zero) }));
}
function netZeroScore(nw: number | null, d0: number | null): { score: number; cleared: number | null; done: boolean } | null {
  if (nw == null || !isFinite(nw)) return null;
  if (nw >= 0) return { score: 100, cleared: d0 && d0 > 0 ? d0 : null, done: true };
  if (!d0 || d0 <= 0) return { score: 0, cleared: 0, done: false };
  const covered = Math.max(0, d0 + nw);
  return { score: Math.max(0, Math.min(100, covered / d0 * 100)), cleared: Math.round(covered * 100) / 100, done: false };
}

tool("list_goals", {
  description: "List the user's goals. Optionally filter by area (category). Archived goals are left out unless include_archived is true.",
  inputSchema: z.object({
    area: z.enum(AREA_INPUT).optional().describe("only goals in this area"),
    include_archived: z.boolean().optional().describe("V2.9.6: also list archived goals (each then carries archivedAt)"),
  }),
  handler: async (args: { area?: string; include_archived?: boolean }) => {
    // V2.9.6: an archived goal stays archived (it used to come back in this list, so archiving seemed not to stick)
    let q = owned("goals").order("position");
    if (!args.include_archived) q = q.is("archived_at", null);
    if (args.area) q = q.eq("category", args.area);
    const { data, error } = await q;
    if (error) return fail(error.message);
    return ok((data || []).map((g) => ({
      id: g.id, title: g.title, priority: g.priority, area: g.category,
      due: g.due, ongoing: g.ongoing, secondaryAreas: g.secondary_categories || [],
      milestones: g.milestones || [], ...scoreOut(g), ...(g.archived_at ? { archivedAt: g.archived_at } : {}),
    })));
  },
});

tool("list_projects", {
  description: "List the user's projects. Optionally filter by parent goal id.",
  inputSchema: z.object({
    goalId: z.string().optional().describe("only projects under this goal"),
    includeDone: z.boolean().optional().describe("include finished projects (default false)"),
  }),
  handler: async (args: { goalId?: string; includeDone?: boolean }) => {
    let q = owned("projects").order("position");
    if (args.goalId) q = q.eq("goal_id", args.goalId);
    if (!args.includeDone) q = q.eq("done", false);
    const { data, error } = await q;
    if (error) return fail(error.message);
    return ok((data || []).map((p) => ({
      id: p.id, title: p.title, goalId: p.goal_id, priority: p.priority,
      due: p.due, hours: Number(p.hours), done: p.done, areas: p.categories || [],
    })));
  },
});

tool("list_actions", {
  description: "List the user's actions (tasks), most recent first. Filter by done state and/or date range.",
  inputSchema: z.object({
    done: z.boolean().optional().describe("filter by completion state; omit for both"),
    from: z.string().optional().describe("YYYY-MM-DD inclusive lower bound on the action's date"),
    to: z.string().optional().describe("YYYY-MM-DD inclusive upper bound on the action's date"),
    area: z.enum(AREA_INPUT).optional().describe(AREA_GUIDE),
    limit: z.number().optional().describe("max rows (default 100)"),
    includeArchived: z.boolean().optional().describe("also return archived actions (default false)"),
  }),
  handler: async (args: { done?: boolean; from?: string; to?: string; area?: string; limit?: number; includeArchived?: boolean }) => {
    let q = owned("actions").order("date", { ascending: false, nullsFirst: false });
    if (args.done !== undefined) q = q.eq("done", args.done);
    if (args.from) q = q.gte("date", args.from);
    if (args.to) q = q.lte("date", args.to);
    if (args.area) q = q.eq("category", args.area);
    q = q.limit(args.limit && args.limit > 0 ? args.limit : 100);
    const { data, error } = await q;
    if (error) return fail(error.message);
    return ok((data || []).filter((a) => args.includeArchived || !a.archived_at).map((a) => ({
      id: a.id, title: a.title, type: a.type, priority: a.priority, date: a.date,
      timeOfDay: a.time_of_day, durationMinutes: a.duration_minutes, area: a.category,
      secondaryAreas: a.secondary_categories || [],
      parentType: a.parent_type, parentId: a.parent_id, done: a.done,
      isMilestone: !!a.is_milestone, focusDate: a.focus_date || null,
      // An action flagged as a decision is a fork the user hasn't settled, not a task
      // they're about to do — call get_decision on it to see the scenarios and scores.
      isDecision: !!a.is_decision,
      // [{id, requiresDone}] — a hard prerequisite (requiresDone) blocks this action
      // until the other one is done; a plain link is only an ordering hint.
      dependencies: a.dependencies || [],
      notes: a.notes_md || "",
      locationAddress: a.location_address || null, lat: a.location_lat, lng: a.location_lng,
      // null = the user made it; otherwise the agent's name, or "claude" for Cowork.
      source: a.source || null, externalId: a.external_id || null,
    })));
  },
});

tool("list_notes", {
  description: "List the user's notes (journal entries), newest first. Optionally filter by date range or a text search.",
  inputSchema: z.object({
    from: z.string().optional().describe("YYYY-MM-DD inclusive lower bound"),
    to: z.string().optional().describe("YYYY-MM-DD inclusive upper bound"),
    query: z.string().optional().describe("case-insensitive substring match on the note text"),
    limit: z.number().optional().describe("max rows (default 50)"),
  }),
  handler: async (args: { from?: string; to?: string; query?: string; limit?: number }) => {
    let q = owned("journal").order("date", { ascending: false }).order("created_at", { ascending: false });
    if (args.from) q = q.gte("date", args.from);
    if (args.to) q = q.lte("date", args.to);
    if (args.query) q = q.ilike("text", "%" + args.query + "%");
    q = q.limit(args.limit && args.limit > 0 ? args.limit : 50);
    const { data, error } = await q;
    if (error) return fail(error.message);
    return ok((data || []).map((n) => ({
      id: n.id, date: n.date, title: n.title, text: n.text, areas: n.categories || [],
      noteType: n.note_type || "reflection",
      priority: n.priority, timeOfDay: n.time_of_day, sentiment: n.sentiment || [],
      linkedObjects: n.linked_objects || [], recordingId: n.recording_id || null, createdAt: n.created_at || null,
      source: n.source || null, externalId: n.external_id || null,
    })));
  },
});

tool("list_people", {
  description: "List people in the user's network, with their full profile fields. Optionally filter by relationship or a name search.",
  inputSchema: z.object({
    relationship: z.enum(RELATIONSHIPS).optional(),
    query: z.string().optional().describe("case-insensitive substring match on the person's name"),
    limit: z.number().optional().describe("max rows (default 100)"),
  }),
  handler: async (args: { relationship?: string; query?: string; limit?: number }) => {
    let q = owned("people").is("archived_at", null).order("position");
    if (args.relationship) q = q.eq("relationship", args.relationship);
    if (args.query) q = q.ilike("name", "%" + args.query + "%");
    q = q.limit(args.limit && args.limit > 0 ? args.limit : 100);
    const { data, error } = await q;
    if (error) return fail(error.message);
    return ok((data || []).map((p) => ({
      id: p.id, name: p.name, relationship: p.relationship, contact: p.contact, notes: p.notes,
      socialGroup: p.social_group, location: p.location, personalityType: p.personality_type,
      relationshipStatus: p.relationship_status, verified: !!p.verified,
      likeScore: p.like_score, contactScore: p.contact_score, yearMet: p.year_met,
      relatedPeople: p.related_people, planets: p.planets, homeLat: p.home_lat, homeLng: p.home_lng,
      circle: p.circle, quality: p.quality, energy: p.energy, lastContactAt: p.last_contact_at,
      lastContactKind: p.last_contact_kind, rhythmDays: p.rhythm_days, inMemory: !!p.in_memory,
    })));
  },
});

tool("get_tracker", {
  description: "The user's self-tracking variables (mood, metrics) and their logged entries over a date range (defaults to the last 14 days).",
  inputSchema: z.object({
    from: z.string().optional().describe("YYYY-MM-DD inclusive lower bound (default: 14 days ago)"),
    to: z.string().optional().describe("YYYY-MM-DD inclusive upper bound (default: today)"),
  }),
  handler: async (args: { from?: string; to?: string }) => {
    const to = args.to || todayUTC();
    const from = args.from || new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10);
    const [varsR, entriesR] = await Promise.all([
      owned("tracker_variables").order("position"),
      owned("tracker_entries").gte("date", from).lte("date", to).order("date"),
    ]);
    if (varsR.error) return fail(varsR.error.message);
    if (entriesR.error) return fail(entriesR.error.message);
    return ok({
      from, to,
      variables: (varsR.data || []).map((v) => ({
        id: v.id, name: v.name, type: v.type, unit: v.unit, scaleMax: v.scale_max,
      })),
      entries: (entriesR.data || []).map((e) => ({ date: e.date, variableId: e.variable_id, value: e.value })),
    });
  },
});

tool("list_events", {
  description:
    "List the user's events. An event is something that HAPPENS at a time — a meeting, an appointment, a trip — not a task to complete: it has no done state and no priority. Use this (not list_actions) when the user asks what's on their calendar.",
  inputSchema: z.object({
    from: z.string().optional().describe("YYYY-MM-DD inclusive lower bound on the event's date"),
    to: z.string().optional().describe("YYYY-MM-DD inclusive upper bound on the event's date"),
    area: z.enum(AREA_INPUT).optional().describe(AREA_GUIDE),
    limit: z.number().optional().describe("max rows (default 100)"),
  }),
  handler: async (args: { from?: string; to?: string; area?: string; limit?: number }) => {
    let q = owned("events").order("date", { ascending: true, nullsFirst: false });
    if (args.from) q = q.gte("date", args.from);
    if (args.to) q = q.lte("date", args.to);
    if (args.area) q = q.eq("category", args.area);
    q = q.limit(args.limit && args.limit > 0 ? args.limit : 100);
    const { data, error } = await q;
    if (error) return fail(error.message + " (has migration_events.sql been run?)");
    return ok((data || []).map((e) => ({
      id: e.id, title: e.title, date: e.date, timeOfDay: e.time_of_day,
      durationMinutes: e.duration_minutes, area: e.category,
      secondaryAreas: e.secondary_categories || [],
      locationAddress: e.location_address || null,
      linkedPeopleIds: e.linked_people_ids || [], notes: e.notes_md || "",
      source: e.source || null, externalId: e.external_id || null,
    })));
  },
});

tool("list_decisions", {
  description:
    "List the actions the user has flagged as DECISIONS — forks they haven't settled yet, each with a canvas of scenarios (plausible futures) weighed against each other. Returns a summary per decision; call get_decision for one decision's full canvas.",
  inputSchema: z.object({}),
  handler: async () => {
    const [actionsR, scenR] = await Promise.all([
      owned("actions").eq("is_decision", true),
      owned("action_scenarios"),
    ]);
    if (actionsR.error) return fail(actionsR.error.message + " (has migration_action_scenarios.sql been run?)");
    const scenarios = scenR.error ? [] : (scenR.data || []);
    return ok((actionsR.data || []).map((a) => {
      const mine = scenarios.filter((s) => s.action_id === a.id);
      const ranked = scenarioRankMap(mine);
      const leaders = mine.filter((s) => ranked[s.id]?.rank === 1);
      return {
        actionId: a.id, title: a.title, date: a.date, area: a.category, done: a.done,
        scenarioCount: mine.length,
        scoredCount: mine.filter(scenarioIsScored).length,
        // Plural on purpose: identical net scores genuinely tie, and naming one of them
        // "the" leader would overstate how settled the decision is.
        leading: leaders.map((s) => ({ id: s.id, title: s.title, netScore: scenarioNetScore(s) })),
      };
    }));
  },
});

tool("get_decision", {
  description:
    "One decision's full scenario canvas: every scenario with its weighted advantages and disadvantages, its computed net score and rank, and the branching links between them. Weights are 1-5 for HOW MUCH SOMETHING MATTERS, not how likely it is; net score = summed advantages minus summed disadvantages. Scenarios with nothing weighed are reported scored:false and left out of the ranking.",
  inputSchema: z.object({
    actionId: z.string().describe("id of the action flagged as a decision (from the decisions list)"),
  }),
  handler: async (args: { actionId: string }) => {
    const [actionR, scenR] = await Promise.all([
      owned("actions").eq("id", args.actionId).maybeSingle(),
      owned("action_scenarios").eq("action_id", args.actionId).order("position"),
    ]);
    if (actionR.error) return fail(actionR.error.message);
    if (!actionR.data) return fail("no action with id " + args.actionId);
    if (scenR.error) return fail(scenR.error.message + " (has migration_action_scenarios.sql been run?)");
    const list = scenR.data || [];
    const ranked = scenarioRankMap(list);
    const linkedTo: Record<string, string[]> = {};
    list.forEach((s) => (s.links || []).forEach((id: string) => {
      (linkedTo[id] = linkedTo[id] || []).push(s.id);
    }));
    return ok({
      action: {
        id: actionR.data.id, title: actionR.data.title, date: actionR.data.date,
        area: actionR.data.category, isDecision: !!actionR.data.is_decision, done: actionR.data.done,
      },
      scenarios: list.map((s) => ({
        id: s.id, title: s.title, notes: s.notes || "",
        advantages: s.advantages || [], disadvantages: s.disadvantages || [],
        netScore: scenarioNetScore(s), scored: scenarioIsScored(s),
        rank: ranked[s.id]?.rank ?? null, rankOf: ranked[s.id]?.of ?? null,
        // links = branches leading OUT of this scenario; linkedFrom = what leads INTO it.
        // Roots (nothing leading in) are where the tree starts.
        links: s.links || [], linkedFrom: linkedTo[s.id] || [],
      })),
      ranking: list.filter(scenarioIsScored)
        .sort((a, b) => scenarioNetScore(b) - scenarioNetScore(a))
        .map((s) => ({ rank: ranked[s.id].rank, id: s.id, title: s.title, netScore: scenarioNetScore(s) })),
      roots: list.filter((s) => !(linkedTo[s.id] || []).length).map((s) => s.id),
      unscored: list.filter((s) => !scenarioIsScored(s)).map((s) => s.id),
    });
  },
});

tool("list_pois", {
  description: "List the user's saved places (points of interest — the named pins on the Location map). Call this before create_place to check whether somewhere is already saved, and to get ids for edit_place.",
  inputSchema: z.object({
    query: z.string().optional().describe("case-insensitive substring match on the place name"),
  }),
  handler: async (args: { query?: string }) => {
    let q = owned("points_of_interest").order("created_at");
    if (args.query) q = q.ilike("name", "%" + args.query + "%");
    const { data, error } = await q;
    if (error) return fail(error.message);
    return ok((data || []).map((p) => ({
      id: p.id, name: p.name, lat: p.lat, lng: p.lng,
      notes: p.notes || "", linkedPeopleIds: p.linked_people_ids || [],
    })));
  },
});

const PLACE_CATS = ["home", "work", "sport", "friends", "shopping", "cafe", "restaurant", "bar", "club", "cinema", "park", "shop", "viewpoint", "other"] as const;
/* V2.4: places as a list: saved places, places I like / want to go to, and the places I've been (from the visits). */
tool("list_places", {
  description: "Places: the owner's saved places, the places they like or want to try, and the places they've been (from the location history: stopped at more than once, with visits, first and last visit and total time). Filters: liked, status (liked, want_to_go), category, near (a place or area name, e.g. 'Neukölln'), been (true: only places from the visits). Use it for 'which cafés do I like in Neukölln?'.",
  inputSchema: z.object({
    liked: z.boolean().optional(), status: z.enum(["liked", "want_to_go"]).optional(), category: z.enum(PLACE_CATS).optional(),
    near: z.string().max(120).optional(), been: z.boolean().optional(), limit: z.number().int().min(1).max(200).optional(),
  }),
  // deno-lint-ignore no-explicit-any
  handler: async (a: any) => {
    // deno-lint-ignore no-explicit-any
    let pois = (((await owned("points_of_interest").is("archived_at", null)).data) || []) as any[];
    let center: { lat: number; lng: number } | null = null;
    if (a.near) { const g = await geocode(a.near + (/,/.test(a.near) ? "" : ", Berlin"), 1); if (g.hits && g.hits[0]) center = { lat: g.hits[0].lat, lng: g.hits[0].lng }; else return fail('could not find "' + a.near + '"'); }
    const nearOk = (lat: number, lng: number) => !center || PPPlaces.dist(center.lat, center.lng, lat, lng) <= 2500;
    const out: any[] = [];
    if (!a.been) {
      pois.filter((p) => (a.liked === undefined || !!p.liked === a.liked) && (!a.status || p.status === a.status) && (!a.category || p.category === a.category) && nearOk(p.lat, p.lng))
        .forEach((p) => out.push({ id: p.id, name: p.name, kind: p.status === "want_to_go" ? "want to go" : p.liked ? "liked" : "saved", category: p.category || null, rating: p.rating || null, note: p.notes || null }));
    }
    if (a.been || (a.liked === undefined && !a.status && !a.category)) {
      // deno-lint-ignore no-explicit-any
      const vis = await allStays();   // V2.9.6: imported stays, and live stays where no import covers the time
      const nm = PPPlaces.namesMap(((await owned("location_names")).data) || []);
      PPPlaces.known(vis, pois, nm).filter((k: any) => nearOk(k.lat, k.lng)).forEach((k: any) => out.push({ name: k.name, kind: "been", visits: k.visits, first: k.first, last: k.last, hours: k.hours, liked: k.liked || undefined }));
    }
    return ok({ count: out.length, places: out.slice(0, a.limit || 60) });
  },
});
tool("list_located_items", {
  description:
    "Everything in the planner that carries a location, in one place: saved places, the actions/events that have an address, and the people with a home location. Use this to answer 'what do I have near X' or 'where is everything'.",
  inputSchema: z.object({
    kinds: z.array(z.enum(["place", "action", "event", "person"])).optional()
      .describe("restrict to these kinds; omit for all"),
  }),
  handler: async (args: { kinds?: string[] }) => {
    const want = (k: string) => !args.kinds || !args.kinds.length || args.kinds.indexOf(k) !== -1;
    const [poisR, actionsR, eventsR, peopleR] = await Promise.all([
      want("place") ? owned("points_of_interest") : Promise.resolve({ data: [], error: null } as any),
      want("action") ? owned("actions") : Promise.resolve({ data: [], error: null } as any),
      want("event") ? owned("events") : Promise.resolve({ data: [], error: null } as any),
      want("person") ? owned("people") : Promise.resolve({ data: [], error: null } as any),
    ]);
    // Any one of these tables may predate its migration; a partial map beats a hard failure.
    const rows = (r: any) => (r && !r.error && r.data) ? r.data : [];
    const located: any[] = [];
    rows(poisR).forEach((p: any) => located.push({
      kind: "place", id: p.id, title: p.name, lat: p.lat, lng: p.lng, address: null, notes: p.notes || "",
    }));
    [["action", actionsR], ["event", eventsR]].forEach(([kind, r]: any) => {
      rows(r).forEach((x: any) => {
        if (x.archived_at || (x.location_lat == null && x.location_lng == null && !x.location_address)) return;
        located.push({
          kind, id: x.id, title: x.title, lat: x.location_lat, lng: x.location_lng,
          address: x.location_address || null, date: x.date ?? null, done: x.done ?? null,
        });
      });
    });
    rows(peopleR).forEach((p: any) => {
      if (p.home_lat == null && p.home_lng == null) return;
      located.push({ kind: "person", id: p.id, title: p.name, lat: p.home_lat, lng: p.home_lng, address: p.location || null });
    });
    return ok({ count: located.length, items: located });
  },
});

tool("get_location_history", {
  description:
    "The user's own recorded position over time. kind points (default): GPS pings from the app's live layer, the OwnTracks phone app and the imported Google Maps Timeline, evenly sampled. kind visits: stays (start, end, place name when known). kind trips: trips between stays (start, end, distance, mode such as walk, subway, train, car). Defaults to the last 7 days. For one day's places in plain words use get_day_places.",
  inputSchema: z.object({
    from: z.string().optional().describe("YYYY-MM-DD inclusive lower bound (default: 7 days ago)"),
    to: z.string().optional().describe("YYYY-MM-DD inclusive upper bound (default: today)"),
    maxPoints: z.number().optional().describe("cap on returned points, evenly sampled (default 300, max 2000)"),
    kind: z.enum(["points", "visits", "trips"]).optional().describe("points (default), visits or trips"),
  }),
  handler: async (args: { from?: string; to?: string; maxPoints?: number; kind?: string }) => {
    const to = args.to || todayUTC();
    const from = args.from || new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
    if (args.kind === "visits" || args.kind === "trips") {
      const lo = new Date(PPPlaces.dayStart(from)).toISOString(), hi = new Date(PPPlaces.dayStart(addDays(to, 1))).toISOString();
      const table = args.kind === "visits" ? "location_visits" : "location_trips";
      const r = await owned(table).is("archived_at", null).lt("start_time", hi).gte("end_time", lo).order("start_time").limit(3000);
      if (r.error) return fail(r.error.message + " (has migration 20261218017100_location been run?)");
      const rows = r.data || [];
      if (args.kind === "trips") {
        // deno-lint-ignore no-explicit-any
        return ok({ from, to, kind: "trips", count: rows.length, trips: rows.map((t: any) => { const m = PPPlaces.mode(t.mode); return { date: PPPlaces.date(t.start_time), from: PPPlaces.hm(t.start_time), to: PPPlaces.hm(t.end_time), minutes: Math.round((Date.parse(t.end_time) - Date.parse(t.start_time)) / 60000), mode: m.label, distance_km: t.distance_m == null ? null : Math.round(t.distance_m / 100) / 10 }; }) });
      }
      const [pl, nm] = await Promise.all([owned("points_of_interest").is("archived_at", null), owned("location_names")]);
      // deno-lint-ignore no-explicit-any
      return ok({ from, to, kind: "visits", count: rows.length, visits: rows.map((v: any) => { const n = PPPlaces.name(v.lat, v.lng, pl.data || [], PPPlaces.namesMap(nm.data || [])); return { date: PPPlaces.date(v.start_time), from: PPPlaces.hm(v.start_time), to: PPPlaces.hm(v.end_time), until_date: PPPlaces.date(v.end_time), minutes: Math.round((Date.parse(v.end_time) - Date.parse(v.start_time)) / 60000), place: n.name, liked_place: n.liked || undefined, lat: +(+v.lat).toFixed(3), lng: +(+v.lng).toFixed(3) }; }) });
    }
    const got = await pingsBetween(new Date(PPPlaces.dayStart(from)).toISOString(), new Date(PPPlaces.dayStart(addDays(to, 1))).toISOString());
    if (got.error) return fail(got.error + " (has migration_location.sql been run?)");
    const all = got.rows;
    const cap = Math.max(1, Math.min(2000, args.maxPoints && args.maxPoints > 0 ? args.maxPoints : 300));
    // Evenly sampled rather than truncated: the first 300 of a week's pings is one
    // afternoon, which would read as "this is where they were all week".
    const step = all.length > cap ? all.length / cap : 1;
    const sampled = all.length > cap
      ? Array.from({ length: cap }, (_, i) => all[Math.floor(i * step)])
      : all;
    return ok({
      from, to, totalPoints: all.length, returnedPoints: sampled.length,
      sampled: all.length > cap,
      points: sampled.map((p) => ({
        lat: p.lat, lng: p.lng, recordedAt: p.recorded_at, source: p.source, accuracy: p.accuracy,
      })),
    });
  },
});

/* V2.3: gps_pings in a time range, read in pages of 1,000 (one read stops at 1,000 rows). */
// deno-lint-ignore no-explicit-any
async function pingsBetween(lo: string, hi: string, cap = 60000): Promise<{ rows: any[]; error?: string }> {
  // deno-lint-ignore no-explicit-any
  let out: any[] = [], from = 0;
  for (;;) {
    const r = await owned("gps_pings").select("lat,lng,recorded_at,source,accuracy,last_seen_at").gte("recorded_at", lo).lt("recorded_at", hi).order("recorded_at").range(from, from + 999);
    if (r.error) return { rows: out, error: r.error.message };
    out = out.concat(r.data || []);
    if (!r.data || r.data.length < 1000 || out.length >= cap) return { rows: out };
    from += 1000;
  }
}
/* V2.9.6: the last live fix before a time (the stay that opens a day comes from it; its last_seen_at says how long). */
// deno-lint-ignore no-explicit-any
async function pingBefore(lo: string): Promise<any[]> {
  const r = await owned("gps_pings").select("lat,lng,recorded_at,source,accuracy,last_seen_at").neq("source", "import").lt("recorded_at", lo).order("recorded_at", { ascending: false }).limit(1);
  return r.error ? [] : (r.data || []);
}
/* V2.9.6: every stay in a range as visit rows (PPPlaces.allVisits: imported stays win; live stays fill the rest). */
// deno-lint-ignore no-explicit-any
async function allStays(fromIso?: string): Promise<any[]> {
  // deno-lint-ignore no-explicit-any
  const vis: any[] = [], trp: any[] = []; let from = 0;
  for (;;) { let q = owned("location_visits").is("archived_at", null).select("start_time,end_time,lat,lng,source,semantic_type"); if (fromIso) q = q.gte("end_time", fromIso); const r = await q.order("start_time").range(from, from + 999); if (r.error || !r.data) break; vis.push(...r.data); if (r.data.length < 1000) break; from += 1000; }
  from = 0;
  for (;;) { let q = owned("location_trips").is("archived_at", null).select("start_time,end_time,source"); if (fromIso) q = q.gte("end_time", fromIso); const r = await q.order("start_time").range(from, from + 999); if (r.error || !r.data) break; trp.push(...r.data); if (r.data.length < 1000) break; from += 1000; }
  const lo = fromIso || new Date(Date.now() - 400 * 86400000).toISOString();
  // deno-lint-ignore no-explicit-any
  const live = (await pingsBetween(lo, new Date(Date.now() + 3600000).toISOString())).rows.filter((p: any) => p.source !== "import");
  return PPPlaces.allVisits({ visits: vis, trips: trp, pings: (await pingBefore(lo)).concat(live) });
}
/* V2.3: reverse-geocode spots that have no saved place and no cached name (OpenStreetMap Nominatim, at most `max`
   lookups, one a second, a generic User-Agent; nothing about the owner is sent). Each spot is stored in
   location_names so it is looked up once. Returns the names map. */
// deno-lint-ignore no-explicit-any
async function placeNames(spots: any[], places: any[], max = 6) {
  const r = await owned("location_names"), map = PPPlaces.namesMap(r.data || []);
  const need = PPPlaces.missing(spots, places, map).slice(0, max);
  for (let i = 0; i < need.length; i++) {
    try {
      if (i) await new Promise((z) => setTimeout(z, 1100));
      // V2.9.2 add-on: Overpass by POST (coordinates in the body, never in a URL); Nominatim is no longer asked
      let res: Response | null = null;
      for (const u of ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter", "https://overpass.private.coffee/api/interpreter"]) {
        try { res = await fetch(u, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json", "User-Agent": NOMINATIM_UA }, body: "data=" + encodeURIComponent(PPPlaces.overpassQuery(need[i].lat, need[i].lng)), signal: AbortSignal.timeout(15000) }); } catch { res = null; }
        if (res && res.ok && /json/.test(res.headers.get("content-type") || "")) break; res = null;
      }
      if (!res) continue;
      const row = { ...PPPlaces.fromOverpass(need[i].lat, need[i].lng, await res.json()), user_id: OWNER };
      const up = await db.from("location_names").upsert(row, { onConflict: "user_id,key" });
      if (!up.error) map[row.key] = row;
    } catch { /* a failed lookup leaves "Unknown place" */ }
  }
  return map;
}
/* V2.3: one day's stays and trips, named (the Day timeline's Places lane uses the same PPPlaces.day). */
async function dayPlaces(date: string, lookups = 6) {
  const lo = PPPlaces.dayStart(date) - 12 * 3600000, hi = PPPlaces.dayStart(addDays(date, 1));
  const [vis, trp, pl] = await Promise.all([
    owned("location_visits").is("archived_at", null).lt("start_time", new Date(hi).toISOString()).gte("end_time", new Date(lo).toISOString()).order("start_time"),
    owned("location_trips").is("archived_at", null).lt("start_time", new Date(hi).toISOString()).gte("end_time", new Date(lo).toISOString()).order("start_time"),
    owned("points_of_interest").is("archived_at", null),
  ]);
  if (vis.error) return { error: vis.error.message + " (has migration 20261218017100_location been run?)" };
  // V2.9.6: live points always (they fill what the import does not cover), and the last fix before the window
  const pings = (await pingBefore(new Date(lo).toISOString())).concat((await pingsBetween(new Date(lo).toISOString(), new Date(hi).toISOString())).rows);
  const raw = { visits: vis.data || [], trips: trp.data || [], pings, places: pl.data || [], names: {} };
  const first = PPPlaces.day(date, raw);
  raw.names = await placeNames(first.stays, raw.places, lookups);
  return { day: PPPlaces.day(date, raw) };
}
tool("get_day_places", {
  description: "Where the owner was on one day, in plain words (V2.9.9: Google Timeline first; the phone's points only fill hours the Timeline does not cover; hours with neither are listed under no_location_data, never filled with the last known place): the stays (from–to, place name: a saved place such as Home or Work within 150 m, else the street or area, the city when outside Berlin, else 'Unknown place'; distance from Home) and the trips between them (from–to, mode such as walk, subway, train, bike, car, flight, minutes, km). From the imported Google Timeline, or from the phone's live points (OwnTracks) grouped into stays of 10+ minutes. Read-only. Use it for day reports and 'where was I on Saturday'.",
  inputSchema: z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD").optional().describe("defaults to today (Berlin)") }),
  handler: async (a: { date?: string }) => {
    const d = a.date || berlinToday(), r = await dayPlaces(d);
    if (r.error) return fail(r.error);
    const x = r.day!;
    // deno-lint-ignore no-explicit-any
    const stays = x.stays.map((s: any) => ({ from: s.from, to: s.to, minutes: s.minutes, place: s.name, named_by: s.kind === "place" ? "saved place" : s.kind === "area" ? "map area" : "unknown", km_from_home: s.km_from_home, source: s.source, liked_place: s.liked || undefined }));
    // deno-lint-ignore no-explicit-any
    const trips = x.trips.map((t: any) => ({ from: t.from, to: t.to, minutes: t.minutes, mode: t.modeLabel, km: t.distance_m == null ? null : Math.round(t.distance_m / 100) / 10 }));
    // V2.9.9: the stretches nothing covers are listed as no location data (a stay never stretches over them)
    // deno-lint-ignore no-explicit-any
    const gaps = (x.gaps || []).map((g: any) => ({ from: g.from, to: g.to, minutes: g.minutes }));
    return ok({ date: d, source: x.source === "import" ? "Google Timeline import" : x.source === "live" ? "phone (live points)" : x.source === "import+live" ? "Google Timeline import, then phone (live points)" : null, stays, trips, no_location_data: gaps.length ? gaps : undefined,
      note: stays.length || trips.length ? (gaps.length ? "No location data for " + gaps.map((g: any) => g.from + "–" + g.to).join(", ") + ": nothing is guessed for those hours." : undefined) : "No location data for this day." });
  },
});

tool("geocode_address", {
  description:
    "Turn a written address or place name into coordinates, using the same OpenStreetMap geocoder the app's own address box uses. Use it to confirm somewhere before saving it, or when you need coordinates for a tool that takes them. The create/edit tools geocode on their own, so you rarely need to call this first.",
  inputSchema: z.object({
    address: z.string().describe("e.g. 'Alexanderplatz, Berlin' or a full street address"),
    limit: z.number().optional().describe("how many candidates to return (default 3, max 10)"),
  }),
  handler: async (args: { address: string; limit?: number }) => {
    const limit = Math.max(1, Math.min(10, args.limit && args.limit > 0 ? args.limit : 3));
    const { hits, error } = await geocode(args.address, limit);
    if (error) return fail(error);
    if (!hits.length) return fail('no match for "' + args.address + '"');
    return ok({ query: args.address, matches: hits });
  },
});

tool("get_finance", {
  description: "The finance ledger in short: every account with its latest balance and the date it was read, plus transactions over a date range (defaults to the last 30 days). Amounts are positive for money in, negative for money out. A transaction without a category is in 'To check'.",
  inputSchema: z.object({
    from: z.string().optional().describe("YYYY-MM-DD inclusive lower bound (default: 30 days ago)"),
    to: z.string().optional().describe("YYYY-MM-DD inclusive upper bound (default: today)"),
    includeArchived: z.boolean().optional().describe("include archived accounts (default false)"),
  }),
  handler: async (args: { from?: string; to?: string; includeArchived?: boolean }) => {
    const to = args.to || todayUTC();
    const from = args.from || new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    // The ledger (fin_*) is the one finance model; the legacy finance_accounts / finance_transactions are archived.
    let accQ = owned("fin_accounts").order("position"); if (!args.includeArchived) accQ = accQ.is("archived_at", null);
    const [accR, balR, loanR, txR] = await Promise.all([
      accQ, owned("fin_balances").order("as_of", { ascending: false }).limit(2000), owned("fin_loans"),
      owned("fin_transactions").is("archived_at", null).gte("date", from).lte("date", to).order("date", { ascending: false }).limit(2000),
    ]);
    for (const r of [accR, balR, txR]) if (r.error) return fail(r.error.message + FIN2_HINT);
    // deno-lint-ignore no-explicit-any
    const latest: Record<string, any> = {}; for (const b of balR.data || []) if (!latest[b.account_id]) latest[b.account_id] = b;
    // deno-lint-ignore no-explicit-any
    const loans: Record<string, any> = {}; for (const l of (loanR.error ? [] : loanR.data || [])) loans[l.account_id] = l;
    return ok({
      from, to,
      // deno-lint-ignore no-explicit-any
      accounts: (accR.data || []).map((a: any) => {
        const b = latest[a.id], l = loans[a.id];
        return {
          id: a.id, key: a.key, bank: PPFin.bankName(a.bank), name: a.name, type: a.type, currency: a.currency || "EUR", myShare: Number(a.my_share),
          // V2.1: how the share was set (assumed until the owner confirms it; a fixed amount is capped at the balance)
          share: a.type === "shared" || Number(a.my_share) < 1 ? (a.share_mode === "amount" && a.my_share_amount != null ? "yours: " + Number(a.my_share_amount) + " € (fixed" + (b && Number(b.balance) < Number(a.my_share_amount) ? ", capped at the balance" : "") + ")" : a.share_mode === "percent" ? "yours: " + Math.round(Number(a.my_share) * 100) + " %" : "assumed " + Math.round(Number(a.my_share) * 100) + " %") : undefined,
          mine: (a.type === "shared" || Number(a.my_share) < 1) && b ? (a.share_mode === "amount" && a.my_share_amount != null ? Math.max(0, Math.min(Number(a.my_share_amount), Number(b.balance))) : Math.round(Number(b.balance) * Number(a.my_share) * 100) / 100) : undefined,
          balance: b ? Number(b.balance) : null, asOf: b ? b.as_of : null, archived: !!a.archived_at,
          loan: l ? { lender: l.lender, ratePct: l.rate_pct, monthlyPayment: l.monthly_payment, endDate: l.end_date, originalAmount: l.original_amount } : undefined,
        };
      }),
      // deno-lint-ignore no-explicit-any
      transactions: (txR.data || []).map((t: any) => ({
        id: t.id, accountId: t.account_id, date: t.date, counterparty: t.counterparty || "", purpose: t.purpose || "",
        amount: Number(t.amount), category: t.category, kind: t.kind, internal: !!t.internal, source: t.source,
      })),
    });
  },
});

// ============================ FINANCE BY BANK AND ACCOUNT ============================
// Tables fin_accounts / fin_balances / fin_transactions / fin_rules / fin_settings (see
// _Memory/migration_finance_accounts.sql). The model is PPFin (supabase/functions/_shared/fin.js), shared with
// the Finance page. Data arrives the way health data does: the owner signs in to a bank in the browser, Claude
// reads the pages and pushes what it read. No bank API, no stored login; only the last 4 IBAN characters are kept.
// deno-lint-ignore no-explicit-any
const PPFin = (globalThis as any).PPFin;
const FIN_DAY = /^\d{4}-\d{2}-\d{2}$/;
const FIN2_HINT = " (if the table is missing, the owner needs to run _Memory/migration_finance_accounts.sql)";
const FIN_GUIDE = [
  "The owner signs in to each bank in Chrome and approves 2FA; you only read. Never click anything that moves money, changes settings or places an order.",
  "Berliner Volksbank: the account overview (Girokonto, credit card, Tagesgeld Plus), then each account's transactions, the Union depot (value, gain, Sparplan), the Bauspar contract (balance, phase, rate) and the annuity loan (balance, rate, payment).",
  "Scalable Capital: portfolio value, each holding (name, ISIN, quantity, value) and the cash balance.",
  "DKB: the shared account's balance and transactions.",
  "After reading a bank call push_finance kind 'balances' once with every account you saw, then kind 'transactions' per account. Pushing the same data twice is safe. Never send a full IBAN or card number; ibanLast4 is enough.",
].join(" ");
async function finRaw(months = 12) {
  // deno-lint-ignore no-explicit-any
  const rows = async (q: any) => { const r = await q; if (r.error) throw new Error(r.error.message + FIN2_HINT); return r.data || []; };
  const from = new Date(Date.now() - months * 31 * 86400000).toISOString().slice(0, 10);
  // deno-lint-ignore no-explicit-any
  const opt = async (q: any) => { try { const r = await q; return r.error ? [] : r.data || []; } catch { return []; } };   // V2 tables
  const [accounts, balances, transactions, rules, settings, categories, loans, holdings, imports, actions] = await Promise.all([
    rows(owned("fin_accounts").is("archived_at", null).order("position")), rows(owned("fin_balances").order("as_of")),
    rows(owned("fin_transactions").is("archived_at", null).gte("date", from).order("date", { ascending: false }).limit(5000)),
    rows(owned("fin_rules").is("archived_at", null)), rows(owned("fin_settings")),
    opt(owned("fin_categories").is("archived_at", null).order("position")), opt(owned("fin_loans")), opt(owned("fin_holdings").is("archived_at", null).order("as_of")),
    opt(owned("fin_imports").order("created_at", { ascending: false }).limit(20)), opt(owned("fin_actions").is("archived_at", null)),
  ]);
  return { accounts, balances, transactions, rules, settings: settings[0] || null, categories, loans, holdings, imports, actions };
}
async function finNetWorth(): Promise<number | null> {
  try { const raw = await finRaw(1); if (!raw.accounts.length) return null; const M = PPFin.model(raw, berlinToday()); return typeof M.netWorth === "number" ? M.netWorth : null; } catch { return null; }
}
async function finLoanDebt(): Promise<number | null> {
  try { const raw = await finRaw(1); if (!raw.accounts.length) return null; const M = PPFin.model(raw, berlinToday()); return M.loanDebt; } catch { return null; }
}
// deno-lint-ignore no-explicit-any
function finFind(accounts: any[], bank: string | undefined, ref: string): any {
  const pool = bank ? accounts.filter((a) => a.bank === bank) : accounts, r = String(ref || "").trim(), slug = PPFin.slug(r), l4 = /^[0-9A-Za-z]{4}$/.test(r) ? r.toUpperCase() : null;
  return pool.find((a) => a.id === r || a.key === r || a.key === slug) || pool.find((a) => String(a.name).toLowerCase() === r.toLowerCase()) || pool.find((a) => (a.aliases || []).some((x: string) => PPFin.norm(x) === PPFin.norm(r))) || (l4 && pool.find((a) => a.iban_last4 === l4)) || pool.find((a) => PPFin.norm(a.name).includes(PPFin.norm(r)) && PPFin.norm(r).length >= 4) || null;
}
// ---- V2: every time data comes in is one fin_imports row (what it added, skipped, sent to "To check", what it
// covered and what was missing). If the table is not there yet, the import still works, just without the log.
async function finImport(row: Record<string, unknown>): Promise<string | null> {
  try { const r = await db.from("fin_imports").insert({ user_id: OWNER, created_by: whoAmI() === "voice" ? "voice" : "claude", ...row }).select("id").single(); return r.error ? null : r.data.id; } catch { return null; }
}
async function finImportDone(id: string | null, patch: Record<string, unknown>) {
  if (!id) return; try { await db.from("fin_imports").update(patch).eq("id", id).eq("user_id", OWNER); } catch { /* the log is a record, not a gate */ }
}
// loan terms from a balances push go to fin_loans (only the fields that were read)
// deno-lint-ignore no-explicit-any
async function finLoanTerms(row: any, x: any) {
  const isLoan = row.type === "loan" || (row.type === "building_savings" && (x.phase || (row.details || {}).phase) === "loan");
  if (!isLoan) return;
  const p: Record<string, unknown> = {}; if (typeof x.rate === "number") p.rate_pct = x.rate; if (typeof x.monthlyPayment === "number") p.monthly_payment = x.monthlyPayment; if (typeof x.original === "number") p.original_amount = x.original;
  if (!Object.keys(p).length) return;
  try {
    const had = await db.from("fin_loans").select("account_id").eq("account_id", row.id).limit(1);
    if (had.error) return;
    if (had.data && had.data[0]) await db.from("fin_loans").update({ ...p, updated_at: new Date().toISOString() }).eq("account_id", row.id).eq("user_id", OWNER);
    else await db.from("fin_loans").insert({ user_id: OWNER, account_id: row.id, ...p });
  } catch { /* table missing: the terms are still kept in details */ }
}
// holdings from a balances push go to fin_holdings, one row per holding per date (a re-push of the same date updates)
// deno-lint-ignore no-explicit-any
async function finHoldings(accountId: string, as_of: string, holdings: any[] | undefined, imp: string | null) {
  if (!Array.isArray(holdings) || !holdings.length) return;
  try {
    const had = await db.from("fin_holdings").select("id,isin,name").eq("user_id", OWNER).eq("account_id", accountId).eq("as_of", as_of).is("archived_at", null);
    if (had.error) return;
    for (const h of holdings) {
      const isin = h.isin && /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(String(h.isin).toUpperCase()) ? String(h.isin).toUpperCase() : null;
      // deno-lint-ignore no-explicit-any
      const same = (had.data || []).find((y: any) => isin ? y.isin === isin : String(y.name).toLowerCase() === String(h.name).toLowerCase());
      const row: Record<string, unknown> = { name: PPFin.scrub(h.name).slice(0, 120), isin, quantity: typeof h.quantity === "number" ? h.quantity : null, value: typeof h.value === "number" ? h.value : null, source: "claude" };
      if (imp) row.import_id = imp;
      if (same) await db.from("fin_holdings").update(row).eq("id", same.id).eq("user_id", OWNER);
      else await db.from("fin_holdings").insert({ user_id: OWNER, account_id: accountId, as_of, ...row });
    }
  } catch { /* table missing: holdings are still kept in the reading's details */ }
}
const FIN_BANK = z.string().min(2).max(30).describe("volksbank, scalable, dkb or other");
const FIN_TYPE = z.enum(["checking", "savings", "credit_card", "investment", "building_savings", "loan", "share", "shared"]);
const FIN_ACC = z.object({
  key: z.string().max(40).optional().describe("the account's stable id if you know it (from get_finance), e.g. giro"),
  name: z.string().min(2).max(120), type: FIN_TYPE,
  balance: z.number().describe("the balance shown by the bank. For loans, credit cards and a Bauspar contract in its loan phase: what is owed, as a positive number"),
  currency: z.string().length(3).optional(), ibanLast4: z.string().regex(/^[0-9A-Za-z]{4}$/).optional().describe("the last 4 characters only; never the full IBAN"),
  value: z.number().optional(), gainEur: z.number().optional(), gainPct: z.number().optional(), sparplan: z.number().optional().describe("investments: current value, gain in EUR and %, monthly savings plan"),
  holdings: z.array(z.object({ name: z.string().max(120), isin: z.string().max(12).optional(), quantity: z.number().optional(), value: z.number().optional() })).max(60).optional(),
  rate: z.number().optional(), monthlyPayment: z.number().optional(), monthsLeft: z.number().optional(), original: z.number().optional().describe("loans: yearly rate in %, monthly payment, remaining months, the original amount"),
  phase: z.enum(["saving", "loan"]).optional().describe("Bauspar contract: saving or loan phase"),
});
const FIN_TX = z.object({ date: z.string().regex(FIN_DAY, "use YYYY-MM-DD"), amount: z.number().describe("positive = money in, negative = money out"), counterparty: z.string().max(160).optional(), purpose: z.string().max(400).optional(), category: z.string().max(60).optional() });
tool("push_finance", {
  description: "Push what you read from a bank into the Finance page. kind 'balances': bank, as_of and every account you saw (new accounts are created, known ones matched by key, name or ibanLast4 and updated; each push is kept as a dated reading). kind 'transactions': bank, account and its transactions (the same transaction pushed twice is stored once; categories are applied by rules, the rest goes to 'To check'). kind 'balance': one account's balance, for something the owner tells you (account, amount, date). Read-only work: the owner signs in and approves 2FA, you never click anything that moves money. Call get_finance view 'freshness' first to see what needs reading and the reading guide.",
  inputSchema: z.object({
    kind: z.enum(["balances", "transactions", "balance"]), bank: FIN_BANK.optional(),
    as_of: z.string().regex(FIN_DAY, "use YYYY-MM-DD").optional().describe("balances: the date of the reading (default today, Berlin)"),
    accounts: z.array(FIN_ACC).max(30).optional(),
    account: z.string().max(120).optional().describe("transactions and balance: the account's key or name"),
    transactions: z.array(FIN_TX).max(500).optional(),
    amount: z.number().optional(), date: z.string().regex(FIN_DAY, "use YYYY-MM-DD").optional(),
  }),
  // deno-lint-ignore no-explicit-any
  handler: async (a: any) => {
    const acc = await owned("fin_accounts").is("archived_at", null);
    if (acc.error) return fail(acc.error.message + FIN2_HINT);
    // deno-lint-ignore no-explicit-any
    const accounts: any[] = acc.data || [], today = berlinToday();
    // deno-lint-ignore no-explicit-any
    const reading = async (id: string, as_of: string, balance: number, details: Record<string, unknown>, source = "claude", import_id: string | null = null): Promise<any> => {
      const had = await db.from("fin_balances").select("id").eq("user_id", OWNER).eq("account_id", id).eq("as_of", as_of).limit(1);
      if (had.error) return had.error;
      const row: Record<string, unknown> = { balance, details, source }; if (import_id) row.import_id = import_id;
      const w = had.data && had.data[0] ? await db.from("fin_balances").update(row).eq("id", had.data[0].id).eq("user_id", OWNER) : await db.from("fin_balances").insert({ user_id: OWNER, account_id: id, as_of, ...row });
      return w.error || null;
    };
    if (a.kind === "balances") {
      if (!a.bank || !a.accounts || !a.accounts.length) return fail("balances needs bank and accounts");
      const as_of = a.as_of || today, out: unknown[] = [], seenIds: string[] = [];
      if (as_of > today) return fail("as_of is in the future");
      const imp = await finImport({ source: "push_finance", kind: "balances", bank: a.bank, as_of });
      for (const x of a.accounts) {
        const det: Record<string, unknown> = {}; for (const k of ["value", "gainEur", "gainPct", "holdings"]) if (x[k] !== undefined) det[k] = x[k];
        const keep: Record<string, unknown> = {}; for (const k of ["sparplan", "rate", "monthlyPayment", "monthsLeft", "original", "phase"]) if (x[k] !== undefined) keep[k] = x[k];
        let row = finFind(accounts, a.bank, x.key || x.name) || (x.ibanLast4 && finFind(accounts, a.bank, x.ibanLast4)), created = false;
        if (!row) {
          const ins = await db.from("fin_accounts").insert({ user_id: OWNER, bank: a.bank, key: PPFin.slug(x.key || x.name), name: PPFin.scrub(x.name), type: x.type, currency: x.currency || "EUR", iban_last4: x.ibanLast4 ? x.ibanLast4.toUpperCase() : null, my_share: x.type === "shared" ? 0.5 : 1, details: keep, position: accounts.filter((y) => y.bank === a.bank).length + 1 }).select("*").single();
          if (ins.error) return fail(ins.error.message + FIN2_HINT);
          row = ins.data; accounts.push(row); created = true;
        } else {
          const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
          if (Object.keys(keep).length) patch.details = { ...(row.details || {}), ...keep };
          if (x.ibanLast4 && !row.iban_last4) patch.iban_last4 = x.ibanLast4.toUpperCase();
          const up = await db.from("fin_accounts").update(patch).eq("id", row.id).eq("user_id", OWNER); if (up.error) return fail(up.error.message);
        }
        const owes = row.type === "loan" || row.type === "credit_card" || (row.type === "building_savings" && String((keep.phase || (row.details || {}).phase) || "") === "loan");
        const err = await reading(row.id, as_of, owes ? Math.abs(x.balance) : x.balance, det, "claude", imp); if (err) return fail(err.message + FIN2_HINT);
        await finLoanTerms(row, x); await finHoldings(row.id, as_of, x.holdings, imp);
        seenIds.push(row.id); out.push({ account: row.name, balance: x.balance, created });
      }
      const missing = PPFin.missingAccounts(accounts, a.bank, seenIds);
      // deno-lint-ignore no-explicit-any
      await finImportDone(imp, { balances: seenIds.length, accounts_covered: seenIds.map((id) => { const r: any = accounts.find((y) => y.id === id); return r.bank + "/" + r.key; }), missing });
      await refreshGoalScores().catch(() => null);
      return ok({ ok: true, bank: PPFin.bankName(a.bank), as_of, accounts: out, notInThisRead: missing.length ? missing : undefined, note: missing.length ? "These known accounts at this bank were not in the read, so their balance was not updated: " + missing.join(", ") + "." : undefined });
    }
    if (!a.account) return fail("say which account (its key or name)");
    const row = finFind(accounts, a.bank, a.account);
    if (!row) return fail("no account matches '" + a.account + "'" + (a.bank ? " at " + a.bank : "") + ". Known: " + accounts.map((y) => y.bank + "/" + y.key).join(", ") + ". Push balances first to create one.");
    if (a.kind === "balance") {
      if (typeof a.amount !== "number") return fail("balance needs amount");
      const d = a.date || today; if (d > today) return fail("date is in the future");
      const imp = await finImport({ source: "manual", kind: "balance", bank: row.bank, account_id: row.id, as_of: d, created_by: "me" });
      const err = await reading(row.id, d, PPFin.isDebt(row) ? Math.abs(a.amount) : a.amount, {}, "me", imp); if (err) return fail(err.message + FIN2_HINT);
      await finImportDone(imp, { balances: 1, accounts_covered: [row.bank + "/" + row.key] });
      await refreshGoalScores().catch(() => null);
      return ok({ ok: true, account: row.name, balance: a.amount, date: d });
    }
    if (!a.transactions || !a.transactions.length) return fail("transactions needs a list");
    // deno-lint-ignore no-explicit-any
    const list = a.transactions.map((t: any) => ({ date: t.date, amount: t.amount, counterparty: PPFin.scrub(t.counterparty || "").slice(0, 160), purpose: PPFin.scrub(t.purpose || "").slice(0, 400), category: t.category || null }));
    const prints: string[] = PPFin.fingerprints(list), dates = list.map((t: { date: string }) => t.date).sort();
    const [had, rules, cats, prev] = await Promise.all([
      db.from("fin_transactions").select("fingerprint").eq("user_id", OWNER).eq("account_id", row.id).gte("date", dates[0]).lte("date", dates[dates.length - 1]).limit(10000), owned("fin_rules").is("archived_at", null),
      owned("fin_categories").is("archived_at", null), owned("fin_imports").eq("account_id", row.id).eq("kind", "transactions").order("period_to", { ascending: false }).limit(1),
    ]);
    if (had.error) return fail(had.error.message + FIN2_HINT);
    const seen = new Set((had.data || []).map((x: { fingerprint: string }) => x.fingerprint)), idx = PPFin.catIndex(cats.error ? [] : cats.data || []);
    const cov = PPFin.coverage(dates, prev.error || !prev.data || !prev.data[0] ? null : prev.data[0].period_to);
    const imp = await finImport({ source: "push_finance", kind: "transactions", bank: row.bank, account_id: row.id, period_from: cov.from, period_to: cov.to });
    // deno-lint-ignore no-explicit-any
    const fresh = list.map((t: any, i: number) => { const category = t.category || PPFin.categorize(t, rules.data || []); const kind = PPFin.kindOf({ ...t, category }, idx); return { user_id: OWNER, account_id: row.id, ...t, category, kind, internal: kind === "internal", fingerprint: prints[i], import_id: imp }; }).filter((t: any) => !seen.has(t.fingerprint));
    if (!imp) fresh.forEach((t: Record<string, unknown>) => delete t.import_id);
    if (fresh.length) { const ins = await db.from("fin_transactions").insert(fresh); if (ins.error) return fail(ins.error.message + FIN2_HINT); }
    // deno-lint-ignore no-explicit-any
    let toCheck = fresh.filter((t: any) => !t.category).length;
    // V2.9.9: the new PayPal lines that show no shop are named from the receipt emails (best effort; the push is saved anyway)
    let paypal: any = null;
    if (fresh.some((t: any) => PPFin.paypalBlind(t))) {
      try {
        const ids = ((await owned("fin_transactions").select("id").eq("import_id", imp || "00000000-0000-0000-0000-000000000000")).data || []).map((x: any) => x.id);
        paypal = ids.length ? await paypalMatch(ids) : null; if (paypal) toCheck = Math.max(0, toCheck - paypal.matched);
      } catch (e) { paypal = { error: String((e as Error).message || e).slice(0, 120) }; }
    }
    await finImportDone(imp, { rows_added: fresh.length, rows_skipped: list.length - fresh.length, rows_to_check: toCheck, accounts_covered: [row.bank + "/" + row.key], missing: cov.missing });
    return ok({ ok: true, account: row.name, added: fresh.length, alreadyThere: list.length - fresh.length, toCheck, paypal: paypal || undefined, covered: { from: cov.from, to: cov.to, months: cov.months }, missingMonths: cov.missing.length ? cov.missing : undefined, note: cov.missing.length ? "No transactions for " + cov.missing.join(", ") + ". If there were some, read those months too." : undefined });
  },
});
tool("get_finance_accounts", {
  description: "Money by bank and account: net worth and its change since last month, cash against the cash floor, every bank with its accounts (balance, date read, days old), loans sorted by rate with payoff, cash flow per month with categories (the shared account's flows kept apart), and what needs a refresh. Pass account to also get that account's recent transactions. No account numbers are returned.",
  inputSchema: z.object({ account: z.string().max(120).optional().describe("an account's key or name: also return its transactions"), months: z.number().int().min(1).max(24).optional().describe("how many months of cash flow (default 6)") }),
  handler: async (a: { account?: string; months?: number }) => {
    // deno-lint-ignore no-explicit-any
    let raw: any; try { raw = await finRaw(a.months || 6); } catch (e) { return fail(String((e as Error).message)); }
    const M = PPFin.model(raw, berlinToday()), C = PPFin.cashflow(raw.transactions, raw.accounts, raw.rules);
    // deno-lint-ignore no-explicit-any
    const out: any = { ...PPFin.brief(M), cashFlow: C.months.slice(-(a.months || 6)), toCheck: C.toCheck.length };
    if (!raw.accounts.length) out.note = "No accounts yet. Read a bank and call push_finance kind 'balances'.";
    if (a.account) {
      const row = finFind(raw.accounts, undefined, a.account);
      if (!row) return fail("no account matches '" + a.account + "'");
      // deno-lint-ignore no-explicit-any
      out.account = { name: row.name, bank: PPFin.bankName(row.bank), transactions: raw.transactions.filter((t: any) => t.account_id === row.id).slice(0, 100).map((t: any) => ({ date: t.date, amount: Number(t.amount), counterparty: t.counterparty, purpose: t.purpose, category: t.category || PPFin.categorize(t, raw.rules) || "To check", internal: !!C.internal[t.id] || undefined })) };
    }
    return ok(out);
  },
});
tool("finance_freshness", {
  description: "Which bank accounts need a new read (older than 14 days, or never read), grouped by bank, with the reading guide: what to read at each bank and the rules for doing it.",
  inputSchema: z.object({}),
  handler: async () => {
    // deno-lint-ignore no-explicit-any
    let raw: any; try { raw = await finRaw(1); } catch (e) { return fail(String((e as Error).message)); }
    const M = PPFin.model(raw, berlinToday());
    // deno-lint-ignore no-explicit-any
    const byBank: Record<string, any[]> = {}; for (const x of M.needsRefresh) (byBank[PPFin.bankName(x.bank)] = byBank[PPFin.bankName(x.bank)] || []).push({ account: x.name, key: x.key, lastRead: x.asOf, daysOld: x.ageDays });
    // deno-lint-ignore no-explicit-any
    return ok({ today: M.today, staleAfterDays: PPFin.STALE_DAYS, needsRefresh: byBank, upToDate: M.accounts.filter((x: any) => !x.stale).map((x: any) => PPFin.bankName(x.bank) + ": " + x.name), knownAccounts: M.accounts.map((x: any) => x.bank + "/" + x.key), guide: FIN_GUIDE });
  },
});

// ---- Money V2: views for get_finance, the stat, To check, categorise, update_balance ----
const eurR = (v: number | null) => v == null ? null : Math.round(v * 100) / 100;
tool("get_finance_net_worth", {
  description: "Net worth over time. monthly: one entry per month from its last COMPLETE date (every account read); months known only from the older snapshot give what you owned (snapshot: true) without net worth. allDates: every date with how many accounts had a reading. Plus today's net worth, whether it is complete (an account not read in 14 days makes it incomplete) and its change since last month.",
  inputSchema: z.object({}),
  handler: async () => {
    // deno-lint-ignore no-explicit-any
    let raw: any; try { raw = await finRaw(1); } catch (e) { return fail(String((e as Error).message)); }
    const nw = await db.from("fin_net_worth").select("as_of,assets,debts,net_worth,accounts_with_value,accounts").eq("user_id", OWNER).order("as_of");
    if (nw.error) return fail(nw.error.message + " (the fin_net_worth view comes with supabase/migrations/20261202001700_fin_net_worth.sql)");
    const src: Record<string, { snap: number; other: number }> = {};
    // deno-lint-ignore no-explicit-any
    for (const b of raw.balances as any[]) { const d = String(b.as_of).slice(0, 10); src[d] = src[d] || { snap: 0, other: 0 }; src[d][b.source === "snapshot" ? "snap" : "other"]++; }
    const M = PPFin.model(raw, berlinToday());
    return ok({
      ...PPFin.stat(M),
      notReadYet: M.missing,
      monthly: PPFin.nwHistory(nw.data || [], raw.balances),
      // deno-lint-ignore no-explicit-any
      allDates: (nw.data || []).map((r: any) => { const d = String(r.as_of).slice(0, 10); return { date: d, own: eurR(Number(r.assets)), owe: eurR(Number(r.debts)), netWorth: eurR(Number(r.net_worth)), accountsRead: r.accounts_with_value, accounts: r.accounts, complete: r.accounts_with_value >= r.accounts, fromSnapshot: !!(src[d] && src[d].snap && !src[d].other) }; }),
      note: "A date where not every account was read leaves those accounts out; it is not comparable with a complete date.",
    });
  },
});
tool("get_finance_spending", {
  description: "Spending by month from the ledger: income, spending, fixed costs and flexible spending, each category with its group, against the average of the months before. Moves between own accounts (and to and from the shared account) and money put into savings are not counted; on a shared account my share counts unless the category is marked fully mine. Also subscriptions (repeating fixed charges) and how many transactions are in 'To check'. Before transactions exist it says so and gives the snapshot months.",
  inputSchema: z.object({ months: z.number().int().min(1).max(24).optional().describe("how many months (default 6)"), month: z.string().regex(/^\d{4}-\d{2}$/).optional().describe("one month in detail, YYYY-MM") }),
  handler: async (a: { months?: number; month?: string }) => {
    const n = a.months || 6;
    // deno-lint-ignore no-explicit-any
    let raw: any; try { raw = await finRaw(n + 1); } catch (e) { return fail(String((e as Error).message)); }
    const Sp = PPFin.spending(raw.transactions, raw.accounts, raw.categories, raw.rules);
    // deno-lint-ignore no-explicit-any
    const shape = (m: any) => ({ month: m.month, income: m.income, spending: m.spend, fixed: m.fixed, flexible: m.flexible, net: m.net, notCounted: { betweenMyAccounts: m.internal, intoSavings: m.invested }, transactions: m.count,
      // deno-lint-ignore no-explicit-any
      categories: Object.values(m.categories).sort((x: any, y: any) => y.amount - x.amount).map((c: any) => ({ name: c.name, group: c.group, amount: c.amount, average: Sp.average.categories[c.name] ?? null })) });
    if (!Sp.months.length) {
      const snap = await db.from("finance_snapshots").select("snapshot").eq("user_id", OWNER).order("as_of", { ascending: false }).limit(1);
      const mo = !snap.error && snap.data && snap.data[0] ? (snap.data[0].snapshot.monthly || []).slice(-n) : [];
      // deno-lint-ignore no-explicit-any
      return ok({ fromSnapshot: true, note: "No transactions have been read from the banks yet. These monthly totals come from the older snapshot.", months: mo.map((m: any) => ({ month: m.month, income: m.income ?? null, spending: m.spend ?? null })) });
    }
    const pick = a.month ? Sp.months.find((m: { month: string }) => m.month === a.month) : null;
    if (a.month && !pick) return fail("no transactions for " + a.month + "; months with data: " + Sp.months.map((m: { month: string }) => m.month).join(", "));
    return ok({
      average: { income: Sp.average.income, spending: Sp.average.spend, fixed: Sp.average.fixed, flexible: Sp.average.flexible },
      months: pick ? [shape(pick)] : Sp.months.slice(-n).map(shape),
      subscriptions: PPFin.subscriptions(raw.transactions, berlinToday(), raw.categories).map((x: { name: string; monthly: number; lastCharge: string }) => ({ name: x.name, monthly: x.monthly, lastCharge: x.lastCharge })),
      toCheck: Sp.toCheck.length,
      // deno-lint-ignore no-explicit-any
      fullyMine: raw.categories.filter((c: any) => c.fully_mine).map((c: any) => c.name),
    });
  },
});
tool("get_finance_loans", {
  description: "Every loan, sorted by interest rate (highest first): what is left, rate, monthly payment, payoff date, interest still to pay and how much is paid off. Each loan appears once, whatever name its bank uses. Pass payoffDate for an early-payoff estimate on each loan (the balance left on that date and the interest saved); it is an estimate, the bank's payoff quote is the real number.",
  inputSchema: z.object({ payoffDate: z.string().regex(FIN_DAY, "use YYYY-MM-DD").optional() }),
  handler: async (a: { payoffDate?: string }) => {
    // deno-lint-ignore no-explicit-any
    let raw: any; try { raw = await finRaw(1); } catch (e) { return fail(String((e as Error).message)); }
    const M = PPFin.model(raw, berlinToday()), today = berlinToday();
    if (a.payoffDate && a.payoffDate <= today) return fail("payoffDate must be in the future");
    return ok({
      totalOwed: M.loanDebt, note: "The credit card counts in net worth but is not a loan here. 'Reach Net 0' follows these balances.",
      // deno-lint-ignore no-explicit-any
      loans: M.loans.map((x: any) => {
        const l = x.loan, o: Record<string, unknown> = { name: x.name, bank: PPFin.bankName(x.bank), lender: l.lender, left: x.balance, ratePct: l.rate, monthlyPayment: l.payment, payoffDate: l.payoffDate, interestStillToPay: l.futureInterest, paidOffPct: l.progress == null ? null : Math.round(l.progress * 100), lastRead: x.asOf };
        if (x.never) o.note = "No reading yet: read it at the next bank read.";
        if (a.payoffDate) o.earlyPayoff = PPFin.earlyPayoff(x.balance, l.rate, l.payment, today, a.payoffDate) || "needs the balance, rate and monthly payment";
        return o;
      }),
    });
  },
});
tool("get_finance_investments", {
  description: "Savings and investments: each savings, investment, building-savings (saving phase) and membership-share account with its value, what was put in, what it earned in EUR and %, the monthly Sparplan, value over time, and holdings when a read included them.",
  inputSchema: z.object({}),
  handler: async () => {
    // deno-lint-ignore no-explicit-any
    let raw: any; try { raw = await finRaw(1); } catch (e) { return fail(String((e as Error).message)); }
    const M = PPFin.model(raw, berlinToday());
    // deno-lint-ignore no-explicit-any
    const H: Record<string, any> = {}; for (const h of raw.holdings) { const k = h.account_id; if (!H[k] || h.as_of > H[k].d) H[k] = { d: h.as_of, rows: [] }; if (h.as_of === H[k].d) H[k].rows.push({ name: h.name, isin: h.isin, quantity: h.quantity, value: h.value }); }
    // deno-lint-ignore no-explicit-any
    const list = M.accounts.filter((x: any) => !x.debt && ["savings", "investment", "share", "building_savings"].includes(x.type));
    // deno-lint-ignore no-explicit-any
    return ok({ total: eurR(list.filter((x: any) => x.mine != null).reduce((s: number, x: any) => s + x.mine, 0)), accounts: list.map((x: any) => {
      const d = x.details || {}, val = d.value != null ? Number(d.value) : x.balance, gain = d.gainEur != null ? Number(d.gainEur) : null;
      return { name: x.name, bank: PPFin.bankName(x.bank), type: x.typeName, value: val, putIn: val != null && gain != null ? eurR(val - gain) : null, earnedEur: gain, earnedPct: d.gainPct ?? null, sparplanMonthly: d.sparplan ?? null, asOf: x.asOf,
        history: x.history.map((h: { d: string; v: number }) => [h.d, h.v]), holdings: H[x.id] ? H[x.id].rows : (Array.isArray(d.holdings) ? d.holdings : []) };
    }) });
  },
});
tool("get_money_stat", {
  description: "The Money stat in short: net worth, its change since last month, cash against the cash floor, total debt and loan debt, and when the data was last updated.",
  inputSchema: z.object({}),
  handler: async () => {
    // deno-lint-ignore no-explicit-any
    let raw: any; try { raw = await finRaw(1); } catch (e) { return fail(String((e as Error).message)); }
    if (!raw.accounts.length) return ok({ netWorth: null, note: "No accounts yet." });
    return ok({ ...PPFin.stat(PPFin.model(raw, berlinToday())), ...(await scoreBits("money")) });   // V2.9.3: the Money score (from net worth; never spoken as an amount)
  },
});
/* V2.9.9 (DECISIONS "PayPal payments get their shop"): a bank line that only says PayPal ("PayPal (merchant not shown)")
   is matched to a PayPal receipt email in iCloud Mail (read-only): the same amount to the cent, within 4 days either
   side (PPFin.paypalPick). Exactly one receipt: the shop becomes the counterparty ("PayPal · <shop>"), the category rules
   run on it, and the bank's own words stay (bank_text keeps the old counterparty; purpose is not touched). No receipt or
   several: the line stays in To check. Never a guess. Runs over the open To check lines (finance_to_check with
   match_paypal) and on every bank push (the new lines only). Mail is read through comm-mail; nothing is written there. */
// deno-lint-ignore no-explicit-any
async function mailJson(route: string, body: Record<string, unknown>): Promise<any> {
  const r = await fetch(SUPABASE_URL + "/functions/v1/comm-mail" + route, { method: "POST", headers: { "Content-Type": "application/json", "x-internal-key": SERVICE_KEY }, body: JSON.stringify(body) });
  return await r.json().catch(() => ({ error: "the mail service answered " + r.status }));
}
// deno-lint-ignore no-explicit-any
async function paypalMatch(ids?: string[]): Promise<{ checked: number; matched: number; no_receipt: number; several: number; mail_error?: string; shops?: string[] }> {
  let q = owned("fin_transactions").is("archived_at", null).or('category.is.null,category.eq."' + PPFin.PAYPAL_PLACEHOLDER + '"').order("date", { ascending: false }).limit(500);
  if (ids && ids.length) q = q.in("id", ids);
  const got = await q; if (got.error) return { checked: 0, matched: 0, no_receipt: 0, several: 0, mail_error: got.error.message };
  // deno-lint-ignore no-explicit-any
  const rows = (got.data || []).filter((t: any) => PPFin.paypalBlind(t) && Number(t.amount) < 0);
  const out = { checked: rows.length, matched: 0, no_receipt: 0, several: 0, shops: [] as string[] } as any;
  if (!rows.length) return out;
  // the receipts around each line (one search per line's window; each email read once)
  // deno-lint-ignore no-explicit-any
  const receipts: any[] = [], seen: Record<string, 1> = {};
  for (const t of rows) {
    const s = await mailJson("/search", { from: "paypal", since: ccAdd(t.date, -4), before: ccAdd(t.date, 5), limit: 25 });
    if (s.error) { out.mail_error = String(s.error).slice(0, 160); break; }
    for (const h of (s.hits || [])) {
      const k = h.folder + "|" + h.uid; if (seen[k]) continue; seen[k] = 1;
      const m = await mailJson("/message", { uid: h.uid, folder: h.folder }); if (m.error) continue;
      const rc = PPFin.paypalReceipt(m.subject || h.subject, m.text || "");
      if (rc) receipts.push({ ...rc, date: String(m.date || h.date || "").slice(0, 10) });
    }
  }
  await db.from("activity_log").insert({ user_id: OWNER, actor: actorStore.getStore() === dbVoice ? "voice" : "claude", table_name: "mail", row_id: crypto.randomUUID(), op: "read", after: { text: "Read PayPal receipts to name " + rows.length + " PayPal bank line(s)" } });
  const rules = ((await owned("fin_rules").is("archived_at", null)).data || []), cats = ((await owned("fin_categories").is("archived_at", null)).data || []), idx = PPFin.catIndex(cats);
  for (const t of rows) {
    const amt = Math.round(Math.abs(Number(t.amount)) * 100);
    // deno-lint-ignore no-explicit-any
    const near = receipts.filter((r: any) => Math.round(r.amount * 100) === amt && Math.abs(new Date(r.date + "T12:00:00Z").getTime() - new Date(String(t.date).slice(0, 10) + "T12:00:00Z").getTime()) <= 4 * 864e5);
    const pick = PPFin.paypalPick(t, receipts, 4);
    if (!pick) { if (near.length > 1) out.several++; else out.no_receipt++; continue; }
    const cp = ("PayPal · " + pick.shop).slice(0, 160), category = PPFin.categorize({ counterparty: pick.shop, purpose: t.purpose }, rules) || null;
    const kind = category ? PPFin.kindOf({ ...t, counterparty: cp, category }, idx) : t.kind;
    const u = await db.from("fin_transactions").update({ counterparty: cp, bank_text: t.bank_text || t.counterparty || null, category, kind, updated_at: new Date().toISOString() }).eq("id", t.id).eq("user_id", OWNER);
    if (u.error) { out.mail_error = u.error.message + (/bank_text/.test(u.error.message) ? " (run the V2.9.9 migration)" : ""); break; }
    out.matched++; out.shops.push(pick.shop);
  }
  return out;
}
tool("finance_to_check", {
  description: "Transactions the rules could not place ('To check'), newest first, with their id, account, date, amount, counterparty and purpose, plus the category names to choose from. File one with categorise.",
  inputSchema: z.object({ limit: z.number().int().min(1).max(100).optional().describe("default 30"), match_paypal: z.preprocess((v) => v === "true" ? true : v === "false" ? false : v, z.boolean()).optional().describe("V2.9.9: first name the PayPal lines that show no shop from the PayPal receipt emails in iCloud Mail (read-only; same amount within 4 days, exactly one receipt); the answer says how many were matched") }),
  handler: async (a: { limit?: number; match_paypal?: boolean }) => {
    const pm = a.match_paypal ? await paypalMatch() : null;
    const [tx, acc, cats] = await Promise.all([
      owned("fin_transactions").is("archived_at", null).or('category.is.null,category.eq."' + PPFin.PAYPAL_PLACEHOLDER + '"').order("date", { ascending: false }).limit(a.limit || 30),
      owned("fin_accounts").select("id,name,bank"), owned("fin_categories").is("archived_at", null).order("position"),
    ]);
    if (tx.error) return fail(tx.error.message + FIN2_HINT);
    // deno-lint-ignore no-explicit-any
    const names: Record<string, string> = {}; for (const x of (acc.data || []) as any[]) names[x.id] = x.name;
    // deno-lint-ignore no-explicit-any
    const list = (tx.data || []).filter((t: any) => !t.internal && t.kind !== "internal" && (!t.category || PPFin.paypalBlind(t)));
    // deno-lint-ignore no-explicit-any
    return ok({ count: list.length, paypal: pm || undefined, transactions: list.map((t: any) => ({ id: t.id, account: names[t.account_id] || null, date: t.date, amount: Number(t.amount), counterparty: t.counterparty, purpose: t.purpose, paypal_no_shop: PPFin.paypalBlind(t) || undefined })), categories: (cats.error ? [] : cats.data || []).map((c: any) => c.name) });
  },
});
tool("categorise", {
  description: "File a transaction under a category (from finance_to_check, or to correct one). make_rule: true also files every other uncategorised transaction from the same counterparty and adds a rule so future ones are filed automatically. A category name that does not exist yet is created (flexible for spending, income for money in). The category's group decides whether it counts as spending, income, a move between own accounts, savings or a loan payment.",
  inputSchema: z.object({ transaction: z.string().describe("the transaction id from finance_to_check"), category: z.string().min(2).max(80), make_rule: z.boolean().optional() }),
  // deno-lint-ignore no-explicit-any
  handler: async (a: any) => {
    const t = await owned("fin_transactions").eq("id", a.transaction).maybeSingle();
    if (t.error) return fail(t.error.message + FIN2_HINT); if (!t.data) return fail("no transaction with that id");
    const cats = await owned("fin_categories").is("archived_at", null);
    // deno-lint-ignore no-explicit-any
    let cat = (cats.error ? [] : cats.data || []).find((c: any) => c.name.toLowerCase() === String(a.category).trim().toLowerCase()), created = false;
    if (!cat && !cats.error) {
      const ins = await db.from("fin_categories").insert({ user_id: OWNER, name: String(a.category).trim(), category_group: Number(t.data.amount) > 0 ? "income" : "flexible", position: 150 }).select("*").single();
      if (ins.error) return fail(ins.error.message); cat = ins.data; created = true;
    }
    const name = cat ? cat.name : String(a.category).trim(), grp = cat ? cat.category_group : null;
    const kind = grp === "internal" ? "internal" : grp === "investment" ? "investment" : grp === "loan" ? "loan_payment" : grp === "income" || Number(t.data.amount) > 0 ? "income" : "spending";
    let ids = [t.data.id], rule = null;
    if (a.make_rule && t.data.counterparty) {
      // deno-lint-ignore no-explicit-any
      const same = await owned("fin_transactions").is("archived_at", null).is("category", null).limit(1000);
      // deno-lint-ignore no-explicit-any
      ids = ids.concat((same.data || []).filter((x: any) => x.id !== t.data.id && PPFin.norm(x.counterparty) === PPFin.norm(t.data.counterparty)).map((x: any) => x.id));
      const r = await db.from("fin_rules").insert({ user_id: OWNER, match: String(t.data.counterparty).slice(0, 80), category: name }).select("id").single();
      if (!r.error) rule = String(t.data.counterparty).slice(0, 80);
    }
    const u = await db.from("fin_transactions").update({ category: name, kind, internal: kind === "internal", updated_at: new Date().toISOString() }).in("id", ids).eq("user_id", OWNER);
    if (u.error) return fail(u.error.message);
    return ok({ ok: true, category: name, group: grp, createdCategory: created || undefined, filed: ids.length, rule: rule ? "future transactions from '" + rule + "' go to " + name : undefined });
  },
});
tool("update_balance", {
  description: "Set one account's balance for a date, for a number the owner tells you (or one read from a bank page outside a full read). account is its key, name, other name or id. For loans and credit cards give what is owed. It is kept as a dated reading and logged as a manual import. share (shared accounts only, e.g. the DKB joint account): the owner's part, as { percent: 60 } or as a fixed amount { amount: 2200 } (\"my part is 2,200 €\"; it is capped at the balance and stays a fixed amount until changed); share: null goes back to the assumed 50 %. amount and share can be given together or alone. Net worth, cash and the cash-floor check follow the share at once.",
  inputSchema: z.object({ account: z.string().min(1).max(120), amount: z.number().optional().describe("the balance; leave out to change only the share"), date: z.string().regex(FIN_DAY, "use YYYY-MM-DD").optional().describe("defaults to today (Berlin)"),
    share: z.object({ percent: z.number().min(0).max(100).optional(), amount: z.number().min(0).optional() }).nullable().optional().describe("shared account only: { percent } or { amount } in euros; null = back to the assumed 50 %") }),
  // deno-lint-ignore no-explicit-any
  handler: async (a: any) => {
    if (a.amount === undefined && a.share === undefined) return fail("give amount (the balance), share, or both");
    // deno-lint-ignore no-explicit-any
    let bal: any = null;
    if (a.amount !== undefined) { const r = await ALL_DEFS.push_finance.handler({ kind: "balance", account: a.account, amount: a.amount, date: a.date }); if (a.share === undefined) return r; bal = r; }
    const acc = await owned("fin_accounts").is("archived_at", null); if (acc.error) return fail(acc.error.message + FIN2_HINT);
    const row = finFind(acc.data || [], undefined, a.account); if (!row) return fail("no account matches '" + a.account + "'");
    if (!(row.type === "shared" || (row.my_share != null && +row.my_share < 1))) return fail(row.name + " is not a shared account; a share only applies to a shared one");
    if (a.share && a.share.percent === undefined && a.share.amount === undefined) return fail("share needs percent or amount (or null for the assumed 50 %)");
    if (a.share && a.share.percent !== undefined && a.share.amount !== undefined) return fail("give the share as a percent or as an amount, not both");
    const last = await db.from("fin_balances").select("balance,as_of").eq("user_id", OWNER).eq("account_id", row.id).order("as_of", { ascending: false }).limit(1);
    const b = last.data && last.data[0] ? Number(last.data[0].balance) : null, now = new Date().toISOString();
    const patch: Record<string, unknown> = !a.share ? { share_mode: null, my_share: 0.5, my_share_amount: null, share_set_at: null }
      : a.share.percent !== undefined ? { share_mode: "percent", my_share: Math.round(a.share.percent * 100) / 10000, my_share_amount: null, share_set_at: now }
      : { share_mode: "amount", my_share_amount: Math.round(a.share.amount * 100) / 100, my_share: b != null && b > 0 ? Math.min(1, Math.round(Math.min(a.share.amount, b) / b * 10000) / 10000) : row.my_share, share_set_at: now };
    const up = await db.from("fin_accounts").update({ ...patch, updated_at: now }).eq("id", row.id).eq("user_id", OWNER); if (up.error) return fail(up.error.message);
    const raw = await finRaw(1), M = PPFin.model(raw, berlinToday()), m = M.accounts.find((x: { id: string }) => x.id === row.id);
    await refreshGoalScores().catch(() => null);   // V2.9.10: a new share changes net worth, so Net 0 too
    return ok({ ok: true, account: row.name, share: m ? PPFin.shareText(m) : null, mine: m ? m.mine : null, wholeBalance: m ? m.balance : null, capped: !!(m && m.shareMode === "amount" && m.balance != null && m.shareAmount > m.balance),
      netWorth: M.netWorth, cash: M.cash, cashFloor: M.cashFloor, cashAboveFloor: M.cash == null ? null : Math.round((M.cash - M.cashFloor) * 100) / 100, balanceSaved: bal ? true : undefined });
  },
});

// ---- Finance snapshots (the Finance page) ------------------------------------
// One row per as_of in finance_snapshots (see _Memory/migration_finance_snapshots.sql). The same
// rules as F.validate in finance/finance.js. Older snapshots are the history and are never deleted.
const FIN_VERSIONS = ["1", "1.0"];
const FIN_LISTS = ["accounts", "monthly", "balances_eom", "categories", "food", "subscriptions", "loans", "investments", "property", "income_sources", "actions", "monthly_categories", "monthly_income"];
const FIN_HINT = " (if the table is missing, run _Memory/migration_finance_snapshots.sql in the Supabase SQL editor)";
// financeProblems (the snapshot import's validation) is archived with the import: archive/finance-snapshot-import/

// import_finance_snapshot is archived (Money redesign): archive/finance-snapshot-import/import_finance_snapshot.ts

tool("get_finance_snapshot", {
  description: "Read a finance snapshot back: the latest one, or the one for a given as_of date. Also lists the dates of all stored snapshots.",
  inputSchema: z.object({
    as_of: z.string().optional().describe("YYYY-MM-DD; omit for the latest snapshot"),
  }),
  handler: async (args: { as_of?: string }) => {
    const all = await db.from("finance_snapshots").select("as_of,imported_at,source").eq("user_id", OWNER).order("as_of", { ascending: false });
    if (all.error) return fail(all.error.message + FIN_HINT);
    if (!all.data || !all.data.length) return ok({ snapshot: null, available: [], note: "no snapshot stored yet" });
    const want = args.as_of ? String(args.as_of).slice(0, 10) : all.data[0].as_of;
    const one = await db.from("finance_snapshots").select("snapshot,imported_at,source").eq("user_id", OWNER).eq("as_of", want).limit(1);
    if (one.error) return fail(one.error.message);
    if (!one.data || !one.data[0]) return fail("no snapshot for " + want + "; available: " + all.data.map((x) => x.as_of).join(", "));
    return ok({ as_of: want, importedAt: one.data[0].imported_at, source: one.data[0].source, available: all.data.map((x) => x.as_of), snapshot: one.data[0].snapshot });
  },
});

// ---- Command Center: repeating items, free time, planning reads ---------------
// The same rules as command/core.js in the app. Dates are YYYY-MM-DD strings; maths is in UTC.
const CC_DAY = /^\d{4}-\d{2}-\d{2}$/;
const CC_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const CC_DOW = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const CC_WORK = { days: [1, 2, 3, 4, 5], start: 9 * 60, end: 18 * 60 };   // replaced by planner_settings in ccLoad
// deno-lint-ignore no-explicit-any
async function plannerSettings(): Promise<any> {
  const r = await db.from("planner_settings").select("*").eq("user_id", OWNER).maybeSingle();
  const d = r.data || {}, hh = (x: string | null, def: string) => x ? String(x).slice(0, 5) : def;
  const out = { workDays: d.work_days || [1, 2, 3, 4, 5], workStart: hh(d.work_start, "09:00"), workEnd: hh(d.work_end, "18:00"), gymDays: d.gym_days || [1, 3, 5], timezone: d.timezone || "Europe/Berlin", stored: !!r.data, note: r.error ? "planner_settings table missing (run _Memory/migration_connector_v2.sql); showing defaults" : undefined };
  CC_WORK.days = out.workDays.map((n: number) => n % 7); CC_WORK.start = ccMins(out.workStart) as number; CC_WORK.end = ccMins(out.workEnd) as number;
  return out;
}   // counted as booked
const CC_DAY_START = 7 * 60, CC_DAY_END = 23 * 60;
const ccMs = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const ccIso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const ccAdd = (d: string, n: number) => ccIso(ccMs(d) + n * 86400000);
const ccDow = (d: string) => new Date(ccMs(d)).getUTCDay();
const ccMonday = (d: string) => ccAdd(d, -((ccDow(d) + 6) % 7));
const ccDiff = (a: string, b: string) => Math.round((ccMs(b) - ccMs(a)) / 86400000);
const ccMins = (t: string | null) => t ? +t.slice(0, 2) * 60 + +t.slice(3, 5) : null;
function ccRule(str: string | null) {
  if (!str) return null;
  const r = { freq: "", interval: 1, byday: [] as string[], bymonthday: [] as number[], until: null as string | null, count: null as number | null };
  let okRule = true;
  for (const p of String(str).replace(/^RRULE:/i, "").split(";")) {
    const [k0, v0] = p.split("="); const k = (k0 || "").toUpperCase().trim(), v = (v0 || "").toUpperCase().trim();
    if (!k) continue;
    if (k === "FREQ") r.freq = v;
    else if (k === "INTERVAL") r.interval = Math.max(1, parseInt(v, 10) || 1);
    else if (k === "BYDAY") r.byday = v.split(",").map((x) => x.replace(/^[+-]?\d+/, "")).filter((x) => CC_DOW.includes(x));
    else if (k === "BYMONTHDAY") r.bymonthday = v.split(",").map((x) => parseInt(x, 10)).filter((x) => x >= 1 && x <= 31);
    else if (k === "UNTIL") r.until = v.length >= 8 ? v.slice(0, 4) + "-" + v.slice(4, 6) + "-" + v.slice(6, 8) : null;
    else if (k === "COUNT") r.count = parseInt(v, 10) || null;
    else if (k !== "WKST") okRule = false;
  }
  return okRule && ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(r.freq) ? r : null;
}
const CC_RULE_HELP = "recurrence must be an RRULE using FREQ=DAILY|WEEKLY|MONTHLY|YEARLY with optional INTERVAL, BYDAY, BYMONTHDAY, UNTIL, COUNT — e.g. FREQ=WEEKLY;BYDAY=MO,WE,FR";
// deno-lint-ignore no-explicit-any
function ccHits(r: any, start: string, d: string): boolean {
  const n = ccDiff(start, d); if (n < 0) return false;
  if (r.until && d > r.until) return false;
  if (r.freq === "DAILY") return n % r.interval === 0;
  if (r.freq === "WEEKLY") {
    if ((ccDiff(ccMonday(start), ccMonday(d)) / 7) % r.interval !== 0) return false;
    return r.byday.length ? r.byday.includes(CC_DOW[ccDow(d)]) : ccDow(d) === ccDow(start);
  }
  const months = (+d.slice(0, 4) - +start.slice(0, 4)) * 12 + (+d.slice(5, 7) - +start.slice(5, 7)), dom = +d.slice(8, 10);
  if (r.freq === "MONTHLY") return months % r.interval === 0 && (r.bymonthday.length ? r.bymonthday.includes(dom) : dom === +start.slice(8, 10));
  return months % (12 * r.interval) === 0 && dom === +start.slice(8, 10);
}
// The dates a row (action or event) falls on between from and to, inclusive.
// deno-lint-ignore no-explicit-any
function ccDates(row: any, from: string, to: string): string[] {
  if (!row.date) return [];
  const r = ccRule(row.recurrence);
  if (!r) return row.date >= from && row.date <= to ? [row.date] : [];
  const out: string[] = [], skip: string[] = row.recurrence_exceptions || [];
  let d = row.date as string, seen = 0, guard = 0;
  while (d <= to && guard++ < 4000) {
    if (ccHits(r, row.date, d)) { seen++; if (r.count && seen > r.count) break; if (d >= from && !skip.includes(d)) out.push(d); }
    d = ccAdd(d, 1);
  }
  return out;
}
// deno-lint-ignore no-explicit-any
const ccKind = (row: any, table: string) => table === "events" ? "event" : (row.kind || (row.is_milestone ? "deadline" : "task"));
// deno-lint-ignore no-explicit-any
function ccSlim(row: any, table: string, date?: string) {
  const kind = ccKind(row, table), hasDone = kind === "task" || kind === "deadline";
  return {
    id: row.id, table, kind, title: row.title, date: date || row.date || null, timeOfDay: row.time_of_day ? String(row.time_of_day).slice(0, 5) : null,
    durationMinutes: row.duration_minutes || null, estimateMinutes: row.estimate_min || null, allDay: !!row.all_day, area: row.category || null,
    priority: table === "events" ? null : row.priority, recurrence: row.recurrence || null, reminders: row.reminders || [],
    done: !hasDone ? null : row.recurrence ? (row.recurrence_done || []).includes(date || row.date) : !!row.done,
    status: row.archived_at ? "archived" : row.someday ? "someday" : hasDone && !row.recurrence && row.done ? "done" : "open",
    parentType: row.parent_type || null, parentId: row.parent_id || null,
  };
}
async function ccLoad() {
  const [a, e] = await Promise.all([owned("actions"), owned("events"), plannerSettings()]);
  if (a.error) return { error: a.error.message, actions: [], events: [] };
  return { error: "", actions: (a.data || []).filter((x) => !x.archived_at), events: e.error ? [] : (e.data || []).filter((x) => !x.archived_at) };
}
// deno-lint-ignore no-explicit-any
function ccOccurrences(actions: any[], events: any[], from: string, to: string) {
  // deno-lint-ignore no-explicit-any
  const out: any[] = [];
  for (const a of actions) if (!a.someday) for (const d of ccDates(a, from, to)) out.push(ccSlim(a, "actions", d));
  for (const e of events) for (const d of ccDates(e, from, to)) out.push(ccSlim(e, "events", d));
  return out.sort((x, y) => (x.date + (x.timeOfDay || "")).localeCompare(y.date + (y.timeOfDay || "")));
}
// deno-lint-ignore no-explicit-any
function ccFree(occ: any[], date: string) {
  const iv: number[][] = [];
  if (CC_WORK.days.includes(ccDow(date))) iv.push([CC_WORK.start, CC_WORK.end]);
  for (const o of occ) {
    if (o.date !== date || o.allDay || !o.timeOfDay || o.done) continue;
    const st = ccMins(o.timeOfDay) as number, len = o.durationMinutes || o.estimateMinutes || (o.kind === "event" || o.kind === "block" ? 60 : 30);
    iv.push([st, st + len]);
  }
  const cl = iv.map((x) => [Math.max(CC_DAY_START, x[0]), Math.min(CC_DAY_END, x[1])]).filter((x) => x[1] > x[0]).sort((x, y) => x[0] - y[0]);
  const slots: { from: string; to: string; minutes: number }[] = [];
  const hm = (m: number) => String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
  let cur = CC_DAY_START, booked = 0;
  for (const x of cl) {
    if (x[0] > cur) slots.push({ from: hm(cur), to: hm(x[0]), minutes: x[0] - cur });
    if (x[1] > cur) { booked += x[1] - Math.max(cur, x[0]); cur = x[1]; }
  }
  if (cur < CC_DAY_END) slots.push({ from: hm(cur), to: hm(CC_DAY_END), minutes: CC_DAY_END - cur });
  return { bookedMinutes: booked, freeMinutes: CC_DAY_END - CC_DAY_START - booked, freeSlots: slots.filter((x) => x.minutes >= 15), workHours: CC_WORK.days.includes(ccDow(date)) ? "09:00-18:00" : null };
}
// Open, dated, in the past. A repeating task counts once: its latest missed date in the last 14 days.
// deno-lint-ignore no-explicit-any
function ccOverdue(actions: any[], today: string) {
  // deno-lint-ignore no-explicit-any
  const out: any[] = [];
  for (const a of actions) {
    if (a.someday || !a.date || ccKind(a, "actions") === "block") continue;
    if (!a.recurrence) { if (!a.done && a.date < today) out.push(ccSlim(a, "actions")); continue; }
    const missed = ccDates(a, ccAdd(today, -14), ccAdd(today, -1)).filter((d) => !(a.recurrence_done || []).includes(d));
    if (missed.length) out.push(ccSlim(a, "actions", missed[missed.length - 1]));
  }
  return out;
}
// deno-lint-ignore no-explicit-any
const ccBacklog = (actions: any[]) => actions.filter((a) => !a.date && !a.done && !a.someday).map((a) => ccSlim(a, "actions"));

tool("plan_day", {
  description: "Everything needed to plan one day: the items on it (tasks, events, deadlines, time blocks, with repeating items expanded), free time between 07:00 and 23:00 (work hours Mon-Fri 09:00-18:00 count as booked), open items from earlier days, and the undated backlog. Read this before proposing a plan; then use create_action, create_event or reschedule to apply what the user accepts.",
  inputSchema: z.object({ date: z.string().regex(CC_DAY, "use YYYY-MM-DD").optional().describe("defaults to today (Berlin)") }),
  handler: async (args: { date?: string }) => {
    const date = args.date || berlinToday(), L = await ccLoad();
    if (L.error) return fail(L.error);
    const occ = ccOccurrences(L.actions, L.events, date, date), main = L.actions.find((a) => a.focus_date === date && !a.done);
    return ok({ date, mainThing: main ? ccSlim(main, "actions") : null, items: occ, free: ccFree(occ, date), overdue: ccOverdue(L.actions, date), backlog: ccBacklog(L.actions).slice(0, 40) });
  },
});

tool("plan_week", {
  description: "A week at a glance for planning: for each of the 7 days from start (a Monday by default) the items on it and its free time, plus open items from earlier and the undated backlog. Use it to draft a week the user can accept or change.",
  inputSchema: z.object({ start: z.string().regex(CC_DAY, "use YYYY-MM-DD").optional().describe("first day; defaults to the Monday of the current week (Berlin)") }),
  handler: async (args: { start?: string }) => {
    const today = berlinToday(), start = args.start || ccMonday(today), end = ccAdd(start, 6), L = await ccLoad();
    if (L.error) return fail(L.error);
    const occ = ccOccurrences(L.actions, L.events, start, end);
    const days = Array.from({ length: 7 }, (_, i) => { const d = ccAdd(start, i); return { date: d, weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][ccDow(d)], items: occ.filter((o) => o.date === d), free: ccFree(occ, d) }; });
    return ok({ start, end, today, days, overdue: ccOverdue(L.actions, today), backlog: ccBacklog(L.actions).slice(0, 40) });
  },
});

tool("get_backlog", {
  description: "Open tasks with no date, grouped by area, plus the items parked under 'someday'. Nothing here is late. Pass area to see one area only.",
  inputSchema: z.object({ area: z.enum(AREA_INPUT).optional().describe(AREA_GUIDE) }),
  handler: async (args: { area?: string }) => {
    const L = await ccLoad();
    if (L.error) return fail(L.error);
    // deno-lint-ignore no-explicit-any
    const byArea: Record<string, any[]> = {};
    for (const a of ccBacklog(L.actions)) if (!args.area || a.area === args.area) (byArea[a.area || "No area"] = byArea[a.area || "No area"] || []).push(a);
    return ok({ byArea, someday: L.actions.filter((a) => a.someday && !a.done && (!args.area || a.category === args.area)).map((a) => ccSlim(a, "actions")) });
  },
});

tool("weekly_review", {
  description: "The material for a weekly review: for the week starting at start (a Monday by default) what got done, what slipped (open and already past), what is still to come this week, and what is already planned for the following week. Summarise it gently and propose next week; nothing is moved until the user agrees.",
  inputSchema: z.object({ start: z.string().regex(CC_DAY, "use YYYY-MM-DD").optional().describe("defaults to the Monday of the current week (Berlin)") }),
  handler: async (args: { start?: string }) => {
    const today = berlinToday(), start = args.start || ccMonday(today), end = ccAdd(start, 6), L = await ccLoad();
    if (L.error) return fail(L.error);
    const occ = ccOccurrences(L.actions, L.events, start, end), tasks = occ.filter((o) => o.kind === "task" || o.kind === "deadline");
    return ok({
      start, end, today,
      done: tasks.filter((o) => o.done), slipped: tasks.filter((o) => !o.done && o.date < today), stillToCome: tasks.filter((o) => !o.done && o.date >= today),
      eventsAndBlocks: occ.filter((o) => o.kind === "event" || o.kind === "block"),
      nextWeek: ccOccurrences(L.actions, L.events, ccAdd(start, 7), ccAdd(start, 13)), backlogCount: ccBacklog(L.actions).length,
    });
  },
});

// Shared by create_action / create_event: a re-sent item (same title, date and kind) updates the
// existing row instead of adding a second one.
// deno-lint-ignore no-explicit-any
async function ccExisting(table: string, title: string, date: string | null, kind: string): Promise<any | null> {
  let q = db.from(table).select("*").eq("user_id", OWNER).is("archived_at", null).ilike("title", title.replace(/[%_\\]/g, "\\$&"));
  q = date ? q.eq("date", date) : q.is("date", null);
  const r = await q.limit(5);
  if (r.error || !r.data) return null;
  return r.data.find((x) => ccKind(x, table) === kind && (table === "events" || !x.done)) || null;
}
// deno-lint-ignore no-explicit-any
function ccCheck(args: any): string {
  if (args.date && !CC_DAY.test(args.date)) return "date must be YYYY-MM-DD";
  if (args.timeOfDay && !CC_TIME.test(args.timeOfDay)) return "timeOfDay must be HH:MM (24h)";
  if (args.recurrence && !ccRule(args.recurrence)) return CC_RULE_HELP;
  if (args.recurrence && args.date === "") return "a repeating item needs a first date";
  return "";
}
const CC_REMINDERS = z.array(z.number().int().min(0).max(40320)).max(5).optional().describe("minutes before the start, e.g. [1440, 30] for a day before and 30 minutes before");
const CC_RECUR = z.string().max(200).optional().describe("RRULE for a repeating item, e.g. FREQ=WEEKLY;BYDAY=MO,WE,FR or FREQ=MONTHLY;BYMONTHDAY=1; the date is the first occurrence. Pass an empty string to stop repeating.");

tool("reschedule", {
  description: "Move an item (action or event) to another day and/or time. For a repeating item pass occurrenceDate to move just that one date: it is skipped in the series and a one-off copy is added on the new day. Without occurrenceDate the whole series is re-anchored.",
  inputSchema: z.object({
    id: z.string(),
    date: z.string().regex(CC_DAY, "use YYYY-MM-DD"),
    timeOfDay: z.string().optional().describe("HH:MM 24h; omit to keep the current time, pass an empty string to clear it"),
    occurrenceDate: z.string().regex(CC_DAY, "use YYYY-MM-DD").optional().describe("for a repeating item: the single date to move"),
  }),
  handler: async (args: { id: string; date: string; timeOfDay?: string; occurrenceDate?: string }) => {
    if (args.timeOfDay && !CC_TIME.test(args.timeOfDay)) return fail("timeOfDay must be HH:MM (24h)");
    let table = "actions";
    let found = await db.from("actions").select("*").eq("id", args.id).eq("user_id", OWNER).maybeSingle();
    if (!found.data) { table = "events"; found = await db.from("events").select("*").eq("id", args.id).eq("user_id", OWNER).maybeSingle(); }
    if (found.error) return fail(found.error.message);
    const row = found.data;
    if (!row) return fail("no action or event with that id");
    const time = args.timeOfDay === undefined ? row.time_of_day : (args.timeOfDay || null);
    if (row.recurrence && args.occurrenceDate) {
      if (!ccDates(row, args.occurrenceDate, args.occurrenceDate).length) return fail("the item does not fall on " + args.occurrenceDate);
      const skip = Array.from(new Set([...(row.recurrence_exceptions || []), args.occurrenceDate]));
      const up = await db.from(table).update({ recurrence_exceptions: skip }).eq("id", row.id).eq("user_id", OWNER);
      if (up.error) return fail(up.error.message);
      const copy: Record<string, unknown> = { user_id: OWNER, title: row.title, date: args.date, time_of_day: time, duration_minutes: row.duration_minutes, category: row.category, notes_md: row.notes_md || "", source: "claude" };
      if (table === "actions") Object.assign(copy, { kind: row.kind || "task", priority: row.priority, type: row.type || "Task", parent_type: row.parent_type || "none", parent_id: row.parent_id || null, done: false });
      const ins = await safeWrite((p) => db.from(table).insert(p).select().single(), copy);
      if (ins.error) return fail(ins.error.message);
      return ok({ ok: true, movedOneOccurrence: true, newId: ins.data.id, date: args.date });
    }
    const patch: Record<string, unknown> = { date: args.date, time_of_day: time };
    if (table === "actions") patch.someday = false;
    const { error } = await safeWrite((p) => db.from(table).update(p).eq("id", row.id).eq("user_id", OWNER), patch);
    if (error) return fail(error.message);
    return ok({ ok: true, table, date: args.date, timeOfDay: time ? String(time).slice(0, 5) : null });
  },
});

// ---- Knowledge page: saved links, ideas, authors, quotes, notes, and search ----
// Rows live in knowledge_items / knowledge_chunks (see _Memory/migration_knowledge.sql). The owner
// decides, per zone, whether Claude may read it (knowledge_settings.external_zones); personal
// documents are kept from Claude unless the owner switches that on in the Knowledge page.
const KN_HINT = " (if the table is missing, run _Memory/migration_knowledge.sql in the Supabase SQL editor)";
const KN_ZONES = ["documents", "library", "web", "ideas", "thinkers", "mine"] as const;
const KN_ZONE_NAME: Record<string, string> = { documents: "Personal documents", library: "Library", web: "Web & media", ideas: "Ideas", thinkers: "People of thought", mine: "My constellation" };
const KN_TYPES: Record<string, string[]> = {
  documents: ["id", "contract", "letter", "insurance", "certificate", "payslip", "tax", "invoice", "document"],
  library: ["book", "paper", "report", "manual"], web: ["link", "article", "website", "video", "tool"],
  ideas: ["idea", "concept", "question", "quote"], thinkers: ["author"], mine: ["note", "reference", "decision"],
};
const knZoneOfType = (t: string) => KN_ZONES.find((z) => KN_TYPES[z].includes(t)) || null;
function knNormUrl(u: string): string {
  let x = String(u || "").trim(); if (!x) return "";
  if (!/^[a-z]+:\/\//i.test(x)) x = "https://" + x;
  try {
    const p = new URL(x); p.hash = "";
    for (const k of ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "fbclid", "gclid"]) p.searchParams.delete(k);
    return p.protocol + "//" + p.hostname.replace(/^www\./, "").toLowerCase() + p.pathname.replace(/\/+$/, "") + (p.search || "");
  } catch { return x; }
}
// Items from a Private OneDrive source never leave the server: every read of knowledge_items goes through this.
const KN_VISIBLE = "privacy.is.null,privacy.neq.private";
const knItems = (cols: string) => db.from("knowledge_items").select(cols).or(KN_VISIBLE);
async function knAllowed(): Promise<string[]> {
  const r = await db.from("knowledge_settings").select("external_zones").eq("user_id", OWNER).maybeSingle();
  return r.data ? (r.data.external_zones || []) : ["library", "web", "ideas", "thinkers", "mine"];
}
// A OneDrive file follows its source's level: "links" shows name, path, type, dates and webUrl (never text), "index" also its text.
// Private files are already left out by knItems. Everything else follows the zone's "Claude may read" switch.
// deno-lint-ignore no-explicit-any
const knCan = (r: any, allowed: string[]) => r.provider ? r.privacy !== "private" : allowed.includes(r.zone);
// deno-lint-ignore no-explicit-any
const knNoText = (r: any) => !!r.provider && r.privacy !== "index";
const knKept = (zones: string[]) => "Kept from Claude by the owner: " + zones.map((z) => (KN_ZONE_NAME as Record<string, string>)[z] || z).join(", ") + ". The owner can allow a zone under Privacy and search on the Knowledge page.";
// deno-lint-ignore no-explicit-any
const knSlim = (r: any) => ({ webUrl: r.web_url || undefined, onedrive: r.provider ? { path: r.remote_path, modified: r.remote_modified_at, indexStatus: r.index_status, noLongerInOneDrive: !!r.gone_at } : undefined, id: r.id, zone: r.zone, type: r.type, title: r.title, summary: r.summary || "", why: r.why || "", url: r.url || null, tags: r.tags || [], meta: r.meta || {}, source: r.source, needsSort: !!r.needs_sort, createdAt: r.created_at });
// Insert, or update the open item that is already there (same URL, or same title in the same zone).
// deno-lint-ignore no-explicit-any
async function knSave(row: Record<string, any>, text: string) {
  let q = knItems("*").eq("user_id", OWNER).is("archived_at", null);
  q = row.url ? q.eq("url", row.url) : q.eq("zone", row.zone).ilike("title", String(row.title).replace(/[%_\\]/g, "\\$&"));
  const found = await q.limit(1);
  if (found.error) return fail(found.error.message + KN_HINT);
  const cur = found.data && found.data[0];
  if (cur) {
    // deno-lint-ignore no-explicit-any
    const patch: Record<string, any> = { updated_at: new Date().toISOString() };
    if (row.why) patch.why = row.why;
    if (row.summary) patch.summary = row.summary;
    if (row.tags && row.tags.length) patch.tags = Array.from(new Set([...(cur.tags || []), ...row.tags]));
    if (row.meta && Object.keys(row.meta).length) patch.meta = { ...(cur.meta || {}), ...row.meta };
    const up = await db.from("knowledge_items").update(patch).eq("id", cur.id).eq("user_id", OWNER);
    if (up.error) return fail(up.error.message);
    return ok({ ok: true, id: cur.id, alreadySaved: true });
  }
  const ins = await db.from("knowledge_items").insert({ user_id: OWNER, source: "claude", summary: "", why: "", tags: [], meta: {}, ...row }).select("id").single();
  if (ins.error) return fail(ins.error.message + KN_HINT);
  if (text.trim()) await db.from("knowledge_chunks").insert({ user_id: OWNER, item_id: ins.data.id, page: null, content: text.slice(0, 8000) });
  return ok({ ok: true, id: ins.data.id, zone: row.zone, type: row.type });
}
const KN_TAGS = z.array(z.string().min(1).max(40)).max(8).optional().describe("short topic tags, e.g. ['gis', 'urban planning']");

tool("save_link", {
  description: "Save a link, article, video or tool to the owner's Knowledge page (zone: Web & media). Saving the same URL again updates the existing item instead of adding a second one. Use 'why' for one line, in the owner's own words, on why it matters.",
  inputSchema: z.object({
    url: z.string().min(4).max(2000), title: z.string().max(200).optional(), why: z.string().max(400).optional(), tags: KN_TAGS,
    type: z.enum(["link", "article", "website", "video", "tool"]).optional().describe("defaults to link"), summary: z.string().max(1200).optional(),
  }),
  handler: (a: { url: string; title?: string; why?: string; tags?: string[]; type?: string; summary?: string }) => {
    const url = knNormUrl(a.url);
    if (!/^https?:\/\/[^\s/]+\.[^\s/]+/i.test(url)) return fail("url must be a web address");
    const title = (a.title || url.replace(/^https?:\/\//, "")).slice(0, 200);
    return knSave({ zone: "web", type: a.type || "link", title, url, why: a.why || "", summary: a.summary || "", tags: a.tags || [] }, [title, a.why, a.summary].filter(Boolean).join("\n"));
  },
});

tool("save_idea", {
  description: "Save an idea, a product concept or a question the owner is exploring to the Knowledge page (zone: Ideas).",
  inputSchema: z.object({ text: z.string().min(2).max(4000), title: z.string().max(200).optional(), kind: z.enum(["idea", "concept", "question"]).optional(), tags: KN_TAGS }),
  handler: (a: { text: string; title?: string; kind?: string; tags?: string[] }) => {
    const title = (a.title || a.text.split("\n")[0]).slice(0, 120);
    return knSave({ zone: "ideas", type: a.kind || "idea", title, summary: a.text.length > title.length ? a.text : "", tags: a.tags || [] }, a.text);
  },
});

tool("save_author", {
  description: "Save an author, researcher or creator worth following to the Knowledge page (zone: People of thought). This is a knowledge entry, not a contact; it does not touch the People page.",
  inputSchema: z.object({ name: z.string().min(2).max(120), notes: z.string().max(1200).optional(), works: z.array(z.string().max(200)).max(20).optional().describe("titles of their books, papers or channels"), tags: KN_TAGS }),
  handler: (a: { name: string; notes?: string; works?: string[]; tags?: string[] }) =>
    knSave({ zone: "thinkers", type: "author", title: a.name.trim(), summary: a.notes || "", tags: a.tags || [], meta: a.works && a.works.length ? { works: a.works } : {} }, [a.name, a.notes, (a.works || []).join(", ")].filter(Boolean).join("\n")),
});

tool("save_quote", {
  description: "Save a quote to the Knowledge page (zone: Ideas), with where it comes from.",
  inputSchema: z.object({ text: z.string().min(2).max(2000), source: z.string().max(200).optional().describe("who said it or where it is from"), tags: KN_TAGS }),
  handler: (a: { text: string; source?: string; tags?: string[] }) =>
    knSave({ zone: "ideas", type: "quote", title: a.text.replace(/\s+/g, " ").slice(0, 90), summary: a.text, tags: a.tags || [], meta: a.source ? { author: a.source } : {} }, a.text + (a.source ? "\n" + a.source : "")),
});

tool("save_note", {
  description: "Save something the owner asks you to keep (a fact, a preference, a reference) to the Knowledge page (zone: My constellation).",
  inputSchema: z.object({ text: z.string().min(2).max(4000), title: z.string().max(200).optional(), tags: KN_TAGS }),
  handler: (a: { text: string; title?: string; tags?: string[] }) => {
    const title = (a.title || a.text.split("\n")[0]).slice(0, 120);
    return knSave({ zone: "mine", type: "note", title, summary: a.text.length > title.length ? a.text : "", tags: a.tags || [] }, a.text);
  },
});

tool("search_knowledge", {
  description: "Search the owner's Knowledge page by keyword and return the best matching passages with the item, the page number and a snippet, so you can answer a question from the text and cite the page. Try the owner's own wording and the document's language (many documents are German), and search again with other words if nothing comes back. Zones the owner has kept from Claude are not searched; the result says which.",
  inputSchema: z.object({
    query: z.string().min(2).max(200), zone: z.enum(KN_ZONES).optional(), type: z.string().max(40).optional(), limit: z.number().int().min(1).max(30).optional(),
  }),
  handler: async (a: { query: string; zone?: string; type?: string; limit?: number }) => {
    const allowed = await knAllowed(), limit = a.limit || 12;
    const hits = await db.from("knowledge_chunks").select("item_id,page,content").eq("user_id", OWNER).textSearch("fts", a.query, { type: "websearch", config: "simple" }).limit(80);
    if (hits.error) return fail(hits.error.message + KN_HINT);
    const like = "%" + a.query.replace(/[%_\\]/g, "\\$&") + "%";
    const titled = await knItems("id").eq("user_id", OWNER).is("archived_at", null).or("title.ilike." + like.replace(/,/g, " ") + ",summary.ilike." + like.replace(/,/g, " ")).limit(20);
    const ids = Array.from(new Set([...(hits.data || []).map((h) => h.item_id), ...((titled.data || []).map((t) => t.id))]));
    if (!ids.length) return ok({ passages: [], note: "nothing matched; try other words or the document's language" });
    const items = await knItems("*").eq("user_id", OWNER).is("archived_at", null).in("id", ids);
    if (items.error) return fail(items.error.message);
    // deno-lint-ignore no-explicit-any
    const byId: Record<string, any> = {}; let hidden = 0;
    for (const it of items.data || []) { if (!knCan(it, allowed)) { hidden++; continue; } if (a.zone && it.zone !== a.zone) continue; if (a.type && it.type !== a.type) continue; byId[it.id] = it; }
    const words = a.query.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
    const snip = (text: string) => { const low = text.toLowerCase(); let at = -1; for (const w of words) { at = low.indexOf(w); if (at >= 0) break; } const from = Math.max(0, at - 160); return (from > 0 ? "…" : "") + text.slice(from, from + 420).trim() + (from + 420 < text.length ? "…" : ""); };
    // deno-lint-ignore no-explicit-any
    const passages: any[] = [];
    for (const h of hits.data || []) { const it = byId[h.item_id]; if (it && !knNoText(it) && passages.length < limit) passages.push({ itemId: it.id, title: it.title, zone: it.zone, type: it.type, page: h.page, snippet: snip(h.content) }); }
    for (const t of titled.data || []) { const it = byId[t.id]; if (it && passages.length < limit && !passages.some((p) => p.itemId === it.id)) passages.push({ itemId: it.id, title: it.title, zone: it.zone, type: it.type, page: null, snippet: it.summary || it.why || "", webUrl: it.web_url || undefined, path: it.remote_path || undefined }); }
    return ok({ passages, note: hidden ? hidden + " matching item(s) are in zones kept from Claude. " + knKept(KN_ZONES.filter((z) => !allowed.includes(z))) : undefined });
  },
});

tool("get_knowledge_item", {
  description: "One Knowledge item in full: its details and its text by page (for documents, books and papers). Pass page to read around one page.",
  inputSchema: z.object({ id: z.string(), page: z.number().int().min(1).optional().describe("return only this page and its neighbours") }),
  handler: async (a: { id: string; page?: number }) => {
    const r = await knItems("*").eq("id", a.id).eq("user_id", OWNER).maybeSingle();
    if (r.error) return fail(r.error.message + KN_HINT);
    if (!r.data) return fail("no knowledge item with that id");
    const allowed = await knAllowed();
    if (!knCan(r.data, allowed)) return fail(knKept([r.data.zone]));
    if (knNoText(r.data)) { await knTrace("read", a.id, null, r.data.title); return ok({ ...knSlim(r.data), archived: !!r.data.archived_at, passages: [], note: "Links only: the owner shares this file's name, path, dates and link, not its text. Open it with webUrl." }); }
    let q = db.from("knowledge_chunks").select("page,content").eq("item_id", a.id).eq("user_id", OWNER).order("page", { ascending: true, nullsFirst: true });
    if (a.page) q = q.gte("page", Math.max(1, a.page - 1)).lte("page", a.page + 1);
    const c = await q.limit(40);
    await knTrace("read", a.id, null, r.data.title);
    return ok({ ...knSlim(r.data), archived: !!r.data.archived_at, passages: (c.data || []).map((x) => ({ page: x.page, text: x.content })), truncated: (c.data || []).length === 40 });
  },
});

// ---- the Knowledge spider: Claude reading, grouping and linking, visible on the page ----
async function knTrace(action: string, itemId: string | null, otherId: string | null, note: string) {
  await db.from("knowledge_agent_events").insert({ user_id: OWNER, action, item_id: itemId, other_id: otherId, note: String(note || "").slice(0, 300) });
}
async function knTopicId(zone: string, name: string): Promise<string | null> {
  const f = await db.from("knowledge_topics").select("id").eq("user_id", OWNER).eq("zone", zone).eq("name", name).maybeSingle();
  if (f.data) return f.data.id;
  const i = await db.from("knowledge_topics").insert({ user_id: OWNER, zone, name }).select("id").single();
  return i.data ? i.data.id : null;
}

tool("map_knowledge", {
  description: "The whole Knowledge page at a glance, for sorting it: every item Claude may read (id, title, zone, type, topic, folder, tags, a short summary, whether it has text to read) and the links between them. Start here before reading items with get_knowledge_item and grouping them with cluster_knowledge and link (kind knowledge). Zones the owner keeps from Claude are only counted. OneDrive files come as a list of folders (file count, newest change, a few sample titles); pass folder to list that folder's files with id, title, type, modified date, path and webUrl (get_knowledge_item gives one file).",
  inputSchema: z.object({ folder: z.string().max(300).optional().describe("only OneDrive files whose folder starts with this, with path and webUrl") }),
  handler: async (a: { folder?: string }) => {
    const allowed = await knAllowed();
    const [it, tp, ed, ch] = await Promise.all([
      knItems("*").eq("user_id", OWNER).is("archived_at", null).order("created_at", { ascending: false }).limit(3000),
      db.from("knowledge_topics").select("id,name").eq("user_id", OWNER),
      db.from("knowledge_edges").select("from_id,to_id,kind").eq("user_id", OWNER).limit(2000),
      db.from("knowledge_chunks").select("item_id").eq("user_id", OWNER).limit(20000),
    ]);
    if (it.error) return fail(it.error.message + KN_HINT);
    const tn: Record<string, string> = {}; for (const t of tp.data || []) tn[t.id] = t.name;
    const withText = new Set((ch.data || []).map((c) => c.item_id));
    const rows = it.data || [], shown = rows.filter((r) => knCan(r, allowed)), ids = new Set(shown.map((r) => r.id));
    // what stays hidden, and why: counts only, never names
    const hz: Record<string, number> = {}; for (const r of rows) if (!knCan(r, allowed)) hz[r.zone] = (hz[r.zone] || 0) + 1;
    const [pv, src] = await Promise.all([
      db.from("knowledge_items").select("id", { count: "exact", head: true }).eq("user_id", OWNER).is("archived_at", null).eq("privacy", "private"),
      db.from("knowledge_sources").select("id,privacy,zone,privacy_overrides").eq("user_id", OWNER).is("archived_at", null),
    ]);
    const hidden: { what: string; items: number; why: string }[] = Object.keys(hz).map((z2) => ({ what: "zone: " + ((KN_ZONE_NAME as Record<string, string>)[z2] || z2), items: hz[z2], why: "'Claude may read' is off for this zone (Knowledge page, Privacy and search)" }));
    if (pv.count) hidden.push({ what: "OneDrive files marked private", items: pv.count, why: "their source or subfolder is set to private, which never reaches Claude" });
    await knTrace("note", null, null, "Looking over " + shown.length + " items");
    // OneDrive files: grouped by folder and kept short, so several hundred files still fit in one answer
    const want = a.folder ? a.folder.replace(/^\/+|\/+$/g, "").toLowerCase() : null;
    // deno-lint-ignore no-explicit-any
    const groups: Record<string, any> = {};
    for (const r of shown) {
      if (!r.provider) continue;
      const p = String(r.remote_path || ""), dir = p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : String((r.meta || {}).folder || "");
      if (want != null && !dir.toLowerCase().startsWith(want)) continue;
      const g = groups[dir + "|" + r.zone + "|" + r.privacy] = groups[dir + "|" + r.zone + "|" + r.privacy] || { folder: dir, zone: r.zone, access: r.privacy === "index" ? "text" : "links only", files: [] };
      g.files.push({ id: r.id, title: r.title, type: r.type, modified: r.remote_modified_at ? String(r.remote_modified_at).slice(0, 10) : undefined, topic: r.topic_id ? tn[r.topic_id] || undefined : undefined, tags: (r.tags || []).length ? r.tags : undefined, hasText: (withText.has(r.id) && !knNoText(r)) || undefined, ...(want != null ? { path: p, webUrl: r.web_url || undefined } : {}) });
    }
    return { content: [{ type: "text" as const, text: JSON.stringify({
      items: want != null ? [] : shown.filter((r) => !r.provider).map((r) => ({ id: r.id, title: r.title, zone: r.zone, type: r.type, topic: r.topic_id ? tn[r.topic_id] || null : null, folder: (r.meta || {}).folder || null, tags: r.tags || [], summary: String(r.summary || r.why || "").slice(0, 240), hasText: withText.has(r.id), toSort: !!r.needs_sort })),
      oneDrive: Object.values(groups).sort((p, q) => String(p.folder).localeCompare(String(q.folder))).map((g) => want != null ? g : {
        folder: g.folder, zone: g.zone, access: g.access, files: g.files.length,
        newest: g.files.map((f: { modified?: string }) => f.modified || "").sort().pop() || undefined,
        sample: g.files.slice(0, 3).map((f: { title: string }) => f.title),
      }),
      next: want == null && Object.keys(groups).length ? "Call map_knowledge with folder set to one of these folders to list its files." : undefined,
      oneDriveFiles: shown.filter((r) => r.provider).length,
      links: (ed.data || []).filter((e) => ids.has(e.from_id) && ids.has(e.to_id)),
      keptFromClaude: rows.length - shown.length + (pv.count || 0),
      hidden,
      oneDriveSources: (src.data || []).map((x) => ({ id: x.id, privacy: x.privacy, zone: x.zone, privateSubfolders: Object.values(x.privacy_overrides || {}).filter((v) => v === "private").length })),
      truncated: rows.length === 3000 || undefined,
    }) }] };
  },
});

tool("cluster_knowledge", {
  description: "Put several Knowledge items into one topic (the page groups items by topic), optionally also into a folder. Use a short, plain topic name the owner would use, e.g. 'Housing & tenancy' or 'Remote sensing'. Reuse an existing topic name from map_knowledge when one fits. Items in zones kept from Claude are skipped.",
  inputSchema: z.object({ itemIds: z.array(z.string()).min(1).max(100), topic: z.string().min(2).max(60), folder: z.string().max(80).optional(), why: z.string().max(300).optional() }),
  handler: async (a: { itemIds: string[]; topic: string; folder?: string; why?: string }) => {
    const allowed = await knAllowed();
    const r = await knItems("id,zone,title,meta,provider,privacy").eq("user_id", OWNER).is("archived_at", null).in("id", a.itemIds);
    if (r.error) return fail(r.error.message + KN_HINT);
    let done = 0, skipped = 0;
    for (const it of r.data || []) {
      if (!knCan(it, allowed)) { skipped++; continue; }
      // deno-lint-ignore no-explicit-any
      const patch: Record<string, any> = { topic_id: await knTopicId(it.zone, a.topic.trim()), updated_at: new Date().toISOString() };
      if (a.folder) patch.meta = { ...(it.meta || {}), folder: a.folder.trim() };
      const up = await db.from("knowledge_items").update(patch).eq("id", it.id).eq("user_id", OWNER);
      if (!up.error) { done++; await knTrace("cluster", it.id, null, a.topic.trim() + (a.why ? " — " + a.why : "")); }
    }
    return ok({ ok: true, grouped: done, skipped, notFound: a.itemIds.length - (r.data || []).length, topic: a.topic.trim() });
  },
});

tool("link_knowledge", {
  description: "Connect two Knowledge items that belong together (one cites the other, an idea came from a book, two papers about the same flat, an author and their work). Say why in a few words; it is shown on the page. Linking the same pair twice does nothing.",
  inputSchema: z.object({ fromId: z.string(), toId: z.string(), why: z.string().max(200).optional() }),
  handler: async (a: { fromId: string; toId: string; why?: string }) => {
    if (a.fromId === a.toId) return fail("an item cannot be linked to itself");
    const allowed = await knAllowed();
    const r = await knItems("id,zone,title,provider,privacy").eq("user_id", OWNER).is("archived_at", null).in("id", [a.fromId, a.toId]);
    if (r.error) return fail(r.error.message + KN_HINT);
    if ((r.data || []).length !== 2) return fail("one or both items were not found");
    if ((r.data || []).some((x) => !knCan(x, allowed))) return fail(knKept((r.data || []).filter((x) => !knCan(x, allowed)).map((x) => x.zone)));
    const ins = await db.from("knowledge_edges").insert({ user_id: OWNER, from_id: a.fromId, to_id: a.toId, kind: "related" });
    if (ins.error && !/duplicate/i.test(ins.error.message)) return fail(ins.error.message);
    await knTrace("link", a.fromId, a.toId, a.why || "");
    return ok({ ok: true, alreadyLinked: !!ins.error });
  },
});

tool("spider_note", {
  description: "Leave a short line on the Knowledge page about what you are doing or what you found, e.g. 'Grouped 6 tenancy papers under Housing & tenancy'. Call it once at the end of a sorting pass with a one-sentence summary.",
  inputSchema: z.object({ text: z.string().min(2).max(300) }),
  handler: async (a: { text: string }) => { await knTrace("note", null, null, a.text); return ok({ ok: true }); },
});

// ---- Scanned documents: the spider reads the pictures ----
// Knowledge files whose pages have no text (scans the browser could not read, or skipped) are found here, their
// pages handed to Claude as pictures, and what Claude reads is saved as that item's text, so search and the web
// can use it. Files come from the planner's own storage (uploads, saved copies) or from OneDrive, read-only and
// only for folders set to "Index". Nothing is written to OneDrive; the text is kept in Supabase only.
const SCAN_EXT = /^(pdf|jpe?g|png)$/i;
// deno-lint-ignore no-explicit-any
const scanExt = (r: any) => String((r.meta && r.meta.ext) || (/\.([a-z0-9]+)$/i.exec(r.title || "") || [])[1] || "").toLowerCase();
// deno-lint-ignore no-explicit-any
const scanCurrent = (r: any) => { const s = r.meta && r.meta.scan_read; return s && (!r.remote_modified_at || s.at >= r.remote_modified_at) ? s : null; };
// deno-lint-ignore no-explicit-any
async function scanBytes(r: any): Promise<{ bytes?: Uint8Array; why?: string }> {
  const f = await db.from("knowledge_files").select("storage_path").eq("item_id", r.id).limit(1).maybeSingle();
  if (f.data && f.data.storage_path) {
    const d = await db.storage.from("knowledge").download(f.data.storage_path);
    if (d.data) return { bytes: new Uint8Array(await d.data.arrayBuffer()) };
  }
  if (r.provider === "onedrive") {
    if (r.privacy !== "index") return { why: "this OneDrive file is set to links only, so its content is never opened" };
    const res = await fetch(SUPABASE_URL + "/functions/v1/knowledge-onedrive/fetch", { method: "POST", headers: { "Content-Type": "application/json", "x-internal-key": SERVICE_KEY }, body: JSON.stringify({ itemId: r.id }) });
    if (!res.ok) { const j = await res.json().catch(() => ({})); return { why: j.error === "reconnect" ? "OneDrive needs to be reconnected: the owner presses Reconnect OneDrive on the Knowledge page" : String(j.error || "OneDrive returned " + res.status) }; }
    return { bytes: new Uint8Array(await res.arrayBuffer()) };
  }
  return { why: "no file is kept for this item, only its text" };
}
// deno-lint-ignore no-explicit-any
async function scanItem(id: string): Promise<{ r?: any; err?: ReturnType<typeof fail> }> {
  const q = await knItems("*").eq("id", id).eq("user_id", OWNER).is("archived_at", null).maybeSingle();
  if (q.error) return { err: fail(q.error.message + KN_HINT) };
  if (!q.data) return { err: fail("no open knowledge item with that id") };
  const allowed = await knAllowed();
  if (!knCan(q.data, allowed)) return { err: fail(knKept([q.data.zone])) };
  if (knNoText(q.data)) return { err: fail("Links only: the owner shares this file's name and link, not its content, so its pages are not opened.") };
  return { r: q.data };
}
const scanRange = (ps: number[]) => { const s = Array.from(new Set(ps)).sort((a, b) => a - b), out: string[] = []; for (let i = 0; i < s.length; i++) { let j = i; while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++; out.push(j > i ? s[i] + "–" + s[j] : String(s[i])); i = j; } return out.join(", "); };
tool("read_scans", {
  description: "Scanned documents in Knowledge, read by you. Three steps: (1) no id: lists items whose pages have no text or weak text (scans), most in need first. (2) id: returns up to 4 of its pages as pictures (default: the first pages without text; pass pages to choose) plus which pages still need reading. Read them carefully, keeping names, numbers, dates and amounts exact. (3) id + save: keeps what you read as that page's text, so search and the spider web can use it; pass done: true after the last page. Read-only for the files: nothing in OneDrive changes. Pages stored as fax-style or JPEG 2000 scans cannot be shown and are listed with the reason.",
  inputSchema: z.object({
    id: z.string().optional().describe("the knowledge item; leave out to list scans that need reading"),
    pages: z.array(z.number().int().min(1)).max(4).optional().describe("pages to return as pictures (1-based)"),
    save: z.array(z.object({ page: z.number().int().min(1), text: z.string().min(1).max(20000) })).max(8).optional().describe("the text you read, one entry per page"),
    done: z.boolean().optional().describe("with save: every page of this document has now been read"),
    folder: z.string().max(300).optional().describe("listing: only OneDrive files whose folder starts with this"),
    limit: z.number().int().min(1).max(100).optional(),
  }),
  // deno-lint-ignore no-explicit-any
  handler: async (a: any) => {
    // (1) the list
    if (!a.id) {
      const allowed = await knAllowed();
      const it = await knItems("id,title,zone,type,meta,provider,privacy,index_status,remote_path,remote_modified_at,web_url").eq("user_id", OWNER).is("archived_at", null).limit(3000);
      if (it.error) return fail(it.error.message + KN_HINT);
      // deno-lint-ignore no-explicit-any
      let cand = (it.data || []).filter((r: any) => knCan(r, allowed) && !knNoText(r) && (SCAN_EXT.test(scanExt(r)) || r.index_status === "failed") && !(scanCurrent(r) || {}).complete);
      if (a.folder) cand = cand.filter((r: any) => String(r.remote_path || "").toLowerCase().startsWith(String(a.folder).toLowerCase().replace(/^\/+/, "")));
      const ids = cand.map((r: any) => r.id), pagesOf: Record<string, Set<number>> = {}, chunksOf: Record<string, number> = {}, totalOf: Record<string, number> = {};
      for (let i = 0; i < ids.length; i += 150) {
        const part = ids.slice(i, i + 150);
        const [ch, fl] = await Promise.all([db.from("knowledge_chunks").select("item_id,page").eq("user_id", OWNER).in("item_id", part).limit(20000), db.from("knowledge_files").select("item_id,pages").in("item_id", part)]);
        for (const c of ch.data || []) { (pagesOf[c.item_id] = pagesOf[c.item_id] || new Set()).add(c.page || 1); chunksOf[c.item_id] = (chunksOf[c.item_id] || 0) + 1; }
        for (const f of fl.data || []) if (f.pages) totalOf[f.item_id] = f.pages;
      }
      const rows = cand.map((r: any) => {
        const has = pagesOf[r.id] ? pagesOf[r.id].size : 0, total = totalOf[r.id] || null, done = scanCurrent(r);
        let why = "", rank = 9;
        if (r.index_status === "failed") { why = "the browser could not read this file"; rank = 0; }
        else if (!has) { why = "no text at all (probably a scan)"; rank = 1; }
        else if (total && has < total * 0.8) { why = has + " of " + total + " pages have text"; rank = 2; }
        else if (/not read/i.test(String((r.meta && r.meta.note) || ""))) { why = "some scanned pages were skipped"; rank = 3; }
        // V2.9.8: text recognition keeps a confidence per page: only the poorly read pages are worth your reading
        else if (r.meta && r.meta.ocr && Array.isArray(r.meta.ocr.poor) && r.meta.ocr.poor.length) { why = "text recognition read page" + (r.meta.ocr.poor.length === 1 ? " " : "s ") + scanRange(r.meta.ocr.poor) + " poorly"; rank = 2; }
        else if (r.meta && r.meta.ocr && !Array.isArray(r.meta.ocr.poor)) { why = "its text came from quick OCR in the browser and may be weak"; rank = 5; }
        return why ? { id: r.id, title: r.title, zone: r.zone, type: r.type, folder: r.remote_path || (r.meta && r.meta.folder) || undefined, pages: total || undefined, pagesWithText: has, why, rank, readByClaude: done ? scanRange(done.pages || []) : undefined } : null;
      }).filter(Boolean).sort((x: any, y: any) => x.rank - y.rank).slice(0, a.limit || 30).map(({ rank: _r, ...x }: any) => x);
      return ok({ count: rows.length, items: rows, next: rows.length ? "Call read_scans with an id to see its pages." : "Nothing needs reading: every readable scan has text." });
    }
    const got = await scanItem(a.id); if (got.err) return got.err; const r = got.r;
    // (3) keep what was read
    if (a.save && a.save.length) {
      const pages: number[] = [];
      for (const s of a.save) {
        const text = String(s.text).trim(); if (!text) continue;
        await db.from("knowledge_chunks").delete().eq("item_id", r.id).eq("user_id", OWNER).eq("page", s.page);
        const parts: string[] = []; for (let i = 0; i < text.length; i += 4000) parts.push(text.slice(i, i + 4000));
        const ins = await db.from("knowledge_chunks").insert(parts.map((content) => ({ user_id: OWNER, item_id: r.id, page: s.page, content })));
        if (ins.error) return fail("could not save page " + s.page + ": " + ins.error.message);
        pages.push(s.page);
      }
      const prev = scanCurrent(r), all = Array.from(new Set([...(prev ? prev.pages || [] : []), ...pages])).sort((x, y) => x - y);
      const patch: Record<string, unknown> = { meta: { ...(r.meta || {}), scan_read: { pages: all, at: new Date().toISOString(), complete: !!a.done } } };
      if (r.provider === "onedrive" && r.index_status === "failed") patch.index_status = "indexed";
      if (!r.summary && a.save[0]) patch.summary = String(a.save[0].text).replace(/\s+/g, " ").trim().slice(0, 240);
      await db.from("knowledge_items").update(patch).eq("id", r.id).eq("user_id", OWNER);
      await knTrace("note", r.id, null, "Read and saved the text of scanned page" + (pages.length === 1 ? " " : "s ") + scanRange(pages) + " of “" + r.title + "”");
      return ok({ saved: pages, pagesReadSoFar: scanRange(all), complete: !!a.done, note: "The text is searchable now; the Knowledge page adds meaning search for it the next time it is open." });
    }
    // (2) the pages as pictures
    const f = await scanBytes(r); if (!f.bytes) return fail(f.why || "the file could not be opened");
    const img = imageFileMime(f.bytes);
    if (img) {
      if (f.bytes.length > MAX_IMAGE_BYTES) return fail("this picture is too large to pass on (" + Math.round(f.bytes.length / 1e5) / 10 + " MB)");
      await knTrace("read", r.id, null, "Reading the scan “" + r.title + "”");
      return { content: [{ type: "text" as const, text: JSON.stringify({ id: r.id, title: r.title, pageCount: 1, returned: [1], next: "Read it, then call read_scans with id and save: [{ page: 1, text }] and done: true." }) }, { type: "image" as const, data: b64(f.bytes), mimeType: img }] };
    }
    if (!isPdf(f.bytes)) return fail("this file is not a PDF or a picture, so it has no scanned pages to show");
    const doc = await openPdf(f.bytes); if (!doc) return fail("this PDF could not be opened (damaged or locked with a password)");
    const n = doc.getPageCount(), ch = await db.from("knowledge_chunks").select("page").eq("item_id", r.id).eq("user_id", OWNER).limit(20000);
    const withText = new Set((ch.data || []).map((c: { page: number | null }) => c.page || 1)), need: number[] = [];
    for (let p = 1; p <= n; p++) if (!withText.has(p)) need.push(p);
    // named pages as asked; otherwise walk the pages without text until 4 can be shown (looking at 12 at most)
    const pool = a.pages && a.pages.length ? a.pages.filter((p: number) => p <= n) : (need.length ? need : Array.from({ length: n }, (_, i) => i + 1)).slice(0, 12);
    const shots: ReturnType<typeof scanPages> = [];
    for (const p of pool) { const s1 = scanPages(doc, [p])[0]; shots.push(s1); if (shots.filter((x) => x.data).length >= 4) break; }
    const out: { type: "image"; data: string; mimeType: string }[] = [], returned: number[] = [], skipped: { page: number; why: string }[] = [];
    let total = 0;
    for (const s of shots) {
      if (!s.data || !s.mime) { skipped.push({ page: s.page, why: s.why || "no picture" }); continue; }
      if (total + s.data.length > 7_000_000) { skipped.push({ page: s.page, why: "left for the next call (size)" }); continue; }
      total += s.data.length; out.push({ type: "image", data: b64(s.data), mimeType: s.mime }); returned.push(s.page);
      if (s.why) skipped.push({ page: s.page, why: "shown, but " + s.why });
    }
    if (returned.length) await knTrace("read", r.id, null, "Reading scanned page" + (returned.length === 1 ? " " : "s ") + scanRange(returned) + " of “" + r.title + "”");
    const left = need.filter((p) => !returned.includes(p));
    return { content: [{ type: "text" as const, text: JSON.stringify({ id: r.id, title: r.title, pageCount: n, pagesWithText: withText.size, returned, skipped: skipped.length ? skipped : undefined, stillWithoutText: left.length ? scanRange(left) : "none", next: returned.length ? "Read the pictures in order, then call read_scans with id and save: [{ page, text }, …]" + (left.length ? "; then ask for the next pages." : " and done: true.") : "Nothing could be shown; see skipped." }) }, ...out] };
  },
});

// ---- The spider's web: a structure Claude weaves over the knowledge. Themes (inside themes), each item
// in one theme, and threads between items or themes, each with a reason. Stored as one JSON value on
// knowledge_settings.spider_map; the Knowledge page draws it as its first view, "Spider". Weaving only
// changes this structure, never the items. Items kept from Claude never enter it.
const SP_HINT = " (the web needs one new column first: run _Memory/migration_knowledge_spidermap.sql in the Supabase SQL editor)";
type SpTheme = { id: string; name: string; parent: string | null; why: string; items: string[] };
type SpThread = { from: string; to: string; why: string };
type SpMap = { version: 1; startedAt: string; updatedAt: string; summary: string; themes: SpTheme[]; threads: SpThread[]; previous?: unknown };
const SP_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const spOk = (d: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(d) }] });
const spEmpty = (): SpMap => { const t = new Date().toISOString(); return { version: 1, startedAt: t, updatedAt: t, summary: "", themes: [], threads: [] }; };
async function spLoad(): Promise<{ map?: SpMap; error?: string }> {
  const r = await db.from("knowledge_settings").select("spider_map").eq("user_id", OWNER).maybeSingle();
  if (r.error) return { error: r.error.message + (/spider_map/.test(r.error.message) ? SP_HINT : "") };
  // deno-lint-ignore no-explicit-any
  const m = r.data && (r.data as any).spider_map;
  return { map: m && Array.isArray(m.themes) ? m as SpMap : spEmpty() };
}
async function spSave(map: SpMap): Promise<string | null> {
  map.updatedAt = new Date().toISOString();
  const r = await db.from("knowledge_settings").upsert({ user_id: OWNER, spider_map: map, updated_at: map.updatedAt }, { onConflict: "user_id" });
  return r.error ? r.error.message + (/spider_map/.test(r.error.message) ? SP_HINT : "") : null;
}
const spFind = (m: SpMap, name: string) => m.themes.find((t) => t.name.toLowerCase() === String(name || "").trim().toLowerCase());
const spName = (m: SpMap, id: string | null) => (id && m.themes.find((t) => t.id === id)?.name) || null;
async function spAllowed(ids: string[]): Promise<{ ok: Set<string>; titles: Record<string, string>; error?: string }> {
  const want = Array.from(new Set(ids.filter((x) => SP_UUID.test(x)))), out = new Set<string>(), titles: Record<string, string> = {};
  if (!want.length) return { ok: out, titles };
  const allowed = await knAllowed();
  for (let i = 0; i < want.length; i += 200) {
    const r = await knItems("id,zone,title,provider,privacy").eq("user_id", OWNER).is("archived_at", null).in("id", want.slice(i, i + 200));
    if (r.error) return { ok: out, titles, error: r.error.message + KN_HINT };
    for (const x of r.data || []) if (knCan(x, allowed)) { out.add(x.id); titles[x.id] = x.title; }
  }
  return { ok: out, titles };
}
// "item:<id>" or "theme:<id>" from an item id or a theme name
async function spEnd(m: SpMap, ref: string): Promise<{ key?: string; label?: string; error?: string }> {
  if (SP_UUID.test(ref)) { const A = await spAllowed([ref]); if (A.error) return { error: A.error }; if (!A.ok.has(ref)) return { error: "item " + ref + " was not found or is kept from Claude" }; return { key: "item:" + ref, label: A.titles[ref] }; }
  const t = spFind(m, ref); if (!t) return { error: "no theme called '" + ref + "' and not an item id" };
  return { key: "theme:" + t.id, label: t.name };
}

tool("get_spider_web", {
  description: "The web the spider has woven over the Knowledge page so far: every theme (parent, reason, item count), the threads between items or themes, the summary, and items not in the web yet (id, title, folder) so you can place them. Call this first, so you extend the web instead of starting over. Pass theme to list that theme's items.",
  inputSchema: z.object({
    unplaced: z.number().int().min(0).max(300).optional().describe("how many items not yet in the web to list (default 60)"),
    theme: z.string().max(60).optional().describe("list this theme's items with their titles"),
  }),
  handler: async (a: { unplaced?: number; theme?: string }) => {
    const L = await spLoad(); if (L.error) return fail(L.error); const m = L.map!;
    const allowed = await knAllowed();
    const r = await knItems("id,zone,title,provider,privacy,meta,remote_path").eq("user_id", OWNER).is("archived_at", null).limit(3000);
    if (r.error) return fail(r.error.message + KN_HINT);
    // deno-lint-ignore no-explicit-any
    const vis = (r.data || []).filter((x: any) => knCan(x, allowed)), title: Record<string, string> = {};
    // deno-lint-ignore no-explicit-any
    vis.forEach((x: any) => { title[x.id] = x.title; });
    const placed = new Set<string>(); m.themes.forEach((t) => t.items.forEach((i) => { if (title[i]) placed.add(i); }));
    // deno-lint-ignore no-explicit-any
    const folderOf = (x: any) => x.remote_path ? String(x.remote_path).split("/").slice(0, -1).join("/") : (x.meta && x.meta.folder) || "";
    // deno-lint-ignore no-explicit-any
    const un = vis.filter((x: any) => !placed.has(x.id));
    const th = a.theme ? spFind(m, a.theme) : null;
    if (a.theme && !th) return fail("no theme called '" + a.theme + "'");
    const lab = (k: string) => k.startsWith("theme:") ? "theme " + (spName(m, k.slice(6)) || "?") : title[k.slice(5)] || "(an item kept from Claude)";
    return spOk({
      summary: m.summary || null, updatedAt: m.updatedAt, items: vis.length, inWeb: placed.size, notInWebYet: un.length,
      themes: m.themes.map((t) => ({ name: t.name, parent: spName(m, t.parent), why: t.why || undefined, items: t.items.filter((i) => title[i]).length })),
      threads: m.threads.map((t) => ({ from: lab(t.from), to: lab(t.to), why: t.why })),
      themeItems: th ? th.items.filter((i) => title[i]).map((i) => ({ id: i, title: title[i] })) : undefined,
      // deno-lint-ignore no-explicit-any
      unplaced: un.slice(0, a.unplaced ?? 60).map((x: any) => ({ id: x.id, title: x.title, folder: folderOf(x) || undefined })),
      hasPrevious: !!m.previous,
    });
  },
});

tool("weave_theme", {
  description: "Create or change one theme in the spider's web and place items in it. Leave parent out for a main theme, or name the theme it sits inside. An item lives in one theme, so placing it here takes it out of any other. Give a short reason the owner would understand. Use rename to rename. Only the web changes; the items themselves are never edited.",
  inputSchema: z.object({
    name: z.string().min(2).max(60),
    parent: z.string().max(60).optional().describe("the theme this one sits inside; an empty string moves it back to the top"),
    why: z.string().max(300).optional(),
    itemIds: z.array(z.string()).max(200).optional(),
    rename: z.string().min(2).max(60).optional(),
  }),
  handler: async (a: { name: string; parent?: string; why?: string; itemIds?: string[]; rename?: string }) => {
    const L = await spLoad(); if (L.error) return fail(L.error); const m = L.map!;
    let t = spFind(m, a.name), created = false;
    if (!t) {
      if (m.themes.length >= 150) return fail("the web already has 150 themes; fold some together first");
      t = { id: "t" + crypto.randomUUID().slice(0, 8), name: a.name.trim(), parent: null, why: "", items: [] }; m.themes.push(t); created = true;
    }
    const me = t;
    if (a.parent !== undefined) {
      if (!a.parent.trim()) me.parent = null;
      else {
        const p = spFind(m, a.parent); if (!p) return fail("no theme called '" + a.parent + "' yet; weave it first");
        for (let cur: SpTheme | undefined = p; cur; cur = cur.parent ? m.themes.find((x) => x.id === cur!.parent) : undefined) if (cur.id === me.id) return fail("that would put a theme inside itself");
        me.parent = p.id;
      }
    }
    if (a.rename) { const clash = spFind(m, a.rename); if (clash && clash.id !== me.id) return fail("a theme called '" + a.rename + "' already exists"); me.name = a.rename.trim(); }
    if (a.why !== undefined) me.why = a.why.trim();
    let added = 0, refused: string[] = [], first: string | null = null;
    if (a.itemIds && a.itemIds.length) {
      const A = await spAllowed(a.itemIds); if (A.error) return fail(A.error);
      refused = a.itemIds.filter((x) => !A.ok.has(x));
      m.themes.forEach((o) => { if (o.id !== me.id) o.items = o.items.filter((i) => !A.ok.has(i)); });
      A.ok.forEach((i) => { if (!first) first = i; if (!me.items.includes(i)) { me.items.push(i); added++; } });
    }
    const e = await spSave(m); if (e) return fail(e);
    await knTrace("cluster", first, null, "Web: " + me.name + (a.why ? " — " + a.why : ""));
    return spOk({ ok: true, theme: me.name, created, parent: spName(m, me.parent), items: me.items.length, added, refused: refused.length ? refused : undefined });
  },
});

tool("spin_thread", {
  description: "Spin a thread in the spider's web between two things that relate across themes: an item and an item, an item and a theme, or two themes. Pass an item id or a theme name for each end, and say why in a few words (shown on the page). Spinning the same pair again updates the reason.",
  inputSchema: z.object({ from: z.string().min(1), to: z.string().min(1), why: z.string().min(2).max(200) }),
  handler: async (a: { from: string; to: string; why: string }) => {
    const L = await spLoad(); if (L.error) return fail(L.error); const m = L.map!;
    const f = await spEnd(m, a.from); if (f.error) return fail(f.error);
    const t = await spEnd(m, a.to); if (t.error) return fail(t.error);
    if (f.key === t.key) return fail("a thread needs two different ends");
    const had = m.threads.find((x) => (x.from === f.key && x.to === t.key) || (x.from === t.key && x.to === f.key));
    if (had) had.why = a.why.trim(); else { if (m.threads.length >= 400) return fail("the web already has 400 threads"); m.threads.push({ from: f.key!, to: t.key!, why: a.why.trim() }); }
    const e = await spSave(m); if (e) return fail(e);
    const fi = f.key!.startsWith("item:") ? f.key!.slice(5) : null, ti = t.key!.startsWith("item:") ? t.key!.slice(5) : null;
    await knTrace("link", fi || ti, fi ? ti : null, "Thread: " + f.label + " ↔ " + t.label + " — " + a.why);
    return spOk({ ok: true, from: f.label, to: t.label, updated: !!had, threads: m.threads.length });
  },
});

tool("unweave", {
  description: "Take something out of the spider's web: a theme (its sub-themes move up to its parent, its items wait to be placed again), some items, or one thread (from and to). Only the web changes; nothing is archived or edited.",
  inputSchema: z.object({ theme: z.string().max(60).optional(), itemIds: z.array(z.string()).max(200).optional(), threadFrom: z.string().optional(), threadTo: z.string().optional() }),
  handler: async (a: { theme?: string; itemIds?: string[]; threadFrom?: string; threadTo?: string }) => {
    const L = await spLoad(); if (L.error) return fail(L.error); const m = L.map!; const did: string[] = [];
    if (a.theme) {
      const t = spFind(m, a.theme); if (!t) return fail("no theme called '" + a.theme + "'");
      m.themes.forEach((x) => { if (x.parent === t.id) x.parent = t.parent; });
      m.themes = m.themes.filter((x) => x.id !== t.id); m.threads = m.threads.filter((x) => x.from !== "theme:" + t.id && x.to !== "theme:" + t.id);
      did.push("theme " + t.name);
    }
    if (a.itemIds && a.itemIds.length) {
      const drop = new Set(a.itemIds);
      m.themes.forEach((x) => { x.items = x.items.filter((i) => !drop.has(i)); });
      m.threads = m.threads.filter((x) => !drop.has(x.from.slice(5)) && !drop.has(x.to.slice(5)));
      did.push(a.itemIds.length + " items");
    }
    if (a.threadFrom && a.threadTo) {
      const f = await spEnd(m, a.threadFrom), t = await spEnd(m, a.threadTo);
      if (f.error || t.error) return fail(f.error || t.error || "");
      const n = m.threads.length; m.threads = m.threads.filter((x) => !((x.from === f.key && x.to === t.key) || (x.from === t.key && x.to === f.key)));
      if (n !== m.threads.length) did.push("thread " + f.label + " ↔ " + t.label);
    }
    if (!did.length) return fail("say what to take out: theme, itemIds, or threadFrom with threadTo");
    const e = await spSave(m); if (e) return fail(e);
    return spOk({ ok: true, removed: did });
  },
});

tool("start_spider_web", {
  description: "Start a fresh web when the current structure no longer fits. The current web is kept as the previous one (one level back), so nothing is lost; the items are never touched. Usually you extend the web with weave_theme instead.",
  inputSchema: z.object({ reason: z.string().max(200).optional() }),
  handler: async (a: { reason?: string }) => {
    const L = await spLoad(); if (L.error) return fail(L.error); const m = L.map!;
    const fresh = spEmpty();
    if (m.themes.length || m.threads.length) fresh.previous = { savedAt: new Date().toISOString(), summary: m.summary, themes: m.themes, threads: m.threads };
    const e = await spSave(fresh); if (e) return fail(e);
    await knTrace("note", null, null, "Started a fresh web" + (a.reason ? ": " + a.reason : ""));
    return spOk({ ok: true, keptPrevious: !!fresh.previous });
  },
});

tool("finish_spider_web", {
  description: "Finish a weaving pass: two or three plain sentences on how the web is structured and why, shown at the top of the Spider view.",
  inputSchema: z.object({ summary: z.string().min(10).max(600) }),
  handler: async (a: { summary: string }) => {
    const L = await spLoad(); if (L.error) return fail(L.error); const m = L.map!;
    m.summary = a.summary.trim();
    const e = await spSave(m); if (e) return fail(e);
    await knTrace("note", null, null, a.summary.slice(0, 300));
    return spOk({ ok: true, themes: m.themes.length, threads: m.threads.length });
  },
});

tool("set_item_type", {
  description: "Change what a Knowledge item is (for example from 'document' to 'contract'). The zone follows from the type. Also clears the 'to sort' flag.",
  inputSchema: z.object({ id: z.string(), type: z.string().max(40) }),
  handler: async (a: { id: string; type: string }) => {
    const zone = knZoneOfType(a.type);
    if (!zone) return fail("unknown type; use one of: " + KN_ZONES.map((z) => KN_TYPES[z].join(", ")).join(", "));
    const up = await db.from("knowledge_items").update({ type: a.type, zone, needs_sort: false, updated_at: new Date().toISOString() }).eq("id", a.id).eq("user_id", OWNER).select("id");
    if (up.error) return fail(up.error.message + KN_HINT);
    if (!up.data || !up.data.length) return fail("no knowledge item with that id");
    return ok({ ok: true, id: a.id, zone, type: a.type });
  },
});

tool("list_recent_knowledge", {
  description: "What was added to the Knowledge page recently (default: the last 7 days), newest first. Items in zones kept from Claude are only counted.",
  inputSchema: z.object({ days: z.number().int().min(1).max(365).optional() }),
  handler: async (a: { days?: number }) => {
    const since = new Date(Date.now() - (a.days || 7) * 86400000).toISOString(), allowed = await knAllowed();
    const r = await knItems("*").eq("user_id", OWNER).is("archived_at", null).gte("created_at", since).order("created_at", { ascending: false }).limit(100);
    if (r.error) return fail(r.error.message + KN_HINT);
    const rows = r.data || [], shown = rows.filter((x) => knCan(x, allowed));
    return ok({ since, items: shown.map(knSlim), keptFromClaude: rows.length - shown.length, toSort: shown.filter((x) => x.needs_sort).length });
  },
});

// ============================ WRITE TOOLS ===================================
// These mirror the app's in-page Agent tools (executeAgentTool in index.html).
// Every insert sets user_id explicitly because the service-role client has no
// auth.uid() to fall back on for the column default.

tool("create_goal", {
  description: "Create a new goal.",
  inputSchema: z.object({
    title: z.string(),
    priority: z.enum(PRIORITIES),
    area: z.enum(AREA_INPUT).describe("the goal's primary area. " + AREA_GUIDE),
    due: z.string().optional().describe("YYYY-MM-DD; omit if ongoing or no due date"),
    ongoing: z.boolean().optional(),
    score_mode: z.enum(SCORE_MODES).optional().describe("how the 0-100 score is worked out; default tasks"),
    score: z.number().min(0).max(100).nullable().optional().describe("for score_mode manual (8.5/10 = 85)"),
    secondary_areas: z.array(z.enum(AREA_INPUT)).max(3).optional(),
    ...GOAL_MAP_FIELDS,
  }),
  handler: async (args: { title: string; priority: string; area: string; due?: string; ongoing?: boolean; score_mode?: string; score?: number | null; secondary_areas?: string[]; icon?: string | null; colour?: string | null }) => {
    if (args.icon && !WORK_ICON_KEYS.includes(args.icon)) return fail("unknown icon; keys: " + WORK_ICON_KEYS.join(", "));
    if (args.colour !== undefined) { const c = await colourFor("goal", null, args.colour); if (c.error) return fail(c.error); args.colour = c.hex ?? null; }
    const ongoing = !!args.ongoing, mode = args.score_mode || (args.score != null ? "manual" : undefined);
    const { data, error } = await safeWrite((p) => db.from("goals").insert(p).select().single(), {
      user_id: OWNER, title: args.title, priority: args.priority, category: args.area,
      due: ongoing ? null : (args.due || null), ongoing,
      ...(mode ? { score_mode: mode } : {}), ...(args.score !== undefined ? { score: args.score, score_history: scoreHist([], berlinToday(), args.score), score_updated_at: new Date().toISOString() } : {}),
      ...(args.secondary_areas ? { secondary_categories: args.secondary_areas.map(normArea) } : {}),
      ...(args.icon !== undefined ? { map_icon: args.icon || null } : {}), ...(args.colour !== undefined ? { colour: args.colour || null } : {}),
    });
    if (error) return fail(error.message);
    if (mode && mode !== "manual") await refreshGoalScores();
    return ok({ ok: true, id: data.id });
  },
});

tool("edit_goal", {
  description: "Edit an existing goal by id (or its exact title, which suits voice: \"give the fitness goal a date: end of June\"): title, priority, area, secondary areas, due date, its score (score_mode manual | sleep | workout | net_zero | tasks; score for manual), its Work map badge (icon), identity colour (colour), its card width in the trees (width: wider, narrower, normal or px), or its pillar (pillar: health, money, time, work, people, spirit or admin; a goal with no pillar shows under No pillar on Admin › Everything until it gets one). Only the fields you pass are changed.",
  inputSchema: z.object({
    id: z.string(),
    title: z.string().optional(),
    priority: z.enum(PRIORITIES).optional(),
    area: z.enum(AREA_INPUT).optional().describe(AREA_GUIDE),
    due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD").or(z.literal("")).nullable().optional().describe("YYYY-MM-DD; a date also ends 'ongoing', so the goal becomes a bar on Time › Future. Empty or null clears it"),
    ongoing: z.boolean().optional(),
    score_mode: z.enum(SCORE_MODES).optional().describe("manual | sleep | workout | net_zero | tasks"),
    score: z.number().min(0).max(100).nullable().optional().describe("sets a manual score (8.5/10 = 85); switches the goal to manual"),
    secondary_areas: z.array(z.enum(AREA_INPUT)).max(3).optional(),
    ...GOAL_MAP_FIELDS,
  }),
  handler: async (args: any) => {
    const patch: Record<string, unknown> = {};
    if (!/^[0-9a-f-]{36}$/i.test(String(args.id))) {   // a title instead of an id (voice): exactly one live goal may match
      const all = ((await owned("goals").is("archived_at", null)).data || []) as any[];
      const want = String(args.id).trim().toLowerCase(), hit = all.filter((g) => String(g.title || "").trim().toLowerCase() === want);
      const near = hit.length ? hit : all.filter((g) => String(g.title || "").toLowerCase().includes(want));
      if (near.length !== 1) return fail(near.length ? "more than one goal matches: " + near.slice(0, 5).map((g) => g.title).join(", ") : "no goal called " + args.id);
      args.id = near[0].id;
    }
    if (args.icon !== undefined) { if (args.icon && !WORK_ICON_KEYS.includes(args.icon)) return fail("unknown icon; keys: " + WORK_ICON_KEYS.join(", ")); patch.map_icon = args.icon || null; }
    if (args.width !== undefined) {   // V2.9.3: the goal card's width in the trees
      const cw = await db.from("goals").select("card_width").eq("id", args.id).eq("user_id", OWNER).maybeSingle();
      const rw = PPWork.resolveWidth(args.width, cw.data ? cw.data.card_width : null, "goal"); if (rw.error) return fail(rw.error); patch.card_width = rw.width;
    }
    let colourSaid: string | undefined;
    if (args.colour !== undefined) { const c = await colourFor("goal", args.id, args.colour); if (c.error) return fail(c.error); patch.colour = c.hex ?? null; colourSaid = c.said; }
    if (args.title !== undefined) patch.title = args.title;
    if (args.priority !== undefined) patch.priority = args.priority;
    if (args.area !== undefined) patch.category = args.area;
    if (args.due !== undefined) patch.due = args.due || null;
    if (args.due && args.ongoing === undefined) patch.ongoing = false;   // a date ends "ongoing"
    if (args.ongoing !== undefined) patch.ongoing = args.ongoing;
    if (args.ongoing === true) patch.due = null;
    if (args.secondary_areas !== undefined) patch.secondary_categories = args.secondary_areas.map(normArea);
    if (args.score_mode !== undefined) patch.score_mode = args.score_mode;
    if (args.score !== undefined) {
      if (!args.score_mode) patch.score_mode = "manual";
      const cur = await db.from("goals").select("score_history").eq("id", args.id).eq("user_id", OWNER).maybeSingle();
      patch.score = args.score; patch.score_history = scoreHist(cur.data && cur.data.score_history, berlinToday(), args.score); patch.score_updated_at = new Date().toISOString();
    }
    const { error } = await safeWrite((p) => db.from("goals").update(p).eq("id", args.id).eq("user_id", OWNER), patch);
    if (error) return fail(error.message);
    if (args.score_mode && args.score_mode !== "manual") await refreshGoalScores();
    return ok({ ok: true, id: args.id, ...(patch.card_width !== undefined ? { width: patch.card_width, width_note: patch.card_width == null ? "the normal width" : undefined } : {}), ...(patch.due !== undefined ? { due: patch.due, ongoing: patch.ongoing ?? undefined } : {}), ...(patch.colour !== undefined ? { colour: patch.colour, colour_said: colourSaid, colour_note: patch.colour ? undefined : "back to its automatic shade" } : {}) });
  },
});

tool("create_project", {
  description: "Create a new project, optionally attached to a goal.",
  inputSchema: z.object({
    title: z.string(),
    priority: z.enum(PRIORITIES),
    goalId: z.string().optional().describe("id of the parent goal; omit for no parent"),
    due: z.string().optional(),
    hours: z.number().optional(),
    areas: z.array(z.enum(AREA_INPUT)).optional().describe("the project's own area(s); omit to inherit the parent goal's area"),
  }),
  handler: async (args: any) => {
    const { data, error } = await safeWrite((p) => db.from("projects").insert(p).select().single(), {
      user_id: OWNER, goal_id: args.goalId || null, title: args.title, priority: args.priority,
      due: args.due || null, hours: args.hours || 0, done: false, categories: args.areas || [],
    });
    if (error) return fail(error.message);
    return ok({ ok: true, id: data.id });
  },
});

tool("edit_project", {
  description: "Edit an existing project by id. Also sets its pillar (pillar: health, money, time, work, people, spirit or admin; a project with no pillar shows under No pillar on Admin › Everything until it gets one), second_pillars, and its card width in the trees (width: wider, narrower, normal or px). Only the fields you pass are changed.",
  inputSchema: z.object({
    id: z.string(),
    title: z.string().optional(),
    goalId: z.string().optional(),
    priority: z.enum(PRIORITIES).optional(),
    due: z.string().optional(),
    hours: z.number().optional(),
    done: z.boolean().optional(),
    areas: z.array(z.enum(AREA_INPUT)).optional(),
  }),
  handler: async (args: any) => {
    const patch: Record<string, unknown> = {};
    if (args.title !== undefined) patch.title = args.title;
    if (args.goalId !== undefined) patch.goal_id = args.goalId || null;
    if (args.priority !== undefined) patch.priority = args.priority;
    if (args.due !== undefined) patch.due = args.due || null;
    if (args.hours !== undefined) patch.hours = args.hours;
    if (args.done !== undefined) patch.done = args.done;
    if (args.areas !== undefined) patch.categories = args.areas;
    const { error } = await safeWrite((p) => db.from("projects").update(p).eq("id", args.id).eq("user_id", OWNER), patch);
    if (error) return fail(error.message);
    return ok({ ok: true });
  },
});

tool("create_action", {
  description: "Create a new single-shot action (task), optionally attached to a goal or project and scheduled for a date. This is how you 'schedule something' for the user.",
  inputSchema: z.object({
    title: z.string(),
    type: z.enum(ACTION_TYPES),
    priority: z.enum(PRIORITIES),
    parentType: z.enum(["goal", "project", "none"]).describe("what this action hangs off of"),
    parentId: z.string().optional().describe("id of the parent goal or project; omit if parentType is none"),
    date: z.string().optional().describe("YYYY-MM-DD the action is scheduled for; omit for backlog"),
    timeOfDay: z.string().optional().describe("HH:MM 24h, optional"),
    durationMinutes: z.number().optional(),
    area: z.enum(AREA_INPUT).optional().describe("the action's own area; otherwise inferred from its parent. " + AREA_GUIDE),
    secondaryAreas: z.array(z.enum(AREA_INPUT)).optional().describe("other areas this action also touches"),
    isMilestone: z.boolean().optional().describe("mark it a milestone — a dated checkpoint rather than ordinary work"),
    isDecision: z.boolean().optional().describe("mark it a decision — a fork with a scenario canvas rather than a task. Add scenarios with scenario (action create)."),
    notes: z.string().optional().describe("longer free-form notes for the action's own page (Markdown)"),
    location: z.string().optional().describe("where it happens — an address or place name, geocoded for you and pinned on the Location map"),
    kind: z.enum(["task", "deadline", "block"]).optional().describe("task = something to tick off (default); deadline = a date something is due; block = time reserved, e.g. gym or deep work (no done state). For something that simply happens, use create_event."),
    estimateMinutes: z.number().int().min(1).max(1440).optional().describe("how long the task should take"),
    allDay: z.boolean().optional(),
    someday: z.boolean().optional().describe("park it: no date, never shown as open or late"),
    recurrence: CC_RECUR,
    reminders: CC_REMINDERS,
  }),
  handler: async (args: any) => {
    const pt = args.parentType || "none";
    const bad = ccCheck(args); if (bad) return fail(bad);
    if (args.recurrence && !args.date) return fail("a repeating item needs a first date");
    const kind = args.kind || (args.isMilestone ? "deadline" : "task");
    const extra = {
      kind, estimate_min: args.estimateMinutes || null, all_day: !!args.allDay, someday: !!args.someday,
      recurrence: args.recurrence || null, reminders: args.reminders || [],
    };
    // Sent twice? Update the open item with the same title, date and kind rather than adding another.
    const dup = await ccExisting("actions", args.title, args.date || null, kind);
    if (dup) {
      const patch: Record<string, unknown> = { priority: args.priority, recurrence: extra.recurrence, reminders: extra.reminders };
      if (args.timeOfDay !== undefined) patch.time_of_day = args.timeOfDay || null;
      if (args.durationMinutes !== undefined) patch.duration_minutes = args.durationMinutes;
      if (args.estimateMinutes !== undefined) patch.estimate_min = args.estimateMinutes;
      if (args.notes) patch.notes_md = args.notes;
      const up = await safeWrite((p) => db.from("actions").update(p).eq("id", dup.id).eq("user_id", OWNER), patch);
      if (up.error) return fail(up.error.message);
      return ok({ ok: true, id: dup.id, alreadyExisted: true });
    }
    const place = await resolvePlace({ address: args.location });
    if (place.error) return fail(place.error);
    const { data, error } = await safeWrite((p) => db.from("actions").insert(p).select().single(), {
      ...extra,
      user_id: OWNER, title: args.title, type: args.type, priority: args.priority,
      parent_type: pt, parent_id: pt === "none" ? null : (args.parentId || null),
      date: args.date || null, done: false, time_of_day: args.timeOfDay || null,
      duration_minutes: args.durationMinutes || null, category: args.area || null,
      secondary_categories: args.secondaryAreas || [],
      is_milestone: !!args.isMilestone || kind === "deadline", is_decision: !!args.isDecision,
      notes_md: args.notes || "",
      location_address: place.address, location_lat: place.lat, location_lng: place.lng,
      source: "claude",
    });
    if (error) return fail(error.message);
    return ok({ ok: true, id: data.id, lat: place.lat, lng: place.lng });
  },
});

tool("edit_action", {
  description: "Edit an existing action by id (reschedule, rename, re-prioritize, re-parent, mark done, set its pillar: health, money, time, work, people, spirit or admin; a task with no pillar and no project shows under No pillar on Admin › Everything until it gets one). Only the fields you pass are changed.",
  inputSchema: z.object({
    id: z.string(),
    title: z.string().optional(),
    type: z.enum(ACTION_TYPES).optional(),
    priority: z.enum(PRIORITIES).optional(),
    parentType: z.enum(["goal", "project", "none"]).optional(),
    parentId: z.string().optional(),
    date: z.string().optional().describe("YYYY-MM-DD; pass an empty string to clear the date"),
    timeOfDay: z.string().optional(),
    durationMinutes: z.number().optional(),
    area: z.enum(AREA_INPUT).optional().describe(AREA_GUIDE),
    secondaryAreas: z.array(z.enum(AREA_INPUT)).optional().describe("replaces the existing set"),
    isMilestone: z.boolean().optional(),
    notes: z.string().optional().describe("free-form notes for the action's own page (Markdown); replaces what's there"),
    done: z.boolean().optional(),
    kind: z.enum(["task", "deadline", "block"]).optional(),
    estimateMinutes: z.number().int().min(1).max(1440).optional(),
    someday: z.boolean().optional().describe("true parks it (clears the date); false brings it back to the backlog"),
    recurrence: CC_RECUR,
    reminders: CC_REMINDERS,
    allDay: z.boolean().optional(),
    muted: z.boolean().optional().describe("no reminders for this item"),
    skipDates: z.array(z.string().regex(CC_DAY)).max(200).optional().describe("for a repeating item: dates to leave out (replaces the existing list)"),
  }),
  handler: async (args: any) => {
    const patch: Record<string, unknown> = {};
    if (args.title !== undefined) patch.title = args.title;
    if (args.type !== undefined) patch.type = args.type;
    if (args.priority !== undefined) patch.priority = args.priority;
    if (args.parentType !== undefined) patch.parent_type = args.parentType;
    if (args.parentId !== undefined) patch.parent_id = args.parentType === "none" ? null : (args.parentId || null);
    if (args.date !== undefined) patch.date = args.date || null;
    if (args.timeOfDay !== undefined) patch.time_of_day = args.timeOfDay || null;
    if (args.durationMinutes !== undefined) patch.duration_minutes = args.durationMinutes;
    if (args.area !== undefined) patch.category = args.area;
    if (args.secondaryAreas !== undefined) patch.secondary_categories = args.secondaryAreas;
    if (args.isMilestone !== undefined) patch.is_milestone = args.isMilestone;
    if (args.notes !== undefined) patch.notes_md = args.notes;
    if (args.done !== undefined) patch.done = args.done;
    const bad = ccCheck(args); if (bad) return fail(bad);
    if (args.kind !== undefined) { patch.kind = args.kind; patch.is_milestone = args.kind === "deadline"; }
    if (args.estimateMinutes !== undefined) patch.estimate_min = args.estimateMinutes;
    if (args.allDay !== undefined) patch.all_day = args.allDay;
    if (args.someday !== undefined) { patch.someday = args.someday; if (args.someday) { patch.date = null; patch.time_of_day = null; } }
    if (args.recurrence !== undefined) patch.recurrence = args.recurrence || null;
    if (args.reminders !== undefined) patch.reminders = args.reminders;
    if (args.muted !== undefined) patch.muted = args.muted;
    if (args.skipDates !== undefined) patch.recurrence_exceptions = args.skipDates;
    if (Object.keys(patch).length === 0) return fail("nothing to update — pass at least one field");
    const { error } = await safeWrite((p) => db.from("actions").update(p).eq("id", args.id).eq("user_id", OWNER), patch);
    if (error) return fail(error.message);
    return ok({ ok: true });
  },
});

tool("complete_action", {
  description: "Mark an action done (or not done). Convenience wrapper over edit_action.",
  inputSchema: z.object({
    id: z.string(),
    done: z.boolean().optional().describe("defaults to true"),
    occurrenceDate: z.string().regex(CC_DAY, "use YYYY-MM-DD").optional().describe("for a repeating action: which date to tick off (defaults to today, Berlin)"),
    doneDate: z.string().regex(CC_DAY, "use YYYY-MM-DD").optional().describe("for a one-off action: the day it was really done (default today); also corrects the done date of a done action"),
  }),
  handler: async (args: { id: string; done?: boolean; occurrenceDate?: string; doneDate?: string }) => {
    const cur = await db.from("actions").select("recurrence,recurrence_done").eq("id", args.id).eq("user_id", OWNER).maybeSingle();
    if (cur.data && cur.data.recurrence) {
      // A repeating action is ticked off per date; the series itself stays open.
      const d = args.occurrenceDate || berlinToday(), list: string[] = (cur.data.recurrence_done || []).filter((x: string) => x !== d);
      if (args.done !== false) list.push(d);
      const up = await db.from("actions").update({ recurrence_done: list }).eq("id", args.id).eq("user_id", OWNER);
      if (up.error) return fail(up.error.message);
      return ok({ ok: true, repeating: true, date: d, done: args.done !== false });
    }
    if (args.doneDate && args.doneDate > berlinToday()) return fail("the done date can't be in the future");
    const isDone = args.done === undefined ? true : args.done, at = isDone ? (args.doneDate ? doneAtDay(args.doneDate) : new Date().toISOString()) : null;
    const { error } = await safeWrite((p) => db.from("actions").update(p).eq("id", args.id).eq("user_id", OWNER), { done: isDone, done_at: at });   // done_at: when it was ticked (cleared when unticked)
    if (error) return fail(error.message);
    return ok({ ok: true, done: isDone, done_at: at });
  },
});

// ---- Events ----------------------------------------------------------------

tool("set_main_thing", {
  description: "Choose the one action shown large on the Today page for a day (defaults to today, Berlin time). Replaces any earlier choice for that day. Pass clear=true to go back to the automatic choice.",
  inputSchema: z.object({
    id: z.string().optional().describe("the action; omit only with clear=true"),
    date: z.string().optional().describe("YYYY-MM-DD; defaults to today in Berlin"),
    clear: z.boolean().optional(),
  }),
  handler: async (args: { id?: string; date?: string; clear?: boolean }) => {
    if (!args.id && !args.clear) return fail("pass id, or clear=true");
    const date = args.date || berlinToday();
    const off = await db.from("actions").update({ focus_date: null }).eq("user_id", OWNER).eq("focus_date", date);
    if (off.error) return fail(off.error.message);
    if (args.clear) return ok({ ok: true, date, cleared: true });
    const { error } = await db.from("actions").update({ focus_date: date }).eq("id", args.id).eq("user_id", OWNER);
    if (error) return fail(error.message);
    return ok({ ok: true, date });
  },
});

tool("archive_action", {
  description: "Archive an action that is no longer relevant, or restore one with archived=false. Archived actions disappear from every list but are never deleted.",
  inputSchema: z.object({ id: z.string(), archived: z.boolean().optional().describe("defaults to true") }),
  handler: async (args: { id: string; archived?: boolean }) => {
    const archived = args.archived === undefined ? true : args.archived;
    const { error } = await db.from("actions").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", args.id).eq("user_id", OWNER);
    if (error) return fail(error.message);
    return ok({ ok: true, archived });
  },
});

tool("create_event", {
  description:
    "Create an event — something that HAPPENS at a time (a meeting, an appointment, a trip). Use this rather than create_action when there is nothing to complete: an event has no done state and no priority. If the user needs to DO something, that's an action.",
  inputSchema: z.object({
    title: z.string(),
    date: z.string().optional().describe("YYYY-MM-DD when it happens"),
    timeOfDay: z.string().optional().describe("HH:MM 24h, optional"),
    durationMinutes: z.number().optional(),
    area: z.enum(AREA_INPUT).optional().describe("the event's primary area. " + AREA_GUIDE),
    secondaryAreas: z.array(z.enum(AREA_INPUT)).optional(),
    location: z.string().optional().describe("where it happens — an address or place name, geocoded for you and pinned on the Location map"),
    linkedPeopleIds: z.array(z.string()).optional().describe("ids from list (kind people) — who it's with"),
    notes: z.string().optional(),
    allDay: z.boolean().optional(),
    recurrence: CC_RECUR,
    reminders: CC_REMINDERS,
  }),
  handler: async (args: any) => {
    const bad = ccCheck(args); if (bad) return fail(bad);
    if (args.recurrence && !args.date) return fail("a repeating item needs a first date");
    const dup = await ccExisting("events", args.title, args.date || null, "event");
    if (dup) {
      const patch: Record<string, unknown> = { recurrence: args.recurrence || null, reminders: args.reminders || [] };
      if (args.timeOfDay !== undefined) patch.time_of_day = args.timeOfDay || null;
      if (args.durationMinutes !== undefined) patch.duration_minutes = args.durationMinutes;
      if (args.notes) patch.notes_md = args.notes;
      const up = await safeWrite((p) => db.from("events").update(p).eq("id", dup.id).eq("user_id", OWNER), patch);
      if (up.error) return fail(up.error.message);
      return ok({ ok: true, id: dup.id, alreadyExisted: true });
    }
    const place = await resolvePlace({ address: args.location });
    if (place.error) return fail(place.error);
    const { data, error } = await safeWrite((p) => db.from("events").insert(p).select().single(), {
      all_day: !!args.allDay, recurrence: args.recurrence || null, reminders: args.reminders || [],
      user_id: OWNER, title: args.title, date: args.date || null,
      time_of_day: args.timeOfDay || null, duration_minutes: args.durationMinutes || null,
      category: args.area || null, secondary_categories: args.secondaryAreas || [],
      location_address: place.address, location_lat: place.lat, location_lng: place.lng,
      linked_people_ids: args.linkedPeopleIds || [], notes_md: args.notes || "",
      source: "claude",
    });
    if (error) return fail(error.message + " (has migration_events.sql been run?)");
    return ok({ ok: true, id: data.id, lat: place.lat, lng: place.lng });
  },
});

tool("edit_event", {
  description: "Edit an existing event by id (reschedule, rename, move). Only the fields you pass are changed.",
  inputSchema: z.object({
    id: z.string(),
    title: z.string().optional(),
    date: z.string().optional().describe("YYYY-MM-DD; pass an empty string to clear it"),
    timeOfDay: z.string().optional().describe("HH:MM 24h; pass an empty string to clear it"),
    durationMinutes: z.number().optional(),
    area: z.enum(AREA_INPUT).optional().describe(AREA_GUIDE),
    secondaryAreas: z.array(z.enum(AREA_INPUT)).optional().describe("replaces the existing set"),
    location: z.string().optional().describe("new address or place name, geocoded for you; pass an empty string to remove the location"),
    linkedPeopleIds: z.array(z.string()).optional().describe("replaces the existing set"),
    notes: z.string().optional(),
    recurrence: CC_RECUR,
    reminders: CC_REMINDERS,
    allDay: z.boolean().optional(),
    muted: z.boolean().optional().describe("no reminders for this item"),
    skipDates: z.array(z.string().regex(CC_DAY)).max(200).optional().describe("for a repeating item: dates to leave out (replaces the existing list)"),
  }),
  handler: async (args: any) => {
    const patch: Record<string, unknown> = {};
    if (args.title !== undefined) patch.title = args.title;
    if (args.date !== undefined) patch.date = args.date || null;
    if (args.timeOfDay !== undefined) patch.time_of_day = args.timeOfDay || null;
    if (args.durationMinutes !== undefined) patch.duration_minutes = args.durationMinutes;
    if (args.area !== undefined) patch.category = args.area;
    if (args.secondaryAreas !== undefined) patch.secondary_categories = args.secondaryAreas;
    if (args.location !== undefined) {
      if (!args.location) {
        // Clearing the address clears the coordinates with it — leaving a stale pin behind
        // for an address the user just removed is worse than removing both.
        patch.location_address = null; patch.location_lat = null; patch.location_lng = null;
      } else {
        const place = await resolvePlace({ address: args.location });
        if (place.error) return fail(place.error);
        patch.location_address = place.address; patch.location_lat = place.lat; patch.location_lng = place.lng;
      }
    }
    if (args.linkedPeopleIds !== undefined) patch.linked_people_ids = args.linkedPeopleIds;
    if (args.notes !== undefined) patch.notes_md = args.notes;
    const bad = ccCheck(args); if (bad) return fail(bad);
    if (args.allDay !== undefined) patch.all_day = args.allDay;
    if (args.recurrence !== undefined) patch.recurrence = args.recurrence || null;
    if (args.reminders !== undefined) patch.reminders = args.reminders;
    if (args.muted !== undefined) patch.muted = args.muted;
    if (args.skipDates !== undefined) patch.recurrence_exceptions = args.skipDates;
    if (Object.keys(patch).length === 0) return fail("nothing to update — pass at least one field");
    const { error } = await safeWrite((p) => db.from("events").update(p).eq("id", args.id).eq("user_id", OWNER), patch);
    if (error) return fail(error.message);
    return ok({ ok: true });
  },
});

// ---- Decisions and their scenarios -----------------------------------------

tool("set_action_decision", {
  description:
    "Flag an action as a DECISION (or clear the flag), which gives it a scenario canvas in the app. Turning it off only hides the canvas — the scenarios are kept, and turning it back on restores them.",
  inputSchema: z.object({
    id: z.string().describe("the action's id"),
    isDecision: z.boolean().optional().describe("defaults to true"),
  }),
  handler: async (args: { id: string; isDecision?: boolean }) => {
    const { error } = await safeWrite(
      (p) => db.from("actions").update(p).eq("id", args.id).eq("user_id", OWNER),
      { is_decision: args.isDecision === undefined ? true : args.isDecision },
    );
    if (error) return fail(error.message + " (has migration_action_scenarios.sql been run?)");
    return ok({ ok: true });
  },
});

tool("create_scenario", {
  description:
    "Add a scenario — one plausible future — to an action that's flagged as a decision. Weight each advantage and disadvantage 1-5 by HOW MUCH IT MATTERS, not how likely it is; the app ranks the branches by advantages minus disadvantages. Pass parentScenarioId to grow a branch from an existing scenario, which also draws the arrow between them. Placement on the canvas is automatic.",
  inputSchema: z.object({
    actionId: z.string().describe("the decision action's id"),
    title: z.string(),
    notes: z.string().optional().describe("a sentence or two on what actually happens if it goes this way"),
    advantages: z.array(WEIGHT_ENTRY).optional(),
    disadvantages: z.array(WEIGHT_ENTRY).optional(),
    parentScenarioId: z.string().optional().describe("branch from this scenario instead of starting a new root"),
  }),
  handler: async (args: any) => {
    const existingR = await owned("action_scenarios").eq("action_id", args.actionId);
    if (existingR.error) return fail(existingR.error.message + " (has migration_action_scenarios.sql been run?)");
    const existing = existingR.data || [];
    const parent = args.parentScenarioId ? existing.find((s) => s.id === args.parentScenarioId) : null;
    if (args.parentScenarioId && !parent) return fail("no scenario with id " + args.parentScenarioId + " on that decision");

    // Mirrors scenarioAutoPlace: a branch lands under its parent and to the right of
    // each sibling already there; a root fills the top row.
    let x: number, y: number;
    if (parent) {
      x = Number(parent.x) + (parent.links || []).length * SC_COL_W;
      y = Number(parent.y) + SC_ROW_H;
    } else {
      const linked = new Set<string>();
      existing.forEach((s) => (s.links || []).forEach((id: string) => linked.add(id)));
      x = SC_ORIGIN_X + existing.filter((s) => !linked.has(s.id)).length * SC_COL_W;
      y = SC_ORIGIN_Y;
    }

    const { data, error } = await safeWrite((p) => db.from("action_scenarios").insert(p).select().single(), {
      user_id: OWNER, action_id: args.actionId, title: args.title, notes: args.notes || "",
      advantages: normalizeWeights(args.advantages), disadvantages: normalizeWeights(args.disadvantages),
      links: [], x, y, position: existing.length,
    });
    if (error) return fail(error.message);

    if (parent) {
      const links = (parent.links || []).concat([data.id]);
      const lr = await safeWrite((p) => db.from("action_scenarios").update(p).eq("id", parent.id).eq("user_id", OWNER), { links });
      if (lr.error) return fail("scenario created (" + data.id + ") but linking it to its parent failed: " + lr.error.message);
    }
    return ok({ ok: true, id: data.id, netScore: scenarioNetScore(data) });
  },
});

tool("edit_scenario", {
  description:
    "Edit a scenario by id. Only the fields you pass are changed. Passing advantages or disadvantages REPLACES that whole list — read it back with get_decision first if you mean to add one entry rather than start over.",
  inputSchema: z.object({
    id: z.string(),
    title: z.string().optional(),
    notes: z.string().optional(),
    advantages: z.array(WEIGHT_ENTRY).optional().describe("replaces the whole list"),
    disadvantages: z.array(WEIGHT_ENTRY).optional().describe("replaces the whole list"),
  }),
  handler: async (args: any) => {
    const patch: Record<string, unknown> = {};
    if (args.title !== undefined) patch.title = args.title;
    if (args.notes !== undefined) patch.notes = args.notes;
    if (args.advantages !== undefined) patch.advantages = normalizeWeights(args.advantages);
    if (args.disadvantages !== undefined) patch.disadvantages = normalizeWeights(args.disadvantages);
    if (Object.keys(patch).length === 0) return fail("nothing to update — pass at least one field");
    const { error } = await safeWrite((p) => db.from("action_scenarios").update(p).eq("id", args.id).eq("user_id", OWNER), patch);
    if (error) return fail(error.message);
    return ok({ ok: true });
  },
});

tool("link_scenarios", {
  description:
    "Draw or remove a branching arrow between two scenarios of the same decision — 'this path leads to that one'. Refuses links that would close the hierarchy into a loop, the same guard the app applies.",
  inputSchema: z.object({
    fromId: z.string().describe("the scenario the arrow leaves"),
    toId: z.string().describe("the scenario the arrow points at"),
    remove: z.boolean().optional().describe("remove this link instead of adding it (default false)"),
  }),
  handler: async (args: { fromId: string; toId: string; remove?: boolean }) => {
    if (args.fromId === args.toId) return fail("a scenario can't link to itself");
    const fromR = await owned("action_scenarios").eq("id", args.fromId).maybeSingle();
    if (fromR.error) return fail(fromR.error.message);
    if (!fromR.data) return fail("no scenario with id " + args.fromId);
    const from = fromR.data;
    const links: string[] = from.links || [];

    if (args.remove) {
      if (links.indexOf(args.toId) === -1) return fail("those scenarios aren't linked");
      const { error } = await safeWrite((p) => db.from("action_scenarios").update(p).eq("id", from.id).eq("user_id", OWNER), { links: links.filter((id) => id !== args.toId) });
      if (error) return fail(error.message);
      return ok({ ok: true, removed: true });
    }

    const siblingsR = await owned("action_scenarios").eq("action_id", from.action_id);
    if (siblingsR.error) return fail(siblingsR.error.message);
    const all = siblingsR.data || [];
    if (!all.some((s) => s.id === args.toId)) return fail("both scenarios must belong to the same decision");
    if (links.indexOf(args.toId) !== -1) return fail("already linked");
    if (scenarioLinksTo(all, args.toId, args.fromId)) return fail("that would create a circular branch");
    const { error } = await safeWrite((p) => db.from("action_scenarios").update(p).eq("id", from.id).eq("user_id", OWNER), { links: links.concat([args.toId]) });
    if (error) return fail(error.message);
    return ok({ ok: true });
  },
});

tool("add_note", {
  description: "Add a new note (journal entry). Defaults the date to today.",
  inputSchema: z.object({
    text: z.string(),
    date: z.string().optional().describe("YYYY-MM-DD; defaults to today (Berlin)"),
    title: z.string().optional().describe("optional short heading"),
    priority: z.enum(PRIORITIES).optional(),
    areas: z.array(z.enum(AREA_INPUT)).optional().describe("optional area(s); a note can span more than one"),
    noteType: z.enum(NOTE_TYPES).optional()
      .describe("what kind of note this is (default reflection). Only 'reflection' gets sentiment analysis in the app — a reference or a decision record isn't a mood."),
    timeOfDay: z.string().optional().describe("HH:MM 24h, optional"),
    owner_asked: z.boolean().optional().describe("true ONLY when the owner asked for exactly this note in this conversation. Without it the note is stored as a journal suggestion the owner can accept on Spirit."),
  }),
  handler: async (args: any) => {
    // The journal is the owner's (Spirit brief): without the owner's explicit ask, a note becomes a suggestion, never an entry.
    if (args.owner_asked !== true) {
      const sg = await db.from("journal_suggestions").insert({ user_id: OWNER, date: args.date || berlinToday(), text: args.text, title: args.title || null, status: "pending", source: "claude" }).select("id").single();
      if (sg.error) return fail(sg.error.message);
      return ok({ ok: true, suggestion_id: sg.data.id, stored_as: "journal suggestion", note: "Not added to the journal: the owner can accept it on Spirit, or say yes (journal_suggestion accept). Pass owner_asked: true only when they asked for this exact note." });
    }
    const { data, error } = await safeWrite((p) => db.from("journal").insert(p).select().single(), {
      user_id: OWNER, date: args.date || todayUTC(), text: args.text,
      title: args.title || null, priority: args.priority || null,
      categories: args.areas || [], note_type: args.noteType || "reflection",
      time_of_day: args.timeOfDay || null, source: "claude",
    });
    if (error) return fail(error.message);
    return ok({ ok: true, id: data.id });
  },
});

tool("edit_note", {
  description: "Edit an existing note (journal entry) by id. Only the fields you pass are changed. (Sentiment tags and note-tag links are managed by the app and left untouched.)",
  inputSchema: z.object({
    id: z.string(),
    text: z.string().optional(),
    title: z.string().optional().describe("short heading; pass an empty string to clear it"),
    priority: z.enum(PRIORITIES).optional(),
    areas: z.array(z.enum(AREA_INPUT)).optional().describe("the note's area(s); replaces the existing set"),
    noteType: z.enum(NOTE_TYPES).optional(),
    date: z.string().optional().describe("YYYY-MM-DD"),
    timeOfDay: z.string().optional().describe("HH:MM 24h; pass an empty string to clear it"),
    owner_asked: z.boolean().optional().describe("required: true only when the owner asked for this change to their journal"),
  }),
  handler: async (args: any) => {
    if (args.owner_asked !== true) return fail("The journal is the owner's: change an entry only when they ask for it, then pass owner_asked: true.");
    const patch: Record<string, unknown> = {};
    if (args.text !== undefined) patch.text = args.text;
    if (args.title !== undefined) patch.title = args.title || null;
    if (args.priority !== undefined) patch.priority = args.priority;
    if (args.areas !== undefined) patch.categories = args.areas;
    if (args.noteType !== undefined) patch.note_type = args.noteType;
    if (args.date !== undefined) patch.date = args.date;
    if (args.timeOfDay !== undefined) patch.time_of_day = args.timeOfDay || null;
    if (Object.keys(patch).length === 0) return fail("nothing to update — pass at least one field");
    const { error } = await safeWrite((p) => db.from("journal").update(p).eq("id", args.id).eq("user_id", OWNER), patch);
    if (error) return fail(error.message);
    return ok({ ok: true });
  },
});

tool("create_person", {
  description: "Add a new person to the user's network.",
  inputSchema: z.object({
    name: z.string(),
    relationship: z.enum(RELATIONSHIPS),
    contact: z.string().optional(),
    notes: z.string().optional(),
    socialGroup: z.string().optional(),
  }),
  handler: async (args: any) => {
    const { data, error } = await safeWrite((p) => db.from("people").insert(p).select().single(), {
      user_id: OWNER, name: args.name, relationship: args.relationship,
      contact: args.contact || "", notes: args.notes || "", social_group: args.socialGroup || null,
    });
    if (error) return fail(error.message);
    return ok({ ok: true, id: data.id });
  },
});

tool("edit_person", {
  description: "Edit an existing person by id (or exact name): name, relationship, contact, notes, group, job, about (what they do), birthday (shows in People's Coming up), and V2.7 where they live: location (the text, e.g. 'Rome, Italy'), their home pin from homeAddress (geocoded server-side) or homeLat/homeLng, or homePlaceId (a saved place's id or name: their home pin then follows that place; null unlinks it). Only the fields you pass are changed. For things found online use save_person_research instead of notes.",
  inputSchema: z.object({
    id: z.string().describe("the person's id, or their name (must match exactly one person)"),
    location: z.string().max(160).nullable().optional().describe("V2.7: where they live, as text ('Rome, Italy'); null clears it"),
    homeAddress: z.string().max(300).nullable().optional().describe("V2.7: their home address; geocoded server-side when no homeLat/homeLng are given; null clears the home pin"),
    homeLat: z.number().min(-90).max(90).optional(), homeLng: z.number().min(-180).max(180).optional(),
    homePlaceId: z.string().max(160).nullable().optional().describe("V2.7: a saved place (id or name) that is their home; their pin follows it; null unlinks"),
    name: z.string().optional(),
    relationship: z.enum(RELATIONSHIPS).optional(),
    contact: z.string().optional(),
    notes: z.string().optional(),
    socialGroup: z.string().optional(),
    birthdayMonth: z.number().int().min(1).max(12).nullable().optional().describe("1-12; null clears the birthday"),
    birthdayDay: z.number().int().min(1).max(31).nullable().optional(),
    birthdayYear: z.number().int().min(1900).max(2100).nullable().optional(),
    job: z.string().max(160).nullable().optional().describe("what they work as; null clears it"),
    about: z.string().max(4000).nullable().optional().describe("what they do: work, projects, what they spend their time on; null clears it"),
  }),
  handler: async (args: any) => {
    const patch: Record<string, unknown> = {};
    // V2.7: an id or a name
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(String(args.id || ""))) { const fp = await findPerson(args.id); if (fp.error) return fail(fp.error); args.id = fp.person.id; }
    if (args.location !== undefined) patch.location = args.location ? String(args.location).trim() : null;
    let homeNote: string | undefined;
    if (args.homePlaceId !== undefined) {
      if (args.homePlaceId === null || args.homePlaceId === "") patch.home_place_id = null;
      else {
        const all = ((await owned("points_of_interest").is("archived_at", null)).data || []) as any[], key = String(args.homePlaceId).trim().toLowerCase();
        let hit = all.filter((p) => p.id === args.homePlaceId); if (!hit.length) hit = all.filter((p) => String(p.name).toLowerCase() === key); if (!hit.length) hit = all.filter((p) => String(p.name).toLowerCase().includes(key));
        if (hit.length !== 1) return fail(hit.length ? "more than one saved place matches \"" + args.homePlaceId + "\": " + hit.slice(0, 5).map((p) => p.name).join(", ") : "no saved place called \"" + args.homePlaceId + "\"");
        patch.home_place_id = hit[0].id; patch.home_lat = hit[0].lat; patch.home_lng = hit[0].lng; homeNote = "home pin follows the saved place " + hit[0].name;
      }
    }
    if (args.homeAddress !== undefined || (args.homeLat !== undefined && args.homeLng !== undefined)) {
      if (args.homeAddress === null && args.homeLat === undefined) { patch.home_address = null; patch.home_lat = null; patch.home_lng = null; patch.home_place_id = null; }
      else {
        const r = await resolvePlace({ address: args.homeAddress || undefined, lat: args.homeLat, lng: args.homeLng });
        if (r.error) return fail(r.error);
        patch.home_address = args.homeAddress || null; patch.home_lat = r.lat; patch.home_lng = r.lng; patch.home_place_id = null; homeNote = "home pin set" + (r.resolvedFrom ? " (" + r.resolvedFrom + ")" : "");
      }
    }
    if (args.job !== undefined) patch.job = args.job || null;
    if (args.about !== undefined) patch.about = args.about || null;
    if (args.birthdayMonth !== undefined) patch.birthday_month = args.birthdayMonth;
    if (args.birthdayDay !== undefined) patch.birthday_day = args.birthdayDay;
    if (args.birthdayYear !== undefined) patch.birthday_year = args.birthdayYear;
    if (args.name !== undefined) patch.name = args.name;
    if (args.relationship !== undefined) patch.relationship = args.relationship;
    if (args.contact !== undefined) patch.contact = args.contact;
    if (args.notes !== undefined) patch.notes = args.notes;
    if (args.socialGroup !== undefined) patch.social_group = args.socialGroup || null;
    const { error } = await safeWrite((p) => db.from("people").update(p).eq("id", args.id).eq("user_id", OWNER), patch);
    if (error) return fail(error.message);
    return ok({ ok: true, changed: Object.keys(patch).filter((k) => k !== "home_lat" && k !== "home_lng"), home: homeNote });
  },
});

// ---- People: how things are with someone ------------------------------------
// These write as the service role, so the activity log records them as "claude" and the app's
// Today page shows each change with an undo. Nothing here deletes: notes and links are archived.
const DAY_OPT = () => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD").optional().describe("YYYY-MM-DD; defaults to today (Berlin)");
const PERSON_REF = z.string().describe("the person's id, or their name (must match exactly one person)");
const QUALITY = ["strong", "ok", "weak", "strained", "conflict", "cut_off"] as const;
const ENERGY = ["nourishing", "neutral", "draining"] as const;
const CONTACT_KIND = ["call", "met", "message", "other"] as const;
const CIRCLE_NAMES = ["", "Inner", "Close", "Good", "Wider", "Outer"];
// deno-lint-ignore no-explicit-any
async function findPerson(ref: string): Promise<{ person?: any; error?: string }> {
  const r = String(ref || "").trim();
  if (!r) return { error: "Say which person: pass an id or a name." };
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(r)) {
    const { data, error } = await owned("people").eq("id", r).maybeSingle();
    if (error) return { error: error.message };
    return data ? { person: data } : { error: "No person with that id." };
  }
  const { data, error } = await owned("people").is("archived_at", null).ilike("name", "%" + r.replace(/[%_]/g, " ") + "%").limit(20);
  if (error) return { error: error.message };
  const rows = data || [], low = r.toLowerCase();
  const exact = rows.filter((p) => String(p.name).trim().toLowerCase() === low);
  if (exact.length === 1) return { person: exact[0] };
  if (rows.length === 1) return { person: rows[0] };
  if (!exact.length) {   // another name they go by (people.aliases, Data pass)
    const al = await owned("people").is("archived_at", null);
    const byAlias = ((al.data || []) as any[]).filter((p) => (p.aliases || []).some((x: string) => String(x).trim().toLowerCase() === low));
    if (byAlias.length === 1) return { person: byAlias[0] };
  }
  if (!rows.length) return { error: 'Nobody called "' + r + '" in People. Use list (kind people) to check the name, or create_person first.' };
  return { error: 'More than one person matches "' + r + '": ' + rows.map((p) => p.name + " (" + p.id + ")").join(", ") + ". Pass the id." };
}

/* Data pass 1.2: who a name in a day summary or a moment means. Full name or an alias (any case) first; then a unique
   first name. More than one fits: { candidates } — the caller stores the moment as "unmatched" and People asks
   "Who's this?". Never guessed. */
// deno-lint-ignore no-explicit-any
async function resolvePersonName(ref: string): Promise<{ person?: any; candidates?: any[]; none?: boolean }> {
  const r = String(ref || "").trim(); if (!r) return { none: true };
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(r)) { const one = await owned("people").eq("id", r).maybeSingle(); return one.data ? { person: one.data } : { none: true }; }
  // deno-lint-ignore no-explicit-any
  const all = (((await owned("people").is("archived_at", null)).data) || []) as any[], low = r.toLowerCase();
  const norm = (x: string) => String(x || "").trim().toLowerCase();
  const full = all.filter((p) => norm(p.name) === low || (p.aliases || []).some((a: string) => norm(a) === low));
  if (full.length === 1) return { person: full[0] };
  if (full.length > 1) return { candidates: full };
  const one = low.split(/\s+/).length === 1, first = one ? all.filter((p) => norm(p.name).split(/\s+/).includes(low)) : [];   // one word: any word of a name
  if (first.length === 1) return { person: first[0] };
  if (first.length > 1) return { candidates: first };
  return { none: true };
}
const MOMENT_TONE = ["positive", "neutral", "strained", "conflict"] as const;
/* one moment per mention; a real contact also moves last contact (so the old contact history keeps working) */
// deno-lint-ignore no-explicit-any
/* V2.4: planner changes (renamed, pinned to a band, a score override, merged, an alias) are not moments with a person:
   they go to the person's change history (kind 'change'), never to the Day page or the moments list. */
const PLANNER_CHANGE = /\b(renamed|pinned|unpinned|inner circle|band|score (override|set)|overrid|merged|alias(es)?|in the planner)\b/i;
async function addMoment(m: { person?: string; date?: string; summary: string; tone?: string; contact?: boolean; source: string; sourceId?: string | null }): Promise<any> {
  const date = m.date || berlinToday(), tone = (MOMENT_TONE as readonly string[]).includes(String(m.tone)) ? m.tone : "neutral";
  const who = await resolvePersonName(m.person || "");
  const kind = PLANNER_CHANGE.test(String(m.summary)) && !m.contact ? "change" : "moment";
  // the same person, the same day and nearly the same line: merge into the moment already there
  if (who.person) {
    // deno-lint-ignore no-explicit-any
    const same = (((await owned("person_moments").eq("person_id", who.person.id).eq("date", date).is("archived_at", null)).data) || []) as any[];
    const twin = same.find((x) => (x.kind || "moment") === kind && PPDay.nearSame(x.summary, m.summary));
    if (twin) {
      const upd: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (m.contact && !twin.is_contact) upd.is_contact = true;
      if (String(m.summary).trim().length > String(twin.summary).length) upd.summary = String(m.summary).trim().slice(0, 300);
      if (m.tone && m.tone !== twin.tone) upd.tone = tone;
      await db.from("person_moments").update(upd).eq("id", twin.id).eq("user_id", OWNER);
      return { id: twin.id, person: who.person.name, merged: true, tone, contact: !!(m.contact || twin.is_contact), kind };
    }
  }
  // deno-lint-ignore no-explicit-any
  const row: any = { user_id: OWNER, date, summary: String(m.summary).trim().slice(0, 300), tone, is_contact: !!m.contact, source: m.source, source_id: m.sourceId || null, kind };
  if (who.person) { row.person_id = who.person.id; row.status = "matched"; }
  else { row.person_id = null; row.status = "unmatched"; row.name_said = String(m.person || "").slice(0, 120); row.candidates = (who.candidates || []).map((p) => p.id).slice(0, 8); }
  const ins = await db.from("person_moments").insert(row).select().single();
  if (ins.error) return { error: ins.error.message };
  if (who.person && m.contact && (!who.person.last_contact_at || String(who.person.last_contact_at) <= date)) await db.from("people").update({ last_contact_at: date, last_contact_kind: "other" }).eq("id", who.person.id).eq("user_id", OWNER);
  return { id: ins.data.id, person: who.person ? who.person.name : null, unmatched: !who.person, candidates: (who.candidates || []).length, tone, contact: !!m.contact, kind: kind === "change" ? "change history (a planner change, not a moment)" : undefined };
}
tool("log_person_moment", {
  description: "Note a moment with someone: what happened, in one line, and how it felt (tone: positive, neutral, strained or conflict). The same person, day and nearly the same line is merged, not added twice. Planner changes (renamed, pinned to a band, a score override, merged) are kept as the person's change history, not as moments. With id: edit that moment, or archive: true to archive it. contact: true when the owner was actually in touch (talked, met, messaged): it also sets their last contact. It shows in the person's history on People, and recent strain or conflict marks the tie line. A name that fits more than one person (or nobody) is kept as unmatched and listed under \"Who's this?\" on People, never guessed. Only note what the owner said. Private like notes.",
  inputSchema: z.object({
    person: PERSON_REF.optional().describe("the person's id or name (not needed with id)"), summary: z.string().min(1).max(300).optional().describe("one line, plainly, in the owner's framing"),
    tone: z.enum(MOMENT_TONE).optional().describe("default neutral"), contact: z.boolean().optional(), date: DAY_OPT(),
    id: z.string().optional().describe("V2.4: edit this existing moment (its id from get_day or the person's history): only the fields you pass change; date moves it to another day"),
    archive: z.boolean().optional().describe("with id: archive the moment (hidden, restorable)"),
  }),
  // deno-lint-ignore no-explicit-any
  handler: async (a: any) => {
    if (a.id) {
      const f = await owned("person_moments").eq("id", a.id).maybeSingle();
      if (!f.data) return fail("no moment with that id");
      if (a.archive) { const u = await db.from("person_moments").update({ archived_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", a.id).eq("user_id", OWNER); return u.error ? fail(u.error.message) : ok({ ok: true, id: a.id, result: "archived" }); }
      const upd: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (a.summary) upd.summary = String(a.summary).trim().slice(0, 300);
      if (a.tone) upd.tone = a.tone; if (a.contact !== undefined) upd.is_contact = !!a.contact; if (a.date) upd.date = a.date;
      if (a.person) { const w = await resolvePersonName(a.person); if (!w.person) return fail("that name doesn't match exactly one person"); upd.person_id = w.person.id; upd.status = "matched"; upd.name_said = null; }
      const u = await db.from("person_moments").update(upd).eq("id", a.id).eq("user_id", OWNER).select().single();
      return u.error ? fail(u.error.message) : ok({ ok: true, id: a.id, result: "changed", moment: { date: u.data.date, line: u.data.summary, tone: u.data.tone, contact: u.data.is_contact } });
    }
    if (!a.person || !a.summary) return fail("a new moment needs person and summary");
    const r = await addMoment({ person: a.person, date: a.date, summary: a.summary, tone: a.tone, contact: a.contact, source: whoAmI() === "voice" ? "voice" : "claude" }); return r.error ? fail(r.error) : ok({ ok: true, ...r, note: r.unmatched ? "Kept as unmatched: the owner picks who it was under \"Who's this?\" on People." : undefined }); },
});

tool("set_person_situation", {
  description:
    "Record how things currently are with someone, in a sentence or three, as the user described it. It becomes the 'Current situation' on that person's panel in the People page; earlier notes stay as history. Use it whenever the user tells you something about where a relationship stands (a rift, a reconciliation, what someone is going through, what is open between them). Write it plainly in the user's own framing, no judgement, no scores. Do not use it for tasks: an open thread is an action linked to the person.",
  inputSchema: z.object({
    person: PERSON_REF,
    text: z.string().min(1).max(2000).describe("the situation, in plain words"),
    date: DAY_OPT(),
  }),
  handler: async (args: { person: string; text: string; date?: string }) => {
    const f = await findPerson(args.person);
    if (!f.person) return fail(f.error!);
    const { data, error } = await db.from("person_situations").insert({
      user_id: OWNER, person_id: f.person.id, text: args.text.trim(), noted_on: args.date || berlinToday(), author: "claude",
    }).select().single();
    if (error) return fail(error.message);
    return ok({ ok: true, id: data.id, person: f.person.name, notedOn: data.noted_on });
  },
});

tool("log_contact", {
  description:
    "Note that the user was in touch with someone (talked, met, messaged). Sets that person's last contact, which is what the People page uses for its gentle 'a little longer than your rhythm' signal. Defaults to today.",
  inputSchema: z.object({
    person: PERSON_REF,
    kind: z.enum(CONTACT_KIND).optional().describe("call, met, message or other (default other)"),
    date: DAY_OPT(),
  }),
  handler: async (args: { person: string; kind?: string; date?: string }) => {
    const f = await findPerson(args.person);
    if (!f.person) return fail(f.error!);
    const date = args.date || berlinToday();
    if (f.person.last_contact_at && f.person.last_contact_at > date) {
      return ok({ ok: true, unchanged: true, person: f.person.name, lastContactAt: f.person.last_contact_at, note: "A later contact is already noted, so nothing changed." });
    }
    const { error } = await db.from("people").update({ last_contact_at: date, last_contact_kind: args.kind || "other" }).eq("id", f.person.id).eq("user_id", OWNER);
    if (error) return fail(error.message);
    return ok({ ok: true, person: f.person.name, lastContactAt: date, kind: args.kind || "other" });
  },
});

tool("set_relationship", {
  description:
    "Change where someone stands with the user. Only the fields you pass change. closeness: 0–100, the owner's own number, which decides their band on People (inner 85+, close 65–84, good 40–64, wider 15–39, outer below 15), e.g. \"Sam is 95\". circle: 1 Inner, 2 Close, 3 Good, 4 Wider, 5 Outer; a circle given alone moves closeness to the middle of that band. quality: strong, ok, weak, strained, conflict, cut_off (cut_off takes the person off the map without archiving them). energy: nourishing, neutral or draining, meaning what the relationship does to the user's energy. rhythmDays: how often the user would like to be in touch (0 or null for no rhythm; only people with a rhythm can show as drifting). archived: true hides the person everywhere, false brings them back; nothing is ever deleted. Only set these from what the user actually said.",
  inputSchema: z.object({
    person: PERSON_REF,
    closeness: z.number().int().min(0).max(100).optional().describe("0–100, the owner's number"),
    score: z.number().int().min(0).max(100).nullable().optional().describe("V2.1: the owner's override of the connection score, 0–100 (\"Sam is 95\"); it wins over the calculated score and the band follows it unless a band pin says otherwise. null clears it, so the calculated score decides again. The same number as closeness."),
    circle: z.number().int().min(1).max(5).optional(),
    quality: z.enum(QUALITY).optional(),
    energy: z.enum(ENERGY).optional(),
    rhythmDays: z.number().int().min(0).max(3650).nullable().optional(),
    birthdayMonth: z.number().int().min(1).max(12).nullable().optional(),
    birthdayDay: z.number().int().min(1).max(31).nullable().optional(),
    inMemory: z.boolean().optional().describe("true for someone who has died: kept quietly, off the map"),
    archived: z.boolean().optional(),
  }),
  // deno-lint-ignore no-explicit-any
  handler: async (args: any) => {
    const f = await findPerson(args.person);
    if (!f.person) return fail(f.error!);
    const patch: Record<string, unknown> = {};
    if (args.score !== undefined && args.closeness === undefined) { if (args.score === null) { patch.closeness = null; patch.closeness_source = "calculated"; patch.closeness_set_at = new Date().toISOString(); } else { patch.closeness = args.score; patch.closeness_source = "owner"; patch.closeness_set_at = new Date().toISOString(); } }
    else if (args.closeness !== undefined) { patch.closeness = args.closeness; patch.closeness_source = "owner"; patch.closeness_set_at = new Date().toISOString(); }
    else if (args.circle !== undefined) { patch.closeness = PPPeopleScore.bandMid(args.circle); patch.closeness_source = "owner"; patch.closeness_set_at = new Date().toISOString(); }
    if (args.circle !== undefined && args.closeness === undefined) patch.circle = args.circle;
    if (args.quality !== undefined) patch.quality = args.quality;
    if (args.energy !== undefined) patch.energy = args.energy;
    if (args.rhythmDays !== undefined) patch.rhythm_days = args.rhythmDays || null;
    if (args.birthdayMonth !== undefined) patch.birthday_month = args.birthdayMonth;
    if (args.birthdayDay !== undefined) patch.birthday_day = args.birthdayDay;
    if (args.inMemory !== undefined) patch.in_memory = args.inMemory;
    if (args.archived !== undefined) patch.archived_at = args.archived ? (f.person.archived_at || new Date().toISOString()) : null;
    if (!Object.keys(patch).length) return fail("Nothing to change: pass at least one field.");
    const { data, error } = await db.from("people").update(patch).eq("id", f.person.id).eq("user_id", OWNER).select().single();
    if (error) return fail(error.message);
    return ok({ ok: true, person: data.name, closeness: data.closeness ?? null, score: data.closeness ?? null, scoreSetByYou: data.closeness != null && !!PPPeopleScore.MANUAL_SOURCES[data.closeness_source], pinnedBand: data.band_pin ? PPPeopleScore.closeName(data.band_pin) : null,
      band: data.band_pin ? PPPeopleScore.closeName(data.band_pin) : data.closeness != null ? PPPeopleScore.closeName(PPPeopleScore.closeBand(data.closeness)) : data.closeness_source === "calculated" ? "set by the calculated score" : null, circle: data.circle, circleName: CIRCLE_NAMES[data.circle] || null, quality: data.quality, energy: data.energy, rhythmDays: data.rhythm_days, archived: !!data.archived_at, inMemory: !!data.in_memory });
  },
});

tool("link_people", {
  description:
    "Record that two people in the user's network are connected, how (kind) and how things are between them (quality defaults to ok on a new link). kind: parent_of (personA is the parent of personB, unless parent names the other), spouse, partner (not married), ex_partner, sibling, other. Family kinds build the People page's family tree. Calling again updates the link; pass remove: true to take it away (archived, not deleted).",
  inputSchema: z.object({
    personA: PERSON_REF,
    personB: PERSON_REF,
    kind: z.enum(LINK_KINDS).optional(),
    parent: PERSON_REF.optional().describe("for parent_of: which of the two is the parent (default personA)"),
    quality: z.enum(QUALITY).optional(),
    note: z.string().max(500).optional(),
    remove: z.boolean().optional(),
  }),
  // deno-lint-ignore no-explicit-any
  handler: async (args: any) => {
    const fa = await findPerson(args.personA), fb = await findPerson(args.personB);
    if (!fa.person) return fail(fa.error!);
    if (!fb.person) return fail(fb.error!);
    if (fa.person.id === fb.person.id) return fail("Those are the same person.");
    const a = fa.person.id < fb.person.id ? fa.person.id : fb.person.id, b = a === fa.person.id ? fb.person.id : fa.person.id;
    if (args.remove) {
      const { error } = await db.from("person_links").update({ archived_at: new Date().toISOString() }).eq("user_id", OWNER).eq("person_a", a).eq("person_b", b).is("archived_at", null);
      if (error) return fail(error.message);
      return ok({ ok: true, removed: true, between: [fa.person.name, fb.person.name] });
    }
    const prev = await db.from("person_links").select("id,quality").eq("person_a", a).eq("person_b", b).maybeSingle();
    const row: Record<string, unknown> = { user_id: OWNER, person_a: a, person_b: b, quality: args.quality || (prev.data ? prev.data.quality : "ok"), archived_at: null };
    if (args.note !== undefined) row.note = args.note;
    if (args.kind !== undefined) {
      const dir = await linkDirection(args.kind, fa.person.id, fb.person.id, args.parent);
      if (dir.error) return fail(dir.error);
      row.kind = args.kind; row.from_person = dir.from;
    }
    const { data, error } = await safeWrite((p) => db.from("person_links").upsert(p, { onConflict: "person_a,person_b" }).select().single(), row);
    if (error) return fail(error.message);
    return ok({ ok: true, id: data.id, between: [fa.person.name, fb.person.name], quality: data.quality, kind: data.kind || null, parent: data.from_person ? (data.from_person === fa.person.id ? fa.person.name : fb.person.name) : null });
  },
});

tool("set_link_kind", {
  description: "Fix the kind of an existing link between two people without recreating it (note and quality stay). kind: parent_of (personA is the parent unless parent names the other), spouse, partner, ex_partner, sibling, other.",
  inputSchema: z.object({ personA: PERSON_REF, personB: PERSON_REF, kind: z.enum(LINK_KINDS), parent: PERSON_REF.optional() }),
  // deno-lint-ignore no-explicit-any
  handler: async (args: any) => {
    const fa = await findPerson(args.personA), fb = await findPerson(args.personB);
    if (!fa.person) return fail(fa.error!); if (!fb.person) return fail(fb.error!);
    const a = fa.person.id < fb.person.id ? fa.person.id : fb.person.id, b = a === fa.person.id ? fb.person.id : fa.person.id;
    const cur = await db.from("person_links").select("id").eq("user_id", OWNER).eq("person_a", a).eq("person_b", b).is("archived_at", null).maybeSingle();
    if (!cur.data) return fail("Those two are not linked yet; use link (kind people).");
    const dir = await linkDirection(args.kind, fa.person.id, fb.person.id, args.parent);
    if (dir.error) return fail(dir.error);
    const up = await db.from("person_links").update({ kind: args.kind, from_person: dir.from }).eq("id", cur.data.id).select().single();
    if (up.error) return fail(up.error.message + (/kind/.test(up.error.message) ? " (run _Memory/migration_people_link_kinds.sql)" : ""));
    return ok({ ok: true, link: { id: up.data.id, between: [fa.person.name, fb.person.name], kind: up.data.kind, parent: up.data.from_person ? (up.data.from_person === fa.person.id ? fa.person.name : fb.person.name) : null, note: up.data.note, quality: up.data.quality } });
  },
});
tool("get_family_tree", {
  description: "The family tree the People page draws, rooted at the user: grandparents, parents, siblings, partner, and each side (the father's and the mother's siblings) as family units with partners and children, down the generations. Built from typed links (parent_of, spouse, partner, sibling) and the father/mother/brother/sister/partner roles. Also lists relatives not yet connected, exes (hidden on the page by default) and people in memory. Use it to check the tree after changes.",
  inputSchema: z.object({}),
  handler: async () => {
    const [pp, ll] = await Promise.all([owned("people").is("archived_at", null), owned("person_links").is("archived_at", null)]);
    if (pp.error) return fail(pp.error.message);
    // deno-lint-ignore no-explicit-any
    const P: Record<string, any> = {}; (pp.data || []).forEach((p: any) => { P[p.id] = p; });
    // deno-lint-ignore no-explicit-any
    const L = (ll.data || []).filter((l: any) => P[l.person_a] && P[l.person_b] && l.kind);
    const other = (l: any, id: string) => l.person_a === id ? l.person_b : l.person_a;
    const rel = (id: string, kinds: string[]) => L.filter((l: any) => (l.person_a === id || l.person_b === id) && kinds.includes(l.kind)).map((l: any) => other(l, id));
    const children = (id: string) => L.filter((l: any) => l.kind === "parent_of" && l.from_person === id).map((l: any) => other(l, id));
    const parents = (id: string) => L.filter((l: any) => l.kind === "parent_of" && l.from_person && l.from_person !== id && (l.person_a === id || l.person_b === id)).map((l: any) => l.from_person);
    const placed = new Set<string>();
    const tag = (id: string) => { placed.add(id); const p = P[id]; return { id, name: p.name, ...(p.in_memory ? { inMemory: true } : {}) }; };
    // deno-lint-ignore no-explicit-any
    const unit = (id: string, depth: number): any => {
      const partners = rel(id, ["spouse", "partner"]).filter((x: string) => !placed.has(x) || x === id);
      const me = tag(id), ps = partners.map((x: string) => ({ ...tag(x), kind: L.find((l: any) => l.kind !== "parent_of" && ((l.person_a === id && l.person_b === x) || (l.person_b === id && l.person_a === x)))?.kind }));
      const kids = Array.from(new Set([id, ...partners].flatMap(children))).filter((k) => !placed.has(k));
      return { ...me, partners: ps, exes: rel(id, ["ex_partner"]).map((x: string) => P[x].name), children: depth > 6 ? [] : kids.map((k) => unit(k, depth + 1)) };
    };
    const role = (r: string) => (pp.data || []).filter((p: any) => p.kin_role === r).map((p: any) => p.id);
    const father = role("father")[0], mother = role("mother")[0];
    const grand = (id?: string) => id ? parents(id).map(tag) : [];
    const out: Record<string, unknown> = { root: "you" };
    out.grandparents = { paternal: grand(father), maternal: grand(mother) };
    out.parents = [father, mother].filter(Boolean).map((id) => tag(id as string));
    const sibs = Array.from(new Set([...role("brother"), ...role("sister"), ...[father, mother].filter(Boolean).flatMap((id) => children(id as string))]));
    out.siblings = sibs.map((id) => unit(id, 1));
    out.partner = role("partner").map(tag);
    const side = (id?: string) => id ? rel(id, ["sibling"]).filter((x: string) => !placed.has(x)).map((x: string) => unit(x, 0)) : [];
    out.paternalSide = side(father);
    out.maternalSide = side(mother);
    out.notConnected = (pp.data || []).filter((p: any) => (p.relationship === "Family" || p.kin_role) && !placed.has(p.id) && p.kin_role !== "ex").map((p: any) => p.name);
    out.exes = L.filter((l: any) => l.kind === "ex_partner").map((l: any) => [P[l.person_a].name, P[l.person_b].name]);
    out.counts = { inTree: placed.size, links: L.length, untypedLinks: (ll.data || []).filter((l: any) => !l.kind).length };
    return ok(out);
  },
});

// ---- People: research found online, kept apart from the owner's own view ----
// The owner's opinions (kind 'opinion') are never read or written here.
tool("save_person_research", {
  description: "Save what you found online about one person (their work, role, projects, public talks or writing) as a Research note on their People page, with the links you used. Kept separate from the owner's own view, which you cannot see. Only save public, relevant facts; no addresses, health, finances or private life. Also see edit_person for job and about.",
  inputSchema: z.object({
    person: PERSON_REF,
    text: z.string().min(10).max(6000).describe("a short summary in plain words, facts only, no speculation"),
    sources: z.array(z.object({ url: z.string().url().max(800), title: z.string().max(200).optional() })).min(1).max(10).describe("the pages the facts come from"),
  }),
  handler: async (args: { person: string; text: string; sources: { url: string; title?: string }[] }) => {
    const f = await findPerson(args.person);
    if (!f.person) return fail(f.error!);
    const src = args.sources.filter((s) => /^https?:\/\//i.test(s.url)).map((s) => ({ url: s.url, title: s.title || undefined }));
    if (!src.length) return fail("each source needs an http(s) link");
    const { data, error } = await db.from("person_profile_notes").insert({ user_id: OWNER, person_id: f.person.id, kind: "research", text: args.text.trim(), sources: src, author: "claude", noted_on: berlinToday() }).select("id").single();
    if (error) return fail(error.message + (/person_profile_notes/.test(error.message) ? " (the owner needs to run _Memory/migration_person_profile.sql first)" : ""));
    return ok({ ok: true, id: data.id, person: f.person.name, note: "Saved under Research on their People page. The owner can hide it there." });
  },
});

tool("get_person_context", {
  description:
    "Everything the planner knows about one person, in one call: V2.7 tripsTogether (newest first, so 'when did I last travel with Sam?' is lastTripTogether), experiencesShared, profile, where they stand (circle, quality, energy, rhythm), last contact, the current situation note and recent history, who they are linked to, open actions and upcoming events linked to them, and recent notes that mention them. V2.9.2 mentions: the same Mentions list as the person's page, newest first (date, what happened, tone, dayPage link): their moments, day-summary cards that name them, and notes that link or name them (never journal entries). Call this before advising the user about someone or before writing a new situation note.",
  inputSchema: z.object({
    person: PERSON_REF,
    history: z.number().int().min(0).max(30).optional().describe("how many earlier situation notes to include (default 5)"),
  }),
  handler: async (args: { person: string; history?: number }) => {
    const f = await findPerson(args.person);
    if (!f.person) return fail(f.error!);
    const p = f.person, today = berlinToday();
    const [sitR, linkR, actR, evR, noteR, resR, momR] = await Promise.all([
      owned("person_situations").eq("person_id", p.id).is("archived_at", null).order("noted_on", { ascending: false }).order("created_at", { ascending: false }).limit(1 + (args.history ?? 5)),
      owned("person_links").is("archived_at", null).or("person_a.eq." + p.id + ",person_b.eq." + p.id),
      owned("actions").contains("linked_people_ids", [p.id]).eq("done", false).is("archived_at", null),
      owned("events").contains("linked_people_ids", [p.id]).gte("date", today).order("date").limit(20),
      owned("journal").is("archived_at", null).ilike("text", "%" + String(p.name).replace(/[%_]/g, " ") + "%").order("date", { ascending: false }).limit(8),
      owned("person_profile_notes").eq("person_id", p.id).eq("kind", "research").is("archived_at", null).order("noted_on", { ascending: false }).limit(10),   // never kind 'opinion'
      owned("person_moments").eq("person_id", p.id).is("archived_at", null).order("date", { ascending: false }).limit(300),
    ]);
    // V2.9.2: Mentions, built by PPPeopleScore.mentions (the People page uses the same): moments, day-summary cards that
    // name them without a stored moment that day, and notes that link or name them (never journal reflections). Read-only.
    const [sumR, pplR, mnR] = await Promise.all([
      db.from("day_summaries").select("id,date,cards,archived_at").eq("user_id", OWNER).is("archived_at", null).order("date", { ascending: false }).limit(1500),
      db.from("people").select("id,name,aliases,archived_at").eq("user_id", OWNER).is("archived_at", null).limit(3000),
      db.from("journal").select("id,date,title,text,note_type,linked_objects,archived_at").eq("user_id", OWNER).is("archived_at", null).neq("note_type", "reflection").order("date", { ascending: false }).limit(3000),
    ]);
    // deno-lint-ignore no-explicit-any
    const mentions = PPPeopleScore.mentions(p, { moments: (momR.error ? [] : momR.data || []) as any[], summaries: sumR.error ? [] : sumR.data || [], people: pplR.error ? [p] : pplR.data || [], notes: mnR.error ? [] : mnR.data || [] })
      // deno-lint-ignore no-explicit-any
      .map((m: any) => ({ date: m.date, what: m.line, tone: m.tone || null, kind: m.kind, source: m.source, dayPage: m.kind === "note" ? null : "#day/" + m.date, noteId: m.kind === "note" ? m.id : undefined, momentId: m.kind === "moment" ? m.id : undefined, fromText: m.via === "text" || undefined }));
    // V2.7: trips and other milestones together (milestone_people) and the experiences shared, newest first
    const [tripR, expR] = await Promise.all([
      db.from("milestone_people").select("role,milestone_id").eq("user_id", OWNER).eq("person_id", p.id).is("archived_at", null).then(async (lr: any) => { const ls = lr.data || [], ids = ls.map((x: any) => x.milestone_id); if (!ids.length) return { data: [] }; const ms = ((await db.from("milestones").select("id,title,date,year,month,until,ongoing,kind,line,legacy_table,archived_at").eq("user_id", OWNER).in("id", ids)).data || []) as any[]; return { data: ls.map((x: any) => ({ role: x.role, milestones: ms.find((m) => m.id === x.milestone_id) || null })) }; }),
      owned("experiences").contains("people", [p.id]).is("archived_at", null).order("date", { ascending: false }).limit(30),
    ]);
    // deno-lint-ignore no-explicit-any
    const together = ((tripR.data || []) as any[]).filter((x) => x.milestones && !x.milestones.archived_at).map((x) => ({ id: x.milestones.id, title: x.milestones.title, from: PPTime.milestoneDate(x.milestones), to: x.milestones.until ? String(x.milestones.until).slice(0, 10) : null, trip: msLine(x.milestones) === "places.trips", role: x.role || "with" })).sort((a, b) => String(b.from).localeCompare(String(a.from)));
    // deno-lint-ignore no-explicit-any
    const moms = (momR.error ? [] : (momR.data || [])) as any[];
    const err = sitR.error || linkR.error;
    if (err) return fail(err.message);
    const otherIds = (linkR.data || []).map((l) => (l.person_a === p.id ? l.person_b : l.person_a));
    const names: Record<string, string> = {};
    if (otherIds.length) {
      const { data } = await owned("people").in("id", otherIds);
      (data || []).forEach((o) => { names[o.id] = o.name; });
    }
    const sits = (sitR.data || []).map((x) => ({ id: x.id, text: x.text, notedOn: x.noted_on, author: x.author }));
    const days = p.last_contact_at ? Math.round((Date.parse(today) - Date.parse(p.last_contact_at)) / 86400000) : null;
    return ok({
      tripsTogether: together.filter((t) => t.trip), momentsTogether: together.filter((t) => !t.trip), lastTripTogether: together.filter((t) => t.trip)[0] || null,
      // deno-lint-ignore no-explicit-any
      experiencesShared: (expR.error ? [] : (expR.data || [])).map((e: any) => ({ id: e.id, title: e.title, date: e.date, end: e.end_date || null, type: e.type })),
      homePlaceId: p.home_place_id || null, hasHomePin: p.home_lat != null,
      id: p.id, name: p.name, relationship: p.relationship, socialGroup: p.social_group, location: p.location, yearMet: p.year_met, notes: p.notes, job: p.job || null, about: p.about || null,
      research: resR.error ? [] : (resR.data || []).map((x) => ({ id: x.id, text: x.text, sources: x.sources, notedOn: x.noted_on, author: x.author })),
      closeness: p.closeness ?? null, closenessFrom: p.closeness_source === "from_circle" ? "from circle" : p.closeness_source || null, band: p.closeness != null ? PPPeopleScore.closeName(PPPeopleScore.closeBand(p.closeness)) : null,
      suggestion: PPPeopleScore.suggestCloseness(p, moms, today),
      mentions: mentions.slice(0, 60), mentionsTotal: mentions.length,
      recentMoments: moms.slice(0, 12).map((m) => ({ id: m.id, date: m.date, summary: m.summary, tone: m.tone, contact: !!m.is_contact, source: m.source })),
      circle: p.circle, circleName: CIRCLE_NAMES[p.circle] || null, quality: p.quality, energy: p.energy,
      rhythmDays: p.rhythm_days, lastContactAt: p.last_contact_at, lastContactKind: p.last_contact_kind, daysSinceContact: days,
      birthday: p.birthday_month && p.birthday_day ? { month: p.birthday_month, day: p.birthday_day, year: p.birthday_year || null } : null,
      archived: !!p.archived_at, inMemory: !!p.in_memory,
      currentSituation: sits[0] || null, earlierSituations: sits.slice(1),
      linkedPeople: (linkR.data || []).map((l) => { const o = l.person_a === p.id ? l.person_b : l.person_a; return { id: o, name: names[o] || null, quality: l.quality, note: l.note || null }; }),
      openActions: (actR.data || []).map((a) => ({ id: a.id, title: a.title, date: a.date, priority: a.priority })),
      upcomingEvents: (evR.data || []).map((e) => ({ id: e.id, title: e.title, date: e.date })),
      recentMentions: (noteR.data || []).map((n) => ({ id: n.id, date: n.date, title: n.title || null, text: String(n.text || "").slice(0, 400) })),
    });
  },
});

// ---- The day as one data point (the Day page's data, for Claude) ----
// Computed from the live tables every time by PPDay (supabase/functions/_shared/day.js); nothing is stored.
// Read-only. Day boundaries are Europe/Berlin; sleep belongs to the morning you wake.
// deno-lint-ignore no-explicit-any
const PPDay = (globalThis as any).PPDay;
async function dayRaw(from: string, to: string) {
  // deno-lint-ignore no-explicit-any
  const rows = async (q: any) => { try { const r = await q; return r.error ? [] : (r.data || []); } catch { return []; } };
  const span = (t: string) => owned(t).gte("date", from).lte("date", to);
  const [L, health, workouts, activities, checkins, entries, vars, tx, log, notes, summaries, moods, moments, people, experiences, suggestions, meals, status, bodyNotes, archivedContacts] = await Promise.all([
    ccLoad(), rows(span("health_daily").is("archived_at", null)), rows(span("workouts").is("archived_at", null)), rows(span("activities").is("archived_at", null)),
    rows(span("health_checkins").is("archived_at", null)), rows(span("tracker_entries")), rows(owned("tracker_variables")), rows(span("fin_transactions").is("archived_at", null).select("date,amount,counterparty,purpose,category,kind,internal")),
    rows(db.from("activity_log").select("table_name,row_id,op,before,after,created_at,undone_at").eq("user_id", OWNER).in("table_name", ["actions", "people", "projects"]).in("op", ["update", "insert"]).order("created_at", { ascending: false }).limit(6000)),
    rows(span("journal").is("archived_at", null)),
    rows(span("day_summaries").is("archived_at", null)),
    // V2.2: what the pillar cards show
    rows(span("day_moods").is("archived_at", null)),
    rows(span("person_moments").is("archived_at", null).select("person_id,date,summary,tone,is_contact,status,name_said,archived_at")),
    rows(owned("people").is("archived_at", null).select("id,name,aliases,archived_at")),
    rows(owned("experiences").is("archived_at", null).lte("date", to)),
    rows(span("journal_suggestions").eq("status", "pending").is("archived_at", null)),
    rows(span("meals").is("archived_at", null)),
    rows(owned("health_status").is("archived_at", null).lte("start_date", to).select("status,start_date,end_date,archived_at")),
    rows(owned("body_notes").is("archived_at", null).gte("created_at", from + "T00:00:00Z").lte("created_at", addDays(to, 1) + "T06:00:00Z").select("created_at,archived_at")),
    rows(span("person_moments").not("archived_at", "is", null).eq("is_contact", true).select("person_id,date")),   // V2.4: contacts from archived moments
  ]);
  // deno-lint-ignore no-explicit-any
  const ids = workouts.map((w: any) => w.id);
  const sets = ids.length ? await rows(db.from("workout_sets").select("workout_id,exercise_index,set_index,exercise,set_type,weight_kg,reps,distance_m,duration_seconds,superseded_at").eq("user_id", OWNER).in("workout_id", ids).order("exercise_index").order("set_index").limit(5000)) : [];
  const names: Record<string, string> = {}; for (const v of vars) names[v.id] = v.name;
  // deno-lint-ignore no-explicit-any
  const pil: Record<string, string | null> = {}; for (const x of [...L.actions, ...L.events] as any[]) pil[x.id] = x.pillar || null;
  return {
    health, workouts, sets, activities, checkins, transactions: PPDay.ledgerTx(tx), log, summaries, moods, moments, people, experiences, suggestions, meals, status, bodyNotes, archivedContacts,
    // deno-lint-ignore no-explicit-any
    tracker: entries.map((e: any) => ({ date: e.date, value: e.value, name: names[e.variable_id] || "Item" })),
    // deno-lint-ignore no-explicit-any
    occ: ccOccurrences(L.actions, L.events, from, to).map((o: any) => ({ date: o.date, id: o.id, title: o.title, kind: o.kind, area: o.area || "", pillar: pil[o.id] || null, time: o.allDay ? null : o.timeOfDay, dur: o.durationMinutes, done: !!o.done, repeats: !!o.recurrence })),
    // deno-lint-ignore no-explicit-any
    actions: L.actions.map((a: any) => ({ id: a.id, title: a.title, date: a.date || null, done: !!a.done, doneAt: a.done_at || null, recurring: !!a.recurrence, doneDates: a.recurrence_done || [], area: a.category || "", pillar: a.pillar || null })),
    // deno-lint-ignore no-explicit-any
    notes: notes.map((n: any) => ({ id: n.id, date: n.date, title: n.title || "", text: n.text || "", sentiment: n.sentiment || [] })),
  };
}
// A conversation summary for a date: shown on that Day page under "Conversations with Claude".
// Its own table (day_summaries), never Notes/journal. Several per day are fine; the owner can archive one.
// One summary per day (Spirit migration 20261211010100): a new save MERGES into the day's summary. Bullets are
// appended (no repeats), topics joined, cards merged by title (same title = the newer card replaces the older one).
// deno-lint-ignore no-explicit-any
async function saveDaySummary(a: { date?: string; summary?: string[]; topics?: string[]; source?: string; cards?: any[]; mode?: string }, fallbackSource: string) {
  const bullets = (a.summary || []).map((x) => String(x).replace(/^[\s•*-]+/, "").trim()).filter(Boolean).slice(0, 8);
  const cards = (a.cards || []).map((c) => ({ id: crypto.randomUUID(), title: String(c.title).trim().slice(0, 120), summary: String(c.summary).trim().slice(0, 900), kind: c.kind === "personal" ? "personal" : "practical",
    pillar: c.pillar === "planner" ? "admin" : c.pillar || null, second_pillars: (c.second_pillars || []).map((x: string) => x === "planner" ? "admin" : x).filter((x: string) => x && x !== (c.pillar === "planner" ? "admin" : c.pillar)).slice(0, 3), project_id: c.project_id || (c.project_ids || [])[0] || null, project_ids: (c.project_ids || (c.project_id ? [c.project_id] : [])).slice(0, 6), goal_ids: (c.goal_ids || []).slice(0, 6),
    people: (c.people || []).slice(0, 8).map((x: any) => ({ name: String(x.person || x.name || "").slice(0, 120), tone: (MOMENT_TONE as readonly string[]).includes(x.tone) ? x.tone : "neutral", line: x.line ? String(x.line).slice(0, 300) : null, contact: !!x.contact })), source: c.source || (fallbackSource === "voice" ? "voice" : "conversation"),
    tone: c.kind === "personal" && c.tone != null ? Math.max(-2, Math.min(2, Math.round(+c.tone))) : null, emotion: c.kind === "personal" ? c.emotion || null : null, emotion2: c.kind === "personal" ? c.emotion2 || null : null,
    // V2.9.3: when it happened ("14:30", "18:45-19:20" or time + time_end), only as Claude gave it; never made up
    ...PPDay.cardTimes(c.time, c.time_end) }));
  if (bullets.length && bullets.length < 3) return { error: "give 3 to 8 short bullet points" };
  if (!bullets.length && !cards.length) return { error: "give cards (title, summary, kind) or 3 to 8 short bullet points" };
  const linkRep = await cardLinks(cards, a.cards || []);
  const date = a.date || berlinToday(), topics = (a.topics || []).map((t) => String(t).trim().slice(0, 40)).filter(Boolean), source = a.source === "voice" || a.source === "chat" ? a.source : fallbackSource;
  const cur = await db.from("day_summaries").select("*").eq("user_id", OWNER).eq("date", date).is("archived_at", null).maybeSingle();
  if (cur.error) return { error: cur.error.message + (/day_summaries/.test(cur.error.message) ? " (the owner needs to run _Memory/migration_day_summaries.sql first)" : "") };
  if (cur.data && a.mode === "replace") {
    // V2.4: replace the day's bullets and cards; the old ones are archived (restorable), never deleted
    const old = cur.data, at = new Date().toISOString();
    const archB = (old.archived_bullets || []).concat((old.summary || []).map((t: string) => ({ id: PPDay.bulletId(old.id, t), text: t, archived_at: at, reason: "replaced" })));
    const archC = (old.archived_cards || []).concat((old.cards || []).map((c: any) => ({ ...c, id: PPDay.cardId(c), archived_at: at, reason: "replaced" })));
    const u = await db.from("day_summaries").update({ summary: bullets.map((b) => b.slice(0, 300)), topics: topics.slice(0, 12), cards, ...summaryPillars(cards), archived_bullets: archB, archived_cards: archC, updated_at: at }).eq("id", old.id).eq("user_id", OWNER);
    if (u.error) return { error: u.error.message };
    const mo = await cardMoments(cards, date, old.id);
    return { date, bullets: bullets.length, cards: cards.length, replaced: true, archived: { bullets: (old.summary || []).length, cards: (old.cards || []).length }, source: old.source, ...mo, ...linkRep };
  }
  if (cur.data) {
    // a bullet that is already there (the same or nearly the same words) is skipped, not doubled
    const old = cur.data, sum = (old.summary || []).slice(); let skipped = 0;
    for (const b of bullets) { if (sum.some((x: string) => PPDay.nearSame(x, b))) { skipped++; continue; } sum.push(b.slice(0, 300)); }
    const merged = (old.cards || []).slice();
    for (const c of cards) { const i = merged.findIndex((x: { title: string }) => String(x.title).toLowerCase() === c.title.toLowerCase()); if (i >= 0) merged[i] = { ...c, id: merged[i].id }; else merged.push(c); }
    const top = Array.from(new Set([...(old.topics || []), ...topics])).slice(0, 12);
    const u = await db.from("day_summaries").update({ summary: sum.slice(0, 24), topics: top, cards: merged, ...summaryPillars(merged), updated_at: new Date().toISOString() }).eq("id", old.id).eq("user_id", OWNER);
    if (u.error) return { error: u.error.message };
    const mo = await cardMoments(cards, date, old.id);
    return { date, bullets: bullets.length - skipped, skipped_bullets: skipped || undefined, cards: cards.length, merged: true, source: old.source, ...mo, ...linkRep };
  }
  const uniq: string[] = []; for (const b of bullets) if (!uniq.some((x) => PPDay.nearSame(x, b))) uniq.push(b);
  const row = { user_id: OWNER, date, summary: uniq.map((b) => b.slice(0, 300)), topics: topics.slice(0, 8), source, cards, ...summaryPillars(cards) };
  const r = await db.from("day_summaries").insert(row).select("id").single();
  if (r.error) return { error: r.error.message };
  const mo = await cardMoments(cards, date, r.data.id);
  return { date, bullets: bullets.length, cards: cards.length, merged: false, source, ...mo, ...linkRep };
}
/* V2.9.9 (DECISIONS "Linked day cards"): a card's links. links: { tasks, events, goals, projects, people }, each entry an
   id or a name; the old project_id / project_ids / goal_ids count too. A name is matched with PPMatch (archived items
   count: a link to something archived later still shows, greyed). Each card gets links: [{ type, id, title, pillar }]
   (the title and pillar as they were when saved; the Day page reads the current state). A name that fits several
   items, or none, is not linked; the answer lists it. */
const LINK_T: Record<string, { table: string; select: string; type: string; title: string }> = {
  tasks: { table: "actions", select: "id,title,pillar,category,archived_at,done,date", type: "task", title: "title" },
  events: { table: "events", select: "id,title,pillar,category,archived_at,date", type: "event", title: "title" },
  goals: { table: "goals", select: "id,title,pillar,category,archived_at", type: "goal", title: "title" },
  projects: { table: "projects", select: "id,title,pillar,category,archived_at", type: "project", title: "title" },
  people: { table: "people", select: "id,name,archived_at", type: "person", title: "name" },
};
const LINK_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// deno-lint-ignore no-explicit-any
async function cardLinks(cards: any[], given: any[]): Promise<{ links?: { linked: number; not_found: any[]; unclear: any[] } }> {
  // deno-lint-ignore no-explicit-any
  const want: Record<string, string[]>[] = given.map((c: any) => {
    const l = c.links || {}, w: Record<string, string[]> = {};
    for (const k of Object.keys(LINK_T)) w[k] = (Array.isArray(l[k]) ? l[k] : []).map((x: unknown) => String(x).trim()).filter(Boolean).slice(0, 8);
    for (const id of (c.project_ids || (c.project_id ? [c.project_id] : []))) if (!w.projects.includes(id)) w.projects.push(id);
    for (const id of (c.goal_ids || [])) if (!w.goals.includes(id)) w.goals.push(id);
    return w;
  });
  const need = Object.keys(LINK_T).filter((k) => want.some((w) => w[k].length));
  if (!need.length) return {};
  // deno-lint-ignore no-explicit-any
  const rows: Record<string, any[]> = {};
  await Promise.all(need.map(async (k) => { const r = await db.from(LINK_T[k].table).select(LINK_T[k].select).eq("user_id", OWNER).limit(5000); rows[k] = r.data || []; }));
  // deno-lint-ignore no-explicit-any
  const pil = (k: string, r: any) => k === "people" ? "people" : (r.pillar === "planner" ? "admin" : r.pillar) || (r.category ? (globalThis as any).PPPillars.fromArea(r.category) : null) || null;
  // deno-lint-ignore no-explicit-any
  let linked = 0; const not_found: any[] = [], unclear: any[] = [];
  cards.forEach((card, i) => {
    // deno-lint-ignore no-explicit-any
    const out: any[] = [], seen: Record<string, 1> = {};
    for (const k of need) for (const ref of want[i] ? want[i][k] : []) {
      const T = LINK_T[k], list = rows[k] || [];
      // deno-lint-ignore no-explicit-any
      let hit: any = LINK_UUID.test(ref) ? list.find((r) => r.id === ref) : null;
      if (!hit && !LINK_UUID.test(ref)) {
        // deno-lint-ignore no-explicit-any
        const m = PPMatch.pick(ref, list, { title: (r: any) => r[T.title] || "", isClosed: (r: any) => !!r.archived_at, closed: true, bar: 0.55 });
        if (m.many) { unclear.push({ card: card.title, type: T.type, name: ref, candidates: m.many.slice(0, 4).map((r: any) => ({ id: r.id, title: r[T.title], date: r.date || null, archived: !!r.archived_at })) }); continue; }
        hit = m.one || null;
      }
      if (!hit) { not_found.push({ card: card.title, type: T.type, name: ref }); continue; }
      if (seen[T.type + hit.id]) continue; seen[T.type + hit.id] = 1;
      out.push({ type: T.type, id: hit.id, title: String(hit[T.title] || "").slice(0, 160), pillar: pil(k, hit) });
    }
    if (out.length) { card.links = out; linked += out.length; }
  });
  return { links: { linked, not_found, unclear } };
}
/* the summary row's own pillar link: the first card's pillar, the rest as second pillars (Data pass 1.1) */
// deno-lint-ignore no-explicit-any
function summaryPillars(cards: any[]) {
  const keys = cards.map((c) => c.pillar).filter((k) => k && PILLAR_KEYS_ALL.includes(k));
  const more = cards.flatMap((c) => [c.pillar].concat(c.second_pillars || [])).filter((k) => k && PILLAR_KEYS_ALL.includes(k) && k !== keys[0]);
  return keys.length ? { pillar: keys[0], second_pillars: Array.from(new Set(more)) } : {};
}
/* every person a card names becomes a moment (matched, or unmatched with candidates: "Who's this?") */
// deno-lint-ignore no-explicit-any
async function cardMoments(cards: any[], date: string, summaryId: string) {
  let matched = 0, unmatched = 0;
  for (const c of cards) for (const p of (c.people || [])) {
    if (!p.name) continue;
    const r = await addMoment({ person: p.name, date, summary: p.line || c.title, tone: p.tone, contact: p.contact, source: "day_summary", sourceId: summaryId });
    if (r && !r.error) { if (r.unmatched) unmatched++; else matched++; }
  }
  return matched || unmatched ? { moments: matched, unmatched } : {};
}
const PILLAR_KEYS_ALL = ["health", "money", "time", "work", "people", "spirit", "admin", "skills"];
// V2.9.3: a card's time: "14:30" or "18:45-19:20" (an en dash or "to" works too); PPDay.cardTimes reads both
const CARD_CLOCK = /^\s*([01]?\d|2[0-3])[:.h][0-5]\d\s*$/;
const CARD_TIME = /^\s*([01]?\d|2[0-3])[:.h][0-5]\d\s*((-|–|—|to)\s*([01]?\d|2[0-3])[:.h][0-5]\d\s*)?$/;
const EMOTION_ANY = z.enum(["happy", "calm", "sad", "angry", "anxious", "tired", "overwhelmed"]);
tool("save_day_summary", {
  description: "Save a short summary of this conversation to a day, shown on that Day page (the bullets under 'From our conversations', each card in its pillar's card) and returned by get_day. A bullet that is already there (the same or nearly the same words) is skipped; a card with the same title replaces the old one; mode 'replace' replaces all of the day's bullets and cards (the old ones are archived, restorable). To fix one entry use edit_day_entry. Give EVERY card a pillar (its colour on the Day page: health, money, work, people, spirit, admin, or time for Time and Place); a card without one gets a guess from its words, marked guessed. Give every card the time it happened when you know it (time '14:30', or a span: time '18:45' with time_end '19:20'): cards are sorted by time and sit at that time on the day's timeline. Leave time out when you don't know it; never make one up. 3 to 8 bullet points of what was discussed, decided or planned, in plain words, plus a few topics. It goes to its own place, never to the owner's Notes. Save one at the end of a meaningful conversation, or when asked; several per day are fine. Leave out health details, other people's private matters and anything the owner asked to keep off the record.",
  inputSchema: z.object({
    date: z.string().regex(CC_DAY, "use YYYY-MM-DD").optional().describe("defaults to today (Berlin)"),
    summary: z.array(z.string().min(3).max(300)).min(3).max(8).optional().describe("3 to 8 short bullet points (optional when cards are given)"),
    topics: z.array(z.string().max(40)).max(8).optional(), source: z.enum(["chat", "voice"]).optional().describe("defaults to chat"),
    mode: z.enum(["merge", "replace"]).optional().describe("merge (default): add to the day, skipping bullets already there. replace: the day's bullets and cards become exactly these; the old ones are archived"),
    cards: z.array(z.object({ title: z.string().min(1).max(120), summary: z.string().min(3).max(900).describe("two to four sentences"), kind: z.enum(["practical", "personal"]).describe("practical: work, projects, prompting, admin (feeds Work and the other pillars). personal: how the owner felt, what was on their mind (feeds Spirit)"),
      pillar: z.enum(["health", "money", "time", "work", "people", "spirit", "admin", "planner", "skills"]).optional().describe("admin (planner is the old name and still works)"), second_pillars: z.array(z.enum(["health", "money", "time", "work", "people", "spirit", "admin", "planner"])).max(3).optional(),
      project_id: z.string().optional(), project_ids: z.array(z.string()).max(6).optional(), goal_ids: z.array(z.string()).max(6).optional(), source: z.enum(["conversation", "voice", "note"]).optional(),
      links: z.object({ tasks: z.array(z.string().min(1).max(200)).max(8).optional(), events: z.array(z.string().min(1).max(200)).max(8).optional(), goals: z.array(z.string().min(1).max(200)).max(8).optional(), projects: z.array(z.string().min(1).max(200)).max(8).optional(), people: z.array(z.string().min(1).max(200)).max(8).optional() }).optional()
        .describe("V2.9.9: items this card is about, each by id or by name (a name is matched roughly; archived items count too). Each shows on the card as a chip in its pillar's colour that opens it. A name that fits several or none is not linked and is listed in the answer"),
      people: z.array(z.object({ person: z.string().min(1).max(120).describe("name, alias or id; an unclear name is kept as unmatched, never guessed"), tone: z.enum(MOMENT_TONE).optional(), line: z.string().max(300).optional().describe("one line about them; defaults to the card title"), contact: z.boolean().optional().describe("true when the owner was actually in touch") })).max(8).optional()
        .describe("people this card is about: each becomes a moment in their history on People (tone positive, neutral, strained or conflict)"),
      tone: z.number().int().min(-2).max(2).optional().describe("personal cards: how the owner seemed, -2 low … 2 very good (a guess)"), emotion: EMOTION_ANY.optional().describe("personal cards: the main emotion you read (a guess, shown dashed)"), emotion2: EMOTION_ANY.optional(),
      time: z.string().regex(CARD_TIME, "use HH:MM or HH:MM-HH:MM").optional().describe("when it happened, Berlin time: '14:30', or '18:45-19:20' for a span. Only when known; never made up"),
      time_end: z.string().regex(CARD_CLOCK, "use HH:MM").optional().describe("the end of a span, when time is a start: '19:20'") })).max(16).optional()
      .describe("small topic cards for the day; merged into the day's summary (same title replaces), never overwriting it"),
  }),
  // deno-lint-ignore no-explicit-any
  handler: async (a: any) => { const r = await saveDaySummary(a, "chat"); return r.error ? fail(r.error) : ok({ ok: true, ...r, note: "Saved to the Day page. The owner can archive it there." + (r.links && (r.links.not_found.length || r.links.unclear.length) ? " Some links were not made: see links.not_found and links.unclear (give an id, or a fuller name)." : "") }); },
});
/* V2.4: fix one saved entry. Bullets live as text in day_summaries.summary (id = PPDay.bulletId), cards in .cards
   (id = PPDay.cardId), moments in person_moments. Archived bullets and cards move to archived_bullets / archived_cards
   (restorable); nothing is deleted. Moving a bullet or card puts it into the other day's summary (made if needed). */
// deno-lint-ignore no-explicit-any
async function findEntry(kind: string, id: string): Promise<any> {
  // deno-lint-ignore no-explicit-any
  const sums = (((await owned("day_summaries").is("archived_at", null).order("date", { ascending: false }).limit(400)).data) || []) as any[];
  for (const s of sums) {
    if (kind === "bullet") { const i = (s.summary || []).findIndex((t: string) => PPDay.bulletId(s.id, t) === id); if (i >= 0) return { sum: s, i }; const j = (s.archived_bullets || []).findIndex((b: any) => b.id === id); if (j >= 0) return { sum: s, j }; }
    else { const i = (s.cards || []).findIndex((c: any) => PPDay.cardId(c) === id); if (i >= 0) return { sum: s, i }; const j = (s.archived_cards || []).findIndex((c: any) => PPDay.cardId(c) === id); if (j >= 0) return { sum: s, j }; }
  }
  return null;
}
// deno-lint-ignore no-explicit-any
async function summaryFor(date: string, like: any) {
  const cur = await owned("day_summaries").eq("date", date).is("archived_at", null).maybeSingle();
  if (cur.data) return cur.data;
  const ins = await db.from("day_summaries").insert({ user_id: OWNER, date, summary: [], topics: [], cards: [], source: like.source || "chat" }).select().single();
  return ins.data;
}
tool("edit_day_entry", {
  description: "Fix one thing saved to a day: one summary bullet, one card or one person moment, by its id (get_day returns the ids). action archive (hidden, restorable), restore (undo an archive), edit (bullet: text; card: title, text, pillar (its colour; also corrects a guessed pillar), time / time_end (when it happened; time 'none' clears it), tone, emotion; moment: line, tone, contact), move (to date; a moment keeps its person). Nothing is deleted. Use it when the owner says something was wrong, doubled or on the wrong day.",
  inputSchema: z.object({
    kind: z.enum(["bullet", "card", "moment"]), id: z.string().min(2), action: z.enum(["archive", "restore", "edit", "move"]),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD").optional().describe("move: the day it belongs to"),
    text: z.string().min(1).max(900).optional().describe("edit: the new text (bullet text, card text or moment line)"),
    title: z.string().min(1).max(120).optional().describe("edit a card: new title"),
    pillar: z.enum(["health", "money", "work", "people", "spirit", "admin", "time"]).optional().describe("a card's pillar: its colour on the Day page (time = Time and Place)"), tone: z.union([z.number().int().min(-2).max(2), z.enum(MOMENT_TONE)]).optional(),
    emotion: EMOTION_ANY.optional(), contact: z.boolean().optional(),
    time: z.union([z.string().regex(CARD_TIME, "use HH:MM or HH:MM-HH:MM"), z.literal("none")]).optional().describe("edit a card: when it happened, '14:30' or '18:45-19:20'; 'none' clears it"),
    time_end: z.string().regex(CARD_CLOCK, "use HH:MM").optional().describe("edit a card: the end of a span"),
  }),
  // deno-lint-ignore no-explicit-any
  handler: async (a: any) => {
    const at = new Date().toISOString();
    if (a.kind === "moment") {
      const f = await owned("person_moments").eq("id", a.id).maybeSingle(); if (!f.data) return fail("no moment with that id");
      const upd: Record<string, unknown> = { updated_at: at };
      if (a.action === "archive") upd.archived_at = at; else if (a.action === "restore") upd.archived_at = null;
      else if (a.action === "move") { if (!a.date) return fail("move needs date"); upd.date = a.date; }
      else { if (a.text) upd.summary = a.text.slice(0, 300); if (typeof a.tone === "string") upd.tone = a.tone; if (a.contact !== undefined) upd.is_contact = !!a.contact; }
      const u = await db.from("person_moments").update(upd).eq("id", a.id).eq("user_id", OWNER); if (u.error) return fail(u.error.message);
      return ok({ ok: true, kind: "moment", id: a.id, result: a.action === "move" ? "moved to " + a.date : a.action + "d" });
    }
    const f = await findEntry(a.kind, a.id); if (!f) return fail("no " + a.kind + " with that id (get_day lists them)");
    const s = f.sum, summary = (s.summary || []).slice(), cards = (s.cards || []).slice(), archB = (s.archived_bullets || []).slice(), archC = (s.archived_cards || []).slice();
    const save = async (row: any, patch: Record<string, unknown>) => { const u = await db.from("day_summaries").update({ ...patch, updated_at: at }).eq("id", row.id).eq("user_id", OWNER); return u.error ? u.error.message : null; };
    if (a.action === "restore") {
      if (f.j == null) return fail("it isn't archived");
      if (a.kind === "bullet") { const b = archB.splice(f.j, 1)[0]; summary.push(b.text); const e = await save(s, { summary, archived_bullets: archB }); return e ? fail(e) : ok({ ok: true, result: "restored", id: PPDay.bulletId(s.id, b.text) }); }
      const c = archC.splice(f.j, 1)[0]; delete c.archived_at; delete c.reason; cards.push(c); const e = await save(s, { cards, archived_cards: archC, ...summaryPillars(cards) }); return e ? fail(e) : ok({ ok: true, result: "restored", id: PPDay.cardId(c) });
    }
    if (f.i == null) return fail("it is archived; restore it first");
    if (a.kind === "bullet") {
      const t = summary[f.i];
      if (a.action === "archive") { summary.splice(f.i, 1); archB.push({ id: a.id, text: t, archived_at: at, reason: "archived" }); const e = await save(s, { summary, archived_bullets: archB }); return e ? fail(e) : ok({ ok: true, result: "archived", id: a.id }); }
      if (a.action === "edit") { if (!a.text) return fail("edit needs text"); summary[f.i] = a.text.slice(0, 300); archB.push({ id: a.id, text: t, archived_at: at, reason: "edited" }); const e = await save(s, { summary, archived_bullets: archB }); return e ? fail(e) : ok({ ok: true, result: "changed", id: PPDay.bulletId(s.id, summary[f.i]) }); }
      if (!a.date) return fail("move needs date"); if (a.date === s.date) return fail("it is already on that day");
      const to = await summaryFor(a.date, s); if (!to) return fail("could not open the other day");
      summary.splice(f.i, 1); archB.push({ id: a.id, text: t, archived_at: at, reason: "moved to " + a.date });
      let e = await save(s, { summary, archived_bullets: archB }); if (e) return fail(e);
      const tsum = (to.summary || []).slice(); if (!tsum.some((x: string) => PPDay.nearSame(x, t))) tsum.push(t);
      e = await save(to, { summary: tsum }); return e ? fail(e) : ok({ ok: true, result: "moved to " + a.date, id: PPDay.bulletId(to.id, t) });
    }
    const c = { ...cards[f.i], id: PPDay.cardId(cards[f.i]) };
    if (a.action === "archive") { cards.splice(f.i, 1); archC.push({ ...c, archived_at: at, reason: "archived" }); const e = await save(s, { cards, archived_cards: archC, ...summaryPillars(cards) }); return e ? fail(e) : ok({ ok: true, result: "archived", id: c.id }); }
    if (a.action === "edit") {
      const nc = { ...c }; if (a.title) nc.title = a.title; if (a.text) nc.summary = a.text; if (a.pillar) { nc.pillar = a.pillar; delete nc.pillar_guessed; } if (typeof a.tone === "number") nc.tone = a.tone; if (a.emotion) nc.emotion = a.emotion;
      if (a.time === "none") { nc.time = null; nc.time_end = null; } else if (a.time || a.time_end) { const tt = PPDay.cardTimes(a.time || nc.time, a.time_end || (a.time ? null : nc.time_end)); nc.time = tt.time; nc.time_end = tt.time_end; }
      cards[f.i] = nc; archC.push({ ...c, archived_at: at, reason: "edited" }); const e = await save(s, { cards, archived_cards: archC, ...summaryPillars(cards) }); return e ? fail(e) : ok({ ok: true, result: "changed", id: nc.id });
    }
    if (!a.date) return fail("move needs date"); if (a.date === s.date) return fail("it is already on that day");
    const to = await summaryFor(a.date, s); if (!to) return fail("could not open the other day");
    cards.splice(f.i, 1); archC.push({ ...c, archived_at: at, reason: "moved to " + a.date });
    let e = await save(s, { cards, archived_cards: archC, ...summaryPillars(cards) }); if (e) return fail(e);
    const tc = (to.cards || []).filter((x: any) => String(x.title).toLowerCase() !== String(c.title).toLowerCase()).concat([c]);
    e = await save(to, { cards: tc, ...summaryPillars(tc) }); return e ? fail(e) : ok({ ok: true, result: "moved to " + a.date, id: c.id });
  },
});
const DAY_METRICS = ["sleepScore", "mood", "stressAvg", "steps", "restingHr", "workoutVolume", "tasksDone", "spending"] as const;
tool("get_day", {
  description: "Everything about one day, as on the Day page: a summary (sleep score, mood and how it was worked out, stress, workout yes/no, tasks done, spending); the mood with its inputs (the owner's check-in always wins; otherwise personal cards read from conversation, note sentiment, then sleep and stress) and emotions; 'from_our_conversations' (every summary bullet and topic of the day); then per pillar (health, money, work, people, spirit, admin) the saved conversation cards with their FULL text, kind, pillar (pillar_guessed: true when it was guessed from the words), time and time_end (when it happened; null when not saved), saved_at, tone, emotions and people, plus that pillar's data (sleep, workouts with top sets, meals; spent, received and transactions; work tasks and project updates; who the owner was in touch with and each person's moments with tone; mood, check-in, experiences, a pending journal suggestion; admin tasks and events). Pillars with nothing are listed in nothing_logged. A missing value is null, never 0. Read-only; the journal text is never included. Use it for 'how was my Tuesday' or before a daily review.",
  inputSchema: z.object({ date: z.string().regex(CC_DAY, "use YYYY-MM-DD").optional().describe("defaults to today (Berlin)") }),
  handler: async (a: { date?: string }) => {
    const d = a.date || berlinToday(), out = PPDay.brief(PPDay.build(d, await dayRaw(d, d)));
    // V2.3: where the owner was (cached place names only here; get_day_places looks up new ones)
    const pl = await dayPlaces(d, 0).catch(() => null);
    // deno-lint-ignore no-explicit-any
    if (pl && pl.day && (pl.day.stays.length || pl.day.trips.length)) out.places = { stays: pl.day.stays.map((s: any) => s.from + "–" + s.to + " " + s.name), trips: pl.day.trips.map((t: any) => t.from + "–" + t.to + " " + t.modeLabel + " (" + t.minutes + " min)"), more: "get_day_places has the details" };
    return ok(out);
  },
});
tool("get_days", {
  description: "The same day data for a range of dates (at most 92 days), for trends and weekly reviews. Without metrics it returns each day's summary line (sleep score, mood, stress, workout, tasks done, spending); with metrics it returns one series per metric as [date, value] pairs plus the average, with null where a day has no data. Pass full: true (ranges up to 14 days) for every day in the get_day form.",
  inputSchema: z.object({
    from: z.string().regex(CC_DAY, "use YYYY-MM-DD"), to: z.string().regex(CC_DAY, "use YYYY-MM-DD"),
    metrics: z.array(z.enum(DAY_METRICS)).max(8).optional(), full: z.boolean().optional(),
  }),
  handler: async (a: { from: string; to: string; metrics?: string[]; full?: boolean }) => {
    if (a.to < a.from) return fail("to is before from");
    const dates: string[] = PPDay.range(a.from, a.to);
    if (dates.length > 92) return fail("at most 92 days at a time");
    if (a.full && dates.length > 14) return fail("full: true works for up to 14 days; leave it out for summaries");
    const raw = await dayRaw(a.from, a.to), days = dates.map((d) => PPDay.build(d, raw));
    if (a.full) return ok({ from: a.from, to: a.to, days: days.map(PPDay.brief) });
    if (a.metrics && a.metrics.length) {
      const series: Record<string, unknown> = {};
      for (const m of a.metrics) {
        // deno-lint-ignore no-explicit-any
        const pts = days.map((d: any) => [d.date, PPDay.metric(d, m)]), have = pts.filter((p: any) => p[1] != null).map((p: any) => p[1] as number);
        series[m] = { label: PPDay.METRICS[m], average: have.length ? Math.round(have.reduce((x: number, y: number) => x + y, 0) / have.length * 10) / 10 : null, daysWithData: have.length, points: pts };
      }
      return ok({ from: a.from, to: a.to, days: dates.length, series });
    }
    // deno-lint-ignore no-explicit-any
    return ok({ from: a.from, to: a.to, days: days.map((d: any) => ({ date: d.date, weekday: d.weekday, ...d.summary })) });
  },
});

tool("log_metric", {
  description: "Record a self-tracking value for a date (mood, weight, etc.). The variable must already exist — call get_tracker to see available variables and their ids. Upserts, so re-logging the same day overwrites.",
  inputSchema: z.object({
    variableId: z.string().describe("id of an existing tracker variable (from list kind=tracker)"),
    value: z.string().describe('the value as text — e.g. "4", "true", "72.5", or a category label'),
    date: z.string().optional().describe("YYYY-MM-DD; defaults to today (Berlin)"),
  }),
  handler: async (args: { variableId: string; value: string; date?: string }) => {
    const date = args.date || todayUTC();
    // Matches the app's unique (user_id, date, variable_id) constraint.
    const { error } = await db.from("tracker_entries")
      .upsert({ user_id: OWNER, date, variable_id: args.variableId, value: args.value },
        { onConflict: "user_id,date,variable_id" });
    if (error) return fail(error.message);
    return ok({ ok: true });
  },
});

const PLACE_LIKE = {
  liked: z.boolean().optional().describe("V2.4: a place I like (or want to go to, with status want_to_go)"),
  status: z.enum(["liked", "want_to_go"]).optional().describe("liked: been there and like it; want_to_go: want to try it"),
  category: z.enum(PLACE_CATS).optional(), note: z.string().max(300).optional().describe("a short note"), rating: z.number().int().min(1).max(5).optional(),
  here: z.boolean().optional().describe("use where the owner is now: the latest phone point (OwnTracks), else the current stay"),
};
/* "here": the latest phone point within the last two hours, else the last stay today. Never logged. */
async function hereNow(): Promise<{ lat?: number; lng?: number; error?: string }> {
  const p = await owned("gps_pings").order("recorded_at", { ascending: false }).limit(1).select("lat,lng,recorded_at,source");
  const x = p.data && p.data[0];
  if (x && Date.now() - Date.parse(x.recorded_at) < 2 * 3600000) return { lat: x.lat, lng: x.lng };
  return { error: "no recent location from the phone (OwnTracks) in the last two hours; pass an address or a name instead" };
}
tool("create_place", {
  description:
    "Save a place — a named pin on the user's Location map, or a place the owner likes or wants to try (liked, status, category, note, rating). Give it an `address` (a name such as a cinema or café works: Berlin is tried first) and it's geocoded for you, or here: true for where the owner is now; pass `lat`/`lng` only if you already know the exact coordinates. Never guess coordinates. 'Call this place X' = here: true with name X.",
  inputSchema: z.object({ ...PLACE_LIKE,
    name: z.string().describe("what the user calls it, e.g. 'the good bakery'"),
    address: z.string().optional().describe("address or place name to geocode, e.g. 'Torstraße 100, Berlin'"),
    lat: z.number().optional().describe("latitude, decimal degrees — only if you already know it"),
    lng: z.number().optional().describe("longitude, decimal degrees — only if you already know it"),
    notes: z.string().optional(),
    linkedPeopleIds: z.array(z.string()).optional().describe("ids from list_people"),
  }),
  handler: async (args: any) => {
    // deno-lint-ignore no-explicit-any
    let place: any;
    if (args.here) { place = await hereNow(); }
    else {
      if (args.address && !/,/.test(args.address)) { const b = await resolvePlace({ ...args, address: args.address + ", Berlin" }); if (!b.error && b.lat != null) place = b; }
      if (!place) place = await resolvePlace(args);
    }
    if (place.error) return fail(place.error);
    if (place.lat == null || place.lng == null) return fail("pass either an address to geocode, here: true, or both lat and lng");
    const status = args.status || (args.liked ? "liked" : null);
    const { data, error } = await safeWrite((p) => db.from("points_of_interest").insert(p).select().single(), {
      user_id: OWNER, name: args.name, lat: place.lat, lng: place.lng,
      notes: args.note || args.notes || "", linked_people_ids: args.linkedPeopleIds || [],
      ...(status ? { liked: true, status } : {}), ...(args.category ? { category: args.category } : {}), ...(args.rating ? { rating: args.rating } : {}), source: whoAmI(),
    });
    if (error) return fail(error.message);
    return ok({ ok: true, id: data.id, lat: place.lat, lng: place.lng, resolvedFrom: place.resolvedFrom || null });
  },
});

tool("edit_place", {
  description:
    "Edit a saved place — by id, by its name (place), or the saved place where the owner is now (here: true, within 150 m) — rename it, move it, change its notes, or mark it liked / want to go with a category, note and rating. category (home, work, sport, friends, shopping, cafe, restaurant, …) decides how stays there are labelled on the Day page and the Life map (the saved place wins over Google's guess); changing it re-labels the stays there. 'This place is my gym' = here: true, category sport. 'Holmes Place is sport' = place 'Holmes Place', category sport. Only the fields you pass are changed. Passing `address` re-geocodes and moves the pin; passing `lat`/`lng` moves it to exactly those coordinates.",
  inputSchema: z.object({ ...PLACE_LIKE,
    id: z.string().optional().describe("the place's id (from list kind=pois); or give place, or here: true"),
    place: z.string().max(120).optional().describe("V2.5: the saved place's name instead of its id"),
    name: z.string().optional(),
    address: z.string().optional().describe("new address to geocode and move the pin to"),
    lat: z.number().optional(),
    lng: z.number().optional(),
    notes: z.string().optional(),
    linkedPeopleIds: z.array(z.string()).optional().describe("replaces the existing set"),
  }),
  handler: async (args: any) => {
    // V2.5: find the place by id, by name, or the nearest saved place to where the owner is now
    // deno-lint-ignore no-explicit-any
    let row: any = null;
    if (args.id) row = ((await owned("points_of_interest").eq("id", args.id).limit(1)).data || [])[0] || null;
    else if (args.place) {
      // deno-lint-ignore no-explicit-any
      const all = (((await owned("points_of_interest").is("archived_at", null)).data) || []) as any[], q = String(args.place).toLowerCase();
      const hits = all.filter((x) => String(x.name).toLowerCase() === q); const loose = hits.length ? hits : all.filter((x) => String(x.name).toLowerCase().indexOf(q) >= 0);
      if (loose.length > 1) return fail('more than one saved place matches "' + args.place + '": ' + loose.slice(0, 5).map((x) => x.name).join(", ") + ". Pass its id.");
      row = loose[0] || null; if (!row) return fail('no saved place called "' + args.place + '". Save it first with place action create.');
    } else if (args.here) {
      const h = await hereNow(); if (h.error) return fail(h.error);
      // deno-lint-ignore no-explicit-any
      const all = (((await owned("points_of_interest").is("archived_at", null)).data) || []) as any[];
      // deno-lint-ignore no-explicit-any
      let best: any = null, bd = 1e12; all.forEach((x) => { const d = PPPlaces.dist(h.lat!, h.lng!, x.lat, x.lng); if (d < bd) { bd = d; best = x; } });
      if (!best || bd > 150) return fail("no saved place within 150 m of where you are now. Save it with place action create, here: true, and a name.");
      row = best;
    } else return fail("pass id, place (its name) or here: true");
    if (!row) return fail("no saved place with that id");
    args.id = row.id;
    const patch: Record<string, unknown> = {};
    if (args.name !== undefined) patch.name = args.name;
    if (args.notes !== undefined) patch.notes = args.notes;
    if (args.linkedPeopleIds !== undefined) patch.linked_people_ids = args.linkedPeopleIds;
    if (args.note !== undefined) patch.notes = args.note;
    if (args.status !== undefined) { patch.status = args.status; patch.liked = true; } else if (args.liked !== undefined) { patch.liked = !!args.liked; patch.status = args.liked ? "liked" : null; }
    if (args.category !== undefined) patch.category = args.category; if (args.rating !== undefined) patch.rating = args.rating;
    // Only touch the coordinates when the caller actually asked to move it — an edit that
    // only renames a place must not silently re-geocode and shift the existing pin.
    if (args.address !== undefined || args.lat !== undefined || args.lng !== undefined) {
      const place = await resolvePlace(args);
      if (place.error) return fail(place.error);
      if (place.lat == null || place.lng == null) return fail("to move a place, pass an address to geocode, or both lat and lng");
      patch.lat = place.lat; patch.lng = place.lng;
    }
    if (Object.keys(patch).length === 0) return fail("nothing to update — pass at least one field");
    const { error } = await safeWrite((p) => db.from("points_of_interest").update(p).eq("id", args.id).eq("user_id", OWNER), patch);
    if (error) return fail(error.message);
    // V2.5: a new category re-labels the stays at this place (within 150 m); stays elsewhere keep theirs
    let relabelled = 0;
    if (args.category !== undefined) {
      const lat = +(patch.lat ?? row.lat), lng = +(patch.lng ?? row.lng), dLat = 0.0015, dLng = 0.0015 / Math.max(0.2, Math.cos(lat * Math.PI / 180));
      const vs = ((await owned("location_visits").select("id,lat,lng").gte("lat", lat - dLat).lte("lat", lat + dLat).gte("lng", lng - dLng).lte("lng", lng + dLng)).data || []) as { id: string; lat: number; lng: number }[];
      const ids = vs.filter((v) => PPPlaces.dist(lat, lng, +v.lat, +v.lng) <= 150).map((v) => v.id);
      for (let i = 0; i < ids.length; i += 200) { const up = await db.from("location_visits").update({ category: args.category }).in("id", ids.slice(i, i + 200)).eq("user_id", OWNER); if (!up.error) relabelled += Math.min(200, ids.length - i); }
    }
    return ok({ ok: true, place: patch.name ?? row.name, category: args.category ?? row.category ?? null, stays_relabelled: args.category !== undefined ? relabelled : undefined, lat: patch.lat ?? null, lng: patch.lng ?? null });
  },
});

/* V2.9.3: merge a place into a saved place. The source is an auto place (a cluster of stays on the Places list, named as
   shown there, e.g. "Main Street (west)") or another saved place. The saved place keeps what it took in
   (points_of_interest.merged_from, see _shared/places.js "MERGED PLACES"), so every stay there, past and future, counts
   as the saved place on the Places page, the Day page, get_day_places and list_places. The source is archived: a saved
   place gets archived_at and merged_into, a cluster's location_names cells get merged_into and merged_at. Nothing is
   deleted and no visit row is rewritten. */
// deno-lint-ignore no-explicit-any
async function visitsAllForPlaces(): Promise<any[]> {
  return await allStays();   // V2.9.6: one list of stays (imported stays win; live stays fill the rest)
}
// deno-lint-ignore no-explicit-any
function savedByRef(all: any[], ref: string, loose = true): { row?: any; error?: string } {
  const q = ref.trim().toLowerCase();
  let hit = all.filter((p) => p.id === ref.trim() || String(p.name || "").trim().toLowerCase() === q);
  if (!hit.length && loose) hit = all.filter((p) => String(p.name || "").toLowerCase().includes(q));
  if (hit.length > 1) return { error: "more than one saved place matches \"" + ref + "\": " + hit.slice(0, 5).map((p) => p.name).join(", ") + ". Use the full name or the id." };
  return hit.length ? { row: hit[0] } : {};
}
tool("merge_place", {
  description: "V2.9.3: fold a place into a saved place, for good. from: an auto place from the Places list (a street or area the stays were grouped under, by its name as shown, e.g. 'Main Street (west)'), or another saved place (name or id); into: the saved place that takes it in (name or id). All its stays, visits and hours then count as the saved place everywhere (Places, Day page, get_day_places, list_places), also future stays there. The source is archived, not deleted. The reply says how many visits and hours moved. Merging the same thing again changes nothing.",
  inputSchema: z.object({
    from: z.string().min(2).max(160).describe("the place to fold in: an auto place by its name on the Places list, or a saved place (name or id)"),
    into: z.string().min(2).max(160).describe("the saved place that takes it in (name or id)"),
  }),
  handler: async (a: { from: string; into: string }) => {
    // deno-lint-ignore no-explicit-any
    const all: any[] = (await owned("points_of_interest").is("archived_at", null)).data || [];
    const t = savedByRef(all, a.into); if (t.error) return fail(t.error);
    if (!t.row) return fail("no saved place called \"" + a.into + "\". Save it first with place action create.");
    const target = t.row, ref = a.from.trim(), low = ref.toLowerCase(), now = new Date().toISOString();
    // deno-lint-ignore no-explicit-any
    const had: any[] = Array.isArray(target.merged_from) ? target.merged_from : [];
    const prev = had.find((x) => x && (x.id === ref || String(x.name || "").trim().toLowerCase() === low));
    if (prev) return ok({ ok: true, result: "already merged", from: prev.name, into: target.name, visits_moved: prev.visits || 0, hours_moved: prev.hours || 0, merged_at: prev.at || null });
    const vis = await visitsAllForPlaces(), names = PPPlaces.namesMap(((await owned("location_names")).data) || []);
    // deno-lint-ignore no-explicit-any
    let entry: any = null, src: any = null;
    const exact = savedByRef(all, ref, false); if (exact.error) return fail(exact.error);
    if (!exact.row) {
      // an auto place: the Places list's own grouping (all time), then the wider one (single stops and passing points too)
      // deno-lint-ignore no-explicit-any
      const pick = (list: any[]) => { const own = list.filter((k) => k.kind !== "place"); const ex = own.filter((k) => String(k.name || "").toLowerCase() === low || k.key === ref || (k.keys && k.keys[ref])); return ex.length ? ex : own.filter((k) => String(k.name || "").toLowerCase().includes(low)); };
      let hits = pick(PPPlaces.known(vis, all, names, { keys: true }));
      if (!hits.length) hits = pick(PPPlaces.known(vis, all, names, { keys: true, min: -1, withTravel: true }));
      if (hits.length > 1) return fail("more than one place matches \"" + a.from + "\": " + hits.slice(0, 5).map((k) => k.name).join(", ") + ". Say the full name as on the Places list.");
      if (hits.length === 1) { const k = hits[0]; entry = { kind: "cluster", name: k.name, keys: Object.keys(k.keys || {}), visits: k.visits, hours: Math.round(k.hours * 10) / 10, first: k.first, last: k.last, at: now }; }
    }
    if (!entry) {
      const s1 = exact.row ? exact : savedByRef(all, ref); if (s1.error) return fail(s1.error);
      if (!s1.row) return fail("no auto place or saved place called \"" + a.from + "\". Auto places are named as on the Places list (list kind places, been: true).");
      src = s1.row; if (src.id === target.id) return fail("\"" + target.name + "\" is the place itself; nothing to merge");
      // deno-lint-ignore no-explicit-any
      const k = PPPlaces.known(vis, all, names, { min: -1, withTravel: true }).find((x: any) => x.place_id === src.id);
      entry = { kind: "place", id: src.id, name: src.name, lat: src.lat, lng: src.lng, home: PPPlaces.isHomePlace(src), category: src.category || null, visits: k ? k.visits : 0, hours: k ? Math.round(k.hours * 10) / 10 : 0, first: k ? k.first : null, last: k ? k.last : null, at: now };
    }
    // the saved place first (that is what moves the stays), then the source is archived
    // deno-lint-ignore no-explicit-any
    const carried: any[] = src && Array.isArray(src.merged_from) ? src.merged_from : [];
    const up = await db.from("points_of_interest").update({ merged_from: had.concat(carried, [entry]) }).eq("id", target.id).eq("user_id", OWNER);
    if (up.error) return fail(up.error.message + (/merged_from/.test(up.error.message) ? " (has migration 20261225030310_v293_place_merge been run?)" : ""));
    let archived = 0;
    if (src) { const ar = await db.from("points_of_interest").update({ archived_at: now, merged_into: target.id }).eq("id", src.id).eq("user_id", OWNER); if (ar.error) return fail("merged, but the old place is not archived yet: " + ar.error.message); archived = 1; }
    else for (let i = 0; i < entry.keys.length; i += 200) { const ar = await db.from("location_names").update({ merged_into: target.id, merged_at: now }).eq("user_id", OWNER).in("key", entry.keys.slice(i, i + 200)).is("merged_into", null).select("key"); if (!ar.error) archived += (ar.data || []).length; }
    return ok({ ok: true, result: "merged", from: entry.name, from_kind: src ? "saved place" : "auto place", into: target.name, visits_moved: entry.visits, hours_moved: entry.hours, first: entry.first, last: entry.last,
      source_archived: src ? true : archived > 0, note: "Every stay there now counts as " + target.name + ", also future ones. The old " + (src ? "saved place" : "auto place") + " is archived, not deleted." });
  },
});

tool("set_item_location", {
  description:
    "Attach a location to an action, event, or person (a person's is their home). Give an `address` and it's geocoded; pass `lat`/`lng` only if you already know them. Pass `clear: true` to remove the location instead.",
  inputSchema: z.object({
    kind: z.enum(["action", "event", "person"]),
    id: z.string(),
    address: z.string().optional(),
    lat: z.number().optional(),
    lng: z.number().optional(),
    clear: z.boolean().optional().describe("remove the location from this item"),
  }),
  handler: async (args: any) => {
    const TABLES: Record<string, string> = { action: "actions", event: "events", person: "people" };
    const table = TABLES[args.kind];
    // A person's home lives in home_lat/home_lng with no address column of its own —
    // the other three share the location_address/lat/lng shape.
    const isPerson = args.kind === "person";
    if (args.clear) {
      const cleared = isPerson
        ? { home_lat: null, home_lng: null }
        : { location_address: null, location_lat: null, location_lng: null };
      const { error } = await safeWrite((p) => db.from(table).update(p).eq("id", args.id).eq("user_id", OWNER), cleared);
      if (error) return fail(error.message);
      return ok({ ok: true, cleared: true });
    }
    const place = await resolvePlace(args);
    if (place.error) return fail(place.error);
    if (place.lat == null || place.lng == null) return fail("pass either an address to geocode, or both lat and lng (or clear: true)");
    const patch = isPerson
      ? { home_lat: place.lat, home_lng: place.lng }
      : { location_address: place.address, location_lat: place.lat, location_lng: place.lng };
    const { error } = await safeWrite((p) => db.from(table).update(p).eq("id", args.id).eq("user_id", OWNER), patch);
    if (error) return fail(error.message);
    return ok({ ok: true, lat: place.lat, lng: place.lng, resolvedFrom: place.resolvedFrom || null });
  },
});

tool("log_transaction", {
  description:
    "Record one transaction the owner tells you about (cash, or one not yet read from the bank) in the finance ledger. Amount is POSITIVE for money in and NEGATIVE for money out: a 12 EUR lunch is -12. account is the account's key, name or id (get_finance view accounts lists them); accountId still works. Without a category it is matched by the rules, and if none fits it goes to 'To check'. The same transaction sent twice is kept once.",
  inputSchema: z.object({
    account: z.string().max(120).optional().describe("the account's key, name or id"),
    accountId: z.string().optional().describe("older name for account"),
    amount: z.number().describe("positive = money in, negative = money out"),
    description: z.string().min(1).max(400).describe("who it was paid to or from, and what for"),
    date: z.string().regex(FIN_DAY, "use YYYY-MM-DD").optional().describe("defaults to today (Berlin)"),
    category: z.string().max(80).optional().describe("a category name from the Spending page"),
    area: z.enum(AREA_INPUT).optional().describe("ignored, kept so older calls still work"),
    subcategory: z.string().optional().describe("older name for category"),
  }),
  // deno-lint-ignore no-explicit-any
  handler: async (args: any) => {
    const ref = args.account || args.accountId; if (!ref) return fail("say which account (its key, name or id)");
    const date = args.date || berlinToday(); if (date > berlinToday()) return fail("date is in the future");
    const [acc, rules, cats] = await Promise.all([owned("fin_accounts").is("archived_at", null), owned("fin_rules").is("archived_at", null), owned("fin_categories").is("archived_at", null)]);
    if (acc.error) return fail(acc.error.message + FIN2_HINT);
    const row = finFind(acc.data || [], undefined, ref);
    // deno-lint-ignore no-explicit-any
    if (!row) return fail("no account matches '" + ref + "'. Known: " + (acc.data || []).map((y: any) => y.bank + "/" + y.key).join(", "));
    const t = { date, amount: args.amount, counterparty: PPFin.scrub(String(args.description)).slice(0, 160), purpose: "" };
    const fingerprint = PPFin.fingerprints([t])[0];
    const had = await db.from("fin_transactions").select("id").eq("user_id", OWNER).eq("account_id", row.id).eq("fingerprint", fingerprint).limit(1);
    if (had.error) return fail(had.error.message);
    if (had.data && had.data[0]) return ok({ ok: true, id: had.data[0].id, alreadyThere: true });
    // deno-lint-ignore no-explicit-any
    const named = String(args.category || args.subcategory || "").trim(), known = (cats.error ? [] : cats.data || []).find((c: any) => c.name.toLowerCase() === named.toLowerCase());
    const category = known ? known.name : (named || PPFin.categorize(t, rules.error ? [] : rules.data || []));
    // deno-lint-ignore no-explicit-any
    const grp = known ? known.category_group : ((cats.data || []).find((c: any) => category && c.name.toLowerCase() === String(category).toLowerCase()) || {}).category_group;
    const kind = grp === "internal" ? "internal" : grp === "investment" ? "investment" : grp === "loan" ? "loan_payment" : grp === "income" || args.amount > 0 ? "income" : "spending";
    const { data, error } = await safeWrite((p) => db.from("fin_transactions").insert(p).select("id").single(), {
      user_id: OWNER, account_id: row.id, ...t, category: category || null, kind, internal: kind === "internal", fingerprint, source: "claude",
    });
    if (error) return fail(error.message + FIN2_HINT);
    return ok({ ok: true, id: data.id, account: row.name, category: category || null, toCheck: !category });
  },
});

// ============================ HEALTH ========================================
// What Claude reads from Garmin Connect and Hevy, written here so the app's Health page can show
// it. Owner-only: none of these are in AGENT_READABLE, so the agent token cannot read or write
// health data.
//
// Every write is an idempotent upsert on a natural key (the day, the workout's source id, ...):
//   * a field you leave out is left alone, so a partial day (steps at noon, sleep in the morning)
//     can be sent as it becomes known;
//   * a value that was not measured is left out or sent as null, never 0;
//   * sending the same data twice changes nothing and writes nothing, so the activity log gets
//     one entry per real change;
//   * nothing is deleted: a set that disappears from a re-synced workout is marked superseded.
// Tables: migration_health_v2.sql.
const HEALTH_HINT = " (has migration_health_v2.sql been run?)";
const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD");
const CLOCK = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "use 24h HH:MM, local time");
const MUSCLE_KEYS = ["chest", "shoulders", "rear", "traps", "lats", "lower_back", "biceps", "triceps", "forearms", "abs", "obliques", "quads", "hamstrings", "glutes", "adductors", "calves"] as const;
// Hevy's muscle names (and a few common spellings) → the page's keys. Anything else is ignored.
const MUSCLE_ALIAS: Record<string, string> = {
  abdominals: "abs", core: "abs", quadriceps: "quads", upper_back: "lats", back: "lats", abductors: "glutes",
  rear_delts: "rear", rear_deltoids: "rear", deltoids: "shoulders", delts: "shoulders", trapezius: "traps",
  pectorals: "chest", pecs: "chest", hamstring: "hamstrings", calf: "calves", glute: "glutes", lower_back: "lower_back",
};
function muscleKey(v: unknown): string | null {
  const k = String(v || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (!k) return null;
  if ((MUSCLE_KEYS as readonly string[]).includes(k)) return k;
  return MUSCLE_ALIAS[k] || null;
}
function addDays(day: string, n: number): string {
  const d = new Date(day + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
// Key order inside jsonb is not preserved by Postgres, so compare JSON with sorted keys.
function stable(v: unknown): string {
  if (Array.isArray(v)) return "[" + v.map(stable).join(",") + "]";
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return "{" + Object.keys(o).sort().map((k) => JSON.stringify(k) + ":" + stable(o[k])).join(",") + "}";
  }
  return JSON.stringify(v);
}
// "Is this the value already stored?" — tolerant of how Postgres hands values back
// (time as HH:MM:SS, timestamps in UTC, numerics as numbers or strings).
function sameVal(a: unknown, b: unknown): boolean {
  if (a == null && b == null) return true;
  if (a == null || b == null) return false;
  if (typeof a === "object" || typeof b === "object") return stable(a) === stable(b);
  const sa = String(a), sb = String(b);
  if (sa === sb) return true;
  const clock = /^\d\d:\d\d(:\d\d(\.\d+)?)?$/;
  if (clock.test(sa) && clock.test(sb)) return sa.slice(0, 5) === sb.slice(0, 5);
  if (sa.includes("T") && sb.includes("T")) {
    const ta = Date.parse(sa), tb = Date.parse(sb);
    if (!isNaN(ta) && !isNaN(tb)) return ta === tb;
  }
  if (sa.trim() !== "" && sb.trim() !== "" && !isNaN(Number(sa)) && !isNaN(Number(sb))) return Number(sa) === Number(sb);
  return false;
}
// Insert the row, or update only the fields that actually differ. Returns what happened.
async function healthUpsert(
  table: string, key: Record<string, unknown>, fields: Record<string, unknown>, stamps: string[] = ["updated_at"],
): Promise<{ error?: string; id?: string; result?: "created" | "updated" | "unchanged"; changed?: string[] }> {
  let q = db.from(table).select("*").eq("user_id", OWNER);
  for (const [k, v] of Object.entries(key)) q = q.eq(k, v as any);
  const found = await q.limit(1);
  if (found.error) return { error: found.error.message + HEALTH_HINT };
  const patch: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) patch[k] = v;
  const existing = found.data && found.data[0];
  if (!existing) {
    const ins = await db.from(table).insert({ user_id: OWNER, ...key, ...patch }).select("id").single();
    if (ins.error) return { error: ins.error.message + HEALTH_HINT };
    return { id: ins.data.id, result: "created", changed: Object.keys(patch) };
  }
  const changed = Object.keys(patch).filter((k) => !sameVal(existing[k], patch[k]));
  if (!changed.length) {
    // V2.9.8: a re-read that changes nothing still says the day was read now (so a topped-up day is not left partial)
    if (stamps.includes("synced_at")) await db.from(table).update({ synced_at: new Date().toISOString() }).eq("id", existing.id).eq("user_id", OWNER);
    return { id: existing.id, result: "unchanged", changed: [] };
  }
  const upd: Record<string, unknown> = {};
  changed.forEach((k) => { upd[k] = patch[k]; });
  const now = new Date().toISOString();
  stamps.forEach((s) => { upd[s] = now; });
  const res = await db.from(table).update(upd).eq("id", existing.id).eq("user_id", OWNER);
  if (res.error) return { error: res.error.message + HEALTH_HINT };
  return { id: existing.id, result: "updated", changed };
}
const pct = () => z.number().int().min(0).max(100).nullable().optional();
const mins = () => z.number().int().min(0).max(1440).nullable().optional();

tool("upsert_health_day", {
  description:
    "Save one day of Garmin data (sleep, heart, Body Battery, stress, movement) for the Health page. Idempotent per date: call it again as the day fills in, sending only the fields you actually read. NEVER send 0 or a guess for something that was not measured — leave the field out (or send null to clear a wrong value). If the watch was not worn at night, simply omit the sleep fields. Read the overnight HRV (hrvAvg, hrvStatus), Body Battery high and low, and training readiness too whenever Garmin shows them: the reply lists which of these the day still lacks. Sleep belongs to the date the night ENDED on. Clock times are local 24h HH:MM.",
  inputSchema: z.object({
    date: DAY.optional().describe("the day; defaults to today (Berlin)"),
    sleepScore: pct(), sleepMinutes: mins().describe("time asleep, in minutes"),
    bedTime: CLOCK.nullable().optional().describe("fell asleep at, e.g. 01:42"),
    wakeTime: CLOCK.nullable().optional(),
    deepMinutes: mins(), lightMinutes: mins(), remMinutes: mins(), awakeMinutes: mins(),
    sleepStress: z.number().min(0).max(100).nullable().optional(),
    restingHr: z.number().int().min(20).max(150).nullable().optional(),
    hrvAvg: z.number().int().min(1).max(300).nullable().optional().describe("overnight HRV average, ms"),
    hrvStatus: z.string().nullable().optional().describe("Garmin's word: balanced, unbalanced, low, poor"),
    maxHr: z.number().int().min(30).max(250).nullable().optional(),
    bodyBatteryNow: pct(), bodyBatteryHigh: pct().describe("the morning peak"), bodyBatteryLow: pct(),
    bodyBatteryCharged: z.number().int().min(0).max(200).nullable().optional(),
    bodyBatteryDrained: z.number().int().min(0).max(200).nullable().optional(),
    bodyBatteryCurve: z.array(z.tuple([z.number().min(0).max(24), z.number().min(0).max(100)])).max(480).nullable().optional()
      .describe("optional points across the day as [hour, value], e.g. [[0,41],[6.5,78]]"),
    stressSeries: z.array(z.tuple([z.number().min(0).max(24), z.number().min(-2).max(100)])).max(480).nullable().optional()
      .describe("V2.3: Garmin's stress timeline as [hour, stress], e.g. every 15 or 3 minutes: [[0.25,22],[0.5,25]]. Negative values (Garmin's 'rest' / 'activity' markers) are dropped. Feeds the Day timeline's stress lane"),
    stress_series: z.array(z.tuple([z.number().min(0).max(24), z.number().min(-2).max(100)])).max(480).nullable().optional().describe("same as stressSeries"),
    body_battery_series: z.array(z.tuple([z.number().min(0).max(24), z.number().min(0).max(100)])).max(480).nullable().optional().describe("V2.4: Garmin's all-day Body Battery as [hour, value] (same as bodyBatteryCurve); feeds the Day timeline's Body battery lane"),
    heartRateSeries: z.array(z.tuple([z.number().min(0).max(24), z.number().min(0).max(250)])).max(480).nullable().optional()
      .describe("V2.8: Garmin's heart rate through the day as [hour, bpm], every 5 minutes; a thin line under the Day page's stress curve"),
    hrvReadings: z.array(z.tuple([z.number().min(-12).max(24), z.number().min(1).max(300)])).max(240).nullable().optional()
      .describe("V2.8: the overnight HRV readings as [hour, ms]; hours before midnight are negative (-1.5 = 22:30 the evening before)"),
    hrvWeeklyAvg: z.number().int().min(1).max(300).nullable().optional().describe("V2.8: Garmin's 7-day HRV average, ms"),
    stressAvg: pct(), stressLowMinutes: mins(), stressMediumMinutes: mins(), stressHighMinutes: mins(),
    steps: z.number().int().min(0).max(100000).nullable().optional(),
    stepsGoal: z.number().int().min(0).max(100000).nullable().optional().describe("Garmin's goal for that day"),
    intensityMinutes: z.number().int().min(0).max(1440).nullable().optional().describe("that day's intensity minutes"),
    activeCalories: z.number().int().min(0).max(20000).nullable().optional(),
    vo2Max: z.number().min(10).max(90).nullable().optional(),
    trainingReadiness: pct().describe("Garmin's own training readiness, shown beside the page's score"),
    source: z.string().optional().describe("defaults to 'garmin'"),
  }),
  handler: async (a: any) => {
    const date = a.date || berlinToday();
    const fields: Record<string, unknown> = healthDayFields(a);
    if (!Object.values(fields).some((v) => v !== undefined)) return fail("Nothing to save: send at least one measured field.");
    const r = await healthUpsert("health_daily", { date }, fields, ["updated_at", "synced_at"]);
    if (r.error) return fail(r.error);
    // which recovery readings this day still lacks, so a sync that never reads them is visible
    const row = await owned("health_daily").eq("date", date).maybeSingle();
    const want: Record<string, string> = { hrv_avg: "hrvAvg", hrv_status: "hrvStatus", body_battery_high: "bodyBatteryHigh", body_battery_low: "bodyBatteryLow", training_readiness: "trainingReadiness" };
    const stillEmpty = row.data ? Object.keys(want).filter((k) => row.data[k] == null).map((k) => want[k]) : [];
    await refreshGoalScores().catch(() => null);
    // V2.4: a day keeps updating until a sync after it ended; list recent days whose last sync was before their end
    const since = addDays(berlinToday(), -6);
    // deno-lint-ignore no-explicit-any
    const recent = (((await owned("health_daily").gte("date", since).lt("date", berlinToday()).is("archived_at", null).select("date,synced_at")).data) || []) as any[];
    const partial = recent.filter((x) => PPHomeBrief.isPartial(x.date, x.synced_at, berlinToday(), PPPlaces.dayStart)).map((x) => String(x.date).slice(0, 10)).sort();
    return ok({ ok: true, date, result: r.result, changed: r.changed, stillEmpty: stillEmpty.length ? stillEmpty : undefined,
      partial_days: partial.length ? partial : undefined, note: partial.length ? "These past days were last written before 17:00 that day: read them again from Garmin and send them (steps, stress, body battery and the series)." : undefined });
  },
});

tool("upsert_workout", {
  description:
    "Save one strength session (from Hevy) with its exercises and sets. Idempotent per sourceId: re-sending the same workout changes nothing; re-sending an edited one updates it, and sets that are no longer there are marked superseded, not deleted. Send every exercise in order with every set. Weight in kg. If Hevy shows which muscles an exercise works, pass primaryMuscle/secondaryMuscles so the body model can use them.",
  inputSchema: z.object({
    sourceId: z.string().min(1).describe("Hevy's workout id (from its URL). If there is none, use 'manual-YYYY-MM-DD-1'"),
    date: DAY,
    startedAt: z.string().optional().describe("ALWAYS send it when Hevy shows it: the workout's start_time as an ISO timestamp with offset, e.g. 2026-11-08T18:30:00+01:00. Without it the Command Center cannot place the workout on the timeline"),
    durationMinutes: z.number().int().min(1).max(600).optional().describe("Hevy's end_time minus start_time, in whole minutes (not the sum of set times)"),
    routine: z.string().optional().describe("e.g. 'Full Body A' — used for the A → B → C rotation"),
    title: z.string().optional(),
    notes: z.string().optional(),
    source: z.string().optional().describe("defaults to 'hevy'"),
    exercises: z.array(z.object({
      name: z.string().min(1),
      templateId: z.string().optional().describe("Hevy's exercise template id, if visible"),
      primaryMuscle: z.string().optional().describe("Hevy's muscle name, e.g. chest, lats, quadriceps, abdominals"),
      secondaryMuscles: z.array(z.string()).optional(),
      sets: z.array(z.object({
        weightKg: z.number().min(0).max(1000).nullable().optional(),
        reps: z.number().int().min(0).max(1000).nullable().optional(),
        distanceM: z.number().min(0).nullable().optional(),
        durationSeconds: z.number().int().min(0).nullable().optional(),
        rpe: z.number().min(1).max(10).nullable().optional(),
        type: z.enum(["normal", "warmup", "dropset", "failure"]).optional(),
        isPr: z.boolean().optional().describe("true if Hevy marked this set as a personal record"),
      })).min(1),
    })).min(1),
  }),
  handler: async (a: any) => {
    const source = a.source || "hevy";
    let volume = 0, prs = 0, setCount = 0;
    const rows: any[] = [];
    a.exercises.forEach((ex: any, ei: number) => {
      ex.sets.forEach((s: any, si: number) => {
        const type = s.type || "normal";
        if (type !== "warmup" && s.weightKg != null && s.reps != null) volume += s.weightKg * s.reps;
        if (s.isPr) prs++;
        setCount++;
        rows.push({
          exercise_index: ei, set_index: si, exercise: ex.name, exercise_template_id: ex.templateId ?? null, set_type: type,
          weight_kg: s.weightKg ?? null, reps: s.reps ?? null, distance_m: s.distanceM ?? null,
          duration_seconds: s.durationSeconds ?? null, rpe: s.rpe ?? null, is_pr: !!s.isPr,
        });
      });
    });
    const head = await healthUpsert("workouts", { source, source_id: a.sourceId }, {
      date: a.date, started_at: a.startedAt, duration_minutes: a.durationMinutes, routine: a.routine, title: a.title,
      notes: a.notes, volume_kg: Math.round(volume * 10) / 10, pr_count: prs,
    });
    if (head.error) return fail(head.error);
    const workoutId = head.id!;

    // Sets: write only what differs, mark what vanished.
    const cur = await db.from("workout_sets").select("*").eq("workout_id", workoutId).eq("user_id", OWNER);
    if (cur.error) return fail(cur.error.message + HEALTH_HINT);
    const byKey: Record<string, any> = {};
    (cur.data || []).forEach((r: any) => { byKey[r.exercise_index + ":" + r.set_index] = r; });
    const cols = ["exercise", "exercise_template_id", "set_type", "weight_kg", "reps", "distance_m", "duration_seconds", "rpe", "is_pr"];
    const toWrite = rows.filter((r) => {
      const e = byKey[r.exercise_index + ":" + r.set_index];
      return !e || e.superseded_at || cols.some((c) => !sameVal(e[c], r[c]));
    });
    if (toWrite.length) {
      const up = await db.from("workout_sets").upsert(
        toWrite.map((r) => ({ ...r, user_id: OWNER, workout_id: workoutId, superseded_at: null })),
        { onConflict: "workout_id,exercise_index,set_index" },
      );
      if (up.error) return fail(up.error.message + HEALTH_HINT);
    }
    const keep = new Set(rows.map((r) => r.exercise_index + ":" + r.set_index));
    const gone = (cur.data || []).filter((r: any) => !r.superseded_at && !keep.has(r.exercise_index + ":" + r.set_index)).map((r: any) => r.id);
    if (gone.length) {
      const sup = await db.from("workout_sets").update({ superseded_at: new Date().toISOString() }).in("id", gone).eq("user_id", OWNER);
      if (sup.error) return fail(sup.error.message);
    }

    // Remember which muscles each exercise works, when Hevy told us.
    const unknownMuscles: string[] = [];
    for (const ex of a.exercises) {
      if (!ex.primaryMuscle) continue;
      const primary = muscleKey(ex.primaryMuscle);
      if (!primary) { unknownMuscles.push(ex.name + ": " + ex.primaryMuscle); continue; }
      const secondary = Array.from(new Set((ex.secondaryMuscles || []).map(muscleKey).filter((m: string | null) => m && m !== primary)));
      const m = await healthUpsert("exercise_muscle_map", { exercise_key: String(ex.name).trim().toLowerCase() }, {
        exercise: ex.name, exercise_template_id: ex.templateId, primary_muscle: primary, secondary_muscles: secondary,
      });
      if (m.error) return fail(m.error);
    }
    const setsChanged = toWrite.length + gone.length;
    await refreshGoalScores().catch(() => null);
    return ok({
      ok: true, id: workoutId,
      result: head.result === "created" ? "created" : (head.result === "updated" || setsChanged ? "updated" : "unchanged"),
      sets: setCount, setsWritten: toWrite.length, setsSuperseded: gone.length, volumeKg: Math.round(volume * 10) / 10, prs,
      ...(unknownMuscles.length ? { unmappedMuscles: unknownMuscles } : {}),
      ...(a.startedAt ? {} : { missingStartedAt: "No startedAt was sent, so this workout cannot be placed on the calendar. Read Hevy's start_time and end_time and send this workout again with startedAt and durationMinutes." }),
    });
  },
});

tool("upsert_activity", {
  description:
    "Save one non-strength activity from Garmin: a swim, sauna, walk, run or row. Idempotent per sourceId (Garmin's activity id).",
  inputSchema: z.object({
    sourceId: z.string().min(1).describe("Garmin's activity id. If there is none, use 'manual-YYYY-MM-DD-swim'"),
    date: DAY,
    type: z.enum(["swim", "sauna", "walk", "run", "row", "bike", "hike", "other"]),
    name: z.string().optional(),
    startedAt: z.string().optional().describe("ISO timestamp with offset"),
    durationMinutes: z.number().min(0).max(1440).nullable().optional(),
    distanceM: z.number().min(0).nullable().optional().describe("metres — a 225 m swim is 225"),
    calories: z.number().int().min(0).nullable().optional(),
    avgHr: z.number().int().min(20).max(250).nullable().optional(),
    maxHr: z.number().int().min(20).max(250).nullable().optional(),
    source: z.string().optional().describe("defaults to 'garmin'"),
  }),
  handler: async (a: any) => {
    const r = await healthUpsert("activities", { source: a.source || "garmin", source_id: a.sourceId }, {
      date: a.date, type: a.type, name: a.name, started_at: a.startedAt, duration_minutes: a.durationMinutes,
      distance_m: a.distanceM, calories: a.calories, avg_hr: a.avgHr, max_hr: a.maxHr,
    });
    if (r.error) return fail(r.error);
    return ok({ ok: true, id: r.id, result: r.result });
  },
});

tool("log_body_metric", {
  description:
    "Record a body measurement for a day: weight_kg, body_fat_pct, muscle_mass_kg or waist_cm (one value per metric per day; logging again for the same day replaces it), or blood_pressure with systolic, diastolic and optional pulse (several readings a day are kept; the same time again updates that reading).",
  inputSchema: z.object({
    metric: z.enum(["weight_kg", "body_fat_pct", "muscle_mass_kg", "waist_cm", "blood_pressure"]),
    value: z.number().positive().max(500).optional().describe("for every metric except blood_pressure"),
    systolic: z.number().int().min(50).max(260).optional(), diastolic: z.number().int().min(30).max(180).optional(), pulse: z.number().int().min(25).max(230).optional(),
    measuredAt: z.string().optional().describe("blood pressure: ISO time with offset; default now"),
    note: z.string().max(200).optional(),
    date: DAY.optional().describe("defaults to today (Berlin)"),
    source: z.string().optional().describe("where it came from: garmin, scale, manual"),
  }),
  handler: async (a: any) => {
    if (a.metric === "blood_pressure") {
      if (a.systolic == null || a.diastolic == null) return fail("blood_pressure needs systolic and diastolic.");
      if (a.diastolic >= a.systolic) return fail("diastolic should be lower than systolic; check the order.");
      const at = a.measuredAt ? new Date(a.measuredAt) : new Date();
      if (isNaN(at.getTime())) return fail("measuredAt is not a valid time.");
      const day = a.date || at.toLocaleDateString("en-CA", { timeZone: "Europe/Berlin" });
      const r = await healthUpsert("bp_readings", { measured_at: at.toISOString() }, { date: day, systolic: a.systolic, diastolic: a.diastolic, pulse: a.pulse ?? null, note: a.note ?? null, source: a.source || "manual" });
      if (r.error) return fail(r.error + " (run _Memory/migration_health_v3.sql)");
      await mirrorMetric("bp_readings", r.id!);
      const row = (await owned("bp_readings").eq("id", r.id!).single()).data;
      return ok({ ok: true, result: r.result, reading: row });
    }
    if (a.value == null) return fail("value is required for " + a.metric + ".");
    const date = a.date || berlinToday();
    const r = await healthUpsert("body_metrics", { date, metric: a.metric }, { value: a.value, source: a.source });
    if (r.error) return fail(r.error);
    await mirrorMetric("body_metrics", r.id!);
    return ok({ ok: true, id: r.id, date, result: r.result });
  },
});

tool("set_health_status", {
  description:
    "Mark a period as sick, injured or on a break — the Health page then pauses targets and streaks and marks the period on its charts — or set 'normal' to end the current period. Use it when the user says they are ill, hurt, travelling, or well again.",
  inputSchema: z.object({
    status: z.enum(["normal", "sick", "injured", "break"]),
    startDate: DAY.optional().describe("first day of the period; defaults to today (Berlin). Ignored for 'normal'"),
    endDate: DAY.optional().describe("last day of the period. For 'normal': the last day of the period being closed, default yesterday"),
    closeStart: DAY.optional().describe("for 'normal': close (or correct the end of) the period that started on this day, even if it already has an end date"),
    note: z.string().optional(),
  }),
  handler: async (a: any) => {
    const today = berlinToday();
    const every = await owned("health_status").is("archived_at", null).order("start_date", { ascending: false });
    if (every.error) return fail(every.error.message + HEALTH_HINT);
    // open = no end date yet, or an end date today or later (a period entered with a planned end still counts)
    const open = { data: (every.data || []).filter((r: any) => !r.end_date || r.end_date >= today) };
    const now = new Date().toISOString();
    const close = async (row: any, end: string) => {
      const e = end < row.start_date ? row.start_date : end;
      return await db.from("health_status").update({ end_date: e, updated_at: now }).eq("id", row.id).eq("user_id", OWNER);
    };
    if (a.status === "normal") {
      const end = a.endDate || addDays(today, -1);
      const targets = a.closeStart ? (every.data || []).filter((r: any) => r.start_date === a.closeStart) : (open.data || []);
      if (!targets.length) {
        const last = (every.data || [])[0];
        return ok({ ok: true, status: "normal", closed: 0, message: a.closeStart ? "No period starts on " + a.closeStart + "." : last ? "Nothing was open. The latest period (" + last.status + ") runs " + last.start_date + " to " + last.end_date + "; pass closeStart to change its end." : "No periods recorded.", latest: last ? { status: last.status, start: last.start_date, end: last.end_date } : null });
      }
      const closed = [];
      for (const row of targets) { const e = end < row.start_date ? row.start_date : end; const r = await close(row, e); if (r.error) return fail(r.error.message); closed.push({ status: row.status, start: row.start_date, end: e }); }
      return ok({ ok: true, status: "normal", closed: closed.length, periods: closed });
    }
    const start = a.startDate || today;
    const same = (open.data || []).find((r: any) => r.status === a.status);
    if (same && !a.endDate) {
      const patch: Record<string, unknown> = {};
      if (a.note !== undefined && a.note !== same.note) patch.note = a.note;
      if (a.startDate && a.startDate !== same.start_date) patch.start_date = a.startDate;
      if (!Object.keys(patch).length) return ok({ ok: true, id: same.id, result: "unchanged" });
      const r = await db.from("health_status").update({ ...patch, updated_at: now }).eq("id", same.id).eq("user_id", OWNER);
      if (r.error) return fail(r.error.message);
      return ok({ ok: true, id: same.id, result: "updated" });
    }
    // A closed period sent again (same status + start) is the same period, not a new one.
    const dup = await owned("health_status").eq("status", a.status).eq("start_date", start).is("archived_at", null).limit(1);
    if (dup.error) return fail(dup.error.message + HEALTH_HINT);
    if (dup.data && dup.data[0]) {
      const r = await healthUpsert("health_status", { id: dup.data[0].id }, { end_date: a.endDate ?? undefined, note: a.note });
      if (r.error) return fail(r.error);
      return ok({ ok: true, id: r.id, result: r.result });
    }
    if (a.endDate && a.endDate < start) return fail("endDate is before startDate.");
    if (!a.endDate) for (const row of open.data || []) { const r = await close(row, addDays(start, -1)); if (r.error) return fail(r.error.message); }
    const ins = await db.from("health_status").insert({
      user_id: OWNER, status: a.status, start_date: start, end_date: a.endDate || null, note: a.note || null,
    }).select("id").single();
    if (ins.error) return fail(ins.error.message + HEALTH_HINT);
    return ok({ ok: true, id: ins.data.id, result: "created" });
  },
});

tool("set_health_flag", {
  description:
    "Track a body region that needs attention, e.g. lower_back = recovering. One flag per region; setting it again updates it. 'cleared' keeps the history visible as resolved. Regions: lower_back, upper_back, neck, shoulder, elbow, wrist, hip, knee, ankle (or any short name — unknown regions show in the list but not on the figure).",
  inputSchema: z.object({
    region: z.string().min(1).describe("snake_case, e.g. lower_back"),
    state: z.enum(["watch", "recovering", "cleared"]),
    note: z.string().optional().describe("one calm sentence: what it is and how it is going"),
    since: DAY.optional().describe("when it started"),
  }),
  handler: async (a: any) => {
    const region = String(a.region).trim().toLowerCase().replace(/[\s-]+/g, "_");
    const r = await healthUpsert("health_flags", { region }, { state: a.state, note: a.note, since: a.since });
    if (r.error) return fail(r.error);
    await mirrorFlag(r.id!);   // so it shows on the Body page
    return ok({ ok: true, id: r.id, region, result: r.result });
  },
});

tool("write_health_brief", {
  description:
    "Write today's brief for the Health page ('Today's plan'): a one-line headline, an optional short summary, and up to four recommendations, each with a reason drawn from the data. Call get_health_summary first. Tone: calm, encouraging, honest, never guilt-tripping; no medical claims. One brief per day — writing again replaces it. If the user is sick, injured or on a break, recommend rest and do not set training targets.",
  inputSchema: z.object({
    date: DAY.optional().describe("defaults to today (Berlin)"),
    headline: z.string().min(1).max(160).describe("the verdict in one sentence, e.g. 'Recovery is strong — good day for Full Body C.'"),
    summary: z.string().max(600).optional(),
    readiness: z.number().int().min(0).max(100).optional().describe("your read of readiness, if you computed one; the page also computes its own"),
    recommendations: z.array(z.object({
      kind: z.enum(["train", "move", "sleep", "recover", "eat"]),
      title: z.string().min(1).max(80).describe("short and concrete: 'In bed by 00:30'"),
      why: z.string().min(1).max(300).describe("the reason, from the data"),
    })).max(4),
    nextSession: z.object({
      routine: z.string().describe("e.g. 'Full Body C'"),
      targets: z.array(z.object({
        exercise: z.string(),
        weightKg: z.number().min(0).max(1000).optional(),
        reps: z.string().optional().describe("e.g. '3 × 10–12'"),
        change: z.enum(["up", "hold", "down"]).optional().describe("compared with last time"),
        lastWeightKg: z.number().min(0).max(1000).optional(),
      })).max(12),
    }).optional(),
    writtenBy: z.string().optional().describe("defaults to 'Claude'"),
  }),
  handler: async (a: any) => {
    const date = a.date || berlinToday();
    const r = await healthUpsert("health_briefs", { date }, {
      headline: a.headline, summary: a.summary, readiness: a.readiness, recommendations: a.recommendations,
      next_session: a.nextSession, written_by: a.writtenBy || "Claude",
    });
    if (r.error) return fail(r.error);
    return ok({ ok: true, id: r.id, date, result: r.result });
  },
});

tool("get_health_summary", {
  description:
    "Everything the Health page knows, for writing a brief or answering a health question: the last N days of Garmin data, strength sessions with their exercises, other activities, body measurements, the current status (normal / sick / injured / break), flags, settings, and the user's own 30-day baselines (median and usual range) for resting HR, HRV and sleep score. Missing values are null — they were not measured; do not treat them as zero.",
  inputSchema: z.object({
    days: z.number().int().min(1).max(120).optional().describe("how many days back; default 14"),
  }),
  handler: async (a: any) => {
    const today = berlinToday();
    const n = a.days || 14;
    const from = addDays(today, -(n - 1));
    const baseFrom = addDays(today, -30);
    const live = (t: string) => owned(t).is("archived_at", null);
    const [daily, workouts, acts, metrics, status, flags, briefs, settings] = await Promise.all([
      live("health_daily").gte("date", from < baseFrom ? from : baseFrom).order("date"),
      live("workouts").gte("date", from).order("date"),
      live("activities").gte("date", from).order("date"),
      live("body_metrics").gte("date", from).order("date"),
      live("health_status").order("start_date", { ascending: false }).limit(10),
      live("health_flags"),
      live("health_briefs").order("date", { ascending: false }).limit(1),
      owned("health_settings").limit(1),
    ]);
    const firstErr = [daily, workouts, acts, metrics, status, flags, briefs].find((r) => r.error);
    if (firstErr) return fail(firstErr.error!.message + HEALTH_HINT);
    const ids = (workouts.data || []).map((w: any) => w.id);
    const sets = ids.length
      ? await db.from("workout_sets").select("*").in("workout_id", ids).is("superseded_at", null).order("exercise_index").order("set_index")
      : { data: [], error: null };
    if (sets.error) return fail(sets.error.message);
    const quant = (arr: number[], p: number) => {
      const s = arr.slice().sort((x, y) => x - y);
      if (!s.length) return null;
      const i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
      return Math.round((s[lo] + (s[hi] - s[lo]) * (i - lo)) * 10) / 10;
    };
    const baseline = (col: string) => {
      const v = (daily.data || []).filter((d: any) => d.date >= baseFrom && d.date < today && d[col] != null).map((d: any) => Number(d[col]));
      return { median: quant(v, 0.5), usualLow: quant(v, 0.25), usualHigh: quant(v, 0.75), days: v.length };
    };
    const strip = (r: any) => { const { user_id: _u, archived_at: _a, created_at: _c, ...rest } = r; return rest; };
    const current = (status.data || []).find((s: any) => s.start_date <= today && (!s.end_date || s.end_date >= today));
    return ok({
      today,
      status: current ? { status: current.status, since: current.start_date, note: current.note } : { status: "normal" },
      recentStatusPeriods: (status.data || []).map(strip),
      flags: (flags.data || []).map(strip),
      baselines30d: { restingHr: baseline("resting_hr"), hrv: baseline("hrv_avg"), sleepScore: baseline("sleep_score"), steps: baseline("steps") },
      days: (daily.data || []).filter((d: any) => d.date >= from).map(strip),
      workouts: (workouts.data || []).map((w: any) => {
        const mine = (sets.data || []).filter((s: any) => s.workout_id === w.id);
        const byEx: Record<string, any> = {};
        mine.forEach((s: any) => {
          const e = byEx[s.exercise_index] = byEx[s.exercise_index] || { exercise: s.exercise, sets: [] };
          e.sets.push({ weightKg: s.weight_kg, reps: s.reps, type: s.set_type, isPr: s.is_pr });
        });
        return { ...strip(w), exercises: Object.keys(byEx).sort((x, y) => Number(x) - Number(y)).map((k) => byEx[k]) };
      }),
      activities: (acts.data || []).map(strip),
      bodyMetrics: (metrics.data || []).map(strip),
      latestBrief: briefs.data && briefs.data[0] ? strip(briefs.data[0]) : null,
      settings: settings.data && settings.data[0] ? strip(settings.data[0]) : null,
      sleepNote: "Where a night has *_corrected fields, those are the user's corrections and win over the watch's values.",
      ...(await (async () => {
        const [ci, cond, ms, bp] = await Promise.all([
          owned("health_checkins").is("archived_at", null).order("date", { ascending: false }).order("updated_at", { ascending: false }).limit(3),
          owned("health_conditions").is("archived_at", null),
          owned("health_milestones").is("archived_at", null),
          owned("bp_readings").is("archived_at", null).gte("date", addDays(today, -90)).order("measured_at"),
        ]);
        const latest = (ci.data || [])[0] || null;
        return {
          latestCheckin: latest ? { date: latest.date, energy: latest.energy, note: latest.note, pains: latest.pains, by: latest.source } : null,
          activePains: (flags.data || []).filter((f: any) => f.state !== "cleared").map((f: any) => ({ region: f.region, state: f.state, since: f.since, note: f.note })),
          nextSession: await hvNextSession(),
          nextCheckup: (cond.data || []).filter((c: any) => c.next_checkup).sort((p: any, q: any) => p.next_checkup.localeCompare(q.next_checkup)).map((c: any) => ({ date: c.next_checkup, condition: c.name }))[0] || null,
          conditions: (cond.data || []).map((c: any) => ({ id: c.id, name: c.name, note: c.note, checkupEveryMonths: c.checkup_every_months, nextCheckup: c.next_checkup, metrics: c.metrics })),
          milestones: (ms.data || []).map((m: any) => ({ kind: m.kind, since: m.since_date, days: -ccDiff(today, m.since_date) })),
          bloodPressure90d: (bp.data || []).map((r: any) => ({ at: r.measured_at, systolic: r.systolic, diastolic: r.diastolic, pulse: r.pulse })),
        };
      })()),
      rules: "Readiness on the page = sleep 30%, resting HR 25%, HRV 20%, morning Body Battery 15%, previous-day stress 10%, each compared with the user's own 30-day baseline; missing inputs are re-weighted. Progression: every working set at the top of the rep range → add weight next time.",
    });
  },
});

// ==== HV3-BEGIN ====
// ---- Health v3: routines and rotation, check-ins, sleep corrections, conditions, milestones, history ----
// Tables: migration_health_v3.sql. Condition names stay inside Health: the Command Center reminder a
// condition creates is titled only "Health check-up".
const PAIN = z.object({ region: z.string().min(1).describe("snake_case body region: lower_back, upper_back, neck, shoulder, left_knee ..."), level: z.number().int().min(1).max(3).optional().describe("1 mild, 2 noticeable, 3 strong"), note: z.string().max(200).optional() });
const e1rm = (w: number | null, r: number | null) => w != null && r != null && r > 0 ? Math.round(w * (1 + Math.min(r, 12) / 30) * 10) / 10 : null;
async function hvRotation(): Promise<string[]> {
  const r = await owned("health_routines").is("archived_at", null).not("position", "is", null).order("position");
  if (!r.error && r.data && r.data.length) return r.data.map((x: any) => x.title);
  const s = await owned("health_settings").limit(1);
  const rot = s.data && s.data[0] && s.data[0].rotation;
  return Array.isArray(rot) && rot.length ? rot : ["Full Body A", "Full Body B", "Full Body C"];
}
// The next planned session: the next gym block in the Command Center (or a base gym day), and the routine
// that follows the last completed workout in the rotation.
async function hvNextSession() {
  const today = berlinToday(), rotation = await hvRotation();
  const last = await owned("workouts").is("archived_at", null).order("date", { ascending: false }).order("started_at", { ascending: false }).limit(1);
  const lastRoutine = last.data && last.data[0] ? (last.data[0].routine || last.data[0].title) : null;
  const idx = lastRoutine ? rotation.findIndex((t) => t.toLowerCase() === String(lastRoutine).toLowerCase()) : -1;
  const routine = rotation.length ? rotation[(idx + 1) % rotation.length] : null;
  const blocks = await owned("actions").is("archived_at", null).eq("kind", "block");
  const t = berlinNow(new Date()), GYM = /gym|workout|training|lift|strength|full body/i;
  let when: { date: string; time: string | null; from: string } | null = null;
  const trained = await owned("workouts").is("archived_at", null).gte("date", today);
  const doneDays = new Set((trained.data || []).map((x: any) => String(x.date).slice(0, 10)));
  for (const b of (blocks.data || []).filter((x: any) => GYM.test(x.title || ""))) {
    for (const d of ccDates(b, today, ccAdd(today, 21))) {
      const tm = b.time_of_day ? String(b.time_of_day).slice(0, 5) : null;
      if (doneDays.has(d)) continue;
      if (d === today && tm && (ccMins(tm) as number) < t.nowMin) continue;
      if (!when || d + (tm || "") < when.date + (when.time || "")) when = { date: d, time: tm, from: "Command Center: " + b.title };
      break;
    }
  }
  if (!when) {
    const ps = await plannerSettings();
    for (let i = 0; i < 8 && !when; i++) { const d = ccAdd(today, i), dow = ccDow(d) || 7; if (!doneDays.has(d) && (ps.gymDays || []).includes(dow)) when = { date: d, time: null, from: "base gym days" }; }
  }
  return { date: when ? when.date : null, time: when ? when.time : null, scheduledBy: when ? when.from : "nothing scheduled", trainedToday: doneDays.has(today), routine, lastRoutine, lastWorkoutDate: last.data && last.data[0] ? last.data[0].date : null, rotation };
}

tool("upsert_routine", {
  description: "Save Hevy routines and the rotation order, so the planner knows which routine comes next. Idempotent per routine (Hevy's routine id, or its title). Pass rotation as the routine titles in order (e.g. ['Full Body A','Full Body B','Full Body C']); routines left out of a given rotation are taken out of it. Returns the routines and the rotation.",
  inputSchema: z.object({
    routines: z.array(z.object({ sourceId: z.string().optional().describe("Hevy's routine id"), title: z.string().min(1).max(80), exercises: z.array(z.object({ name: z.string().min(1), templateId: z.string().optional(), sets: z.number().int().min(0).max(20).optional() })).max(40).optional(), notes: z.string().max(500).optional() })).max(20).optional(),
    rotation: z.array(z.string().min(1)).max(20).optional(),
  }),
  handler: async (a: any) => {
    if (!a.routines && !a.rotation) return fail("Send routines, a rotation, or both.");
    for (const r of a.routines || []) {
      const u = await healthUpsert("health_routines", { source: "hevy", source_id: r.sourceId || r.title }, { title: r.title, exercises: r.exercises, notes: r.notes });
      if (u.error) return fail(u.error);
    }
    if (a.rotation) {
      const all = await owned("health_routines").is("archived_at", null);
      if (all.error) return fail(all.error.message + HEALTH_HINT);
      const lower = a.rotation.map((x: string) => x.toLowerCase());
      for (const t of a.rotation) if (!(all.data || []).some((r: any) => r.title.toLowerCase() === t.toLowerCase())) { const u = await healthUpsert("health_routines", { source: "hevy", source_id: t }, { title: t }); if (u.error) return fail(u.error); }
      const fresh = await owned("health_routines").is("archived_at", null);
      for (const r of fresh.data || []) { const pos = lower.indexOf(r.title.toLowerCase()); const want = pos >= 0 ? pos + 1 : null; if (r.position !== want) await db.from("health_routines").update({ position: want, updated_at: new Date().toISOString() }).eq("id", r.id).eq("user_id", OWNER); }
    }
    const out = await owned("health_routines").is("archived_at", null).order("position", { nullsFirst: false });
    return ok({ ok: true, rotation: await hvRotation(), routines: (out.data || []).map((r: any) => ({ id: r.id, title: r.title, position: r.position, exercises: r.exercises })) });
  },
});
tool("get_next_session", {
  description: "When the next workout is and which routine it should be: the next gym block in the Command Center (or the base gym days), and the routine after the last completed workout in the rotation.",
  inputSchema: z.object({}),
  handler: async () => ok(await hvNextSession()),
});
tool("get_workout_history", {
  description: "Workouts newest first, each with date, routine, duration, volume and every exercise with its sets (warm-ups marked). Default: the last 30 days.",
  inputSchema: z.object({ from: DAY.optional(), to: DAY.optional(), limit: z.number().int().min(1).max(200).optional() }),
  handler: async (a: any) => {
    const to = a.to || berlinToday(), from = a.from || addDays(to, -30);
    const w = await owned("workouts").is("archived_at", null).gte("date", from).lte("date", to).order("date", { ascending: false }).limit(a.limit || 60);
    if (w.error) return fail(w.error.message + HEALTH_HINT);
    const ids = (w.data || []).map((x: any) => x.id);
    const sets = ids.length ? await db.from("workout_sets").select("*").in("workout_id", ids).is("superseded_at", null).order("exercise_index").order("set_index") : { data: [] as any[] };
    return ok({ from, to, workouts: (w.data || []).map((x: any) => {
      const byEx: Record<string, any> = {};
      (sets.data || []).filter((s: any) => s.workout_id === x.id).forEach((s: any) => { const e = byEx[s.exercise_index] = byEx[s.exercise_index] || { exercise: s.exercise, sets: [] }; e.sets.push({ weightKg: s.weight_kg, reps: s.reps, type: s.set_type, isPr: s.is_pr }); });
      return { id: x.id, date: x.date, routine: x.routine || x.title, durationMinutes: x.duration_minutes, volumeKg: x.volume_kg, prs: x.pr_count, exercises: Object.keys(byEx).sort((p, q) => +p - +q).map((k) => byEx[k]) };
    }) });
  },
});
tool("get_exercise_progress", {
  description: "Progress for one exercise over the last year: per session the top set, its reps, estimated 1RM (Epley) and total volume; personal records; days since it was last trained. Matches the exercise name loosely (case-insensitive, part of the name).",
  inputSchema: z.object({ exercise: z.string().min(2).max(80) }),
  handler: async (a: any) => {
    const since = addDays(berlinToday(), -365);
    const s = await db.from("workout_sets").select("workout_id,exercise,weight_kg,reps,set_type,is_pr").eq("user_id", OWNER).is("superseded_at", null).ilike("exercise", "%" + a.exercise.replace(/[%_]/g, " ") + "%").limit(5000);
    if (s.error) return fail(s.error.message + HEALTH_HINT);
    if (!(s.data || []).length) return ok({ exercise: a.exercise, sessions: [], note: "No sets logged for that exercise." });
    const ids = Array.from(new Set((s.data || []).map((x: any) => x.workout_id)));
    const w = await owned("workouts").is("archived_at", null).gte("date", since).in("id", ids);
    const byW: Record<string, any> = {}; (w.data || []).forEach((x: any) => { byW[x.id] = x; });
    const names = Array.from(new Set((s.data || []).map((x: any) => x.exercise)));
    const sessions: any[] = [];
    for (const id of Object.keys(byW)) {
      const work = (s.data || []).filter((x: any) => x.workout_id === id && x.set_type !== "warmup");
      const ws = work.filter((x: any) => x.weight_kg != null);
      const top = ws.length ? Math.max(...ws.map((x: any) => Number(x.weight_kg))) : null;
      const topReps = top == null ? null : Math.max(...ws.filter((x: any) => Number(x.weight_kg) === top).map((x: any) => Number(x.reps) || 0));
      sessions.push({ date: byW[id].date, routine: byW[id].routine, topSetKg: top, topReps, e1rmKg: e1rm(top, topReps), volumeKg: Math.round(work.reduce((t: number, x: any) => t + (Number(x.weight_kg) || 0) * (Number(x.reps) || 0), 0)), sets: work.length, hevyPr: work.some((x: any) => x.is_pr) });
    }
    sessions.sort((p, q) => p.date.localeCompare(q.date));
    let best = -1; for (const x of sessions) { x.record = x.topSetKg != null && x.topSetKg > best && best >= 0; if (x.topSetKg != null) best = Math.max(best, x.topSetKg); }
    const lastDate = sessions.length ? sessions[sessions.length - 1].date : null;
    return ok({ exercise: names.length === 1 ? names[0] : a.exercise, matchedNames: names, lastTrained: lastDate, daysSinceLastTrained: lastDate ? -ccDiff(berlinToday(), lastDate) : null, bestTopSetKg: best >= 0 ? best : null, bestE1rmKg: sessions.reduce((m: number | null, x: any) => x.e1rmKg != null && (m == null || x.e1rmKg > m) ? x.e1rmKg : m, null), sessions });
  },
});
tool("log_checkin", {
  description: "Record how the body feels today: energy 1 (very low) to 5 (great), a short note in the user's words, and any pains. One check-in per day per author; sending again the same day updates it. Pains also mark the region on the body figure (as a 'watch' flag, unless one is already open). Returns the check-in.",
  inputSchema: z.object({ energy: z.number().int().min(1).max(5), emotion: EMOTION_ANY.optional().describe("the owner's own emotion today, in their words mapped to one of the seven (it always wins over guesses)"), emotion2: EMOTION_ANY.optional(), mood: z.number().int().min(1).max(5).optional().describe("how the owner sounded in this conversation: 1 very low, 3 even, 5 bright. Feeds the day's worked-out mood. Set it whenever they tell you how they feel or their tone is clear; leave it out when unsure."), note: z.string().max(400).optional(), pains: z.array(PAIN).max(8).optional(), date: DAY.optional().describe("defaults to today (Berlin)"), source: z.enum(["claude", "me"]).optional().describe("who wrote it; default claude") }),
  handler: async (a: any) => {
    const date = a.date || berlinToday(), source = a.source || "claude";
    const pains = (a.pains || []).map((p: any) => ({ region: String(p.region).trim().toLowerCase().replace(/[\s-]+/g, "_"), level: p.level || 1, note: p.note || "" }));
    let r = await healthUpsert("health_checkins", { date, source }, { energy: a.energy, note: a.note ?? null, pains, mood: a.mood, emotion: a.emotion, emotion2: a.emotion2 });
    if (r.error && (a.emotion !== undefined || a.emotion2 !== undefined) && /emotion/.test(r.error)) r = await healthUpsert("health_checkins", { date, source }, { energy: a.energy, note: a.note ?? null, pains, mood: a.mood });
    // the mood column arrives with _Memory/migration_checkin_mood.sql; until then the check-in is saved without it
    if (r.error && a.mood !== undefined && /mood/.test(r.error)) r = await healthUpsert("health_checkins", { date, source }, { energy: a.energy, note: a.note ?? null, pains });
    if (r.error) return fail(r.error);
    for (const p of pains) {
      const cur = await owned("health_flags").eq("region", p.region).maybeSingle();
      if (!cur.data || cur.data.state === "cleared" || cur.data.archived_at) { const fr = await healthUpsert("health_flags", { region: p.region }, { state: "watch", note: p.note || "Mentioned in a check-in.", since: date, archived_at: null }); if (fr.id) await mirrorFlag(fr.id); }
    }
    const row = await owned("health_checkins").eq("id", r.id!).single();
    return ok({ ok: true, result: r.result, checkin: row.data });
  },
});
tool("set_sleep_correction", {
  description: "Correct one night when the watch got the bedtime or wake time wrong. date is the day the night ENDED on. The corrected times (and the time asleep worked out from them, unless you pass minutes) are used everywhere on the page; the watch's own values are kept for reference. Send clear: true to remove a correction.",
  inputSchema: z.object({ date: DAY, bedtime: CLOCK.optional(), waketime: CLOCK.optional(), asleepMinutes: z.number().int().min(0).max(1440).optional().describe("if you know the actual time asleep; otherwise wake minus bed"), clear: z.boolean().optional() }),
  handler: async (a: any) => {
    if (a.clear) { const r = await healthUpsert("health_daily", { date: a.date }, { bed_time_corrected: null, wake_time_corrected: null, sleep_minutes_corrected: null, corrected_at: null }); if (r.error) return fail(r.error); }
    else {
      if (!a.bedtime || !a.waketime) return fail("Send both bedtime and waketime (HH:MM), or clear: true.");
      let m = (ccMins(a.waketime) as number) - (ccMins(a.bedtime) as number); if (m <= 0) m += 1440;
      if (m > 960) return fail("That is more than 16 hours in bed; check the times (bedtime is the evening before the date).");
      const r = await healthUpsert("health_daily", { date: a.date }, { bed_time_corrected: a.bedtime, wake_time_corrected: a.waketime, sleep_minutes_corrected: a.asleepMinutes ?? m, corrected_at: new Date().toISOString() });
      if (r.error) return fail(r.error);
    }
    const row = await owned("health_daily").eq("date", a.date).single();
    const d = row.data || {};
    return ok({ ok: true, date: a.date, used: { bedtime: hhmm(d.bed_time_corrected || d.bed_time), waketime: hhmm(d.wake_time_corrected || d.wake_time), asleepMinutes: d.sleep_minutes_corrected ?? d.sleep_minutes, corrected: !!d.corrected_at }, watch: { bedtime: hhmm(d.bed_time), waketime: hhmm(d.wake_time), asleepMinutes: d.sleep_minutes } });
  },
});
const BODY_AREAS = ["heart", "lungs", "brain", "liver", "kidneys", "stomach", "skin", "joints", "eyes", "other"] as const;
tool("set_health_condition", {
  description: "Add or update a monitored condition (matched by name; private, shown only on the Health page): a short note, a check-up rhythm, the next check-up date and the metrics to watch (e.g. blood_pressure, weight_kg). A next check-up creates or moves one Command Center reminder titled only 'Health check-up' (the name stays private). archived: true hides it and archives its reminder. Returns the condition.",
  inputSchema: z.object({ name: z.string().min(1).max(80), note: z.string().max(400).optional(), checkup_every_months: z.number().int().min(1).max(120).nullable().optional(), next_checkup: DAY.nullable().optional(), metrics: z.array(z.string().max(40)).max(10).optional(), body_area: z.enum(BODY_AREAS).nullable().optional().describe("where the quiet 'monitored' marker sits on the body figure"), archived: z.boolean().optional() }),
  handler: async (a: any) => {
    const all = await owned("health_conditions").is("archived_at", null);
    if (all.error) return fail(all.error.message + " (run _Memory/migration_health_v3.sql)");
    const cur = (all.data || []).find((c: any) => c.name.toLowerCase() === a.name.trim().toLowerCase());
    const now = new Date().toISOString();
    if (a.archived) {
      if (!cur) return fail("No condition with that name.");
      await db.from("health_conditions").update({ archived_at: now }).eq("id", cur.id).eq("user_id", OWNER);
      if (cur.action_id) await db.from("actions").update({ archived_at: now }).eq("id", cur.action_id).eq("user_id", OWNER);
      await mirrorCondition(cur.id);
      return ok({ ok: true, archived: true, id: cur.id });
    }
    const f: Record<string, unknown> = { name: a.name.trim() };
    for (const k of ["note", "checkup_every_months", "next_checkup", "metrics", "body_area"]) if (a[k] !== undefined) f[k] = a[k];
    let id = cur && cur.id;
    if (cur) { const u = await db.from("health_conditions").update({ ...f, updated_at: now }).eq("id", cur.id).eq("user_id", OWNER); if (u.error) return fail(u.error.message); }
    else { const i = await db.from("health_conditions").insert({ user_id: OWNER, ...f }).select("id").single(); if (i.error) return fail(i.error.message); id = i.data.id; }
    await mirrorCondition(id);
    const row = (await owned("health_conditions").eq("id", id).single()).data;
    // the Command Center reminder
    if (row.next_checkup) {
      const fields = { title: "Health check-up", date: row.next_checkup, kind: "deadline", is_milestone: true, category: "Health", reminders: [1440], archived_at: null, done: false };
      const ex = row.action_id ? await owned("actions").eq("id", row.action_id).maybeSingle() : { data: null };
      if (ex.data) await safeWrite((p) => db.from("actions").update(p).eq("id", row.action_id).eq("user_id", OWNER), fields);
      else { const ins = await safeWrite((p) => db.from("actions").insert(p).select("id").single(), { user_id: OWNER, source: "claude", priority: "P2", type: "Task", parent_type: "none", parent_id: null, notes_md: "", ...fields }); if (!ins.error) { await db.from("health_conditions").update({ action_id: ins.data.id }).eq("id", id); row.action_id = ins.data.id; } }
    } else if (row.action_id) await db.from("actions").update({ archived_at: now }).eq("id", row.action_id).eq("user_id", OWNER);
    return ok({ ok: true, created: !cur, condition: row, reminder: row.next_checkup ? { id: row.action_id, date: row.next_checkup, title: "Health check-up" } : null });
  },
});
tool("set_milestone", {
  description: "Set a milestone date the page counts from, e.g. kind smoke_free with the date it started. One per kind; setting it again moves the date. archived: true hides it.",
  inputSchema: z.object({ kind: z.enum(["smoke_free"]), since_date: DAY, note: z.string().max(200).optional(), archived: z.boolean().optional() }),
  handler: async (a: any) => {
    if (a.since_date > berlinToday()) return fail("since_date is in the future.");
    const r = await healthUpsert("health_milestones", { kind: a.kind }, { since_date: a.since_date, note: a.note, archived_at: a.archived ? new Date().toISOString() : null });
    if (r.error) return fail(r.error + " (run _Memory/migration_health_v3.sql)");
    const row = (await owned("health_milestones").eq("id", r.id!).single()).data;
    await mirrorHealthMilestone(row);
    return ok({ ok: true, result: r.result, milestone: row, days: -ccDiff(berlinToday(), row.since_date) });
  },
});
// ==== HV3-END ====

// ============================ AGENT HUB =====================================
// Everything an agent wants to change is filed as a proposal: a pending row carrying the exact
// columns the write would make (`payload`) plus one human-readable line (`summary`). You approve
// or reject it in the app's Inbox; the app performs the write and stamps the result with the
// agent's name, run id and external id. Nothing here touches actions/journal/events directly.
//
// Every proposal tool shares the same envelope:
//   agent       the bot's name as you'll see it in the Inbox ("Middler", "Briefer")
//   runId       the agent run that produced it — lets you trace a change back to its report
//   externalId  a stable id for the INPUT (an email message-id, a calendar UID). The same
//               externalId is never filed twice: a repeat returns {duplicate:true} with the
//               first proposal's status, so re-running a bot over the same inbox is harmless.
//   reason      one sentence on why — shown under the summary in the Inbox
const AGENT_ENVELOPE = {
  agent: z.string().min(1).describe("the bot's name as it should appear in the user's Inbox, e.g. 'Middler'"),
  runId: z.string().optional().describe("id of the agent run that produced this"),
  externalId: z.string().optional().describe("stable id of the source item (email message-id, calendar UID…) — the same id is never filed twice"),
  reason: z.string().optional().describe("one sentence on why, shown to the user"),
};
const PROPOSAL_HINT = " (has migration_agent_hub.sql been run?)";
function fmtDay(d?: string | null): string {
  if (!d) return "no date";
  // Parsed AND printed in UTC. Parsing "YYYY-MM-DDT00:00:00" without the Z reads local midnight,
  // which toUTCString then shows as the previous day anywhere east of UTC.
  const dt = new Date(d + "T00:00:00Z");
  return isNaN(dt.getTime()) ? d : dt.toUTCString().slice(0, 11).replace(",", "");
}
async function fileProposal(p: {
  agent: string; runId?: string; externalId?: string; reason?: string;
  kind: string; op: string; targetId?: string | null;
  payload: Record<string, unknown>; meta?: Record<string, unknown>; summary: string;
}) {
  if (p.externalId) {
    const dup = await owned("agent_proposals").eq("external_id", p.externalId).maybeSingle();
    if (dup.error) return fail(dup.error.message + PROPOSAL_HINT);
    if (dup.data) {
      return ok({ duplicate: true, proposalId: dup.data.id, status: dup.data.status, summary: dup.data.summary });
    }
  }
  const { data, error } = await db.from("agent_proposals").insert({
    user_id: OWNER, agent: p.agent, client: "agent-pgm", run_id: p.runId || null,
    external_id: p.externalId || null, kind: p.kind, op: p.op, target_id: p.targetId || null,
    payload: p.payload, meta: p.meta || {}, summary: p.summary, reason: p.reason || null,
  }).select().single();
  if (error) {
    // Lost a race with an identical externalId filed a moment earlier — same answer as above.
    if ((error as { code?: string }).code === "23505") return ok({ duplicate: true, externalId: p.externalId });
    return fail(error.message + PROPOSAL_HINT);
  }
  return ok({ ok: true, proposalId: data.id, status: "pending", summary: p.summary });
}
async function targetTitle(table: string, id: string, col = "title"): Promise<string | null> {
  const r = await owned(table).eq("id", id).maybeSingle();
  return r.data ? String(r.data[col] ?? "") : null;
}

tool("propose_action", {
  description:
    "Propose creating, editing or completing an ACTION (a task the user will do). Nothing changes until the user approves it in their Inbox. op=create needs title; op=edit/complete need actionId (from list_actions). For something that simply happens at a time — a meeting, an appointment — use propose_event instead.",
  inputSchema: z.object({
    ...AGENT_ENVELOPE,
    op: z.enum(["create", "edit", "complete"]),
    actionId: z.string().optional().describe("required for edit / complete"),
    title: z.string().optional(),
    priority: z.enum(PRIORITIES).optional().describe("defaults to P2 on create"),
    type: z.enum(ACTION_TYPES).optional(),
    parentType: z.enum(["goal", "project", "none"]).optional(),
    parentId: z.string().optional(),
    date: z.string().optional().describe("YYYY-MM-DD; empty string clears it on edit"),
    timeOfDay: z.string().optional().describe("HH:MM 24h"),
    durationMinutes: z.number().optional(),
    area: z.enum(AREA_INPUT).optional().describe(AREA_GUIDE),
    notes: z.string().optional(),
    location: z.string().optional().describe("address or place name — geocoded now, so the Inbox shows where it resolved"),
  }),
  handler: async (args: any) => {
    if (args.op === "create") {
      if (!args.title) return fail("title is required to create an action");
      const place = await resolvePlace({ address: args.location });
      if (place.error) return fail(place.error);
      const pt = args.parentType || "none";
      const payload = {
        title: args.title, priority: args.priority || "P2", type: args.type || "Task",
        parent_type: pt, parent_id: pt === "none" ? null : (args.parentId || null),
        date: args.date || null, time_of_day: args.timeOfDay || null,
        duration_minutes: args.durationMinutes || null, category: args.area || null,
        notes_md: args.notes || "", done: false,
        location_address: place.address, location_lat: place.lat, location_lng: place.lng,
      };
      return fileProposal({ ...args, kind: "action", op: "create", payload,
        summary: `New action: "${args.title}" · ${fmtDay(args.date)}${args.timeOfDay ? " " + args.timeOfDay : ""}` });
    }
    if (!args.actionId) return fail("actionId is required for " + args.op);
    const title = await targetTitle("actions", args.actionId);
    if (title === null) return fail("no action with id " + args.actionId);
    if (args.op === "complete") {
      return fileProposal({ ...args, kind: "action", op: "complete", targetId: args.actionId,
        payload: { done: true }, summary: `Complete "${title}"` });
    }
    const patch: Record<string, unknown> = {};
    const changed: string[] = [];
    const set = (col: string, val: unknown, label: string) => { patch[col] = val; changed.push(label); };
    if (args.title !== undefined) set("title", args.title, `title → "${args.title}"`);
    if (args.priority !== undefined) set("priority", args.priority, `priority → ${args.priority}`);
    if (args.type !== undefined) set("type", args.type, `type → ${args.type}`);
    if (args.parentType !== undefined) {
      set("parent_type", args.parentType, `parent → ${args.parentType}`);
      patch.parent_id = args.parentType === "none" ? null : (args.parentId || null);
    }
    if (args.date !== undefined) set("date", args.date || null, `date → ${args.date ? fmtDay(args.date) : "none"}`);
    if (args.timeOfDay !== undefined) set("time_of_day", args.timeOfDay || null, `time → ${args.timeOfDay || "none"}`);
    if (args.durationMinutes !== undefined) set("duration_minutes", args.durationMinutes, `duration → ${args.durationMinutes} min`);
    if (args.area !== undefined) set("category", args.area, `area → ${args.area}`);
    if (args.notes !== undefined) set("notes_md", args.notes, "notes");
    if (args.location !== undefined) {
      const place = await resolvePlace({ address: args.location });
      if (place.error) return fail(place.error);
      patch.location_address = place.address; patch.location_lat = place.lat; patch.location_lng = place.lng;
      changed.push(`location → ${args.location || "none"}`);
    }
    if (!changed.length) return fail("nothing to change — pass at least one field");
    return fileProposal({ ...args, kind: "action", op: "edit", targetId: args.actionId, payload: patch,
      summary: `Edit "${title}": ${changed.join(", ")}` });
  },
}, "agent");

tool("propose_event", {
  description:
    "Propose creating or editing an EVENT — something that happens at a time (meeting, appointment, trip), with no done state. Calendar entries belong here, not in propose_action. Nothing changes until the user approves it.",
  inputSchema: z.object({
    ...AGENT_ENVELOPE,
    op: z.enum(["create", "edit"]),
    eventId: z.string().optional().describe("required for edit"),
    title: z.string().optional(),
    date: z.string().optional().describe("YYYY-MM-DD"),
    timeOfDay: z.string().optional().describe("HH:MM 24h"),
    durationMinutes: z.number().optional(),
    area: z.enum(AREA_INPUT).optional().describe(AREA_GUIDE),
    location: z.string().optional().describe("address or place name — geocoded now"),
    linkedPeopleIds: z.array(z.string()).optional().describe("ids from list_people"),
    notes: z.string().optional(),
  }),
  handler: async (args: any) => {
    const place = args.location !== undefined ? await resolvePlace({ address: args.location }) : null;
    if (place && place.error) return fail(place.error);
    if (args.op === "create") {
      if (!args.title) return fail("title is required to create an event");
      const payload = {
        title: args.title, date: args.date || null, time_of_day: args.timeOfDay || null,
        duration_minutes: args.durationMinutes || null, category: args.area || null,
        secondary_categories: [], linked_people_ids: args.linkedPeopleIds || [], notes_md: args.notes || "",
        location_address: place ? place.address : null, location_lat: place ? place.lat : null, location_lng: place ? place.lng : null,
      };
      return fileProposal({ ...args, kind: "event", op: "create", payload,
        summary: `New event: "${args.title}" · ${fmtDay(args.date)}${args.timeOfDay ? " " + args.timeOfDay : ""}` });
    }
    if (!args.eventId) return fail("eventId is required for edit");
    const title = await targetTitle("events", args.eventId);
    if (title === null) return fail("no event with id " + args.eventId);
    const patch: Record<string, unknown> = {};
    const changed: string[] = [];
    if (args.title !== undefined) { patch.title = args.title; changed.push(`title → "${args.title}"`); }
    if (args.date !== undefined) { patch.date = args.date || null; changed.push(`date → ${fmtDay(args.date)}`); }
    if (args.timeOfDay !== undefined) { patch.time_of_day = args.timeOfDay || null; changed.push(`time → ${args.timeOfDay || "none"}`); }
    if (args.durationMinutes !== undefined) { patch.duration_minutes = args.durationMinutes; changed.push(`duration → ${args.durationMinutes} min`); }
    if (args.area !== undefined) { patch.category = args.area; changed.push(`area → ${args.area}`); }
    if (args.linkedPeopleIds !== undefined) { patch.linked_people_ids = args.linkedPeopleIds; changed.push("people"); }
    if (args.notes !== undefined) { patch.notes_md = args.notes; changed.push("notes"); }
    if (place) {
      patch.location_address = place.address; patch.location_lat = place.lat; patch.location_lng = place.lng;
      changed.push(`location → ${args.location || "none"}`);
    }
    if (!changed.length) return fail("nothing to change — pass at least one field");
    return fileProposal({ ...args, kind: "event", op: "edit", targetId: args.eventId, payload: patch,
      summary: `Edit event "${title}": ${changed.join(", ")}` });
  },
}, "agent");

tool("propose_person", {
  description:
    "Propose adding a PERSON to the user's People (e.g. someone who writes on WhatsApp and isn't listed yet). Nothing changes until the user approves it in their Inbox. Use socialGroup 'Automatically added' for people an agent found on its own.",
  inputSchema: z.object({
    ...AGENT_ENVELOPE,
    op: z.literal("create").optional(),
    name: z.string(),
    relationship: z.enum(RELATIONSHIPS).optional(),
    contact: z.string().optional().describe("How to reach them: phone, email, 'WhatsApp +49…'"),
    notes: z.string().optional(),
    socialGroup: z.string().optional(),
  }),
  handler: async (args: any) => {
    const payload = {
      user_id: OWNER, name: args.name, relationship: args.relationship || "Other",
      contact: args.contact || "", notes: args.notes || "", social_group: args.socialGroup || null,
    };
    return fileProposal({ ...args, kind: "person", op: "create", payload, summary: `New person: "${args.name}"${args.socialGroup ? ` (${args.socialGroup})` : ""}` });
  },
}, "agent");

tool("propose_note", {
  description:
    "Propose adding a NOTE (journal entry) or editing one. Use noteType 'reference' for facts and summaries an agent gathered — only 'reflection' notes are treated as the user's own mood. Nothing changes until the user approves it.",
  inputSchema: z.object({
    ...AGENT_ENVELOPE,
    op: z.enum(["create", "edit"]),
    noteId: z.string().optional().describe("required for edit"),
    text: z.string().optional(),
    title: z.string().optional(),
    date: z.string().optional().describe("YYYY-MM-DD; defaults to today on create"),
    areas: z.array(z.enum(AREA_INPUT)).optional(),
    noteType: z.enum(NOTE_TYPES).optional().describe("defaults to 'reference' for agent notes"),
    priority: z.enum(PRIORITIES).optional(),
    timeOfDay: z.string().optional(),
  }),
  handler: async (args: any) => {
    if (args.op === "create") {
      if (!args.text) return fail("text is required to create a note");
      const payload = {
        text: args.text, title: args.title || null, date: args.date || todayUTC(),
        categories: args.areas || [], note_type: args.noteType || "reference",
        priority: args.priority || null, time_of_day: args.timeOfDay || null,
      };
      const label = args.title || String(args.text).slice(0, 60);
      return fileProposal({ ...args, kind: "note", op: "create", payload, summary: `New note: "${label}"` });
    }
    if (!args.noteId) return fail("noteId is required for edit");
    const r = await owned("journal").eq("id", args.noteId).maybeSingle();
    if (!r.data) return fail("no note with id " + args.noteId);
    const patch: Record<string, unknown> = {};
    if (args.text !== undefined) patch.text = args.text;
    if (args.title !== undefined) patch.title = args.title || null;
    if (args.date !== undefined) patch.date = args.date;
    if (args.areas !== undefined) patch.categories = args.areas;
    if (args.noteType !== undefined) patch.note_type = args.noteType;
    if (args.priority !== undefined) patch.priority = args.priority;
    if (args.timeOfDay !== undefined) patch.time_of_day = args.timeOfDay || null;
    if (!Object.keys(patch).length) return fail("nothing to change — pass at least one field");
    const label = r.data.title || String(r.data.text || "").slice(0, 40);
    return fileProposal({ ...args, kind: "note", op: "edit", targetId: args.noteId, payload: patch,
      summary: `Edit note "${label}": ${Object.keys(patch).join(", ")}` });
  },
}, "agent");

tool("propose_metric", {
  description:
    "Propose logging a tracker value for a day (weight, steps…). The variable must exist — see get_tracker for ids. Re-logging the same day overwrites once approved.",
  inputSchema: z.object({
    ...AGENT_ENVELOPE,
    variableId: z.string(),
    value: z.string().describe('the value as text, e.g. "7400" or "true"'),
    date: z.string().optional().describe("YYYY-MM-DD; defaults to today"),
  }),
  handler: async (args: any) => {
    const v = await owned("tracker_variables").eq("id", args.variableId).maybeSingle();
    if (!v.data) return fail("no tracker variable with id " + args.variableId);
    const date = args.date || todayUTC();
    return fileProposal({ ...args, kind: "metric", op: "create",
      payload: { date, variable_id: args.variableId, value: args.value },
      summary: `Log ${v.data.name}: ${args.value}${v.data.unit ? " " + v.data.unit : ""} on ${fmtDay(date)}` });
  },
}, "agent");

tool("propose_scenario", {
  description:
    "Propose adding a scenario (one plausible future) to a decision — an action flagged as a decision, see list_decisions. Weight advantages/disadvantages 1-5 by how much they MATTER. Pass parentScenarioId to branch from an existing scenario. Placed on the canvas when approved.",
  inputSchema: z.object({
    ...AGENT_ENVELOPE,
    actionId: z.string().describe("the decision's action id"),
    title: z.string(),
    notes: z.string().optional(),
    advantages: z.array(WEIGHT_ENTRY).optional(),
    disadvantages: z.array(WEIGHT_ENTRY).optional(),
    parentScenarioId: z.string().optional(),
  }),
  handler: async (args: any) => {
    const decision = await targetTitle("actions", args.actionId);
    if (decision === null) return fail("no action with id " + args.actionId);
    if (args.parentScenarioId) {
      const parent = await owned("action_scenarios").eq("id", args.parentScenarioId).maybeSingle();
      if (!parent.data || parent.data.action_id !== args.actionId) return fail("parentScenarioId must be a scenario of the same decision");
    }
    const payload = {
      action_id: args.actionId, title: args.title, notes: args.notes || "",
      advantages: normalizeWeights(args.advantages), disadvantages: normalizeWeights(args.disadvantages), links: [],
    };
    return fileProposal({ ...args, kind: "scenario", op: "create", payload,
      meta: { parentScenarioId: args.parentScenarioId || null },
      summary: `New scenario for "${decision}": "${args.title}" (net ${scenarioNetScore(payload) >= 0 ? "+" : ""}${scenarioNetScore(payload)})` });
  },
}, "agent");

tool("post_report", {
  description:
    "Post a report to the user's Inbox — a morning brief, a digest, a run summary, or an alert. Markdown body. Reports are informational and need no approval; to change the planner, use the propose_* tools.",
  inputSchema: z.object({
    agent: AGENT_ENVELOPE.agent,
    runId: AGENT_ENVELOPE.runId,
    kind: z.enum(["brief", "digest", "summary", "alert"]).optional().describe("defaults to summary"),
    title: z.string(),
    body: z.string().describe("Markdown"),
  }),
  handler: async (args: any) => {
    const { data, error } = await db.from("agent_reports").insert({
      user_id: OWNER, agent: args.agent, client: "agent-pgm", run_id: args.runId || null,
      kind: args.kind || "summary", title: args.title, body_md: args.body,
    }).select().single();
    if (error) return fail(error.message + PROPOSAL_HINT);
    return ok({ ok: true, reportId: data.id });
  },
}, "agent");

tool("list_proposals", {
  description:
    "Proposals agents have filed and what the user decided. Agents: check this before re-proposing, and learn from what gets rejected.",
  inputSchema: z.object({
    status: z.enum(["pending", "approved", "rejected"]).optional(),
    agent: z.string().optional(),
    limit: z.number().optional().describe("max rows (default 50)"),
  }),
  handler: async (args: { status?: string; agent?: string; limit?: number }) => {
    let q = owned("agent_proposals").order("created_at", { ascending: false });
    if (args.status) q = q.eq("status", args.status);
    if (args.agent) q = q.eq("agent", args.agent);
    q = q.limit(args.limit && args.limit > 0 ? args.limit : 50);
    const { data, error } = await q;
    if (error) return fail(error.message + PROPOSAL_HINT);
    return ok((data || []).map((p) => ({
      id: p.id, agent: p.agent, kind: p.kind, op: p.op, summary: p.summary, reason: p.reason,
      status: p.status, externalId: p.external_id, runId: p.run_id, resultId: p.result_id,
      createdAt: p.created_at, decidedAt: p.decided_at,
    })));
  },
}, "both");

tool("list_agent_reports", {
  description: "Reports agents have posted to the Inbox — briefs, digests, run summaries, alerts — newest first.",
  inputSchema: z.object({
    agent: z.string().optional(),
    unreadOnly: z.boolean().optional(),
    limit: z.number().optional().describe("max rows (default 20)"),
    includeArchived: z.boolean().optional().describe("also return archived reports (default false)"),
  }),
  handler: async (args: { agent?: string; unreadOnly?: boolean; limit?: number; includeArchived?: boolean }) => {
    let q = owned("agent_reports").order("created_at", { ascending: false });
    if (args.agent) q = q.eq("agent", args.agent);
    if (args.unreadOnly) q = q.is("read_at", null);
    q = q.limit(args.limit && args.limit > 0 ? args.limit : 20);
    const { data, error } = await q;
    if (error) return fail(error.message + PROPOSAL_HINT);
    return ok((data || []).filter((r) => args.includeArchived || !r.archived_at).map((r) => ({
      id: r.id, agent: r.agent, kind: r.kind, title: r.title, body: r.body_md,
      runId: r.run_id, read: !!r.read_at, createdAt: r.created_at,
    })));
  },
}, "both");

// ============================ AGENT MEMORY ==================================
// The agents' own knowledge base (agent_memory), shown on the app's Memory page. Unlike proposals,
// writes here are direct: it's the agents' space and doesn't change the user's planner. Entries are
// keyed by a stable id the agent chooses, so saving the same thing twice updates one entry instead of
// accumulating near-duplicates. Agents can archive but never delete. Available to both tokens — from
// Cowork, memory_save is "remember this", and entries are attributed to "claude".
const MEMORY_HINT = " (has migration_agent_memory.sql been run?)";
// deno-lint-ignore no-explicit-any
function memoryOut(r: any, full: boolean) {
  const body = String(r.body_md || "");
  return {
    id: r.id, key: r.key, title: r.title, topic: r.topic, tags: r.tags || [],
    kind: memoryKind(r), section: memorySection(r),
    contributors: r.contributors || [], pinned: !!r.pinned, archived: !!r.archived_at,
    createdBy: r.created_by, updatedBy: r.updated_by, createdAt: r.created_at, updatedAt: r.updated_at,
    ...(full ? { body, sources: r.sources || [] } : { excerpt: body.length > 280 ? body.slice(0, 280) + "…" : body }),
  };
}
// How the knowledge base is organised. Agent PgM's bots key their entries by namespace:
//   area/<area>/status   an area's current status (rewritten each run)
//   area/<area>/journal  the area's running log (appended)
//   project/<slug>       a project dossier (and project/<slug>-<facet>)
//   person/<slug>        what the agents know about someone
// Anything else is a fact/note under its topic. The same rules drive the app's Agent Memory page.
// deno-lint-ignore no-explicit-any
function memoryKind(r: any): string {
  const key = String(r.key || "");
  if (/^area\/[^/]+\/status$/.test(key)) return "status";
  if (/^area\/[^/]+\/journal$/.test(key)) return "journal";
  if (key.startsWith("project/")) return "project";
  if (key.startsWith("person/")) return "person";
  return "fact";
}
const MEMORY_AREAS: readonly string[] = CATEGORIES;
// deno-lint-ignore no-explicit-any
function memorySection(r: any): string {
  const kind = memoryKind(r);
  if (kind === "person") return "People";
  if (kind === "project") return "Projects";
  if (kind === "status" || kind === "journal" || MEMORY_AREAS.includes(r.topic)) return "Areas";
  if (r.created_by === "me" || r.created_by === "claude") return "From you";
  return "Topics";
}
// Keeps the version an entry is about to lose (best effort: without migration_agent_memory_history.sql
// the save still goes through, just without history). Trims each entry's history to the newest 50.
// deno-lint-ignore no-explicit-any
async function keepRevision(existing: any, replacedBy: string) {
  const { error } = await db.from("agent_memory_revisions").insert({
    user_id: OWNER, memory_id: existing.id, title: existing.title, body_md: existing.body_md || "",
    topic: existing.topic || "General", tags: existing.tags || [], written_by: existing.updated_by || "me",
    written_at: existing.updated_at || null, replaced_by: replacedBy,
  });
  if (error) return;
  const { data } = await db.from("agent_memory_revisions").select("id").eq("memory_id", existing.id)
    .eq("user_id", OWNER).order("created_at", { ascending: false }).range(50, 500);
  if (data && data.length) await db.from("agent_memory_revisions").delete().in("id", data.map((r) => r.id));
}
// deno-lint-ignore no-explicit-any
function whoFor(args: any, role: "owner" | "agent"): string {
  return role === "agent" ? String(args.agent || "agent") : "claude";
}
// deno-lint-ignore no-explicit-any
async function memorySave(args: any, who: string) {
  const now = new Date().toISOString();
  const source = (args.runId || args.sourceRef)
    ? [{ agent: who, runId: args.runId || null, ref: args.sourceRef || null, at: now }] : [];
  let existing = null;
  if (args.key) {
    const r = await owned("agent_memory").eq("key", args.key).maybeSingle();
    if (r.error) return fail(r.error.message + MEMORY_HINT);
    existing = r.data;
  }
  if (!existing) {
    if (!args.title) return fail("title is required for a new entry");
    const { data, error } = await db.from("agent_memory").insert({
      user_id: OWNER, key: args.key || null, title: args.title, body_md: args.body || "",
      topic: args.topic || "General", tags: args.tags || [], contributors: [who], sources: source,
      created_by: who, updated_by: who, created_at: now, updated_at: now,
    }).select().single();
    if (error) {
      if ((error as { code?: string }).code === "23505") return fail("an entry with key '" + args.key + "' was just created — save again to update it");
      return fail(error.message + MEMORY_HINT);
    }
    return ok({ ok: true, status: "created", id: data.id, key: data.key });
  }
  const append = args.mode === "append";
  const stamp = now.slice(0, 10);
  const body = append
    ? (existing.body_md ? existing.body_md + "\n\n" : "") + "**" + stamp + " · " + who + "** — " + (args.body || "")
    : (args.body !== undefined ? args.body : existing.body_md);
  const contributors: string[] = existing.contributors || [];
  const patch: Record<string, unknown> = {
    body_md: body,
    contributors: contributors.includes(who) ? contributors : contributors.concat([who]),
    sources: (existing.sources || []).concat(source).slice(-50),
    updated_by: who, updated_at: now,
  };
  if (args.title !== undefined) patch.title = args.title;
  if (args.topic !== undefined) patch.topic = args.topic;
  if (args.tags !== undefined) patch.tags = args.tags;
  // A real change to the text loses the old version, so keep it first (appends extend the log instead).
  if (!append && (body !== existing.body_md || (args.title !== undefined && args.title !== existing.title))) await keepRevision(existing, who);
  const { error } = await db.from("agent_memory").update(patch).eq("id", existing.id).eq("user_id", OWNER);
  if (error) return fail(error.message);
  // An entry the user archived stays archived — a bot re-saving it shouldn't overrule that. The
  // flag tells the bot so it can stop writing to it.
  return ok({ ok: true, status: append ? "appended" : "updated", id: existing.id, key: existing.key, archived: !!existing.archived_at });
}
const MEMORY_SAVE_SCHEMA = {
  key: z.string().max(200).optional().describe("stable id you choose, e.g. 'apartment/oranienstr-12' — saving again under it updates that entry. Omit only for one-off notes."),
  title: z.string().max(300).optional().describe("required when creating"),
  body: z.string().max(50000).optional().describe("Markdown"),
  mode: z.enum(["replace", "append"]).optional().describe("replace (default) overwrites the body; append adds a dated paragraph — use for running logs"),
  topic: z.string().max(80).optional().describe("grouping shown on the Memory page, e.g. 'Apartments', 'People'. Reuse existing topics (see memory_topics) rather than inventing near-synonyms."),
  tags: z.array(z.string().max(40)).max(20).optional().describe("replaces the existing tags"),
  sourceRef: z.string().max(500).optional().describe("where this came from — an email message-id, a URL, a calendar UID"),
};
tool("memory_save", {
  description:
    "Save something worth remembering to the agents' knowledge base (the app's Memory page). Writes directly — no approval needed. Use a stable key so repeated saves update one entry; use mode='append' for running logs. This is for knowledge, not tasks: to change the user's planner, use the propose_* tools.",
  inputSchema: z.object({ agent: AGENT_ENVELOPE.agent, runId: AGENT_ENVELOPE.runId, ...MEMORY_SAVE_SCHEMA }),
  handler: async (args: any) => memorySave(args, whoFor(args, "agent")),
}, "agent");
tool("memory_save", {
  description:
    "Save something to the agents' knowledge base (the app's Memory page) — 'remember this'. Use a stable key so a later save updates the same entry. Attributed to 'claude'.",
  inputSchema: z.object({ ...MEMORY_SAVE_SCHEMA }),
  handler: async (args: any) => memorySave(args, whoFor(args, "owner")),
}, "owner");

// The user's own memories reach the planner as notes (add_note from Claude, or written in the app).
// "Keepers" are the ones meant to be remembered: everything Claude saved, plus reference notes.
// Decision notes are no part of the memory (left out of keepers and of memory_search).
// notes. Searches can cover all notes; the overview counts the keepers.
// deno-lint-ignore no-explicit-any
const isKeeperNote = (n: any) => n.note_type !== "decision" && (n.source === "claude" || n.note_type === "reference");
// deno-lint-ignore no-explicit-any
function noteMemoryOut(n: any) {
  const text = String(n.text || "");
  return {
    from: "your_note", id: n.id, title: n.title || text.split("\n")[0].slice(0, 80), date: n.date,
    noteType: n.note_type || "reflection", areas: n.categories || [], viaClaude: n.source === "claude",
    excerpt: text.length > 280 ? text.slice(0, 280) + "…" : text,
  };
}

tool("memory_search", {
  description:
    "Search the memory: the agents' knowledge base (what the Agent PgM bots keep — area status and journals, project dossiers, people, facts) and, by default, the user's own notes. Returns excerpts, newest first, each marked from:'agent_memory' or from:'your_note' — call memory_get for a full entry (or list_notes for a note). Start with memory_overview if you don't know what's there.",
  inputSchema: z.object({
    query: z.string().optional().describe("case-insensitive match on title and text (all words must match)"),
    topic: z.string().optional().describe("an area or topic, e.g. 'Health'"),
    kind: z.enum(["status", "journal", "project", "person", "fact"]).optional(),
    tag: z.string().optional(),
    includeNotes: z.boolean().optional().describe("also search the user's notes (default true)"),
    includeArchived: z.boolean().optional(),
    limit: z.number().optional().describe("max rows (default 20)"),
  }),
  handler: async (args: { query?: string; topic?: string; kind?: string; tag?: string; includeNotes?: boolean; includeArchived?: boolean; limit?: number }) => {
    let q = owned("agent_memory").order("updated_at", { ascending: false }).limit(1000);
    if (args.topic) q = q.eq("topic", args.topic);
    const { data, error } = await q;
    if (error) return fail(error.message + MEMORY_HINT);
    const words = (args.query || "").toLowerCase().split(/\s+/).filter(Boolean);
    const hits = (text: string) => words.every((w) => text.includes(w));
    const limit = args.limit && args.limit > 0 ? args.limit : 20;
    const rows = (data || []).filter((r) =>
      (args.includeArchived || !r.archived_at) &&
      (!args.kind || memoryKind(r) === args.kind) &&
      (!args.tag || (r.tags || []).includes(args.tag)) &&
      (!words.length || hits((r.title + "\n" + r.body_md + "\n" + (r.tags || []).join(" ")).toLowerCase())));
    // deno-lint-ignore no-explicit-any
    const out: any[] = rows.slice(0, limit).map((r) => ({ from: "agent_memory", ...memoryOut(r, false) }));
    // Notes have no kind or tags, so a kind/tag filter means "agent memory only".
    if (args.includeNotes !== false && !args.kind && !args.tag && (words.length || args.topic)) {
      const notes = await owned("journal").order("date", { ascending: false }).limit(3000);
      if (!notes.error) {
        const found = (notes.data || []).filter((n) => n.note_type !== "decision" &&
          (!args.topic || (n.categories || []).includes(args.topic)) &&
          (!words.length || hits(((n.title || "") + "\n" + (n.text || "")).toLowerCase())));
        out.push(...found.slice(0, limit).map(noteMemoryOut));
      }
    }
    return ok(out);
  },
}, "both");

tool("memory_overview", {
  description:
    "The map of the memory — start here. Everything the agents keep, organised the way the app's Agent Memory page shows it: Areas (each area's status and journal), Projects, People, other Topics, and what the user added themselves; plus the latest changes and how many of the user's notes are keepers. Each entry is listed by key and title only — use memory_get for its content.",
  inputSchema: z.object({ includeArchived: z.boolean().optional() }),
  handler: async (args: { includeArchived?: boolean }) => {
    const { data, error } = await owned("agent_memory").order("updated_at", { ascending: false }).limit(2000);
    if (error) return fail(error.message + MEMORY_HINT);
    const rows = (data || []).filter((r) => args.includeArchived || !r.archived_at);
    // section -> topic -> entries
    const tree: Record<string, Record<string, unknown[]>> = {};
    for (const r of rows) {
      const s = memorySection(r);
      ((tree[s] ||= {})[r.topic] ||= []).push({ key: r.key, id: r.id, title: r.title, kind: memoryKind(r), updatedAt: r.updated_at, updatedBy: r.updated_by, pinned: !!r.pinned });
    }
    const order = ["Areas", "Projects", "People", "Topics", "From you"];
    const writers: Record<string, number> = {};
    rows.forEach((r) => (r.contributors || []).forEach((c: string) => { writers[c] = (writers[c] || 0) + 1; }));
    const notes = await db.from("journal").select("id,source,note_type").eq("user_id", OWNER).limit(5000);
    return ok({
      entries: rows.length,
      sections: order.filter((s) => tree[s]).map((s) => ({
        section: s,
        topics: Object.entries(tree[s]).sort((a, b) => a[0].localeCompare(b[0])).map(([topic, entries]) => ({ topic, entries })),
      })),
      writers: Object.entries(writers).sort((a, b) => b[1] - a[1]).map(([name, entries]) => ({ name, entries })),
      latest: rows.slice(0, 10).map((r) => ({ key: r.key, title: r.title, updatedBy: r.updated_by, updatedAt: r.updated_at })),
      yourNotes: notes.error ? null : { total: (notes.data || []).length, keepers: (notes.data || []).filter(isKeeperNote).length, hint: "search them with memory_search, or list_notes" },
    });
  },
}, "both");

tool("memory_get", {
  description: "One memory entry in full — body, sources and who contributed. Look it up by key or id. history=true adds the earlier versions (an entry like 'Health · status' is rewritten every run, so this is how to see how things changed).",
  inputSchema: z.object({ key: z.string().optional(), id: z.string().optional(), history: z.boolean().optional().describe("include earlier versions, newest first (max 50)") }),
  handler: async (args: { key?: string; id?: string; history?: boolean }) => {
    if (!args.key && !args.id) return fail("pass key or id");
    let q = owned("agent_memory");
    q = args.key ? q.eq("key", args.key) : q.eq("id", args.id);
    const { data, error } = await q.maybeSingle();
    if (error) return fail(error.message + MEMORY_HINT);
    if (!data) return fail("no entry with " + (args.key ? "key " + args.key : "id " + args.id));
    // deno-lint-ignore no-explicit-any
    const out: any = memoryOut(data, true);
    if (args.history) {
      const h = await owned("agent_memory_revisions").eq("memory_id", data.id).order("created_at", { ascending: false }).limit(50);
      out.history = h.error ? { unavailable: "run migration_agent_memory_history.sql to keep versions" }
        : (h.data || []).map((v) => ({ title: v.title, body: v.body_md, topic: v.topic, writtenBy: v.written_by, writtenAt: v.written_at, replacedBy: v.replaced_by, replacedAt: v.created_at }));
    }
    return ok(out);
  },
}, "both");

tool("memory_topics", {
  description: "The topics the knowledge base is organised under, with how many entries each holds. Check this before choosing a topic so entries don't scatter across near-synonyms.",
  inputSchema: z.object({}),
  handler: async () => {
    const { data, error } = await owned("agent_memory");
    if (error) return fail(error.message + MEMORY_HINT);
    const counts: Record<string, number> = {};
    (data || []).filter((r) => !r.archived_at).forEach((r) => { counts[r.topic] = (counts[r.topic] || 0) + 1; });
    return ok(Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([topic, entries]) => ({ topic, entries })));
  },
}, "both");

tool("memory_archive", {
  description: "Archive a knowledge-base entry that's no longer true or useful (or restore one with archived=false). Archived entries are hidden but kept; nothing is ever deleted from here.",
  inputSchema: z.object({ key: z.string().optional(), id: z.string().optional(), archived: z.boolean().optional().describe("defaults to true") }),
  handler: async (args: { key?: string; id?: string; archived?: boolean }) => {
    if (!args.key && !args.id) return fail("pass key or id");
    let q = owned("agent_memory");
    q = args.key ? q.eq("key", args.key) : q.eq("id", args.id);
    const found = await q.maybeSingle();
    if (found.error) return fail(found.error.message + MEMORY_HINT);
    if (!found.data) return fail("no such entry");
    const archived = args.archived === undefined ? true : args.archived;
    const { error } = await db.from("agent_memory").update({ archived_at: archived ? new Date().toISOString() : null })
      .eq("id", found.data.id).eq("user_id", OWNER);
    if (error) return fail(error.message);
    return ok({ ok: true, archived });
  },
}, "both");

// ---- HTTP wiring -----------------------------------------------------------
// ==== V2-BEGIN ====
// ============================ COMMAND CENTER: UNIFIED ITEMS ============================
// One way to read and change anything with a time or a done state. An item is either a row in
// `actions` (kind task | deadline | block) or a row in `events` (kind event); the tools find the
// right table from the id. Every write returns the full item afterwards. Nothing is ever deleted:
// archive_item / restore_item hide and bring back. Writes run as the service role, so the activity
// log records them with author "claude" and Today's "What Claude changed" feed shows them.
const ITEM_KINDS = ["task", "event", "deadline", "block"] as const;
const ITEM_STATUS = ["open", "done", "archived", "someday"] as const;
const ITEM_EDIT_STATUS = ["open", "waiting", "done", "archived", "someday"] as const;   // waiting: a real status (Work redesign)
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hhmm = (t: string | null | undefined) => t ? String(t).slice(0, 5) : null;
const minsToHHMM = (m: number) => String(Math.floor(m / 60) % 24).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
// deno-lint-ignore no-explicit-any
async function itemFind(id: string): Promise<{ table: "actions" | "events"; row: any } | null> {
  if (!UUID_RE.test(String(id || ""))) return null;
  const a = await db.from("actions").select("*").eq("id", id).eq("user_id", OWNER).maybeSingle();
  if (a.data) return { table: "actions", row: a.data };
  const e = await db.from("events").select("*").eq("id", id).eq("user_id", OWNER).maybeSingle();
  return e.data ? { table: "events", row: e.data } : null;
}
// ids → still open (not done, not archived), to tell whether an item is blocked
async function itemOpenSet(ids: string[]): Promise<Set<string>> {
  const out = new Set<string>(); if (!ids.length) return out;
  const r = await db.from("actions").select("id,done,archived_at,recurrence").eq("user_id", OWNER).in("id", ids.slice(0, 500));
  for (const x of r.data || []) if (!x.archived_at && (x.recurrence || !x.done)) out.add(x.id);
  return out;
}
// deno-lint-ignore no-explicit-any
function itemOut(row: any, table: string, openDeps?: Set<string>) {
  const kind = ccKind(row, table), hasDone = kind === "task" || kind === "deadline";
  const start = hhmm(row.time_of_day), dur = row.duration_minutes || null, deps = table === "actions" ? (row.dependencies || []).map((d: { id: string }) => d.id) : [];
  return {
    id: row.id, kind, title: row.title, notes: row.notes_md || "", ...(table === "actions" && row.status === "waiting" ? { waiting: true, waiting_on: row.waiting_on || null, waiting_since: row.waiting_since || (row.status_changed_at ? String(row.status_changed_at).slice(0, 10) : null) } : {}),
    area: row.category || null, secondaryAreas: row.secondary_categories || [],
    goalId: table === "actions" && row.parent_type === "goal" ? row.parent_id : null,
    projectId: table === "actions" && row.parent_type === "project" ? row.parent_id : null,
    priority: table === "actions" ? row.priority : null,
    status: row.archived_at ? "archived" : row.someday ? "someday" : hasDone && !row.recurrence && row.done ? "done" : "open",
    date: row.date || null, start, end: start && dur ? minsToHHMM((ccMins(start) as number) + dur) : null, durationMin: dur,
    allDay: !!row.all_day, estimateMin: row.estimate_min || null,
    recurrence: row.recurrence || null, exceptions: row.recurrence_exceptions || [], doneDates: row.recurrence_done || [],
    reminders: row.reminders || [], muted: !!row.muted,
    location: row.location_address || null, people: row.linked_people_ids || [],
    dependsOn: deps, blocked: openDeps ? deps.some((d: string) => openDeps.has(d)) : undefined,
    isFocus: !!row.focus_date, source: row.source || null, dedupeKey: row.dedupe_key || null, createdAt: row.created_at,
  };
}
// deno-lint-ignore no-explicit-any
async function itemOutFull(table: string, id: string): Promise<any> {
  const r = await db.from(table).select("*").eq("id", id).eq("user_id", OWNER).maybeSingle();
  if (!r.data) return null;
  const deps = table === "actions" ? (r.data.dependencies || []).map((d: { id: string }) => d.id) : [];
  return itemOut(r.data, table, await itemOpenSet(deps));
}
const ITEM_FIELDS = {
  title: z.string().min(1).max(300).optional(),
  notes: z.string().max(20000).optional().describe("Markdown notes"),
  area: z.enum(AREA_INPUT).optional().describe(AREA_GUIDE),
  secondary_areas: z.array(z.enum(AREA_INPUT)).max(7).optional(),
  goal_id: z.string().nullable().optional().describe("attach to a goal (tasks, deadlines and blocks only)"),
  project_id: z.string().nullable().optional().describe("attach to a project (wins over goal_id)"),
  priority: z.enum(PRIORITIES).optional().describe("P0 most urgent … P3; tasks, deadlines and blocks only (default P2)"),
  date: z.string().nullable().optional().describe("YYYY-MM-DD; null or omit for the backlog. For a repeating item: the first occurrence"),
  start: z.string().nullable().optional().describe("HH:MM 24h start time"),
  end: z.string().nullable().optional().describe("HH:MM 24h end time (sets duration_min)"),
  duration_min: z.number().int().min(1).max(1440).nullable().optional(),
  all_day: z.boolean().optional(),
  estimate_min: z.number().int().min(1).max(1440).nullable().optional().describe("how long a task should take"),
  recurrence: z.string().max(200).nullable().optional().describe(CC_RULE_HELP),
  exceptions: z.array(z.string().regex(CC_DAY)).max(400).optional().describe("dates left out of a repeating item"),
  reminders: z.array(z.number().int().min(0).max(40320)).max(5).optional().describe("minutes before the start: 0, 10, 30, 60, 1440 …"),
  muted: z.boolean().optional(),
  location: z.string().max(300).nullable().optional().describe("address or place name; geocoded for the Location map"),
  people: z.array(z.string()).max(30).optional().describe("person ids from list_people"),
  depends_on: z.array(z.string()).max(30).optional().describe("ids of tasks that must be done first"),
  source: z.string().max(40).optional().describe("who made it: claude (default), me, agent, google"),
};
// Build the table row from the tool input. Returns { row } or { error }.
// deno-lint-ignore no-explicit-any
async function itemRow(a: any, table: "actions" | "events", existing?: any): Promise<{ row?: Record<string, unknown>; error?: string }> {
  const row: Record<string, unknown> = {};
  if (a.date && !CC_DAY.test(a.date)) return { error: "date must be YYYY-MM-DD" };
  for (const k of ["start", "end"]) if (a[k] && !CC_TIME.test(a[k])) return { error: k + " must be HH:MM (24h)" };
  if (a.recurrence && !ccRule(a.recurrence)) return { error: CC_RULE_HELP };
  const date = a.date !== undefined ? a.date : existing ? existing.date : null;
  if (a.recurrence && !date) return { error: "a repeating item needs a first date" };
  if (a.title !== undefined) row.title = a.title.trim();
  if (a.notes !== undefined) row.notes_md = a.notes;
  if (a.area !== undefined) row.category = a.area || null;
  if (a.secondary_areas !== undefined) row.secondary_categories = a.secondary_areas;
  if (a.date !== undefined) row.date = a.date || null;
  if (a.start !== undefined) row.time_of_day = a.start || null;
  const start = a.start !== undefined ? a.start : existing ? hhmm(existing.time_of_day) : null;
  if (a.end) { if (!start) return { error: "end needs a start time" }; const d = (ccMins(a.end) as number) - (ccMins(start) as number); if (d <= 0) return { error: "end must be after start" }; row.duration_minutes = d; }
  else if (a.duration_min !== undefined) row.duration_minutes = a.duration_min || null;
  if (a.all_day !== undefined) row.all_day = a.all_day;
  if (a.recurrence !== undefined) row.recurrence = a.recurrence || null;
  if (a.exceptions !== undefined) row.recurrence_exceptions = a.exceptions;
  if (a.reminders !== undefined) row.reminders = Array.from(new Set(a.reminders as number[])).sort((x, y) => x - y);
  if (a.muted !== undefined) row.muted = a.muted;
  if (a.people !== undefined) row.linked_people_ids = a.people;
  if (a.source !== undefined) row.source = a.source;
  if (a.dedupe_key !== undefined) row.dedupe_key = a.dedupe_key || null;
  if (a.location !== undefined) {
    if (!a.location) { row.location_address = null; row.location_lat = null; row.location_lng = null; }
    else { const p = await resolvePlace({ address: a.location }); if (p.error) return { error: p.error }; row.location_address = p.address; row.location_lat = p.lat; row.location_lng = p.lng; }
  }
  if (table === "actions") {
    if (a.kind !== undefined) { row.kind = a.kind; row.is_milestone = a.kind === "deadline"; }
    if (a.priority !== undefined) row.priority = a.priority;
    if (a.estimate_min !== undefined) row.estimate_min = a.estimate_min || null;
    if (a.project_id) { const p = await owned("projects").eq("id", a.project_id).maybeSingle(); if (!p.data) return { error: "no project with that id" }; row.parent_type = "project"; row.parent_id = a.project_id; }
    else if (a.goal_id) { const g = await owned("goals").eq("id", a.goal_id).maybeSingle(); if (!g.data) return { error: "no goal with that id" }; row.parent_type = "goal"; row.parent_id = a.goal_id; }
    else if (a.project_id === null || a.goal_id === null) { row.parent_type = "none"; row.parent_id = null; }
    if (a.depends_on !== undefined) {
      const ids = (a.depends_on as string[]).filter((x) => !existing || x !== existing.id);
      const found = await itemOpenSet(ids), all = await db.from("actions").select("id").eq("user_id", OWNER).in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
      const known = new Set((all.data || []).map((x) => x.id)), bad = ids.filter((x) => !known.has(x));
      if (bad.length) return { error: "depends_on: not a task id: " + bad.join(", ") };
      void found; row.dependencies = ids.map((id) => ({ id, requiresDone: true }));
    }
  } else {
    for (const k of ["priority", "estimate_min", "goal_id", "project_id", "depends_on"]) if (a[k] !== undefined && a[k] !== null) return { error: k + " does not apply to an event" };
  }
  return { row };
}
// deno-lint-ignore no-explicit-any
function statusPatch(status: string, row: any, table: string): Record<string, unknown> | string {
  const p: Record<string, unknown> = {};
  if (status === "archived") { p.archived_at = row.archived_at || new Date().toISOString(); return p; }
  p.archived_at = null;
  if (table === "events") { if (status === "done" || status === "someday") return "an event has no " + status + " state"; return p; }
  if (status === "someday") { p.someday = true; p.date = null; p.time_of_day = null; }
  else if (status === "done") { if (row.recurrence) return "a repeating task is ticked off per date: use set_done (kind item) with the date"; p.done = true; p.someday = false; }
  else if (status === "waiting") { p.done = false; p.someday = false; p.status = "waiting"; if (!row.waiting_since || row.status !== "waiting") p.waiting_since = berlinToday(); }
  else { p.done = false; p.someday = false; if (table === "actions") { p.status = "open"; if (row.status === "waiting") { p.waiting_on = null; p.waiting_since = null; } } }
  return p;
}
// deno-lint-ignore no-explicit-any
async function itemCreate(a: any): Promise<{ item?: any; created?: boolean; error?: string }> {
  const kind = a.kind || "task", table = kind === "event" ? "events" : "actions";
  if (!a.title) return { error: "title is required" };
  // re-sent? update the one that is already there instead of adding a second
  // deno-lint-ignore no-explicit-any
  let dup: any = null;
  if (a.dedupe_key) { const d = await db.from(table).select("*").eq("user_id", OWNER).eq("dedupe_key", a.dedupe_key).is("archived_at", null).limit(1); dup = d.data && d.data[0]; }
  if (!dup) dup = await ccExisting(table, a.title, a.date || null, kind);
  const built = await itemRow({ ...a, kind }, table, dup || undefined);
  if (built.error) return { error: built.error };
  if (dup) {
    const up = await safeWrite((p) => db.from(table).update(p).eq("id", dup.id).eq("user_id", OWNER), built.row!);
    if (up.error) return { error: up.error.message };
    return { item: await itemOutFull(table, dup.id), created: false };
  }
  const row: Record<string, unknown> = { user_id: OWNER, source: "claude", ...built.row };
  if (table === "actions") Object.assign(row, { kind, priority: a.priority || "P2", type: "Task", done: false, parent_type: row.parent_type || "none", parent_id: row.parent_id || null, someday: a.status === "someday" });
  if (a.status === "someday" && table === "actions") { row.date = null; row.time_of_day = null; }
  const ins = await safeWrite((p) => db.from(table).insert(p).select("id").single(), row);
  if (ins.error) return { error: ins.error.message };
  return { item: await itemOutFull(table, ins.data.id), created: true };
}
// deno-lint-ignore no-explicit-any
async function itemEdit(id: string, a: any): Promise<{ item?: any; error?: string }> {
  const f = await itemFind(id); if (!f) return { error: "no item with that id (use list with kind items, or search_items)" };
  if (a.kind && (a.kind === "event") !== (f.table === "events")) return { error: "an event and a task are stored differently and cannot be converted; create a new item with create_item and archive this one" };
  const built = await itemRow(a, f.table, f.row); if (built.error) return { error: built.error };
  const patch = built.row!;
  if (a.status) { const sp = statusPatch(a.status, f.row, f.table); if (typeof sp === "string") return { error: sp }; Object.assign(patch, sp); }
  // V2.9.8: waiting on someone: who and since when (setting either marks the task waiting)
  if (a.waiting_on !== undefined || a.waiting_since !== undefined) {
    if (f.table !== "actions") return { error: "only a task can wait on someone" };
    if (a.waiting_on !== undefined) patch.waiting_on = a.waiting_on ? String(a.waiting_on).trim().slice(0, 120) : null;
    if (a.waiting_since !== undefined) patch.waiting_since = a.waiting_since || null;
    if (!a.status && f.row.status !== "waiting" && (a.waiting_on || a.waiting_since)) { patch.status = "waiting"; patch.done = false; if (patch.waiting_since === undefined && !f.row.waiting_since) patch.waiting_since = berlinToday(); }
  }
  if (a.date && f.table === "actions" && patch.someday === undefined && f.row.someday) patch.someday = false;
  if (!Object.keys(patch).length) return { error: "nothing to change: pass at least one field" };
  const up = await safeWrite((p) => db.from(f.table).update(p).eq("id", id).eq("user_id", OWNER), patch);
  if (up.error) return { error: up.error.message };
  return { item: await itemOutFull(f.table, id) };
}
const ITEM_ID = z.string().describe("item id (from list kind=items, search_items, plan_day …)");
const itemResult = (r: { item?: unknown; error?: string; created?: boolean }) => r.error ? fail(r.error) : ok(r.created === undefined ? { ok: true, item: r.item } : { ok: true, created: r.created, alreadyExisted: !r.created, item: r.item });

tool("create_item", {
  description: "Create anything with a time or a done state, in one tool. kind: task (something to tick off, default), event (happens at a time, no done state), deadline (a date something is due), block (time reserved: gym, deep work). Use this instead of create_action / create_event, which stay for compatibility. Re-sending the same item (same title + date + kind, or the same dedupe_key) updates it instead of adding a second. Returns the full item.",
  inputSchema: z.object({ kind: z.enum(ITEM_KINDS).optional(), status: z.enum(["open", "someday"]).optional().describe("someday parks a task with no date"), dedupe_key: z.string().max(120).optional().describe("your own stable key for this item, to avoid duplicates on retries"), ...ITEM_FIELDS, title: z.string().min(1).max(300) }),
  handler: async (a: Record<string, unknown>) => itemResult(await itemCreate(a)),
});
tool("edit_item", {
  description: "Change any field of an item (task, event, deadline or block). Only the fields you pass change. status: open | waiting | done | archived | someday. V2.9.8: waiting means waiting on someone: pass waiting_on (who: a person or company) and waiting_since (the day it started; today when left out); a waiting task lowers Admin and shows in What needs me after the days set in Settings (default 7); status open clears both (done for a repeating task needs set_done (kind item) with a date). To move one date of a repeating item use recurrence (action edit_occurrence) or recurrence (action skip). Returns the full item.",
  inputSchema: z.object({ id: ITEM_ID, kind: z.enum(ITEM_KINDS).optional().describe("task, deadline and block can switch between each other; event cannot"), status: z.enum(ITEM_EDIT_STATUS).optional().describe("waiting: open, but waiting on someone or something"), ...ITEM_FIELDS,
    waiting_on: z.string().max(120).nullable().optional().describe("V2.9.8: who the task waits on (a person or company); setting it marks the task waiting"),
    waiting_since: DAY.nullable().optional().describe("V2.9.8: since when it waits (YYYY-MM-DD); today when marked waiting without one") }),
  handler: async (a: Record<string, unknown>) => { const { id, ...rest } = a; return itemResult(await itemEdit(String(id), rest)); },
});
tool("get_item", {
  description: "One item in full, with whether it is blocked, what waits for it, and (for a repeating item) its next five dates.",
  inputSchema: z.object({ id: ITEM_ID }),
  handler: async (a: { id: string }) => {
    const f = await itemFind(a.id); if (!f) return fail("no item with that id");
    const item = await itemOutFull(f.table, a.id), today = berlinToday();
    const waiting = f.table === "actions" ? ((await owned("actions").is("archived_at", null).contains("dependencies", [{ id: a.id }])).data || []).map((x) => ({ id: x.id, title: x.title })) : [];
    return ok({ item, waitingOnThis: waiting, nextDates: f.row.recurrence ? ccDates(f.row, today, ccAdd(today, 400)).slice(0, 5) : undefined });
  },
});

// deno-lint-ignore no-explicit-any
async function itemsLoad(includeArchived: boolean): Promise<{ rows: { row: any; table: string }[]; error?: string }> {
  let qa = owned("actions"), qe = owned("events");
  if (!includeArchived) { qa = qa.is("archived_at", null); qe = qe.is("archived_at", null); }
  const [a, e] = await Promise.all([qa.limit(5000), qe.limit(5000)]);
  if (a.error) return { rows: [], error: a.error.message };
  return { rows: [...(a.data || []).map((row) => ({ row, table: "actions" })), ...(e.error ? [] : (e.data || []).map((row) => ({ row, table: "events" })))] };
}
tool("list_items", {
  description: "List items with filters. Without from/to it lists items as stored (a repeating item once). With from and to it lists every occurrence in that range, repeating items expanded, sorted by date and time — use that for 'what is on next week'. Default status is open. Use plan_day / plan_week for planning views with free time; search_items for a word search.",
  inputSchema: z.object({
    kind: z.array(z.enum(ITEM_KINDS)).optional(), status: z.enum([...ITEM_STATUS, "any"]).optional().describe("default open"),
    area: z.enum(AREA_INPUT).optional().describe(AREA_GUIDE), from: z.string().regex(CC_DAY).optional(), to: z.string().regex(CC_DAY).optional(),
    goal_id: z.string().optional(), project_id: z.string().optional(), source: z.string().optional(),
    recurring: z.boolean().optional().describe("true: only repeating items; false: only one-off items"), blocked: z.boolean().optional().describe("true: only tasks waiting on another task"),
    undated: z.boolean().optional().describe("true: only items with no date (the backlog)"), limit: z.number().int().min(1).max(500).optional(), offset: z.number().int().min(0).optional(),
  }),
  // deno-lint-ignore no-explicit-any
  handler: async (a: any) => {
    const status = a.status || "open", L = await itemsLoad(status === "archived" || status === "any");
    if (L.error) return fail(L.error);
    const allDeps = L.rows.flatMap((x) => x.table === "actions" ? (x.row.dependencies || []).map((d: { id: string }) => d.id) : []);
    const openDeps = await itemOpenSet(Array.from(new Set(allDeps)));
    let items = L.rows.map((x) => ({ x, o: itemOut(x.row, x.table, openDeps) }));
    items = items.filter(({ o }) => (status === "any" || o.status === status) && (!a.kind || a.kind.includes(o.kind)) && (!a.area || o.area === a.area || o.secondaryAreas.includes(a.area)) &&
      (!a.goal_id || o.goalId === a.goal_id) && (!a.project_id || o.projectId === a.project_id) && (!a.source || o.source === a.source) &&
      (a.recurring === undefined || !!o.recurrence === a.recurring) && (a.blocked === undefined || !!o.blocked === a.blocked) && (a.undated === undefined || !o.date === a.undated));
    const limit = a.limit || 100, offset = a.offset || 0;
    if (a.from && a.to) {
      if (a.to < a.from) return fail("to must not be before from");
      // deno-lint-ignore no-explicit-any
      const occ: any[] = [];
      for (const { x, o } of items) for (const d of ccDates(x.row, a.from, a.to)) occ.push({ ...o, date: d, occurrenceDone: o.recurrence ? (x.row.recurrence_done || []).includes(d) : undefined });
      occ.sort((p, q) => (p.date + (p.start || "")).localeCompare(q.date + (q.start || "")));
      return ok({ from: a.from, to: a.to, total: occ.length, occurrences: occ.slice(offset, offset + limit) });
    }
    const list = items.map(({ o }) => o).sort((p, q) => String(p.date || "9999").localeCompare(String(q.date || "9999")) || String(p.priority || "P9").localeCompare(String(q.priority || "P9")));
    return ok({ total: list.length, items: list.slice(offset, offset + limit) });
  },
});
tool("search_items", {
  description: "Find items (tasks, events, deadlines, blocks) whose title or notes contain the words. Archived items are included only when asked. For one search across everything (notes, people, knowledge, memory too) use search_everything.",
  inputSchema: z.object({ query: z.string().min(2).max(200), include_archived: z.boolean().optional(), limit: z.number().int().min(1).max(100).optional() }),
  handler: async (a: { query: string; include_archived?: boolean; limit?: number }) => {
    const like = "%" + a.query.replace(/[%_\\,()]/g, " ").trim() + "%", lim = a.limit || 30;
    let qa = owned("actions").or("title.ilike." + like + ",notes_md.ilike." + like), qe = owned("events").or("title.ilike." + like + ",notes_md.ilike." + like);
    if (!a.include_archived) { qa = qa.is("archived_at", null); qe = qe.is("archived_at", null); }
    const [ra, re] = await Promise.all([qa.limit(lim), qe.limit(lim)]);
    if (ra.error) return fail(ra.error.message);
    const items = [...(ra.data || []).map((r) => itemOut(r, "actions")), ...(re.data || []).map((r) => itemOut(r, "events"))].slice(0, lim);
    return ok({ total: items.length, items });
  },
});

// ---- status ----
/* noon of a Berlin day as an instant: the same calendar day in summer and winter */
const doneAtDay = (day: string) => new Date(day + "T11:00:00Z").toISOString();
async function itemComplete(id: string, done: boolean, date?: string) {
  const f = await itemFind(id); if (!f) return fail("no item with that id");
  if (f.table === "events" || ccKind(f.row, f.table) === "block") return fail("events and time blocks have no done state");
  if (f.row.recurrence) {
    const d = date || berlinToday();
    if (!ccDates(f.row, d, d).length) return fail("this repeating item does not fall on " + d + "; its next dates: " + ccDates(f.row, d, ccAdd(d, 120)).slice(0, 3).join(", "));
    const list: string[] = (f.row.recurrence_done || []).filter((x: string) => x !== d); if (done) list.push(d);
    const up = await db.from("actions").update({ recurrence_done: list }).eq("id", id).eq("user_id", OWNER); if (up.error) return fail(up.error.message);
    return ok({ ok: true, date: d, item: await itemOutFull("actions", id) });
  }
  // a one-off task: date is the day it was really done (last edits, 4 Dec: it was ignored, so a late tick moved the task
  // to today). Without a date it is now. Called again with a date on a done task, it corrects the done date.
  if (date && done && date > berlinToday()) return fail("the done date can't be in the future");
  const at = done ? (date ? doneAtDay(date) : new Date().toISOString()) : null;
  const up = await safeWrite((p) => db.from("actions").update(p).eq("id", id).eq("user_id", OWNER), { done, done_at: at }); if (up.error) return fail(up.error.message);
  return ok({ ok: true, done_at: at, done_on: at ? (date || berlinToday()) : null, item: await itemOutFull("actions", id) });
}
tool("complete_item", {
  description: "Tick a task or deadline off. date: for a one-off task, the day it was really done (default today; ticked late, pass the planned day so it stays there); on a task that is already done it corrects the done date. For a repeating one, the date of the occurrence (default today, Berlin); the series stays.",
  inputSchema: z.object({ id: ITEM_ID, date: z.string().regex(CC_DAY).optional() }),
  handler: (a: { id: string; date?: string }) => itemComplete(a.id, true, a.date),
});
tool("uncomplete_item", {
  description: "Undo complete_item: mark a task or deadline (or one date of a repeating one) as not done.",
  inputSchema: z.object({ id: ITEM_ID, date: z.string().regex(CC_DAY).optional() }),
  handler: (a: { id: string; date?: string }) => itemComplete(a.id, false, a.date),
});
tool("archive_item", {
  description: "Hide an item from every list. Nothing is deleted; restore_item brings it back.",
  inputSchema: z.object({ id: ITEM_ID }),
  handler: async (a: { id: string }) => itemResult(await itemEdit(a.id, { status: "archived" })),
});
tool("restore_item", {
  description: "Bring back an archived item (it returns as open).",
  inputSchema: z.object({ id: ITEM_ID }),
  handler: async (a: { id: string }) => itemResult(await itemEdit(a.id, { status: "open" })),
});

// ---- scheduling ----
// Move an item, or one date of a repeating item (skip that date, add a one-off copy on the new day).
// deno-lint-ignore no-explicit-any
async function itemMove(id: string, date: string, time?: string | null, occurrence?: string): Promise<any> {
  const f = await itemFind(id); if (!f) return fail("no item with that id");
  if (!CC_DAY.test(date)) return fail("date must be YYYY-MM-DD");
  if (time && !CC_TIME.test(time)) return fail("time must be HH:MM (24h)");
  const row = f.row, t = time === undefined ? row.time_of_day : (time || null);
  if (row.recurrence && occurrence) {
    if (!ccDates(row, occurrence, occurrence).length) return fail("the item does not fall on " + occurrence);
    const skip = Array.from(new Set([...(row.recurrence_exceptions || []), occurrence]));
    const up = await db.from(f.table).update({ recurrence_exceptions: skip }).eq("id", id).eq("user_id", OWNER); if (up.error) return fail(up.error.message);
    const copy: Record<string, unknown> = { user_id: OWNER, title: row.title, date, time_of_day: t, duration_minutes: row.duration_minutes, category: row.category, secondary_categories: row.secondary_categories || [], notes_md: row.notes_md || "", reminders: row.reminders || [], linked_people_ids: row.linked_people_ids || [], location_address: row.location_address, location_lat: row.location_lat, location_lng: row.location_lng, source: "claude" };
    if (f.table === "actions") Object.assign(copy, { kind: row.kind || "task", priority: row.priority, type: row.type || "Task", parent_type: row.parent_type || "none", parent_id: row.parent_id || null, done: false, estimate_min: row.estimate_min, is_milestone: !!row.is_milestone });
    const ins = await safeWrite((p) => db.from(f.table).insert(p).select("id").single(), copy); if (ins.error) return fail(ins.error.message);
    return ok({ ok: true, movedOneOccurrence: true, from: occurrence, series: await itemOutFull(f.table, id), item: await itemOutFull(f.table, ins.data.id) });
  }
  const patch: Record<string, unknown> = { date, time_of_day: t }; if (f.table === "actions") patch.someday = false;
  const up = await safeWrite((p) => db.from(f.table).update(p).eq("id", id).eq("user_id", OWNER), patch); if (up.error) return fail(up.error.message);
  return ok({ ok: true, item: await itemOutFull(f.table, id) });
}
tool("snooze", {
  description: "Push an item to a later day (default tomorrow, Berlin), keeping its time. For a repeating item pass occurrence_date to snooze just that date. Use reschedule to pick an exact new date and time.",
  inputSchema: z.object({ id: ITEM_ID, until: z.string().regex(CC_DAY).optional(), occurrence_date: z.string().regex(CC_DAY).optional() }),
  handler: (a: { id: string; until?: string; occurrence_date?: string }) => itemMove(a.id, a.until || ccAdd(berlinToday(), 1), undefined, a.occurrence_date),
});
tool("make_someday", {
  description: "Park a task with no date: it leaves the calendar and is never shown as late. schedule_from_backlog brings it back.",
  inputSchema: z.object({ id: ITEM_ID }),
  handler: async (a: { id: string }) => itemResult(await itemEdit(a.id, { status: "someday" })),
});
tool("schedule_from_backlog", {
  description: "Give an undated (backlog or someday) task a date, and optionally a time.",
  inputSchema: z.object({ id: ITEM_ID, date: z.string().regex(CC_DAY), time: z.string().optional() }),
  handler: (a: { id: string; date: string; time?: string }) => itemMove(a.id, a.date, a.time === undefined ? null : a.time),
});

// ---- repeating items ----
const ruleWithout = (rule: string, keys: string[]) => String(rule).replace(/^RRULE:/i, "").split(";").filter((p) => p && !keys.includes(p.split("=")[0].toUpperCase())).join(";");
const untilOf = (d: string) => d.replace(/-/g, "");
tool("set_recurrence", {
  description: "Make an item repeat, or change how it repeats. rule is an RRULE: FREQ=DAILY|WEEKLY|MONTHLY|YEARLY with optional INTERVAL, BYDAY (MO,TU,…), BYMONTHDAY, UNTIL, COUNT. Examples: gym Mon/Wed/Fri = FREQ=WEEKLY;BYDAY=MO,WE,FR; rent on the 1st = FREQ=MONTHLY;BYMONTHDAY=1. start_date sets the first occurrence (defaults to the item's date, or today).",
  inputSchema: z.object({ id: ITEM_ID, rule: z.string().min(8).max(200), start_date: z.string().regex(CC_DAY).optional() }),
  handler: async (a: { id: string; rule: string; start_date?: string }) => {
    const f = await itemFind(a.id); if (!f) return fail("no item with that id");
    return itemResult(await itemEdit(a.id, { recurrence: a.rule, date: a.start_date || f.row.date || berlinToday() }));
  },
});
tool("end_recurrence", {
  description: "Stop a repeating item after a date (default today): earlier dates and what was ticked off stay. Pass stop_repeating: true instead to turn it into a single item on its first date.",
  inputSchema: z.object({ id: ITEM_ID, last_date: z.string().regex(CC_DAY).optional(), stop_repeating: z.boolean().optional() }),
  handler: async (a: { id: string; last_date?: string; stop_repeating?: boolean }) => {
    const f = await itemFind(a.id); if (!f) return fail("no item with that id");
    if (!f.row.recurrence) return fail("this item does not repeat");
    if (a.stop_repeating) return itemResult(await itemEdit(a.id, { recurrence: null }));
    const last = a.last_date || berlinToday();
    return itemResult(await itemEdit(a.id, { recurrence: ruleWithout(f.row.recurrence, ["UNTIL", "COUNT"]) + ";UNTIL=" + untilOf(last) }));
  },
});
tool("skip_occurrence", {
  description: "Leave one date out of a repeating item (it simply does not happen that day). Use edit_occurrence to move or change it instead.",
  inputSchema: z.object({ id: ITEM_ID, date: z.string().regex(CC_DAY) }),
  handler: async (a: { id: string; date: string }) => {
    const f = await itemFind(a.id); if (!f) return fail("no item with that id");
    if (!f.row.recurrence) return fail("this item does not repeat; use reschedule (mode snooze or date) or archive (kind item)");
    if (!ccDates(f.row, a.date, a.date).length) return fail("the item does not fall on " + a.date);
    return itemResult(await itemEdit(a.id, { exceptions: Array.from(new Set([...(f.row.recurrence_exceptions || []), a.date])) }));
  },
});
const OCC_CHANGES = z.object({ title: z.string().min(1).max(300).optional(), date: z.string().regex(CC_DAY).optional().describe("move to this day"), start: z.string().nullable().optional(), duration_min: z.number().int().min(1).max(1440).nullable().optional(), notes: z.string().optional(), area: z.enum(AREA_INPUT).optional().describe(AREA_GUIDE), location: z.string().nullable().optional(), reminders: z.array(z.number().int().min(0).max(40320)).max(5).optional() });
tool("edit_occurrence", {
  description: "Change a repeating item from one date on. scope: this (only that date: it is skipped in the series and a changed one-off copy is made), this_and_following (the series ends the day before and a changed new series starts on that date), all (the whole series changes). changes can include a new date (moves it), start, duration_min, title, notes, area, location, reminders.",
  inputSchema: z.object({ id: ITEM_ID, date: z.string().regex(CC_DAY).describe("the occurrence being changed"), scope: z.enum(["this", "this_and_following", "all"]), changes: OCC_CHANGES }),
  // deno-lint-ignore no-explicit-any
  handler: async (a: { id: string; date: string; scope: string; changes: any }) => {
    const f = await itemFind(a.id); if (!f) return fail("no item with that id");
    const row = f.row; if (!row.recurrence) return fail("this item does not repeat; use edit_item");
    if (!ccDates(row, a.date, a.date).length) return fail("the item does not fall on " + a.date);
    if (a.scope === "all") return itemResult(await itemEdit(a.id, a.changes));
    const base = itemOut(row, f.table), fields = { kind: base.kind, title: base.title, notes: base.notes, area: base.area || undefined, secondary_areas: base.secondaryAreas, start: base.start, duration_min: base.durationMin, all_day: base.allDay, reminders: base.reminders, muted: base.muted, people: base.people, ...(f.table === "actions" ? { priority: base.priority, estimate_min: base.estimateMin, goal_id: base.goalId, project_id: base.projectId } : {}) };
    // deno-lint-ignore no-explicit-any
    const clean = (o: any) => { for (const k of Object.keys(o)) if (o[k] === null || o[k] === undefined) delete o[k]; return o; };
    if (a.scope === "this") {
      const skip = await itemEdit(a.id, { exceptions: Array.from(new Set([...(row.recurrence_exceptions || []), a.date])) }); if (skip.error) return fail(skip.error);
      const made = await itemCreate(clean({ ...fields, ...a.changes, date: a.changes.date || a.date, recurrence: null, location: a.changes.location !== undefined ? a.changes.location : (row.location_address || undefined) }));
      if (made.error) return fail(made.error);
      return ok({ ok: true, scope: "this", series: skip.item, item: made.item });
    }
    const prevDay = ccAdd(a.date, -1), rest = ruleWithout(row.recurrence, ["COUNT"]);
    const end = await itemEdit(a.id, { recurrence: ruleWithout(rest, ["UNTIL"]) + ";UNTIL=" + untilOf(prevDay) }); if (end.error) return fail(end.error);
    const later = (d: string) => d >= a.date;
    const made = await itemCreate(clean({ ...fields, ...a.changes, date: a.changes.date || a.date, recurrence: rest, exceptions: (row.recurrence_exceptions || []).filter(later), location: a.changes.location !== undefined ? a.changes.location : (row.location_address || undefined) }));
    if (made.error) return fail(made.error);
    if (f.table === "actions" && (row.recurrence_done || []).some(later)) await db.from("actions").update({ recurrence_done: (row.recurrence_done || []).filter(later) }).eq("id", made.item.id).eq("user_id", OWNER);
    return ok({ ok: true, scope: "this_and_following", endedSeries: end.item, newSeries: await itemOutFull(f.table, made.item.id) });
  },
});

// ---- reminders ----
tool("set_reminders", {
  description: "Set when the phone reminds about an item: minutes before its start (0 = at the time, 10, 30, 60, 1440 = a day before). An item without a time counts from 09:00. Replaces the existing list; pass [] to remove all.",
  inputSchema: z.object({ id: ITEM_ID, offsets: z.array(z.number().int().min(0).max(40320)).max(5) }),
  handler: async (a: { id: string; offsets: number[] }) => itemResult(await itemEdit(a.id, { reminders: a.offsets })),
});
tool("mute_item", {
  description: "Silence (or, with muted: false, un-silence) all reminders for one item without losing its reminder settings.",
  inputSchema: z.object({ id: ITEM_ID, muted: z.boolean().optional().describe("default true") }),
  handler: async (a: { id: string; muted?: boolean }) => itemResult(await itemEdit(a.id, { muted: a.muted !== false })),
});
tool("list_upcoming_reminders", {
  description: "The reminders due in the next hours (default 48), in Berlin time, with whether they fall in quiet hours (those are skipped, not sent late). Also lists the morning digest and deadline heads-ups that are switched on.",
  inputSchema: z.object({ hours: z.number().int().min(1).max(336).optional() }),
  handler: async (a: { hours?: number }) => {
    const L = await ccLoad(); if (L.error) return fail(L.error);
    const set = await db.from("push_settings").select("*").eq("user_id", OWNER).maybeSingle(), S = { ...PUSH_DEFAULTS, ...(set.data || {}) };
    const t = berlinNow(new Date()), H = (a.hours || 48) * 60, hm = (x: string | null, d: number) => x ? +String(x).slice(0, 2) * 60 + +String(x).slice(3, 5) : d;
    const qf = hm(S.quiet_from, 1380), qt = hm(S.quiet_to, 480), quiet = (m: number) => { const x = ((m % 1440) + 1440) % 1440; return qf === qt ? false : qf < qt ? x >= qf && x < qt : x >= qf || x < qt; };
    const days = Math.ceil((t.nowMin + H) / 1440) + 2, last = ccAdd(t.today, days);
    // deno-lint-ignore no-explicit-any
    const out: any[] = [];
    // deno-lint-ignore no-explicit-any
    const each = (rows: any[], table: string) => { for (const r of rows) { if (r.someday || !(r.reminders || []).length) continue; const kind = ccKind(r, table); for (const d of ccDates(r, t.today, last)) { if (table === "actions" && (kind === "task" || kind === "deadline") && (r.recurrence ? (r.recurrence_done || []).includes(d) : r.done)) continue; const timed = !!r.time_of_day && !r.all_day, start = ccDiff(t.today, d) * 1440 + (timed ? hm(r.time_of_day, 540) : 540); for (const off of r.reminders) { const at = start - Number(off); if (at > t.nowMin && at <= t.nowMin + H) out.push({ at: ccAdd(t.today, Math.floor(at / 1440)) + " " + minsToHHMM(((at % 1440) + 1440) % 1440), id: r.id, title: r.title, kind, offsetMin: Number(off), muted: !!r.muted, inQuietHours: quiet(at), willSend: S.enabled !== false && !r.muted && !quiet(at) }); } } } };
    each(L.actions, "actions"); each(L.events, "events");
    out.sort((p, q) => p.at.localeCompare(q.at));
    return ok({ now: t.today + " " + minsToHHMM(t.nowMin), settings: { enabled: S.enabled !== false, quietFrom: hhmm(S.quiet_from), quietTo: hhmm(S.quiet_to), digestOn: S.digest_on !== false, digestTime: hhmm(S.digest_time), deadlineHeadsUp: S.deadline_on !== false }, reminders: out.slice(0, 200) });
  },
});
tool("get_reminder_settings", {
  description: "Quiet hours, the morning digest time and the deadline heads-up, plus how many devices have reminders switched on.",
  inputSchema: z.object({}),
  handler: async () => {
    const [s, d] = await Promise.all([db.from("push_settings").select("*").eq("user_id", OWNER).maybeSingle(), db.from("push_subscriptions").select("id", { count: "exact", head: true }).eq("user_id", OWNER).is("failed_at", null)]);
    if (s.error) return fail(s.error.message + " (run _Memory/migration_push.sql)");
    const S = { ...PUSH_DEFAULTS, ...(s.data || {}) };
    return ok({ enabled: S.enabled !== false, quietFrom: hhmm(S.quiet_from), quietTo: hhmm(S.quiet_to), digestOn: S.digest_on !== false, digestTime: hhmm(S.digest_time), deadlineHeadsUp: S.deadline_on !== false, devices: d.count || 0 });
  },
});
tool("set_reminder_settings", {
  description: "Change quiet hours (nothing is sent between quiet_from and quiet_to), the morning digest (on/off and time) and the deadline heads-up (the evening before, 18:00). Only the fields you pass change.",
  inputSchema: z.object({ enabled: z.boolean().optional().describe("false pauses every reminder"), quiet_from: z.string().optional(), quiet_to: z.string().optional(), digest_on: z.boolean().optional(), digest_time: z.string().optional(), deadline_heads_up: z.boolean().optional() }),
  // deno-lint-ignore no-explicit-any
  handler: async (a: any) => {
    const p: Record<string, unknown> = { user_id: OWNER, updated_at: new Date().toISOString() };
    for (const k of ["quiet_from", "quiet_to", "digest_time"]) if (a[k] !== undefined) { if (!CC_TIME.test(a[k])) return fail(k + " must be HH:MM"); p[k] = a[k]; }
    if (a.enabled !== undefined) p.enabled = a.enabled; if (a.digest_on !== undefined) p.digest_on = a.digest_on; if (a.deadline_heads_up !== undefined) p.deadline_on = a.deadline_heads_up;
    const r = await db.from("push_settings").upsert(p, { onConflict: "user_id" }).select().single();
    if (r.error) return fail(r.error.message + " (run _Memory/migration_push.sql)");
    return ok({ ok: true, enabled: r.data.enabled, quietFrom: hhmm(r.data.quiet_from), quietTo: hhmm(r.data.quiet_to), digestOn: r.data.digest_on, digestTime: hhmm(r.data.digest_time), deadlineHeadsUp: r.data.deadline_on });
  },
});

// ---- dependencies ----
tool("add_dependency", {
  description: "Say that a task has to wait for another task: id waits for depends_on. The waiting task then shows as blocked until the other is done.",
  inputSchema: z.object({ id: ITEM_ID, depends_on: z.string() }),
  handler: async (a: { id: string; depends_on: string }) => {
    if (a.id === a.depends_on) return fail("a task cannot wait for itself");
    const f = await itemFind(a.id), g = await itemFind(a.depends_on);
    if (!f || !g) return fail("both ids must be existing items");
    if (f.table !== "actions" || g.table !== "actions") return fail("dependencies are between tasks, deadlines or blocks, not events");
    // no loops: walk what depends_on itself waits for
    const seen = new Set<string>(); let frontier = [a.depends_on];
    for (let i = 0; i < 20 && frontier.length; i++) { const r = await db.from("actions").select("id,dependencies").eq("user_id", OWNER).in("id", frontier); frontier = []; for (const x of r.data || []) for (const d of (x.dependencies || [])) { if (d.id === a.id) return fail("that would make a loop: " + g.row.title + " already waits for " + f.row.title); if (!seen.has(d.id)) { seen.add(d.id); frontier.push(d.id); } } }
    const deps = (f.row.dependencies || []).filter((d: { id: string }) => d.id !== a.depends_on).concat([{ id: a.depends_on, requiresDone: true }]);
    const up = await db.from("actions").update({ dependencies: deps }).eq("id", a.id).eq("user_id", OWNER); if (up.error) return fail(up.error.message);
    return ok({ ok: true, item: await itemOutFull("actions", a.id) });
  },
});
tool("remove_dependency", {
  description: "Undo add_dependency: the task no longer waits for the other.",
  inputSchema: z.object({ id: ITEM_ID, depends_on: z.string() }),
  handler: async (a: { id: string; depends_on: string }) => {
    const f = await itemFind(a.id); if (!f || f.table !== "actions") return fail("no task with that id");
    const up = await db.from("actions").update({ dependencies: (f.row.dependencies || []).filter((d: { id: string }) => d.id !== a.depends_on) }).eq("id", a.id).eq("user_id", OWNER); if (up.error) return fail(up.error.message);
    return ok({ ok: true, item: await itemOutFull("actions", a.id) });
  },
});

// ---- read views ----
tool("get_month", {
  description: "A month at a glance: for each day, the events, deadlines, blocks and open tasks on it (repeating items expanded). month is YYYY-MM (default this month, Berlin).",
  inputSchema: z.object({ month: z.string().regex(/^\d{4}-\d{2}$/).optional() }),
  handler: async (a: { month?: string }) => {
    const m = a.month || berlinToday().slice(0, 7), first = m + "-01", last = ccAdd(ccIso(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 1)), -1), L = await ccLoad();
    if (L.error) return fail(L.error);
    const occ = ccOccurrences(L.actions, L.events, first, last), days: Record<string, unknown>[] = [];
    for (let d = first; d <= last; d = ccAdd(d, 1)) { const on = occ.filter((o) => o.date === d); days.push({ date: d, weekday: WEEKDAY_ABBR[ccDow(d)], events: on.filter((o) => o.kind === "event" || o.kind === "block").map((o) => ({ id: o.id, title: o.title, kind: o.kind, start: o.timeOfDay })), deadlines: on.filter((o) => o.kind === "deadline").map((o) => ({ id: o.id, title: o.title, done: o.done })), openTasks: on.filter((o) => o.kind === "task" && !o.done).length, doneTasks: on.filter((o) => o.kind === "task" && o.done).length }); }
    return ok({ month: m, days });
  },
});
tool("get_horizon", {
  description: "Goals and projects over a stretch of months (default the next six): each goal with its progress, due date and open count; each project with its date span (first planned task to due date), progress and deadlines; plus every deadline in the range. Use it for roadmap questions.",
  inputSchema: z.object({ from: z.string().regex(CC_DAY).optional(), to: z.string().regex(CC_DAY).optional() }),
  handler: async (a: { from?: string; to?: string }) => {
    const today = berlinToday(), from = a.from || today.slice(0, 8) + "01", to = a.to || ccAdd(ccIso(Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1 + 6, 1)), -1);
    const [g, p, ac] = await Promise.all([owned("goals").order("position"), owned("projects").order("position"), owned("actions").is("archived_at", null)]);
    if (g.error) return fail(g.error.message);
    const acts = ac.data || [], goals = (g.data || []).filter((x) => !x.archived_at), projects = (p.data || []).filter((x) => !x.archived_at);
    const under = (pid: string) => acts.filter((x) => x.parent_type === "project" && x.parent_id === pid), pct = (list: { done: boolean }[]) => list.length ? Math.round(list.filter((x) => x.done).length / list.length * 100) : 0;
    return ok({
      from, to,
      goals: goals.map((gl) => { const ps = projects.filter((x) => x.goal_id === gl.id), all = acts.filter((x) => (x.parent_type === "goal" && x.parent_id === gl.id) || ps.some((q) => x.parent_type === "project" && x.parent_id === q.id)); return { id: gl.id, title: gl.title, area: gl.category, due: gl.ongoing ? null : gl.due, ongoing: !!gl.ongoing, progress: pct(all), open: all.filter((x) => !x.done).length, projects: ps.map((q) => q.id) }; }),
      projects: projects.map((q) => { const list = under(q.id), dates = list.map((x) => x.date).filter(Boolean).sort(); return { id: q.id, goalId: q.goal_id, title: q.title, done: !!q.done, start: dates[0] || null, due: q.due || null, progress: q.done ? 100 : pct(list), open: list.filter((x) => !x.done).length, inRange: (!q.due || q.due >= from) && (!dates[0] || dates[0] <= to) }; }),
      deadlines: ccOccurrences(acts, [], from, to).filter((o) => o.kind === "deadline").map((o) => ({ id: o.id, title: o.title, date: o.date, done: o.done, parentType: o.parentType, parentId: o.parentId })),
    });
  },
});

// ---- planning writes ----
const PLAN_STEP = z.discriminatedUnion("op", [
  z.object({ op: z.literal("create"), item: z.object({ kind: z.enum(ITEM_KINDS).optional(), dedupe_key: z.string().max(120).optional(), ...ITEM_FIELDS, title: z.string().min(1).max(300) }) }),
  z.object({ op: z.literal("reschedule"), id: z.string(), date: z.string().regex(CC_DAY), time: z.string().nullable().optional(), occurrence_date: z.string().regex(CC_DAY).optional() }),
  z.object({ op: z.literal("edit"), id: z.string(), changes: z.object({ status: z.enum(ITEM_STATUS).optional(), ...ITEM_FIELDS }) }),
]);
tool("apply_plan", {
  description: "Apply a whole plan in one call: a list of steps, each create (a new item), reschedule (move an item or one occurrence) or edit (change fields). Every step is checked first; if any step is invalid nothing is changed. If a step fails while applying, the steps already done are undone (created items archived, edited items put back). Pass dry_run: true to only check. Use it after plan_day / plan_week when the user accepts a proposal.",
  inputSchema: z.object({ steps: z.array(PLAN_STEP).min(1).max(60), dry_run: z.boolean().optional() }),
  // deno-lint-ignore no-explicit-any
  handler: async (a: { steps: any[]; dry_run?: boolean }) => {
    const problems: string[] = [], found: Record<string, { table: string; row: unknown }> = {};
    for (let i = 0; i < a.steps.length; i++) {
      const s = a.steps[i];
      if (s.op === "create") { const kind = s.item.kind || "task", chk = await itemRow({ ...s.item, location: undefined, kind }, kind === "event" ? "events" : "actions"); if (chk.error) problems.push("step " + (i + 1) + ": " + chk.error); continue; }
      const f = await itemFind(s.id); if (!f) { problems.push("step " + (i + 1) + ": no item " + s.id); continue; } found[s.id] = f;
      if (s.op === "reschedule") { if (s.time && !CC_TIME.test(s.time)) problems.push("step " + (i + 1) + ": time must be HH:MM"); if (s.occurrence_date && !ccDates(f.row, s.occurrence_date, s.occurrence_date).length) problems.push("step " + (i + 1) + ": the item does not fall on " + s.occurrence_date); }
      else { const chk = await itemRow({ ...s.changes, location: undefined }, f.table, f.row); if (chk.error) problems.push("step " + (i + 1) + ": " + chk.error); if (s.changes.status) { const sp = statusPatch(s.changes.status, f.row, f.table); if (typeof sp === "string") problems.push("step " + (i + 1) + ": " + sp); } }
    }
    if (problems.length) return fail("nothing was changed: " + problems.join("; "));
    if (a.dry_run) return ok({ ok: true, dryRun: true, steps: a.steps.length, note: "all steps are valid" });
    // deno-lint-ignore no-explicit-any
    const results: any[] = [], undo: (() => Promise<unknown>)[] = [];
    for (let i = 0; i < a.steps.length; i++) {
      const s = a.steps[i];
      // deno-lint-ignore no-explicit-any
      let r: any;
      if (s.op === "create") { r = await itemCreate(s.item); if (!r.error && r.created) { const t = r.item.kind === "event" ? "events" : "actions", id = r.item.id; undo.push(() => db.from(t).update({ archived_at: new Date().toISOString() }).eq("id", id).eq("user_id", OWNER)); } }
      else {
        // deno-lint-ignore no-explicit-any
        const f = found[s.id] as any, prev = { ...f.row };
        const res = s.op === "reschedule" ? await itemMove(s.id, s.date, s.time, s.occurrence_date) : itemResult(await itemEdit(s.id, s.changes));
        const body = JSON.parse(res.content[0].text); r = body.error ? { error: body.error } : body;
        if (!body.error) { undo.push(() => { const back: Record<string, unknown> = {}; for (const k of ["title", "notes_md", "category", "secondary_categories", "date", "time_of_day", "duration_minutes", "all_day", "recurrence", "recurrence_exceptions", "recurrence_done", "reminders", "muted", "linked_people_ids", "location_address", "location_lat", "location_lng", "archived_at", ...(f.table === "actions" ? ["kind", "priority", "estimate_min", "parent_type", "parent_id", "done", "someday", "dependencies", "is_milestone"] : [])]) back[k] = prev[k]; return db.from(f.table).update(back).eq("id", s.id).eq("user_id", OWNER); }); if (body.movedOneOccurrence) { const nid = body.item.id, t = f.table; undo.push(() => db.from(t).update({ archived_at: new Date().toISOString() }).eq("id", nid).eq("user_id", OWNER)); } }
      }
      if (r.error) { for (const u of undo.reverse()) await u(); return fail("step " + (i + 1) + " failed (" + r.error + "); the " + i + " step(s) before it were undone"); }
      results.push({ step: i + 1, op: s.op, item: r.item || r.series || null });
    }
    return ok({ ok: true, applied: results.length, results });
  },
});

// The Command Center's natural-language parser (command/core.js parseQuick), ported as-is.
// deno-lint-ignore no-explicit-any
function qaParse(text: string, today: string, areas: readonly string[]): any {
  const pad = (n: number) => (n < 10 ? "0" : "") + n;
  const DAYN: Record<string, number> = { sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, weds: 3, wednesday: 3, thu: 4, thur: 4, thurs: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6 };
  const MONN: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
  const nextDow = (d: number) => ccAdd(today, (d - ccDow(today) + 7) % 7);
  const nextDom = (dom: number) => { let d = today; for (let i = 0; i < 62; i++) { if (+d.slice(8, 10) === dom) return d; d = ccAdd(d, 1); } return today; };
  // deno-lint-ignore no-explicit-any
  const out: any = { title: "", kind: "task", date: null, time: null, dur: null, recurrence: null, priority: null, area: null, allDay: false }, used: string[] = [];
  let s = " " + String(text || "").replace(/\s+/g, " ").trim() + " ";
  const take = (re: RegExp, fn: (m: RegExpExecArray) => unknown) => { const m = re.exec(s); if (!m) return false; if (fn(m) === false) return false; s = s.slice(0, m.index) + " " + s.slice(m.index + m[0].length); used.push(m[0].trim()); return true; };
  take(/\s[pP]([0-3])(?=\s)/, (m) => { out.priority = "P" + m[1]; });
  take(/\s#([A-Za-z]+)(?=\s)/, (m) => { const a = areas.filter((x) => x.toLowerCase().indexOf(m[1].toLowerCase()) === 0)[0] || AREA_ALIASES[m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase()]; if (!a) return false; out.area = a; });
  const tm = (h0: string | number, mi0: string | number | undefined, ap?: string) => { let h = +h0; const mi = +(mi0 || 0); if (ap) { const x = ap.toLowerCase(); if (x === "pm" && h < 12) h += 12; if (x === "am" && h === 12) h = 0; } return h > 23 || mi > 59 ? null : pad(h) + ":" + pad(mi); };
  take(/\s(\d{1,2})[:.](\d{2})\s?(?:-|–|to)\s?(\d{1,2})[:.](\d{2})(?=\s)/i, (m) => { const a = tm(m[1], m[2]), b = tm(m[3], m[4]); if (!a || !b || b <= a) return false; out.time = a; out.dur = (ccMins(b) as number) - (ccMins(a) as number); });
  if (!out.time) take(/\s(?:at\s)?(\d{1,2})[:.](\d{2})\s?(am|pm)?(?=\s)/i, (m) => { const t = tm(m[1], m[2], m[3]); if (!t) return false; out.time = t; });
  if (!out.time) take(/\s(?:at\s)?(\d{1,2})\s?(am|pm)(?=\s)/i, (m) => { const t = tm(m[1], 0, m[2]); if (!t) return false; out.time = t; });
  take(/\sfor\s(\d+(?:[.,]\d+)?)\s?(h|hr|hrs|hours?|m|min|mins|minutes?)(?=\s)/i, (m) => { const n = parseFloat(m[1].replace(",", ".")); out.dur = Math.round(/^h/i.test(m[2]) ? n * 60 : n); });
  const days: number[] = [];
  take(/\severy\s((?:(?:sun|mon|tue|tues|wed|weds|thu|thur|thurs|fri|sat)[a-z]*(?:\s?,\s?|\s(?:and\s)?)?)+)(?=\s|$)/i, (m) => {
    m[1].toLowerCase().split(/[\s,]+/).forEach((w) => { if (DAYN[w] != null && days.indexOf(DAYN[w]) < 0) days.push(DAYN[w]); });
    if (!days.length) return false;
    out.recurrence = "FREQ=WEEKLY;BYDAY=" + days.slice().sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => CC_DOW[d]).join(",");
  });
  if (!out.recurrence) take(/\severy\s(\d+)\s(day|week|month|year)s?(?=\s)/i, (m) => { out.recurrence = "FREQ=" + ({ day: "DAILY", week: "WEEKLY", month: "MONTHLY", year: "YEARLY" } as Record<string, string>)[m[2].toLowerCase()] + ";INTERVAL=" + m[1]; });
  if (!out.recurrence) take(/\s(every\sday|daily|every\sweekday|weekdays|every\sweek|weekly|every\smonth|monthly|every\syear|yearly|annually)(?=\s)/i, (m) => { const w = m[1].toLowerCase(); out.recurrence = /weekday/.test(w) ? "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR" : /da/.test(w) ? "FREQ=DAILY" : /week/.test(w) ? "FREQ=WEEKLY" : /month/.test(w) ? "FREQ=MONTHLY" : "FREQ=YEARLY"; });
  take(/\s(\d{4})-(\d{2})-(\d{2})(?=\s)/, (m) => { out.date = m[1] + "-" + m[2] + "-" + m[3]; });
  if (!out.date) take(/\s(\d{1,2})\.(\d{1,2})\.(\d{4})?(?=\s)/, (m) => { const y = m[3] ? +m[3] : +today.slice(0, 4); let d = y + "-" + pad(+m[2]) + "-" + pad(+m[1]); if (+m[2] > 12 || +m[1] > 31) return false; if (!m[3] && d < today) d = (y + 1) + d.slice(4); out.date = d; });
  if (!out.date) take(/\s(?:on\s)?(\d{1,2})(?:st|nd|rd|th)?\s(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*(?=\s)/i, (m) => { const y = +today.slice(0, 4); let d = y + "-" + pad(MONN[m[2].toLowerCase()]) + "-" + pad(+m[1]); if (d < today) d = (y + 1) + d.slice(4); out.date = d; });
  if (!out.date) take(/\s(today|tonight|tomorrow|next week)(?=\s)/i, (m) => { const w = m[1].toLowerCase(); out.date = w === "tomorrow" ? ccAdd(today, 1) : w === "next week" ? ccAdd(ccMonday(today), 7) : today; });
  if (!out.date) take(/\s(?:on\s|next\s)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues?|weds?|thu(?:rs?)?|fri|sat)(?=\s)/i, (m) => { out.date = nextDow(DAYN[m[1].toLowerCase()]); });
  if (!out.date) take(/\s(?:on\sthe\s|on\s)?(\d{1,2})(st|nd|rd|th)(?=\s)/i, (m) => { if (+m[1] < 1 || +m[1] > 31) return false; out.date = nextDom(+m[1]); if (/FREQ=MONTHLY/.test(out.recurrence || "")) out.recurrence += ";BYMONTHDAY=" + +m[1]; });
  if (out.recurrence && !out.date) { if (days.length) { for (let i = 0; i < 7; i++) { const d = ccAdd(today, i); if (days.indexOf(ccDow(d)) >= 0) { out.date = d; break; } } } else out.date = today; }
  const low = s.toLowerCase();
  if (take(/\s(deadline|due)(?=\s)/i, () => {})) out.kind = "deadline";
  else if (/\b(gym|workout|deep work|focus time|block)\b/.test(low)) out.kind = "block";
  else if (/\b(meeting|meet|dinner|lunch|breakfast|brunch|coffee|appointment|dentist|doctor|flight|train|birthday|party|concert|wedding|visit)\b/.test(low) && (out.time || out.date)) out.kind = "event";
  out.title = s.replace(/\s+/g, " ").replace(/\s(at|on|by)\s*$/i, "").trim();
  if (out.title) out.title = out.title.charAt(0).toUpperCase() + out.title.slice(1);
  out.understood = used;
  return out;
}
/* V2.9.9 (DECISIONS "add files the task where asked"): read where a spoken or typed line files its task before the date
   and time are read: "in the X project" / "under X" / "for X" (a project; the phrase leaves the title), a pillar, "waiting
   on X" and priority words (PPMatch.phrases), then the date, time and repeat (qaParse). An asked-for project that does not
   exist leaves the task without a project and says so. */
// deno-lint-ignore no-explicit-any
async function addRead(text: string): Promise<{ ph: any; p: any }> {
  const pr = await db.from("projects").select("id,title,pillar").eq("user_id", OWNER).is("archived_at", null).limit(1000);
  const ph = PPMatch.phrases(text, pr.data || []);
  const p = qaParse(ph.text, berlinToday(), CATEGORIES);
  p.understood = (ph.understood || []).concat(p.understood || []);
  return { ph, p };
}
// after the item is made: its pillar and "waiting on" (the item tools take them as edits)
// deno-lint-ignore no-explicit-any
async function addFinish(item: any, ph: any): Promise<string[]> {
  const notes: string[] = []; if (!item || !item.id) return notes;
  const table = item.kind === "event" ? "events" : "actions";
  if (ph.pillar) { const u = await db.from(table).update({ pillar: ph.pillar }).eq("id", item.id).eq("user_id", OWNER); if (u.error) notes.push("the pillar was not saved: " + u.error.message); }
  if (ph.waitingOn && table === "actions") { const w = await itemEdit(item.id, { waiting_on: ph.waitingOn }); if (w.error) notes.push("waiting was not saved: " + w.error); }
  return notes;
}
tool("quick_add", {
  description: "Add an item from one line of text, the way the Command Center's quick add reads it: 'call the landlord Wed 10:00', 'gym every Mon Wed Fri 19:00', 'pay rent 1st monthly', 'dinner with Noor tomorrow 19:30-21:30', 'insurance form due 13 Nov p1 #finance'. Pass dry_run: true to see how it was understood without saving. You can override what was parsed with kind/area/priority.",
  inputSchema: z.object({ text: z.string().min(2).max(300), dry_run: z.boolean().optional(), kind: z.enum(ITEM_KINDS).optional(), area: z.enum(AREA_INPUT).optional().describe(AREA_GUIDE), priority: z.enum(PRIORITIES).optional() }),
  handler: async (a: { text: string; dry_run?: boolean; kind?: string; area?: string; priority?: string }) => {
    const { ph, p } = await addRead(a.text);
    if (!p.title) return fail("nothing left for a title after reading the date and time; add a few words");
    const kind = a.kind || p.kind;
    const draft = { kind, title: p.title, date: p.date, start: p.time, duration_min: p.dur, recurrence: p.recurrence, priority: a.priority || ph.priority || p.priority || undefined, area: a.area || p.area || undefined, project_id: ph.project && kind !== "event" ? ph.project.id : undefined, source: "claude" };
    const filed = { project: ph.project ? { id: ph.project.id, title: ph.project.title } : null, project_asked: ph.projectAsked || null, pillar: ph.pillar || null, waiting_on: ph.waitingOn || null };
    const missing = ph.projectAsked && !ph.project ? "no project called \"" + ph.projectAsked + "\" was found, so the task has no project" : null;
    if (a.dry_run) return ok({ dryRun: true, understood: p.understood, item: draft, filed, note: missing || undefined });
    // deno-lint-ignore no-explicit-any
    const clean: any = {}; for (const [k, v] of Object.entries(draft)) if (v !== null && v !== undefined) clean[k] = v;
    if (clean.kind === "event") delete clean.priority;
    const r = await itemCreate(clean); if (r.error) return fail(r.error);
    const notes = await addFinish(r.item, ph); if (missing) notes.unshift(missing);
    return ok({ ok: true, created: r.created, alreadyExisted: !r.created, item: r.item, filed, note: notes.length ? notes.join("; ") : undefined });
  },
});

// ---- goals and projects ----
async function archiveRow(table: string, id: string, archived: boolean, label: string) {
  const r = await db.from(table).update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", id).eq("user_id", OWNER).select().maybeSingle();
  if (r.error) return fail(r.error.message + (/archived_at/.test(r.error.message) ? " (run _Memory/migration_connector_v2.sql)" : ""));
  if (!r.data) return fail("no " + label + " with that id");
  return ok({ ok: true, archived, [label]: r.data });
}
tool("archive_goal", {
  description: "Hide a goal (and leave its projects and tasks as they are). Nothing is deleted; pass archived: false to bring it back.",
  inputSchema: z.object({ id: z.string(), archived: z.boolean().optional() }),
  handler: (a: { id: string; archived?: boolean }) => archiveRow("goals", a.id, a.archived !== false, "goal"),
});
tool("archive_project", {
  description: "Hide a project (its tasks stay). Nothing is deleted; pass archived: false to bring it back.",
  inputSchema: z.object({ id: z.string(), archived: z.boolean().optional() }),
  handler: (a: { id: string; archived?: boolean }) => archiveRow("projects", a.id, a.archived !== false, "project"),
});
tool("link_item", {
  description: "Attach a task, deadline or block to a goal or a project (pass one), or detach it with both null. Shows in the Strategy view's goal trees.",
  inputSchema: z.object({ id: ITEM_ID, goal_id: z.string().nullable().optional(), project_id: z.string().nullable().optional() }),
  handler: async (a: { id: string; goal_id?: string | null; project_id?: string | null }) => {
    if (a.goal_id === undefined && a.project_id === undefined) return fail("pass goal_id or project_id (or both null to detach)");
    return itemResult(await itemEdit(a.id, { goal_id: a.goal_id === undefined ? (a.project_id === null ? null : undefined) : a.goal_id, project_id: a.project_id === undefined ? (a.goal_id === null ? null : undefined) : a.project_id }));
  },
});

// ---- planner settings: work hours, gym days, time zone ----
tool("get_planner_settings", {
  description: "The work block (days and hours, counted as booked in free-time views), the base gym days and the time zone.",
  inputSchema: z.object({}),
  handler: async () => { const s = await plannerSettings(); return ok(s); },
});
tool("set_planner_settings", {
  description: "Change \"My week\": work days, work start and end (the work block, counted as work hours and taken out of free hours), the sleep window, and from when the work block counts (work_since; empty = the start of the ongoing work chapter). Also the base gym days and the time zone. Days are numbers: 1 Monday … 7 Sunday. Life map line colours: lane_colours { places: \"teal\", trips: \"teal\", friends: \"light blue\" } (a colour name or #hex; a row's main line by its row: places, study, people, health, money, spirit; a sub-line by its name or key: trips, daily trips, courses, work projects, personal projects, family, friends, relationships, training, sleep, experiences, loans, net worth), checked for contrast in light and dark mode and moved to the nearest passing shade if needed; reset_lane_colours: true for all lanes, or a list of lanes, goes back to the pillar colours. V2.9.2: row_tints { people: \"light blue\" } sets the very light band behind a Life timeline row (rows places, study, people, health, spirit, money); reset_row_tints true or a list goes back to the pillar tints. The Life map updates by itself. Only the fields you pass change. Only store what the owner said.",
  inputSchema: z.object({ lane_colours: z.record(z.string(), z.string().max(40)).optional(), reset_lane_colours: z.union([z.boolean(), z.array(z.string())]).optional(), row_tints: z.record(z.string(), z.string().max(40)).optional(), reset_row_tints: z.union([z.boolean(), z.array(z.string())]).optional(), work_days: z.array(z.number().int().min(1).max(7)).max(7).optional(), work_start: z.string().optional(), work_end: z.string().optional(), sleep_start: z.string().optional(), sleep_end: z.string().optional(), work_since: DAY.nullable().optional(), gym_days: z.array(z.number().int().min(1).max(7)).max(7).optional(), timezone: z.string().max(60).optional() }),
  // deno-lint-ignore no-explicit-any
  handler: async (a: any) => {
    const p: Record<string, unknown> = { user_id: OWNER, updated_at: new Date().toISOString() };
    for (const k of ["work_start", "work_end", "sleep_start", "sleep_end"]) if (a[k] !== undefined) { if (!CC_TIME.test(a[k])) return fail(k + " must be HH:MM"); p[k] = a[k]; }
    // hours the owner gives are "set": from then on the work block counts and free hours use them
    if (a.work_start !== undefined || a.work_end !== undefined || a.work_days !== undefined) p.work_source = "set";
    if (a.sleep_start !== undefined || a.sleep_end !== undefined) p.sleep_source = "set";
    if (a.work_since !== undefined) p.work_since = a.work_since;
    if (a.work_start && a.work_end && a.work_end <= a.work_start) return fail("work_end must be after work_start");
    if (a.work_days) p.work_days = Array.from(new Set(a.work_days)).sort(); if (a.gym_days) p.gym_days = Array.from(new Set(a.gym_days)).sort();
    if (a.timezone) { try { new Intl.DateTimeFormat("en", { timeZone: a.timezone }); } catch { return fail("unknown time zone; use a name like Europe/Berlin"); } p.timezone = a.timezone; }
    // Life map lane colours (last edits): stored per lane as { input, light, dark }, each theme checked at 4.5:1
    let laneNote: any = undefined;
    if (a.lane_colours !== undefined || a.reset_lane_colours !== undefined) {
      const T = PPTime, cur = ((await db.from("planner_settings").select("life_lane_colours").eq("user_id", OWNER).maybeSingle()).data || {}) as any;
      const next: Record<string, any> = { ...(cur.life_lane_colours || {}) }, changed: any[] = [];
      if (a.reset_lane_colours === true) for (const k of Object.keys(next)) delete next[k];
      else if (Array.isArray(a.reset_lane_colours)) for (const x of a.reset_lane_colours) { const k = T.LANE_ALIAS[String(x).toLowerCase()]; if (!k) return fail("unknown lane \"" + x + "\"; lanes: " + T.LANES.join(", ")); delete next[k]; }
      for (const [lane, colour] of Object.entries(a.lane_colours || {})) {
        const k = T.LANE_ALIAS[String(lane).toLowerCase()]; if (!k) return fail("unknown lane \"" + lane + "\"; lanes: " + T.LANES.join(", "));
        const c = T.laneColour(colour); if (c.error) return fail(c.error);
        next[k] = { input: c.input, light: c.light, dark: c.dark }; changed.push({ lane: k, ...c });
      }
      p.life_lane_colours = next;
      laneNote = { lanes: next, changed: changed.map((c) => ({ lane: c.lane, asked: c.input, light: c.light, dark: c.dark, adjusted: c.adjusted.length ? "moved to the nearest shade that passes 4.5:1 in " + c.adjusted.join(" and ") + " mode" : null })), reset: a.reset_lane_colours || undefined };
    }
    // V2.9.2: row tints, stored per row as { input, hex }
    let tintNote: any = undefined;
    if (a.row_tints !== undefined || a.reset_row_tints !== undefined) {
      const T = PPTime, cur = ((await db.from("planner_settings").select("life_row_tints").eq("user_id", OWNER).maybeSingle()).data || {}) as any;
      const next: Record<string, any> = { ...(cur.life_row_tints || {}) };
      if (a.reset_row_tints === true) for (const k of Object.keys(next)) delete next[k];
      else if (Array.isArray(a.reset_row_tints)) for (const x of a.reset_row_tints) { const k = T.ROW_ALIAS[String(x).toLowerCase()]; if (!k) return fail("unknown row \"" + x + "\"; rows: " + T.ROWS.join(", ")); delete next[k]; }
      for (const [row, colour] of Object.entries(a.row_tints || {})) {
        const k = T.ROW_ALIAS[String(row).toLowerCase()]; if (!k) return fail("unknown row \"" + row + "\"; rows: " + T.ROWS.join(", "));
        const cv = colourIn(colour); if (cv && typeof cv === "object") return fail(cv.error); if (cv === null) { delete next[k]; continue; }
        next[k] = { input: String(colour).trim(), hex: cv };
      }
      p.life_row_tints = next; tintNote = { rows: next, reset: a.reset_row_tints || undefined };
    }
    const r = await db.from("planner_settings").upsert(p, { onConflict: "user_id" });
    if (r.error) return fail(r.error.message + (/life_row_tints/.test(r.error.message) ? COLOUR_HINT : " (run _Memory/migration_connector_v2.sql)"));
    const st = await db.from("planner_settings").select("work_source,sleep_start,sleep_end,sleep_source,work_since").eq("user_id", OWNER).maybeSingle();
    return ok({ ok: true, ...(laneNote ? { laneColours: laneNote } : {}), ...(tintNote ? { rowTints: tintNote } : {}), ...(await plannerSettings()), myWeek: st.data ? { workHoursCounted: st.data.work_source === "set", sleepStart: st.data.sleep_start ? String(st.data.sleep_start).slice(0, 5) : null, sleepEnd: st.data.sleep_end ? String(st.data.sleep_end).slice(0, 5) : null, sleepSource: st.data.sleep_source || null, workSince: st.data.work_since || null } : null });
  },
});

// ============================ KNOWLEDGE: TOPICS ============================
tool("list_topics", {
  description: "Every Knowledge topic with its zone and how many items it holds (only zones Claude may read are counted).",
  inputSchema: z.object({}),
  handler: async () => {
    const allowed = await knAllowed();
    const [t, it] = await Promise.all([db.from("knowledge_topics").select("id,zone,name").eq("user_id", OWNER), knItems("topic_id,zone,provider,privacy").eq("user_id", OWNER).is("archived_at", null)]);
    if (t.error) return fail(t.error.message + KN_HINT);
    const n: Record<string, number> = {}; for (const x of it.data || []) if (x.topic_id && knCan(x, allowed)) n[x.topic_id] = (n[x.topic_id] || 0) + 1;
    return ok({ topics: (t.data || []).filter((x) => allowed.includes(x.zone) || n[x.id]).map((x) => ({ id: x.id, zone: x.zone, name: x.name, items: n[x.id] || 0 })).sort((a, b) => b.items - a.items) });
  },
});
async function topicMove(fromNames: string[], into: string) {
  const allowed = await knAllowed();
  const t = await db.from("knowledge_topics").select("id,zone,name").eq("user_id", OWNER).in("name", fromNames);
  if (t.error) return fail(t.error.message + KN_HINT);
  const rows = (t.data || []).filter((x) => allowed.includes(x.zone)); if (!rows.length) return fail("no topic called " + fromNames.join(" / ") + " in zones Claude may read");
  let moved = 0;
  for (const tp of rows) {
    if (tp.name === into) continue;
    const target = await knTopicId(tp.zone, into);
    const up = await db.from("knowledge_items").update({ topic_id: target, updated_at: new Date().toISOString() }).eq("user_id", OWNER).eq("topic_id", tp.id).select("id");
    if (up.error) return fail(up.error.message); moved += (up.data || []).length;
    for (const it of up.data || []) await knTrace("cluster", it.id, null, into);
  }
  return ok({ ok: true, into, itemsMoved: moved, note: "The old topic names stay as empty labels and do not show on the page." });
}
tool("rename_topic", {
  description: "Rename a Knowledge topic everywhere it is used. If a topic with the new name already exists the two merge.",
  inputSchema: z.object({ name: z.string().min(1).max(60), new_name: z.string().min(2).max(60) }),
  handler: (a: { name: string; new_name: string }) => topicMove([a.name], a.new_name.trim()),
});
tool("merge_topics", {
  description: "Merge several Knowledge topics into one: every item in the listed topics moves to `into` (created if needed).",
  inputSchema: z.object({ topics: z.array(z.string().min(1).max(60)).min(1).max(20), into: z.string().min(2).max(60) }),
  handler: (a: { topics: string[]; into: string }) => topicMove(a.topics, a.into.trim()),
});

// ============================ COMMUNICATION ==================================
// WhatsApp has no way in for a personal account, so Claude on the owner's desktop reads the WhatsApp app
// (computer use) and saves chats here. iCloud Mail is synced by the comm-mail function. Rows live in
// comm_accounts / comm_messages (see _Memory/migration_communication.sql).
const COMM_HINT = " (run _Memory/migration_communication.sql in the Supabase SQL editor first)";
async function commWaAccount(): Promise<{ id?: string; access?: boolean; error?: string }> {
  const f = await db.from("comm_accounts").select("id,claude_access").eq("user_id", OWNER).eq("provider", "whatsapp").is("archived_at", null).maybeSingle();
  if (f.error) return { error: f.error.message + COMM_HINT };
  if (f.data) return { id: f.data.id, access: f.data.claude_access };
  const i = await db.from("comm_accounts").insert({ user_id: OWNER, provider: "whatsapp", address: "WhatsApp", label: "WhatsApp, saved by Claude on your desktop" }).select("id,claude_access").single();
  if (i.error) return { error: i.error.message + COMM_HINT };
  return { id: i.data.id, access: i.data.claude_access };
}
// 'YYYY-MM-DD HH:MM' in Berlin, or an ISO time with an offset
function commWhen(at: string): string | null {
  const t = String(at || "").trim();
  if (/([zZ]|[+-]\d\d:?\d\d)$/.test(t)) { const d = new Date(t); return isNaN(+d) ? null : d.toISOString(); }
  const m = t.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})/); if (!m) return null;
  const guess = new Date(m[1] + "T" + m[2].padStart(2, "0") + ":" + m[3] + ":00Z");
  const wall = new Date(guess.toLocaleString("sv-SE", { timeZone: "Europe/Berlin" }).replace(" ", "T") + "Z");
  return new Date(guess.getTime() - (wall.getTime() - guess.getTime())).toISOString();
}
// ---- iCloud Mail, read-only, for Claude on demand: the comm-mail function holds the password and talks IMAP.
// Every call is noted in the activity log ("Searched mail: …"), never with contents.
async function mailCall(route: string, body: Record<string, unknown>, note: string) {
  const r = await fetch(SUPABASE_URL + "/functions/v1/comm-mail" + route, { method: "POST", headers: { "Content-Type": "application/json", "x-internal-key": SERVICE_KEY }, body: JSON.stringify(body) });
  // deno-lint-ignore no-explicit-any
  const j: any = await r.json().catch(() => ({ error: "the mail service answered " + r.status }));
  await db.from("activity_log").insert({ user_id: OWNER, actor: actorStore.getStore() === dbVoice ? "voice" : "claude", table_name: "mail", row_id: crypto.randomUUID(), op: "read", after: { text: note } });
  return j.error ? fail(j.error) : spOk(j);
}
tool("mail_search", {
  description: "Search the owner's iCloud Mail (read-only; Inbox, Sent and Archive unless folder is given). Returns per hit: uid, folder, date, from, to, subject, a 200-character snippet and attachment names. Then mail_get to read one.",
  inputSchema: z.object({
    query: z.string().max(200).optional().describe("words in the subject, sender or body"),
    from: z.string().max(200).optional(), to: z.string().max(200).optional(), folder: z.string().max(200).optional().describe("from mail_folders"),
    since: DAY.optional(), before: DAY.optional(), has_attachment: z.boolean().optional(), limit: z.number().int().min(1).max(25).optional().describe("default 10"),
  }),
  handler: (a: Record<string, unknown>) => mailCall("/search", a, "Searched mail: " + String(a.query || a.from || a.to || "recent").slice(0, 80)),
});
tool("mail_get", {
  description: "Open one email (read-only): headers, the full body as plain text (HTML stripped) and the attachment list with index, name, type and size.",
  inputSchema: z.object({ uid: z.number().int().positive(), folder: z.string().max(200).describe("as returned by mail_search") }),
  handler: (a: { uid: number; folder: string }) => mailCall("/message", a, "Opened an email in " + a.folder),
});
tool("mail_attachment", {
  description: "Read one attachment as text (read-only): PDF text, docx, xlsx, pptx, csv and txt. Images and scanned PDFs return their details and a note. Capped at about 50,000 characters, and says when it was cut.",
  inputSchema: z.object({ uid: z.number().int().positive(), folder: z.string().max(200), index: z.number().int().min(0).describe("from mail_get") }),
  handler: (a: { uid: number; folder: string; index: number }) => mailCall("/attachment", a, "Read a mail attachment"),
});
tool("mail_folders", {
  description: "The owner's iCloud Mail folders with message and unread counts (read-only).",
  inputSchema: z.object({}),
  handler: () => mailCall("/folders", {}, "Listed mail folders"),
});
async function commHash(x: string) { const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(x)); return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 40); }

tool("get_whatsapp_sync_state", {
  description: "Before saving WhatsApp chats: what is already saved, per chat (name, newest saved message time, count), and when WhatsApp was last saved. Read only the messages newer than these times.",
  inputSchema: z.object({}),
  handler: async () => {
    const a = await commWaAccount(); if (a.error) return fail(a.error);
    const r = await db.from("comm_messages").select("thread_title,sent_at").eq("account_id", a.id!).is("archived_at", null).order("sent_at", { ascending: false }).limit(5000);
    if (r.error) return fail(r.error.message);
    const by: Record<string, { chat: string; newest: string; messages: number }> = {};
    for (const m of r.data || []) { const k = m.thread_title; if (!by[k]) by[k] = { chat: k, newest: m.sent_at, messages: 0 }; by[k].messages++; if (m.sent_at > by[k].newest) by[k].newest = m.sent_at; }
    const acc = await db.from("comm_accounts").select("last_sync_at").eq("id", a.id!).maybeSingle();
    return ok({ lastSaved: acc.data?.last_sync_at || null, chats: Object.values(by).sort((p, q) => q.newest.localeCompare(p.newest)), timezone: "Europe/Berlin" });
  },
});

tool("save_whatsapp_chat", {
  description: "Save messages from one WhatsApp chat that you read in the WhatsApp app on the owner's computer. Send the chat's name and its messages in order, each with who sent it, the text, when (as shown in WhatsApp, 'YYYY-MM-DD HH:MM' Berlin time) and whether the owner sent it. Saving the same message again changes nothing. Never send, reply, delete or open media in WhatsApp while doing this.",
  inputSchema: z.object({
    chat: z.string().min(1).max(120).describe("the chat's name as WhatsApp shows it"),
    isGroup: z.boolean().optional(),
    messages: z.array(z.object({
      from: z.string().max(120).describe("sender's name as shown; for the owner's own messages anything, with outgoing true"),
      text: z.string().max(4000).describe("the message text; for media write e.g. '[photo]' or '[voice message, 0:42]'"),
      at: z.string().describe("'YYYY-MM-DD HH:MM' in Berlin time, or ISO with offset"),
      outgoing: z.boolean().optional(),
    })).min(1).max(300),
  }),
  handler: async (a: { chat: string; isGroup?: boolean; messages: { from: string; text: string; at: string; outgoing?: boolean }[] }) => {
    const acc = await commWaAccount(); if (acc.error) return fail(acc.error);
    const chat = a.chat.trim(), key = "wa:" + chat.toLowerCase(), bad: number[] = [];
    const rows = [];
    for (let i = 0; i < a.messages.length; i++) {
      const m = a.messages[i], when = commWhen(m.at); if (!when) { bad.push(i); continue; }
      const text = String(m.text || "").trim(), from = m.outgoing ? "You" : String(m.from || "").trim() || chat;
      rows.push({ user_id: OWNER, account_id: acc.id, provider: "whatsapp", external_id: await commHash([key, when.slice(0, 16), m.outgoing ? "me" : from.toLowerCase(), text].join("|")),
        thread_key: key, thread_title: chat, folder: a.isGroup ? "group" : "chat", direction: m.outgoing ? "out" : "in", from_name: from, from_addr: "",
        subject: "", preview: text.replace(/\s+/g, " ").slice(0, 280), body: text, sent_at: when, unread: false });
    }
    if (!rows.length) return fail("none of the times could be read; use 'YYYY-MM-DD HH:MM'");
    const up = await db.from("comm_messages").upsert(rows, { onConflict: "user_id,provider,external_id", ignoreDuplicates: true }).select("id");
    if (up.error) return fail(up.error.message + COMM_HINT);
    await db.from("comm_accounts").update({ last_sync_at: new Date().toISOString(), status: "ok" }).eq("id", acc.id!);
    return ok({ ok: true, chat, saved: (up.data || []).length, alreadySaved: rows.length - (up.data || []).length, unreadableTimes: bad.length ? bad : undefined });
  },
});

tool("get_communication_status", {
  description: "Which message sources are connected on the Communication page (iCloud Mail, WhatsApp): status, last sync, any error, how many messages and how many unread, and whether Claude may read them.",
  inputSchema: z.object({}),
  handler: async () => {
    const a = await db.from("comm_accounts").select("id,provider,address,label,status,last_error,last_sync_at,last_ok_at,last_ok_via,last_failed_at,claude_access").eq("user_id", OWNER).is("archived_at", null);
    if (a.error) return fail(a.error.message + COMM_HINT);
    const out = [];
    for (const x of a.data || []) {
      const [n, u] = await Promise.all([
        db.from("comm_messages").select("id", { count: "exact", head: true }).eq("account_id", x.id).is("archived_at", null),
        db.from("comm_messages").select("id", { count: "exact", head: true }).eq("account_id", x.id).is("archived_at", null).eq("unread", true),
      ]);
      const failing = PPHomeBrief.mailFailing(x);
      out.push({ source: x.provider === "icloud" ? "iCloud Mail" : "WhatsApp", address: x.provider === "icloud" ? x.address : undefined, status: failing ? x.status : "ok", lastSync: x.last_sync_at, lastRead: x.last_ok_at || undefined, lastReadBy: x.last_ok_via || undefined, failedAt: failing ? x.last_failed_at || undefined : undefined, error: failing ? x.last_error || undefined : undefined, messages: n.count || 0, unread: u.count || 0, claudeMayRead: x.claude_access });
    }
    return ok({ sources: out, note: out.length ? undefined : "Nothing connected yet. iCloud Mail is connected on the Communication page; WhatsApp is saved by Claude on the desktop with save_whatsapp_chat." });
  },
});

// ============================ ACROSS THE CONNECTOR ============================
const RECORD_TYPES = { action: "actions", event: "events", note: "journal", goal: "goals", project: "projects", person: "people", place: "points_of_interest", knowledge_item: "knowledge_items", memory: "agent_memory", person_link: "person_links" } as const;
async function setArchived(type: keyof typeof RECORD_TYPES, id: string, archived: boolean) {
  const table = RECORD_TYPES[type];
  const r = await db.from(table).update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", id).eq("user_id", OWNER).select().maybeSingle();
  if (r.error) return fail(r.error.message + (/archived_at/.test(r.error.message) ? " (run _Memory/migration_connector_v2.sql)" : ""));
  if (!r.data) return fail("no " + type + " with that id");
  return ok({ ok: true, type, archived, record: r.data });
}
tool("archive_record", {
  description: "Hide any record by type and id: action, event, note, goal, project, person, place, knowledge_item, memory, person_link. Nothing is ever deleted; restore_record brings it back. (archive_item, archive_goal and set_relationship do the same for their own kinds.)",
  inputSchema: z.object({ type: z.enum(Object.keys(RECORD_TYPES) as [keyof typeof RECORD_TYPES]), id: z.string() }),
  handler: (a: { type: keyof typeof RECORD_TYPES; id: string }) => setArchived(a.type, a.id, true),
});
tool("restore_record", {
  description: "Bring back a record hidden with archive_record (or any archive tool), by type and id.",
  inputSchema: z.object({ type: z.enum(Object.keys(RECORD_TYPES) as [keyof typeof RECORD_TYPES]), id: z.string() }),
  handler: (a: { type: keyof typeof RECORD_TYPES; id: string }) => setArchived(a.type, a.id, false),
});
tool("search_everything", {
  description: "One search across tasks and events, notes, people, goals and projects, Knowledge items (zones Claude may read) and agent memory. Returns type, id, title and a snippet for each hit; then use the type's own get/list tool for detail.",
  inputSchema: z.object({ query: z.string().min(2).max(200), limit: z.number().int().min(1).max(100).optional() }),
  handler: async (a: { query: string; limit?: number }) => {
    const q = a.query.replace(/[%_\\,()]/g, " ").trim(), like = "%" + q + "%", lim = a.limit || 40, allowed = await knAllowed();
    const snip = (t: string) => { const s = String(t || "").replace(/\s+/g, " "), i = s.toLowerCase().indexOf(q.toLowerCase()); const from = Math.max(0, i - 60); return i < 0 ? s.slice(0, 160) : (from ? "…" : "") + s.slice(from, from + 200); };
    const [ac, ev, no, pe, go, pr, kn, me] = await Promise.all([
      owned("actions").is("archived_at", null).or("title.ilike." + like + ",notes_md.ilike." + like).limit(lim),
      owned("events").is("archived_at", null).or("title.ilike." + like + ",notes_md.ilike." + like).limit(lim),
      owned("journal").is("archived_at", null).or("title.ilike." + like + ",text.ilike." + like).limit(lim),
      owned("people").is("archived_at", null).or("name.ilike." + like + ",notes.ilike." + like + ",social_group.ilike." + like).limit(lim),
      owned("goals").or("title.ilike." + like + ",notes_md.ilike." + like).limit(lim),
      owned("projects").or("title.ilike." + like + ",notes_md.ilike." + like).limit(lim),
      owned("knowledge_items").or(KN_VISIBLE).is("archived_at", null).or("title.ilike." + like + ",summary.ilike." + like + ",why.ilike." + like).limit(lim),
      owned("agent_memory").is("archived_at", null).or("title.ilike." + like + ",body_md.ilike." + like).limit(lim),
    ]);
    // deno-lint-ignore no-explicit-any
    const hits: any[] = [];
    for (const r of ac.data || []) hits.push({ type: ccKind(r, "actions"), id: r.id, title: r.title, date: r.date, snippet: snip(r.notes_md || r.title) });
    for (const r of ev.data || []) hits.push({ type: "event", id: r.id, title: r.title, date: r.date, snippet: snip(r.notes_md || r.title) });
    for (const r of no.data || []) hits.push({ type: "note", id: r.id, title: r.title || String(r.text || "").slice(0, 60), date: r.date, snippet: snip(r.text) });
    for (const r of pe.data || []) hits.push({ type: "person", id: r.id, title: r.name, snippet: snip(r.notes || r.social_group || r.name) });
    for (const r of go.data || []) if (!r.archived_at) hits.push({ type: "goal", id: r.id, title: r.title, snippet: snip(r.notes_md || r.title) });
    for (const r of pr.data || []) if (!r.archived_at) hits.push({ type: "project", id: r.id, title: r.title, snippet: snip(r.notes_md || r.title) });
    for (const r of kn.data || []) if (knCan(r, allowed)) hits.push({ type: "knowledge_item", id: r.id, title: r.title, snippet: snip(r.summary || r.why || r.title), zone: r.zone, webUrl: r.web_url || undefined });
    for (const r of me.data || []) hits.push({ type: "memory", id: r.id, title: r.title, snippet: snip(r.body_md) });
    return ok({ query: a.query, total: hits.length, hits: hits.slice(0, lim * 2) });
  },
});
tool("connector_info", {
  description: "Which version of this connector is live: the deployed commit, when it was deployed, when this instance started, and every tool it serves. Use it to check that a new tool is available.",
  inputSchema: z.object({}),
  handler: () => ok({ version: CONNECTOR_VERSION, commit: BUILD_COMMIT.startsWith("__") ? "not stamped (deployed by hand from the dashboard)" : BUILD_COMMIT, deployedAt: BUILD_TIME.startsWith("__") ? null : BUILD_TIME, instanceStartedAt: BOOTED_AT, toolCount: OWNER_TOOLS.length, tools: OWNER_TOOLS.slice().sort(), merged: MERGED_SUMMARY, mergedNote: Object.keys(MERGED_ROUTES).length + " older tools are served through the merged tools above (old name → new tool and kind: docs/CONNECTOR.md)", voice: { endpoint: "/mcp-voice", tools: VOICE_TOOLS }, timezone: "Europe/Berlin" }),
}, "both");
// ==== V2-END ====

// ==== OD-BEGIN ====
// ============================ KNOWLEDGE: ONEDRIVE SOURCES ============================
// These call the knowledge-onedrive function, which holds the OneDrive sign-in. Read-only: nothing here can
// write, move, rename or delete anything in OneDrive. File contents reach the connector only through read_scans,
// and only for files in folders set to "Index" (their text is already Claude's to read).
async function odCall(route: string, body: Record<string, unknown> = {}) {
  const r = await fetch(SUPABASE_URL + "/functions/v1/knowledge-onedrive" + route, { method: "POST", headers: { "Content-Type": "application/json", "x-internal-key": SERVICE_KEY }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: "knowledge-onedrive returned " + r.status }));
  if (r.status === 404 && !j.error) return fail("the knowledge-onedrive function is not deployed yet");
  if (j.error === "reconnect") return fail("OneDrive needs to be reconnected: the owner presses Reconnect OneDrive on the Knowledge page");
  return j.error ? fail(j.error) : ok(j);
}
const OD_PRIVACY = z.enum(["index", "links", "private"]).describe("index: text is read for search and summaries; links: only name, path, dates and link, content never read; private: visible to the owner only, never returned to Claude");
tool("list_knowledge_sources", {
  description: "The OneDrive folders mapped into Knowledge, each with its privacy level, zone, last sync, item and indexed counts, and whether OneDrive is connected.",
  inputSchema: z.object({}),
  handler: () => odCall("/status"),
});
/* V2.9.6: Hevy's hourly sync (hevy-sync): last run, last workout, failures with a plain reason. */
// deno-lint-ignore no-explicit-any
function hevyStatus(j: any, ss: any, w: any) {
  // deno-lint-ignore no-explicit-any
  const s = ((ss || []) as any[]).find((x) => x.service === "hevy"), d = (s && s.detail) || {};
  const latest = w && w[0] ? { date: String(w[0].date).slice(0, 10), saved: w[0].updated_at, source: w[0].source } : null;
  // V2.9.8: the hourly sync is switched off; Claude reads Hevy in the browser. Only when the last workout was saved, no failure or key note.
  void j; void d;
  return { automatic_sync: "off", last_workout: latest, note_line: PPHomeBrief.sourceNote("hevy", latest && latest.date), how: "Claude reads Hevy in the browser and saves each workout with upsert_health (kind workout)", last_automatic_run: s ? s.last_ok_at || null : null };
}
/* V2.9.6: OwnTracks today: distinct fixes, posts received and the stays they make (so "points arrive but do not group"
   shows). Counts only, never a position. */
// deno-lint-ignore no-explicit-any
async function owntracksToday(l: any) {
  const today = berlinToday(), lo = new Date(PPPlaces.dayStart(today)).toISOString();
  const pts = await db.from("gps_pings").select("id", { count: "exact", head: true }).eq("user_id", OWNER).eq("source", "owntracks").gte("recorded_at", lo);   // not owned(): its select("*") would drop the count
  let stays: number | null = null;
  try { const d = await dayPlaces(today, 0); stays = "day" in d && d.day ? d.day.stays.length : null; } catch { stays = null; }
  // V2.9.9: the last 7 days of owntracks_log (counts only) and, in plain words, why posts did or did not become points
  // deno-lint-ignore no-explicit-any
  let days: any[] = [];
  try { const r = await db.from("owntracks_log").select("day,counts,first_at,last_at").eq("user_id", OWNER).gte("day", addDays(today, -6)).order("day", { ascending: false }); days = r.error ? [] : (r.data || []); } catch { days = []; }
  return { last_point: l.last_ping_at || null, paused: !!l.paused, points_today: pts.count ?? null, posts_today: l.post_day === today ? (l.post_count || 0) : 0, stays_today: stays,
    days: days.map((d) => ({ day: d.day, posts: d.counts?.posts || 0, messages: d.counts?.messages || 0, new_points: d.counts?.new || 0, resent: d.counts?.resent || 0, stale: d.counts?.stale || 0, by_type: d.counts?.by_type || {}, by_trigger: d.counts?.by_trigger || {}, rejected: d.counts?.rejected || {} })),
    ...owntracksWhy(days, !!l.paused, l.post_day === today ? (l.post_count || 0) : 0, pts.count ?? 0) };
}
/* V2.9.9: why OwnTracks posts did or did not become points, from the day counts (no coordinates). checks: the phone
   settings worth looking at when the phone sends nothing new. */
// deno-lint-ignore no-explicit-any
function owntracksWhy(days: any[], paused: boolean, postsToday = 0, pointsToday = 0) {
  const SETTINGS = ["OwnTracks › Settings › Mode: HTTP, and the URL is the planner's owntracks address",
    "Monitoring mode: Significant changes or Move (Quiet and Manual send no new positions on their own)",
    "Phone settings › OwnTracks › Location: Always, with Precise Location on",
    "Background App Refresh on for OwnTracks, Low Power Mode off",
    "Do not swipe OwnTracks away in the app switcher (that stops it until it is opened again)"];
  if (paused) return { why: "Location is paused in Settings › Location, so posts are accepted and ignored.", checks: undefined };
  const d = days[0];
  // the day log starts with V2.9.9; before its first row, today's post counter still tells whether the phone is posting
  if (!d && postsToday > 0) return pointsToday > 0 ? { why: "Today " + postsToday + " posts arrived and " + pointsToday + " new points were saved.", checks: undefined }
    : { why: "Today the phone posted " + postsToday + " times but no new point was saved: it is re-sending an old position instead of taking new ones.", checks: SETTINGS };
  if (!d) return { why: "No posts from the phone in the last 7 days: OwnTracks is not sending.", checks: SETTINGS };
  const c = d.counts || {}, loc = (c.by_type || {}).location || 0, other = Math.max(0, (c.messages || 0) - loc), rej = Object.values(c.rejected || {}).reduce((a: number, b) => a + (b as number), 0);
  if ((c.new || 0) > 0) return { why: "On " + d.day + " " + c.new + " new " + (c.new === 1 ? "point" : "points") + " arrived" + ((c.stale || 0) ? "; " + c.stale + " posts carried an old position" : "") + ".", checks: undefined };
  if (!loc) return { why: "On " + d.day + " the phone posted " + (c.messages || 0) + " messages, none a location (" + Object.entries(c.by_type || {}).map(([k, v]) => k + " " + v).join(", ") + ").", checks: SETTINGS };
  if (rej && rej >= loc) return { why: "On " + d.day + " every location was refused (" + Object.entries(c.rejected || {}).map(([k, v]) => k.replace(/_/g, " ") + " " + v).join(", ") + ").", checks: SETTINGS };
  return { why: "On " + d.day + " the phone posted " + loc + " locations, but all were the same old fix sent again (" + (c.stale || 0) + " more than 2 hours old): it is not taking new positions" + (other ? "; " + other + " other messages" : "") + ".", checks: SETTINGS };
}
tool("get_sync_status", {
  description: "When each source last synced or was last updated. V2.9.9: owntracks.days gives the last 7 days of OwnTracks posts (counts only: messages by type and trigger, new points, resent, stale = a fix more than 2 h old, rejected), owntracks.why says in plain words why posts did or did not become points, and owntracks.checks lists the phone settings to look at when it sends nothing new. timeline.last_ok is the last Google Timeline upload. V2.9.8: Garmin and Hevy are read by Claude in the browser (their automatic syncs are off): garmin and hevy give only note_line ('Garmin · last updated 8 Dec, 17:40', 'Hevy · last workout 7 Dec'), the latest day and the past days still partial (last written before 17:00 that day); no failure or key notice for them. V2.8: spotify says when the scheduled sync last worked, the last failure and its plain reason (login expired, Garmin changed something, unreachable, the planner refused the data; V2.9.1 also: no sync key in the GitHub secret, the key looks wrong, the planner did not accept the key, no Garmin tokens) with what to do, how many failures in a row and on how many separate days (failure_days); the Garmin sync runs at 09:00 and 17:00 Berlin; timeline is the last Google Timeline upload. Also Garmin health days (with the days still partial), Hevy (workouts), OwnTracks (the phone's last point, time only), bank data, and the OneDrive Knowledge sources (syncing, errors, reconnect needed).",
  inputSchema: z.object({}),
  handler: async () => {
    // deno-lint-ignore no-explicit-any
    const one = async (q: any) => { try { const r = await q; return r.error ? null : r.data; } catch { return null; } };
    const [h, w, l, f, od, ss] = await Promise.all([
      one(owned("health_daily").is("archived_at", null).order("synced_at", { ascending: false }).limit(10).select("date,synced_at")),
      one(owned("workouts").is("archived_at", null).order("updated_at", { ascending: false }).limit(1).select("date,updated_at,source")),
      one(owned("location_settings").select("last_ping_at,paused,post_day,post_count").maybeSingle()),
      one(owned("fin_imports").order("created_at", { ascending: false }).limit(1).select("created_at")),
      // deno-lint-ignore no-explicit-any
      (odCall("/status") as any).then((r: any) => { try { return JSON.parse(r.content[0].text); } catch { return null; } }, () => null),
      one(owned("sync_status").select("service,last_ok_at,last_attempt_at,last_failed_at,last_failed_for,reason_code,reason,fail_streak,last_days,detail,meta")),
    ]);
    // deno-lint-ignore no-explicit-any
    const job = (k: string) => { const s = ((ss || []) as any[]).find((x) => x.service === k); if (!s) return null;
      const failing = s.fail_streak > 0 && (!s.last_ok_at || s.last_failed_at > s.last_ok_at);
      return { last_ok: s.last_ok_at, last_failure: s.last_failed_at, failure_reason: failing ? s.reason_code : undefined, notice: failing ? s.reason : undefined, failures_in_a_row: s.fail_streak || 0, failure_days: failing && s.meta && Array.isArray(s.meta.fail_days) ? s.meta.fail_days.length : undefined, last_count: s.last_days, detail: s.detail || undefined }; };
    // deno-lint-ignore no-explicit-any
    // V2.9.8: a past day is partial only when it was last written before 17:00 that day (PPHomeBrief.isPartial)
    const hs = (h || []) as any[], partial = hs.filter((x) => PPHomeBrief.isPartial(x.date, x.synced_at, berlinToday(), PPPlaces.dayStart)).map((x) => String(x.date).slice(0, 10));
    return ok({
      // V2.9.8: the Garmin job is switched off; Claude reads Garmin Connect in the browser. No failure or key notice.
      garmin_nightly: { automatic_sync: "off", how: "Claude reads Garmin Connect in the browser and saves each day with upsert_health (kind day)", last_automatic_run: (job("garmin") as any)?.last_ok ?? null },
      spotify: job("spotify") || { note: "Spotify is not connected yet" },
      timeline: job("timeline"),
      garmin: hs.length ? { last_updated: hs[0].synced_at, last_sync: hs[0].synced_at, note_line: PPHomeBrief.sourceNote("garmin", hs[0].synced_at), latest_day: String(hs.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)))[0].date).slice(0, 10), partial_days: partial.length ? partial : undefined } : { note_line: PPHomeBrief.sourceNote("garmin", null) },
      hevy: hevyStatus(job("hevy"), ss, w),
      owntracks: l ? await owntracksToday(l) : { last_point: null, note: "not set up yet" },
      bank: f && f[0] ? { last_import: f[0].created_at } : null,
      onedrive: od,
    });
  },
});
tool("browse_onedrive_folders", {
  description: "List the subfolders of a OneDrive folder (folder names only, never files or contents). Omit folder_id for the top level; use a returned id to go deeper. Code and hidden folders are left out.",
  inputSchema: z.object({ folder_id: z.string().max(200).optional() }),
  handler: (a: { folder_id?: string }) => odCall("/browse", { folderId: a.folder_id }),
});
tool("add_knowledge_source", {
  description: "Map a OneDrive folder into Knowledge (idempotent: the same folder is not added twice). privacy defaults to links. zone: documents, library, web, ideas, thinkers, mine, or one of the owner's own zones. The first sync starts right away.",
  inputSchema: z.object({ folder_id: z.string().max(200).describe("from browse_onedrive_folders"), privacy: OD_PRIVACY.optional(), zone: z.string().regex(/^[a-z][a-z0-9_-]{1,29}$/).optional(), include_subfolders: z.boolean().optional(), file_types: z.array(z.string()).max(40).optional().describe("only these extensions, e.g. pdf, docx; empty = every supported type"), excludes: z.array(z.string()).max(40).optional().describe("name patterns to leave out, * as wildcard"), max_index_mb: z.number().int().min(1).max(500).optional() }),
  handler: (a: Record<string, unknown>) => odCall("/sources/add", { folderId: a.folder_id, privacy: a.privacy, zone: a.zone, includeSubfolders: a.include_subfolders, fileTypes: a.file_types, excludes: a.excludes, maxIndexMb: a.max_index_mb }),
});
tool("set_source_privacy", {
  description: "Change a source's privacy level, its per-subfolder overrides ({ \"Sub/Folder\": \"private\" }), its zone, its filters or (V2.9.8) its text recognition: ocr true reads scanned PDFs and pictures (German, English, Arabic) in the planner each time it syncs, the original is never touched; turning it on queues the folder's scans that have no text yet. Lowering a level removes text that is no longer allowed; the folder is walked again.",
  inputSchema: z.object({ source_id: z.string(), privacy: OD_PRIVACY.optional(), ocr: z.boolean().optional().describe("V2.9.8: read scans and pictures with text recognition (off by default)"), overrides: z.record(z.string(), z.enum(["index", "links", "private"])).optional(), zone: z.string().regex(/^[a-z][a-z0-9_-]{1,29}$/).optional(), include_subfolders: z.boolean().optional(), file_types: z.array(z.string()).max(40).optional(), excludes: z.array(z.string()).max(40).optional(), max_index_mb: z.number().int().min(1).max(500).optional() }),
  handler: (a: Record<string, unknown>) => odCall("/sources/update", { id: a.source_id, privacy: a.privacy, ocr: a.ocr, overrides: a.overrides, zone: a.zone, includeSubfolders: a.include_subfolders, fileTypes: a.file_types, excludes: a.excludes, maxIndexMb: a.max_index_mb }),
});
tool("remove_knowledge_source", {
  description: "Stop mapping a OneDrive folder: the source and its items are archived in the planner. Nothing in OneDrive is touched.",
  inputSchema: z.object({ source_id: z.string() }),
  handler: (a: { source_id: string }) => odCall("/sources/remove", { id: a.source_id }),
});
tool("sync_source", {
  description: "Sync a source now. full: true walks the whole folder again instead of only fetching changes.",
  inputSchema: z.object({ source_id: z.string(), full: z.boolean().optional() }),
  handler: (a: { source_id: string; full?: boolean }) => odCall("/sync", { id: a.source_id, full: !!a.full }),
});
// ==== OD-END ====

// ============================ HEALTH V2: BODY NOTES, MEALS, MEASUREMENTS ============================
// Planner V2 step 1 (supabase/migrations/20261202*). The Body page reads body_notes and measurements; Food reads
// meals, meal_items and saved_meals. Archive, never delete. The older health tools keep working and also write a
// copy here (see mirrorFlag, mirrorCondition, mirrorMetric), so what they record shows on the new pages.
const V2_HINT = " (have the Health V2 migrations in supabase/migrations been run?)";
const MEAL_TYPES = ["breakfast", "shake", "lunch", "dinner", "snack"] as const;
const NOTE_KINDS = ["pain", "injury", "condition", "checkup", "result", "note"] as const;
const NOTE_STATES = ["watch", "recovering", "cleared"] as const;
const MEAS = { weight: "kg", waist: "cm", blood_pressure: "mmHg", resting_hr: "bpm", body_fat: "%" } as const;
const r1 = (v: number | null) => (v == null ? null : Math.round(v * 10) / 10);
// deno-lint-ignore no-explicit-any
let REGIONS: any[] | null = null;
async function regions() {
  if (REGIONS) return REGIONS;
  const r = await db.from("body_regions").select("id,layer,part,side,label_en").is("retired_at", null);
  if (r.error) throw new Error(r.error.message + V2_HINT);
  REGIONS = r.data || [];
  return REGIONS;
}
// A place on the body from an id ("skeleton.knee.r") or plain words ("right knee", "lower back", "liver").
// Returns one region, or a question when the side is missing or the words fit several places.
/* V2.9.2: the outer (skin) layer is gone; the muscle layer is the body's surface. A skin-level note (a boil, a cut, a
   rash, a bruise) sits on the outside of the muscle layer at that spot, never on an organ, joint or bone. Plain words
   → a muscle-surface region (shared/body_regions.js); its 3D part is in SURFACE_PARTS too, so a note still lands on
   the right part before the V2.9.2 migration has added the regions (then it keeps only the part). */
const SKIN_WORDS = /\b(cut|cuts|bruise[sd]?|scratch(es)?|graze[sd]?|burns?|rash(es)?|skin|blisters?|boils?|abscess(es)?|pimples?|spots?|wounds?|moles?|bites?|stings?|itch\w*|lumps?|cysts?|warts?|eczema|scars?|sunburn|tattoo|furuncle|carbuncle)\b/;
const SOFT_WORDS = /\b(thigh|thighs|groin|inguinal|crotch|butt|buttocks?|bum|belly|tummy|scalp|forehead|cheek|calf|calves|leg|legs|arm|arms|flank|navel)\b/;
const SURFACE_PARTS: Record<string, [string, boolean]> = {   // surface key → [3D part (clear name, without the side), sided]
  head: ["Epicranial aponeurosis, right", false], face: ["Zygomaticus major muscle, right", false], upper_back: ["Transverse part of trapezius muscle, right", false],
  upper_arm: ["Lateral head of triceps brachii", true], elbow: ["Anconeus muscle", true], hand: ["Abductor pollicis brevis", true], hip: ["Gluteus medius muscle", true],
  groin: ["Pectineus muscle", true], thigh_front: ["Rectus femoris muscle", true], thigh_inner: ["Adductor longus", true], thigh_outer: ["Vastus lateralis muscle", true],
  thigh_back: ["Long head of biceps femoris", true], knee: ["Subfacial prepatellar bursa", true], shin: ["Tibialis anterior muscle", true],
  ankle: ["Tendon sheath of tibialis anterior", true], foot: ["Extensor digitorum brevis", true],
  chest: ["Sternocostal head of pectoralis major muscle", true], abs: ["Rectus abdominis muscle, right", false], obliques: ["External abdominal oblique muscle", true],
  glutes: ["Gluteus maximus muscle", true], lower_back: ["Longissimus thoracis muscle", true], neck: ["Sternocleidomastoid muscle, right", false],
  shoulders: ["Acromial part of deltoid muscle", true], biceps: ["Long head of biceps brachii", true], triceps: ["Long head of triceps brachii", true],
  forearms: ["Brachioradialis muscle", true], calves: ["Medial head of gastrocnemius", true],
};
// words (side words already taken out) → a muscle-surface key, a question, or null
export function surfaceKey(t: string): string | { ask: string } | null {
  t = " " + String(t || "").toLowerCase() + " ";
  if (/\bthighs?\b/.test(t)) return /\b(inner|inside|medial|groin)\b/.test(t) ? "thigh_inner" : /\b(outer|outside|lateral)\b/.test(t) ? "thigh_outer" : /\b(back|rear|behind|hamstrings?)\b/.test(t) ? "thigh_back" : "thigh_front";
  if (/\b(groin|inguinal|crotch|bikini line)\b/.test(t)) return "groin";
  if (/\b(butt|buttocks?|bum|bottom|glutes?)\b/.test(t)) return "glutes";
  if (/\b(upper back|shoulder blades?|between (the|my)? ?shoulders)\b/.test(t)) return "upper_back";
  if (/\b(lower back|low back|lumbar)\b/.test(t)) return "lower_back";
  if (/\bback\b/.test(t) && !/\b(hand|knee|neck|arm|leg)\b/.test(t)) return { ask: "Upper back or lower back?" };
  if (/\b(belly|stomach|tummy|abdomen|navel|belly button|abs)\b/.test(t)) return "abs";
  if (/\b(flank|waist|love handles?)\b/.test(t) || /^ side $/.test(t)) return "obliques";
  if (/\b(chest|breast|pecs?|nipple)\b/.test(t)) return "chest";
  if (/\b(neck|throat)\b/.test(t)) return "neck";
  if (/\b(scalp|head|forehead)\b/.test(t)) return "head";
  if (/\b(face|cheek|chin|nose|lips?|jaw|temple)\b/.test(t)) return "face";
  if (/\bshoulders?\b/.test(t)) return "shoulders";
  if (/\bbiceps?\b/.test(t)) return "biceps";
  if (/\btriceps?\b/.test(t)) return "triceps";
  if (/\belbows?\b/.test(t)) return "elbow";
  if (/\b(forearms?|wrists?)\b/.test(t)) return "forearms";
  if (/\b(hands?|fingers?|palms?|knuckles?|thumbs?)\b/.test(t)) return "hand";
  if (/\b(upper arm|arms?)\b/.test(t)) return "upper_arm";
  if (/\bhips?\b/.test(t)) return "hip";
  if (/\bknees?\b/.test(t)) return "knee";
  if (/\bshins?\b/.test(t)) return "shin";
  if (/\b(calf|calves)\b/.test(t)) return "calves";
  if (/\bankles?\b/.test(t)) return "ankle";
  if (/\b(foot|feet|toes?|heels?|soles?)\b/.test(t)) return "foot";
  if (/\blegs?\b/.test(t)) return { ask: "Where on the leg: thigh (front, inner, outer or back), knee, shin or calf?" };
  return null;
}
async function findRegion(text: string, layer?: string, kind?: string, context?: string): Promise<{ region?: any; ask?: string; surfacePart?: any }> {
  const all = (await regions()).filter((r: any) => r.layer !== "outer"), raw = String(text || "").trim();
  const exact = all.find((r: any) => r.id === raw.toLowerCase());
  if (exact) return { region: exact };
  let t = " " + raw.toLowerCase().replace(/[_\-.,]+/g, " ") + " ", side: string | null = null;
  if (/\b(left|links|linke[rn]?)\b/.test(t)) side = "l"; else if (/\b(right|rechts|rechte[rn]?)\b/.test(t)) side = "r";
  t = t.replace(/\b(left|right|links|rechts|linke[rn]?|rechte[rn]?|my|the|side|of)\b/g, " ").replace(/\s+/g, " ").trim();
  const ALIAS: Record<string, string> = { "lower back": "lumbar", "low back": "lumbar", "upper back": "thoracic", "mid back": "thoracic", "neck spine": "cervical", spine: "thoracic", back: "thoracic", "whole body": "whole_body", body: "whole_body", fever: "whole_body", cold: "whole_body", flu: "whole_body", tooth: "mouth", teeth: "mouth", "shoulder blade": "scapula", collarbone: "clavicle", "upper arm": "humerus" };
  // V2.9.2: skin words (in the place or the note), soft-tissue words or layer muscle → the muscle surface first
  const skin = SKIN_WORDS.test(raw.toLowerCase()) || SKIN_WORDS.test(String(context || "").toLowerCase());
  if (layer === "muscle" || (!layer && (skin || SOFT_WORDS.test(t)))) {
    const sk = surfaceKey(t);
    if (sk && typeof sk === "object") return { ask: sk.ask };
    if (sk) {
      const sp = SURFACE_PARTS[sk], sided = sp ? sp[1] : false;
      if (sided && !side) return { ask: "Which side, left or right? (" + sk.replace(/_/g, " ").replace(/^thigh (\w+)$/, "$1 thigh") + ")" };
      const id = "muscle." + sk + (sided ? "." + side : ""), reg = all.find((r: any) => r.id === id);
      if (reg) return { region: reg };
      if (sp) return { surfacePart: { name: sp[0] + (sided ? ", " + (side === "l" ? "left" : "right") : ""), key: sk } };
    }
  }
  const key = ALIAS[t] || t.replace(/ /g, "_"), vert = /^([ctl])\s?(\d{1,2})$/.exec(t.replace(/vertebra|wirbel/g, "").trim());
  const prefer = layer || (skin ? "muscle" : kind === "condition" || kind === "result" || kind === "checkup" ? "organ" : "skeleton");
  const order = [prefer, "skeleton", "organ", "muscle", "any"];
  let cands = all.filter((r: any) => r.part === key || (vert && r.part === vert[1] + vert[2]));
  if (!cands.length) cands = all.filter((r: any) => r.label_en.toLowerCase().replace(/, (left|right)$/, "").replace(/ \(.*\)$/, "") === t);
  if (!cands.length) cands = all.filter((r: any) => t.length >= 3 && (r.part.replace(/_/g, " ").includes(t) || r.label_en.toLowerCase().includes(t)));
  if (layer) cands = cands.filter((r: any) => r.layer === layer || r.layer === "any");
  if (!cands.length) return { ask: "I don't know where '" + raw + "' is. Try a body part like 'right knee', 'lower back', 'liver' or 'left forearm'." };
  const bestLayer = order.find((l) => cands.some((r: any) => r.layer === l))!;
  cands = cands.filter((r: any) => r.layer === bestLayer);
  const parts = Array.from(new Set(cands.map((r: any) => r.part)));
  if (parts.length > 1) return { ask: "Which one: " + parts.slice(0, 4).map((p) => cands.find((r: any) => r.part === p).label_en.replace(/, (left|right)$/, "")).join(", ") + "?" };
  if (cands.some((r: any) => r.side)) {
    if (!side) return { ask: "Which side, left or right? (" + cands[0].label_en.replace(/, (left|right)$/, "") + ")" };
    cands = cands.filter((r: any) => r.side === side);
  }
  return { region: cands[0] };
}
// 3D body (Health step 6). A note pins to a part of the 3D body: body_region_parts (migration 5400) gives each 2D region its
// part; the models' part list (anatomy/v1/parts.json, public storage) lets a note name a part directly. Both are optional:
// without them a note keeps only its 2D region, as before.
// deno-lint-ignore no-explicit-any
let REGION_PARTS: Record<string, any> | null = null;
async function regionParts() {
  if (REGION_PARTS) return REGION_PARTS;
  const r = await db.from("body_region_parts").select("region,part,part_name,point,fit");
  if (r.error) return {};
  REGION_PARTS = Object.fromEntries(((r.data || []) as any[]).map((x) => [x.region, x]));
  return REGION_PARTS;
}
// deno-lint-ignore no-explicit-any
let ANATOMY: any[] | null = null;
async function anatomyParts(): Promise<any[]> {
  if (ANATOMY) return ANATOMY;
  try {
    const r = await fetch(SUPABASE_URL + "/storage/v1/object/public/anatomy/v1/parts.json");
    if (!r.ok) return [];
    ANATOMY = (((await r.json()).parts || []) as any[]).map((p) => ({ node: String(p.node), name: String(p.name), layer: String(p.layer), side: p.side || null }));
    return ANATOMY;
  } catch { return []; }
}
const LAYER_3D_TO_2D: Record<string, string> = { muscles: "muscle", organs: "organ", skeleton: "skeleton" };
// A part of the 3D body from its name ("Patella, left", "Patella.l", "Vertebra L4") or words ("left patella").
// deno-lint-ignore no-explicit-any
async function findPart(text: string): Promise<{ part?: any; ask?: string }> {
  const all = await anatomyParts(); if (!all.length) return {};
  const low = String(text || "").trim().toLowerCase();
  const exact = all.find((p) => p.node.toLowerCase() === low || p.name.toLowerCase() === low);
  if (exact) return { part: exact };
  const side = /\b(left|links)\b/.test(low) ? "left" : /\b(right|rechts)\b/.test(low) ? "right" : null;
  const words = low.replace(/\b(left|right|links|rechts|my|the|of)\b/g, " ").replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length >= 2);
  if (!words.length) return {};
  let c = all.filter((p) => p.layer !== "outer" && words.every((w) => p.name.toLowerCase().includes(w)));
  if (!c.length) return {};
  const baseOf = (p: any) => p.name.replace(/, (left|right)$/, "");
  const bases = Array.from(new Set(c.map(baseOf)));
  if (bases.length > 1) {
    const starts = bases.filter((b) => b.toLowerCase().startsWith(words.join(" ")));
    if (starts.length !== 1) return { ask: "Which one: " + bases.slice(0, 4).join(", ") + (bases.length > 4 ? ", …" : "") + "?" };
    c = c.filter((p) => baseOf(p) === starts[0]);
  }
  if (c.some((p) => p.side)) { if (!side) return { ask: "Which side, left or right? (" + baseOf(c[0]) + ")" }; c = c.filter((p) => p.side === side); }
  return c[0] ? { part: c[0] } : {};
}
// the 2D region whose part this is (clear fits only), so the note also shows on the 2D figure
async function regionOfPart(node: string) {
  const rp = await regionParts(), id = Object.keys(rp).find((k) => rp[k].part === node && rp[k].fit === "clear");
  return id ? (await regions()).find((r: any) => r.id === id) || null : null;
}
// deno-lint-ignore no-explicit-any
const noteOut = (n: any) => ({ id: n.id, where: n.region, part: n.part_name || undefined, partId: n.part || undefined, point: n.point || undefined, layer: n.layer, kind: n.kind, state: n.state, title: n.title, note: n.note || undefined, highlight: n.highlight || undefined, since: n.since || undefined, until: n.until || undefined, addedBy: n.added_by, nextCheckup: n.next_checkup || undefined });
function whoAmI() { return actorStore.getStore() === dbVoice ? "voice" : "claude"; }

tool("body_note", {
  description:
    "Notes on the body figure of the Health Body page: a pain, an injury, a condition, a check-up, a test result or a plain note, pinned to a place on one of three layers (muscle, skeleton, organ). The muscle layer is the body's surface: a skin-level note (a boil, a cut, a rash, a bruise) goes on the muscle surface at that spot ('upper inner right thigh', 'right groin', 'left buttock', 'belly', 'scalp'), never on an organ, joint or bone. " +
    "action add: give where (plain words like 'right knee', 'lower back', 'L4', 'liver', 'left forearm', or a region id) and a title; kind, state (watch, recovering, cleared), note, since and highlight (glow the whole bone or organ) are optional. " +
    "The note also lands on the matching part of the 3D body (right knee → Patella, right); or give part to name a 3D part directly ('left patella', 'Vertebra L4', 'Long head of biceps brachii, left'), optionally with point. " +
    "If the side is missing or the words fit several places, it asks and saves nothing. action update: change state, note, title, kind, highlight or dates of a note (by id, or by where when one note sits there). " +
    "action clear: mark it cleared (kept as history). action list: the notes, active first. Archive happens on the page; nothing is deleted.",
  inputSchema: z.object({
    action: z.enum(["add", "update", "clear", "list"]),
    id: z.string().uuid().optional().describe("the note, for update and clear"),
    where: z.string().max(80).optional().describe("place on the body, e.g. 'right knee', 'lower back', 'skeleton.l4', 'throat'"),
    layer: z.enum(["muscle", "skeleton", "organ"]).optional().describe("which layer, when the words could mean several (knee: skeleton for the joint, muscle for the skin over it)"),
    kind: z.enum(NOTE_KINDS).optional(), state: z.enum(NOTE_STATES).optional(),
    title: z.string().min(1).max(120).optional().describe("short: 'Sore after squats', 'Small cut'"),
    note: z.string().max(2000).optional(), highlight: z.boolean().optional(),
    since: DAY.optional(), until: DAY.optional(),
    includeCleared: z.boolean().optional().describe("list: also the cleared ones"),
    part: z.string().max(160).optional().describe("a part of the 3D body instead of where: 'left patella', 'Vertebra L4', 'Long head of biceps brachii, left' (names as get_body returns them)"),
    point: z.array(z.number().min(-3).max(3)).length(3).optional().describe("add: x, y, z on the part, as the Body page gives it; leave out for the whole part"),
  }),
  handler: async (a: any) => {
    const now = new Date().toISOString(), by = whoAmI();
    if (a.action === "list") {
      const q = await owned("body_notes").is("archived_at", null).order("created_at");
      if (q.error) return fail(q.error.message + V2_HINT);
      const rows = (q.data || []).filter((n: any) => a.includeCleared || n.state !== "cleared").sort((x: any, y: any) => (x.state === "cleared" ? 1 : 0) - (y.state === "cleared" ? 1 : 0));
      return ok({ notes: rows.map(noteOut), count: rows.length });
    }
    if (a.action === "add") {
      if ((!a.where && !a.part) || !a.title) return fail("add needs where (or part) and title.");
      if (a.until && a.since && a.until < a.since) return fail("until is before since.");
      // deno-lint-ignore no-explicit-any
      let region: any = null, part: any = null, point: number[] | null = a.point ?? null, named = false;
      const usePart = async (text: string) => { const p = await findPart(text); if (!p.part) return p; part = { part: p.part.node, part_name: p.part.name, layer: LAYER_3D_TO_2D[p.part.layer] || "skeleton" }; region = await regionOfPart(p.part.node); named = true; return p; };
      if (a.part) { const p = await usePart(a.part); if (p.ask) return ok({ ok: false, question: p.ask }); if (!part) return fail("No part of the 3D body is called '" + a.part + "'."); }
      else {
        const f = await findRegion(a.where, a.layer, a.kind, (a.title || "") + " " + (a.note || ""));
        if (f.surfacePart) { const p = await findPart(f.surfacePart.name); part = p.part ? { part: p.part.node, part_name: p.part.name, layer: "muscle" } : null; if (!part) return ok({ ok: false, question: "I couldn't place '" + a.where + "' on the body. Try a region id like muscle.thigh_inner.r." }); point = a.point ?? null; named = true; }
        else if (f.region) { region = f.region; const m = (await regionParts())[region.id]; if (m && m.fit !== "none") { part = { part: m.part, part_name: m.part_name, layer: region.layer }; if (point == null) point = m.point; } }
        else if (/^I don't know/.test(f.ask || "")) { const p = await usePart(a.where); if (!part) return ok({ ok: false, question: p.ask || f.ask }); }
        else return ok({ ok: false, question: f.ask });
      }
      if (point && !part) point = null;
      const layer = region ? region.layer : part.layer;
      const row = { user_id: OWNER, layer, region: region ? region.id : null, part: part ? part.part : null, part_name: part ? part.part_name : null, point, kind: a.kind || (layer === "organ" || layer === "any" ? "condition" : "pain"), state: a.state || "watch", title: a.title.trim(), note: a.note ?? null, highlight: !!a.highlight, since: a.since || berlinToday(), until: a.state === "cleared" ? (a.until || berlinToday()) : (a.until ?? null), added_by: by };
      const ins = await db.from("body_notes").insert(row).select("*").single();
      if (ins.error) return fail(ins.error.message + V2_HINT);
      return ok({ ok: true, result: "created", note: noteOut(ins.data), where: region && !named ? region.label_en : part.part_name, part: part ? part.part_name : undefined });
    }
    // update / clear: find the note
    let target: any = null;
    if (a.id) { const g = await owned("body_notes").eq("id", a.id).maybeSingle(); target = g.data; }
    else if (a.where || a.part) {
      // deno-lint-ignore no-explicit-any
      let rid: string | null = null, node: string | null = null, label = "";
      if (a.part) { const p = await findPart(a.part); if (p.ask) return ok({ ok: false, question: p.ask }); if (!p.part) return fail("No part of the 3D body is called '" + a.part + "'."); node = p.part.node; label = p.part.name; }
      else {
        const f = await findRegion(a.where, a.layer, a.kind, (a.title || "") + " " + (a.note || ""));
        if (f.surfacePart) { const p = await findPart(f.surfacePart.name); if (!p.part) return ok({ ok: false, question: "I couldn't place '" + a.where + "' on the body." }); node = p.part.node; label = p.part.name; }
        else if (f.region) { rid = f.region.id; label = f.region.label_en; const m = (await regionParts())[rid!]; node = m && m.fit !== "none" ? m.part : null; }
        else { const p: any = /^I don't know/.test(f.ask || "") ? await findPart(a.where) : {}; if (!p.part) return ok({ ok: false, question: p.ask || f.ask }); node = p.part.node; label = p.part.name; }
      }
      const g = await owned("body_notes").is("archived_at", null);
      const live = (g.data || []).filter((n: any) => ((rid && n.region === rid) || (node && n.part === node)) && (n.state !== "cleared" || a.action === "update"));
      if (live.length > 1) return ok({ ok: false, question: "There are " + live.length + " notes on the " + label.toLowerCase() + ": " + live.map((n: any) => n.title).join(", ") + ". Which one? (pass its id)", notes: live.map(noteOut) });
      target = live[0];
    } else return fail(a.action + " needs id or where.");
    if (!target || target.archived_at) return fail("No such note. Use action list to see them.");
    const patch: Record<string, unknown> = { updated_by: by, updated_at: now };
    if (a.action === "clear") { patch.state = "cleared"; patch.until = a.until || target.until || berlinToday(); }
    else {
      for (const k of ["kind", "state", "title", "note", "highlight", "since", "until"]) if (a[k] !== undefined) patch[k] = a[k];
      if (a.state === "cleared" && a.until === undefined && !target.until) patch.until = berlinToday();
      if (a.state && a.state !== "cleared" && a.until === undefined) patch.until = null;
    }
    const u = await db.from("body_notes").update(patch).eq("id", target.id).eq("user_id", OWNER).select("*").single();
    if (u.error) return fail(u.error.message + V2_HINT);
    return ok({ ok: true, result: a.action === "clear" ? "cleared" : "updated", note: noteOut(u.data) });
  },
});

// The older tools write their own tables; these keep a copy in the V2 tables.
async function mirrorFlag(flagId: string) {
  try {
    const f = (await owned("health_flags").eq("id", flagId).maybeSingle()).data; if (!f) return;
    const all = await regions(), alias: Record<string, string> = { lower_back: "skeleton.lumbar", upper_back: "skeleton.thoracic", neck: "skeleton.cervical" };
    const tries = [alias[f.region], "any." + f.region, "skeleton." + f.region, "skeleton." + f.region + ".r", "organ." + f.region, "organ." + f.region + ".r", "muscle." + f.region, "muscle." + f.region + ".r"].filter(Boolean);
    const reg = tries.map((id) => all.find((r: any) => r.id === id)).find(Boolean) || all.find((r: any) => r.id === "any.whole_body");
    const fields = { layer: reg.layer, region: reg.id, kind: reg.layer === "organ" || reg.layer === "any" ? "condition" : "pain", state: f.state, note: f.note ?? null, since: f.since ?? null, archived_at: f.archived_at ?? null };
    const cur = (await owned("body_notes").eq("legacy_table", "health_flags").eq("legacy_id", f.id).maybeSingle()).data;
    if (cur) await db.from("body_notes").update({ ...fields, updated_by: whoAmI(), updated_at: new Date().toISOString() }).eq("id", cur.id).eq("user_id", OWNER);
    else await db.from("body_notes").insert({ user_id: OWNER, ...fields, title: reg.label_en, added_by: whoAmI(), legacy_table: "health_flags", legacy_id: f.id });
  } catch (_e) { /* the V2 tables may not exist yet; the flag itself is saved */ }
}
async function mirrorCondition(condId: string) {
  try {
    const c = (await owned("health_conditions").eq("id", condId).maybeSingle()).data; if (!c) return;
    const fields = { title: c.name, note: c.note ?? null, checkup_every_months: c.checkup_every_months ?? null, next_checkup: c.next_checkup ?? null, metrics: c.metrics || [], state: c.archived_at ? "cleared" : "watch", archived_at: null };
    const cur = (await owned("body_notes").eq("legacy_table", "health_conditions").eq("legacy_id", c.id).maybeSingle()).data;
    if (cur) await db.from("body_notes").update({ ...fields, updated_by: whoAmI(), updated_at: new Date().toISOString() }).eq("id", cur.id).eq("user_id", OWNER);
    else await db.from("body_notes").insert({ user_id: OWNER, layer: "any", region: "any.whole_body", kind: "condition", ...fields, added_by: whoAmI(), legacy_table: "health_conditions", legacy_id: c.id });
  } catch (_e) { /* see mirrorFlag */ }
}
async function mirrorMetric(table: string, id: string) {
  try {
    const m = (await owned(table).eq("id", id).maybeSingle()).data; if (!m) return;
    const map: Record<string, [string, string]> = { weight_kg: ["weight", "kg"], waist_cm: ["waist", "cm"], body_fat_pct: ["body_fat", "%"] };
    let row: Record<string, unknown> | null = null;
    if (table === "bp_readings") row = { date: m.date, measured_at: m.measured_at, metric: "blood_pressure", value: m.systolic, value2: m.diastolic, pulse: m.pulse ?? null, unit: "mmHg", note: m.note ?? null };
    else if (map[m.metric]) row = { date: m.date, measured_at: m.date + "T07:00:00Z", metric: map[m.metric][0], value: m.value, unit: map[m.metric][1] };
    if (!row) return;
    const src = ["manual", "claude", "voice", "garmin"].includes(m.source) ? m.source : "import";
    const cur = (await owned("measurements").eq("legacy_table", table).eq("legacy_id", m.id).maybeSingle()).data;
    if (cur) await db.from("measurements").update({ ...row, source: src, updated_at: new Date().toISOString() }).eq("id", cur.id).eq("user_id", OWNER);
    else await db.from("measurements").insert({ user_id: OWNER, ...row, source: src, legacy_table: table, legacy_id: m.id });
  } catch (_e) { /* see mirrorFlag */ }
}

tool("log_measurement", {
  description:
    "Record a body measurement for the Health Body page's measurements chart: weight (kg), waist (cm), blood_pressure (value = upper/systolic, value2 = lower/diastolic, optional pulse), resting_hr (bpm, a hand-taken reading; Garmin's own comes in with the daily sync) or body_fat (%). " +
    "Several readings a day are kept; the same moment again updates that reading. A date without a time is stored as 08:00 that morning.",
  inputSchema: z.object({
    metric: z.enum(["weight", "waist", "blood_pressure", "resting_hr", "body_fat"]),
    value: z.number().positive().max(500),
    value2: z.number().positive().max(300).optional().describe("blood_pressure: the lower (diastolic) value"),
    pulse: z.number().int().min(25).max(230).optional(),
    date: DAY.optional().describe("defaults to today (Berlin)"),
    measuredAt: z.string().optional().describe("ISO time with offset, when the time matters (blood pressure)"),
    note: z.string().max(200).optional(),
  }),
  handler: async (a: any) => {
    if (a.metric === "blood_pressure" && (a.value2 == null || a.value2 >= a.value)) return fail("blood_pressure needs value (upper) and a smaller value2 (lower).");
    if (a.metric !== "blood_pressure" && a.value2 != null) return fail("value2 is only for blood_pressure.");
    let at: Date;
    if (a.measuredAt) { at = new Date(a.measuredAt); if (isNaN(at.getTime())) return fail("measuredAt is not a valid time."); }
    else at = a.date ? new Date(a.date + "T07:00:00Z") : new Date();
    const date = a.date || at.toLocaleDateString("en-CA", { timeZone: "Europe/Berlin" });
    const r = await healthUpsert("measurements", { metric: a.metric, measured_at: at.toISOString() }, { date, value: a.value, value2: a.metric === "blood_pressure" ? a.value2 : null, pulse: a.pulse ?? null, unit: MEAS[a.metric as keyof typeof MEAS], source: whoAmI(), note: a.note ?? null });
    if (r.error) return fail(r.error + V2_HINT);
    const prev = await owned("measurements").eq("metric", a.metric).is("archived_at", null).order("measured_at", { ascending: false }).limit(2);
    const before = (prev.data || []).find((m: any) => m.id !== r.id);
    const unit = MEAS[a.metric as keyof typeof MEAS];
    const shown = a.metric === "blood_pressure" ? a.value + "/" + a.value2 : String(a.value);
    return ok({ ok: true, result: r.result, date, say: (a.metric === "blood_pressure" ? "Blood pressure" : a.metric === "resting_hr" ? "Resting heart rate" : a.metric[0].toUpperCase() + a.metric.slice(1).replace("_", " ")) + " " + shown + " " + unit + " logged" + (before && a.metric !== "blood_pressure" ? " (last time " + before.value + " " + unit + " on " + before.date + ")" : "") + "." });
  },
});

// ---- food ----
async function foodTargets() {
  const s = (await owned("health_settings").limit(1)).data;
  const row = s && s[0] || {};
  return { kcal: row.calorie_target ?? null, protein_g: row.protein_min ?? null };
}
async function foodDays(from: string, to: string) {
  const m = await owned("meals").is("archived_at", null).gte("date", from).lte("date", to).order("date");
  if (m.error) throw new Error(m.error.message + V2_HINT);
  const meals = m.data || [], ids = meals.map((x: any) => x.id);
  let items: any[] = [];
  for (let i = 0; i < ids.length; i += 80) {
    const r = await db.from("meal_items").select("*").eq("user_id", OWNER).in("meal_id", ids.slice(i, i + 80)).is("archived_at", null);
    if (r.error) throw new Error(r.error.message + V2_HINT);
    items = items.concat(r.data || []);
  }
  const by: Record<string, any[]> = {};
  items.forEach((it) => { (by[it.meal_id] = by[it.meal_id] || []).push(it); });
  const sum = (arr: any[], k: string) => { const v = arr.map((x) => x[k]).filter((x) => x != null).map(Number); return v.length ? v.reduce((p, q) => p + q, 0) : null; };
  const out = meals.map((x: any) => {
    const its = (by[x.id] || []).sort((p: any, q: any) => (p.position || 0) - (q.position || 0));
    return { meal: x, items: its, kcal: sum(its, "kcal") ?? (x.calories ?? null), protein_g: sum(its, "protein_g") ?? (x.protein_g != null ? Number(x.protein_g) : null), carbs_g: sum(its, "carbs_g"), fat_g: sum(its, "fat_g") };
  });
  return out;
}
function dayTotal(rows: any[], date: string) {
  const d = rows.filter((x) => String(x.meal.date).slice(0, 10) === date), t: any = { date, meals: d.length, kcal: null, protein_g: null, carbs_g: null, fat_g: null };
  d.forEach((x) => { for (const k of ["kcal", "protein_g", "carbs_g", "fat_g"]) if (x[k] != null) t[k] = (t[k] || 0) + x[k]; });
  for (const k of ["kcal", "protein_g", "carbs_g", "fat_g"]) t[k] = t[k] == null ? null : Math.round(t[k]);
  return t;
}
const ITEM = z.object({
  name: z.string().min(1).max(120), amount: z.number().min(0).max(100000).optional(), unit: z.string().max(16).optional().describe("g, ml, piece, cup …"),
  kcal: z.number().min(0).max(10000).optional(), protein_g: z.number().min(0).max(1000).optional(), carbs_g: z.number().min(0).max(1000).optional(), fat_g: z.number().min(0).max(1000).optional(),
  confidence: z.enum(["high", "medium", "low"]).optional().describe("how sure the estimate is: high for a label or a weighed portion, low for a rough guess"),
});
async function findSaved(name: string) {
  const s = await owned("saved_meals").is("archived_at", null);
  if (s.error) throw new Error(s.error.message + V2_HINT);
  const q = name.toLowerCase().replace(/^(my|the)\s+/, "").trim(), rows = s.data || [];
  const exact = rows.filter((r: any) => r.name.toLowerCase() === q || r.name.toLowerCase().replace(/^(my|the)\s+/, "") === q);
  if (exact.length) return { one: exact[0], rows };
  const hits = rows.filter((r: any) => r.name.toLowerCase().includes(q) || q.includes(r.name.toLowerCase()));
  return hits.length === 1 ? { one: hits[0], rows } : { many: hits, rows };
}

tool("log_meal", {
  description:
    "Log a meal for the Health Food page from what the owner says they ate. Pass meal_type (breakfast, shake, lunch, dinner, snack), the description in their own words, and items you estimate: name, amount and unit, kcal, protein_g, carbs_g, fat_g and confidence (high, medium, low). " +
    "Or pass saved_meal with a saved meal's name ('usual breakfast') to log it in one go. Returns the meal and the day's totals against the targets, with a one-sentence summary in say.",
  inputSchema: z.object({
    meal_type: z.enum(MEAL_TYPES).optional().describe("required unless saved_meal gives one"),
    description: z.string().max(300).optional().describe("what they said, in their words"),
    items: z.array(ITEM).max(30).optional(),
    saved_meal: z.string().max(80).optional().describe("log a saved meal by name"),
    date: DAY.optional().describe("defaults to today (Berlin)"),
    time: CLOCK.optional().describe("HH:MM, when it was eaten"),
  }),
  handler: async (a: any) => {
    const date = a.date || berlinToday();
    let items = a.items || [], type = a.meal_type, desc = a.description, savedId: string | null = null, saved: any = null;
    if (a.saved_meal) {
      const f = await findSaved(a.saved_meal);
      if (!f.one) return ok({ ok: false, question: f.many && f.many.length ? "Which saved meal: " + f.many.map((r: any) => r.name).join(", ") + "?" : "No saved meal called '" + a.saved_meal + "'. Saved meals: " + (f.rows.map((r: any) => r.name).join(", ") || "none yet") + "." });
      saved = f.one; savedId = saved.id; items = (saved.items || []).concat(items); type = type || saved.meal_type || "snack"; desc = desc || saved.name;
    }
    if (!type) return fail("meal_type is required (breakfast, shake, lunch, dinner, snack).");
    if (!items.length && !desc) return fail("Say what was eaten: a description or items.");
    const by = whoAmI();
    const ins = await db.from("meals").insert({ user_id: OWNER, date, time_of_day: a.time ?? null, meal_type: type, label: type === "shake" ? "snack" : type, description: desc || items.map((i: any) => i.name).join(", "), source: by === "voice" ? "voice" : "chat", saved_meal_id: savedId }).select("*").single();
    if (ins.error) return fail(ins.error.message + V2_HINT);
    if (items.length) {
      const rows = items.map((i: any, k: number) => ({ user_id: OWNER, meal_id: ins.data.id, position: k, name: i.name, amount: i.amount ?? null, unit: i.unit ?? null, kcal: i.kcal ?? null, protein_g: i.protein_g ?? null, carbs_g: i.carbs_g ?? null, fat_g: i.fat_g ?? null, confidence: i.confidence || "medium" }));
      const it = await db.from("meal_items").insert(rows);
      if (it.error) return fail("The meal was saved, but its items were not: " + it.error.message);
    }
    if (saved) await db.from("saved_meals").update({ use_count: (saved.use_count || 0) + 1, last_used_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", saved.id).eq("user_id", OWNER);
    const rows = await foodDays(date, date), mine = rows.find((x) => x.meal.id === ins.data.id)!, day = dayTotal(rows, date), tg = await foodTargets();
    const label = type[0].toUpperCase() + type.slice(1), n = (v: number | null) => (v == null ? "?" : Math.round(v).toLocaleString("en-GB"));
    const say = label + " logged: " + n(mine.kcal) + " kcal, " + n(mine.protein_g) + " g protein. " + (date === berlinToday() ? "Today: " : date + ": ") +
      n(day.kcal) + (tg.kcal ? " of " + n(tg.kcal) : "") + " kcal and " + n(day.protein_g) + (tg.protein_g ? " of " + n(tg.protein_g) : "") + " g protein.";
    return ok({ ok: true, meal: { date, meal_type: type, description: ins.data.description, items: mine.items.map((i: any) => ({ name: i.name, amount: i.amount, unit: i.unit, kcal: i.kcal, protein_g: i.protein_g, carbs_g: i.carbs_g, fat_g: i.fat_g, confidence: i.confidence })), kcal: r1(mine.kcal), protein_g: r1(mine.protein_g) }, day, targets: tg, say });
  },
});

tool("saved_meal", {
  description:
    "Saved meals for one-phrase logging ('log my usual breakfast'). action save: a name, meal_type and items (same fields as log_meal); saving an existing name replaces its items. action list: the saved meals with their totals. action archive: hide one by name (kept, never deleted).",
  inputSchema: z.object({
    action: z.enum(["save", "list", "archive"]),
    name: z.string().min(1).max(80).optional(),
    meal_type: z.enum(MEAL_TYPES).optional(),
    items: z.array(ITEM).max(30).optional(),
  }),
  handler: async (a: any) => {
    const tot = (its: any[], k: string) => Math.round(its.reduce((p, i) => p + (Number(i[k]) || 0), 0));
    if (a.action === "list") {
      const s = await owned("saved_meals").is("archived_at", null).order("name");
      if (s.error) return fail(s.error.message + V2_HINT);
      return ok({ saved: (s.data || []).map((r: any) => ({ name: r.name, meal_type: r.meal_type, items: (r.items || []).length, kcal: tot(r.items || [], "kcal"), protein_g: tot(r.items || [], "protein_g"), used: r.use_count || 0 })) });
    }
    if (!a.name) return fail(a.action + " needs a name.");
    const f = await findSaved(a.name);
    if (a.action === "archive") {
      if (!f.one) return ok({ ok: false, question: f.many && f.many.length ? "Which one: " + f.many.map((r: any) => r.name).join(", ") + "?" : "No saved meal called '" + a.name + "'." });
      const u = await db.from("saved_meals").update({ archived_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", f.one.id).eq("user_id", OWNER);
      if (u.error) return fail(u.error.message);
      return ok({ ok: true, result: "archived", name: f.one.name });
    }
    if (!a.items || !a.items.length) return fail("save needs items.");
    const items = a.items.map((i: any) => ({ ...i, confidence: i.confidence || "medium" }));
    const exact = (f.rows || []).find((r: any) => r.name.toLowerCase() === a.name.trim().toLowerCase());
    const res = exact
      ? await db.from("saved_meals").update({ items, meal_type: a.meal_type ?? exact.meal_type, updated_at: new Date().toISOString() }).eq("id", exact.id).eq("user_id", OWNER)
      : await db.from("saved_meals").insert({ user_id: OWNER, name: a.name.trim(), meal_type: a.meal_type ?? null, items });
    if (res.error) return fail(res.error.message + V2_HINT);
    return ok({ ok: true, result: exact ? "updated" : "created", name: a.name.trim(), kcal: tot(items, "kcal"), protein_g: tot(items, "protein_g") });
  },
});

tool("get_food", {
  description: "What was eaten: daily totals (kcal, protein, carbs, fat, number of meals) for a range, the weekly averages over the days that have meals, and the targets. Default the last 7 days; at most 62 days. Pass meals: true for each meal with its items.",
  inputSchema: z.object({ from: DAY.optional(), to: DAY.optional(), meals: z.boolean().optional() }),
  handler: async (a: any) => {
    const to = a.to || berlinToday(), from = a.from || addDays(to, -6);
    if (from > to) return fail("from is after to.");
    if (addDays(from, 61) < to) return fail("At most 62 days at once.");
    const rows = await foodDays(from, to), tg = await foodTargets(), days: any[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) days.push(dayTotal(rows, d));
    const weeks: Record<string, any[]> = {};
    days.filter((d) => d.meals).forEach((d) => { const dt = new Date(d.date + "T12:00:00Z"), mon = addDays(d.date, -((dt.getUTCDay() + 6) % 7)); (weeks[mon] = weeks[mon] || []).push(d); });
    const avg = (arr: any[], k: string) => { const v = arr.map((x) => x[k]).filter((x) => x != null); return v.length ? Math.round(v.reduce((p, q) => p + q, 0) / v.length) : null; };
    return ok({
      from, to, targets: tg,
      days: days.map((d) => ({ ...d, kcalVsTarget: d.kcal != null && tg.kcal ? d.kcal - tg.kcal : null, proteinVsTarget: d.protein_g != null && tg.protein_g ? d.protein_g - tg.protein_g : null })),
      weeks: Object.keys(weeks).sort().map((w) => ({ weekOf: w, daysLogged: weeks[w].length, kcal: avg(weeks[w], "kcal"), protein_g: avg(weeks[w], "protein_g") })),
      meals: a.meals ? rows.map((x) => ({ date: x.meal.date, meal_type: x.meal.meal_type, time: x.meal.time_of_day ? String(x.meal.time_of_day).slice(0, 5) : undefined, description: x.meal.description, kcal: r1(x.kcal), protein_g: r1(x.protein_g), items: x.items.map((i: any) => ({ name: i.name, amount: i.amount, unit: i.unit, kcal: i.kcal, protein_g: i.protein_g, carbs_g: i.carbs_g, fat_g: i.fat_g, confidence: i.confidence })) })) : undefined,
      note: "Days without meals are null, never 0.",
    });
  },
});

// ---- the Body page in short ----
tool("get_body", {
  description: "The Health page in short: the Health score with its four sub-pillar scores (rest, training, medical, food: score, word, sentence, weight), the status word (healthy, pain or sick), health actions (open, due, overdue counts and the next appointment), the status bar (readiness, Body Battery, last night's sleep score, average stress, weight; each with its 30-day average and a trend), the active body notes (each with its 2D place and its part of the 3D body), medical items marked on parts, muscle recovery (per muscle: fresh, recovering or today, with fatigue 0–1 and hours until recovered; about 48–72 h after a session, longer for more sets) and muscle load (working sets in the last 7 days per muscle from Hevy; a primary muscle counts each set, a secondary one half). Missing values are null.",
  inputSchema: z.object({}),
  handler: async () => {
    const today = berlinToday(), from = addDays(today, -31);
    const [daily, notes, meas, wk, map] = await Promise.all([
      owned("health_daily").is("archived_at", null).gte("date", from).order("date"),
      owned("body_notes").is("archived_at", null).order("created_at"),
      owned("measurements").eq("metric", "weight").is("archived_at", null).order("measured_at", { ascending: false }).limit(40),
      owned("workouts").is("archived_at", null).gte("date", addDays(today, -6)),
      owned("exercise_muscle_map"),
    ]);
    if (notes.error) return fail(notes.error.message + V2_HINT);
    const marks = await owned("body_marks").is("archived_at", null).order("created_at");   // medical items on 3D parts (empty before migration 5300)
    const D = (daily.data || []) as any[], n = (v: any) => (v == null || v === "" || isNaN(Number(v)) ? null : Number(v));
    const row = (d: string) => D.find((x) => x.date === d) || {};
    const med = (arr: number[]) => { const s = arr.slice().sort((p, q) => p - q); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
    const base = (k: string) => med(D.filter((x) => x.date < today && x.date >= addDays(today, -30)).map((x) => n(x[k])).filter((v) => v != null) as number[]);
    const rhrMed = base("resting_hr"), hrvMed = base("hrv_avg");
    // the same readiness formula as the Health page (sleep 30, resting HR 25, HRV 20, Body Battery 15, yesterday's stress 10)
    const ready = (d: string) => {
      const T = row(d), Y = row(addDays(d, -1));
      const c: [number | null, number][] = [[n(T.sleep_score), 30], [n(T.resting_hr) != null && rhrMed != null ? Math.max(0, Math.min(100, 75 + (rhrMed - n(T.resting_hr)!) * 6)) : null, 25],
        [n(T.hrv_avg) != null && hrvMed ? Math.max(0, Math.min(100, 75 + (n(T.hrv_avg)! - hrvMed) / hrvMed * 150)) : null, 20], [n(T.body_battery_high), 15], [n(Y.stress_avg) == null ? null : 100 - n(Y.stress_avg)!, 10]];
      const have = c.filter((x) => x[0] != null), w = have.reduce((p, x) => p + x[1], 0);
      return w >= 45 ? Math.round(have.reduce((p, x) => p + (x[0] as number) * x[1], 0) / w) : null;
    };
    const past = (f: (d: string) => number | null) => { const v: number[] = []; for (let i = 1; i <= 30; i++) { const x = f(addDays(today, -i)); if (x != null) v.push(x); } return v; };
    const stat = (v: number | null, hist: number[], upGood: boolean | null, tol: number, dec = 0) => {
      const avg = hist.length >= 3 ? hist.reduce((p, q) => p + q, 0) / hist.length : null;
      const trend = v == null || avg == null ? null : v - avg > tol ? "up" : avg - v > tol ? "down" : "steady";
      const f = (x: number | null) => (x == null ? null : Math.round(x * 10 ** dec) / 10 ** dec);
      return { today: f(v), avg30: f(avg), trend, good: trend == null || trend === "steady" || upGood == null ? null : (trend === "up") === upGood };
    };
    const bb = (d: string) => { const T = row(d); return n(T.body_battery_now) ?? n(T.body_battery_high); };
    const W = (meas.data || []) as any[], lastW = W[0] || null;
    const wHist = lastW ? W.filter((m) => m.id !== lastW.id && m.date >= addDays(lastW.date, -30) && m.date < lastW.date).map((m) => Number(m.value)) : [];
    const status = {
      readiness: stat(ready(today), past(ready), true, 3),
      bodyBattery: stat(bb(today), past(bb), true, 3),
      sleepScore: stat(n(row(today).sleep_score), past((d) => n(row(d).sleep_score)), true, 3),
      stress: stat(n(row(today).stress_avg), past((d) => n(row(d).stress_avg)), false, 2),
      weight: { ...stat(lastW ? Number(lastW.value) : null, wHist, null, 0.3, 1), date: lastW ? lastW.date : null },
    };
    // muscle load, last 7 days
    const mm: Record<string, any> = {}; ((map.data || []) as any[]).forEach((r) => { mm[String(r.exercise_key).toLowerCase()] = r; });
    const ids = ((wk.data || []) as any[]).map((w) => w.id), load: Record<string, number> = {}, unmapped = new Set<string>();
    // V2.9.1: recovery per muscle, from when each session ended (its start + duration; a day without a time counts from 18:00 Berlin)
    // deno-lint-ignore no-explicit-any
    const wAt: Record<string, number> = {}; ((wk.data || []) as any[]).forEach((w) => { const st = w.started_at ? Date.parse(w.started_at) : Date.parse(w.date + "T18:00:00+01:00"); wAt[w.id] = st + (Number(w.duration_minutes) || 0) * 60000; });
    const hits: { muscle: string; sets: number; at: number }[] = [];
    if (ids.length) {
      const sets = await db.from("workout_sets").select("exercise,set_type,workout_id").eq("user_id", OWNER).in("workout_id", ids).is("superseded_at", null);
      ((sets.data || []) as any[]).filter((s) => s.set_type !== "warmup").forEach((s) => {
        const m = mm[String(s.exercise).toLowerCase().trim()];
        if (!m) { unmapped.add(s.exercise); return; }
        if (m.kind === "cardio" || !m.primary_muscle || m.primary_muscle === "none") return;
        load[m.primary_muscle] = (load[m.primary_muscle] || 0) + 1;
        (m.secondary_muscles || []).forEach((x: string) => { load[x] = (load[x] || 0) + 0.5; });
        if (wAt[s.workout_id]) { hits.push({ muscle: m.primary_muscle, sets: 1, at: wAt[s.workout_id] }); (m.secondary_muscles || []).forEach((x: string) => hits.push({ muscle: x, sets: 0.5, at: wAt[s.workout_id] })); }
      });
    }
    // deno-lint-ignore no-explicit-any
    const rec: Record<string, any> = PPHealthScore.recovery(hits, Date.now(), "Europe/Berlin");
    const recovery = Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, { state: v.state, fatigue: v.fatigue, hoursLeft: v.state === "fresh" ? 0 : Math.max(0, v.hours), lastTrained: new Date(v.lastAt).toISOString(), sets: v.sets }]));
    const hsNow = await healthScoreNow();
    const N = (notes.data || []) as any[];
    return ok({
      date: today, health: PPHealthScore.out(hsNow.result), status_word: hsNow.status, healthActions: { ...hsNow.actions, nextAppointment: hsNow.nextAppointment }, status,
      notes: N.filter((x) => x.state !== "cleared").map(noteOut), clearedCount: N.filter((x) => x.state === "cleared").length,
      medicalMarks: marks.error ? undefined : ((marks.data || []) as any[]).map((m) => ({ part: m.part_name, partId: m.part, item: m.item_kind, itemId: m.item_id })),
      muscleRecovery: recovery, muscleLoad7d: Object.fromEntries(Object.entries(load).sort((p, q) => q[1] - p[1])), unmappedExercises: unmapped.size ? Array.from(unmapped) : undefined,
      note: "The Health score and recovery come from _shared/healthscore.js (the page uses the same code). Readiness uses the Health page's formula. Weight is the latest reading; its average covers the 30 days before it. A muscle needs about 30 + 8 × its sets hours to recover (24–84 h).",
    });
  },
});

// ============================ TIME V2: HOURS, FREE TIME, LIFE TIMELINE, HABITS ============================
// Planner V2 step 3 (supabase/migrations/20261203*). Every number comes from PPTime (_shared/time.js), the same code
// the Time page uses, so the page and Claude agree. Chapters and milestones are archived, never deleted.
const TIME_HINT = " (have the Time V2 migrations in supabase/migrations been run?)";
const CH_KINDS = ["place", "education", "work", "relationship", "money", "spirit", "other"] as const;
const MS_KINDS = ["education", "work", "move", "travel", "personal", "health", "money", "spirit", "other"] as const;
// V2.5: the Life timeline's rows and their lines (a row's main line first). An item without a line goes by its kind.
const LIFE_ROWS: Record<string, string[]> = { places: ["places.residence", "places.trips", "places.daily"], study: ["work.main", "work.courses", "work.projects", "work.personal"], people: ["people.main", "people.friends", "people.family"], health: ["health.main", "health.training", "health.sleep"], spirit: ["spirit.main", "spirit.experiences", "spirit.mood"], money: ["money.main", "money.loans", "money.networth"] };
const LIFE_LINES = ["places.residence", "places.trips", "work.main", "work.courses", "work.projects", "work.personal", "people.main", "people.friends", "people.family", "health.main", "spirit.main", "spirit.experiences", "money.main", "money.loans"] as const;
const LINE_DESC = "the line on the Life timeline: places.residence (where I lived), places.trips, work.main (school, degrees, jobs), work.courses, work.projects (Work projects), work.personal (Personal projects), people.main (Relationships), people.friends (Friends), people.family (Family), health.main, spirit.main, spirit.experiences, money.main (jobs and income), money.loans. The words relationship, friend, family, trip, course, work project, personal project work too. Default: by kind";
// V2.9.2: the words people say for a line ("friend" → people.friends); PPTime.lineKey turns them into keys
const LINE_WORDS = ["relationship", "relationships", "partner", "friend", "friends", "family", "trip", "trips", "course", "courses", "work project", "work projects", "personal project", "personal projects", "experience", "experiences"] as const;
const LINE_IN = z.union([z.enum(LIFE_LINES), z.enum(LINE_WORDS)]);
// V2.9.2: one colour system. A colour is a name ("light orange", "teal", "darker orange") or a hex; null or "default" clears it.
// deno-lint-ignore no-explicit-any
const PPColour: any = (globalThis as any).PPColour;
const COLOUR_IN = z.string().max(40).nullable().describe("a colour name (light orange, teal, darker orange, golden yellow …) or a hex like #2A9D8F; null or \"default\" goes back to the line's colour");
const COLOUR_HINT = " (run supabase/migrations/20261224023100_v292_colours.sql)";
// undefined = not given; null = clear; else "#RRGGBB"; { error } for a word that is not a colour
function colourIn(v: unknown): string | null | undefined | { error: string } {
  if (v === undefined) return undefined; if (v === null || /^\s*(default|none|reset|clear|no colou?r)?\s*$/i.test(String(v))) return null;
  const h = PPColour && PPColour.parse(String(v)); return h ? String(h).toUpperCase() : { error: "unknown colour \"" + v + "\"; say a colour name like light orange, teal, darker orange or golden yellow, or a hex like #2A9D8F" };
}
const colourName = (h: string | null) => h && PPColour ? PPColour.describe(h) : null;
const SUBTYPE_IN = z.enum(["school", "kindergarten", "university", "course"]);
const chLine = (c: { line?: string | null; kind?: string }) => c.line || ({ place: "places.residence", education: "work.main", work: "work.main", relationship: "people.main", money: "money.main" } as Record<string, string>)[c.kind || ""] || "spirit.main";
const msLine = (m: { line?: string | null; kind?: string; legacy_table?: string | null }) => m.line || (m.legacy_table === "location" ? "places.trips" : ({ move: "places.residence", travel: "places.trips", education: "work.main", work: "work.main", health: "health.main", money: "money.main", personal: "people.main" } as Record<string, string>)[m.kind || ""] || "spirit.main");
const rowOf = (line: string) => Object.keys(LIFE_ROWS).find((k) => LIFE_ROWS[k].includes(line)) || "spirit";
// Spirit highs and lows (Time Life): a high moment rises above the Spirit baseline, a hard one dips below; strength 1 small, 2 medium, 3 big
const IMPORTANCE = z.enum(["small", "medium", "big"]).describe("small, medium or big: dot size and whether it gets a label");
const DIRECTION = z.enum(["high", "low"]).describe("Spirit: high for a high moment, low for a hard one");
const STRENGTH = z.number().int().min(1).max(3).describe("1 small, 2 medium, 3 big");
// V2.9.3: a Spirit stretch's shape (PPSpirit.momentAt) and its peak day
const SHAPE = z.enum(["flat", "fading", "building"]).describe("V2.9.3, a Spirit stretch's shape: flat holds the same height from start to end (the default); fading is deepest (or highest) at its peak and eases back to the baseline by its end (\"it got better each year\"); building rises towards its peak or its end (\"it kept getting better\")");
const SHAPE_DESC = "V2.9.3: shape (flat, fading, building) and peak (YYYY, YYYY-MM or YYYY-MM-DD, between start and end; null clears it) shape a Spirit stretch on the curve: \"it was hardest in March 2020 and got better each year\" → shape fading, peak 2020-03; without a peak a fading stretch is deepest at its start. The curve stays smooth.";
// deno-lint-ignore no-explicit-any
function shapeIn(a: any, p: Record<string, any>): string | null {
  if (a.shape !== undefined) p.shape = a.shape === null ? null : a.shape;
  if (a.peak !== undefined) {
    if (a.peak === null || a.peak === "") { p.peak = null; p.peak_precision = null; }
    else { const w = timeWhen(a.peak); if (!w) return "peak must be YYYY, YYYY-MM or YYYY-MM-DD (or null to clear it)"; p.peak = w.date; p.peak_precision = w.precision; }
  }
  return null;
}
// deno-lint-ignore no-explicit-any
const shapeOut = (r: any) => ({ shape: r.shape || "flat", peak: r.peak ? String(r.peak).slice(0, 10) : null, peak_precision: r.peak ? r.peak_precision || "day" : null });
/* the peak must lie between the start and the end (or today, while ongoing) */
function peakErr(peak: string | null | undefined, start: string | null, end: string | null, precision?: string | null): string | null {
  if (!peak) return null;
  const n = precision === "year" ? 4 : precision === "month" ? 7 : 10;
  if (start && peak.slice(0, n) < start.slice(0, n)) return "the peak (" + peak + ") is before the start (" + start + ")";
  if (end && peak.slice(0, n) > end.slice(0, n)) return "the peak (" + peak + ") is after the end (" + end + ")";
  return null;
}
// deno-lint-ignore no-explicit-any
const PPTime: any = (globalThis as any).PPTime;
// deno-lint-ignore no-explicit-any
async function timeRaw(need: { life?: boolean; sleep?: boolean } = {}): Promise<any> {
  // deno-lint-ignore no-explicit-any
  const rows = async (q: any) => { const r = await q; return r.error ? [] : (r.data || []); };
  const own = (t: string, cols: string) => db.from(t).select(cols).eq("user_id", OWNER);
  const since = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
  const [actions, events, habits, ticks, workouts, goals, projects, settings, chapters, milestones, sleep] = await Promise.all([
    rows(own("actions", "id,title,date,time_of_day,duration_minutes,duration_source,category,parent_type,parent_id,done,done_at,all_day,kind,someday,archived_at,recurrence,recurrence_exceptions,recurrence_done,pillar")),
    rows(own("events", "id,title,date,time_of_day,duration_minutes,duration_source,category,all_day,archived_at,recurrence,recurrence_exceptions,pillar")),
    rows(own("habits", "*")), rows(own("tracker_entries", "variable_id,date,value")),
    rows(own("workouts", "id,date,started_at,duration_minutes,routine,title,archived_at").is("archived_at", null)),
    rows(own("goals", "id,title,category,due,ongoing,score,archived_at,pillar")), rows(own("projects", "id,goal_id,title,categories,due,done,archived_at,pillar")),
    db.from("planner_settings").select("*").eq("user_id", OWNER).maybeSingle().then((r: { data: unknown }) => r.data || null),
    rows(own("life_chapters", "*").is("archived_at", null)),
    need.life ? rows(own("milestones", "*").is("archived_at", null)) : Promise.resolve([]),
    need.sleep === false ? Promise.resolve([]) : rows(own("health_daily", "date,bed_time,wake_time,bed_time_corrected,wake_time_corrected").is("archived_at", null).gte("date", since)),
  ]);
  const now = berlinNow(new Date());
  return { today: now.today, nowMin: now.nowMin, settings, actions, events, habits, ticks, workouts, goals, projects, chapters, milestones, sleep };
}
// "2014", "2014-09" or "2014-09-01" → a date and how exact it is.
function timeWhen(s: string | undefined | null): { date: string; precision: "day" | "month" | "year" } | null {
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(String(s || "").trim()); if (!m) return null;
  if (m[2] && (+m[2] < 1 || +m[2] > 12)) return null;
  const date = m[1] + "-" + (m[2] || "01") + "-" + (m[3] || "01");
  if (m[3] && new Date(date + "T12:00:00Z").toISOString().slice(0, 10) !== date) return null;
  return { date, precision: m[3] ? "day" : m[2] ? "month" : "year" };
}
const WHEN = z.string().regex(/^\d{4}(-\d{2}){0,2}$/, "use YYYY, YYYY-MM or YYYY-MM-DD");
// One row by id, or by title (exact first, then the only one that contains the words).
// deno-lint-ignore no-explicit-any
async function timeFind(table: string, key: string | undefined, label: string, archivable = true): Promise<{ row?: any; error?: string }> {
  if (!key) return { error: "say which " + label + ": its id or its title" };
  const all = (await (archivable ? owned(table).is("archived_at", null) : owned(table))).data || [];
  // deno-lint-ignore no-explicit-any
  const byId = all.filter((r: any) => r.id === key); if (byId.length) return { row: byId[0] };
  const k = key.trim().toLowerCase();
  // deno-lint-ignore no-explicit-any
  let hit = all.filter((r: any) => String(r.title || "").toLowerCase() === k);
  // deno-lint-ignore no-explicit-any
  if (!hit.length) hit = all.filter((r: any) => String(r.title || "").toLowerCase().includes(k));
  if (!hit.length) return { error: "no " + label + " called \"" + key + "\"" };
  // deno-lint-ignore no-explicit-any
  if (hit.length > 1) return { error: "more than one " + label + " matches \"" + key + "\": " + hit.slice(0, 5).map((r: any) => r.title).join(", ") + ". Use the full title or the id." };
  return { row: hit[0] };
}
// deno-lint-ignore no-explicit-any
const chapterOut = (c: any) => ({ id: c.id, title: c.title, kind: c.kind, place: c.place || null, start: String(c.start_date).slice(0, 10), start_precision: c.start_precision, end: c.end_date ? String(c.end_date).slice(0, 10) : null, end_precision: c.end_date ? c.end_precision : null, ongoing: !c.end_date, area: c.area || null, summary: c.summary || null, links: c.links || [], direction: c.direction || null, strength: c.strength || null, ...shapeOut(c), proposed: c.source === "proposed", line: chLine(c), row: rowOf(chLine(c)), ...chColour(c) });
// V2.9.2: a chapter's colour: its own, else its education sub-type's default, else its line's (colour_shown null)
// deno-lint-ignore no-explicit-any
function chColour(c: any) { const own = c.colour || null, shown = own || (c.subtype && PPColour ? (PPColour.SUBTYPE[c.subtype] || "").toUpperCase() || null : null); return { colour: own, subtype: c.subtype || null, colour_shown: shown, colour_name: colourName(shown) }; }
// deno-lint-ignore no-explicit-any
const milestoneOut = (m: any) => ({ id: m.id, title: m.title, date: PPTime.milestoneDate(m), precision: PPTime.milestonePrecision(m), until: m.until ? String(m.until).slice(0, 10) : null, until_precision: m.until ? m.until_precision || "day" : null, ongoing: !!m.ongoing, stretch: !!(m.until || m.ongoing), kind: m.kind, chapter_id: m.chapter_id || null, note: m.note || null, direction: m.direction || null, strength: m.strength || null, ...shapeOut(m), proposed: m.source === "proposed", line: msLine(m), row: rowOf(msLine(m)), colour: m.colour || null, colour_name: colourName(m.colour || null) });
// V2.7: until / ongoing on a milestone patch. until null turns a stretch back into a point; ongoing true clears until.
// deno-lint-ignore no-explicit-any
function msSpan(a: any, p: Record<string, any>): string | null {
  if (a.until !== undefined) {
    if (a.until === null || a.until === "") { p.until = null; p.until_precision = null; }
    else { const u = timeWhen(a.until); if (!u) return "until must be YYYY, YYYY-MM or YYYY-MM-DD (or null for a point)"; p.until = u.precision === "day" ? u.date : u.precision === "month" ? PPTime.add(PPTime.add(u.date.slice(0, 8) + "01", 32).slice(0, 8) + "01", -1) : u.date.slice(0, 4) + "-12-31"; p.until_precision = u.precision; if (a.ongoing === undefined) p.ongoing = false; }
  }
  if (a.ongoing === true) { p.ongoing = true; p.until = null; p.until_precision = null; }
  else if (a.ongoing === false) p.ongoing = false;
  return null;
}
// V2.7 add-on: the people on a milestone (a trip, a moment), as real links (milestone_people), both ways.
// deno-lint-ignore no-explicit-any
async function msPeopleOf(ids: string[]): Promise<Record<string, { id: string; name: string; role: string | null }[]>> {
  const out: Record<string, { id: string; name: string; role: string | null }[]> = {}; if (!ids.length) return out;
  const r = await db.from("milestone_people").select("milestone_id,person_id,role").eq("user_id", OWNER).is("archived_at", null).in("milestone_id", ids);
  // deno-lint-ignore no-explicit-any
  const links = (r.data || []) as any[], pids = [...new Set(links.map((x) => x.person_id))], nm: Record<string, string> = {};
  // deno-lint-ignore no-explicit-any
  if (pids.length) ((await db.from("people").select("id,name").eq("user_id", OWNER).in("id", pids)).data || []).forEach((p: any) => { nm[p.id] = p.name; });
  links.forEach((x) => { (out[x.milestone_id] = out[x.milestone_id] || []).push({ id: x.person_id, name: nm[x.person_id] || "", role: x.role || null }); });
  return out;
}
/* set (exactly these people), add (one or more) or remove (one or more) people on a milestone; names must match one person */
// deno-lint-ignore no-explicit-any
async function msPeopleSet(mid: string, o: { set?: string[]; add?: string[]; remove?: string[]; role?: string | null }): Promise<{ error?: string; added: string[]; removed: string[]; role_changed?: string[] }> {
  const res = { added: [] as string[], removed: [] as string[], role_changed: [] as string[] };
  const find = async (list: string[]) => { const ids: { id: string; name: string }[] = []; for (const ref of list) { const f = await findPerson(ref); if (f.error) return { error: ref + ": " + f.error }; ids.push({ id: f.person.id, name: f.person.name }); } return { ids }; };
  const cur = ((await msPeopleOf([mid]))[mid] || []).map((x) => ({ person_id: x.id, people: { name: x.name } })) as any[];
  let addL: { id: string; name: string }[] = [], remL: { id: string; name: string }[] = [];
  if (o.set) { const f = await find(o.set); if ("error" in f) return { ...res, error: f.error }; addL = f.ids!.filter((p) => !cur.some((c) => c.person_id === p.id)); remL = cur.filter((c) => !f.ids!.some((p) => p.id === c.person_id)).map((c) => ({ id: c.person_id, name: c.people ? c.people.name : "" })); }
  if (o.add) { const f = await find(o.add); if ("error" in f) return { ...res, error: f.error }; addL = addL.concat(f.ids!.filter((p) => !cur.some((c) => c.person_id === p.id) && !addL.some((x) => x.id === p.id)));
    // V2.9.1: someone already on it with a role given: the role changes ("I stayed with Sam on the second trip")
    if (o.role) for (const p of f.ids!.filter((p) => cur.some((c) => c.person_id === p.id))) {
      const up = await db.from("milestone_people").update({ role: o.role, updated_at: new Date().toISOString() }).eq("milestone_id", mid).eq("person_id", p.id).eq("user_id", OWNER).is("archived_at", null);
      if (up.error) return { ...res, error: up.error.message }; res.role_changed.push(p.name);
    } }
  if (o.remove) { const f = await find(o.remove); if ("error" in f) return { ...res, error: f.error }; remL = remL.concat(f.ids!.filter((p) => cur.some((c) => c.person_id === p.id) && !remL.some((x) => x.id === p.id))); }
  for (const p of addL) { const ins = await db.from("milestone_people").insert({ user_id: OWNER, milestone_id: mid, person_id: p.id, role: o.role || "with", source: whoAmI() === "voice" ? "voice" : "claude" }); if (ins.error) return { ...res, error: ins.error.message }; res.added.push(p.name); }
  for (const p of remL) { const up = await db.from("milestone_people").update({ archived_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("milestone_id", mid).eq("person_id", p.id).eq("user_id", OWNER).is("archived_at", null); if (up.error) return { ...res, error: up.error.message }; res.removed.push(p.name); }
  return res;
}
const MS_PEOPLE_DESC = "V2.7: the people on it (a trip's companions, who was there): people sets exactly these (names or ids), add_person / remove_person add or take off one or more (\"I was in Rome with Sam\" → add_person Sam; \"take Alex off that trip\" → remove_person Alex). A name must match one person. The links work both ways: the person's page lists the trips together.";
const MS_SPAN_DESC = "V2.7: a milestone can last. until (YYYY, YYYY-MM or YYYY-MM-DD) makes it a stretch that ends that day (a month or a year means its last day); ongoing: true means it is still going (it runs to today and until is cleared). until: null with ongoing: false turns a stretch back into a single point. When the owner says a hard or good time \"lasted until March\", \"went on for weeks\" or \"is still going\", set until or ongoing on THAT milestone (edit it) instead of adding a second one. " + SHAPE_DESC;

tool("get_time_stat", {
  description: "The Time and Place stat in short (the pillar key is time; place works too): free hours this week (after sleep, work and booked commitments), how many of them are already planned, what is left from now, and whether work hours or the sleep window are assumptions.",
  inputSchema: z.object({}),
  handler: async () => { const raw = await timeRaw(); return ok({ ...PPTime.stat(raw), ...(await scoreBits("time")) }); },
});
tool("get_time", {
  description: "Where time went and what is free. range day, week or month around a date (default today): hours per area (done tasks, events, ticked habits, workouts; default durations counted separately), free and planned hours, and the busiest weeks ahead.",
  inputSchema: z.object({ range: z.enum(["day", "week", "month"]).optional().describe("default week"), date: DAY.optional().describe("a day inside the range; default today (Berlin)") }),
  handler: async (a: { range?: string; date?: string }) => {
    const raw = await timeRaw(), T = PPTime, d = a.date || raw.today, range = a.range || "week";
    const from = range === "day" ? d : range === "week" ? T.monday(d) : d.slice(0, 8) + "01";
    const to = range === "day" ? d : range === "week" ? T.add(from, 6) : T.add(T.add(from, 31).slice(0, 8) + "01", -1);
    const hours = T.hoursByArea(raw, from, to), load = T.load(raw, 12), win = T.sleepWindow(raw), s = T.settings(raw.settings);
    // deno-lint-ignore no-explicit-any
    const out: any = { range, from, to, ...hours, by_pillar: T.hoursByPillar(raw, from, to), work_hours_counted: s.workSet };
    if (range === "month") { // free hours per week of the month
      // deno-lint-ignore no-explicit-any
      const weeks: any[] = []; for (let m = T.monday(from); m <= to; m = T.add(m, 7)) { const w = T.week(raw, m); weeks.push({ week: m, free_hours: T.hours(w.free), planned_hours: T.hours(w.planned) }); }
      out.weeks = weeks;
    } else {
      const w = T.week(raw, T.monday(d));
      if (range === "day") { const f = w.days.find((x: { date: string }) => x.date === d); out.free = f ? { free_hours: T.hours(f.free), planned_hours: T.hours(f.planned), booked_hours: T.hours(f.booked), work_day: f.work, free_hours_left: f.left != null ? T.hours(f.left) : undefined } : null; }
      else out.free = { free_hours: T.hours(w.free), planned_hours: T.hours(w.planned), free_hours_left: T.hours(w.left), planned_hours_left: T.hours(w.plannedLeft), busiest_day: w.busiest ? w.busiest.date : null, biggest_block: w.biggest ? { title: w.biggest.title, hours: T.hours(w.biggest.min), date: w.biggest.date, area: w.biggest.area } : null,
        days: w.days.map((f: { date: string; free: number; planned: number }) => ({ date: f.date, free_hours: T.hours(f.free), planned_hours: T.hours(f.planned) })) };
    }
    out.busiest_weeks_ahead = load.slice().sort((x: { planned: number; free: number }, y: { planned: number; free: number }) => (y.planned - y.free) - (x.planned - x.free)).slice(0, 3).map((w: { week: string; planned: number; free: number; over: boolean }) => ({ week: w.week, planned_hours: w.planned, free_hours: w.free, overloaded: w.over }));
    out.based_on = { work: s.workDays.length + " work days, " + T.hhmm(s.workStart) + "–" + T.hhmm(s.workEnd) + (s.workSource === "set" ? "" : " (assumed)"), sleep: T.hhmm(win.start) + "–" + T.hhmm(win.end) + (win.source === "set" ? "" : win.source === "garmin" ? " (from Garmin)" : " (assumed)") };
    if (hours.tasks_dated_by_plan) out.note = hours.tasks_dated_by_plan + " done tasks in this range have no recorded finish time and count on their planned date.";
    return ok(out);
  },
});
tool("get_timeline", {
  description: "The life timeline between two dates: chapters (with lane), milestones, and for zoom year or week also events, deadlines and project due dates; goals with a due date as bars. zoom life gives chapters and milestones only. Every chapter and milestone says its row (places, study, people, health, spirit, money) and line (e.g. places.residence, places.trips, work.projects); rows limits the answer to those rows.",
  inputSchema: z.object({ from: WHEN.optional().describe("default: the birth date in settings"), to: WHEN.optional().describe("default: today"), zoom: z.enum(["life", "year", "week"]).optional().describe("default life over 3 years, else year"),
    rows: z.array(z.enum(["places", "study", "people", "health", "spirit", "money"])).max(6).optional().describe("only these Life timeline rows, e.g. [\"places\"]") }),
  handler: async (a: { from?: string; to?: string; zoom?: string; rows?: string[] }) => {
    const raw = await timeRaw({ life: true, sleep: false }), T = PPTime, s = T.settings(raw.settings);
    const f = a.from ? timeWhen(a.from) : null, t = a.to ? timeWhen(a.to) : null;
    if ((a.from && !f) || (a.to && !t)) return fail("from and to must be YYYY, YYYY-MM or YYYY-MM-DD");
    // deno-lint-ignore no-explicit-any
    const firsts = raw.chapters.map((c: any) => String(c.start_date).slice(0, 10)).concat(raw.milestones.map((m: any) => T.milestoneDate(m))).filter(Boolean).sort();
    const from = f ? f.date : (s.birthDate || firsts[0] || T.add(raw.today, -3650));
    let to = t ? t.date : raw.today;
    if (t && t.precision === "year") to = t.date.slice(0, 4) + "-12-31"; else if (t && t.precision === "month") to = T.add(T.add(t.date, 31).slice(0, 8) + "01", -1);
    if (to < from) return fail("to is before from");
    const zoom = a.zoom || (T.diff(from, to) > 365 * 3 ? "life" : "year"), out = T.timeline(raw, from, to, zoom);
    if (zoom === "week") out.hours = T.hoursByArea(raw, from, to);
    // V2.5: row and line on every chapter and milestone; the rows filter
    // deno-lint-ignore no-explicit-any
    const cById: Record<string, any> = {}, mById: Record<string, any> = {}; raw.chapters.forEach((c: any) => { cById[c.id] = c; }); raw.milestones.forEach((m: any) => { mById[m.id] = m; });
    // deno-lint-ignore no-explicit-any
    out.chapters = (out.chapters || []).map((c: any) => { const r0 = cById[c.id] || c, ln = chLine(r0); return { ...c, line: ln, row: rowOf(ln), ...chColour(r0), ...(r0.direction ? { direction: r0.direction, strength: r0.strength || null, ...shapeOut(r0) } : {}) }; });
    // deno-lint-ignore no-explicit-any
    const pplBy = await msPeopleOf((out.milestones || []).map((m: any) => m.id).filter((x: string) => mById[x]));
    // deno-lint-ignore no-explicit-any
    out.milestones = (out.milestones || []).map((m: any) => { const r0 = mById[m.id] || m, ln = msLine(r0); return { ...m, line: ln, row: rowOf(ln), until: r0.until ? String(r0.until).slice(0, 10) : null, ongoing: !!r0.ongoing, ...(r0.direction && (r0.until || r0.ongoing) ? shapeOut(r0) : {}), people: (pplBy[m.id] || []).map((x) => x.name), colour: r0.colour || null, colour_name: colourName(r0.colour || null) }; });
    // V2.9.2: year-only dates sit mid-year; a milestone that marks a chapter change sits on that border (drawn_at)
    // deno-lint-ignore no-explicit-any
    T.snapMilestones(out.milestones, out.chapters.map((c: any) => ({ start: T.anchor(c.start, c.start_precision), end: c.end ? T.anchor(c.end, c.end_precision) : null, line: c.line })));
    out.line_colours = (raw.settings && raw.settings.life_lane_colours) || {}; out.row_tints = (raw.settings && raw.settings.life_row_tints) || {};
    // V2.9.2 add-on: experiences on Spirit › Experiences, with their end date (a stretch when there is one) and who was there
    {
      // deno-lint-ignore no-explicit-any
      const ex: any[] = ((await db.from("experiences").select("id,date,end_date,title,type,size,status,people,archived_at").eq("user_id", OWNER).is("archived_at", null)).data || []).filter((e: any) => e.date && String(e.date).slice(0, 10) <= to && String(e.end_date || e.date).slice(0, 10) >= from && e.status !== "planned");
      const pids = [...new Set(ex.flatMap((e) => e.people || []))], nm: Record<string, string> = {};
      // deno-lint-ignore no-explicit-any
      if (pids.length) ((await db.from("people").select("id,name").eq("user_id", OWNER).in("id", pids)).data || []).forEach((p: any) => { nm[p.id] = p.name; });
      out.experiences = ex.sort((a, b) => String(a.date) < String(b.date) ? -1 : 1).map((e) => { const st = T.stretchOf(e.date, e.end_date); return { id: e.id, title: e.title, type: e.type, size: e.size || "medium", date: String(e.date).slice(0, 10), end_date: e.end_date ? String(e.end_date).slice(0, 10) : null, stretch: !!st, days: st ? st.days : 1, line: "spirit.experiences", row: "spirit", people: (e.people || []).map((id: string) => nm[id]).filter(Boolean) }; });
      if (a.rows && a.rows.length && !a.rows.includes("spirit")) delete out.experiences;
    }
    if (a.rows && a.rows.length) { const keep = new Set(a.rows); // deno-lint-ignore no-explicit-any
      out.chapters = out.chapters.filter((c: any) => keep.has(c.row)); out.milestones = out.milestones.filter((m: any) => keep.has(m.row)); out.rows = a.rows; }
    if (!raw.chapters.length && !raw.milestones.length) out.note = "No chapters or milestones yet. Add them with the chapter and milestone tools.";
    return ok(out);
  },
});
tool("chapter", {
  description: "Build the life timeline: add, edit, archive or confirm a chapter (where the owner lived, studied, worked). Dates may be YYYY, YYYY-MM or YYYY-MM-DD; the precision is kept. Leave end out while it is ongoing. Chapters may overlap. kind spirit with direction (high or low) and strength (1–3) draws a period on the Spirit lane above or below its baseline; " + SHAPE_DESC + " kind money goes on the Money lane. V2.9.2: colour (a name like \"light orange\" or a hex) colours the chapter on the Life timeline and is echoed back; subtype (school, university, course) for education chapters; a group edit (chapters: [titles], match_subtype, match_kind or match_title) sets colour, subtype, importance or line on many at once (\"make all schools light orange\" → match_subtype school, colour light orange). confirm marks a proposed chapter as confirmed (all: true confirms every proposed chapter). The page updates by itself. Only store what the owner said.",
  inputSchema: z.object({
    action: z.enum(["add", "edit", "archive", "confirm"]), all: z.boolean().optional().describe("confirm: every proposed chapter"), chapter: z.string().max(160).optional().describe("for edit and archive: the id or title"),
    title: z.string().min(1).max(120).optional(), kind: z.enum(CH_KINDS).optional(), place: z.string().max(120).optional(),
    start: WHEN.optional(), end: WHEN.optional(), ongoing: z.boolean().optional().describe("true clears the end date"),
    area: z.enum(AREA_INPUT).optional(), colour: COLOUR_IN.optional(), summary: z.string().max(600).optional(),
    subtype: SUBTYPE_IN.nullable().optional().describe("V2.9.2, education chapters: school (kindergarten counts as school), university or course; without a colour of its own it takes the sub-type's colour (school light orange, university purple, course teal)"),
    chapters: z.array(z.string().max(160)).max(40).optional().describe("V2.9.2, edit a group: these chapters (ids or titles) at once"),
    match_subtype: z.enum(["school", "university", "course"]).optional().describe("V2.9.2, edit a group: every chapter of this education sub-type (\"make all schools light orange\")"),
    match_kind: z.enum(CH_KINDS).optional().describe("V2.9.2, edit a group: every chapter of this kind"),
    match_title: z.string().min(2).max(80).optional().describe("V2.9.2, edit a group: every chapter whose title contains these words"),
    direction: DIRECTION.nullable().optional(), strength: STRENGTH.nullable().optional(), importance: IMPORTANCE.optional().describe("small, medium or big: the size of its end stations and how strongly its name shows (\"make that city big\")"),
    shape: SHAPE.nullable().optional(), peak: WHEN.nullable().optional().describe("V2.9.3: a Spirit period's deepest (or highest) day, between start and end; null clears it"),
    line: LINE_IN.optional().describe(LINE_DESC),
    link: z.object({ kind: z.enum(["note", "doc"]), id: z.string().uuid() }).optional().describe("attach a note (journal id) or a Knowledge document (item id)"),
    unlink: z.string().uuid().optional().describe("id of a linked note or document to detach"),
  }),
  // deno-lint-ignore no-explicit-any
  handler: async (a: any) => {
    const st = a.start ? timeWhen(a.start) : null, en = a.end ? timeWhen(a.end) : null;
    if ((a.start && !st) || (a.end && !en)) return fail("start and end must be YYYY, YYYY-MM or YYYY-MM-DD");
    // deno-lint-ignore no-explicit-any
    const p: Record<string, any> = {};
    for (const k of ["title", "kind", "place", "summary", "direction", "strength", "importance", "line"]) if (a[k] !== undefined) p[k] = a[k];
    if (a.line !== undefined) { const lk = PPTime.lineKey(a.line); if (!lk) return fail("unknown line \"" + a.line + "\""); p.line = lk; }
    { const cv = colourIn(a.colour); if (cv && typeof cv === "object") return fail(cv.error); if (cv !== undefined) p.colour = cv; }
    { const se = shapeIn(a, p); if (se) return fail(se); }
    if (a.subtype !== undefined) p.subtype = a.subtype === null ? null : PPColour.subtype(a.subtype);
    if (a.action === "add" && !p.line && p.kind) p.line = chLine({ kind: p.kind });
    // V2.9.2: a group edit ("make all schools light orange"): colour, subtype, importance or line on many chapters at once
    if (a.action === "edit" && (a.chapters || a.match_subtype || a.match_kind || a.match_title)) {
      const other = Object.keys(p).filter((k) => !["colour", "subtype", "importance", "line"].includes(k)); if (other.length || st || en || a.ongoing || a.area !== undefined) return fail("a group edit changes only colour, subtype, importance or line; edit titles and dates one chapter at a time");
      if (!Object.keys(p).length) return fail("say what to change on the group: colour, subtype, importance or line");
      // deno-lint-ignore no-explicit-any
      let rows: any[] = (await owned("life_chapters").is("archived_at", null)).data || [];
      if (a.chapters) { const pick = new Set<string>(); for (const ref of a.chapters) { const f1 = await timeFind("life_chapters", ref, "chapter"); if (f1.error) return fail(f1.error); pick.add(f1.row.id); } rows = rows.filter((r) => pick.has(r.id)); }
      if (a.match_subtype) rows = rows.filter((r) => r.subtype === a.match_subtype);
      if (a.match_kind) rows = rows.filter((r) => r.kind === a.match_kind);
      if (a.match_title) { const w = a.match_title.trim().toLowerCase().replace(/s$/, ""); rows = rows.filter((r) => String(r.title || "").toLowerCase().includes(w)); }
      if (!rows.length) return fail("no chapter matches that group" + (a.match_subtype ? " (no chapter has sub-type " + a.match_subtype + " yet: set it first with chapters or match_title)" : ""));
      const skipped = p.subtype ? rows.filter((r) => r.kind !== "education").map((r) => r.title) : [];
      // deno-lint-ignore no-explicit-any
      const done: any[] = [];
      for (const r of rows) {
        const q = { ...p }; if (q.subtype && r.kind !== "education") delete q.subtype; if (!Object.keys(q).length) continue;
        const up = await db.from("life_chapters").update({ ...q, updated_at: new Date().toISOString() }).eq("id", r.id).eq("user_id", OWNER).select().single();
        if (up.error) return fail(up.error.message + (/colour|subtype/.test(up.error.message) ? COLOUR_HINT : "") + (done.length ? " (changed before the error: " + done.map((x) => x.title).join(", ") + ")" : ""));
        done.push(chapterOut(up.data));
      }
      return ok({ ok: true, result: "changed", count: done.length, chapters: done, colour: p.colour !== undefined ? p.colour : undefined, colour_name: p.colour ? colourName(p.colour) : undefined, subtype: p.subtype, skipped_not_education: skipped.length ? skipped : undefined });
    }
    if (p.subtype && (p.kind || "education") !== "education" && a.action === "add") return fail("a sub-type (school, university, course) is for education chapters");
    if (a.area !== undefined) p.area = normArea(a.area);
    if (st) { p.start_date = st.date; p.start_precision = st.precision; }
    if (en) { p.end_date = en.date; p.end_precision = en.precision; }
    if (a.ongoing) { p.end_date = null; p.end_precision = "day"; }
    if (a.action === "confirm") {
      if (a.all) { const up = await db.from("life_chapters").update({ source: whoAmI(), updated_at: new Date().toISOString() }).eq("user_id", OWNER).eq("source", "proposed").is("archived_at", null).select("id"); if (up.error) return fail(up.error.message); return ok({ ok: true, result: "confirmed", chapters: (up.data || []).length }); }
      const fc = await timeFind("life_chapters", a.chapter, "chapter"); if (fc.error) return fail(fc.error);
      if (fc.row.source !== "proposed") return ok({ ok: true, result: "already confirmed", chapter: fc.row.title });
      const up = await db.from("life_chapters").update({ source: whoAmI(), updated_at: new Date().toISOString() }).eq("id", fc.row.id).eq("user_id", OWNER).select().single(); if (up.error) return fail(up.error.message);
      return ok({ ok: true, result: "confirmed", chapter: chapterOut(up.data) });
    }
    if (a.action === "add") {
      if (!a.title || !st) return fail("a new chapter needs a title and a start");
      if (p.end_date && p.end_date < p.start_date) return fail("the end is before the start");
      { const pe = peakErr(p.peak, p.start_date, p.end_date || null, p.peak_precision); if (pe) return fail(pe); }
      const dup = (await owned("life_chapters").is("archived_at", null).eq("title", a.title).eq("start_date", st.date)).data || [];
      if (dup.length) return ok({ ok: true, result: "already there", chapter: chapterOut(dup[0]) });
      if (a.link) p.links = [a.link];
      const ins = await db.from("life_chapters").insert({ ...p, user_id: OWNER, source: whoAmI() }).select().single();
      if (ins.error) return fail(ins.error.message + (/colour|subtype/.test(ins.error.message) ? COLOUR_HINT : TIME_HINT));
      return ok({ ok: true, result: "added", chapter: chapterOut(ins.data) });
    }
    const f = await timeFind("life_chapters", a.chapter, "chapter"); if (f.error) return fail(f.error);
    if (a.action === "archive") {
      const up = await db.from("life_chapters").update({ archived_at: new Date().toISOString() }).eq("id", f.row.id).eq("user_id", OWNER); if (up.error) return fail(up.error.message);
      return ok({ ok: true, result: "archived", chapter: f.row.title });
    }
    // deno-lint-ignore no-explicit-any
    let links: any[] = Array.isArray(f.row.links) ? f.row.links : [];
    // deno-lint-ignore no-explicit-any
    if (a.link && !links.some((l: any) => l.id === a.link.id)) links = links.concat([a.link]);
    // deno-lint-ignore no-explicit-any
    if (a.unlink) links = links.filter((l: any) => l.id !== a.unlink);
    if (a.link || a.unlink) p.links = links;
    if (!Object.keys(p).length) return fail("nothing to change");
    const start = p.start_date || String(f.row.start_date).slice(0, 10), end = p.end_date === undefined ? f.row.end_date : p.end_date;
    if (end && String(end).slice(0, 10) < start) return fail("the end is before the start");
    { const pk = p.peak !== undefined ? p.peak : f.row.peak ? String(f.row.peak).slice(0, 10) : null, pe = peakErr(pk, start, end ? String(end).slice(0, 10) : null, p.peak !== undefined ? p.peak_precision : f.row.peak_precision); if (pe) return fail(pe + (p.peak === undefined ? ": change the peak too (peak, or peak: null)" : "")); }
    if (p.subtype && (p.kind || f.row.kind) !== "education") return fail("a sub-type (school, university, course) is for education chapters; \"" + f.row.title + "\" is " + f.row.kind);
    const up = await db.from("life_chapters").update({ ...p, source: f.row.source === "proposed" ? whoAmI() : f.row.source, updated_at: new Date().toISOString() }).eq("id", f.row.id).eq("user_id", OWNER).select().single();
    if (up.error) return fail(up.error.message + (/colour|subtype/.test(up.error.message) ? COLOUR_HINT : ""));
    return ok({ ok: true, result: "changed", chapter: chapterOut(up.data), changed: Object.keys(p) });
  },
});
tool("milestone", {
  description: "Add, edit, archive or confirm a milestone on the life timeline. date may be YYYY, YYYY-MM or YYYY-MM-DD when only that is known. kind: education, work, move, travel, personal, health, money, spirit, other. A Spirit milestone (kind spirit) takes direction high (a high moment) or low (a hard one) and strength 1 small, 2 medium, 3 big; the Life map draws it above or below the Spirit baseline. importance (small, medium, big) sets its dot size and whether it gets a label (e.g. make the move big). chapter links it to a chapter (id or title). confirm marks a proposed milestone as confirmed (all: true confirms every proposed one). Trips away from home found in the location history (6+ hours more than 50 km from Home) are added confirmed as travel milestones on Places › Trips (line places.trips), titled like 'City, 3–5 May 2026': rename one (edit with a new title) or archive it when it is wrong (it is not found again). line puts it on any row and sub-line (e.g. a course on work.courses, meeting someone on people.main = Relationships; friend → people.friends, family → people.family); V2.9.2: colour (a name or hex) gives it its own colour, echoed back; a group edit (milestones, match_title, match_kind or match_line) sets colour, importance or line on many at once; without line it goes by kind (personal → People, spirit → Spirit, travel → Places › Trips), and changing kind without a line moves it to that kind's row. " + MS_SPAN_DESC + " " + MS_PEOPLE_DESC + " Every change is kept in the milestone's history (activity log) and can be undone. The page updates by itself. Only store what the owner said.",
  inputSchema: z.object({
    action: z.enum(["add", "edit", "archive", "confirm"]), all: z.boolean().optional().describe("confirm: every proposed milestone"), milestone: z.string().max(200).optional().describe("for edit and archive: the id or title"),
    title: z.string().min(1).max(160).optional(), date: WHEN.optional(), kind: z.enum(MS_KINDS).optional(), chapter: z.string().max(160).optional(), note: z.string().max(600).optional(),
    direction: DIRECTION.nullable().optional(), strength: STRENGTH.nullable().optional(), importance: IMPORTANCE.optional(),
    line: LINE_IN.optional().describe(LINE_DESC),
    colour: COLOUR_IN.optional().describe("V2.9.2: the milestone's own colour on the Life timeline (a name or hex); null or \"default\" = its line's colour"),
    milestones: z.array(z.string().max(200)).max(40).optional().describe("V2.9.2, edit a group: these milestones (ids or titles) at once"),
    match_title: z.string().min(2).max(80).optional().describe("V2.9.2, edit a group: every milestone whose title contains these words"),
    match_kind: z.enum(MS_KINDS).optional().describe("V2.9.2, edit a group: every milestone of this kind"),
    match_line: LINE_IN.optional().describe("V2.9.2, edit a group: every milestone on this line"),
    until: WHEN.nullable().optional().describe("V2.7: the last day of a stretch (YYYY, YYYY-MM or YYYY-MM-DD); null turns it back into a point"),
    ongoing: z.boolean().optional().describe("V2.7: true = still going (runs to today, clears until); false = not ongoing"),
    shape: SHAPE.nullable().optional(), peak: WHEN.nullable().optional().describe("V2.9.3: the stretch's deepest (or highest) day, between start and end; null clears it"),
    people: z.array(z.string().max(120)).max(20).optional().describe("V2.7: exactly these people are on it (names or ids); [] takes everyone off"),
    add_person: z.array(z.string().max(120)).max(20).optional().describe("V2.7: add these people to it"),
    remove_person: z.array(z.string().max(120)).max(20).optional().describe("V2.7: take these people off it (the link is archived)"),
    role: z.enum(["with", "visiting", "stayed with"]).optional().describe("V2.7: how the added people were there (default with). V2.9.1: with add_person for someone already on it, changes their role"),
  }),
  // deno-lint-ignore no-explicit-any
  handler: async (a: any) => {
    const w = a.date ? timeWhen(a.date) : null; if (a.date && !w) return fail("date must be YYYY, YYYY-MM or YYYY-MM-DD");
    // deno-lint-ignore no-explicit-any
    const p: Record<string, any> = {};
    for (const k of ["title", "kind", "note", "direction", "strength", "importance", "line"]) if (a[k] !== undefined) p[k] = a[k];
    if (a.line !== undefined) { const lk = PPTime.lineKey(a.line); if (!lk) return fail("unknown line \"" + a.line + "\""); p.line = lk; a.line = lk; }
    { const cv = colourIn(a.colour); if (cv && typeof cv === "object") return fail(cv.error); if (cv !== undefined) p.colour = cv; }
    // V2.9.2: a group edit: colour, importance or line on many milestones at once
    if (a.action === "edit" && (a.milestones || a.match_title || a.match_kind || a.match_line)) {
      const other = Object.keys(p).filter((k) => !["colour", "importance", "line"].includes(k)); if (other.length || a.date || a.until !== undefined || a.ongoing !== undefined || a.shape !== undefined || a.peak !== undefined) return fail("a group edit changes only colour, importance or line");
      if (!Object.keys(p).length) return fail("say what to change on the group: colour, importance or line");
      // deno-lint-ignore no-explicit-any
      let rows: any[] = (await owned("milestones").is("archived_at", null)).data || [];
      if (a.milestones) { const pick = new Set<string>(); for (const ref of a.milestones) { const f1 = await timeFind("milestones", ref, "milestone"); if (f1.error) return fail(f1.error); pick.add(f1.row.id); } rows = rows.filter((r) => pick.has(r.id)); }
      if (a.match_kind) rows = rows.filter((r) => r.kind === a.match_kind);
      if (a.match_line) { const lk = PPTime.lineKey(a.match_line); rows = rows.filter((r) => msLine(r) === lk); }
      if (a.match_title) { const w = a.match_title.trim().toLowerCase(); rows = rows.filter((r) => String(r.title || "").toLowerCase().includes(w)); }
      if (!rows.length) return fail("no milestone matches that group");
      // deno-lint-ignore no-explicit-any
      const done: any[] = [];
      for (const r of rows) {
        const up = await db.from("milestones").update({ ...p, updated_at: new Date().toISOString() }).eq("id", r.id).eq("user_id", OWNER).select().single();
        if (up.error) return fail(up.error.message + (/colour/.test(up.error.message) ? COLOUR_HINT : ""));
        done.push(milestoneOut(up.data));
      }
      return ok({ ok: true, result: "changed", count: done.length, milestones: done, colour: p.colour !== undefined ? p.colour : undefined, colour_name: p.colour ? colourName(p.colour) : undefined });
    }
    const spanErr = msSpan(a, p) || shapeIn(a, p); if (spanErr) return fail(spanErr);
    if (p.direction && !p.kind && a.action === "add") p.kind = "spirit";
    // V2.7: a new kind without a line moves the milestone to that kind's row (personal → people.main)
    if (a.action === "edit" && p.kind && a.line === undefined) p.line = msLine({ kind: p.kind });
    if (w) { p.date = w.precision === "day" ? w.date : null; p.year = w.precision === "day" ? null : +w.date.slice(0, 4); p.month = w.precision === "month" ? +w.date.slice(5, 7) : null; }
    if (a.chapter !== undefined) { if (!a.chapter) p.chapter_id = null; else { const c = await timeFind("life_chapters", a.chapter, "chapter"); if (c.error) return fail(c.error); p.chapter_id = c.row.id; } }
    if (a.action === "confirm") {
      if (a.all) { const up = await db.from("milestones").update({ source: whoAmI(), updated_at: new Date().toISOString() }).eq("user_id", OWNER).eq("source", "proposed").is("archived_at", null).select("id"); if (up.error) return fail(up.error.message); return ok({ ok: true, result: "confirmed", milestones: (up.data || []).length }); }
      const fm = await timeFind("milestones", a.milestone, "milestone"); if (fm.error) return fail(fm.error);
      if (fm.row.source !== "proposed") return ok({ ok: true, result: "already confirmed", milestone: fm.row.title });
      const up = await db.from("milestones").update({ source: whoAmI(), updated_at: new Date().toISOString() }).eq("id", fm.row.id).eq("user_id", OWNER).select().single(); if (up.error) return fail(up.error.message);
      return ok({ ok: true, result: "confirmed", milestone: milestoneOut(up.data) });
    }
    if (a.action === "add") {
      if (!a.title || !w) return fail("a new milestone needs a title and a date (a year is enough)");
      if (p.until && p.until < w.date) return fail("the end (until) is before the start");
      { const pe = peakErr(p.peak, w.date, p.until || null, p.peak_precision); if (pe) return fail(pe); }
      // deno-lint-ignore no-explicit-any
      const same = ((await owned("milestones").is("archived_at", null).eq("title", a.title)).data || []).filter((m: any) => PPTime.milestoneDate(m) === w.date);
      if (same.length) return ok({ ok: true, result: "already there", milestone: milestoneOut(same[0]) });
      const ins = await db.from("milestones").insert({ ...p, kind: p.kind || "other", line: p.line || msLine({ kind: p.kind || "other" }), user_id: OWNER, source: whoAmI() }).select().single();
      if (ins.error) return fail(ins.error.message + (/colour/.test(ins.error.message) ? COLOUR_HINT : TIME_HINT));
      let ppl: { added: string[]; removed: string[]; error?: string } | null = null;
      if (a.people || a.add_person) { ppl = await msPeopleSet(ins.data.id, { set: a.people, add: a.add_person, role: a.role }); if (ppl.error) return fail("added the milestone, but not its people: " + ppl.error); }
      return ok({ ok: true, result: "added", milestone: { ...milestoneOut(ins.data), people: (await msPeopleOf([ins.data.id]))[ins.data.id] || [] } });
    }
    const f = await timeFind("milestones", a.milestone, "milestone"); if (f.error) return fail(f.error);
    if (a.action === "archive") {
      const up = await db.from("milestones").update({ archived_at: new Date().toISOString() }).eq("id", f.row.id).eq("user_id", OWNER); if (up.error) return fail(up.error.message);
      return ok({ ok: true, result: "archived", milestone: f.row.title });
    }
    const wantsPeople = a.people !== undefined || a.add_person !== undefined || a.remove_person !== undefined;
    if (!Object.keys(p).length && !wantsPeople) return fail("nothing to change");
    let pplRes: { added: string[]; removed: string[]; error?: string } | null = null;
    if (wantsPeople) { pplRes = await msPeopleSet(f.row.id, { set: a.people, add: a.add_person, remove: a.remove_person, role: a.role }); if (pplRes.error) return fail(pplRes.error); }
    if (!Object.keys(p).length) return ok({ ok: true, result: "changed", milestone: { ...milestoneOut(f.row), people: (await msPeopleOf([f.row.id]))[f.row.id] || [] }, people_added: pplRes!.added, people_removed: pplRes!.removed });
    {
      const start = w ? w.date : PPTime.milestoneDate(f.row), end = p.until !== undefined ? p.until : f.row.until ? String(f.row.until).slice(0, 10) : null;
      if (end && start && end < start) return fail("the end (until) is before the start (" + start + ")");
      const pk = p.peak !== undefined ? p.peak : f.row.peak ? String(f.row.peak).slice(0, 10) : null, pe = peakErr(pk, start, end, p.peak !== undefined ? p.peak_precision : f.row.peak_precision);
      if (pe) return fail(pe + (p.peak === undefined ? ": change the peak too (peak, or peak: null)" : ""));
    }
    const up = await db.from("milestones").update({ ...p, source: f.row.source === "proposed" ? whoAmI() : f.row.source, updated_at: new Date().toISOString() }).eq("id", f.row.id).eq("user_id", OWNER).select().single();
    if (up.error) return fail(up.error.message + (/colour/.test(up.error.message) ? COLOUR_HINT : ""));
    return ok({ ok: true, result: "changed", milestone: { ...milestoneOut(up.data), people: (await msPeopleOf([up.data.id]))[up.data.id] || [] }, people_added: pplRes ? pplRes.added : undefined, people_removed: pplRes ? pplRes.removed : undefined, was: { until: f.row.until ? String(f.row.until).slice(0, 10) : null, ongoing: !!f.row.ongoing, line: msLine(f.row), ...(a.shape !== undefined || a.peak !== undefined ? shapeOut(f.row) : {}) } });
  },
});
tool("habit", {
  description: "Habits count as time. add: a new habit (title; frequency daily, weekly with weekdays, or monthly with month_day; optional time, duration_minutes and pillar), with its own tick list. list: every habit with its schedule, duration (and whether it is a default), area, pause state and recent ticks. edit: change title, time, duration or schedule. pause: stop planning it (resume: true starts it again). done: tick it for a date (done: false unticks).",
  inputSchema: z.object({
    action: z.enum(["add", "list", "edit", "pause", "done"]), habit: z.string().max(160).optional().describe("id or title; not needed for add or list"),
    pillar: z.string().max(20).optional().describe("add: health, money, work, people, spirit or admin (planner works too)"),
    title: z.string().min(1).max(120).optional(), time: z.string().regex(CC_TIME, "HH:MM").optional(), duration_minutes: z.number().int().min(1).max(1440).optional(),
    frequency: z.enum(["daily", "weekly", "monthly"]).optional(), weekdays: z.array(z.enum(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"])).max(7).optional(), month_day: z.number().int().min(1).max(31).optional(),
    resume: z.boolean().optional(), date: DAY.optional().describe("for done: default today (Berlin)"), done: z.boolean().optional(),
  }),
  // deno-lint-ignore no-explicit-any
  handler: async (a: any) => {
    const T = PPTime, today = berlinToday();
    if (a.action === "list") {
      const raw = await timeRaw({ sleep: false }), ix = T.index(raw), from = T.add(today, -13);
      // deno-lint-ignore no-explicit-any
      const out = raw.habits.map((h: any) => {
        // deno-lint-ignore no-explicit-any
        const mine = raw.ticks.filter((t: any) => t.variable_id === h.tracker_variable_id && T.ticked(t.value)).map((t: any) => String(t.date).slice(0, 10)).sort();
        return { id: h.id, title: h.title, area: T.areaOfHabit(h, ix), frequency: h.frequency, weekdays: h.weekdays && h.weekdays.length ? h.weekdays : undefined, month_day: h.month_day || undefined, time: h.time_of_day ? String(h.time_of_day).slice(0, 5) : null,
          duration_minutes: h.duration_minutes, duration_is_default: h.duration_source === "default", paused: !!h.paused_at, ticks_last_14_days: mine.filter((d: string) => d >= from).length, last_tick: mine.length ? mine[mine.length - 1] : null, next: h.paused_at ? null : (T.habitDates(h, today, T.add(today, 31))[0] || null) };
      });
      return ok({ habits: out, note: "A habit counts as time on days it is ticked by hand, and as planned time on its scheduled days unless paused. The part inside the sleep window is not counted." });
    }
    if (a.action === "add") {   // Follow-up (4 Dec): habits can be added back by voice after the purge
      if (!a.title) return fail("a new habit needs a title");
      const freq = a.frequency || "daily";
      if (freq === "weekly" && !(a.weekdays || []).length) return fail("a weekly habit needs weekdays, e.g. [\"Mon\", \"Thu\"]");
      const pil = a.pillar ? PPPillars.parse(a.pillar) : null; if (a.pillar && !pil) return fail("unknown pillar \"" + a.pillar + "\"");
      const same = ((await owned("habits").eq("title", a.title)).data || []) as any[];
      if (same.length) return ok({ ok: true, result: "already there", habit: { id: same[0].id, title: same[0].title } });
      const v = await db.from("tracker_variables").insert({ user_id: OWNER, name: a.title, type: "boolean" }).select().single();
      if (v.error) return fail(v.error.message);
      // deno-lint-ignore no-explicit-any
      const row: Record<string, any> = { user_id: OWNER, title: a.title, priority: "P2", frequency: freq, weekdays: a.weekdays || [], month_day: a.month_day || null, time_of_day: a.time || null,
        duration_minutes: a.duration_minutes || null, duration_source: a.duration_minutes ? "set" : "default", tracker_variable_id: v.data.id, pillar: pil };
      const ins = await db.from("habits").insert(row).select().single();
      if (ins.error) return fail(ins.error.message);
      return ok({ ok: true, result: "added", habit: { id: ins.data.id, title: ins.data.title, frequency: freq, weekdays: row.weekdays.length ? row.weekdays : undefined, time: a.time || null, pillar: pil } });
    }
    const f = await timeFind("habits", a.habit, "habit", false);
    if (f.error) return fail(f.error);
    const h = f.row;
    if (a.action === "edit") {
      // deno-lint-ignore no-explicit-any
      const p: Record<string, any> = {};
      if (a.title !== undefined) p.title = a.title; if (a.time !== undefined) p.time_of_day = a.time; if (a.duration_minutes !== undefined) { p.duration_minutes = a.duration_minutes; p.duration_source = "set"; }
      if (a.frequency !== undefined) p.frequency = a.frequency; if (a.weekdays !== undefined) p.weekdays = a.weekdays; if (a.month_day !== undefined) p.month_day = a.month_day;
      if (!Object.keys(p).length) return fail("nothing to change");
      const up = await db.from("habits").update(p).eq("id", h.id).eq("user_id", OWNER); if (up.error) return fail(up.error.message + TIME_HINT);
      return ok({ ok: true, result: "changed", habit: p.title || h.title, changed: Object.keys(p).filter((k) => k !== "duration_source") });
    }
    if (a.action === "pause") {
      const up = await db.from("habits").update({ paused_at: a.resume ? null : new Date().toISOString() }).eq("id", h.id).eq("user_id", OWNER); if (up.error) return fail(up.error.message);
      return ok({ ok: true, result: a.resume ? "resumed" : "paused", habit: h.title });
    }
    const date = a.date || today; if (date > today) return fail("a habit can't be ticked for a future date");
    if (!h.tracker_variable_id) return fail("this habit has no daily-log line to tick");
    const up = await db.from("tracker_entries").upsert({ user_id: OWNER, date, variable_id: h.tracker_variable_id, value: a.done === false ? "false" : "true" }, { onConflict: "user_id,date,variable_id" });
    if (up.error) return fail(up.error.message);
    return ok({ ok: true, result: a.done === false ? "unticked" : "ticked", habit: h.title, date });
  },
});
// The Health page's "since" counters stay in health_milestones; a copy goes on the life timeline (kind health).
// deno-lint-ignore no-explicit-any
async function mirrorHealthMilestone(row: any) {
  try {
    if (!row || !row.id || !row.since_date) return;
    const p = { title: String(row.kind || "health").replace(/_/g, " ").replace(/^./, (c: string) => c.toUpperCase()), date: row.since_date, kind: "health", note: row.note || null, archived_at: row.archived_at || null, updated_at: new Date().toISOString() };
    const cur = await db.from("milestones").select("id").eq("user_id", OWNER).eq("legacy_table", "health_milestones").eq("legacy_id", row.id).maybeSingle();
    if (cur.data) await db.from("milestones").update(p).eq("id", cur.data.id);
    else await db.from("milestones").insert({ ...p, user_id: OWNER, source: "health", legacy_table: "health_milestones", legacy_id: row.id });
  } catch (_e) { /* the timeline copy is best effort; the Health counter is already saved */ }
}

// ============================ WORK V2: SIDES, PROJECTS, LINKS ============================
// Planner V2 step 4 (supabase/migrations/20261205*). The numbers come from PPWork (_shared/work.js), the same code
// as the Work page. Google work: titles, dates and status only; never amounts, never internal content.
// deno-lint-ignore no-explicit-any
const PPWork: any = (globalThis as any).PPWork;
const WORK_HINT = " (have the Work V2 migrations in supabase/migrations been run?)";
const PROJECT_LINK_KINDS = ["email", "document", "note", "task", "transaction", "event", "invoice"] as const;
const LINK_TABLE: Record<string, string> = { email: "comm_messages", document: "knowledge_items", note: "journal", task: "actions", transaction: "fin_transactions", event: "events", invoice: "fin_invoices" };
// deno-lint-ignore no-explicit-any
async function workRaw(withHours = true): Promise<any> {
  // deno-lint-ignore no-explicit-any
  const rows = async (q: any) => { const r = await q; return r.error ? [] : (r.data || []); };
  const own = (t: string, cols: string) => db.from(t).select(cols).eq("user_id", OWNER);
  const [projects, goals, actions, events, stats, links, milestones, invoices, accounts] = await Promise.all([
    rows(own("projects", "*").is("archived_at", null)), rows(own("goals", "id,title,category,pillar,second_pillars,side,archived_at,colour,map_icon,map_pos,created_at")),
    rows(own("actions", "id,title,date,time_of_day,duration_minutes,duration_source,category,pillar,second_pillars,recurrence,parent_type,parent_id,done,done_at,kind,someday,archived_at,notes_md,status,created_at,priority").is("archived_at", null)),
    rows(own("events", "id,title,date,time_of_day,duration_minutes,all_day,archived_at").is("archived_at", null)),
    rows(own("project_stats", "*")), rows(own("links", "id,from_kind,from_id,to_kind,to_id,archived_at").eq("from_kind", "project").is("archived_at", null)),
    rows(own("milestones", "id,title,date,year,month,sort_date,project_id,archived_at").not("project_id", "is", null).is("archived_at", null)),
    rows(own("fin_invoices", "id,project_id,title,client,due_on,due_precision,amount,status,archived_at").is("archived_at", null)),
    rows(own("comm_accounts", "id,provider,label,status,last_error,last_sync_at,archived_at")),
  ]);
  // deno-lint-ignore no-explicit-any
  const ids = (k: string) => links.filter((l: any) => l.to_kind === k).map((l: any) => l.to_id);
  const [messages, documents, notes] = await Promise.all([
    ids("email").length ? rows(own("comm_messages", "id,thread_key,thread_title,subject,from_name,from_addr,direction,sent_at,has_attachments").in("id", ids("email").slice(0, 300))) : Promise.resolve([]),
    ids("document").length ? rows(own("knowledge_items", "id,title,type,source,provider,web_url,created_at,remote_modified_at,archived_at").in("id", ids("document").slice(0, 300))) : Promise.resolve([]),
    rows(own("journal", "id,title,text,date,note_type,linked_objects,archived_at").is("archived_at", null)),
  ]);
  const today = berlinToday();
  // deno-lint-ignore no-explicit-any
  let hoursWeek: any = null;
  if (withHours) {
    try {
      const raw = await timeRaw(), T = PPTime, mon = T.monday(raw.today), h = T.hoursByArea(raw, mon, T.add(mon, 6));
      // deno-lint-ignore no-explicit-any
      const a = h.areas.find((x: any) => x.area === "Career");
      hoursWeek = { done: a ? a.hours : 0, planned: a ? a.planned_hours : 0, default_hours: a ? a.default_hours : 0 };
    } catch (_e) { hoursWeek = null; }
  }
  // deno-lint-ignore no-explicit-any
  const noteIds = ids("note"), linkedNotes = notes.filter((n: any) => noteIds.includes(n.id) || (Array.isArray(n.linked_objects) && n.linked_objects.some((o: any) => o && o.kind === "project")));
  return { today, projects, goals, actions, events, stats, links, milestones, invoices, accounts, messages, documents, notes: linkedNotes, hoursWeek };
}
// A project by id or title (exact first, then the only one that contains the words).
// deno-lint-ignore no-explicit-any
async function projectFind(key: string | undefined): Promise<{ row?: any; error?: string }> {
  if (!key) return { error: "say which project: its id or its title" };
  const all = (await owned("projects").is("archived_at", null)).data || [];
  // deno-lint-ignore no-explicit-any
  const byId = all.filter((r: any) => r.id === key); if (byId.length) return { row: byId[0] };
  const k = key.trim().toLowerCase();
  // deno-lint-ignore no-explicit-any
  let hit = all.filter((r: any) => String(r.title || "").toLowerCase() === k);
  // deno-lint-ignore no-explicit-any
  if (!hit.length) hit = all.filter((r: any) => String(r.title || "").toLowerCase().includes(k));
  if (!hit.length) return { error: "no project called \"" + key + "\"" };
  // deno-lint-ignore no-explicit-any
  if (hit.length > 1) return { error: "more than one project matches \"" + key + "\": " + hit.slice(0, 6).map((r: any) => r.title).join(", ") + ". Use the full title or the id." };
  return { row: hit[0] };
}
// V2.9.5: the Work week, with the owner's work days and hours from settings (muted days)
// deno-lint-ignore no-explicit-any
async function workWeek(weekOf?: string): Promise<any> {
  const raw = await workRaw(false);
  // deno-lint-ignore no-explicit-any
  let o: any = {};
  try { const st = ((await db.from("planner_settings").select("*").eq("user_id", OWNER).limit(1)).data || [])[0]; if (st) { const T = PPTime.settings(st); o = { workDays: T.workDays, workStart: T.workSet ? T.workStart : null, workEnd: T.workSet ? T.workEnd : null }; } } catch (_e) { o = {}; }
  return PPWork.week(raw, weekOf || raw.today, raw.today, o);
}
// deno-lint-ignore no-explicit-any
function workSide(p: any, goals: any[]): string | null { if (p.side) return p.side; const g = goals.find((x) => x.id === p.goal_id); return g && g.side ? g.side : null; }

tool("get_work", {
  description: "Work in one call: both sides (Google and ArdForm Geo) with their active projects (status, next deadline, open tasks), the next deadlines in date order and tasks due this week; for ArdForm Geo also linked income and open invoices. Plus hours on work this week (from Time) and the deadlines of the next 14 days. V2.9.5: view \"week\" (with week_of, any day of the week, default this week; weeks run Monday to Sunday, Berlin days) gives the Work page's Week instead: seven days with their work tasks (title, time, project, side, done), the overdue tasks from before that week (oldest first) and the open tasks without a date. A work task has Work as its pillar or as a second pillar. Google work: titles, dates and status only.",
  inputSchema: z.object({ view: z.enum(["overview", "week"]).optional(), week_of: DAY.optional().describe("any day in the week, YYYY-MM-DD; default this week") }),
  handler: async (a: { view?: string; week_of?: string }) => {
    if (a && a.view === "week") return ok(await workWeek(a.week_of));
    const raw = await workRaw();
    if (!raw.projects.length && !raw.goals.length) return fail("no projects found" + WORK_HINT);
    return ok(PPWork.overview(raw, raw.today, raw.hoursWeek));
  },
});
tool("get_project", {
  description: "One project in the standard template: header (side, status, dates, client, second pillars), info bar, and the tabs in short: overview (goal, description, milestones, key links), tasks (open, waiting, done; events), linked emails (with the mail sync state), documents and notes. Google projects never carry amounts.",
  inputSchema: z.object({ project: z.string().max(200).describe("id or title") }),
  handler: async (a: { project: string }) => {
    const f = await projectFind(a.project); if (f.error) return fail(f.error);
    const raw = await workRaw(false), M = PPWork.project(raw, f.row.id, raw.today);
    if (!M) return fail("that project could not be read");
    // deno-lint-ignore no-explicit-any
    return ok({ ...M, tasks: { open: M.tasks.open, waiting: M.tasks.waiting, done_count: M.tasks.done.length, done_recent: M.tasks.done.slice(0, 5), events: M.tasks.events } });
  },
});
tool("project", {
  description: "Add, edit or archive a project with the standard template fields: title, side (google or ardform for Work), status (active, waiting, paused, done), start_date, end_date, due, client, aim, summary, key_links, info_fields, pillar, second_pillars, goal, colour (a name, #RRGGBB, or darker / lighter: \"make ArdForm a darker orange\"; the reply echoes the colour). A project shows on Admin when its pillar is Admin or Admin is one of its second pillars; a project with no pillar anywhere lands on Admin. Google work: titles, dates and status only, no internal content and no amounts.",
  inputSchema: z.object({
    action: z.enum(["add", "edit", "archive"]), project: z.string().max(200).optional().describe("for edit and archive: id or title"),
    title: z.string().min(1).max(160).optional(), due: DAY.nullable().optional(), goal: z.string().max(200).optional().describe("goal id or title to file it under"),
    pillar: z.string().max(20).optional(), second_pillars: z.array(z.string().max(20)).max(5).optional(), ...PROJECT_EXTRA,
  }),
  // deno-lint-ignore no-explicit-any
  handler: async (a: any) => {
    const goals = ((await owned("goals")).data || []) as any[];
    // deno-lint-ignore no-explicit-any
    let goal: any = null;
    if (a.goal) { goal = goals.find((g) => g.id === a.goal) || goals.filter((g) => !g.archived_at && String(g.title).toLowerCase().includes(String(a.goal).toLowerCase()))[0]; if (!goal) return fail("no goal called \"" + a.goal + "\""); }
    let pillar: string | null | undefined = a.pillar !== undefined ? PPPillars.parse(a.pillar) : undefined;
    if (a.pillar !== undefined && !pillar) return fail("unknown pillar; use health, money, time, work, people, spirit or plills");
    const seconds = Array.isArray(a.second_pillars) ? a.second_pillars.map((x: string) => PPPillars.parse(x)) : undefined;
    if (seconds && seconds.some((x: string | null) => !x)) return fail("unknown pillar in second_pillars");
    if (a.action === "add") {
      if (!a.title) return fail("a new project needs a title");
      if (!goal && a.side) goal = goals.find((g) => g.side === a.side && !g.archived_at) || null;
      if (!pillar && (a.side || (goal && goal.pillar === "work"))) pillar = "work";
      const dup = ((await owned("projects").is("archived_at", null).eq("title", a.title)).data || [])[0];
      if (dup) return ok({ ok: true, result: "already there", id: dup.id, title: dup.title });
      const { p, notes } = projectPatch(a, a.side || (goal && goal.side) || null);
      const row = { ...p, user_id: OWNER, title: a.title, priority: "P2", goal_id: goal ? goal.id : null, due: a.due ?? null, pillar: pillar || (goal ? goal.pillar : null), second_pillars: seconds || [],
        categories: [PPPillars.areaFor(pillar || (goal && goal.pillar)) || (goal && goal.category) || "Career"].filter(Boolean),
        info_fields: p.info_fields || ((p.side || (goal && goal.side)) === "ardform" ? ["status", "client", "hours", "money", "progress"] : (p.side || (goal && goal.side)) === "google" ? ["status", "client", "hours", "progress"] : []) };
      if (!row.side && goal && goal.side) row.side = goal.side;
      const ins = await db.from("projects").insert(row).select().single();
      if (ins.error) return fail(ins.error.message + WORK_HINT);
      return ok({ ok: true, result: "added", id: ins.data.id, title: ins.data.title, side: ins.data.side, status: ins.data.status, colour: ins.data.colour ?? null, pillar: ins.data.pillar, notes: notes.length ? notes : undefined });
    }
    const f = await projectFind(a.project); if (f.error) return fail(f.error);
    if (a.action === "archive") {
      const up = await db.from("projects").update({ archived_at: new Date().toISOString() }).eq("id", f.row.id).eq("user_id", OWNER); if (up.error) return fail(up.error.message);
      return ok({ ok: true, result: "archived", project: f.row.title });
    }
    if (a.colour !== undefined) a._colour = await colourFor("project", f.row.id, a.colour);
    a._curWidth = f.row.card_width ?? null;   // V2.9.3: wider / narrower from its width now
    const { p, notes } = projectPatch(a, workSide(f.row, goals));
    if (a.title !== undefined) p.title = a.title; if (a.due !== undefined) p.due = a.due; if (goal) p.goal_id = goal.id;
    if (pillar !== undefined) p.pillar = pillar; if (seconds !== undefined) p.second_pillars = seconds.filter((x: string) => x !== (pillar || f.row.pillar));
    if (p.side && !f.row.pillar && pillar === undefined) p.pillar = "work";
    if (p.side === "google" && !Array.isArray(p.info_fields) && Array.isArray(f.row.info_fields) && f.row.info_fields.includes("money")) p.info_fields = f.row.info_fields.filter((x: string) => x !== "money");
    if (!Object.keys(p).length) return fail("nothing to change");
    const end = p.end_date !== undefined ? p.end_date : f.row.end_date, start = p.start_date !== undefined ? p.start_date : f.row.start_date;
    if (end && start && String(end) < String(start)) return fail("the end is before the start");
    const up = await db.from("projects").update(p).eq("id", f.row.id).eq("user_id", OWNER).select().single();
    if (up.error) return fail(up.error.message + WORK_HINT);
    return ok({ ok: true, result: "changed", id: up.data.id, title: up.data.title, side: up.data.side, status: up.data.status, changed: Object.keys(p), colour: up.data.colour ?? null, colour_said: a._colour && !a._colour.error ? a._colour.said : undefined, width: p.card_width !== undefined ? up.data.card_width ?? null : undefined, pillar: up.data.pillar, second_pillars: up.data.second_pillars, notes: notes.length ? notes : undefined });
  },
});
tool("link_to_project", {
  description: "Link an email, document, note, task, event, transaction or invoice to a project (or unlink: true). A task without a project becomes the project's task in the Command Center; a task that already has one is linked as a second project. Transactions and invoices cannot be linked to Google work. The journal is never changed: a note is only linked.",
  inputSchema: z.object({ kind: z.enum(PROJECT_LINK_KINDS), item: z.string().uuid().describe("the item's id"), project: z.string().max(200).describe("project id or title"), unlink: z.boolean().optional() }),
  handler: async (a: { kind: string; item: string; project: string; unlink?: boolean }) => {
    const f = await projectFind(a.project); if (f.error) return fail(f.error);
    const goals = ((await owned("goals").select("id,side")).data || []) as any[], side = workSide(f.row, goals);
    if (side === "google" && (a.kind === "transaction" || a.kind === "invoice") && !a.unlink) return fail("Google work carries no amounts: transactions and invoices are not linked to Google projects");
    const table = LINK_TABLE[a.kind], it = await db.from(table).select("*").eq("id", a.item).eq("user_id", OWNER).maybeSingle();
    if (!it.data) return fail("no " + a.kind + " with that id");
    if (a.unlink) {
      const live = await db.from("links").select("id").eq("user_id", OWNER).eq("from_kind", "project").eq("from_id", f.row.id).eq("to_kind", a.kind).eq("to_id", a.item).is("archived_at", null);
      if (live.error) return fail(live.error.message + WORK_HINT);
      const gone = (live.data || []).map((x: { id: string }) => x.id);
      if (gone.length) { const up = await db.from("links").update({ archived_at: new Date().toISOString() }).in("id", gone).eq("user_id", OWNER); if (up.error) return fail(up.error.message); }
      const up = { data: gone };
      if (a.kind === "task" && it.data.parent_type === "project" && it.data.parent_id === f.row.id) return ok({ ok: true, result: "kept", note: "this task belongs to the project in the Command Center; move it there to take it out" });
      return ok({ ok: true, result: (up.data || []).length ? "unlinked (archived)" : "was not linked", project: f.row.title });
    }
    if (a.kind === "task" && (it.data.parent_type === "none" || !it.data.parent_id)) {
      const up = await db.from("actions").update({ parent_type: "project", parent_id: f.row.id }).eq("id", a.item).eq("user_id", OWNER);
      if (up.error) return fail(up.error.message);
      return ok({ ok: true, result: "now a task of the project", project: f.row.title, task: it.data.title });
    }
    if (a.kind === "task" && it.data.parent_type === "project" && it.data.parent_id === f.row.id) return ok({ ok: true, result: "already the project's task", project: f.row.title });
    if (a.kind === "invoice" && !it.data.project_id) await db.from("fin_invoices").update({ project_id: f.row.id }).eq("id", a.item).eq("user_id", OWNER);
    const have = await db.from("links").select("id").eq("user_id", OWNER).eq("from_kind", "project").eq("from_id", f.row.id).eq("to_kind", a.kind).eq("to_id", a.item).is("archived_at", null).limit(1);
    if ((have.data || []).length) return ok({ ok: true, result: "already linked", project: f.row.title });
    const ins = await db.from("links").insert({ user_id: OWNER, from_kind: "project", from_id: f.row.id, to_kind: a.kind, to_id: a.item, added_by: whoAmI() }).select("id").single();
    if (ins.error && /duplicate|unique/i.test(ins.error.message)) return ok({ ok: true, result: "already linked", project: f.row.title });
    if (ins.error) return fail(ins.error.message + WORK_HINT);
    return ok({ ok: true, result: "linked", project: f.row.title, kind: a.kind, title: it.data.subject || it.data.title || null });
  },
});

// ============================ PEOPLE V2: CONNECTION, BANDS, PHOTOS ============================
// People redesign (supabase/migrations/20261210009*). Every score comes from PPPeopleScore (_shared/people.js), the
// same code the People page uses: score = 0.50 tie + 0.25 tone + 0.25 contact; bands inner / close / good / wider.
// Notes are read only to count positive, neutral and strained mentions: no note text ever leaves these tools, and
// "Your view" (person_profile_notes) is never read.
// deno-lint-ignore no-explicit-any
const PPPeopleScore: any = (globalThis as any).PPPeopleScore;
const BAND_KEYS = ["inner", "close", "good", "wider"] as const;
async function peopleRaw() {
  const today = berlinToday();
  const [pe, jo, si] = await Promise.all([
    owned("people").is("archived_at", null).limit(3000),
    db.from("journal").select("date,title,text,sentiment,linked_objects,archived_at").eq("user_id", OWNER).is("archived_at", null).gte("date", addDays(today, -400)).limit(20000),
    db.from("person_situations").select("person_id,noted_on,text,mood,archived_at,created_at").eq("user_id", OWNER).is("archived_at", null).limit(10000),
  ]);
  if (pe.error) throw new Error(pe.error.message);
  return { today, people: pe.data || [], notes: jo.error ? [] : (jo.data || []), sits: si.error ? [] : (si.data || []) };
}
tool("explain_connection", {
  description: "Why someone sits where they do on the People constellation, in one sentence, plus the numbers: their band (inner, close, good, wider, outer), whether the owner pinned it, the score in use (0-100), the owner's own score if set (score_set_by_you, it wins), the calculated score and its three parts (tie, tone from mentions in notes and situation notes, contact). Never quotes notes.",
  inputSchema: z.object({ person: PERSON_REF }),
  handler: async (a: { person: string }) => {
    const f = await findPerson(a.person); if (!f.person) return fail(f.error!);
    const raw = await peopleRaw(), all = PPPeopleScore.all(raw.people, raw.notes, raw.sits, raw.today), r = all[f.person.id] || PPPeopleScore.compute(f.person, [], raw.today);
    const p = f.person, e = PPPeopleScore.effective(p, r), band = e.band || p.band_pin || p.band || r.band, BN = ["", "inner", "close", "good", "wider", "outer"];
    return ok({ person: p.name, sentence: PPPeopleScore.explain(p, r), band: BN[band] || BAND_KEYS[band - 1], pinned: !!p.band_pin, score: e.score, score_set_by_you: e.manual ? e.score : null, score_source: e.source, calculated_score: r.score, score_alone_says: BAND_KEYS[r.band - 1],
      parts: { tie: r.parts.tie, tone: r.parts.tone, contact: r.parts.contact }, tie_type: r.tieType, tone: r.toneWord, mentions_90_days: { positive: r.pos, neutral: r.neu, strained: r.neg },
      days_since_contact_or_mention: r.daysSince, in_band_since: p.band_since || null });
  },
});
tool("pin_band", {
  description: "Pin someone to a band on the People constellation by voice, e.g. 'keep Sam in my inner circle'. band: inner, close, good or wider; 'unpin' lets the score decide again. A pin always wins over the score and is marked on the map. The move is kept in the band history.",
  inputSchema: z.object({ person: PERSON_REF, band: z.enum(["inner", "close", "good", "wider", "unpin"]) }),
  handler: async (a: { person: string; band: string }) => {
    const f = await findPerson(a.person); if (!f.person) return fail(f.error!);
    const p = f.person, today = berlinToday();
    if (a.band === "unpin") {
      const { error } = await db.from("people").update({ band_pin: null, band_pinned_at: null }).eq("id", p.id).eq("user_id", OWNER);
      if (error) return fail(error.message);
      return ok({ ok: true, person: p.name, pinned: false, band: p.band ? BAND_KEYS[p.band - 1] : null, note: "The score decides again; the person moves at most one band at a time." });
    }
    const b = BAND_KEYS.indexOf(a.band as typeof BAND_KEYS[number]) + 1;
    const patch: Record<string, unknown> = { band_pin: b, band_pinned_at: new Date().toISOString() };
    if (p.band !== b) { patch.band = b; patch.band_since = today; }
    const { error } = await db.from("people").update(patch).eq("id", p.id).eq("user_id", OWNER);
    if (error) return fail(error.message);
    if (p.band !== b) await db.from("person_band_history").insert({ user_id: OWNER, person_id: p.id, from_band: p.band || null, to_band: b, reason: "pin", changed_on: today, score: p.connection_score ?? null });
    return ok({ ok: true, person: p.name, pinned: true, band: a.band, moved: p.band !== b });
  },
});
async function peopleStatNow() {
  const raw = await peopleRaw(), st = PPPeopleScore.stat(raw.people, raw.notes, raw.sits, raw.today);
  return { stat: PPPillars.peopleStat(st), say: PPPeopleScore.say(st) };
}
tool("get_people_stat", {
  description: "The People stat in short: how the close circle (people in the inner and close bands) feels, positive, neutral or strained, with a trend against 30 days ago and the counts. 'say' is one or two sentences for 'how's my circle doing?': no names, no notes.",
  inputSchema: z.object({}),
  handler: async () => { const s = await peopleStatNow(); return ok({ ...s.stat, say: s.say, ...(await scoreBits("people")) }); },
});
const PHOTO_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
tool("person_photo", {
  description: "Someone's photo on the People page (private storage). action get: a link to it, valid for an hour. action set: store a picture from an https image_url (JPEG, PNG or WebP, at most 300 KB; it is shown cropped to a circle; the page's own upload also resizes to 256 px). action remove: take the photo off the person (the file is kept, never deleted).",
  inputSchema: z.object({ person: PERSON_REF, action: z.enum(["get", "set", "remove"]), image_url: z.string().url().optional().describe("for set: an https link to the picture") }),
  handler: async (a: { person: string; action: string; image_url?: string }) => {
    const f = await findPerson(a.person); if (!f.person) return fail(f.error!);
    const p = f.person;
    if (a.action === "get") {
      if (!p.photo_path) return ok({ person: p.name, photo: null, note: "No photo yet. Add one on their People panel, or pass action set with an image_url." });
      const s = await db.storage.from("people-photos").createSignedUrl(p.photo_path, 3600);
      if (s.error) return fail(s.error.message);
      return ok({ person: p.name, url: s.data.signedUrl, expires_in_seconds: 3600 });
    }
    if (a.action === "remove") {
      const { error } = await db.from("people").update({ photo_path: null }).eq("id", p.id).eq("user_id", OWNER);
      if (error) return fail(error.message);
      return ok({ ok: true, person: p.name, photo: null, note: "Taken off the person; the file stays in storage." });
    }
    if (!a.image_url || !/^https:\/\//i.test(a.image_url)) return fail("Pass image_url, an https link to a JPEG, PNG or WebP picture.");
    let res: Response; try { res = await fetch(a.image_url, { redirect: "follow" }); } catch (e) { return fail("Could not fetch the picture: " + String((e as Error).message || e)); }
    if (!res.ok) return fail("Could not fetch the picture (HTTP " + res.status + ").");
    const type = String(res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase(), ext = PHOTO_TYPES[type];
    if (!ext) return fail("That link is not a JPEG, PNG or WebP picture.");
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > 307200) return fail("The picture is larger than 300 KB. Use a smaller one, or upload it on the People panel (it is resized there).");
    const path = OWNER + "/" + p.id + "-" + Date.now() + "." + ext;
    const up = await db.storage.from("people-photos").upload(path, buf, { contentType: type, upsert: false });
    if (up.error) return fail(up.error.message);
    const { error } = await db.from("people").update({ photo_path: path }).eq("id", p.id).eq("user_id", OWNER);
    if (error) return fail(error.message);
    return ok({ ok: true, person: p.name, photo: "saved", note: "Shown in a circle everywhere on the People page." });
  },
});

// ============================ SPIRIT: MOOD, LIFE FORCE, DAY CARDS, EXPERIENCES ============================
// Spirit pillar (supabase/migrations/20261211010*). Every number comes from PPSpirit (_shared/spirit.js), the same code
// the Spirit page uses. The journal is the owner's: suggest_journal only stores a draft, and a draft becomes a journal
// entry only when the owner accepts it (journal_suggestion accept with owner_said_yes, or on the page).
// deno-lint-ignore no-explicit-any
const PPSpirit: any = (globalThis as any).PPSpirit;
const EMOTION = z.enum(["happy", "calm", "sad", "angry", "anxious", "tired", "overwhelmed"]);
const EXP_TYPE = z.enum(["travel", "concert", "event", "nice", "inspiration"]);
async function spiritRaw(fromDays = 400) {
  const today = berlinToday(), from = addDays(today, -fromDays);
  const rows = async (q: any) => { const r = await q; return r.error ? [] : (r.data || []); };
  const [moods, checkins, summaries, journal, experiences, settings, health, milestones, chapters] = await Promise.all([
    rows(db.from("day_moods").select("date,amplitude,emotion,emotion2,status,source,archived_at").eq("user_id", OWNER).is("archived_at", null).gte("date", from)),
    rows(db.from("health_checkins").select("*").eq("user_id", OWNER).gte("date", from)),
    rows(db.from("day_summaries").select("date,cards,archived_at").eq("user_id", OWNER).is("archived_at", null).gte("date", from)),
    rows(db.from("journal").select("date,sentiment,note_type,archived_at").eq("user_id", OWNER).is("archived_at", null).gte("date", from)),
    rows(db.from("experiences").select("*").eq("user_id", OWNER).is("archived_at", null)),
    rows(db.from("spirit_settings").select("*").eq("user_id", OWNER).limit(1)),
    rows(db.from("health_daily").select("date,sleep_score,stress_avg,archived_at").eq("user_id", OWNER).is("archived_at", null).gte("date", from)),
    // V2.7: the Spirit curve (PPSpirit.curve) also reads the Spirit highs and lows, with their stretches
    rows(db.from("milestones").select("id,title,date,year,month,until,ongoing,direction,strength,shape,peak,peak_precision,archived_at").eq("user_id", OWNER).is("archived_at", null).not("direction", "is", null)),
    rows(db.from("life_chapters").select("id,title,start_date,end_date,direction,strength,shape,peak,peak_precision,archived_at").eq("user_id", OWNER).is("archived_at", null).not("direction", "is", null)),
  ]);
  return { today, moods, checkins, summaries, journal, experiences, settings: settings[0] || null, health, milestones, chapters };
}
tool("suggest_journal", {
  description: "Suggest a journal entry for a day. It is stored as a draft that shows on the Spirit page with [ Add to journal ] and [ Dismiss ]; it becomes a journal entry ONLY when the owner accepts it (on the page, or by saying yes, then journal_suggestion accept). Never write to the journal directly.",
  inputSchema: z.object({ day: DAY.optional().describe("defaults to today (Berlin)"), text: z.string().min(3).max(4000), title: z.string().max(120).optional() }),
  handler: async (a: { day?: string; text: string; title?: string }) => {
    const r = await db.from("journal_suggestions").insert({ user_id: OWNER, date: a.day || berlinToday(), text: a.text.trim(), title: a.title?.trim() || null, status: "pending", source: "claude" }).select("id,date").single();
    if (r.error) return fail(r.error.message);
    return ok({ ok: true, id: r.data.id, date: r.data.date, status: "pending", note: "Shown on Spirit as a suggestion. Ask the owner; only a yes adds it to the journal." });
  },
});
tool("journal_suggestion", {
  description: "Journal suggestions: list the pending ones, accept one (only after the owner said yes in this conversation; pass owner_said_yes: true), or dismiss one. Without an id, accept and dismiss act on the newest pending suggestion.",
  inputSchema: z.object({ action: z.enum(["list", "accept", "dismiss"]), id: z.string().optional(), owner_said_yes: z.boolean().optional().describe("required for accept: true only when the owner just said yes to adding it") }),
  handler: async (a: { action: string; id?: string; owner_said_yes?: boolean }) => {
    const pend = await db.from("journal_suggestions").select("*").eq("user_id", OWNER).eq("status", "pending").is("archived_at", null).order("created_at", { ascending: false }).limit(50);
    if (pend.error) return fail(pend.error.message);
    // deno-lint-ignore no-explicit-any
    const list = (pend.data || []) as any[];
    if (a.action === "list") return ok({ pending: list.map((s) => ({ id: s.id, date: s.date, title: s.title, words: String(s.text).split(/\s+/).length })) });
    const s = a.id ? list.find((x) => x.id === a.id) : list[0];
    if (!s) return fail(a.id ? "No pending suggestion with that id." : "There is no pending journal suggestion.");
    const now = new Date().toISOString();
    if (a.action === "dismiss") {
      const u = await db.from("journal_suggestions").update({ status: "dismissed", decided_at: now }).eq("id", s.id).eq("user_id", OWNER);
      return u.error ? fail(u.error.message) : ok({ ok: true, dismissed: s.id });
    }
    if (a.owner_said_yes !== true) return fail("Ask the owner first. A suggestion becomes a journal entry only after they say yes; then call accept with owner_said_yes: true.");
    const j = await db.from("journal").insert({ user_id: OWNER, date: s.date, text: s.text, title: s.title, note_type: "reflection", source: "claude", categories: [] }).select("id").single();
    if (j.error) return fail(j.error.message);
    await db.from("journal_suggestions").update({ status: "accepted", decided_at: now, journal_id: j.data.id }).eq("id", s.id).eq("user_id", OWNER);
    return ok({ ok: true, accepted: s.id, journal_id: j.data.id, date: s.date });
  },
});
tool("mood", {
  description: "Set or correct one day's mood. amplitude: -2 low, -1 somewhat low, 0 neutral, 1 good, 2 very good. emotion (one word): happy, calm, sad, angry, anxious, tired or overwhelmed, plus an optional emotion2. Use it when the owner says how a day was or corrects a guess ('that day was tired, not sad'): it is stored as confirmed and wins over guesses. Only the fields you pass change.",
  inputSchema: z.object({ day: DAY.optional().describe("defaults to today (Berlin)"), amplitude: z.number().int().min(-2).max(2).optional(), emotion: EMOTION.optional(), emotion2: EMOTION.nullable().optional(), note: z.string().max(300).optional(), clear: z.boolean().optional().describe("true: forget the owner's setting for that day (guesses show again)") }),
  // deno-lint-ignore no-explicit-any
  handler: async (a: any) => {
    const date = a.day || berlinToday(), now = new Date().toISOString();
    const cur = await db.from("day_moods").select("*").eq("user_id", OWNER).eq("date", date).is("archived_at", null).maybeSingle();
    if (cur.error) return fail(cur.error.message);
    if (a.clear) { if (cur.data) await db.from("day_moods").update({ archived_at: now }).eq("id", cur.data.id).eq("user_id", OWNER); return ok({ ok: true, date, cleared: !!cur.data }); }
    const f: Record<string, unknown> = { status: "confirmed", updated_at: now };
    for (const k of ["amplitude", "emotion", "emotion2", "note"]) if (a[k] !== undefined) f[k] = a[k];
    if (Object.keys(f).length === 2) return fail("Pass amplitude and/or emotion.");
    const r = cur.data ? await db.from("day_moods").update(f).eq("id", cur.data.id).eq("user_id", OWNER) : await db.from("day_moods").insert({ user_id: OWNER, date, source: "claude", ...f });
    if (r.error) return fail(r.error.message);
    const raw = await spiritRaw(3), m = PPSpirit.mood(PPSpirit.index(raw)[date]);
    return ok({ ok: true, date, mood: m ? { amplitude: m.amplitude, word: m.word, emotion: m.emotion, emotion2: m.emotion2, confirmed: !m.guessed } : null });
  },
});
tool("experience", {
  description: "The experiences log that fills life force. action add: date (or date and end_date), title, type (travel, concert, event, nice = a nice thing such as an outing or a good evening, inspiration = a talk, a book, an idea), size (small, medium, big), place, people (names or ids), note; a future date or status planned marks a plan (it shows ahead and counts once it happens). edit: id plus the fields to change. archive: id (kept, never deleted). tune: half_life_days and/or boosts (travel_base, travel_per_day, travel_max, concert, event, nice, inspiration, small, medium, big). list: recent and planned.",
  inputSchema: z.object({ action: z.enum(["add", "edit", "archive", "tune", "list"]), id: z.string().optional(), date: DAY.optional(), end_date: DAY.nullable().optional(), title: z.string().min(1).max(160).optional(), type: EXP_TYPE.optional(),
    size: z.enum(["small", "medium", "big"]).optional(), status: z.enum(["done", "planned"]).optional(), place: z.string().max(160).nullable().optional(), people: z.array(z.string()).max(20).optional(), note: z.string().max(600).nullable().optional(), artists: z.array(z.string().min(1).max(120)).max(40).optional().describe("V2.8: the artists a concert or festival had, so Music links them"),
    half_life_days: z.number().min(3).max(180).optional(), boosts: z.record(z.number().min(0).max(100)).optional() }),
  // deno-lint-ignore no-explicit-any
  handler: async (a: any) => {
    const today = berlinToday(), now = new Date().toISOString();
    if (a.action === "list") {
      const r = await db.from("experiences").select("id,date,end_date,title,type,size,status,place,artists").eq("user_id", OWNER).is("archived_at", null).order("date", { ascending: false }).limit(40);
      return r.error ? fail(r.error.message) : ok({ experiences: r.data });
    }
    if (a.action === "tune") {
      const cur = await db.from("spirit_settings").select("*").eq("user_id", OWNER).maybeSingle();
      const boosts = Object.assign({}, (cur.data && cur.data.boosts) || {}, a.boosts || {});
      const row = { user_id: OWNER, half_life_days: a.half_life_days ?? (cur.data ? cur.data.half_life_days : PPSpirit.DEFAULTS.half_life_days), boosts, updated_at: now };
      const r = await db.from("spirit_settings").upsert(row, { onConflict: "user_id" });
      return r.error ? fail(r.error.message) : ok({ ok: true, settings: PPSpirit.settings(row) });
    }
    const people: string[] = [];
    for (const p of a.people || []) { const f = await findPerson(p); if (!f.person) return fail(f.error!); people.push(f.person.id); }
    if (a.action === "add") {
      if (!a.title || !a.type) return fail("Pass at least title and type.");
      const date = a.date || today, row: Record<string, unknown> = { user_id: OWNER, date, end_date: a.end_date || null, title: a.title.trim(), type: a.type, size: a.size || (a.type === "travel" ? "big" : a.type === "inspiration" ? "small" : "medium"),
        status: a.status || (date > today ? "planned" : "done"), place: a.place || null, people, note: a.note || null, source: "claude" };
      if (a.artists) row.artists = a.artists.map((x: string) => x.trim()).filter(Boolean);
      const r = await db.from("experiences").insert(row).select("id").single();
      if (r.error) return fail(r.error.message);
      return ok({ ok: true, id: r.data.id, status: row.status, boost: Math.round(PPSpirit.boost(row, PPSpirit.settings(null))) });
    }
    if (!a.id) return fail("Pass the experience id (experience list shows them).");
    if (a.action === "archive") { const r = await db.from("experiences").update({ archived_at: now }).eq("id", a.id).eq("user_id", OWNER); return r.error ? fail(r.error.message) : ok({ ok: true, archived: a.id }); }
    const f: Record<string, unknown> = { updated_at: now };
    for (const k of ["date", "end_date", "title", "type", "size", "status", "place", "note"]) if (a[k] !== undefined) f[k] = a[k];
    if (a.artists) f.artists = a.artists.map((x: string) => x.trim()).filter(Boolean);
    if (a.people) f.people = people;
    const r = await db.from("experiences").update(f).eq("id", a.id).eq("user_id", OWNER);
    return r.error ? fail(r.error.message) : ok({ ok: true, changed: Object.keys(f).filter((k) => k !== "updated_at") });
  },
});
async function spiritStatNow() { const raw = await spiritRaw(); const st = PPSpirit.stat(raw, raw.today); return { stat: PPPillars.spiritStat(st), say: PPSpirit.say(st), st, stretches: spiritStretches(raw) }; }
/* V2.9.3: the Spirit highs and lows that last (milestones with until or ongoing, Spirit chapters), with their shape: what
   shapes the curve where no daily mood is logged. Titles and dates only, no values. */
// deno-lint-ignore no-explicit-any
function spiritStretches(raw: any) {
  // deno-lint-ignore no-explicit-any
  const pk: Record<string, any> = {}; (raw.milestones || []).concat(raw.chapters || []).forEach((r: any) => { pk[r.id] = r; });
  // deno-lint-ignore no-explicit-any
  return PPSpirit.moments(raw.milestones, raw.chapters).filter((m: any) => m.stretch).map((m: any) => ({ id: m.id, title: m.title, from: (raw.chapters || []).some((c: any) => c.id === m.id) ? "chapter" : "milestone", direction: m.dir > 0 ? "high" : "low", strength: m.amp, start: m.start, end: m.end, ongoing: m.ongoing, ...shapeOut(pk[m.id] || {}) }))
    .sort((a: { start: string }, b: { start: string }) => a.start < b.start ? -1 : 1);
}
tool("get_spirit_stat", {
  description: "The Spirit stat (V2.9.3: stretches lists the Spirit highs and lows that last, with shape flat|fading|building and peak): mood over the past week (average amplitude as low, neutral or good, the main emotion, a short summary in words, trend), life force today (0-100, trend, days since the last experience) and V2.7 curve: the Spirit curve the Life timeline and the Spirit page draw (today and the 7-day average from -1 to +1, 0 = baseline, with a word; from_mood is how much of it the daily mood sets, the rest is the high and low moments; V2.9.1: where mood is logged it leads and a low or high stretch only pulls gently, and the word never contradicts the recent logged days). 'say' is one or two gentle sentences for 'how am I doing?'. No journal text.",
  inputSchema: z.object({}),
  handler: async () => { const s = await spiritStatNow(); return ok({ ...s.stat, say: s.say, stretches: s.stretches, ...(await scoreBits("spirit")) }); },
});
tool("explain_life_force", {
  description: "Why life force is where it is today, in one sentence ('Life force 62: the concert and the talk are fading; nothing new for 18 days'), plus the experiences that still count, with what each adds now, and the settings (half-life, boosts).",
  inputSchema: z.object({ day: DAY.optional() }),
  handler: async (a: { day?: string }) => {
    const raw = await spiritRaw(), d = a.day || raw.today, set = PPSpirit.settings(raw.settings), lf = PPSpirit.lifeForce(raw.experiences, d, set);
    return ok({ day: d, sentence: PPSpirit.explain(lf), value: lf ? lf.value : null, trend: PPSpirit.lifeTrend(raw.experiences, d, set), counting: lf ? lf.parts.filter((p: { now: number }) => p.now >= 0.5).slice(0, 8) : [], settings: set });
  },
});

// ============================ SPIRIT: MUSIC (V2.8) ============================
// Spotify plays (music_plays: recently played every two hours, plus the uploaded history), read through music_stats
// (the same numbers the Music page shows) and PPMusic (_shared/music.js, the same code as the page).
// deno-lint-ignore no-explicit-any
const PPMusic: any = (globalThis as any).PPMusic;
async function musicPlaysBetween(fromIso: string, toIso: string, artist?: string) {
  // deno-lint-ignore no-explicit-any
  let out: any[] = [];
  for (let from = 0; from < 20000; from += 1000) {
    let q = db.from("music_plays").select("played_at,track_key,track_name,artist_names,album_name,ms_played,duration_ms").eq("user_id", OWNER).is("archived_at", null).gte("played_at", fromIso).lte("played_at", toIso);
    if (artist) q = q.contains("artist_names", [artist]);
    const r = await q.order("played_at").range(from, from + 999);
    if (r.error) throw new Error(r.error.message);
    out = out.concat(r.data || []); if (!r.data || r.data.length < 1000) break;
  }
  return out;
}
async function musicSync() {
  const r = await db.from("sync_status").select("last_ok_at,last_failed_at,reason,fail_streak,meta").eq("user_id", OWNER).eq("service", "spotify").maybeSingle();
  const s = r.data; if (!s) return { connected: false, note: "Spotify is not connected yet (Settings › Music)." };
  const failing = !!(s.last_failed_at && (!s.last_ok_at || s.last_failed_at > s.last_ok_at));
  return { connected: !!(s.meta && s.meta.connected_at), last_sync: s.last_ok_at, notice: failing ? s.reason : undefined, history_upload: s.meta ? s.meta.history_upload : undefined };
}
tool("get_music", {
  description: "Music from Spotify (Spirit › Music). With no artist and no day: the top artists, tracks and albums for a period (week = this week, month, year, last7, last30, all; or from/to dates) with plays and hours, the genres, when you listen (hours of the day, weekdays) and new discoveries. day: what was played that day (Berlin time), in order, with the day's top artists. artist: that artist's history (plays per month, first and last play, top tracks) and the concerts or festivals linked to them, with the plays in the 30 days before and after. Every answer has a 'say' sentence and the sync status. A play counts from 30 seconds.",
  inputSchema: z.object({ period: z.enum(["week", "month", "year", "last7", "last30", "all"]).optional(), from: DAY.optional(), to: DAY.optional(), day: DAY.optional(), artist: z.string().min(1).max(120).optional(), limit: z.number().int().min(1).max(50).optional() }),
  // deno-lint-ignore no-explicit-any
  handler: async (a: any) => {
    const today = berlinToday(), sync = await musicSync();
    if (a.artist) {
      const nm = await db.from("music_artists").select("name,genres,first_played_at").eq("user_id", OWNER).ilike("name", String(a.artist).replace(/[%_]/g, "")).limit(1);
      const name = nm.data && nm.data[0] ? nm.data[0].name : String(a.artist).trim();
      const [plays, ex] = await Promise.all([musicPlaysBetween("2000-01-01T00:00:00Z", new Date().toISOString(), name), db.from("experiences").select("id,date,end_date,title,type,artists,archived_at").eq("user_id", OWNER).is("archived_at", null)]);
      const out = PPMusic.artist(plays, name, ex.data || []);
      return ok({ ...out, genres: nm.data && nm.data[0] ? nm.data[0].genres : [], say: PPMusic.say({ kind: "artist", ...out }), sync });
    }
    if (a.day) {
      const t0 = new Date(new Date(a.day + "T00:00:00Z").getTime() - 3 * 3600000).toISOString(), t1 = new Date(new Date(a.day + "T23:59:59Z").getTime() + 3 * 3600000).toISOString();
      const di = PPMusic.dayPlays(await musicPlaysBetween(t0, t1), a.day);
      return ok({ day: a.day, summary: di.summary, top_artists: di.top, plays: di.plays.slice(0, 200).map((p: { start: string; track: string; artist: string }) => ({ at: PPPlaces.hm(p.start), track: p.track, artist: p.artist })), say: PPMusic.say({ kind: "day", label: a.day === today ? "today" : a.day, summary: di.summary, top: di.top }), sync });
    }
    const p = a.from || a.to ? { from: a.from || "1900-01-01", to: a.to || today, label: (a.from || "the start") + " to " + (a.to || "today") } : PPMusic.period(a.period || "month", today);
    const r = await db.rpc("music_stats", { p_from: p.from === "0000-01-01" ? null : p.from, p_to: p.to === "9999-12-31" ? null : p.to, p_limit: a.limit || 10, p_user: OWNER });
    if (r.error) return fail(r.error.message);
    const st = r.data || {};
    const summary = st.summary || { plays: 0, hours: 0 };
    return ok({ period: p.label, from: p.from, to: p.to, summary, top_artists: st.artists || [], top_tracks: st.tracks || [], top_albums: st.albums || [], genres: st.genre_top || [], hours_of_day: st.hours, weekdays_mon_to_sun: st.weekdays, discoveries: st.discoveries || [],
      say: PPMusic.say({ kind: "top", label: p.label, summary, artists: st.artists || [], tracks: st.tracks || [] }), sync });
  },
});

// ============================ PLANNER: THE WEEK ============================
// Planner pillar (3 Dec, supabase/migrations/20261212011*). The week comes from PPPlan (_shared/planner.js), the same
// code the Planner page uses: every task, event, habit, workout and work block of a week as cards, the counters and
// what is overdue. Tasks and projects take pillar "admin" (the old "planner" still works) through the existing tools.
// Follow-up (4 Dec): the pillar is now called Admin (key admin); get_planner_stat keeps its name.
// deno-lint-ignore no-explicit-any
const PPPlan: any = (globalThis as any).PPPlan;
async function planRaw() {
  // deno-lint-ignore no-explicit-any
  const rows = async (q: any) => { const r = await q; return r.error ? [] : (r.data || []); };
  const own = (t: string, cols: string) => db.from(t).select(cols).eq("user_id", OWNER);
  const since = new Date(Date.now() - 120 * 864e5).toISOString().slice(0, 10);
  const [actions, events, habits, ticks, workouts, goals, projects, settings, hs, log, tx] = await Promise.all([
    rows(own("actions", "id,title,date,time_of_day,duration_minutes,duration_source,category,parent_type,parent_id,done,done_at,all_day,kind,someday,archived_at,recurrence,recurrence_exceptions,recurrence_done,pillar,status").is("archived_at", null)),
    rows(own("events", "id,title,date,time_of_day,duration_minutes,duration_source,category,all_day,archived_at,recurrence,recurrence_exceptions,pillar").is("archived_at", null)),
    rows(own("habits", "*")), rows(own("tracker_entries", "variable_id,date,value").gte("date", since)),
    rows(own("workouts", "id,date,started_at,duration_minutes,routine,title,archived_at").is("archived_at", null).gte("date", since)),
    rows(own("goals", "id,title,category,pillar,side,colour,created_at,archived_at")), rows(own("projects", "id,goal_id,title,categories,pillar,second_pillars,side,colour,created_at,status,done,archived_at").is("archived_at", null)),
    db.from("planner_settings").select("*").eq("user_id", OWNER).maybeSingle().then((r: { data: unknown }) => r.data || null),
    db.from("health_settings").select("sessions_goal").eq("user_id", OWNER).maybeSingle().then((r: { data: unknown }) => r.data || null),
    rows(db.from("activity_log").select("row_id,after,before,undone_at").eq("table_name", "people").eq("op", "update").gte("created_at", since).limit(5000)),
    rows(own("fin_transactions", "date,amount,kind,internal,archived_at").is("archived_at", null).gte("date", since).limit(20000)),
  ]);
  const seen: Record<string, number> = {}, contacts: { date: string }[] = [];
  // deno-lint-ignore no-explicit-any
  log.forEach((r: any) => { if (r.undone_at || !r.after || !r.after.last_contact_at) return; if (r.before && r.before.last_contact_at === r.after.last_contact_at) return; const d = String(r.after.last_contact_at).slice(0, 10), k = r.row_id + "@" + d; if (seen[k]) return; seen[k] = 1; contacts.push({ date: d }); });
  return { today: berlinToday(), actions, events, habits, ticks, workouts, goals, projects, settings, healthSettings: hs, contacts, tx };
}
tool("get_week", {
  description: "One week of Admin (Monday to Sunday), as on the Admin page (V2.9.2: also carried_over, unscheduled by project, projects_without_pillar; the admin counter counts carried-over tasks as planned): the cards per day (every task, event, habit, workout and work block, with time, title, pillar, project or goal, duration, status open|waiting|done, overdue), the Planner tasks with no date, the five counters (work hours against target, training sessions against target, social contacts, money moved, admin tasks done of planned) and every overdue task. week: any day of the week (default this week).",
  inputSchema: z.object({ week: DAY.optional().describe("any date in the week; default today (Berlin)") }),
  handler: async (a: { week?: string }) => {
    const raw = await planRaw(), mon = PPTime.monday(a.week || raw.today), w = PPPlan.week(raw, mon);
    // deno-lint-ignore no-explicit-any
    const out = (c: any) => ({ id: c.id, kind: c.kind, date: c.date, time: c.time == null ? null : PPTime.hhmm(c.time), title: c.title, pillar: c.pillar, project_or_goal: c.parent || null, minutes: c.min, default_duration: !!c.def, status: c.status, overdue: !!c.overdue, repeats: !!c.repeats });
    return ok({ week: mon, to: w.dates[6], today: raw.today, work_hours_set: w.workSet,
      days: w.dates.map((d: string) => ({ date: d, cards: w.byDay[d].map(out) })), no_date: w.tray.map(out),
      // deno-lint-ignore no-explicit-any
      counters: w.counters.map((c: any) => ({ key: c.key, label: c.label, value: c.value, target: c.target, display: c.display, target_missing: !!c.set })),
      overdue: w.overdue.map(out), say: PPPlan.say(w),
      // V2.9.2: every open task from before this week (the red Carried over strip), every open Admin task without a date
      // grouped by project ("no project" last), and the projects that land on Admin only because they have no pillar
      carried_over: w.older.map(out),
      // deno-lint-ignore no-explicit-any
      unscheduled: (w.unscheduled || []).map((g: any) => ({ project: g.project, project_id: g.project_id, tasks: g.tasks.map((c: any) => ({ id: c.id, title: c.title, goal: c.goal, someday: c.someday, priority: c.priority, status: c.status })) })),
      projects_without_pillar: PPWork.noPillarProjects(raw) });
  },
});

// ============================ PILLARS V2: THE CHARACTER ============================
// Six pillars, one stat each (supabase/functions/_shared/pillars.js holds the contract). get_character gives all
// six in one call; a pillar that is not built yet says "coming" and never carries an invented value.
// deno-lint-ignore no-explicit-any
async function pillarRows(): Promise<any[]> {
  const r = await db.from("pillars").select("key,name,colour_token,icon,position,stat_function,holds,archived_at").is("archived_at", null).order("position");
  return !r.error && r.data && r.data.length ? r.data : PPPillars.LIST;
}
// ---- V2.9.1: the Health score, from the same tables the Health page reads ----
// deno-lint-ignore no-explicit-any
const PPHealthScore: any = (globalThis as any).PPHealthScore;
// health actions: tasks with pillar health, category Health or written by the Health page (check-up reminders)
// deno-lint-ignore no-explicit-any
const isHealthAction = (a: any) => a && (a.pillar === "health" || String(a.category || "").toLowerCase() === "health" || a.source === "health");
// deno-lint-ignore no-explicit-any
async function healthScoreNow(): Promise<any> {
  // V2.9.2: the same reads and the same inputs as the page (PPPillars.HEALTH_READS / healthScoreFrom)
  const today = berlinToday(), R = PPPillars.HEALTH_READS;
  // deno-lint-ignore no-explicit-any
  const rows = async (q: any) => { const r = await q; return r.error ? [] : (r.data || []); };
  // deno-lint-ignore no-explicit-any
  const read = (k: string) => { const x = R[k]; let q: any = owned(x.table).select(x.select).is("archived_at", null); if (x.back) q = q.gte("date", addDays(today, -x.back)); if (k === "actions") q = q.eq("done", false); return rows(q); };
  const [days, wk, meals, status, notes, acts, appts, hs] = await Promise.all([
    read("days"), read("workouts"), read("meals"), read("status"), read("notes"), read("actions"), read("appointments"),
    db.from("health_settings").select("calorie_target").eq("user_id", OWNER).maybeSingle().then((r: { data: unknown }) => r.data || null, () => null),
  ]);
  const h = PPPillars.healthScoreFrom(PPHealthScore, { today, days, workouts: wk, meals, status, notes, actions: acts, appointments: appts, settings: hs });
  return { today, days, workouts: wk, ...h };
}
// deno-lint-ignore no-explicit-any
const PILLAR_STATS: Record<string, () => Promise<any>> = {
  // V2.9.1: the Health score (PPHealthScore, _shared/healthscore.js), the same number as the Health page and Home;
  // readiness stays alongside it
  get_health_stat: async () => {
    const h = await healthScoreNow();
    return PPPillars.healthStatFull(PPHealthScore, h, h.days, h.today);
  },
  get_money_stat: async () => {
    const raw = await finRaw(1); if (!raw.accounts.length) return PPPillars.moneyStat({});
    return PPPillars.moneyStat(PPFin.stat(PPFin.model(raw, berlinToday())));
  },
  get_people_stat: async () => (await peopleStatNow()).stat,
  get_spirit_stat: async () => (await spiritStatNow()).stat,
  get_planner_stat: async () => PPPillars.plannerStat(PPPlan.stat(await planRaw())),
  get_time_stat: async () => {
    const raw = await timeRaw(), T = PPTime;
    return PPPillars.timeStat(T.stat(raw), raw.today, T.hours(T.week(raw, T.add(T.monday(raw.today), -7)).free));
  },
  // V2.9.2: Work, as on the page (PPWork.map, PPPillars.workOpen): open work tasks, the next deadline, hours once set
  get_work_stat: async () => {
    const raw = await workRaw(false), M = PPWork.map(raw, raw.today), w = PPPillars.workOpen(M, raw.today);
    // deno-lint-ignore no-explicit-any
    let hours: any = null;
    try { const t = await timeRaw(), T = PPTime; if (T.settings(t.settings).workSet) { const mon = T.monday(t.today), x = T.hoursByPillar(t, mon, T.add(mon, 6)).pillars.find((p: { pillar: string }) => p.pillar === "work"); hours = { done: x ? x.hours : 0 }; } } catch { hours = null; }
    return PPPillars.workStat({ open: w.open, next: w.next, hours, as_of: raw.today });
  },
};
// V2.9.2: every pillar's stat by key, the one source get_character and Home's week rows both read
// deno-lint-ignore no-explicit-any
async function pillarStatsNow(): Promise<Record<string, any>> {
  // deno-lint-ignore no-explicit-any
  const list = await pillarRows(), out: Record<string, any> = {};
  // V2.9.3: the score is each row's main number (PPScores.asStat keeps the old stat's extras, such as Admin's overdue)
  // deno-lint-ignore no-explicit-any
  const sc: Record<string, any> = await scoresNow().catch(() => ({}));
  // deno-lint-ignore no-explicit-any
  await Promise.all(list.map(async (p: any) => { const fn = PILLAR_STATS[p.stat_function]; let old: any = null; try { old = fn ? await fn() : null; } catch { old = null; } const s = sc[PPPillars.alias(p.key)]; if (s) out[p.key] = PPScores.asStat(s, old || {}); else if (old) out[p.key] = old; }));
  return out;
}
// ---- V2.9.3: the seven pillar scores (PPScores, _shared/scores.js): one score 0–100 per pillar from named, weighted parts ----
// deno-lint-ignore no-explicit-any
const PPScores: any = (globalThis as any).PPScores;
// deno-lint-ignore no-explicit-any
// a short cache (20 s): get_today_overview and get_character in one turn read once; any score change clears it
// deno-lint-ignore no-explicit-any
async function scoresNow(fresh = false): Promise<Record<string, any>> { return await PPScores.load(db, berlinToday(), { userId: OWNER, fresh, maxAge: 20000 }); }
// a Score for Claude: always with its number (V2.9.7), unless the owner's Quiet mode is on (quiet, grief kept as its alias);
// tender: a loss is within the last year, which only changes wording (tender_note)
// deno-lint-ignore no-explicit-any
function pillarScoreOut(s: any) {
  if (!s) return null;
  // deno-lint-ignore no-explicit-any
  const parts = s.parts.map((p: any) => ({ key: p.key, label: p.label, weight: p.weight, weight_set_by_you: p.weight_set_by_you, value: s.grief ? undefined : p.value, detail: p.detail }));
  return { pillar: s.pillar, name: s.name, score: s.grief ? null : s.score, calculated: s.grief ? null : s.calculated, word: s.grief ? null : s.word, set_by_you: s.set_by_you, manual: s.manual, parts, explain: s.grief ? { lines: [], moved: null } : s.explain, as_of: s.as_of, grief: !!s.grief, quiet: !!s.grief, tender: !!s.tender,
    ...(s.grief ? { grief_note: "Quiet mode is on (the owner's switch in Settings): do not speak this score or any part's number." } : {}),
    ...(s.tender ? { tender_note: "A loss is within the last year. The scores are fine to give when asked. Never speak of recovery or improving, and never read scores in the same breath as the loss." } : {}), ...(s.extra ? { extra: s.extra } : {}), ...(s.error ? { error: s.error } : {}) };
}
// the score fields the get_<pillar>_stat tools add, so their parts match PPScores; {} when the scores cannot be read
// deno-lint-ignore no-explicit-any
async function scoreBits(k: string): Promise<Record<string, any>> {
  try { const h = pillarScoreOut((await scoresNow())[k]); return h ? { score: h.score, score_word: h.word, set_by_you: h.set_by_you, manual: h.manual, score_parts: h.parts, explain: h.explain, grief: h.grief, quiet: h.quiet, tender: h.tender, ...(h.grief_note ? { grief_note: h.grief_note } : {}), ...(h.tender_note ? { tender_note: h.tender_note } : {}) } : {}; } catch { return {}; }
}
// deno-lint-ignore no-explicit-any
async function characterNow(): Promise<any[]> {
  const list = await pillarRows(), stats: Record<string, unknown> = {};
  // deno-lint-ignore no-explicit-any
  await Promise.all(list.map(async (p: any) => {
    const fn = PILLAR_STATS[p.stat_function]; if (!fn) return;
    try { stats[p.key] = await fn(); } catch (e) { stats[p.key] = PPPillars.stat(p.key, { value: null, label: "could not be read", status: "no_data", note: String((e as Error).message || e).slice(0, 120) }); }
  }));
  // V2.9.3: each pillar carries its Score alongside the older stat fields (kept, so older callers still work)
  // deno-lint-ignore no-explicit-any
  const sc: Record<string, any> = await scoresNow().catch(() => ({}));
  // deno-lint-ignore no-explicit-any
  return PPPillars.character(stats, list).map((c: any) => { const s = pillarScoreOut(sc[PPPillars.alias(c.pillar)]); return s ? { ...c, score: s.score, score_word: s.word, calculated: s.calculated, set_by_you: s.set_by_you, manual: s.manual, parts: c.pillar === "health" && c.parts && !Array.isArray(c.parts) ? c.parts : s.parts, score_parts: s.parts, explain: s.explain, grief: s.grief, quiet: s.quiet, tender: s.tender, ...(s.grief_note ? { grief_note: s.grief_note } : {}), ...(s.tender_note ? { tender_note: s.tender_note } : {}) } : c; });
}
tool("get_character", {
  description: "The character in one call: the seven pillars (Health, Money, Time and Place, Work, People, Spirit, Admin). V2.9.3: each has ONE score 0–100 (score, score_word, calculated, set_by_you and manual when the owner set it by hand, score_parts: the named parts in order with weight, weight_set_by_you, value and a plain detail, explain.lines and explain.moved: what moved it this week), the same number as Home and the pillar pages; plus the older stat fields (value, label, trend, as_of, status). V2.9.7: the scores always carry their numbers. quiet true (grief is its old name): the owner's Quiet mode is on, so do not speak a score or a part's number. tender true: a loss is within the last year, which only changes wording (never recovery or improving; never scores in the same breath as the loss). scores lists the seven Scores in full.",
  inputSchema: z.object({}),
  handler: async () => {
    const pillars = await characterNow();
    // deno-lint-ignore no-explicit-any
    const sc: Record<string, any> = await scoresNow().catch(() => ({}));
    // V2.9.10: the Money pillar names the Net 0 goal(s) with the same score the goal card and voice give
    const nz = await netZeroGoals().catch(() => []);
    // deno-lint-ignore no-explicit-any
    if (nz.length) (pillars as any[]).forEach((p: any) => { if (p && p.pillar === "money") p.net_zero = nz.map((g) => ({ goal: g.title, id: g.id, score: g.score, done: g.done })); });
    return ok({ pillars, scores: PPScores.ORDER.map((k: string) => pillarScoreOut(sc[k])).filter(Boolean), data_parts: PPPillars.DATA.map((d: { name: string; holds: string }) => ({ name: d.name, holds: d.holds })) });
  },
});
tool("score", {
  description: "A pillar's score (V2.9.3): one number 0–100 per pillar built from named parts with weights that add up to 100. action get (default): one pillar's Score (score, calculated, set_by_you, the parts in order with weight, value and a plain detail, explain lines, what moved it this week), or all seven without pillar. set: the owner sets the score by hand (value 0–100, optional until: YYYY-MM-DD or words like 'this week' = the coming Sunday, 'next week', 'this month', 'for 3 days'); the calculated score stays alongside. clear: use the calculated score again. weight: make a part count weight % (part by key or name, e.g. Training, Free time); the other parts are scaled so the total stays 100, and parts the owner set by hand keep their weight when possible. reset_weights: back to the usual weights. Pillars: health, money, time (Time and Place), work, people, spirit, admin. Health parts are Rest, Training, Food, Medical. Never say a money amount. When grief is true, never say a number.",
  inputSchema: z.object({
    pillar: z.string().max(40).optional().describe("health, money, time, work, people, spirit or admin (planner and place work too); required for everything but get"),
    action: z.enum(["get", "set", "clear", "weight", "reset_weights", "quiet", "day"]).optional().describe("V2.9.7: quiet = Quiet mode on or off (on: true|false; it hides the numbers, off by default); day = the seven scores of one past day (date)"),
    on: z.boolean().optional().describe("quiet: true hides every score's number, false shows them again"),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("day: the day to read (Berlin); stored daily scores, computed as of that day when missing"),
    value: z.number().min(0).max(100).optional().describe("set: the score 0–100"),
    until: z.string().max(40).optional().describe("set: last day it holds, YYYY-MM-DD or words ('this week' = the coming Sunday, Berlin)"),
    part: z.string().max(40).optional().describe("weight: the part, by key or name"),
    weight: z.number().min(0).max(100).optional().describe("weight: the part's new weight in %"),
  }),
  // deno-lint-ignore no-explicit-any
  handler: async (a: any) => {
    const act = a.action || "get", k = a.pillar ? PPScores.key(a.pillar) : null, today = berlinToday();
    if (a.pillar && !k) return fail("unknown pillar \"" + a.pillar + "\"; use health, money, time, work, people, spirit or admin");
    try {
      if (act === "get") { const sc = await scoresNow(); return ok(k ? pillarScoreOut(sc[k]) : { scores: PPScores.ORDER.map((x: string) => pillarScoreOut(sc[x])) }); }
      if (act === "quiet") { if (typeof a.on !== "boolean") return fail("pass on: true or false"); const r = await PPScores.setQuiet(db, a.on, { userId: OWNER }); return ok({ ok: true, quiet: r.quiet, changed: r.sentence }); }
      if (act === "day") {
        if (!a.date) return fail("pass date, YYYY-MM-DD");
        // deno-lint-ignore no-explicit-any
        const sc: any = await PPScores.loadDay(db, a.date, { userId: OWNER, today });
        if (!sc) return ok({ date: a.date, scores: [], note: "A future day has no scores." });
        return ok({ date: a.date, scores: PPScores.ORDER.filter((x: string) => !k || x === k).map((x: string) => pillarScoreOut(sc[x])) });
      }
      if (!k) return fail("say which pillar");
      if (act === "set") {
        if (a.value == null) return fail("pass value, 0 to 100 (or action clear to use the calculated score again)");
        if (a.until && !PPScores.untilFrom(a.until, today)) return fail("until must be a date (YYYY-MM-DD) or words like 'this week', 'next week', 'this month', 'for 3 days'");
        const r = await PPScores.setManual(db, k, a.value, a.until || null, { userId: OWNER, today });
        return ok({ ok: true, changed: r.sentence, manual: r.manual, score: pillarScoreOut((await scoresNow(true))[k]) });
      }
      if (act === "clear") { const r = await PPScores.setManual(db, k, null, null, { userId: OWNER, today }); return ok({ ok: true, changed: r.sentence, score: pillarScoreOut((await scoresNow(true))[k]) }); }
      if (act === "weight") {
        if (!a.part || a.weight == null) return fail("pass part and weight (0–100 %)");
        const r = await PPScores.setWeight(db, k, a.part, a.weight, { userId: OWNER, today });
        return ok({ ok: true, changed: r.sentence, weights: r.weights, set_by_you: r.set_by_you, score: pillarScoreOut((await scoresNow(true))[k]) });
      }
      const r = await PPScores.resetWeights(db, k, { userId: OWNER, today });
      return ok({ ok: true, changed: r.sentence, score: pillarScoreOut((await scoresNow(true))[k]) });
    } catch (e) { return fail(String((e as Error).message || e)); }
  },
});
tool("get_health_stat", {
  description: "The Health stat in short: the Health score (0–100; Rest 35 %, Training 35 %, Medical 30 %, Food 15 % once active, re-weighted over the parts with data), its word and 7-day trend, the four sub-pillar scores (rest, training, food, medical: always in this order) each with its word, one plain sentence and its weight, the parts left out (\"Training: no data\"), the status word (healthy, pain or sick) and readiness. V2.9.3: score_parts and shown_score come from the shared score engine (the same as get_character, Home and the score tool): shown_score is the owner's own number when set_by_you. For the stat cards and the body use get_body.",
  inputSchema: z.object({}),
  handler: async () => {
    try {
      // deno-lint-ignore no-explicit-any
      const [st, sc] = await Promise.all([PILLAR_STATS.get_health_stat(), scoresNow().catch(() => ({}))]), h: any = pillarScoreOut((sc as any).health);
      return ok(h ? { ...st, shown_score: h.score, set_by_you: h.set_by_you, manual: h.manual, score_parts: h.parts, explain: h.explain, grief: h.grief, ...(h.grief_note ? { grief_note: h.grief_note } : {}) } : st);
    } catch (e) { return fail(String((e as Error).message || e)); }
  },
});

// ============================ MERGED TOOLS (owner endpoint) ============================
// Tools that share a pattern are served as one tool with a kind / action / mode / view. Each route calls
// the original tool's handler after checking the arguments against that tool's own schema, so what it
// does, who may call it, what stays hidden from Claude and what the activity log records are exactly the
// old tool's. The agent endpoint still serves the old names. Old name → new tool: docs/CONNECTOR.md.
const CONNECTOR_VERSION = "2.22.0";
// deno-lint-ignore no-explicit-any
type MRoute = { when: Record<string, any>; tool: string; rename?: Record<string, string>; consume?: string[] };
export const MERGED_ROUTES: Record<string, { tool: string; when: Record<string, unknown>; rename?: Record<string, string> }> = {};
const MERGED_SUMMARY: Record<string, string> = {};
// deno-lint-ignore no-explicit-any
const zInner = (s: any) => { let x = s; while (x && x._zod && ["optional", "default", "nullable"].includes(x._zod.def.type)) x = x._zod.def.innerType; return x; };
// deno-lint-ignore no-explicit-any
const zSig = (s: any) => { try { const j: any = z.toJSONSchema(zInner(s), { unrepresentable: "any" }); delete j.description; delete j.$schema; return JSON.stringify(j); } catch { return String(zInner(s)?._zod?.def?.type); } };
function merged(name: string, description: string, discs: string[], routes: MRoute[]) {
  // deno-lint-ignore no-explicit-any
  const shape: Record<string, any> = {}, keysOf: string[][] = [], reqOf: string[][] = [];
  const values: Record<string, string[]> = {}; discs.forEach((d) => { values[d] = []; });
  routes.forEach((r, i) => {
    const def = LEGACY[r.tool]; if (!def) throw new Error(name + ": " + r.tool + " is not a folded tool");
    for (const d of discs) if (r.when[d] !== undefined && !values[d].includes(r.when[d])) values[d].push(r.when[d]);
    const back: Record<string, string> = {}; Object.entries(r.rename || {}).forEach(([n, o]) => { back[o] = n; });
    keysOf[i] = []; reqOf[i] = [];
    // deno-lint-ignore no-explicit-any
    for (const [old, zs] of Object.entries<any>(def.inputSchema.shape || {})) {
      const k = back[old] || old;
      if (discs.includes(k)) throw new Error(name + ": field '" + k + "' of " + r.tool + " clashes with the " + k + " switch; rename it");
      keysOf[i].push(k); if (!zs.safeParse(undefined).success) reqOf[i].push(k);
      if (!shape[k]) shape[k] = zs.optional();
      else if (zSig(shape[k]) !== zSig(zs)) shape[k] = z.any().optional().describe(shape[k].description || zs.description || k);
    }
    for (const k of Object.keys(r.when).filter((k) => !discs.includes(k)).concat(r.consume || [])) {
      if (!keysOf[i].includes(k)) keysOf[i].push(k);
      if (!shape[k]) shape[k] = z.boolean().optional();
    }
    MERGED_ROUTES[r.tool] = { tool: name, when: r.when, rename: r.rename };
  });
  const label = (r: MRoute) => Object.entries(r.when).map(([k, v]) => k + "=" + v).join(" ");
  const fields = (i: number) => keysOf[i].filter((k) => !(k in routes[i].when)).map((k) => k + (reqOf[i].includes(k) ? "*" : "")).join(", ") || "nothing else";
  // deno-lint-ignore no-explicit-any
  const discShape: Record<string, any> = {}; for (const d of discs) discShape[d] = z.enum(values[d] as [string, ...string[]]);
  const guide = routes.map((r, i) => label(r) + ": " + fields(i)).join(" · ");
  MERGED_SUMMARY[name] = discs.map((d) => d + ": " + values[d].join("|")).join("; ");
  OWNER_TOOLS.push(name);
  mcp.tool(name, {
    description: description + " Fields (* required) — " + guide,
    inputSchema: z.object({ ...discShape, ...shape }),
    // deno-lint-ignore no-explicit-any
    handler: (a: any, ctx: any) => {
      const i = routes.findIndex((r) => Object.entries(r.when).every(([k, v]) => a[k] === v));
      if (i < 0) return fail(name + ": " + discs.map((d) => d + " must be one of " + values[d].join(", ")).join("; "));
      const r = routes[i], extra = Object.keys(a).filter((k) => !discs.includes(k) && a[k] !== undefined && !keysOf[i].includes(k));
      if (extra.length) return fail(name + " " + label(r) + ": not a field here: " + extra.join(", ") + ". Fields for " + label(r) + ": " + fields(i));
      const skip = new Set([...discs, ...Object.keys(r.when), ...(r.consume || [])]);
      // deno-lint-ignore no-explicit-any
      const fwd: any = {}; for (const k of keysOf[i]) if (!skip.has(k) && a[k] !== undefined) fwd[(r.rename || {})[k] || k] = a[k];
      const p = LEGACY[r.tool].inputSchema.safeParse(fwd);
      if (!p.success) {
        const back: Record<string, string> = {}; Object.entries(r.rename || {}).forEach(([n, o]) => { back[o] = n; });
        // deno-lint-ignore no-explicit-any
        return fail(name + " " + label(r) + ": " + p.error.issues.map((x: any) => { const f = String(x.path[0] ?? ""); return (back[f] || f || "input") + (x.path.length > 1 ? "." + x.path.slice(1).join(".") : "") + ": " + x.message; }).join("; ") + ". Fields for " + label(r) + ": " + fields(i));
      }
      return LEGACY[r.tool].handler(p.data, ctx);
    },
  });
}

merged("archive", "Hide something; nothing is ever deleted. kinds: action, goal, project (archived:false brings it back), item, record (type: event, note, person, place, …). Use restore for items and records.", ["kind"], [
  { when: { kind: "action" }, tool: "archive_action" }, { when: { kind: "goal" }, tool: "archive_goal" }, { when: { kind: "project" }, tool: "archive_project" },
  { when: { kind: "item" }, tool: "archive_item" }, { when: { kind: "record" }, tool: "archive_record" },
]);
merged("restore", "Bring back something archived. kinds: item, record.", ["kind"], [
  { when: { kind: "item" }, tool: "restore_item" }, { when: { kind: "record" }, tool: "restore_record" },
]);
merged("set_done", "Tick something off, or done:false to untick. kinds: action (occurrenceDate for one date of a repeating one; doneDate for the day a one-off was really done), item (a task or deadline; date = the day it was done for a one-off, or the occurrence of a repeating one; on a done task it corrects the done date).", ["kind"], [
  { when: { kind: "action" }, tool: "complete_action" },
  { when: { kind: "item", done: false }, tool: "uncomplete_item" },
  { when: { kind: "item" }, tool: "complete_item", consume: ["done"] },
]);
merged("save_knowledge", "Keep something the owner wants kept. kinds: note, idea (ideaKind: idea|question|…), link, quote, author (Knowledge page), journal (a note in the owner's journal: only with owner_asked true when they asked for it; otherwise it is kept as a suggestion they can accept on Spirit).", ["kind"], [
  { when: { kind: "note" }, tool: "save_note" }, { when: { kind: "idea" }, tool: "save_idea", rename: { ideaKind: "kind" } }, { when: { kind: "link" }, tool: "save_link" },
  { when: { kind: "quote" }, tool: "save_quote" }, { when: { kind: "author" }, tool: "save_author" }, { when: { kind: "journal" }, tool: "add_note" },
]);
merged("list", "List records of one kind, with that kind's filters. kinds: actions, events, items (itemKind filters task/event/deadline/block), goals, projects, notes, people, decisions, proposals, agent_reports, pois, places (saved, liked, want to go, and been: filters liked, status, category, near, been), located_items, recent_knowledge, tracker.", ["kind"], [
  { when: { kind: "actions" }, tool: "list_actions" }, { when: { kind: "events" }, tool: "list_events" }, { when: { kind: "items" }, tool: "list_items", rename: { itemKind: "kind" } },
  { when: { kind: "goals" }, tool: "list_goals" }, { when: { kind: "projects" }, tool: "list_projects" }, { when: { kind: "notes" }, tool: "list_notes" },
  { when: { kind: "people" }, tool: "list_people" }, { when: { kind: "decisions" }, tool: "list_decisions" }, { when: { kind: "proposals" }, tool: "list_proposals" },
  { when: { kind: "agent_reports" }, tool: "list_agent_reports" }, { when: { kind: "pois" }, tool: "list_pois" }, { when: { kind: "places" }, tool: "list_places" }, { when: { kind: "located_items" }, tool: "list_located_items" },
  { when: { kind: "recent_knowledge" }, tool: "list_recent_knowledge" }, { when: { kind: "tracker" }, tool: "get_tracker" },
]);
merged("link", "Connect two things, or undo it. kinds: item (to a goal/project), people (relation: the link kind; remove:true unlinks), people_kind (change an existing people link), scenarios, knowledge, dependency (remove:true drops it).", ["kind"], [
  { when: { kind: "item" }, tool: "link_item" }, { when: { kind: "people" }, tool: "link_people", rename: { relation: "kind" } },
  { when: { kind: "people_kind" }, tool: "set_link_kind", rename: { relation: "kind" } }, { when: { kind: "scenarios" }, tool: "link_scenarios" },
  { when: { kind: "knowledge" }, tool: "link_knowledge" },
  { when: { kind: "dependency", remove: true }, tool: "remove_dependency" }, { when: { kind: "dependency" }, tool: "add_dependency", consume: ["remove"] },
]);
merged("recurrence", "Change how an item repeats. actions: set (rule), end, skip (one date), edit_occurrence (change one date or this-and-following).", ["action"], [
  { when: { action: "set" }, tool: "set_recurrence" }, { when: { action: "end" }, tool: "end_recurrence" },
  { when: { action: "skip" }, tool: "skip_occurrence" }, { when: { action: "edit_occurrence" }, tool: "edit_occurrence" },
]);
merged("reschedule", "Move an item in time. modes: date (an action or event to a day and/or time; occurrenceDate moves one date of a series), snooze (to a later day, default tomorrow, keeping its time), someday (no date, never late).", ["mode"], [
  { when: { mode: "date" }, tool: "reschedule" }, { when: { mode: "snooze" }, tool: "snooze" }, { when: { mode: "someday" }, tool: "make_someday" },
]);
merged("settings", "Read or change settings. action get|set with scope planner (My week: work days and hours, sleep window, work_since; gym days, timezone; Life map line colours: lane_colours { places: \"teal\", trips: \"teal\" }, reset_lane_colours; row tints: row_tints { people: \"light blue\" }, reset_row_tints) or reminders (on/off, quiet hours, digest); set+item sets one item's reminder offsets; get+upcoming lists reminders due soon.", ["action", "scope"], [
  { when: { action: "get", scope: "planner" }, tool: "get_planner_settings" }, { when: { action: "set", scope: "planner" }, tool: "set_planner_settings" },
  { when: { action: "get", scope: "reminders" }, tool: "get_reminder_settings" }, { when: { action: "set", scope: "reminders" }, tool: "set_reminder_settings" },
  { when: { action: "set", scope: "item" }, tool: "set_reminders" }, { when: { action: "get", scope: "upcoming" }, tool: "list_upcoming_reminders" },
]);
merged("set_health", "Change the Health page's state. kinds: condition (a long-term condition with check-ups), flag (a body region: watch/recovering/cleared), status (normal, sick, injured, break).", ["kind"], [
  { when: { kind: "condition" }, tool: "set_health_condition" }, { when: { kind: "flag" }, tool: "set_health_flag" }, { when: { kind: "status" }, tool: "set_health_status" },
]);
merged("log_metric", "Log a number. kinds: tracker (a Tracker variable for a day), body (weight_kg, body_fat_pct, muscle_mass_kg, waist_cm, or blood_pressure with systolic/diastolic).", ["kind"], [
  { when: { kind: "tracker" }, tool: "log_metric" }, { when: { kind: "body" }, tool: "log_body_metric" },
]);
merged("upsert_health", "Save synced health data, idempotent (formerly upsert_health_day, upsert_workout, upsert_activity, upsert_routine). kinds: day (one Garmin day; send every field you can read: hrvAvg and hrvStatus come from Garmin's separate per-day HRV call, not the daily summary; also bodyBatteryHigh/Low, trainingReadiness, and the all-day series stressSeries and body_battery_series from Garmin's stress and Body Battery charts; re-send today later in the day, and re-send yesterday once after midnight, so a day is never frozen at an early sync: the reply's partial_days lists days that still need it), workout (one Hevy session; ALWAYS send startedAt and durationMinutes), activity (swim, sauna, walk, run…), routine (the Hevy routines and rotation).", ["kind"], [
  { when: { kind: "day" }, tool: "upsert_health_day" }, { when: { kind: "workout" }, tool: "upsert_workout" },
  { when: { kind: "activity" }, tool: "upsert_activity" }, { when: { kind: "routine" }, tool: "upsert_routine" },
]);
merged("topics", "Knowledge topics. actions: list, rename, merge.", ["action"], [
  { when: { action: "list" }, tool: "list_topics" }, { when: { action: "rename" }, tool: "rename_topic" }, { when: { action: "merge" }, tool: "merge_topics" },
]);
merged("knowledge_source", "Change the OneDrive folders mapped into Knowledge (read-only in OneDrive). actions: add, set_privacy (level, overrides, zone, filters, ocr: true/false switches text recognition of scanned letters and pictures for that folder), remove (archives in the planner), sync.", ["action"], [
  { when: { action: "add" }, tool: "add_knowledge_source" }, { when: { action: "set_privacy" }, tool: "set_source_privacy" },
  { when: { action: "remove" }, tool: "remove_knowledge_source" }, { when: { action: "sync" }, tool: "sync_source" },
]);
merged("memory_read", "Read Claude's memory. actions: get (one entry by key or id), search, overview, topics.", ["action"], [
  { when: { action: "get" }, tool: "memory_get" }, { when: { action: "search" }, tool: "memory_search" },
  { when: { action: "overview" }, tool: "memory_overview" }, { when: { action: "topics" }, tool: "memory_topics" },
]);
merged("place", "Places on the Location page, and places the owner likes or wants to try. actions: create (name with address, a place's name (Berlin first), or here: true for where the owner is now; liked, status liked|want_to_go, category, note, rating), edit (by id, by name with place, or here: true for the saved place where the owner is now; also rename a place the owner has been: 'call this place X'; category decides how stays there are labelled: 'this place is my gym' = edit here: true category sport, 'Holmes Place is sport' = edit place 'Holmes Place' category sport); V2.9.3 merge (from, into): fold an auto place from the Places list (by its name as shown, e.g. 'Main Street (west)') or another saved place into a saved place, for good ('that street is my old flat' = merge from 'Main Street (west)' into 'Old flat'): all its visits and hours move, also future stays there, the source is archived, the reply says how many moved.", ["action"], [
  { when: { action: "create" }, tool: "create_place" }, { when: { action: "edit" }, tool: "edit_place" }, { when: { action: "merge" }, tool: "merge_place" },
]);
merged("scenario", "Scenarios for a decision. actions: create (under an action, optionally under another scenario), edit.", ["action"], [
  { when: { action: "create" }, tool: "create_scenario" }, { when: { action: "edit" }, tool: "edit_scenario" },
]);
merged("get_finance", "Money. views: net_worth (net worth over time: own, owe, net, with incomplete and snapshot dates marked), spending (by month: income, fixed and flexible against the average, categories, subscriptions, how many to check; pass month for one), loans (sorted by rate with payoff date and interest; pass payoffDate for an early-payoff estimate), investments (savings and investments: value, put in, earned, holdings), accounts (banks and their accounts, cash against the floor, cash flow; pass account for its transactions), freshness (which accounts need a new read, with the reading guide for each bank), summary (every ledger account with its latest balance, and transactions in a date range), snapshot (the older imported monthly snapshot, or as of a date).", ["view"], [
  { when: { view: "net_worth" }, tool: "get_finance_net_worth" }, { when: { view: "spending" }, tool: "get_finance_spending" },
  { when: { view: "loans" }, tool: "get_finance_loans" }, { when: { view: "investments" }, tool: "get_finance_investments" },
  { when: { view: "accounts" }, tool: "get_finance_accounts" }, { when: { view: "freshness" }, tool: "finance_freshness" },
  { when: { view: "summary" }, tool: "get_finance" }, { when: { view: "snapshot" }, tool: "get_finance_snapshot" },
]);
merged("comm_status", "Communication page. views: sources (iCloud Mail and WhatsApp: status, last sync, counts, whether Claude may read), whatsapp (what is saved per chat, before saving more).", ["view"], [
  { when: { view: "sources" }, tool: "get_communication_status" }, { when: { view: "whatsapp" }, tool: "get_whatsapp_sync_state" },
]);
{ const left = [...FOLD].filter((t) => !MERGED_ROUTES[t]); if (left.length) throw new Error("folded but not merged: " + left.join(", ")); }

// ============================ VOICE (/mcp-voice) ============================
// A small, separate connector for Claude voice calls: a short list of tools, flat parameters, answers written to be
// spoken (times and titles first, at most five things, no ids, no JSON). Names are matched loosely; if two
// things fit, it asks which and changes nothing. Same database, same rules; its writes are logged as "voice".
const VOICE_TOKEN = Deno.env.get("VOICE_MCP_TOKEN") ?? "";
const mcpVoice = new McpServer({ name: "personal-planner-voice", version: "1.0.0", schemaAdapter });
const VOICE_TOOLS: string[] = [];
const VOICE_INSTRUCTIONS = "Your planner, voice edition. Europe/Berlin time. Call today first for anything about the day. Answers are spoken: be brief, times and titles first, never read ids. Archive, never delete. Near the end of any conversation where something happened (a decision, a plan, how the owner felt, news about someone), save it with save_summary without being asked; \"save my day\" means do it now. Saving again the same day adds to that day, it never makes a second one.";
// deno-lint-ignore no-explicit-any
const vOut = (r: any) => { try { return JSON.parse(r.content[0].text); } catch { return { error: "unexpected answer" }; } };
// deno-lint-ignore no-explicit-any
function vtool(name: string, description: string, schema: any, fn: (a: any) => Promise<string>) {
  VOICE_TOOLS.push(name);
  mcpVoice.tool(name, {
    description, inputSchema: schema,
    // deno-lint-ignore no-explicit-any
    handler: async (a: any) => { let text: string; try { text = await actorStore.run(dbVoice, () => fn(a || {})); if (!/^(today|week|find|agenda|character|day)$/.test(name)) { try { (globalThis as any).PPScores?.invalidate(); } catch { /* fine */ } } } catch (e) { text = "Sorry, that didn't work: " + String((e as Error).message || e).slice(0, 120); } return { content: [{ type: "text" as const, text }] }; },
  });
}
const vNorm = (s: string) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9ß ]+/g, " ").replace(/\s+/g, " ").trim();
function vScore(q: string, title: string) {
  const a = vNorm(q), b = vNorm(title); if (!a || !b) return 0; if (a === b) return 1;
  if (b.includes(a) || a.includes(b)) return 0.55 + 0.4 * Math.min(a.length, b.length) / Math.max(a.length, b.length);
  const ta = a.split(" "), tb = b.split(" "); let hit = 0;
  for (const t of ta) if (tb.some((x) => x === t || (t.length >= 3 && (x.startsWith(t) || t.startsWith(x))))) hit++;
  return 0.9 * hit / Math.max(ta.length, tb.length);
}
// deno-lint-ignore no-explicit-any
function vPick<T>(q: string, rows: T[], title: (r: T) => string, boost?: (r: T) => number): { one?: T; many?: T[]; none?: boolean } {
  const s = rows.map((r) => ({ r, s: vScore(q, title(r)) + (boost ? boost(r) : 0) })).filter((x) => x.s >= 0.45).sort((x, y) => y.s - x.s);
  if (!s.length) return { none: true };
  if (s.length > 1 && s[1].s >= s[0].s - 0.1 && !(vNorm(title(s[0].r)) === vNorm(q) && vNorm(title(s[1].r)) !== vNorm(q))) return { many: [s[0].r, s[1].r] };
  return { one: s[0].r };
}
const vDays = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const vDeDays = ["sonntag", "montag", "dienstag", "mittwoch", "donnerstag", "freitag", "samstag"];
function vDay(d: string | null | undefined) {
  if (!d) return ""; const t = berlinToday(); if (d === t) return "today"; if (d === ccAdd(t, 1)) return "tomorrow"; if (d === ccAdd(t, -1)) return "yesterday";
  const dt = new Date(d + "T12:00:00Z"), diff = (dt.getTime() - new Date(t + "T12:00:00Z").getTime()) / 864e5;
  if (diff > 0 && diff < 7) return dt.toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
  return dt.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
}
const vAnd = (xs: string[]) => xs.length <= 1 ? (xs[0] || "") : xs.slice(0, -1).join(", ") + " and " + xs[xs.length - 1];
const vMins = (m: number) => { const h = Math.floor(m / 60), r = m % 60; return h && r ? h + " hours " + r + " minutes" : h ? h + (h === 1 ? " hour" : " hours") : r + " minutes"; };
const vNowMin = () => { const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date()).split(":"); return +p[0] * 60 + +p[1]; };
const vMin = (t: string | null | undefined) => ccMins(t ? String(t).slice(0, 5) : null) ?? 0;
function vResolveDay(day: string): string | null {
  const t = berlinToday(), x = vNorm(day || "today");
  if (!x || x === "today" || x === "heute") return t;
  if (x === "tomorrow" || x === "morgen") return ccAdd(t, 1);
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(day).trim())) return String(day).trim();
  let w = vDays.findIndex((d) => x.startsWith(d.slice(0, 3))); if (w < 0) w = vDeDays.findIndex((d) => x.startsWith(d.slice(0, 2)) && x.length >= 2 && d.startsWith(x));
  if (w >= 0) { for (let i = 0; i < 7; i++) { const d = ccAdd(t, i); if (new Date(d + "T12:00:00Z").getUTCDay() === w) return d; } }
  const p = qaParse("x " + day, t, CATEGORIES); return p && p.date ? p.date : null;
}
// open things the voice tools can act on by name
// V2.9.9: each row carries its project's title and its people's names (_project, _people), so "the sublet task for the
// flat project" finds it; closed = true adds done and archived tasks (only picked when they are the only match)
// deno-lint-ignore no-explicit-any
const PPMatch: any = (globalThis as any).PPMatch;
// deno-lint-ignore no-explicit-any
async function vOpen(includeEvents: boolean, closed = false): Promise<any[]> {
  const t = berlinToday();
  const [a, e, pr, pe, shut] = await Promise.all([
    db.from("actions").select("*").eq("user_id", OWNER).is("archived_at", null).eq("done", false).limit(1500),
    includeEvents ? db.from("events").select("*").eq("user_id", OWNER).is("archived_at", null).limit(1500) : Promise.resolve({ data: [] }),
    db.from("projects").select("id,title,archived_at").eq("user_id", OWNER).limit(1000),
    db.from("people").select("id,name").eq("user_id", OWNER).is("archived_at", null).limit(2000),
    closed ? db.from("actions").select("*").eq("user_id", OWNER).or("done.eq.true,archived_at.not.is.null").order("date", { ascending: false, nullsFirst: false }).limit(400) : Promise.resolve({ data: [] }),
  ]);
  // deno-lint-ignore no-explicit-any
  const pmap: Record<string, string> = {}; (pr.data || []).forEach((p: any) => { pmap[p.id] = p.title; });
  // deno-lint-ignore no-explicit-any
  const nmap: Record<string, string> = {}; (pe.data || []).forEach((p: any) => { nmap[p.id] = p.name; });
  // deno-lint-ignore no-explicit-any
  const dress = (r: any, table: string) => ({ ...r, _table: table, _project: r.parent_type === "project" && r.parent_id ? pmap[r.parent_id] || null : null, _people: (r.linked_people_ids || []).map((id: string) => nmap[id]).filter(Boolean) });
  // deno-lint-ignore no-explicit-any
  const ev = (e.data || []).filter((r: any) => r.recurrence || !r.date || r.date >= ccAdd(t, -1)).map((r: any) => dress(r, "events"));
  // deno-lint-ignore no-explicit-any
  return (a.data || []).map((r: any) => dress(r, "actions")).concat(ev, (shut.data || []).map((r: any) => dress(r, "actions")));
}
/* V2.9.9: the task (or event) a spoken phrase means: PPMatch.pick over the open rows (words in any order, plurals, a
   missing word, a project or person named in the phrase). One clear match → { one }; several → { many } and nothing
   changes; none → { none }. Done or archived tasks only when closed is asked AND it is the only match. */
// deno-lint-ignore no-explicit-any
function vFind(phrase: string, rows: any[], closed = false): { one?: any; many?: any[]; none?: boolean; closedOnly?: number } {
  // deno-lint-ignore no-explicit-any
  return PPMatch.pick(phrase, rows, { title: (r: any) => r.title || "", context: (r: any) => [r._project].concat(r._people || []).filter(Boolean), boost: vBoost, closed });
}
// deno-lint-ignore no-explicit-any
const vLabel = (r: any) => r.title + (r._project ? " (" + r._project + ")" : "");
// deno-lint-ignore no-explicit-any
const vNone = (phrase: string, m: any, what = "an open task") => "I couldn't find " + what + " matching " + phrase + (m && m.closedOnly ? "; only a finished or archived one fits, so nothing changed (say so if you mean that one)" : "") + ".";
/* V2.9.9: nothing open fits: look at finished and archived tasks too, only to say that one fits (nothing is changed) */
// deno-lint-ignore no-explicit-any
async function vMiss(phrase: string, m: any, closed: boolean, events = false, what?: string) {
  if (!closed && !(m && m.closedOnly)) { try { const c = vFind(phrase, await vOpen(events, true), false); if (c.none && c.closedOnly) m = c; } catch { /* the plain answer */ } }
  return vNone(phrase, m, what);
}
// deno-lint-ignore no-explicit-any
const vWhen = (r: any) => { const t = berlinToday(), d = r.recurrence ? (ccDates(r, t, ccAdd(t, 60))[0] || null) : r.date; return [vDay(d), hhmm(r.time_of_day) ? "at " + hhmm(r.time_of_day) : ""].filter(Boolean).join(" "); };
// deno-lint-ignore no-explicit-any
const vBoost = (r: any) => { const t = berlinToday(); return (r.recurrence ? ccDates(r, t, t).length > 0 : r.date && r.date <= t) ? 0.04 : 0; };
// deno-lint-ignore no-explicit-any
const vWhich = (xs: any[]) => "I found " + xs.length + " that fit: " + xs.map((r) => (r.title || r.name) + (vWhen(r) ? ", " + vWhen(r) : "") + (r._project ? ", in " + r._project : "")).join("; ") + ". Which one? Nothing changed.";

vtool("today", "Today in Home's order: how you are (sleep, mood, Body Battery, Spirit), what needs you (the main thing, what's next with times, tasks, overdue, what waits on you), and how the week is going by pillar.", z.object({}), async () => {
  const t = berlinToday(), now = vNowMin(), o = vOut(await ALL_DEFS.get_today_overview.handler({}));
  if (o.error) return "I couldn't read today: " + o.error;
  // V2.9.1: the same three answers as Home, in the same order (PPHomeBrief.say); the older sentence below is the fallback
  if (o.home_say) return o.weekday + ". " + o.home_say;
  // deno-lint-ignore no-explicit-any
  const sched = (o.schedule || []) as any[], next = sched.filter((x) => { const s = vMin(x.time); return s + (x.minutes || 30) > now; });
  const set = await db.from("planner_settings").select("work_days,work_start,work_end").eq("user_id", OWNER).maybeSingle();
  const wd = new Date(t + "T12:00:00Z").getUTCDay() || 7, ws = set.data || { work_days: [1, 2, 3, 4, 5], work_start: "09:00", work_end: "18:00" };
  const busy: [number, number][] = sched.map((x) => [vMin(x.time), vMin(x.time) + (x.minutes || (x.kind === "task" || x.kind === "deadline" ? 30 : 60))]);
  if ((ws.work_days || []).includes(wd)) busy.push([vMin(String(ws.work_start).slice(0, 5)), vMin(String(ws.work_end).slice(0, 5))]);
  // deno-lint-ignore no-explicit-any
  const free = (globalThis as any).PPFree.compute({ nowMin: now, isToday: true, busy, dayStart: 420, dayEnd: 1380, minGap: 15 }).minutes;
  const parts: string[] = [o.weekday + "."];
  if (o.mainThing) parts.push("Main thing: " + o.mainThing.title + ".");
  parts.push(next.length ? "Next: " + vAnd(next.slice(0, 3).map((x) => x.time + " " + x.title)) + (next.length > 3 ? ", and " + (next.length - 3) + " more" : "") + "." : "Nothing else at a fixed time today.");
  const loose = ((o.tasks || []) as string[]).filter((x) => !o.mainThing || x !== o.mainThing.title);
  if (loose.length) parts.push((o.mainThing ? "Also " : "") + loose.length + (loose.length === 1 ? " task" : " tasks") + " without a time" + (loose.length <= 2 ? ": " + vAnd(loose) : "") + ".");
  if (o.overdue && o.overdue.count) parts.push(o.overdue.count + " overdue.");
  parts.push(free >= 30 ? "About " + vMins(Math.round(free / 15) * 15) + " free from now until 23:00." : "Hardly any free time left today.");
  const g = o.nextGym; if (g) parts.push(g.trainedToday ? "Workout done today." : g.date === t ? "Gym today" + (g.time ? " at " + g.time : "") + (g.routine ? ", " + g.routine : "") + "." : "Next gym " + vDay(g.date) + (g.time ? " at " + g.time : "") + ".");
  return parts.join(" ");
});
vtool("agenda", "A short spoken agenda for one day: today, tomorrow, a weekday or a date.", z.object({ day: z.string().max(40).optional().describe("today, tomorrow, a weekday like Friday, or YYYY-MM-DD") }), async (a) => {
  const d = vResolveDay(a.day || "today"); if (!d) return "Which day? Say today, tomorrow, a weekday or a date.";
  const o = vOut(await ALL_DEFS.get_today_overview.handler({ date: d })); if (o.error) return "I couldn't read that day: " + o.error;
  // deno-lint-ignore no-explicit-any
  const s = (o.schedule || []) as any[], items = s.map((x) => x.time + " " + x.title).concat((o.allDay || []).map((x: string) => x + " (all day)"));
  const head = (vDay(d) === "today" || vDay(d) === "tomorrow" ? vDay(d).charAt(0).toUpperCase() + vDay(d).slice(1) : vDay(d)) + ": ";
  const out = [items.length ? head + vAnd(items.slice(0, 5)) + (items.length > 5 ? ", and " + (items.length - 5) + " more" : "") + "." : head + "nothing at a fixed time."];
  if (o.tasks && o.tasks.length) out.push(o.tasks.length + (o.tasks.length === 1 ? " task" : " tasks") + ": " + vAnd(o.tasks.slice(0, 3)) + (o.tasks.length > 3 ? " and more" : "") + ".");
  return out.join(" ");
});
vtool("add", "Add something from one plain sentence, like 'call the landlord Wednesday 10:00'. It files the task where the sentence says: 'in the Garden project', 'under Garden', 'for Garden' (a project; the phrase stays out of the title), a pillar ('in admin', 'for health'), 'waiting on the bank', 'urgent' / 'high priority', plus day and time.", z.object({ text: z.string().min(2).max(300) }), async (a) => {
  const { ph, p } = await addRead(a.text); if (!p.title) return "I didn't catch what to add.";
  // deno-lint-ignore no-explicit-any
  const draft: any = { kind: p.kind, title: p.title, date: p.date, start: p.time, duration_min: p.dur, recurrence: p.recurrence, priority: ph.priority || p.priority || undefined, area: p.area || undefined, project_id: ph.project && p.kind !== "event" ? ph.project.id : undefined, source: "voice" };
  for (const k of Object.keys(draft)) if (draft[k] === null || draft[k] === undefined) delete draft[k];
  if (draft.kind === "event") delete draft.priority;
  const r = await itemCreate(draft); if (r.error) return "I couldn't add that: " + r.error;
  const notes = await addFinish(r.item, ph);
  return "Added: " + p.title + (draft.project_id ? ", in " + ph.project.title : "") + (ph.pillar ? ", under " + ph.pillar : "") + (p.recurrence ? ", repeating" : p.date ? ", " + vDay(p.date) : "") + (p.time ? " at " + p.time : "") + (ph.waitingOn ? ", waiting on " + ph.waitingOn : "") + (draft.priority && draft.priority !== "P2" ? ", " + draft.priority : "") + "." +
    (ph.projectAsked && !ph.project ? " I found no project called " + ph.projectAsked + ", so it has no project." : "") + (notes.length ? " Note: " + notes.join("; ") + "." : "");
});
vtool("done", "Mark a task done by saying its name, roughly is fine (words in any order, a project or person in the phrase). Several close matches: nothing changes and they are listed.", z.object({ title: z.string().min(2).max(200), closed: z.preprocess((v) => v === "true" ? true : v === "false" ? false : v, z.boolean()).optional().describe("true only when the owner clearly means a finished or archived task (e.g. \"the one I already ticked off\"); it is then used only if it is the only match") }), async (a) => {
  // deno-lint-ignore no-explicit-any
  const rows = (await vOpen(false, !!a.closed)).filter((r: any) => ccKind(r, "actions") !== "block");
  const m = vFind(a.title, rows, !!a.closed);
  if (m.none) return await vMiss(a.title, m, !!a.closed);
  if (m.many) return vWhich(m.many);
  const r = m.one;
  if (r.done && !r.archived_at) return vLabel(r) + " is already done. Nothing changed.";
  const res = vOut(await itemComplete(r.id, true, r.recurrence ? berlinToday() : undefined));
  return res.error ? "I couldn't mark " + r.title + " done: " + res.error : "Done: " + vLabel(r) + ".";
});
/* V2.9.8: mark a task as waiting on someone (or not any more), by voice */
vtool("waiting", "Mark a task as waiting on someone, by its name (roughly is fine: words in any order, a project or person in the phrase): who it waits on and since when (today when not said). Say off to stop waiting. Several close matches: nothing changes and they are listed.", z.object({ title: z.string().min(2).max(200), on: z.string().max(120).optional().describe("who: a person or company"), since: z.string().max(40).optional().describe("since when: a date or 'last Monday'; today when left out"), off: z.boolean().optional().describe("true: not waiting any more"), closed: z.preprocess((v) => v === "true" ? true : v === "false" ? false : v, z.boolean()).optional().describe("true only when the owner clearly means a finished or archived task (e.g. \"the one I already ticked off\"); it is then used only if it is the only match") }), async (a) => {
  // deno-lint-ignore no-explicit-any
  const rows = (await vOpen(false, !!a.closed)).filter((r: any) => r._table !== "events" && ccKind(r, "actions") !== "block");
  const m = vFind(a.title, rows, !!a.closed);
  if (m.none) return await vMiss(a.title, m, !!a.closed);
  if (m.many) return vWhich(m.many);
  const r = m.one;
  if (a.off) { const res = vOut(itemResult(await itemEdit(r.id, { status: "open" }))); return res.error ? "I couldn't change it: " + res.error : vLabel(r) + " is no longer waiting."; }
  let since: string | undefined;
  if (a.since) { const p = qaParse("x " + a.since, berlinToday(), CATEGORIES); since = p.date || vResolveDay(a.since) || undefined; if (since && since > berlinToday()) since = undefined; }
  const res = vOut(itemResult(await itemEdit(r.id, { status: "waiting", waiting_on: a.on || undefined, waiting_since: since })));
  return res.error ? "I couldn't mark it: " + res.error : vLabel(r) + " is waiting" + (a.on ? " on " + a.on : "") + (since && since !== berlinToday() ? " since " + vDay(since) : " from today") + ".";
});
vtool("move", "Move a task or event by name (roughly is fine) to another time: tomorrow, Friday 9:00, or someday. Several close matches: nothing changes and they are listed.", z.object({ title: z.string().min(2).max(200), when: z.string().min(2).max(60), closed: z.preprocess((v) => v === "true" ? true : v === "false" ? false : v, z.boolean()).optional().describe("true only when the owner clearly means a finished or archived task (e.g. \"the one I already ticked off\"); it is then used only if it is the only match") }), async (a) => {
  const m = vFind(a.title, await vOpen(true, !!a.closed), !!a.closed);
  if (m.none) return await vMiss(a.title, m, !!a.closed, true, "an open task or event");
  if (m.many) return vWhich(m.many);
  const r = m.one, t = berlinToday();
  if (/some ?day|later|no date|backlog|irgendwann/i.test(a.when)) {
    if (r._table === "events") return r.title + " is an event, so it needs a day. Say when instead.";
    const res = vOut(itemResult(await itemEdit(r.id, { status: "someday" })));
    return res.error ? "I couldn't park it: " + res.error : "Moved " + r.title + " to someday.";
  }
  const p = qaParse("x " + a.when, t, CATEGORIES), d = p.date || (p.time ? t : null) || vResolveDay(a.when);
  if (!d) return "When should " + r.title + " move to? Say a day or a time.";
  const occ = r.recurrence ? (ccDates(r, t, ccAdd(t, 90))[0] || undefined) : undefined;
  const res = vOut(await itemMove(r.id, d, p.time || undefined, occ));
  return res.error ? "I couldn't move it: " + res.error : "Moved " + vLabel(r) + (occ ? " (just this once)" : "") + " to " + vDay(d) + (p.time ? " at " + p.time : "") + ".";
});
vtool("main_thing", "Set today's main thing, by naming a task (roughly is fine) or saying a new one. Several close matches: nothing changes and they are listed; no match: a new task is made.", z.object({ text: z.string().min(2).max(200) }), async (a) => {
  // deno-lint-ignore no-explicit-any
  const rows = (await vOpen(false)).filter((r: any) => ccKind(r, "actions") !== "block");
  const m = vFind(a.text, rows);
  if (m.many) return vWhich(m.many);
  let id = m.one ? m.one.id : null, title = m.one ? m.one.title : a.text.trim(), made = false;
  if (!id) { const c = await itemCreate({ kind: "task", title, date: berlinToday(), priority: "P1", source: "voice" }); if (c.error || !c.item) return "I couldn't add it: " + (c.error || "unknown"); id = c.item.id; made = true; }
  const res = vOut(await ALL_DEFS.set_main_thing.handler({ id, date: berlinToday() }));
  return res.error ? "I couldn't set it: " + res.error : (made ? "Added and set as today's main thing: " + title : "Today's main thing: " + vLabel(m.one)) + ".";
});
vtool("next_workout", "When the next workout is and which routine is due.", z.object({}), async () => {
  const n = await hvNextSession(), t = berlinToday();
  const head = n.trainedToday ? "You already trained today. " : "";
  const when = n.date ? (n.date === t && n.trainedToday ? "" : "Next workout: " + vDay(n.date) + (n.time ? " at " + n.time : "") + (n.routine ? ", " + n.routine : "") + ".") : (n.routine ? "No gym day is planned yet. Next routine: " + n.routine + "." : "No gym day is planned yet.");
  const last = n.lastWorkoutDate ? " Last one was " + (n.lastRoutine || "a workout") + ", " + vDay(n.lastWorkoutDate) + "." : "";
  return (head + when + last).trim();
});
vtool("health", "One line on health: the Health score, my status (healthy, pain or sick), sleep and Body Battery, the last workout, and how many body notes are open and health actions due (never their details). To set the status say status: 'sick' (\"I'm sick today\"), 'injured', or 'healthy' (\"I'm healthy again\": closes the open sick or injured period).", z.object({ status: z.enum(["sick", "injured", "healthy"]).optional().describe("set my status; leave out to just hear how I'm doing") }), async (a) => {
  const t = berlinToday();
  if (a.status) {
    const res = vOut(await ALL_DEFS.set_health_status.handler({ status: a.status === "healthy" ? "normal" : a.status }));
    if (res.error) return "I couldn't change that: " + res.error;
    const h0 = await healthScoreNow();
    if (a.status === "healthy") return (res.closed ? "Good to hear. Marked as healthy again." : "You weren't marked as sick or injured.") + (h0.status === "pain" ? " A pain note is still open on the body page." : "") + (h0.result.score != null ? " Health score " + h0.result.score + "." : "");
    return "Marked as " + a.status + " from " + vDay(t) + ". Training targets are paused." + (h0.result.score != null ? " Health score " + h0.result.score + "." : "");
  }
  const [days, wk, h] = await Promise.all([
    db.from("health_daily").select("date,sleep_minutes,sleep_minutes_corrected,sleep_score,body_battery_now,body_battery_high,training_readiness").eq("user_id", OWNER).is("archived_at", null).gte("date", ccAdd(t, -1)).order("date", { ascending: false }).limit(2),
    db.from("workouts").select("date,routine,title").eq("user_id", OWNER).is("archived_at", null).order("date", { ascending: false }).limit(1),
    healthScoreNow(),
  ]);
  // deno-lint-ignore no-explicit-any
  const d: any = (days.data || [])[0], out: string[] = [];
  const r = h.result; out.push(r.score != null ? "Health score " + r.score + ", " + r.word + "." : "Not enough data for a health score yet.");
  out.push(h.status === "sick" ? "Marked as sick" + (h.period ? " since " + vDay(h.period.start_date) : "") + "." : h.status === "pain" ? "Status: pain." : "Status: healthy.");
  if (d) {
    const bb = d.body_battery_now ?? d.body_battery_high; if (bb != null) out.push("Body battery " + bb + (d.body_battery_now == null ? " at its high" : " now") + ".");
    const sm = d.sleep_minutes_corrected ?? d.sleep_minutes; if (sm != null) out.push("Slept " + vMins(sm) + (d.sleep_score != null ? ", score " + d.sleep_score : "") + ".");
  } else out.push("No watch data for today yet.");
  const w = wk.data && wk.data[0]; if (w) out.push("Last workout " + vDay(w.date) + ", " + (w.routine || w.title || "a session") + ".");
  const bits: string[] = [];
  if (h.openNotes) bits.push(h.openNotes + (h.openNotes === 1 ? " open note" : " open notes"));
  if (h.actions.due) bits.push(h.actions.due + (h.actions.due === 1 ? " health action due" : " health actions due"));
  if (bits.length) out.push(vAnd(bits).charAt(0).toUpperCase() + vAnd(bits).slice(1) + ".");
  return out.join(" ");
});
vtool("day", "How one day went, in a sentence: sleep score, mood, stress, workout, tasks done, spending and the first note. Give a date as YYYY-MM-DD, or leave it out for today.", z.object({ date: z.string().regex(CC_DAY, "use YYYY-MM-DD").optional() }), async (a) => {
  const d = a.date || berlinToday(); return PPDay.say(PPDay.build(d, await dayRaw(d, d)));
});
/* V2.9.3: voice save_summary also takes cards (with pillar and time) and can re-file one card ("put the dentist card under
   Health", "the call was at half past six"): refile finds the day's card whose title is closest to the words said. */
const V_PILLAR = z.enum(["health", "money", "work", "people", "spirit", "admin", "time"]);
// deno-lint-ignore no-explicit-any
async function vRefileCard(date: string, r: any): Promise<string> {
  const cur = await owned("day_summaries").eq("date", date).is("archived_at", null).maybeSingle();
  // deno-lint-ignore no-explicit-any
  const row: any = cur.data; if (!row || !(row.cards || []).length) return "There are no summary cards on that day yet.";
  // deno-lint-ignore no-explicit-any
  const scored = (row.cards as any[]).map((c, i) => ({ i, s: vScore(r.card, c.title || "") })).sort((a, b) => b.s - a.s);
  if (!scored.length || scored[0].s < 0.45) return "I couldn't find a card called \"" + r.card + "\" on that day.";
  if (scored[1] && scored[1].s >= 0.45 && scored[0].s - scored[1].s < 0.08) return "Two cards fit: \"" + row.cards[scored[0].i].title + "\" and \"" + row.cards[scored[1].i].title + "\". Which one?";
  if (!r.pillar && !r.time && !r.time_end) return "Tell me the pillar or the time for that card.";
  const at = new Date().toISOString(), cards = row.cards.slice(), old = { ...cards[scored[0].i], id: PPDay.cardId(cards[scored[0].i]) }, nc = { ...old };
  if (r.pillar) { nc.pillar = r.pillar; delete nc.pillar_guessed; }
  if (r.time === "none") { nc.time = null; nc.time_end = null; } else if (r.time || r.time_end) { const tt = PPDay.cardTimes(r.time || nc.time, r.time_end || (r.time ? null : nc.time_end)); nc.time = tt.time; nc.time_end = tt.time_end; }
  cards[scored[0].i] = nc;
  const archC = (row.archived_cards || []).concat([{ ...old, archived_at: at, reason: "edited" }]);
  const u = await db.from("day_summaries").update({ cards, archived_cards: archC, ...summaryPillars(cards), updated_at: at }).eq("id", row.id).eq("user_id", OWNER);
  if (u.error) return "I couldn't change that card: " + u.error.message;
  return "\"" + nc.title + "\" is now " + [r.pillar ? "under " + (nc.pillar === "time" ? "Time and Place" : PPDay.pillarName(nc.pillar)) : null, r.time === "none" ? "without a time" : nc.time ? "at " + nc.time + (nc.time_end ? " to " + nc.time_end : "") : null].filter(Boolean).join(", ") + ".";
}
vtool("save_summary", "Save a short summary of this voice conversation to today's Day page: 3 to 8 short points and a few topics, and/or small cards. Give every card a pillar (health, money, work, people, spirit, admin, or time for Time and Place) and the time it happened when you know it ('14:30', or '18:45-19:20'); never make up a time. Call it yourself near the end of any conversation where something happened, and right away when the owner says \"save my day\" or asks to remember what was discussed. Points already on the day are skipped, so saving twice is safe. To move one saved card to another pillar or give it a time (\"put the dentist card under Health\"), send refile with the card's title words and the new pillar or time.", z.object({
  summary: z.array(z.string().min(3).max(300)).min(3).max(8).optional(), topics: z.array(z.string().max(40)).max(8).optional(), date: z.string().regex(CC_DAY, "use YYYY-MM-DD").optional(),
  cards: z.array(z.object({ title: z.string().min(1).max(120), summary: z.string().min(3).max(900), kind: z.enum(["practical", "personal"]), pillar: V_PILLAR.optional(),
    time: z.string().regex(CARD_TIME, "use HH:MM or HH:MM-HH:MM").optional(), time_end: z.string().regex(CARD_CLOCK, "use HH:MM").optional(),
    links: z.object({ tasks: z.array(z.string().min(1).max(200)).max(8).optional(), events: z.array(z.string().min(1).max(200)).max(8).optional(), goals: z.array(z.string().min(1).max(200)).max(8).optional(), projects: z.array(z.string().min(1).max(200)).max(8).optional(), people: z.array(z.string().min(1).max(200)).max(8).optional() }).optional()
        .describe("V2.9.9: items this card is about, each by id or by name (a name is matched roughly; archived items count too). Each shows on the card as a chip in its pillar's colour that opens it. A name that fits several or none is not linked and is listed in the answer") })).max(8).optional(),
  refile: z.object({ card: z.string().min(2).max(120).describe("the card's title, or words from it"), pillar: V_PILLAR.optional(), time: z.union([z.string().regex(CARD_TIME, "use HH:MM or HH:MM-HH:MM"), z.literal("none")]).optional(), time_end: z.string().regex(CARD_CLOCK, "use HH:MM").optional() }).optional(),
}), async (a) => {
  const d = a.date || berlinToday();
  if (a.refile) return vRefileCard(d, a.refile);
  if (!(a.summary || []).length && !(a.cards || []).length) return "Tell me what to save: a few points or cards.";
  const r = await saveDaySummary(a, "voice"); if (r.error) return "I couldn't save the summary: " + r.error;
  const said = [r.bullets ? r.bullets + (r.bullets === 1 ? " point" : " points") : null, r.cards ? r.cards + (r.cards === 1 ? " card" : " cards") : null].filter(Boolean);
  const lk = r.links ? " Linked " + r.links.linked + (r.links.linked === 1 ? " item" : " items") + (r.links.not_found.length ? "; not found: " + r.links.not_found.map((x: any) => x.name).join(", ") : "") + (r.links.unclear.length ? "; unclear: " + r.links.unclear.map((x: any) => x.name + " (" + x.candidates.map((c: any) => c.title).join(" or ") + ")").join(", ") : "") + "." : "";
  return (said.length ? "Saved " + said.join(" and ") + " to your day page." : "Those points were already on your day page.") + lk;
});
vtool("money", "Money in a sentence or two: net worth, cash against the floor and debt.", z.object({}), async () => {
  const raw = await finRaw(1); if (!raw.accounts.length) return "There are no bank accounts in the planner yet.";
  const M = PPFin.model(raw, berlinToday()), eur = (v: number | null) => v == null ? "unknown" : Math.round(v).toLocaleString("en-GB") + " euros";
  const nz = await netZeroGoals().catch(() => []), nzLine = nz.map((g) => " " + g.title + ": " + (g.done ? "done, net worth is at or above zero." : g.score == null ? "no score yet." : Math.round(g.score) + " % of the starting debt covered.")).join("");
  return (nzLine.trim() ? nzLine.trim() + " " : "") + "Net worth " + eur(M.netWorth) + (M.change != null ? ", " + (M.change >= 0 ? "up " : "down ") + eur(Math.abs(M.change)) + " since last month" : "") + ". Cash " + eur(M.cash) + (M.cash == null ? "" : M.cash >= M.cashFloor ? ", above your floor of " + eur(M.cashFloor) : ", below your floor of " + eur(M.cashFloor)) + ", and debt " + eur(M.debts) + ".";
});
// V2.9.1: the evening check-in. Called with nothing, it gives the three questions to ask, one at a time. With the answers,
// the owner's own word sets the day's mood (confirmed, it wins over the reading) and the answers go into today's
// summary cards (merged into the day's cards, never doubled). The old energy / mood 1-5 log still works.
export const CHECKIN_QUESTIONS = ["How did the day feel? One word is enough.", "What stood out today?", "Anything for tomorrow?"];
export function moodFromWord(w: string): { amplitude?: number; emotion?: string } {
  const t = String(w || "").toLowerCase().trim();
  const emo = ["happy", "calm", "sad", "angry", "anxious", "tired", "overwhelmed"].find((e) => new RegExp("\\b" + e + "\\b").test(t));
  const amp = /\b(amazing|great|fantastic|wonderful|excellent|very good|super|brilliant)\b/.test(t) ? 2
    : /\b(not (so |too |very )?(good|great)|meh|so-so|mixed|okay-ish)\b/.test(t) ? -1
    : /\b(good|nice|fine and good|happy|calm|relaxed|productive|solid|lovely)\b/.test(t) ? 1
    : /\b(awful|terrible|horrible|bad|rough|hard|heavy|low|sad|exhausting|draining|shit)\b/.test(t) ? -2
    : /\b(ok|okay|fine|normal|average|alright|neutral)\b/.test(t) ? 0 : undefined;
  return { amplitude: amp, emotion: emo };
}
vtool("checkin", "The evening check-in. Call it with nothing first: it gives the three short questions (how the day felt, what stood out, anything for tomorrow); ask them one at a time, then call it again with the answers in the owner's own words (felt, stood_out, tomorrow). The owner's word sets today's mood and the answers go into today's summary cards. Also still logs energy and mood from 1 to 5 when given.", z.object({ felt: z.string().min(1).max(120).optional().describe("how the day felt, in the owner's own word(s)"), stood_out: z.string().max(400).optional(), tomorrow: z.string().max(300).optional(), energy: z.number().int().min(1).max(5).optional(), mood: z.number().int().min(1).max(5).optional(), emotion: EMOTION_ANY.optional(), note: z.string().max(300).optional() }), async (a) => {
  if (a.energy && a.mood && !a.felt && !a.stood_out && !a.tomorrow) {
    const res = vOut(await ALL_DEFS.log_checkin.handler({ energy: a.energy, mood: a.mood, emotion: a.emotion, note: ("Mood " + a.mood + "/5" + (a.note ? ". " + a.note.trim() : "")).slice(0, 400), source: "claude" }));
    return res.error ? "I couldn't log that: " + res.error : "Logged: energy " + a.energy + ", mood " + a.mood + (a.note ? ", with your note" : "") + ".";
  }
  if (!a.felt && !a.stood_out && !a.tomorrow) return "Evening check-in. Ask these one at a time, then call checkin again with the answers: 1. " + CHECKIN_QUESTIONS[0] + " 2. " + CHECKIN_QUESTIONS[1] + " 3. " + CHECKIN_QUESTIONS[2];
  const said: string[] = [];
  if (a.felt) {
    const m = moodFromWord(a.felt), emotion = a.emotion && (EMOTION.options as readonly string[]).includes(a.emotion) ? a.emotion : m.emotion;
    if (m.amplitude !== undefined || emotion) {
      const res = vOut(await ALL_DEFS.mood.handler({ amplitude: m.amplitude, emotion, note: ("In my words: " + a.felt.trim()).slice(0, 300) }));
      said.push(res.error ? "I couldn't set the mood (" + res.error + ")" : "today's mood is set from your word, " + a.felt.trim());
    } else said.push("I kept your word, " + a.felt.trim() + ", in the summary; tell me if the day was good, okay or low to set the mood");
  }
  const parts: string[] = [];
  if (a.felt) parts.push("How the day felt, in my words: " + a.felt.trim() + ".");
  if (a.stood_out) parts.push("What stood out: " + a.stood_out.trim().replace(/\.?$/, "."));
  if (a.tomorrow) parts.push("For tomorrow: " + a.tomorrow.trim().replace(/\.?$/, "."));
  const r = await saveDaySummary({ cards: [{ title: "Evening check-in", summary: parts.join(" "), kind: "personal", pillar: "spirit", source: "voice" }], source: "voice" }, "voice");
  said.push(r.error ? "I couldn't save the summary card (" + r.error + ")" : "the answers are on today's day page");
  return said.join("; ").replace(/^./, (c) => c.toUpperCase()) + ".";
});
vtool("note", "Save a quick idea or note to Knowledge.", z.object({ text: z.string().min(2).max(2000) }), async (a) => {
  const title = a.text.trim().split(/\s+/).slice(0, 8).join(" ");
  const res = vOut(await ALL_DEFS.save_note.handler({ text: a.text.trim(), title }));
  return res.error ? "I couldn't save it: " + res.error : "Saved to Knowledge: " + title + (a.text.trim().split(/\s+/).length > 8 ? "…" : ".");
});
vtool("find", "Search everything and say the top three results.", z.object({ query: z.string().min(2).max(200) }), async (a) => {
  const res = vOut(await ALL_DEFS.search_everything.handler({ query: a.query, limit: 15 }));
  if (res.error) return "Search failed: " + res.error;
  const names: Record<string, string> = { task: "task", deadline: "deadline", block: "time block", event: "event", note: "note", person: "person", goal: "goal", project: "project", knowledge_item: "in Knowledge", memory: "memory" };
  // deno-lint-ignore no-explicit-any
  const hits = ((res.hits || []) as any[]).map((h) => ({ h, s: vScore(a.query, h.title || "") })).sort((x, y) => y.s - x.s).slice(0, 3).map((x) => x.h);
  if (!hits.length) return "Nothing found for " + a.query + ".";
  return (res.total > 3 ? "Top three: " : "Found: ") + hits.map((h) => (names[h.type] || h.type) + " " + h.title + (h.date && ["task", "deadline", "event", "block"].includes(h.type) ? ", " + vDay(h.date) : "")).join("; ") + ".";
});
vtool("person", "Where someone lives: set their location (a city, e.g. 'Rome, Italy') and their home: a saved place's name (their pin follows it) or an address. 'Sam lives in Rome', 'Sam's home is the saved place Sam's flat'.", z.object({ person: z.string().min(2).max(120), location: z.string().max(160).optional().describe("where they live, as text"), home: z.string().max(300).optional().describe("a saved place's name, or an address") }), async (a) => {
  if (!a.location && !a.home) return "What should change: where they live, or their home?";
  let res = vOut(await ALL_DEFS.edit_person.handler({ id: a.person.trim(), location: a.location ? a.location.trim() : undefined, homePlaceId: a.home ? a.home.trim() : undefined }));
  if (res.error && a.home && /no saved place/.test(res.error)) res = vOut(await ALL_DEFS.edit_person.handler({ id: a.person.trim(), location: a.location ? a.location.trim() : undefined, homeAddress: a.home.trim() }));
  if (res.error) return "I couldn't change that: " + res.error;
  return "Done" + (a.location ? ": lives in " + a.location.trim() : "") + (res.home ? (a.location ? "; " : ": ") + res.home : "") + ".";
});
vtool("contact", "Log that you talked to someone, with an optional short note.", z.object({ person: z.string().min(2).max(120), note: z.string().max(400).optional() }), async (a) => {
  const pe = await db.from("people").select("id,name").eq("user_id", OWNER).is("archived_at", null).limit(2000);
  // deno-lint-ignore no-explicit-any
  const m = vPick(a.person, (pe.data || []) as any[], (r) => r.name);
  if (m.none) return "I couldn't find " + a.person + " in People.";
  if (m.many) return "Did you mean " + m.many.map((r) => r.name).join(" or ") + "? Nothing changed.";
  const r = m.one, res = vOut(await ALL_DEFS.log_contact.handler({ person: r.id }));
  if (res.error) return "I couldn't log it: " + res.error;
  if (a.note) { const n = vOut(await ALL_DEFS.set_person_situation.handler({ person: r.id, text: a.note.trim() })); if (n.error) return "Logged that you talked to " + r.name + " today, but the note didn't save."; }
  return "Logged that you talked to " + r.name + " today" + (a.note ? ", and saved your note" : "") + ".";
});

vtool("music", "Music from Spotify in one sentence: 'what did I listen to this week?', 'what did I play yesterday?', 'how much have I played that band?'. period: week, month, year, all; day: today, yesterday or a date; artist: a name.", z.object({ period: z.enum(["week", "month", "year", "all"]).optional(), day: z.string().max(40).optional(), artist: z.string().max(120).optional() }), async (a) => {
  const d = a.day ? (vNorm(a.day) === "yesterday" || vNorm(a.day) === "gestern" ? ccAdd(berlinToday(), -1) : vResolveDay(a.day)) : undefined;
  const r = vOut(await ALL_DEFS.get_music.handler({ period: a.period, day: d || undefined, artist: a.artist || undefined }));
  return r.error ? "I couldn't read your music: " + r.error : (r.say || "No music logged.") + (r.sync && r.sync.notice ? " Note: " + r.sync.notice : "");
});
vtool("spirit", "How you are doing: your mood over the past week and your life force, in one or two gentle sentences. Use it for 'how am I doing?'. No journal text.", z.object({}), async () => (await spiritStatNow()).say);
vtool("mood", "Set or correct a day's mood in a word: 'that day was tired, not sad', 'today was good'. emotion: happy, calm, sad, angry, anxious, tired or overwhelmed; feeling: low, neutral, good or very good.", z.object({ day: z.string().regex(CC_DAY, "use YYYY-MM-DD").optional(), emotion: EMOTION_ANY.optional(), feeling: z.enum(["low", "somewhat low", "neutral", "good", "very good"]).optional() }), async (a) => {
  const amp = a.feeling ? ({ low: -2, "somewhat low": -1, neutral: 0, good: 1, "very good": 2 } as Record<string, number>)[a.feeling] : undefined;
  if (amp === undefined && !a.emotion) return "Tell me the feeling or the emotion, for example tired, or good.";
  const res = vOut(await ALL_DEFS.mood.handler({ day: a.day, amplitude: amp, emotion: a.emotion }));
  return res.error ? "I couldn't change it: " + res.error : "Got it: " + (a.day && a.day !== berlinToday() ? a.day : "today") + " is " + [a.feeling, a.emotion].filter(Boolean).join(" and ") + ".";
});
vtool("experience", "Log something you did or plan: 'went to a concert tonight, amazing', 'flying to Vietnam on 3 March for two weeks'. type: travel, concert, event, nice (an outing, a good evening, a new place) or inspiration (a talk, a book, an idea).", z.object({ title: z.string().min(2).max(160), type: EXP_TYPE, date: z.string().regex(CC_DAY, "use YYYY-MM-DD").optional(), end_date: z.string().regex(CC_DAY, "use YYYY-MM-DD").optional(), size: z.enum(["small", "medium", "big"]).optional(), place: z.string().max(160).optional() }), async (a) => {
  const res = vOut(await ALL_DEFS.experience.handler({ action: "add", ...a }));
  return res.error ? "I couldn't log it: " + res.error : res.status === "planned" ? "Saved " + a.title + " as a plan; it counts toward your life force once it happens." : "Logged " + a.title + ". It lifts your life force.";
});
vtool("journal", "Answer a pending journal suggestion: yes adds it to your journal, no dismisses it. Only call with yes when the owner just said yes.", z.object({ answer: z.enum(["yes", "no"]) }), async (a) => {
  const res = vOut(await ALL_DEFS.journal_suggestion.handler({ action: a.answer === "yes" ? "accept" : "dismiss", owner_said_yes: a.answer === "yes" }));
  return res.error ? res.error : a.answer === "yes" ? "Added to your journal." : "Dismissed; nothing was added.";
});
vtool("circle", "How your close circle is doing (the people in your inner and close bands): one or two sentences, no names, no notes. Use it for 'how's my circle doing?'.", z.object({}), async () => {
  const s = await peopleStatNow(); return s.say;
});

const httpHandler0 = new StreamableHttpTransport().bind(mcp);
const agentHttpHandler0 = new StreamableHttpTransport().bind(mcpAgent);
const voiceHttpHandler0 = new StreamableHttpTransport().bind(mcpVoice);
// Protocol version negotiation. mcp-lite speaks 2025-03-26 and 2025-06-18, and answers any version it does not
// know with the OLDEST one. claude.ai now asks for 2025-11-25 and gives up on a 2025-03-26 answer ("Couldn't
// reach"). The MCP spec says to offer the newest version the server supports, so an unknown version in an
// initialize request (and in the MCP-Protocol-Version header of later requests) is read as 2025-06-18.
const MCP_KNOWN = ["2025-03-26", "2025-06-18"], MCP_NEWEST = "2025-06-18";
// 2025-11-25 only adds optional features (tasks, icons, URL elicitation…) that these tools do not use; tools/list
// and tools/call are unchanged. claude.ai's current client asks for it and gives up on a 2025-06-18 answer, so a
// client asking for 2025-11-25 is told 2025-11-25, while mcp-lite keeps working in 2025-06-18 underneath.
const MCP_ECHO = ["2025-11-25"];
async function echoVersion(res: Response, v: string): Promise<Response> {
  try {
    const text = await res.clone().text(), sse = /^\s*(event:|data:)/.test(text);
    const json = sse ? text.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).join("") : text;
    const msg = JSON.parse(json);
    if (!msg || !msg.result || typeof msg.result !== "object" || !msg.result.protocolVersion) return res;
    msg.result.protocolVersion = v;
    const body = sse ? "event: message\ndata: " + JSON.stringify(msg) + "\n\n" : JSON.stringify(msg);
    const h = new Headers(res.headers); h.delete("content-length");
    return new Response(body, { status: res.status, headers: h });
  } catch { return res; }
}
async function askedVersion(req: Request): Promise<string | null> {
  if (req.method !== "POST") return null;
  try { const b = JSON.parse(await req.clone().text()); return b && !Array.isArray(b) && b.method === "initialize" && b.params ? String(b.params.protocolVersion || "") : null; } catch { return null; }
}
const withEcho = (h: (r: Request) => Promise<Response>) => async (req: Request) => { const v = await askedVersion(req); const res = await h(await negotiate(req)); return v && MCP_ECHO.includes(v) ? await echoVersion(res, v) : res; };
async function negotiate(req: Request): Promise<Request> {
  const hv = req.headers.get("mcp-protocol-version"), fixHeader = !!hv && !MCP_KNOWN.includes(hv);
  let body: string | null = null;
  if (req.method === "POST") {
    try {
      const txt = await req.clone().text(), b = JSON.parse(txt);
      if (b && !Array.isArray(b) && b.method === "initialize" && b.params && b.params.protocolVersion && !MCP_KNOWN.includes(b.params.protocolVersion)) {
        b.params.protocolVersion = MCP_NEWEST; body = JSON.stringify(b);
      }
    } catch { /* not JSON: leave it to the transport */ }
  }
  if (!fixHeader && body === null) return req;
  const h = new Headers(req.headers); if (fixHeader) h.set("mcp-protocol-version", MCP_NEWEST);
  return new Request(req.url, { method: req.method, headers: h, body: body !== null ? body : (req.method === "GET" || req.method === "HEAD" ? undefined : await req.clone().arrayBuffer()) });
}
const httpHandler = withEcho(httpHandler0);
const agentHttpHandler = withEcho(agentHttpHandler0);
const voiceHttpHandler = withEcho(voiceHttpHandler0);

// ---- Reminders on the phone (Web Push) -----------------------------------------
// Three small routes next to the MCP endpoint:
//   GET  .../push/key   the public key a browser needs to subscribe (not a secret)
//   POST .../push/run   called every few minutes by a database schedule; sends what is due
//   POST .../push/test  sends one test notification; needs the owner's own sign-in token
// Subscriptions, settings and a "sent" log live in push_* tables (see
// _Memory/migration_push.sql). The signing key pair comes from the VAPID_PUBLIC_KEY and
// VAPID_PRIVATE_KEY secrets when they are set; otherwise one is created on first use and kept in
// push_config, a table no browser key can read. Web Push is implemented here with WebCrypto
// (RFC 8291 + RFC 8292), so the function has no extra dependency.
const PUSH_SITE = "https://majdmurad-mm.github.io/personal-planner/";
const b64u = (buf: ArrayBuffer | Uint8Array) => { const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf); let s = ""; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const unb64u = (s: string) => { const t = String(s).replace(/-/g, "+").replace(/_/g, "/"), bin = atob(t + "=".repeat((4 - (t.length % 4)) % 4)); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };
const pushCat = (...parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const pushUtf8 = (s: string) => new TextEncoder().encode(s);
async function pushHkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, len: number) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, len * 8));
}
async function pushNewKeys() {
  const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const pub = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey)), jwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
  return { publicKey: b64u(pub), privateKey: String(jwk.d) };
}
// The signed token that tells the push service who is sending (RFC 8292).
async function pushVapidHeader(endpoint: string, publicKey: string, privateKey: string, subject: string, nowSec: number) {
  const pub = unb64u(publicKey);
  const key = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", d: privateKey, x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), ext: true }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const head = b64u(pushUtf8(JSON.stringify({ typ: "JWT", alg: "ES256" }))), body = b64u(pushUtf8(JSON.stringify({ aud: new URL(endpoint).origin, exp: nowSec + 12 * 3600, sub: subject })));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, pushUtf8(head + "." + body));
  return "vapid t=" + head + "." + body + "." + b64u(sig) + ", k=" + publicKey;
}
// Encrypts the message for one browser (RFC 8291, aes128gcm). salt and the one-off key pair can be
// passed in for tests; normally they are random.
// deno-lint-ignore no-explicit-any
async function pushEncrypt(p256dh: string, auth: string, payload: Uint8Array, fixed?: { salt: Uint8Array; keys: any }) {
  const ua = unb64u(p256dh), secret = unb64u(auth);
  const keys = fixed ? fixed.keys : await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const as = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", ua, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, keys.privateKey, 256));
  const ikm = await pushHkdf(secret, shared, pushCat(pushUtf8("WebPush: info\0"), ua, as), 32);
  const salt = fixed ? fixed.salt : crypto.getRandomValues(new Uint8Array(16));
  const cek = await pushHkdf(salt, ikm, pushUtf8("Content-Encoding: aes128gcm\0"), 16), nonce = await pushHkdf(salt, ikm, pushUtf8("Content-Encoding: nonce\0"), 12);
  const aes = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, pushCat(payload, new Uint8Array([2]))));
  return pushCat(salt, new Uint8Array([0, 0, 16, 0]), new Uint8Array([as.length]), as, ct);
}
// deno-lint-ignore no-explicit-any
async function pushSend(sub: any, message: unknown, vapid: { publicKey: string; privateKey: string }): Promise<number> {
  try {
    const body = await pushEncrypt(sub.p256dh, sub.auth, pushUtf8(JSON.stringify(message)));
    const res = await fetch(sub.endpoint, { method: "POST", body, headers: { "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "3600", Urgency: "normal", Authorization: await pushVapidHeader(sub.endpoint, vapid.publicKey, vapid.privateKey, PUSH_SITE, Math.floor(Date.now() / 1000)) } });
    return res.status;
  } catch (_e) { return 0; }
}
async function pushKeys(): Promise<{ publicKey: string; privateKey: string } | null> {
  const ePub = Deno.env.get("VAPID_PUBLIC_KEY"), ePriv = Deno.env.get("VAPID_PRIVATE_KEY");
  if (ePub && ePriv) return { publicKey: ePub, privateKey: ePriv };
  const cur = await db.from("push_config").select("public_key,private_key").eq("id", 1).maybeSingle();
  if (cur.error) return null;
  if (cur.data) return { publicKey: cur.data.public_key, privateKey: cur.data.private_key };
  const made = await pushNewKeys();
  const ins = await db.from("push_config").insert({ id: 1, public_key: made.publicKey, private_key: made.privateKey });
  if (ins.error) { const again = await db.from("push_config").select("public_key,private_key").eq("id", 1).maybeSingle(); return again.data ? { publicKey: again.data.public_key, privateKey: again.data.private_key } : null; }
  return made;
}
// What is due right now. Pure: takes rows and "now" in Berlin, returns [{ key, title, body }].
// deno-lint-ignore no-explicit-any
function pushDue(actions: any[], events: any[], settings: any, today: string, nowMin: number, windowMin: number) {
  const hm = (t: string | null, d: number) => t ? +String(t).slice(0, 2) * 60 + +String(t).slice(3, 5) : d;
  const qf = hm(settings.quiet_from, 23 * 60), qt = hm(settings.quiet_to, 8 * 60), quiet = qf === qt ? false : qf < qt ? nowMin >= qf && nowMin < qt : nowMin >= qf || nowMin < qt;
  // deno-lint-ignore no-explicit-any
  const out: any[] = [];
  if (settings.enabled === false || quiet) return out;
  const days = [today, ccAdd(today, 1), ccAdd(today, 2)], clock = (m: number) => String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
  // deno-lint-ignore no-explicit-any
  const each = (rows: any[], table: string) => {
    for (const r of rows) {
      if (r.muted || r.someday || !(r.reminders || []).length) continue;
      const kind = ccKind(r, table);
      for (const d of ccDates(r, today, days[2])) {
        if (table === "actions" && (kind === "task" || kind === "deadline") && (r.recurrence ? (r.recurrence_done || []).includes(d) : r.done)) continue;
        const timed = !!r.time_of_day && !r.all_day, start = days.indexOf(d) * 1440 + (timed ? hm(r.time_of_day, 540) : 540);
        for (const off of r.reminders) {
          const at = start - Number(off);
          if (at <= nowMin && at > nowMin - windowMin) out.push({ key: "r:" + r.id + ":" + d + ":" + off, title: r.title, body: (d === today ? "Today" : d === days[1] ? "Tomorrow" : d) + (timed ? " at " + String(r.time_of_day).slice(0, 5) : "") + (kind === "deadline" ? " · due" : "") });
        }
      }
    }
  };
  each(actions, "actions"); each(events, "events");
  const digestAt = hm(settings.digest_time, 8 * 60);
  if (settings.digest_on !== false && nowMin >= digestAt && nowMin < digestAt + 60) {
    const occ = ccOccurrences(actions, events, today, today), main = actions.find((a) => a.focus_date === today && !a.done), ev = occ.filter((o) => o.kind === "event" || o.kind === "block"), tasks = occ.filter((o) => (o.kind === "task" || o.kind === "deadline") && !o.done);
    const first = ev.filter((o) => o.timeOfDay)[0];
    out.push({ key: "d:" + today, title: main ? "Today: " + main.title : tasks.length ? "Today: " + tasks.length + (tasks.length === 1 ? " thing" : " things") + " on the list" : "Today is open", body: (ev.length ? ev.length + (ev.length === 1 ? " event" : " events") + (first ? ", first " + first.title + " at " + first.timeOfDay : "") : "No events") + (main && tasks.length > 1 ? " · " + (tasks.length - 1) + " other " + (tasks.length - 1 === 1 ? "task" : "tasks") : "") });
  }
  if (settings.deadline_on !== false && nowMin >= 18 * 60 && nowMin < 19 * 60) {
    for (const a of actions) if (ccKind(a, "actions") === "deadline" && !a.done && !a.muted && !a.someday && ccDates(a, days[1], days[1]).length) out.push({ key: "dl:" + a.id + ":" + days[1], title: "Due tomorrow: " + a.title, body: "A heads-up, so tomorrow is calm." });
  }
  void clock;
  return out;
}
function berlinNow(now: Date) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now), g = (t: string) => p.find((x) => x.type === t)?.value || "00";
  return { today: g("year") + "-" + g("month") + "-" + g("day"), nowMin: +g("hour") * 60 + +g("minute") };
}
const PUSH_DEFAULTS = { enabled: true, quiet_from: "23:00", quiet_to: "08:00", digest_on: true, digest_time: "08:00", deadline_on: true };
// deno-lint-ignore no-explicit-any
async function pushDeliver(messages: any[]) {
  const subs = await db.from("push_subscriptions").select("*").eq("user_id", OWNER).is("failed_at", null);
  if (subs.error || !subs.data || !subs.data.length) return { sent: 0, devices: 0 };
  const vapid = await pushKeys(); if (!vapid) return { sent: 0, devices: subs.data.length };
  let sent = 0;
  for (const m of messages) for (const s of subs.data) {
    const status = await pushSend(s, { title: m.title, body: m.body, tag: m.key, url: PUSH_SITE }, vapid);
    if (status === 404 || status === 410) await db.from("push_subscriptions").update({ failed_at: new Date().toISOString() }).eq("id", s.id);
    else if (status >= 200 && status < 300) { sent++; await db.from("push_subscriptions").update({ last_ok_at: new Date().toISOString() }).eq("id", s.id); }
  }
  return { sent, devices: subs.data.length };
}
async function pushRun() {
  if (!OWNER) return { ok: false };
  const set = await db.from("push_settings").select("*").eq("user_id", OWNER).maybeSingle();
  if (set.error) return { ok: false };
  const L = await ccLoad(); if (L.error) return { ok: false };
  const t = berlinNow(new Date()), due = pushDue(L.actions, L.events, { ...PUSH_DEFAULTS, ...(set.data || {}) }, t.today, t.nowMin, 15), fresh = [];
  for (const m of due) { const ins = await db.from("push_log").insert({ user_id: OWNER, key: m.key }); if (!ins.error) fresh.push(m); }   // the unique key stops a second send
  const r = fresh.length ? await pushDeliver(fresh) : { sent: 0, devices: 0 };
  return { ok: true, due: fresh.length, sent: r.sent };
}
const PUSH_CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
async function pushRoute(req: Request, pathname: string): Promise<Response> {
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", ...PUSH_CORS } });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: PUSH_CORS });
  if (pathname.endsWith("/push/key")) { const k = await pushKeys(); return k ? json({ publicKey: k.publicKey }) : json({ error: "reminders are not set up yet (run _Memory/migration_push.sql)" }, 503); }
  if (pathname.endsWith("/push/run") && req.method === "POST") return json(await pushRun());
  if (pathname.endsWith("/push/test") && req.method === "POST") {
    const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
    const who = token ? await db.auth.getUser(token) : null;
    if (!who || who.error || !who.data.user || who.data.user.id !== OWNER) return json({ error: "sign in first" }, 401);
    const r = await pushDeliver([{ key: "test:" + Date.now(), title: "Reminders are working", body: "This is a test from your planner." }]);
    return json({ ok: true, sent: r.sent, devices: r.devices });
  }
  return json({ error: "not found" }, 404);
}

const app = new Hono();

// Token gate. The token may arrive any of three ways, and any of them is accepted:
//   1. Authorization: Bearer <MCP_TOKEN>            — clients that let you set a header.
//   2. ?token=<MCP_TOKEN> in the URL query string   — clients that only take a URL.
//   3. as the path segment right before /mcp:
//        .../functions/v1/planner-mcp/<MCP_TOKEN>/mcp
//      — the most robust option, because some clients (the claude.ai web connector
//      appears to be one) drop the query string when they call the endpoint, but the
//      URL PATH is always preserved. If MCP_TOKEN isn't set, fail closed.
// The same three places carry AGENT_TOKEN, which gets the restricted agent server instead.
// An AGENT_TOKEN identical to MCP_TOKEN is ignored rather than honoured: it would make the
// "restricted" token the owner token, which is exactly the mistake a second token exists to stop.
function tokenRole(req: Request): "owner" | "agent" | "voice" | null {
  const url = new URL(req.url);
  const header = req.headers.get("authorization") || "";
  const pathMatch = url.pathname.match(/\/([^/]+)\/mcp(?:-voice)?$/);
  const presented = [
    header.replace(/^Bearer\s+/i, "").trim(),
    url.searchParams.get("token") || "",
    pathMatch ? pathMatch[1] : "",
  ].filter(Boolean);
  if (MCP_TOKEN && presented.includes(MCP_TOKEN)) return "owner";
  if (AGENT_TOKEN && AGENT_TOKEN !== MCP_TOKEN && presented.includes(AGENT_TOKEN)) return "agent";
  if (VOICE_TOKEN && VOICE_TOKEN !== MCP_TOKEN && VOICE_TOKEN !== AGENT_TOKEN && presented.includes(VOICE_TOKEN)) return "voice";
  return null;
}

// Shown to Claude when it connects, in text chats and in voice mode alike.
// Health V2 in the voice edition: meals and quick body notes, answered in one or two sentences.
vtool("meal", "Log what you ate. Say the meal (breakfast, shake, lunch, dinner or snack) and what was in it; Claude estimates the items (name, amount, kcal, protein, carbs, fat, how sure). Or name a saved meal, like 'usual breakfast'. Answers with the meal and today's totals.",
  z.object({
    meal: z.enum(["breakfast", "shake", "lunch", "dinner", "snack"]).optional(),
    what: z.string().max(300).optional().describe("what they said they ate"),
    saved: z.string().max(80).optional().describe("a saved meal's name"),
    items: z.array(z.object({ name: z.string().min(1).max(120), amount: z.number().min(0).optional(), unit: z.string().max(16).optional(), kcal: z.number().min(0).optional(), protein_g: z.number().min(0).optional(), carbs_g: z.number().min(0).optional(), fat_g: z.number().min(0).optional(), confidence: z.enum(["high", "medium", "low"]).optional() })).max(20).optional(),
  }), async (a) => {
    const res = vOut(await ALL_DEFS.log_meal.handler({ meal_type: a.meal, description: a.what, saved_meal: a.saved, items: a.items }));
    if (res.question) return res.question;
    return res.error ? "I couldn't log that: " + res.error : res.say;
  });
vtool("body", "A quick body note: say where (like 'right knee', 'lower back', 'left forearm') and what it is. Set clear to true when it is better. Asks which side if it's not clear.",
  z.object({
    where: z.string().min(2).max(80),
    what: z.string().max(120).optional().describe("short: 'sore after squats', 'small cut'"),
    kind: z.enum(["pain", "injury", "condition", "note"]).optional(),
    clear: z.boolean().optional().describe("true when it has gone"),
    recovering: z.boolean().optional().describe("true when it is getting better"),
  }), async (a) => {
    if (a.clear || a.recovering) {
      const res = vOut(await ALL_DEFS.body_note.handler({ action: a.clear ? "clear" : "update", where: a.where, state: a.recovering && !a.clear ? "recovering" : undefined }));
      if (res.question) return res.question.replace(/ \(pass its id\)/, "");
      return res.error ? "I couldn't find a note there: " + res.error : (a.clear ? "Marked as cleared: " : "Marked as recovering: ") + res.note.title + ".";
    }
    if (!a.what) return "What is it? For example 'sore after squats'.";
    const res = vOut(await ALL_DEFS.body_note.handler({ action: "add", where: a.where, title: a.what, kind: a.kind }));
    if (res.question) return res.question;
    return res.error ? "I couldn't save that: " + res.error : "Noted on your " + String(res.where).toLowerCase().replace(/^(.*), (left|right)$/, "$2 $1") + ": " + res.note.title + ".";
  });

vtool("week", "How the week looks, in two short sentences: the busy days, open admin tasks and what is overdue (from Admin), then the free hours left.", z.object({}), async () => {
  const raw = await planRaw(), w = PPPlan.week(raw, PPTime.monday(raw.today));
  const free = PPTime.sayWeek(await timeRaw()).split(/(?<=\.)\s/)[0];
  return PPPlan.say(w) + (free ? " " + free : "");
});
vtool("milestone", "Add or change a milestone on the life timeline. add: what happened (title) and when (a date, a month like 2014-09, or just a year). edit: which one (milestone: its title or id) and only what changes. A Spirit high or low takes direction and strength. line puts it on any row (people.main for meeting someone, places.trips for a trip, spirit.main, work.main …). A milestone can last: until is its last day (\"that low lasted until March\" → until 2025-03), ongoing: true means it is still going (\"this is still ongoing\"), and until: null with ongoing: false makes it a single point again. When the owner says a hard or good time lasted or is still going, edit THAT milestone instead of adding a new one. A stretch has a shape: \"it got better each year\" or \"it slowly faded\" → shape fading; \"it kept getting better\" → building; the same all the way → flat. peak is its hardest (or best) time: \"it was hardest in March 2020\" → peak 2020-03 (without a peak a fading stretch is hardest at its start).", z.object({
  action: z.enum(["add", "edit"]).optional().describe("default add"), milestone: z.string().max(200).optional().describe("edit: the title (or id) of the milestone to change"),
  title: z.string().min(2).max(160).optional().describe("add: what happened; edit: a new title"), when: z.string().min(4).max(10).optional().describe("YYYY, YYYY-MM or YYYY-MM-DD"),
  until: z.string().min(4).max(10).nullable().optional().describe("the last day of the stretch (YYYY, YYYY-MM or YYYY-MM-DD); null = a single point again"),
  ongoing: z.boolean().optional().describe("true = still going; false = not ongoing"),
  shape: SHAPE.optional(), peak: z.string().min(4).max(10).nullable().optional().describe("its hardest (or best) time, YYYY, YYYY-MM or YYYY-MM-DD, between start and end; null clears it"),
  kind: z.enum(MS_KINDS).optional(), direction: DIRECTION.optional(), strength: STRENGTH.optional(), line: LINE_IN.optional().describe(LINE_DESC),
  colour: z.string().max(40).optional().describe("V2.9.2: its own colour on the Life timeline: a name like light orange or teal, or default to clear"),
  people: z.array(z.string().max(120)).max(20).optional().describe("exactly these people were on it (names)"),
  add_person: z.array(z.string().max(120)).max(20).optional().describe("add these people to it (\"I was in Rome with Sam\")"),
  remove_person: z.array(z.string().max(120)).max(20).optional().describe("take these people off it (\"take Alex off that trip\")"),
  role: z.enum(["with", "visiting", "stayed with"]).optional().describe("how the people in add_person were there; for someone already on it this changes their role (\"I stayed with Sam on that trip\")"),
}), async (a) => {
  const shapeSay = (m: { shape?: string; peak?: string | null; peak_precision?: string | null; direction?: string | null }) => (m.shape === "fading" ? ", fading" : m.shape === "building" ? ", building" : "") + (m.peak && m.shape !== "flat" ? ", " + (m.direction === "high" ? "best" : "hardest") + " in " + PPTime.sayDate(m.peak, m.peak_precision || "day") : "");
  const span =(m: { date: string; precision: string; until: string | null; until_precision: string | null; ongoing: boolean; shape?: string; peak?: string | null; peak_precision?: string | null; direction?: string | null }) => (m.ongoing ? ", from " + PPTime.sayDate(m.date, m.precision) + ", still going" : m.until ? ", " + PPTime.sayDate(m.date, m.precision) + " to " + PPTime.sayDate(m.until, m.until_precision || "day") : ", " + PPTime.sayDate(m.date, m.precision)) + (m.ongoing || m.until ? shapeSay(m) : "");
  if ((a.action || "add") === "edit") {
    if (!a.milestone) return "Which milestone? Say its title.";
    if (a.when && !timeWhen(a.when)) return "When was it? Say a year, a month and year, or a full date.";
    const res = vOut(await ALL_DEFS.milestone.handler({ action: "edit", milestone: a.milestone.trim(), title: a.title?.trim(), date: a.when?.trim(), until: a.until === undefined ? undefined : a.until === null ? null : a.until.trim(), ongoing: a.ongoing, shape: a.shape, peak: a.peak === undefined ? undefined : a.peak === null ? null : a.peak.trim(), kind: a.kind, direction: a.direction, strength: a.strength, line: a.line, colour: a.colour, people: a.people, add_person: a.add_person, remove_person: a.remove_person, role: a.role }));
    if (res.error) return "I couldn't change that milestone: " + res.error;
    const m = res.milestone, who = (m.people || []).map((x: { name: string }) => x.name);
    return "Changed " + m.title + span(m) + (a.line || a.kind ? ", on " + m.line.replace(/\..*$/, "").replace("work", "study and work") : "") + (a.colour !== undefined ? (m.colour ? ", coloured " + (m.colour_name || m.colour) : ", back to its line's colour") : "") + (a.people || a.add_person || a.remove_person ? (who.length ? ", with " + who.join(", ") : ", with nobody on it now") : "") + ".";
  }
  if (!a.title || !a.when) return "What happened, and when? A year is enough.";
  const w = timeWhen(a.when); if (!w) return "When was it? Say a year, a month and year, or a full date.";
  const res = vOut(await ALL_DEFS.milestone.handler({ action: "add", title: a.title.trim(), date: a.when.trim(), kind: a.kind, direction: a.direction, strength: a.strength, line: a.line, colour: a.colour, until: a.until ? a.until.trim() : undefined, ongoing: a.ongoing, shape: a.shape, peak: a.peak ? a.peak.trim() : undefined, people: a.people, add_person: a.add_person, role: a.role }));
  if (res.error) return "I couldn't add that milestone: " + res.error;
  return (res.result === "already there" ? "That milestone is already there: " : "Added the milestone ") + a.title.trim() + span(res.milestone) + ".";
});
// V2.9.2: colours on the Life timeline by voice (chapters, milestones, lines, row tints) and the Work / Personal projects split
// V2.9.3: places by voice: merge an auto place (a street or area on the Places list) or a saved place into a saved place, and
// the saved places' names. Reuses merge_place; no coordinates in the answers.
vtool("place", "Places by voice. merge: fold a place into a saved place for good (\"that street is my old flat\", \"Main Street west is my old home\"): from is an auto place by its name on the Places list (e.g. Main Street (west)) or a saved place, into is the saved place; all its visits and hours move, also future stays there, and the old one is archived. list: the names of the saved places (\"which saved places do I have?\"). If two places fit a name it asks which one and changes nothing.", z.object({
  action: z.enum(["merge", "list"]).optional().describe("default merge"),
  from: z.string().min(2).max(160).optional().describe("merge: the place to fold in (its name as on the Places list, or a saved place)"),
  into: z.string().min(2).max(160).optional().describe("merge: the saved place that takes it in"),
}), async (a) => {
  if (a.action === "list") {
    // deno-lint-ignore no-explicit-any
    const all: any[] = ((await owned("points_of_interest").is("archived_at", null)).data || []).filter((p: any) => p.name);
    if (!all.length) return "You have no saved places yet.";
    const names = all.map((p) => String(p.name).trim()).sort((x, y) => x.localeCompare(y));
    return "You have " + names.length + (names.length === 1 ? " saved place: " : " saved places: ") + names.slice(0, 12).join(", ") + (names.length > 12 ? ", and " + (names.length - 12) + " more" : "") + ".";
  }
  if (!a.from || !a.into) return "Which place should go into which saved place? Say both names.";
  const res = vOut(await ALL_DEFS.merge_place.handler({ from: a.from.trim(), into: a.into.trim() }));
  if (res.error) {
    const many = /^more than one (?:saved )?place matches "[^"]*": (.+?)\. (?:Use|Say)/.exec(res.error);
    if (many) { const opts = many[1].split(", "); return "Which one do you mean: " + (opts.length > 1 ? opts.slice(0, -1).join(", ") + " or " + opts[opts.length - 1] : opts[0]) + "? I haven't changed anything."; }
    return "I couldn't merge that: " + res.error.replace(/ \(list kind places, been: true\)/, "");
  }
  const h = Math.round(+res.hours_moved || 0), v = +res.visits_moved || 0, amount = v + (v === 1 ? " visit" : " visits") + ", about " + h + (h === 1 ? " hour" : " hours");
  if (res.result === "already merged") return res.from + " is already part of " + res.into + " (" + amount + "). Nothing changed.";
  return "Moved " + amount + ", from " + res.from + " into " + res.into + "; " + res.from + " is archived. Stays there count as " + res.into + " from now on.";
});
vtool("colour", "Colours on the Life timeline, and which projects line a project is on. what: chapter, milestone, line, row or project. Chapters and milestones: name (a title) or names, or a group: title_has (\"all schools\" → title_has school, or all_of_subtype school once the sub-types are set); colour is a name like light orange, teal, darker orange, golden yellow, or a hex; default clears it. Education chapters take subtype school, university or course (kindergarten counts as school); without their own colour they show the sub-type's colour. line: name is the line (\"make the Trips line teal\" → what line, name Trips; Friends, Family, Relationships, Work projects, Personal projects, Courses, Training …). row: the light band behind a row (Places, Study and work, People, Health, Spirit, Money). project: side work or personal (\"that's a personal project\"); a personal project leaves the Work pillar (it becomes Admin unless it already has another pillar).", z.object({
  what: z.enum(["chapter", "milestone", "line", "row", "project"]),
  name: z.string().min(2).max(200).optional().describe("the chapter, milestone, line, row or project"),
  names: z.array(z.string().min(2).max(200)).max(40).optional().describe("several chapters or milestones at once"),
  title_has: z.string().min(2).max(80).optional().describe("every chapter or milestone whose title has these words"),
  all_of_subtype: z.enum(["school", "university", "course"]).optional().describe("every chapter of this sub-type"),
  subtype: z.enum(["school", "kindergarten", "university", "course"]).optional().describe("set the sub-type of education chapters"),
  colour: z.string().max(40).optional().describe("a colour name or hex; default goes back to the usual colour"),
  side: z.enum(["work", "personal"]).optional().describe("project: Work projects or Personal projects"),
}), async (a) => {
  const say = (h: string | null | undefined) => h ? (colourName(h) || h) : "its usual colour";
  if (a.what === "chapter" || a.what === "milestone") {
    if (a.colour === undefined && !a.subtype) return "What should change: a colour or a sub-type?";
    const group = !!(a.names || a.title_has || a.all_of_subtype);
    if (!group && !a.name) return "Which " + a.what + "? Say its title, or a group like all schools.";
    const args: Record<string, unknown> = { action: "edit", colour: a.colour === undefined ? undefined : a.colour };
    if (a.what === "chapter") { if (a.subtype) args.subtype = a.subtype; if (group) { args.chapters = a.names; args.match_title = a.title_has; args.match_subtype = a.all_of_subtype; } else args.chapter = a.name; }
    else { if (a.subtype) return "Only education chapters have a sub-type."; if (group) { args.milestones = a.names; args.match_title = a.title_has; } else args.milestone = a.name; }
    const res = vOut(await ALL_DEFS[a.what].handler(args));
    if (res.error) return "I couldn't change that: " + res.error;
    const list = res.chapters || res.milestones || [res.chapter || res.milestone];
    // deno-lint-ignore no-explicit-any
    const shown = (x: any) => x.colour_shown !== undefined ? x.colour_shown : x.colour;
    const head = list.length === 1 ? list[0].title : list.length + " " + a.what + "s (" + list.slice(0, 4).map((x: { title: string }) => x.title).join(", ") + (list.length > 4 ? ", …" : "") + ")";
    return "Changed " + head + (a.subtype ? ", sub-type " + (a.subtype === "kindergarten" ? "school" : a.subtype) : "") + (a.colour !== undefined || a.subtype ? ", now " + say(shown(list[0])) : "") + (res.skipped_not_education ? ". Not education, so no sub-type: " + res.skipped_not_education.join(", ") : "") + ".";
  }
  if (a.what === "line" || a.what === "row") {
    if (!a.name) return "Which " + a.what + "?";
    if (a.colour === undefined) return "Which colour?";
    const reset = /^\s*(default|none|reset|clear)\s*$/i.test(a.colour);
    const key = a.what === "line" ? PPTime.LANE_ALIAS[a.name.trim().toLowerCase().replace(/ line$/, "")] : PPTime.ROW_ALIAS[a.name.trim().toLowerCase().replace(/ row$/, "")];
    if (!key) return "I don't know the " + a.what + " \"" + a.name + "\".";
    const args = a.what === "line" ? (reset ? { reset_lane_colours: [key] } : { lane_colours: { [key]: a.colour } }) : (reset ? { reset_row_tints: [key] } : { row_tints: { [key]: a.colour } });
    const res = vOut(await ALL_DEFS.set_planner_settings.handler(args));
    if (res.error) return "I couldn't change that: " + res.error;
    if (reset) return "The " + a.name + " " + a.what + " is back to its usual colour.";
    const hex = a.what === "line" ? res.laneColours && res.laneColours.lanes[key] && res.laneColours.lanes[key].light : res.rowTints && res.rowTints.rows[key] && res.rowTints.rows[key].hex;
    return "The " + a.name + " " + (a.what === "line" ? "line" : "row's band") + " is now " + a.colour.trim() + (hex ? " (" + hex + ")" : "") + ".";
  }
  // project: Work projects or Personal projects, decided by the project's pillar
  if (!a.name || !a.side) return "Which project, and is it a work or a personal project?";
  const f = await timeFind("projects", a.name, "project"); if (f.error) return "I couldn't find that project: " + f.error;
  const cur = f.row.pillar === "planner" ? "admin" : f.row.pillar || null;
  const pillar = a.side === "work" ? "work" : cur && cur !== "work" ? cur : "admin";
  if (cur === pillar) return f.row.title + " is already on " + (a.side === "work" ? "Work projects" : "Personal projects") + ".";
  const up = await db.from("projects").update({ pillar, updated_at: new Date().toISOString() }).eq("id", f.row.id).eq("user_id", OWNER);
  if (up.error) return "I couldn't change that project: " + up.error.message;
  return f.row.title + " is now a " + a.side + " project (pillar " + (pillar === "admin" ? "Admin" : pillar) + "), on " + (a.side === "work" ? "Work projects" : "Personal projects") + " in Study and work.";
});
vtool("work", "Work in one or two sentences: deadlines this week, the next one, and work tasks due. V2.9.5: \"work week\" (view week) says how many work tasks this week and what is due today or next. V2.9.2: with item (a goal or project, Work, Admin or any pillar) it changes that one instead: colour (\"make ArdForm a darker orange\": a colour name, darker, lighter, or automatic), pillar (\"move the guarantee project to Admin\"; V2.9.3: a task too, \"put the passport task on Admin\", which takes it out of No pillar on Admin › Everything), also (a second pillar, \"also People\") and width (V2.9.3: \"make the ArdForm goal wider\": wider, narrower, normal or px).", z.object({
  item: z.string().max(200).optional().describe("a goal, project or (for pillar) an open task, by name"),
  colour: z.string().max(40).optional().describe("a colour name, darker, lighter, or automatic"),
  width: z.string().max(40).optional().describe("the card's width in the trees: wider, narrower, a bit wider, much narrower, normal, or px"),
  pillar: z.string().max(20).optional().describe("health, money, time, work, people, spirit or admin"),
  also: z.string().max(20).optional().describe("a second pillar to add"),
  view: z.enum(["week"]).optional().describe("\"work week\": this week's work tasks in two sentences"),
  week_of: z.string().max(10).optional().describe("for view week: any day in the week, YYYY-MM-DD"),
}), async (a) => {
  if (a.view === "week" || (a.item && /^(this |the )?(work )?week$/i.test(String(a.item).trim()) && !a.colour && !a.pillar && !a.also && !a.width)) return PPWork.sayWeek(await workWeek(a.week_of));
  const raw = await workRaw(false);
  if (!a.item) return PPWork.say(PPWork.overview(raw, raw.today, null));
  if (!a.colour && !a.pillar && !a.also && !a.width) return "What should change for " + a.item + ": its colour, its width or its pillar?";
  // deno-lint-ignore no-explicit-any
  const cands: any[] = [];
  // deno-lint-ignore no-explicit-any
  raw.goals.filter((g: any) => !g.archived_at).forEach((g: any) => cands.push({ kind: "goal", row: g, s: vScore(a.item, g.title) }));
  // deno-lint-ignore no-explicit-any
  raw.projects.forEach((p: any) => cands.push({ kind: "project", row: p, s: vScore(a.item, p.title) }));
  // V2.9.3: an open task can be given a pillar too (goals and projects win a tie)
  // deno-lint-ignore no-explicit-any
  if (a.pillar && !a.colour && !a.width && !a.also) (raw.actions || []).filter((t: any) => !t.done && !t.archived_at && (!t.kind || t.kind === "task")).forEach((t: any) => cands.push({ kind: "task", row: t, s: vScore(a.item, t.title) - 0.01 }));
  cands.sort((x, y) => y.s - x.s);
  if (!cands.length || cands[0].s < 0.45) return "I couldn't find a goal or project called " + a.item + ".";
  if (cands[1] && cands[1].s > 0.45 && cands[0].s - cands[1].s < 0.05 && cands[0].row.id !== cands[1].row.id) return "Which one: " + cands[0].row.title + " or " + cands[1].row.title + "?";
  const hit = cands[0], said: string[] = [];
  if (hit.kind === "task") {
    const res = vOut(await ALL_DEFS.edit_action.handler({ id: hit.row.id, pillar: a.pillar }, {}));
    if (res.error) return "I couldn't change " + hit.row.title + ": " + res.error;
    return "The task " + hit.row.title + " is on " + (PPWork.PILLAR_NAME[PPPillars.parse(a.pillar)] || a.pillar) + " now.";
  }
  const sayW = (w: unknown) => { if (a.width) said.push(w == null ? "is back to the normal width" : "is " + w + " px wide now"); };
  if (hit.kind === "goal") {
    const res = vOut(await ALL_DEFS.edit_goal.handler({ id: hit.row.id, colour: a.colour, width: a.width, pillar: a.pillar, second_pillars: a.also ? Array.from(new Set([...(hit.row.second_pillars || []), a.also])) : undefined }, {}));
    if (res.error) return "I couldn't change " + hit.row.title + ": " + res.error;
    if (a.colour) said.push(res.colour ? "is now " + (res.colour_said || res.colour) : "is back to its automatic shade");
    sayW(res.width);
  } else {
    const res = vOut(await ALL_DEFS.project.handler({ action: "edit", project: hit.row.id, colour: a.colour, width: a.width, pillar: a.pillar, second_pillars: a.also ? Array.from(new Set([...(hit.row.second_pillars || []), a.also])) : undefined }));
    if (res.error) return "I couldn't change " + hit.row.title + ": " + res.error;
    if (a.colour) said.push(res.colour ? "is now " + (res.colour_said || res.colour) : "is back to its automatic shade");
    if (a.width && res.notes && res.notes.length) return "I couldn't change the width of " + hit.row.title + ": " + res.notes.join("; ");
    sayW(res.width);
    if (a.pillar) said.push("is on " + (PPWork.PILLAR_NAME[res.pillar] || res.pillar) + " now");
    if (a.also) said.push("also feeds " + (PPWork.PILLAR_NAME[PPPillars.parse(a.also)] || a.also));
  }
  if (hit.kind === "goal" && a.pillar) said.push("is on " + (PPWork.PILLAR_NAME[PPPillars.parse(a.pillar)] || a.pillar) + " now");
  if (hit.kind === "goal" && a.also) said.push("also feeds " + (PPWork.PILLAR_NAME[PPPillars.parse(a.also)] || a.also));
  return (hit.kind === "goal" ? "The goal " : "") + hit.row.title + " " + said.join(", and ") + ".";
});
vtool("character", "The seven pillar scores in one or two sentences (V2.9.3: the same scores as Home; no money amounts; no numbers while Quiet mode is on).", z.object({}), async () => {
  // deno-lint-ignore no-explicit-any
  const sc: Record<string, any> = await scoresNow().catch(() => ({}));
  if (!Object.keys(sc).length) return PPPillars.say(await characterNow());
  // deno-lint-ignore no-explicit-any
  const L = PPScores.ORDER.map((k: string) => sc[k]).filter(Boolean);
  // deno-lint-ignore no-explicit-any
  if (L.some((s: any) => s.grief)) return "Quiet mode is on, so I'll leave the numbers out. You can turn it off in Settings.";
  // deno-lint-ignore no-explicit-any
  const have = L.filter((s: any) => s.score != null), none = L.filter((s: any) => s.score == null);
  // deno-lint-ignore no-explicit-any
  const a = have.map((s: any) => s.name + " " + s.score + (s.set_by_you ? " (set by you)" : "")).join(", ");
  // deno-lint-ignore no-explicit-any
  return (a ? a + "." : "No pillar has a score yet.") + (none.length ? " " + none.map((s: any) => s.name).join(", ") + (none.length > 1 ? " have" : " has") + " no score yet." : "");
});
vtool("score", "A pillar's score: read it ('how's my Work score?'), set it by hand ('set my Admin score to 70', 'until Sunday', 'for this week'), go back to the calculated one ('use the calculated score again'), or change what counts ('make Training count 40 %', 'reset the Health weights'). action: get, set, clear, weight or reset_weights. pillar: health, money, time, work, people, spirit or admin. part: a part's name (Rest, Training, Food, Medical; Sleep window, Work in bounds, Free time; Delivery, Momentum, Balance; Contact, Tone, Follow-through; Mood, Life force; Overdue, Waiting, On time; Trend, Range).",
  z.object({ pillar: z.string().max(40).optional(), action: z.enum(["get", "set", "clear", "weight", "reset_weights"]).optional(), value: z.number().min(0).max(100).optional(), until: z.string().max(40).optional(), part: z.string().max(40).optional(), weight: z.number().min(0).max(100).optional() }),
  // deno-lint-ignore no-explicit-any
  async (a: any) => {
    const act = a.action || "get", k = a.pillar ? PPScores.key(a.pillar) : null, today = berlinToday();
    if (a.pillar && !k) return "Which pillar: Health, Money, Time and Place, Work, People, Spirit or Admin?";
    if (act === "get") {
      if (!k) return vtoolCharacter();
      return PPScores.say((await scoresNow())[k]);
    }
    if (!k) return "Which pillar?";
    if (act === "set") {
      if (a.value == null) return "What number should it be, from 0 to 100?";
      if (a.until && !PPScores.untilFrom(a.until, today)) return "Until when? A date, or something like this week or next week.";
      const r = await PPScores.setManual(db, k, a.value, a.until || null, { userId: OWNER, today });
      const s = (await scoresNow(true))[k];
      return s && s.grief ? "Done, " + PPScores.NAMES[k] + " is set by you" + (r.manual && r.manual.until ? " until " + r.manual.until : "") + "." : r.sentence;
    }
    if (act === "clear") { const r = await PPScores.setManual(db, k, null, null, { userId: OWNER, today }); const s = (await scoresNow(true))[k]; return r.sentence + (s && !s.grief && s.score != null ? " It's " + s.score + " now." : ""); }
    if (act === "weight") {
      if (!a.part || a.weight == null) return "Which part, and how much should it count?";
      try { return (await PPScores.setWeight(db, k, a.part, a.weight, { userId: OWNER, today })).sentence; } catch (e) { return String((e as Error).message || e); }
    }
    return (await PPScores.resetWeights(db, k, { userId: OWNER, today })).sentence;
  });
async function vtoolCharacter(): Promise<string> {
  // deno-lint-ignore no-explicit-any
  const sc: Record<string, any> = await scoresNow().catch(() => ({}));
  // deno-lint-ignore no-explicit-any
  const L = PPScores.ORDER.map((k: string) => sc[k]).filter(Boolean);
  // deno-lint-ignore no-explicit-any
  if (L.some((s: any) => s.grief)) return "Quiet mode is on, so I'll leave the numbers out.";
  // deno-lint-ignore no-explicit-any
  return L.filter((s: any) => s.score != null).map((s: any) => s.name + " " + s.score).join(", ") + ".";
}
const SERVER_INSTRUCTIONS = [
  "The planner has seven pillars, what the owner has: Health, Money, Time and Place (key time; place works too: the lens on when things happen, where the hours went and where the owner was, with the places they've been and like; it owns no tasks), Work (the job: Google and ArdForm Geo), People, Spirit and Admin (personal-life tasks and admin projects: errands, paperwork, the home, the driving licence; its key is admin, and the old name planner still works). Skills is parked. Each has ONE score 0–100 built from named parts with weights that add up to 100 (V2.9.3, the same number on Home, the pillar pages and in voice): get_character gives all seven with their parts and plain-word reasons; score reads one, sets it by hand (the calculated score stays alongside; until 'this week' means the coming Sunday), clears it, or changes a part's weight (the others scale so the total stays 100). Health's parts are always in the order Rest, Training, Food, Medical. Never say a money amount. Scores always carry their numbers; only when a Score has quiet true (the owner's Quiet mode) never say a score or a part's number. When a Score has tender true (a loss within the last year) the numbers are fine, but never speak of recovery or improving and never read scores in the same breath as the loss. A pillar with no score has no value yet, so never state one. Goals, projects, tasks, events and notes take a pillar (and second_pillars); old area names still work (Career is Work, Maintenance is Admin, Growth is Spirit). get_week gives the Admin week; voice week says it in two sentences.",
  "Work has two sides, Google and ArdForm Geo: get_work for both, get_project for one project, project to add or change one, link_to_project to link an email, document, note, task, event, transaction or invoice. Google work is titles, dates and status only: never copy internal employer documents, data or work email into the planner, and never attach amounts to Google projects (that is salary, already in Money).",
  "Under the pillars are five Data parts, where the data comes from: Numbers (Garmin, Hevy, bank data, trackers), Things (the Command Center: tasks, events, habits, projects, goals, people records, places), My words (the owner's notes, day summaries, and From Claude, which is your own working notes in agent memory), Others' words (emails and messages from outside) and Knowledge (documents and files).",
  "The journal is the owner's. Never write a note to it unless the owner asks for that note (add_note with owner_asked: true); otherwise use suggest_journal, which shows on Spirit and becomes an entry only when they accept. Your own observations go to agent memory (From Claude) or a day summary.",
  "Spirit: at the end of a day or when asked, save_day_summary with small cards: practical ones (work, projects, prompting, admin) and personal ones (how the owner felt, what was on their mind) kept apart; for personal cards add tone and emotion as your guess. mood sets or corrects a day (the owner's word always wins); log_checkin takes the owner's emotion; experience logs travel, concerts, events, nice things and inspiration (they fill life force); get_spirit_stat and explain_life_force answer how they are doing. The Spirit curve (the Spirit row on the Life timeline, curve in get_spirit_stat) follows the daily mood where it is logged and the high and low moments everywhere else; around a hard time (a loss, grief) never speak of scores, recovery or improving. Never read journal text aloud unless asked.",
  "The user's personal planner (one person, Europe/Berlin time).",
  "Day summary (V2.9.1): near the end of any conversation where something happened (a decision, a plan, how the owner felt, news about someone), save or update the day's summary cards with save_day_summary without being asked; \"save my day\" means do it now. The same bullet is skipped and a card with the same title is replaced, so saving again is safe. Give every card a pillar (its colour; time = Time and Place) and, when known, the time it happened (time '14:30' or '18:45-19:20'; never made up): cards are sorted by time and sit at that time on the Day page's timeline. A card shown with a guessed pillar can be corrected with edit_day_entry (pillar) or by voice (save_summary refile). Home shows a nudge after 21:00 when the day has no summary.",
  "For 'what's my day', a morning check-in or any voice conversation, call get_today_overview first: one small call with times and titles. Use get_agenda, list_* or search tools only when more detail is needed.",
  "In voice mode the answer is spoken: keep it short, lead with times and titles, never read out ids, JSON or long lists, and prefer one tool call over several.",
  "To add something said aloud, quick_add takes plain language (\"call the landlord Wed 10:00\").",
  "Archive, never delete. Health notes and notes about other people are private: summarise them, and only read details aloud when asked.",
  "Health: what the owner ate goes to log_meal (you estimate each item, with how sure you are), aches, injuries and conditions to body_note (it asks which side when unclear), weight, waist and blood pressure to log_measurement. get_body and get_food read them back.",
  "Garmin and Hevy (V2.9.8): the automatic syncs are switched off and the owner will not add their keys. You read Garmin Connect and Hevy in the browser and write them with upsert_health (kind day for a Garmin day, kind workout for a Hevy session); what you write counts exactly like synced data on Home, the Health page, the Day page and the Health score. Read today's Garmin day when the owner asks or at a check-in, and send a day again later (in the evening or the next morning) so it is not left partial. Never tell the owner a Garmin or Hevy sync failed or that a key is missing: get_sync_status shows only when each was last updated.",
  "Music (V2.8): get_music for top artists and tracks of a period, what was played on a day, or one artist's history with the concerts linked to them; experience takes artists so a concert or festival links to the artists it had. Spotify syncs every two hours by itself.",
  "For money from the banks, the owner signs in to each bank in the browser and approves 2FA; you read balances and transactions and send them with push_finance (get_finance view freshness lists what to read and how). Read-only: never click anything that moves money, and never keep a full IBAN or card number.",
  "Money: get_money_stat for the stat, get_finance views net_worth, spending, loans and investments for detail; finance_to_check and categorise for transactions the rules could not place; update_balance or log_transaction for a number the owner tells you. If a read missed an account or a month, say so rather than guessing.",
  "Time: get_time_stat for free hours this week, get_time for hours per area and the busiest weeks, get_timeline for the life timeline. The owner builds the timeline by talking: chapter and milestone add, edit or archive (store only what the owner said; a year or a month is enough when the day is unknown). A milestone can last: when the owner says a hard or good time lasted ('that low lasted until March', 'the Rome trip was the whole week') or is still going, edit that milestone with until (its last day) or ongoing: true instead of adding a second one; until: null with ongoing: false makes it a single point again. line puts a milestone on any row (meeting someone goes on people.main). A trip or moment takes the people on it as real links (milestone people, add_person, remove_person; voice milestone too): 'I was in Rome with Sam' adds Sam to that trip; never keep companions only in the note. get_person_context lists the trips together. Where someone lives: edit_person location, and their home as homePlaceId (a saved place; the pin follows it) or homeAddress (geocoded); voice person does the same. habit lists, edits, pauses or ticks habits. Durations marked default are assumptions: say so when totals depend on them.",
].join(" ");
async function withInstructions(res: Response, instructions = SERVER_INSTRUCTIONS): Promise<Response> {
  try {
    const text = await res.clone().text(), sse = /^\s*(event:|data:)/.test(text);
    const json = sse ? text.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).join("") : text;
    const msg = JSON.parse(json);
    if (!msg || !msg.result || typeof msg.result !== "object") return res;
    msg.result.instructions = instructions;
    const body = sse ? "event: message\ndata: " + JSON.stringify(msg) + "\n\n" : JSON.stringify(msg);
    const h = new Headers(res.headers); h.delete("content-length");
    return new Response(body, { status: res.status, headers: h });
  } catch { return res; }
}

// Path-agnostic routing. Depending on the Supabase runtime version, the Hono app
// may see the request path WITH the function-name prefix (/planner-mcp/mcp) or
// WITHOUT it (/mcp) — so instead of mounting under a fixed prefix, we match on the
// path suffix. Any path ending in /mcp is the MCP endpoint (bearer-gated);
// everything else is the unauthenticated health check.
app.all("*", async (c) => {
  const pathname = new URL(c.req.url).pathname;
  if (/\/push\/(key|run|test)$/.test(pathname)) return await pushRoute(c.req.raw, pathname);
  if (pathname.endsWith("/goal-scores/refresh")) {
    const k = c.req.header("x-cron-key") || "", row = await db.from("knowledge_cron_key").select("key").eq("id", 1).maybeSingle();
    if (!row.data || !k || k !== row.data.key) return c.json({ error: "unauthorized" }, 401);
    return c.json(await refreshGoalScores());
  }
  // The voice edition: its own token, a short list of tools, spoken answers.
  if (pathname.endsWith("/mcp-voice") && !pathname.includes("/.well-known/")) {
    if (tokenRole(c.req.raw) !== "voice") return c.json({ error: "unauthorized" }, 401);
    if (!OWNER) return c.json({ error: "server not configured: OWNER_USER_ID is unset" }, 500);
    let vInit = false;
    if (c.req.method === "POST") { try { const b = await c.req.raw.clone().json(); vInit = !!b && !Array.isArray(b) && b.method === "initialize"; } catch { /* not JSON */ } }
    const vres = await voiceHttpHandler(c.req.raw);
    return vInit ? await withInstructions(vres, VOICE_INSTRUCTIONS) : vres;
  }
  if (pathname.endsWith("/mcp") && !pathname.includes("/.well-known/")) {
    const role = tokenRole(c.req.raw);
    if (!role || role === "voice") return c.json({ error: "unauthorized" }, 401);
    if (!OWNER) return c.json({ error: "server not configured: OWNER_USER_ID is unset" }, 500);
    let isInit = false;
    if (role !== "agent" && c.req.method === "POST") { try { const b = await c.req.raw.clone().json(); isInit = !!b && !Array.isArray(b) && b.method === "initialize"; } catch { /* not JSON */ } }
    const res = await (role === "agent" ? agentHttpHandler : httpHandler)(c.req.raw);
    return isInit ? await withInstructions(res) : res;
  }
  // Health check ONLY at the function root. Everything else — crucially the OAuth
  // discovery probes an MCP client fires on connect (/.well-known/oauth-protected-
  // resource, /.well-known/oauth-authorization-server, /register, /authorize,
  // /token) — must 404. If those return 200, the client thinks this server offers
  // an OAuth sign-in service, tries to register an OAuth client, and fails with
  // "couldn't register with the sign-in service". A 404 tells it there is no OAuth
  // here, so it connects using the ?token= URL instead.
  const isRoot = pathname === "/" || pathname === "" ||
    pathname.endsWith("/planner-mcp") || pathname.endsWith("/planner-mcp/");
  if (isRoot) {
    return c.json({
      service: "personal-planner MCP",
      endpoint: ".../functions/v1/planner-mcp/mcp",
      ownerConfigured: !!OWNER,
      tokenConfigured: !!MCP_TOKEN,
      agentTokenConfigured: !!AGENT_TOKEN && AGENT_TOKEN !== MCP_TOKEN,
    });
  }
  return c.json({ error: "not found" }, 404);
});

export default app;
