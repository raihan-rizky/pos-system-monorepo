import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


SYSTEMD = Path(__file__).resolve().parents[2] / "deploy/coolify/dev/systemd"


class CoolifyDevTimerTests(unittest.TestCase):
    def test_preserves_the_source_daily_wib_schedule(self):
        for job in ("giro", "month-close"):
            with self.subTest(job=job):
                timer = SYSTEMD / f"pos-coolify-dev-{job}.timer"
                self.assertTrue(timer.is_file(), f"Missing dev timer for {job}")
                config = timer.read_text(encoding="utf-8")
                self.assertIn("OnCalendar=*-*-* 00:05:00 Asia/Jakarta", config)
                self.assertIn("Persistent=true", config)

    @unittest.skipUnless(shutil.which("docker") and os.environ.get("POS_COOLIFY_GATEWAY_TEST") == "1",
                         "Requires a local Docker fixture")
    def test_maintenance_and_wrong_network_never_call_docker(self):
        runner = SYSTEMD / "run-job.sh"
        self.assertTrue(runner.is_file(), "Missing dev job runner")
        with tempfile.TemporaryDirectory() as state:
            def run(network):
                return subprocess.run([
                    "docker", "run", "--rm", "--network", "none",
                    "--mount", f"type=bind,source={SYSTEMD},target=/scripts,readonly",
                    "--mount", f"type=bind,source={state},target=/state",
                    "-e", f"POS_DEV_NETWORK={network}",
                    "-e", "POS_DEV_GATEWAY_STATE_DIR=/state",
                    "-e", "STATE_DIRECTORY=/state",
                    "node:22-bookworm-slim", "bash", "/scripts/run-job.sh", "giro",
                ], capture_output=True, text=True)

            closed = run("pos-coolify-dev")
            self.assertEqual(closed.returncode, 0, closed.stderr)
            Path(state, "open").touch()
            denied = run("pos-prod")
            self.assertEqual(denied.returncode, 2, denied.stderr)
            self.assertIn("Jaringan dev tidak sesuai", denied.stderr)
