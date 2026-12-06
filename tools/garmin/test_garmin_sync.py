"""Tests for garmin_sync.py with made-up Garmin answers (no account, no network). Run: python -m unittest tools/garmin/test_garmin_sync.py"""
import io
import json
import os
import sys
import unittest
from contextlib import redirect_stdout
from datetime import datetime, timezone
from unittest import mock

sys.path.insert(0, os.path.dirname(__file__))
import garmin_sync as gs  # noqa: E402

DAY = "2030-01-15"   # made-up winter day (Berlin = UTC+1)


def ms(h, m=0):
    """local Berlin wall time on DAY -> GMT ms"""
    return int(datetime(2030, 1, 15, h, m, tzinfo=gs.BERLIN).timestamp() * 1000)


SUMMARY = {"totalSteps": 4321, "dailyStepGoal": 7000, "restingHeartRate": 55, "maxHeartRate": 140, "averageStressLevel": 30,
           "lowStressDuration": 3600, "mediumStressDuration": 1800, "highStressDuration": 600, "bodyBatteryMostRecentValue": 40,
           "bodyBatteryHighestValue": 80, "bodyBatteryLowestValue": 20, "bodyBatteryChargedValue": 50, "bodyBatteryDrainedValue": 60,
           "activeKilocalories": 300, "moderateIntensityMinutes": 10, "vigorousIntensityMinutes": 5}
SLEEP = {"dailySleepDTO": {"sleepTimeSeconds": 25200, "deepSleepSeconds": 3600, "lightSleepSeconds": 14400, "remSleepSeconds": 5400,
                           "awakeSleepSeconds": 600, "sleepStartTimestampLocal": int(datetime(2030, 1, 14, 23, 30).timestamp() * 1000) + 0,
                           "sleepEndTimestampLocal": None, "avgSleepStress": 12.5, "sleepScores": {"overall": {"value": 77}}}}
STRESS = {"avgStressLevel": 30, "stressValuesArray": [[ms(8), 20], [ms(8, 3), -1], [ms(8, 6), 35], [ms(23, 59), 40]],
          "bodyBatteryValuesArray": [[ms(8), "MEASURED", 70, 2.0], [ms(9), "MEASURED", 65, 2.0]]}
HR = {"restingHeartRate": 55, "heartRateValues": [[ms(10, 0), 60], [ms(10, 2), 70], [ms(10, 4), None], [ms(10, 6), 80]]}
HRV = {"hrvSummary": {"lastNightAvg": 48, "weeklyAvg": 50, "status": "BALANCED"},
       "hrvReadings": [{"hrvValue": 45, "readingTimeGMT": "2030-01-14T22:30:00.0"}, {"hrvValue": 52, "readingTimeGMT": "2030-01-15T04:00:00.0"}]}


class Build(unittest.TestCase):
    def test_fields(self):
        d = gs.build_day(DAY, SUMMARY, SLEEP, STRESS, HR, HRV, [{"score": 66}])
        self.assertEqual(d["steps"], 4321)
        self.assertEqual(d["restingHr"], 55)
        self.assertEqual(d["stressLowMinutes"], 60)
        self.assertEqual(d["intensityMinutes"], 20)
        self.assertEqual(d["sleepMinutes"], 420)
        self.assertEqual(d["sleepScore"], 77)
        self.assertNotIn("wakeTime", d)          # missing stays missing, never 0
        self.assertEqual(d["hrvAvg"], 48)
        self.assertEqual(d["hrvStatus"], "balanced")
        self.assertEqual(d["trainingReadiness"], 66)

    def test_series(self):
        d = gs.build_day(DAY, SUMMARY, None, STRESS, HR, None, None)
        self.assertEqual([p[1] for p in d["stressSeries"]], [20, 35, 40])        # -1 marker dropped
        self.assertAlmostEqual(d["stressSeries"][0][0], 8.0, places=2)           # local hours, not GMT
        self.assertEqual([p[1] for p in d["bodyBatterySeries"]], [70, 65])
        hs = d["heartRateSeries"]                                                # 5-minute buckets, nulls dropped
        self.assertEqual(len(hs), 2)
        self.assertEqual(hs[0][1], 65)
        self.assertNotIn("sleepMinutes", d)

    def test_hrv_readings_before_midnight_are_negative(self):
        d = gs.build_day(DAY, SUMMARY, None, None, None, HRV, None)
        self.assertLess(d["hrvReadings"][0][0], 0)
        self.assertAlmostEqual(d["hrvReadings"][1][0], 5.0, places=2)

    def test_empty_day(self):
        d = gs.build_day(DAY, {}, None, None, None, None, None)
        self.assertEqual(set(d), {"date", "source"})

    def test_long_series_downsampled(self):
        many = [[ms(0) + i * 60000, 30] for i in range(1440)]
        self.assertLessEqual(len(gs.series(many, DAY)), 480)


class Run(unittest.TestCase):
    def setUp(self):
        os.environ["PLANNER_SYNC_KEY"] = "pps_" + "x" * 43   # made up, the shape of a planner key
        os.environ["RUN_SCHEDULE"] = ""
        os.environ["GARMIN_TOKENS"] = ""
        self.calls = []

    def fake_planner(self, path, body):
        self.calls.append((path, body))
        if path == "/start":
            return {"dates": ["2030-01-14", DAY], "backfill": ["2030-01-14"], "tokens": '{"di_token":"x"}'}
        return {"ok": True}

    def test_ok_prints_one_safe_line(self):
        g = mock.Mock()
        g.get_user_summary.return_value = SUMMARY
        g.get_sleep_data.return_value = SLEEP
        g.get_stress_data.return_value = STRESS
        g.get_heart_rates.return_value = HR
        g.get_hrv_data.return_value = HRV
        g.get_training_readiness.return_value = [{"score": 66}]
        g.client.dumps.return_value = '{"di_token":"refreshed"}'
        out = io.StringIO()
        with mock.patch.object(gs, "planner", self.fake_planner), mock.patch.object(gs, "login", return_value=g), \
                mock.patch.object(gs, "PAUSE_BACKFILL", 0), redirect_stdout(out):
            code = gs.main([])
        self.assertEqual(code, 0)
        self.assertEqual(out.getvalue().strip(), "sync ok, 2 days")
        fin = [b for p, b in self.calls if p == "/finish"][0]
        self.assertTrue(fin["ok"])
        self.assertEqual(fin["tokens"], '{"di_token":"refreshed"}')
        self.assertNotIn("4321", out.getvalue())

    def test_auth_failure_reports_on_final_attempt_only(self):
        from garminconnect import GarminConnectAuthenticationError
        for final, reported in ((False, False), (True, True)):
            self.calls = []
            out = io.StringIO()
            with mock.patch.object(gs, "planner", self.fake_planner), \
                    mock.patch.object(gs, "login", side_effect=GarminConnectAuthenticationError("secret detail")), redirect_stdout(out):
                code = gs.main(["--final"] if final else [])
            self.assertEqual(code, 1)
            self.assertEqual(out.getvalue().strip(), "sync failed: the Garmin login expired")
            self.assertNotIn("secret detail", out.getvalue())
            fins = [b for p, b in self.calls if p == "/finish"]
            self.assertEqual(bool(fins), reported)
            if fins:
                self.assertEqual(fins[0]["code"], "login_expired")

    def test_classify(self):
        from garminconnect import GarminConnectConnectionError, GarminConnectTooManyRequestsError
        e = GarminConnectConnectionError("x")
        e.response = mock.Mock(status_code=404)
        self.assertEqual(gs.classify(e), "changed")
        e.response = mock.Mock(status_code=503)
        self.assertEqual(gs.classify(e), "unreachable")
        self.assertEqual(gs.classify(GarminConnectTooManyRequestsError()), "unreachable")
        self.assertEqual(gs.classify(KeyError("x")), "changed")
        self.assertEqual(gs.classify(gs.SyncError("refused")), "refused")

    def fake_post(self, path, body, key=None):
        self.calls.append((path, body, key))
        return {"ok": True}

    def test_force_fail(self):
        out = io.StringIO()
        with mock.patch.object(gs, "post", self.fake_post), redirect_stdout(out):
            self.assertEqual(gs.main(["--force-fail"]), 1)
        self.assertIn("forced test", out.getvalue())
        self.assertEqual(self.calls[0][0], "/finish")
        self.assertTrue(self.calls[0][1]["test"])


class KeysAndSchedule(unittest.TestCase):
    """V2.9.1: which key problem it is, told to the planner without a key; the 09:00 / 17:00 Berlin runs."""
    def setUp(self):
        os.environ["GARMIN_TOKENS"] = ""
        os.environ["RUN_SCHEDULE"] = ""
        self.calls = []

    def fake_post(self, path, body, key=None):
        self.calls.append((path, body, key))
        if key and key != "pps_" + "a" * 43:
            raise gs.urllib.error.HTTPError("u", 401, "no", {}, None)
        return {"ok": True}

    def run_main(self, key):
        os.environ["PLANNER_SYNC_KEY"] = key
        out = io.StringIO()
        with mock.patch.object(gs, "post", self.fake_post), redirect_stdout(out):
            code = gs.main([])
        return code, out.getvalue()

    def test_missing_key(self):
        code, out = self.run_main("")
        self.assertEqual(code, 1)
        self.assertIn("no sync key", out)
        self.assertEqual(self.calls, [("/ping", {"code": "no_key", "test": False}, None)])

    def test_malformed_key(self):
        code, out = self.run_main("not a key")
        self.assertIn("does not look like", out)
        self.assertEqual(self.calls[0][1]["code"], "key_malformed")
        self.assertIsNone(self.calls[0][2])                       # the ping never carries a key

    def test_rejected_key(self):
        code, out = self.run_main("pps_" + "b" * 43)
        self.assertIn("did not accept", out)
        self.assertEqual([c[0] for c in self.calls], ["/start", "/ping"])
        self.assertEqual(self.calls[1][1]["code"], "key_rejected")
        self.assertNotIn("b" * 43, out)                          # the value is never printed

    def test_key_is_cleaned(self):
        self.assertEqual(gs.clean_key(' "pps_abc" \n'), "pps_abc")
        self.assertEqual(gs.clean_key(chr(0xFEFF) + "pps_abc" + chr(13) + chr(10)), "pps_abc")

    def test_no_tokens(self):
        os.environ["PLANNER_SYNC_KEY"] = "pps_" + "a" * 43
        out = io.StringIO()
        planner_calls = []
        def fake_planner(path, body):
            planner_calls.append((path, body))
            return {"dates": [DAY], "backfill": [], "tokens": None} if path == "/start" else {"ok": True}
        with mock.patch.object(gs, "planner", fake_planner), redirect_stdout(out):
            self.assertEqual(gs.main([]), 1)
        self.assertIn("no Garmin tokens", out.getvalue())
        self.assertEqual(planner_calls[-1][1]["code"], "no_tokens")

    def test_slots(self):
        from datetime import timezone as tz
        winter = datetime(2030, 1, 15, 8, 3, tzinfo=tz.utc)       # 09:03 Berlin
        summer = datetime(2030, 7, 15, 7, 40, tzinfo=tz.utc)      # 09:40 Berlin, a late start
        self.assertTrue(gs.slot_ok("0 8 * * *", winter))
        self.assertFalse(gs.slot_ok("0 7 * * *", winter))         # 08:00 Berlin in winter: skipped
        self.assertTrue(gs.slot_ok("0 7 * * *", summer))
        self.assertFalse(gs.slot_ok("0 8 * * *", datetime(2030, 7, 15, 8, 1, tzinfo=tz.utc)))   # 10:00 in summer
        self.assertTrue(gs.slot_ok("0 16 * * *", datetime(2030, 1, 15, 16, 30, tzinfo=tz.utc)))
        self.assertTrue(gs.slot_ok("0 15 * * *", datetime(2030, 7, 15, 15, 2, tzinfo=tz.utc)))
        self.assertTrue(gs.slot_ok("", winter))                   # started by hand

    def test_skipped_run_prints_skipped(self):
        os.environ["RUN_SCHEDULE"] = "0 7 * * *"
        os.environ["PLANNER_SYNC_KEY"] = "pps_" + "a" * 43
        out = io.StringIO()
        with mock.patch.object(gs, "datetime") as dt, mock.patch.object(gs, "post", self.fake_post), redirect_stdout(out):
            dt.now.return_value = datetime(2030, 1, 15, 7, 1, tzinfo=timezone.utc)
            self.assertEqual(gs.main([]), 0)
        self.assertIn("skipped", out.getvalue())
        self.assertEqual(self.calls, [])

    def test_windows_command(self):
        sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
        import garmin_login as gl
        self.assertEqual(gl.secret_command(True), 'Get-Content "$HOME' + chr(92) + '.garminconnect' + chr(92) + 'garmin_tokens.json" -Raw | gh secret set GARMIN_TOKENS --repo majdmurad-mm/personal-planner')
        self.assertNotIn("<", gl.secret_command(True))
        self.assertIn("<", gl.secret_command(False))


if __name__ == "__main__":
    unittest.main()
