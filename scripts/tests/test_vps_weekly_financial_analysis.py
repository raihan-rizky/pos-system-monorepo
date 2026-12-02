import contextlib
import importlib.util
import io
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from configparser import ConfigParser
from pathlib import Path
from unittest import mock


ROOT = Path(__file__).resolve().parents[2]
DEPLOY = ROOT / "scripts/deploy"
ENTRY = ROOT / "apps/web/features/financial-analysis/run-weekly.ts"
REAL_POPEN = subprocess.Popen


class WeeklyUnitsTests(unittest.TestCase):
    def test_persistent_timer_only_targets_the_production_oneshot(self):
        prod = ConfigParser()
        dev = ConfigParser()
        timer = ConfigParser()
        prod.read(DEPLOY / "pos-financial-analysis-weekly.service")
        dev.read(DEPLOY / "posdev-financial-analysis-weekly.service")
        timer.read(DEPLOY / "pos-financial-analysis-weekly.timer")

        self.assertTrue(timer["Timer"].getboolean("Persistent"))
        self.assertEqual(timer["Timer"]["Unit"], "pos-financial-analysis-weekly.service")
        self.assertEqual(timer["Install"]["WantedBy"], "timers.target")
        self.assertEqual(prod["Service"]["EnvironmentFile"], "/etc/pos-system/9router-pos.env")
        self.assertNotIn("EnvironmentFile", dev["Service"])
        for service, target in ((prod, "prod"), (dev, "dev")):
            self.assertEqual(service["Service"]["Type"], "oneshot")
            self.assertEqual(service["Service"]["User"], "posapp")
            self.assertEqual(service["Service"]["Group"], "posapp")
            self.assertIn("/weekly_financial_analysis.py " + target, service["Service"]["ExecStart"])
            self.assertNotIn("Install", service)

    def test_monthly_timer_runs_at_each_jakarta_day_close(self):
        service = ConfigParser()
        timer = ConfigParser()
        self.assertTrue(service.read(DEPLOY / "pos-financial-analysis-monthly.service"))
        self.assertTrue(timer.read(DEPLOY / "pos-financial-analysis-monthly.timer"))
        self.assertEqual(timer["Timer"]["OnCalendar"], "*-*-* 00:25:00 Asia/Jakarta")
        self.assertTrue(timer["Timer"].getboolean("Persistent"))
        self.assertEqual(timer["Timer"]["Unit"], "pos-financial-analysis-monthly.service")
        self.assertEqual(service["Service"]["Type"], "oneshot")
        self.assertIn("weekly_financial_analysis.py prod monthly", service["Service"]["ExecStart"])

    def test_pending_monthly_retries_are_checked_once_a_minute(self):
        service = ConfigParser()
        timer = ConfigParser()
        self.assertTrue(service.read(DEPLOY / "pos-financial-analysis-monthly-retry.service"))
        self.assertTrue(timer.read(DEPLOY / "pos-financial-analysis-monthly-retry.timer"))
        self.assertEqual(timer["Timer"]["OnCalendar"], "*-*-* *:*:00")
        self.assertEqual(timer["Timer"]["Unit"], "pos-financial-analysis-monthly-retry.service")
        self.assertIn("weekly_financial_analysis.py prod monthly-retry", service["Service"]["ExecStart"])

    @unittest.skipUnless(shutil.which("systemd-analyze"), "systemd calendar parser unavailable")
    def test_calendar_repeats_at_midnight_utc_monday(self):
        timer = ConfigParser()
        timer.read(DEPLOY / "pos-financial-analysis-weekly.timer")
        result = subprocess.run(
            ["systemd-analyze", "calendar", "--iterations=2", "--base-time=2026-11-29T23:59:59Z",
             timer["Timer"]["OnCalendar"]],
            check=True, capture_output=True, text=True,
            env={**os.environ, "LC_ALL": "C", "TZ": "UTC"},
        )
        self.assertIn("Mon 2026-11-30 00:00:00 UTC", result.stdout)
        self.assertIn("Mon 2026-12-07 00:00:00 UTC", result.stdout)


class WeeklyReleaseRunnerTests(unittest.TestCase):
    def setUp(self):
        spec = importlib.util.spec_from_file_location("weekly", DEPLOY / "weekly_financial_analysis.py")
        self.runner = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.runner)

    def test_monthly_uses_production_profile_and_dispatches_monthly(self):
        with tempfile.TemporaryDirectory() as temp:
            runtime = Path(temp).resolve()
            (runtime / "packages/db").mkdir(parents=True)

            def worker(args, **kwargs):
                self.assertIn("--env-file=/etc/pos-system/production.env", args)
                self.assertTrue(args[-2].endswith("run-weekly.ts"))
                self.assertEqual(args[-1], "monthly")
                return REAL_POPEN(
                    [sys.executable, "-c", "print('saved=1 skipped=0 failed=0')"], **kwargs
                )

            output = io.StringIO()
            with (mock.patch.object(self.runner, "resolve_runtime", return_value=runtime),
                  mock.patch.object(self.runner.subprocess, "Popen", side_effect=worker),
                  contextlib.redirect_stdout(output)):
                self.assertEqual(self.runner.main(["prod", "monthly"]), 0)
            self.assertEqual(output.getvalue(), "saved=1 skipped=0 failed=0\n")

    def test_uses_each_targets_current_web_release_and_rejects_a_release_switch(self):
        with tempfile.TemporaryDirectory() as temp:
            releases = Path(temp).resolve()
            for target, web_unit in (("prod", "pos-web.service"), ("dev", "posdev-web.service")):
                with self.subTest(target=target):
                    active = releases / f"{target}-0123456789abcdef-808" / "runtime"
                    pending = releases / f"{target}-fedcba9876543210-809" / "runtime"
                    active.mkdir(parents=True)
                    pending.mkdir(parents=True)
                    systemd = f"WorkingDirectory={active}\nActiveState=active\nMainPID=500\n"
                    with (mock.patch.object(self.runner, "RELEASES", releases),
                          mock.patch.object(self.runner.subprocess, "run",
                                            return_value=subprocess.CompletedProcess([], 0, systemd)) as systemctl,
                          mock.patch.object(self.runner.os, "readlink", return_value=str(active)) as proc_cwd):
                        self.assertEqual(self.runner.resolve_runtime(target), active)
                        self.assertIn(web_unit, systemctl.call_args.args[0])
                        self.assertEqual(proc_cwd.call_args.args, ("/proc/500/cwd",))
                        proc_cwd.return_value = str(pending)
                        with self.assertRaises(ValueError):
                            self.runner.resolve_runtime(target)

    def test_refuses_an_inactive_service_or_the_other_targets_path(self):
        with tempfile.TemporaryDirectory() as temp:
            releases = Path(temp).resolve()
            dev = releases / "dev-0123456789abcdef-808" / "runtime"
            prod = releases / "prod-0123456789abcdef-809" / "runtime"
            for path in (dev, prod):
                path.mkdir(parents=True)
            for path, state in ((prod, "inactive"), (dev, "active")):
                systemd = f"WorkingDirectory={path}\nActiveState={state}\nMainPID=500\n"
                with (mock.patch.object(self.runner, "RELEASES", releases),
                      mock.patch.object(self.runner.subprocess, "run",
                                        return_value=subprocess.CompletedProcess([], 0, systemd)),
                      mock.patch.object(self.runner.os, "readlink", return_value=str(path)),
                      self.assertRaises(ValueError)):
                    self.runner.resolve_runtime("prod")

    def test_worker_uses_matching_node_profile_and_exposes_only_counts(self):
        with tempfile.TemporaryDirectory() as temp:
            runtime = Path(temp).resolve()
            db_package = runtime / "packages/db"
            db_package.mkdir(parents=True)
            for target, profile in (("prod", "production"), ("dev", "development")):
                with self.subTest(target=target):
                    def fake_worker(args, **kwargs):
                        self.assertEqual(args, [
                            "/usr/local/bin/node", f"--env-file=/etc/pos-system/{profile}.env", "--import=tsx",
                            str(runtime / "apps/web/features/financial-analysis/run-weekly.ts"),
                        ])
                        self.assertEqual(kwargs["cwd"], db_package)
                        self.assertEqual(kwargs["env"]["TSX_TSCONFIG_PATH"], str(runtime / "apps/web/tsconfig.json"))
                        return REAL_POPEN([sys.executable, "-c", (
                            "import sys; print('private model output'); "
                            "print('saved=1 skipped=2 failed=1'); print('private error', file=sys.stderr); sys.exit(1)"
                        )], **kwargs)

                    output = io.StringIO()
                    with (mock.patch.object(self.runner, "resolve_runtime", return_value=runtime),
                          mock.patch.object(self.runner.subprocess, "Popen", side_effect=fake_worker),
                          contextlib.redirect_stdout(output)):
                        self.assertEqual(self.runner.main([target]), 1)
                    self.assertEqual(output.getvalue(), "saved=1 skipped=2 failed=1\n")


@unittest.skipUnless(shutil.which("node"), "Node.js unavailable")
class WeeklyCliTests(unittest.TestCase):
    def test_entrypoint_disconnects_and_reports_counts_with_matching_exit_status(self):
        loader = subprocess.run(
            ["node", "-p", "require.resolve('tsx')"],
            cwd=ROOT / "packages/db", capture_output=True, text=True,
        )
        if loader.returncode:
            self.skipTest("Install workspace dependencies to exercise the TSX CLI")

        with tempfile.TemporaryDirectory() as temp:
            runtime = Path(temp).resolve()
            (runtime / "services").mkdir()
            db = runtime / "node_modules/@pos/db"
            db.mkdir(parents=True)
            (db / "index.js").write_text(
                "exports.db = { $disconnect: async () => { require('node:fs').writeFileSync('closed', 'yes'); } };\n",
                encoding="utf-8",
            )
            entry = shutil.copyfile(ENTRY, runtime / "run-weekly.ts")
            scenarios = (
                ("return { saved: 2, skipped: 3, failed: 0 };", 0, "saved=2 skipped=3 failed=0"),
                ("return { saved: 2, skipped: 3, failed: 1 };", 1, "saved=2 skipped=3 failed=1"),
                ("throw new Error('private detail');", 1, "saved=0 skipped=0 failed=1"),
            )
            jobs = (
                ("analysis-service", "runWeeklyFinancialAnalysis", []),
                ("monthly-service", "runMonthlyFinancialAnalysis", ["monthly"]),
                ("monthly-service", "runMonthlySummaryRetries", ["monthly-retry"]),
            )
            for job, function, args in jobs:
                for behavior, code, counts in scenarios:
                    self.run_entrypoint(runtime, loader.stdout.strip(), entry, job, function, args, behavior, code, counts)

    def run_entrypoint(self, runtime, loader, entry, job, function, args, behavior, code, counts):
        with self.subTest(job=job, counts=counts):
            (runtime / "closed").unlink(missing_ok=True)
            (runtime / f"services/{job}.ts").write_text(
                f"export async function {function}() {{\n"
                "  console.log('private model output'); console.error('private DB output');\n"
                f"  {behavior}\n}}\n",
                encoding="utf-8",
            )
            result = subprocess.run(
                ["node", f"--import={Path(loader).as_uri()}", str(entry), *args],
                cwd=runtime, capture_output=True, text=True, timeout=15,
            )
            self.assertEqual(result.returncode, code, result.stderr)
            self.assertEqual(result.stdout, counts + "\n")
            self.assertEqual(result.stderr, "")
            self.assertTrue((runtime / "closed").is_file())


if __name__ == "__main__":
    unittest.main()
