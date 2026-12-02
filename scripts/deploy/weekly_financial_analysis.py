"""Run a financial analysis job from the release serving the selected web unit."""

import os
import re
import subprocess
import sys
from pathlib import Path


RELEASES = Path("/srv/pos-system/releases")
TARGETS = {
    "prod": ("pos-web.service", "/etc/pos-system/production.env"),
    "dev": ("posdev-web.service", "/etc/pos-system/development.env"),
}
COUNTS = re.compile(r"saved=[0-9]{1,10} skipped=[0-9]{1,10} failed=([0-9]{1,10})")
FAILED_COUNTS = "saved=0 skipped=0 failed=1"


def resolve_runtime(target):
    web_unit, _ = TARGETS[target]
    result = subprocess.run(
        ["/usr/bin/systemctl", "show", web_unit, "--property=WorkingDirectory,ActiveState,MainPID"],
        check=True, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, timeout=10,
    )
    fields = dict(line.split("=", 1) for line in result.stdout.splitlines() if "=" in line)
    runtime = Path(fields.get("WorkingDirectory", ""))
    pid = fields.get("MainPID", "")
    if (fields.get("ActiveState") != "active" or not re.fullmatch(r"[1-9][0-9]{0,9}", pid)
            or runtime.name != "runtime" or runtime.parent.parent != RELEASES
            or not re.fullmatch(target + r"-[0-9a-f]{16}-[0-9]+", runtime.parent.name)):
        raise ValueError("Invalid active release")

    # These can differ between a systemd daemon-reload and the web restart.
    if runtime.resolve(strict=True) != runtime or Path(os.readlink(f"/proc/{pid}/cwd")) != runtime:
        raise ValueError("Web service release changed")
    return runtime


def run_worker(target, runtime, job="weekly"):
    _, env_file = TARGETS[target]
    web = runtime / "apps/web"
    command = [
        "/usr/local/bin/node", f"--env-file={env_file}", "--import=tsx",
        str(web / "features/financial-analysis/run-weekly.ts"),
    ]
    if job != "weekly":
        command.append(job)
    summary = None
    with subprocess.Popen(
        command,
        cwd=runtime / "packages/db",
        env={**os.environ, "NODE_ENV": "production", "TSX_TSCONFIG_PATH": str(web / "tsconfig.json")},
        stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        encoding="utf-8", errors="replace",
    ) as worker:
        # Keep only a single numeric summary, even if a dependency writes to stdout.
        continued = False
        while line := worker.stdout.readline(96):
            terminated = line.endswith("\n")
            if terminated and not continued:
                summary = COUNTS.fullmatch(line[:-1]) or summary
            continued = not terminated
        status = worker.wait()

    if summary is None:
        return FAILED_COUNTS, 1
    return summary[0], int(status != 0 or int(summary[1]) > 0)


def main(args):
    if len(args) not in (1, 2) or args[0] not in TARGETS:
        print(FAILED_COUNTS)
        return 2

    target = args[0]
    job = args[1] if len(args) == 2 else "weekly"
    if job not in ("weekly", "monthly", "monthly-retry"):
        print(FAILED_COUNTS)
        return 2
    try:
        counts, status = run_worker(target, resolve_runtime(target), job)
    except (OSError, subprocess.SubprocessError, ValueError):
        counts, status = FAILED_COUNTS, 1
    print(counts)
    return status


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
