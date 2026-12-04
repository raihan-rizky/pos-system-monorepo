"""Run Giro reconciliation from the release serving the requested environment."""

import os
import subprocess
import sys

from weekly_financial_analysis import FAILED_COUNTS, TARGETS, resolve_runtime


def main(args):
    if len(args) != 1 or args[0] not in TARGETS:
        print(FAILED_COUNTS)
        return 2
    target = args[0]
    try:
        runtime = resolve_runtime(target)
        web = runtime / "apps/web"
        return subprocess.run(
            ["/usr/local/bin/node", f"--env-file={TARGETS[target][1]}", "--import=tsx",
             str(web / "features/keuangan/run-giro-due.ts")],
            cwd=runtime / "packages/db",
            env={**os.environ, "NODE_ENV": "production", "TSX_TSCONFIG_PATH": str(web / "tsconfig.json")},
            stderr=subprocess.DEVNULL,
            timeout=900,
        ).returncode
    except (OSError, subprocess.SubprocessError, ValueError):
        print(FAILED_COUNTS)
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
