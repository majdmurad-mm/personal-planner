/* PPHevy (Planner V2.9.6): Hevy's official API (v1) → the planner's workout rows. Pure: no database, no network.
   Used by the hevy-sync edge function (hourly, and "Sync now" in Settings) and its tests.

   API (https://api.hevyapp.com, header api-key, Hevy Pro): GET /v1/workouts/events?since=ISO&page&pageSize<=10 gives
   { page, page_count, events: [{ type: "updated", workout } | { type: "deleted", id, deleted_at }] }, newest first.
   A workout: { id, title, routine_id, description, start_time, end_time, updated_at, exercises: [{ index, title, notes,
   exercise_template_id, superset_id, sets: [{ index, type: normal|warmup|dropset|failure, weight_kg, reps,
   distance_meters, duration_seconds, rpe }] }] }. Muscles come from GET /v1/exercise_templates/{id}
   (primary_muscle_group, secondary_muscle_groups). The API has no personal-record flag: a set is a PR when its
   estimated one-rep max beats every earlier set of the same exercise in the planner (HV.markPrs).
   Workouts are matched by Hevy's id (workouts.source = 'hevy', source_id = the id). A workout saved by hand earlier
   (with Hevy's short share id, or manual-…) on the same day and within 20 minutes of the start is the same workout:
   it is updated and takes the API id, never doubled (HV.matchExisting). */
(function (g) {
  var HV = {}, TZ = "Europe/Berlin";
  var dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
  HV.MUSCLE = { abdominals: "abs", shoulders: "shoulders", biceps: "biceps", triceps: "triceps", forearms: "forearms", quadriceps: "quads", hamstrings: "hamstrings",
    calves: "calves", glutes: "glutes", abductors: "glutes", adductors: "adductors", lats: "lats", upper_back: "lats", traps: "traps", lower_back: "lower_back", chest: "chest" };
  HV.muscle = function (m) { return HV.MUSCLE[String(m || "").toLowerCase()] || null; };
  HV.UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  HV.day = function (iso) { return dayFmt.format(new Date(iso)); };
  var num = function (v) { return v == null || v === "" || isNaN(+v) ? null : +v; };

  /* One API workout → the fields upsert_workout saves. routines: { id: title }. */
  HV.toWorkout = function (w, routines) {
    var st = w.start_time ? Date.parse(w.start_time) : NaN, en = w.end_time ? Date.parse(w.end_time) : NaN;
    var dur = isFinite(st) && isFinite(en) && en > st ? Math.max(1, Math.min(600, Math.round((en - st) / 60000))) : null;
    var exs = (w.exercises || []).slice().sort(function (a, b) { return (a.index || 0) - (b.index || 0); }).map(function (ex) {
      return { name: String(ex.title || "Exercise").trim(), templateId: ex.exercise_template_id || null,
        sets: (ex.sets || []).slice().sort(function (a, b) { return (a.index || 0) - (b.index || 0); }).map(function (s) {
          var t = String(s.type || "normal").toLowerCase();
          return { weightKg: num(s.weight_kg), reps: num(s.reps) == null ? null : Math.round(+s.reps), distanceM: num(s.distance_meters), durationSeconds: num(s.duration_seconds) == null ? null : Math.round(+s.duration_seconds), rpe: num(s.rpe), type: /^(normal|warmup|dropset|failure)$/.test(t) ? t : "normal" };
        }) };
    }).filter(function (ex) { return ex.sets.length; });
    return { sourceId: String(w.id), date: isFinite(st) ? HV.day(st) : null, startedAt: isFinite(st) ? new Date(st).toISOString() : null, durationMinutes: dur,
      routine: (w.routine_id && routines && routines[w.routine_id]) || null, title: w.title ? String(w.title).trim() : null, notes: w.description ? String(w.description) : null,
      updatedAt: w.updated_at || null, exercises: exs };
  };
  /* The set rows (exercise_index, set_index, …) and totals of one workout. */
  HV.setRows = function (wk) {
    var rows = [], volume = 0;
    wk.exercises.forEach(function (ex, ei) { ex.sets.forEach(function (s, si) {
      if (s.type !== "warmup" && s.weightKg != null && s.reps != null) volume += s.weightKg * s.reps;
      rows.push({ exercise_index: ei, set_index: si, exercise: ex.name, exercise_template_id: ex.templateId, set_type: s.type, weight_kg: s.weightKg, reps: s.reps,
        distance_m: s.distanceM, duration_seconds: s.durationSeconds, rpe: s.rpe, is_pr: false });
    }); });
    return { rows: rows, volume: Math.round(volume * 10) / 10 };
  };
  HV.e1rm = function (w, r) { return w > 0 && r > 0 ? w * (1 + Math.min(r, 30) / 30) : 0; };
  /* Mark the PR sets: best: { exerciseKey: best e1RM before this workout }. Only an exercise with earlier history can
     have a PR; one PR per exercise at most (its best set). Returns the count. */
  HV.markPrs = function (rows, best) {
    var by = {}, n = 0;
    rows.forEach(function (r) { if (r.set_type === "warmup") return; var v = HV.e1rm(r.weight_kg, r.reps), k = String(r.exercise).toLowerCase(); if (!v) return; if (!by[k] || v > by[k].v) by[k] = { v: v, r: r }; });
    Object.keys(by).forEach(function (k) { if (best && best[k] && by[k].v > best[k] + 0.01) { by[k].r.is_pr = true; n++; } });
    return n;
  };
  /* An existing planner workout that is this one: the same Hevy id, else (saved by hand) the same day with a start
     within 20 minutes, else the same day and the same title or routine when no start was saved. */
  HV.matchExisting = function (wk, rows) {
    var list = (rows || []).filter(function (r) { return r && !r.archived_at; }), hit = list.filter(function (r) { return r.source === "hevy" && r.source_id === wk.sourceId; })[0];
    if (hit) return hit;
    var cand = list.filter(function (r) { return String(r.date).slice(0, 10) === wk.date && !(r.source === "hevy" && HV.UUID.test(String(r.source_id || ""))); });
    var t = wk.startedAt ? Date.parse(wk.startedAt) : NaN;
    hit = cand.filter(function (r) { return r.started_at && isFinite(t) && Math.abs(Date.parse(r.started_at) - t) <= 20 * 60000; })[0];
    if (hit) return hit;
    var low = function (x) { return String(x || "").trim().toLowerCase(); };
    return cand.filter(function (r) { return !r.started_at && ((wk.title && low(r.title) === low(wk.title)) || (wk.routine && low(r.routine) === low(wk.routine))); })[0] || null;
  };
  /* Events (newest first, as the API gives them) → oldest first, one per workout (the latest wins). */
  HV.orderEvents = function (events) {
    var seen = {}, out = [];
    (events || []).forEach(function (e) { var id = e && (e.type === "deleted" ? e.id : e.workout && e.workout.id); if (!id || seen[id]) return; seen[id] = 1; out.push(e); });
    return out.reverse();
  };
  /* Plain reasons for the sync status (Settings › Health check, get_sync_status.hevy). */
  HV.REASONS = {
    no_key: "no key: add HEVY_API_KEY in Supabase › Edge Functions › Secrets (make it at hevy.com/settings?developer)",
    key_rejected: "key rejected: Hevy refused HEVY_API_KEY; make a new key at hevy.com/settings?developer and replace the secret",
    unreachable: "Hevy could not be reached; the next hourly run tries again",
    changed: "Hevy's answer was not what the planner expects",
    refused: "the planner refused the data",
    other: "an unexpected error"
  };
  g.PPHevy = HV;
  if (typeof module !== "undefined" && module.exports) module.exports = HV;
})(typeof globalThis !== "undefined" ? globalThis : this);
