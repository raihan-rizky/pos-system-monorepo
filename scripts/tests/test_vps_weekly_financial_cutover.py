import hashlib
import importlib.util
import tempfile
import unittest
from pathlib import Path
from unittest import mock


ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts/deploy/weekly_financial_cutover.py"
NEW = "20261130100000_financial_ai_analysis"
OLD = "20260501_initial_pos_baseline"
BASE = "1" * 64
MIGRATED = "2" * 64
MIGRATION_HASH = "ab1b725757ae28606f8c364b8543f731f47df9a5c8d27f102d83a7a5b04ffa45"


class CutoverChecks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        spec = importlib.util.spec_from_file_location("weekly_cutover", SCRIPT)
        cls.cutover = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.cutover)

    def test_reviewed_schema_and_transactional_sql_are_pinned(self):
        schema = ROOT / "packages/db/prisma/schema.prisma"
        sql = schema.parent / "migrations" / NEW / "migration.sql"
        self.assertEqual(self.cutover.CANDIDATE_SCHEMA,
                         "d7b36f773791d01180685580ac0f9cd7836580d27cf87a2637e787ae57aea72c")
        self.assertEqual(self.cutover.MIGRATION, NEW)
        self.assertEqual(self.cutover.MIGRATION_HASH, MIGRATION_HASH)
        self.assertEqual(self.cutover.digest(sql.read_bytes()), MIGRATION_HASH)
        self.assertTrue(sql.read_bytes().startswith(b"BEGIN;\n"))
        self.assertTrue(sql.read_bytes().endswith(b"COMMIT;\n"))

    def test_candidate_has_exactly_one_new_migration_and_preserves_history_bytes(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            active = root / "old" / "packages/db/prisma"
            candidate = root / "new" / "packages/db/prisma"
            previous_sql = b"SELECT 1;\n"
            for path, data in ((active, b"old schema"), (candidate, b"new schema")):
                (path / "migrations" / OLD).mkdir(parents=True)
                (path / "schema.prisma").write_bytes(data)
                (path / "migrations/migration_lock.toml").write_bytes(b'provider = "postgresql"\n')
                (path / "migrations" / OLD / "migration.sql").write_bytes(previous_sql)
            (candidate / "migrations" / NEW).mkdir()
            new_sql = candidate / "migrations" / NEW / "migration.sql"
            new_sql.write_bytes((ROOT / "packages/db/prisma/migrations" / NEW / "migration.sql").read_bytes())
            with (mock.patch.object(self.cutover, "BASE_SCHEMA", hashlib.sha256(b"old schema").hexdigest()),
                  mock.patch.object(self.cutover, "CANDIDATE_SCHEMA", hashlib.sha256(b"new schema").hexdigest())):
                self.assertEqual(self.cutover.verify_bundles(active, candidate)[NEW], {MIGRATION_HASH})
                bad_sql = candidate / "migrations" / OLD / "migration.sql"
                bad_sql.write_bytes(b"SELECT 2;\n")
                with self.assertRaises(self.cutover.CutoverError):
                    self.cutover.verify_bundles(active, candidate)
                bad_sql.write_bytes(previous_sql)
                (candidate / "migrations" / "unexpected").mkdir()
                with self.assertRaises(self.cutover.CutoverError):
                    self.cutover.verify_bundles(active, candidate)

    def test_any_additional_pending_or_unfinished_migration_stops_preflight(self):
        expected = {OLD: {"previous"}, NEW: {MIGRATION_HASH}}
        baseline = {"fingerprint": BASE, "baseline": BASE, "ready": False,
                    "history": [[OLD, "previous", True]]}
        self.assertFalse(self.cutover.verify_database(baseline, expected, BASE, False))
        for history in ([], [[OLD, "previous", False]], [[OLD, "changed", True]],
                        [[OLD, "previous", True], [NEW, MIGRATION_HASH, False]]):
            with self.subTest(history=history), self.assertRaises(self.cutover.CutoverError):
                self.cutover.verify_database({**baseline, "history": history}, expected, BASE, False)

    def test_accepts_applied_schema_only_for_bound_retry_with_intact_old_tables(self):
        applied = {"fingerprint": MIGRATED, "baseline": BASE, "ready": True,
                   "history": [[OLD, "previous", True], [NEW, MIGRATION_HASH, True]]}
        expected = {OLD: {"previous"}, NEW: {MIGRATION_HASH}}
        self.assertTrue(self.cutover.verify_database(applied, expected, BASE, True))
        for report, allow_applied in ((applied, False), ({**applied, "baseline": "drift"}, True),
                                      ({**applied, "ready": False}, True)):
            with self.subTest(report=report), self.assertRaises(self.cutover.CutoverError):
                self.cutover.verify_database(report, expected, BASE, allow_applied)

    def test_rejects_swapped_profiles_before_running_the_migration(self):
        dev = "postgresql://postgres:synthetic@127.0.0.1:15432/postgres?schema=public"
        prod = dev.replace("15432", "25432")
        for target, correct, other in (("dev", dev, prod), ("prod", prod, dev)):
            with self.subTest(target=target):
                self.cutover.verify_urls(target, {"DATABASE_URL": correct, "DIRECT_URL": correct})
                with self.assertRaises(self.cutover.CutoverError):
                    self.cutover.verify_urls(target, {"DATABASE_URL": correct, "DIRECT_URL": other})

    def test_recovery_checks_only_the_pinned_old_runtime_against_verified_new_fingerprint(self):
        old = {"id": "old", "database_fingerprint": BASE, "target": "dev", "metadata": {"schemaSha256": "old"}}
        other = {**old, "id": "other"}
        service = mock.Mock()
        recovery = self.cutover.RecoveryServices(service, old, MIGRATED)
        self.assertTrue(recovery.compatible(old))
        self.assertEqual(service.compatible.call_args.args, ({**old, "database_fingerprint": MIGRATED},))
        self.assertEqual(old["database_fingerprint"], BASE)
        recovery.compatible(other)
        self.assertEqual(service.compatible.call_args.args, (other,))

    def test_migration_follows_pinned_candidate_review_and_records_intent_first(self):
        sha = "e" * 40
        request = {"target": "prod", "base_sha": "f" * 40, "sha": sha, "run_id": 42, "artifact_id": 44}
        release = mock.Mock()
        cutover = self.cutover.Cutover(release, {"state_file": "test/state.json"}, request)
        old = {"id": "old", "runtime": "/base/runtime", "database_fingerprint": BASE, "target": "prod",
               "metadata": {"schemaSha256": self.cutover.BASE_SCHEMA, "checkedOutSha": request["base_sha"]}}
        candidate = {"id": cutover.candidate_id, "runtime": "/candidate/runtime", "target": "prod"}
        state = {"environments": {"prod": "old"}, "releases": {"old": old}}
        cutover.manager.load.return_value = state
        baseline = {"fingerprint": BASE, "baseline": BASE, "ready": False,
                    "history": [[OLD, "previous", True]]}
        migrated = {"fingerprint": MIGRATED, "baseline": BASE, "ready": True,
                    "history": [[OLD, "previous", True], [NEW, MIGRATION_HASH, True]]}
        commands = mock.Mock()
        commands.stage.return_value = candidate
        commands.probe.side_effect = [baseline, migrated]
        with (mock.patch.object(cutover, "journal_binding", return_value=None),
              mock.patch.object(cutover, "database_identity", return_value=("231", 25432)),
              mock.patch.object(cutover, "probe", commands.probe),
              mock.patch.object(cutover, "stage_candidate", commands.stage),
              mock.patch.object(cutover, "write_binding", commands.write_binding),
              mock.patch.object(cutover, "run_in_profile", commands.run_in_profile),
              mock.patch.object(self.cutover, "baseline_files", return_value={OLD: b"prior"}),
              mock.patch.object(self.cutover, "expected_checksums", return_value={OLD: {"previous"}, NEW: {MIGRATION_HASH}}),
              mock.patch.object(self.cutover, "verify_bundles", return_value={OLD: {"previous"}, NEW: {MIGRATION_HASH}})):
            cutover.run("apply")
        self.assertEqual(commands.mock_calls, [
            mock.call.probe("/base/runtime", "231", 25432),
            mock.call.stage(old),
            mock.call.write_binding({"request": request, "release": "old", "cluster": "231", "fingerprint": BASE}),
            mock.call.run_in_profile(str(Path("/candidate/runtime")), ["/usr/local/bin/pnpm", "db:migrate:prod"]),
            mock.call.probe("/base/runtime", "231", 25432),
            mock.call.run_in_profile(str(Path("/candidate/runtime")), ["/usr/local/bin/pnpm", "--filter", "@pos/db", "exec",
                                                                    "prisma", "migrate", "status"]),
        ])
        cutover.manager.activate.assert_called_once_with(state, "prod", {**candidate, "database_fingerprint": MIGRATED})
        self.assertEqual(state["releases"]["old"]["database_fingerprint"], BASE)


if __name__ == "__main__":
    unittest.main()
