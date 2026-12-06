"""Planner V2.8: the nightly Garmin sync (runs in GitHub Actions, see .github/workflows/garmin-sync.yml).

1. Asks the planner (edge function health-ingest, with the sync key) which days to fetch and for the latest saved
   Garmin session tokens: always yesterday and today; on the first run also every day since Garmin data started that
   is missing numbers or the stress / Body Battery curves.
2. Logs in to Garmin with those tokens (falls back to the GARMIN_TOKENS secret). No password, no 2FA.
3. Reads each day (summary, sleep, stress + Body Battery curves, heart rate through the day, HRV, training readiness)
   and sends it to the planner, which saves it the same way as upsert_health (one row per day, replaced, never doubled).
4. Reports the result and hands back the refreshed tokens, so the session keeps renewing.

The repository is public, so the Action log is public: this script prints ONE line, "sync ok, N days" or
"sync failed: <plain reason>". It never prints a health value, a date-by-date list, an account detail or a token.
Exit codes: 0 ok (or skipped), 1 failed (the workflow retries once after 15 minutes; the second attempt reports the
failure). A key problem is not retried: the job tells the planner through /ping, with only the reason code (V2.9.1).

V2.9.1 schedule: GitHub cron is UTC only, so the workflow has four cron lines (07:00, 08:00, 15:00, 16:00 UTC) and this
script runs only for the one that is 09:00 or 17:00 in Berlin that day (winter or summer time); the others print
"skipped" and stop. A late start does not matter: the check uses the cron line that started the run.
"""
import json
import logging
import re
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

logging.disable(logging.CRITICAL)
sys.excepthook = lambda *a: print("sync failed: unexpected error")   # never a traceback in the public log

try:
    from zoneinfo import ZoneInfo
    BERLIN = ZoneInfo("Europe/Berlin")
except Exception:   # pragma: no cover
    BERLIN = timezone.utc

PLANNER = os.environ.get("PLANNER_INGEST_URL", "https://eqguvoaysqspogtdmpun.supabase.co/functions/v1/health-ingest")
PAUSE_BACKFILL = float(os.environ.get("GARMIN_PAUSE", "3"))
BERLIN_HOURS = (9, 17)   # the two runs a day, Berlin time
KEY_RE = re.compile(r"^pps_[A-Za-z0-9_-]{40,60}$")
REASONS = {
    "login_expired": "the Garmin login expired",
    "changed": "Garmin changed something",
    "unreachable": "Garmin could not be reached",
    "refused": "the planner refused the data",
    "not_connected": "the sync key or the Garmin tokens are missing",
    "no_key": "there is no sync key in the GitHub secret PLANNER_SYNC_KEY",
    "key_malformed": "the GitHub secret PLANNER_SYNC_KEY does not look like a planner sync key",
    "key_rejected": "the planner did not accept the sync key (make a new one in Settings > Health and update the secret)",
    "no_tokens": "there are no Garmin tokens (run tools/garmin_login.py and set the secret GARMIN_TOKENS)",
    "other": "an unexpected error",
}


class SyncError(Exception):
    def __init__(self, code):
        super().__init__(code)
        self.code = code


KEY_CODES = ("no_key", "key_malformed", "key_rejected")


# ---------- planner calls ----------
def clean_key(k):
    """The key as pasted: spaces, line breaks, quotes and invisible characters around it are not part of it."""
    k = re.sub("[\u200b-\u200d\ufeff]", "", k or "").strip()
    return k.strip("\"'`").strip()


def sync_key():
    key = clean_key(os.environ.get("PLANNER_SYNC_KEY", ""))
    if not key:
        raise SyncError("no_key")
    if not KEY_RE.match(key):
        raise SyncError("key_malformed")
    return key


def post(path, body, key=None):
    headers = {"content-type": "application/json"}
    if key:
        headers["authorization"] = "Bearer " + key
    req = urllib.request.Request(PLANNER + path, data=json.dumps(body).encode(), method="POST", headers=headers)
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode() or "{}")


def planner(path, body):
    key = sync_key()
    try:
        return post(path, body, key)
    except urllib.error.HTTPError as e:
        raise SyncError("key_rejected" if e.code in (401, 403) else "refused")
    except Exception:
        raise SyncError("refused")


def ping(code, test=False):
    """Tell the planner about a key problem without a key: only the reason code is sent."""
    try:
        post("/ping", {"code": code, "test": bool(test)})
    except Exception:
        pass


def slot_ok(schedule, now=None):
    """True when the cron line that started this run is 09:00 or 17:00 Berlin today. No schedule (started by hand) = True."""
    m = re.match(r"^\s*(\d+)\s+(\d+)\s", schedule or "")
    if not m:
        return True
    now = now or datetime.now(timezone.utc)
    hour_utc = int(m.group(2))
    # the cron moment today in UTC (a late start can push 'now' past midnight; use the day the cron fired)
    fired = now.replace(hour=hour_utc, minute=int(m.group(1)), second=0, microsecond=0)
    if fired > now + timedelta(minutes=5):
        fired -= timedelta(days=1)
    return fired.astimezone(BERLIN).hour in BERLIN_HOURS


# ---------- shaping Garmin's answers ----------
def num(v):
    try:
        if v is None or isinstance(v, bool):
            return None
        f = float(v)
        return None if f != f else f
    except (TypeError, ValueError):
        return None


def whole(v, lo=None, hi=None):
    f = num(v)
    if f is None:
        return None
    i = int(round(f))
    if (lo is not None and i < lo) or (hi is not None and i > hi):
        return None
    return i


def minutes(seconds):
    f = num(seconds)
    return None if f is None or f < 0 else min(1440, int(round(f / 60)))


def hour_of(ms, day):
    """Garmin's GMT milliseconds -> hours since local (Berlin) midnight of `day`; None outside the day."""
    f = num(ms)
    if f is None:
        return None
    t = datetime.fromtimestamp(f / 1000, tz=timezone.utc).astimezone(BERLIN)
    if t.strftime("%Y-%m-%d") != day:
        return None
    return round(t.hour + t.minute / 60 + t.second / 3600, 3)


def series(pairs, day, value_index=1, lo=0, hi=300, step_min=None, max_points=480):
    """[[ms, ..value..], ...] -> [[hour, value], ...] sorted, values outside lo..hi dropped (Garmin's -1/-2 markers),
    averaged into step_min buckets when given (or when there are more than max_points)."""
    pts = []
    for p in pairs or []:
        if not isinstance(p, (list, tuple)) or len(p) <= value_index:
            continue
        h = hour_of(p[0], day)
        v = num(p[value_index])
        if h is None or v is None or v < lo or v > hi:
            continue
        pts.append((h, v))
    pts.sort()
    if step_min is None and len(pts) > max_points:
        step_min = 5
    if step_min:
        buckets = {}
        for h, v in pts:
            b = int(h * 60 // step_min)
            buckets.setdefault(b, []).append(v)
        pts = [(round((b * step_min + step_min / 2) / 60, 3), sum(vs) / len(vs)) for b, vs in sorted(buckets.items())]
    return [[h, int(round(v))] for h, v in pts][:max_points]


def clock(local_ms):
    """Garmin's *TimestampLocal (local wall time encoded as if UTC) -> 'HH:MM'."""
    f = num(local_ms)
    if f is None:
        return None
    return datetime.fromtimestamp(f / 1000, tz=timezone.utc).strftime("%H:%M")


def first(d, *keys):
    for k in keys:
        if isinstance(d, dict) and d.get(k) is not None:
            return d.get(k)
    return None


def build_day(day, summary, sleep, stress, hr, hrv, readiness):
    """Garmin's raw answers for one day -> the planner's upsert_health fields (camelCase). Missing = left out."""
    out = {"date": day, "source": "garmin"}
    s = summary if isinstance(summary, dict) else {}
    out["steps"] = whole(s.get("totalSteps"), 0, 100000)
    out["stepsGoal"] = whole(s.get("dailyStepGoal"), 0, 100000)
    out["restingHr"] = whole(first(s, "restingHeartRate") or (hr or {}).get("restingHeartRate"), 20, 150)
    out["maxHr"] = whole(first(s, "maxHeartRate") or (hr or {}).get("maxHeartRate"), 30, 250)
    out["stressAvg"] = whole(first(s, "averageStressLevel") or (stress or {}).get("avgStressLevel"), 0, 100)
    out["stressLowMinutes"] = minutes(s.get("lowStressDuration"))
    out["stressMediumMinutes"] = minutes(s.get("mediumStressDuration"))
    out["stressHighMinutes"] = minutes(s.get("highStressDuration"))
    out["bodyBatteryNow"] = whole(s.get("bodyBatteryMostRecentValue"), 0, 100)
    out["bodyBatteryHigh"] = whole(s.get("bodyBatteryHighestValue"), 0, 100)
    out["bodyBatteryLow"] = whole(s.get("bodyBatteryLowestValue"), 0, 100)
    out["bodyBatteryCharged"] = whole(s.get("bodyBatteryChargedValue"), 0, 200)
    out["bodyBatteryDrained"] = whole(s.get("bodyBatteryDrainedValue"), 0, 200)
    out["activeCalories"] = whole(s.get("activeKilocalories"), 0, 20000)
    mod, vig = num(s.get("moderateIntensityMinutes")), num(s.get("vigorousIntensityMinutes"))
    if mod is not None or vig is not None:
        out["intensityMinutes"] = whole((mod or 0) + 2 * (vig or 0), 0, 1440)

    sl = (sleep or {}).get("dailySleepDTO") if isinstance(sleep, dict) else None
    if isinstance(sl, dict) and num(sl.get("sleepTimeSeconds")):
        out["sleepMinutes"] = minutes(sl.get("sleepTimeSeconds"))
        out["deepMinutes"] = minutes(sl.get("deepSleepSeconds"))
        out["lightMinutes"] = minutes(sl.get("lightSleepSeconds"))
        out["remMinutes"] = minutes(sl.get("remSleepSeconds"))
        out["awakeMinutes"] = minutes(sl.get("awakeSleepSeconds"))
        out["bedTime"] = clock(sl.get("sleepStartTimestampLocal"))
        out["wakeTime"] = clock(sl.get("sleepEndTimestampLocal"))
        out["sleepStress"] = num(sl.get("avgSleepStress"))
        sc = ((sl.get("sleepScores") or {}).get("overall") or {}).get("value")
        out["sleepScore"] = whole(sc, 0, 100)

    st = stress if isinstance(stress, dict) else {}
    ss = series(st.get("stressValuesArray"), day, 1, 0, 100)
    if ss:
        out["stressSeries"] = ss
    # bodyBatteryValuesArray rows are [ms, status, level, version]
    bb = series(st.get("bodyBatteryValuesArray"), day, 2, 0, 100)
    if bb:
        out["bodyBatterySeries"] = bb
    hs = series((hr or {}).get("heartRateValues") if isinstance(hr, dict) else None, day, 1, 25, 250, step_min=5)
    if hs:
        out["heartRateSeries"] = hs

    if isinstance(hrv, dict):
        summ = hrv.get("hrvSummary") or {}
        out["hrvAvg"] = whole(summ.get("lastNightAvg"), 1, 300)
        out["hrvWeeklyAvg"] = whole(summ.get("weeklyAvg"), 1, 300)
        if summ.get("status"):
            out["hrvStatus"] = str(summ.get("status")).lower()
        rd = []
        for r in hrv.get("hrvReadings") or []:
            t = r.get("readingTimeGMT")
            v = num(r.get("hrvValue"))
            if not t or v is None:
                continue
            try:
                ms = datetime.fromisoformat(str(t).replace("Z", "")).replace(tzinfo=timezone.utc).timestamp() * 1000
            except ValueError:
                continue
            # overnight readings started the evening before: keep them as hours before midnight (negative)
            t_local = datetime.fromtimestamp(ms / 1000, tz=timezone.utc).astimezone(BERLIN)
            h = t_local.hour + t_local.minute / 60
            if t_local.strftime("%Y-%m-%d") != day:
                h -= 24
            if -12 <= h <= 24 and 1 <= v <= 300:
                rd.append([round(h, 3), int(round(v))])
        if rd:
            out["hrvReadings"] = sorted(rd)[:240]

    if isinstance(readiness, list) and readiness:
        out["trainingReadiness"] = whole((readiness[0] or {}).get("score"), 0, 100)
    elif isinstance(readiness, dict):
        out["trainingReadiness"] = whole(readiness.get("score"), 0, 100)
    return {k: v for k, v in out.items() if v is not None}


# ---------- Garmin ----------
def classify(e):
    if isinstance(e, SyncError):
        return e.code
    try:
        from garminconnect import (GarminConnectAuthenticationError, GarminConnectConnectionError,
                                   GarminConnectTooManyRequestsError)
    except Exception:   # pragma: no cover
        return "other"
    if isinstance(e, SyncError):
        return e.code
    if isinstance(e, GarminConnectAuthenticationError):
        return "login_expired"
    if isinstance(e, GarminConnectTooManyRequestsError):
        return "unreachable"
    if isinstance(e, GarminConnectConnectionError):
        status = getattr(getattr(e, "response", None), "status_code", None)
        if status in (401, 403):
            return "login_expired"
        if status in (400, 404, 405, 410):
            return "changed"
        return "unreachable"
    if isinstance(e, (KeyError, TypeError, ValueError, AttributeError)):
        return "changed"
    if isinstance(e, (TimeoutError, ConnectionError, OSError)):
        return "unreachable"
    return "other"


def login(token_sets):
    from garminconnect import Garmin
    last = None
    if not any(token_sets):
        raise SyncError("no_tokens")
    for tok in token_sets:
        if not tok:
            continue
        try:
            g = Garmin()
            g.login(tokenstore=tok)
            return g
        except Exception as e:   # try the next token set
            last = e
    raise last or SyncError("not_connected")


def soft(fn, *a):
    """A missing piece (no HRV that night, no readiness) must not sink the whole day; auth and network errors do."""
    from garminconnect import GarminConnectAuthenticationError, GarminConnectNotFoundError, GarminConnectTooManyRequestsError
    try:
        return fn(*a)
    except GarminConnectNotFoundError:
        return None
    except (GarminConnectAuthenticationError, GarminConnectTooManyRequestsError):
        raise
    except Exception as e:
        if classify(e) in ("login_expired", "unreachable"):
            raise
        return None


def fetch_day(g, day):
    summary = g.get_user_summary(day)   # the one call that must work
    return build_day(day, summary, soft(g.get_sleep_data, day), soft(g.get_stress_data, day),
                     soft(g.get_heart_rates, day), soft(g.get_hrv_data, day), soft(g.get_training_readiness, day))


def run(attempt=1):
    start = planner("/start", {"attempt": attempt})
    dates = [d for d in start.get("dates") or [] if isinstance(d, str) and len(d) == 10]
    g = login([start.get("tokens"), os.environ.get("GARMIN_TOKENS", "").strip()])
    sent = 0
    backfill = set(start.get("backfill") or [])
    for i, day in enumerate(dates):
        payload = fetch_day(g, day)
        if len(payload) > 2:   # more than date + source
            res = planner("/day", payload)
            if not res.get("ok"):
                raise SyncError("refused")
            sent += 1
        if day in backfill and i < len(dates) - 1:
            time.sleep(PAUSE_BACKFILL)
    tokens = None
    try:
        tokens = g.client.dumps()
    except Exception:
        pass
    planner("/finish", {"ok": True, "days": sent, "backfilled": bool(backfill), "tokens": tokens})
    return sent


def note_output(name, value):
    """Tell the workflow (GITHUB_OUTPUT) e.g. retry=false for a key problem, which a second try can't fix."""
    path = os.environ.get("GITHUB_OUTPUT")
    if path:
        try:
            with open(path, "a") as f:
                f.write(name + "=" + value + "\n")
        except OSError:
            pass


def main(argv):
    attempt = 2 if "--final" in argv else 1
    if not slot_ok(os.environ.get("RUN_SCHEDULE", "")):
        note_output("retry", "false")
        print("skipped: not 09:00 or 17:00 in Berlin today")
        return 0
    if "--force-fail" in argv:   # test hook for the failure notice (workflow input force_fail)
        try:
            key = sync_key()
            code = "login_expired"
            try:
                post("/finish", {"ok": False, "code": code, "final": True, "test": True}, key)
            except urllib.error.HTTPError as e:
                if e.code in (401, 403):
                    raise SyncError("key_rejected")
                raise
        except SyncError as e:
            code = e.code
            ping(code, test=True)
        print("sync failed: " + REASONS.get(code, REASONS["other"]) + " (forced test)")
        return 1
    try:
        n = run(attempt)
        print("sync ok, " + str(n) + " days")
        return 0
    except Exception as e:
        code = classify(e)
        if code in KEY_CODES:
            ping(code)                     # the planner can't hear it any other way
            note_output("retry", "false")  # a second try in 15 minutes would fail the same way
        elif attempt == 2 or code == "no_tokens":
            try:
                planner("/finish", {"ok": False, "code": code, "final": True})
            except Exception:
                pass
            if code == "no_tokens":
                note_output("retry", "false")
        print("sync failed: " + REASONS.get(code, REASONS["other"]))
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
