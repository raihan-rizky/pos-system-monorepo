import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts/deploy/prepare_coolify_runtime.py"
SHA = "a" * 40
AUTH = "https://dev.example.test/supabase"


class CoolifyRuntimeTests(unittest.TestCase):
    def make_runtime(self, root, auth_url=AUTH, include_env=False):
        input_dir = root / "input"
        input_dir.mkdir()
        staged = root / "staged"
        for name, value in {
            "apps/web/.next/BUILD_ID": "dev-build\n",
            "apps/web/node_modules/next/dist/bin/next": "test-runtime",
            "packages/db/node_modules/@prisma/client/package.json": "{}",
            "packages/product-import-worker/src/index.ts": "test-worker",
            "packages/db/prisma/schema.prisma": "test-schema",
            **({"apps/web/.env": "SECRET=test"} if include_env else {}),
        }.items():
            file = staged / "runtime" / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_text(value, encoding="utf-8")
        archive = input_dir / f"pos-web-runtime-{SHA}.tar.gz"
        with tarfile.open(archive, "w:gz") as tar:
            tar.add(staged / "runtime", arcname="runtime")
        meta = input_dir / "metadata.json"
        meta.write_text(json.dumps({
            "checkedOutSha": SHA, "sourceRepository": "raihan-rizky/pos-system-monorepo",
            "sourceBranch": "dev", "requestedRef": "refs/heads/dev", "runId": "123",
            "target": "dev", "buildId": "dev-build", "publicAuthUrl": auth_url,
            "publicAnonKeySha256": hashlib.sha256(b"test-anon-key").hexdigest(),
            "publicR2BaseUrl": "https://files.example.test",
            "schemaSha256": hashlib.sha256(b"test-schema").hexdigest(),
        }), encoding="utf-8")
        (input_dir / "sha256sums.txt").write_text(
            "".join(f"{hashlib.sha256(file.read_bytes()).hexdigest()}  {file.name}\n" for file in (archive, meta)),
            encoding="utf-8",
        )
        return input_dir

    def prepare(self, input_dir, context):
        self.assertTrue(SCRIPT.is_file(), "Missing Coolify runtime preparation")
        return subprocess.run(
            [sys.executable, str(SCRIPT), str(input_dir), str(context)],
            capture_output=True, text=True,
            env={**os.environ, "GITHUB_SHA": SHA, "GITHUB_RUN_ID": "123",
                 "POS_COOLIFY_AUTH_URL": AUTH, "POS_COOLIFY_R2_URL": "https://files.example.test",
                 "POS_COOLIFY_ANON_KEY": "test-anon-key"},
        )

    def test_prepared_image_context_contains_runtime_and_release_metadata(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            context = root / "context"
            result = self.prepare(self.make_runtime(root), context)
            self.assertEqual(result.returncode, 0, result.stderr)
            public = context / "runtime/apps/web/public/.well-known/pos-dev-release.json"
            self.assertEqual(json.loads(public.read_text()), {"commit": SHA, "build_id": "dev-build"})
            self.assertTrue((context / "runtime/packages/product-import-worker/src/index.ts").exists())

    def test_rejects_wrong_origin_and_archives_with_env_files(self):
        for options in ({"auth_url": "https://wrong.example.test/supabase"}, {"include_env": True}):
            with self.subTest(options=options), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                result = self.prepare(self.make_runtime(root, **options), root / "context")
                self.assertNotEqual(result.returncode, 0)
                self.assertFalse((root / "context/runtime/apps/web/public/.well-known/pos-dev-release.json").exists())
