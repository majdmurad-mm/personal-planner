// Planner V2.8: one Garmin day -> health_daily columns. The connector's upsert_health (kind day) and the nightly sync
// (edge function health-ingest) both use this, so a day is saved the same way whichever path it came by.
// Missing fields stay undefined (never 0); null clears a wrong value. The *_corrected columns (hand-set sleep) are
// never written here, so a correction always wins over the sync.
// deno-lint-ignore-file no-explicit-any
type Pair = [number, number];
const clean = (s: any, lo: number, hi: number, minH = 0): Pair[] | null | undefined => {
  if (s === undefined) return undefined;
  if (s === null) return null;
  if (!Array.isArray(s)) return undefined;
  const out = s.filter((p: any) => Array.isArray(p) && p.length >= 2 && isFinite(p[0]) && isFinite(p[1]) && p[0] >= minH && p[0] <= 24 && p[1] >= lo && p[1] <= hi)
    .map((p: any) => [Math.round(p[0] * 1000) / 1000, Math.round(p[1])] as Pair)
    .sort((a: Pair, b: Pair) => a[0] - b[0]);
  return out.slice(0, 480);
};
export function healthDayFields(a: any): Record<string, unknown> {
  const f: Record<string, unknown> = {
    sleep_score: a.sleepScore, sleep_minutes: a.sleepMinutes, bed_time: a.bedTime, wake_time: a.wakeTime,
    deep_minutes: a.deepMinutes, light_minutes: a.lightMinutes, rem_minutes: a.remMinutes, awake_minutes: a.awakeMinutes,
    sleep_stress: a.sleepStress, resting_hr: a.restingHr, hrv_avg: a.hrvAvg, hrv_status: a.hrvStatus, max_hr: a.maxHr,
    hrv_weekly_avg: a.hrvWeeklyAvg,
    body_battery_now: a.bodyBatteryNow, body_battery_high: a.bodyBatteryHigh, body_battery_low: a.bodyBatteryLow,
    body_battery_charged: a.bodyBatteryCharged, body_battery_drained: a.bodyBatteryDrained,
    stress_avg: a.stressAvg, stress_low_minutes: a.stressLowMinutes, stress_medium_minutes: a.stressMediumMinutes,
    stress_high_minutes: a.stressHighMinutes, steps: a.steps, steps_goal: a.stepsGoal, intensity_minutes: a.intensityMinutes,
    active_calories: a.activeCalories, vo2_max: a.vo2Max, training_readiness: a.trainingReadiness, source: a.source,
  };
  const bb = a.bodyBatteryCurve !== undefined ? a.bodyBatteryCurve : a.body_battery_series !== undefined ? a.body_battery_series : a.bodyBatterySeries;
  f.body_battery_curve = clean(bb, 0, 100);
  // Garmin's negative stress values are 'rest' / 'activity' markers: dropped
  f.stress_series = clean(a.stressSeries !== undefined ? a.stressSeries : a.stress_series, 0, 100);
  f.heart_rate_series = clean(a.heartRateSeries !== undefined ? a.heartRateSeries : a.heart_rate_series, 25, 250);
  // overnight HRV readings may start the evening before: hours from -12 (noon the day before) to 24
  f.hrv_readings = clean(a.hrvReadings !== undefined ? a.hrvReadings : a.hrv_readings, 1, 300, -12);
  return f;
}
// Plain bounds for the fields the sync sends without zod (the connector validates with zod itself).
const BOUNDS: Record<string, [number, number]> = {
  sleep_score: [0, 100], sleep_minutes: [0, 1440], deep_minutes: [0, 1440], light_minutes: [0, 1440], rem_minutes: [0, 1440],
  awake_minutes: [0, 1440], sleep_stress: [0, 100], resting_hr: [20, 150], hrv_avg: [1, 300], hrv_weekly_avg: [1, 300],
  max_hr: [30, 250], body_battery_now: [0, 100], body_battery_high: [0, 100], body_battery_low: [0, 100],
  body_battery_charged: [0, 200], body_battery_drained: [0, 200], stress_avg: [0, 100], stress_low_minutes: [0, 1440],
  stress_medium_minutes: [0, 1440], stress_high_minutes: [0, 1440], steps: [0, 100000], steps_goal: [0, 100000],
  intensity_minutes: [0, 1440], active_calories: [0, 20000], vo2_max: [10, 90], training_readiness: [0, 100],
};
export function checkHealthFields(f: Record<string, unknown>): string | null {
  for (const [k, [lo, hi]] of Object.entries(BOUNDS)) {
    const v = f[k];
    if (v === undefined || v === null) continue;
    if (typeof v !== "number" || !isFinite(v) || v < lo || v > hi) return k + " is out of range";
  }
  for (const k of ["bed_time", "wake_time"]) {
    const v = f[k];
    if (v != null && !(typeof v === "string" && /^\d\d:\d\d$/.test(v))) return k + " must be HH:MM";
  }
  if (f.hrv_status != null && (typeof f.hrv_status !== "string" || (f.hrv_status as string).length > 30)) return "hrv_status is not a word";
  return null;
}
