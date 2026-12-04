import hashlib
import importlib
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

DEPLOY = Path(__file__).resolve().parents[1] / "deploy"
MIGRATION = "20261204010000_transaction_activity"
PRIOR = "20260501_initial_pos_baseline"
BASELINE_FINGERPRINT = "1" * 64
MIGRATED_FINGERPRINT = "2" * 64
BASE_SCHEMA = b"old schema\n"
CANDIDATE_SCHEMA = b"new schema\n"
PRIOR_SQL = b"SELECT 1;\n"
ACTIVITY_SQL = b"-- Create the activity table.\nBEGIN;\nSELECT 2;\nCOMMIT;\n"


def digest(data):
    return hashlib.sha256(data).hexdigest()


class TransactionActivityCutoverTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        sys.path.insert(0, str(DEPLOY))
        try:
            cls.cutover = importlib.import_module("transaction_activity_cutover")
        except ModuleNotFoundError as missing:
            if missing.name != "transaction_activity_cutover":
                raise
            cls.cutover = None
        finally:
            sys.path.remove(str(DEPLOY))

    def setUp(self):
        self.assertIsNotNone(self.cutover, "The transaction activity cutover is unavailable")

    def test_exact_bundle_accepts_only_the_reviewed_transactional_migration(self):
        with tempfile.TemporaryDirectory() as temp:
            active = Path(temp) / "old/prisma"
            candidate = Path(temp) / "new/prisma"
            for directory, schema in [(active, BASE_SCHEMA), (candidate, CANDIDATE_SCHEMA)]:
                (directory / "migrations" / PRIOR).mkdir(parents=True)
                (directory / "schema.prisma").write_bytes(schema)
                (directory / "migrations/migration_lock.toml").write_bytes(b'provider = "postgresql"\n')
                (directory / "migrations" / PRIOR / "migration.sql").write_bytes(PRIOR_SQL)

            added_sql = candidate / "migrations" / MIGRATION / "migration.sql"
            added_sql.parent.mkdir()
            added_sql.write_bytes(ACTIVITY_SQL)
            with mock.patch.object(self.cutover, "BASE_SCHEMA_HASH", digest(BASE_SCHEMA)):
                expected = self.cutover.verify_bundles(
                    active, candidate, digest(CANDIDATE_SCHEMA), digest(ACTIVITY_SQL)
                )
                self.assertEqual(expected[MIGRATION], {digest(ACTIVITY_SQL)})
                historical_sql = candidate / "migrations" / PRIOR / "migration.sql"
                historical_sql.write_bytes(b"SELECT 9;")
                with self.assertRaises(self.cutover.CutoverError):
                    self.cutover.verify_bundles(active, candidate, digest(CANDIDATE_SCHEMA), digest(ACTIVITY_SQL))
                historical_sql.write_bytes(PRIOR_SQL)
                added_sql.write_bytes(b"SELECT 2;")
                with self.assertRaises(self.cutover.CutoverError):
                    self.cutover.verify_bundles(active, candidate, digest(CANDIDATE_SCHEMA), digest(b"SELECT 2;"))

    def test_preflight_accepts_one_pending_migration_with_the_reviewed_old_schema(self):
        expected = {PRIOR: {digest(PRIOR_SQL)}, MIGRATION: {digest(ACTIVITY_SQL)}}
        baseline = self.probe_report(applied=False)
        self.assertFalse(self.cutover.verify_database(baseline, expected, BASELINE_FINGERPRINT, False))
        for broken in [
            {**baseline, "history": []},
            {**baseline, "history": [[PRIOR, digest(PRIOR_SQL), False]]},
            {**baseline, "history": [*baseline["history"], ["unexpected", digest(PRIOR_SQL), True]]},
            {**baseline, "schema": "partial"},
            {**baseline, "baseline": "9" * 64},
        ]:
            with self.subTest(broken=broken), self.assertRaises(self.cutover.CutoverError):
                self.cutover.verify_database(broken, expected, BASELINE_FINGERPRINT, False)

    def test_already_applied_migration_requires_journal_and_complete_schema(self):
        expected = {PRIOR: {digest(PRIOR_SQL)}, MIGRATION: {digest(ACTIVITY_SQL)}}
        applied = self.probe_report(applied=True)
        self.assertTrue(self.cutover.verify_database(applied, expected, BASELINE_FINGERPRINT, True))
        for report, bound in [(applied, False), ({**applied, "schema": "partial"}, True)]:
            with self.subTest(bound=bound), self.assertRaises(self.cutover.CutoverError):
                self.cutover.verify_database(report, expected, BASELINE_FINGERPRINT, bound)

    def test_probe_distinguishes_absent_and_partially_installed_schema(self):
        result = subprocess.run(
            ["node", "-e", """
const assert = require('node:assert/strict');
const { schemaState } = require(process.argv[1]);
const indexes = [
  { name: 'pos_transaction_activities_store_occurred_idx', unique: false },
  { name: 'pos_transaction_activities_invoice_idx', unique: false },
  { name: 'pos_transaction_activities_store_day_idx', unique: false },
  { name: 'pos_transaction_activities_expiry_idx', unique: false },
  { name: 'pos_transaction_activities_event_key', unique: true },
];
const ready = {
  table_exists: true, purge_exists: true, table_protected: true, purge_protected: true,
  primary_exists: true, triggers_ready: true, permission_rows_exist: true,
};
assert.equal(schemaState({}, []), 'absent');
assert.equal(schemaState(ready, indexes), 'ready');
assert.equal(schemaState({ ...ready, triggers_ready: false }, indexes), 'partial');
assert.equal(schemaState({ ...ready, permission_rows_exist: false }, indexes), 'partial');
assert.equal(schemaState({ helpers_present: true }, []), 'partial');
assert.equal(schemaState({ ...ready, purge_protected: false }, indexes), 'partial');
assert.equal(schemaState({ ...ready, table_protected: false }, indexes), 'partial');
assert.equal(schemaState(ready, indexes.slice(0, -1)), 'partial');
indexes.at(-1).unique = false;
assert.equal(schemaState(ready, indexes), 'partial');
""", str(DEPLOY / "probe-transaction-activity-cutover.cjs")],
            capture_output=True, text=True, check=False,
        )
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_retention_is_read_only_until_configure_and_targets_only_the_purge_function(self):
        preflight = self.cutover.retention_sql("preflight")
        required = self.cutover.retention_sql("required")
        configure = self.cutover.retention_sql("configure")
        for statement in (preflight, required):
            self.assertIn("BEGIN READ ONLY;", statement)
            self.assertNotIn("PERFORM cron.schedule", statement)
        self.assertIn("pg_advisory_xact_lock", configure)
        self.assertIn("PERFORM cron.schedule", configure)
        self.assertIn("WHERE NOT EXISTS", configure)
        self.assertIn("10 17 * * *", configure)
        self.assertIn("pos-transaction-activity-retention", configure)
        self.assertIn("SELECT public.pos_purge_transaction_activities();", configure)
        self.assertIn("current_database()", required)
        self.assertIn("count(*)", required)

    def test_preflight_checks_retention_and_candidate_without_migrating_or_activating(self):
        operator, mocks, old, candidate, _state = self.mock_operator()
        with mocks:
            outcome = operator.run("preflight")
        self.assertEqual(outcome["phase"], "ready")
        self.assertEqual(outcome["candidate"], candidate["id"])
        operator.check_retention.assert_called_once_with("preflight")
        operator.stage_candidate.assert_called_once_with(old)
        operator.write_binding.assert_not_called()
        operator.run_in_profile.assert_not_called()
        operator.manager.save.assert_not_called()
        operator.manager.activate.assert_not_called()

    def test_apply_records_intent_and_verifies_retention_before_activation(self):
        operator, mocks, old, candidate, state = self.mock_operator()
        observed = mock.Mock()
        observed.attach_mock(operator.write_binding, "journal")
        observed.attach_mock(operator.run_in_profile, "profile")
        observed.attach_mock(operator.services.ready, "old_ready")
        observed.attach_mock(operator.manager.save, "save")
        observed.attach_mock(operator.check_retention, "retention")
        observed.attach_mock(operator.manager.activate, "activate")
        migrated_old = {**old, "database_fingerprint": MIGRATED_FINGERPRINT}
        migrated_candidate = {**candidate, "database_fingerprint": MIGRATED_FINGERPRINT}
        with mocks:
            operator.run("apply")
        self.assertEqual(observed.mock_calls, [
            mock.call.retention("preflight"),
            mock.call.journal({"request": operator.request, "release": old["id"],
                               "cluster": "231", "fingerprint": BASELINE_FINGERPRINT}),
            mock.call.profile(candidate["runtime"], ["/usr/local/bin/pnpm", "db:migrate:prod"]),
            mock.call.profile(candidate["runtime"], ["/usr/local/bin/pnpm", "--filter", "@pos/db", "exec",
                                                     "prisma", "migrate", "status"]),
            mock.call.old_ready("prod", migrated_old),
            mock.call.save(state),
            mock.call.retention("configure"),
            mock.call.activate(state, "prod", migrated_candidate),
        ])
        self.assertEqual(state["releases"][old["id"]], migrated_old)

    def test_bound_retry_reuses_original_staging_fingerprint_and_never_migrates_twice(self):
        operator, mocks, old, candidate, state = self.mock_operator()
        state["releases"][old["id"]] = {**old, "database_fingerprint": MIGRATED_FINGERPRINT}
        operator.journal_binding.return_value = {
            "request": operator.request, "release": old["id"], "cluster": "231",
            "fingerprint": BASELINE_FINGERPRINT,
        }
        operator.probe.side_effect = [self.probe_report(applied=True)]
        with mocks:
            operator.run("apply")
        operator.stage_candidate.assert_called_once_with(old)
        operator.run_in_profile.assert_called_once_with(
            candidate["runtime"], ["/usr/local/bin/pnpm", "--filter", "@pos/db", "exec", "prisma", "migrate", "status"]
        )
        operator.write_binding.assert_not_called()

    def test_retention_failure_keeps_migrated_old_runtime_active(self):
        operator, mocks, old, _candidate, state = self.mock_operator()
        operator.check_retention.side_effect = [None, self.cutover.CutoverError("schedule conflict")]
        with mocks, self.assertRaisesRegex(self.cutover.CutoverError, "schedule conflict"):
            operator.run("apply")
        operator.manager.activate.assert_not_called()
        self.assertEqual(state["environments"]["prod"], old["id"])
        self.assertEqual(state["releases"][old["id"]]["database_fingerprint"], MIGRATED_FINGERPRINT)

    def test_apply_requires_current_ci_head_immediately_before_migration(self):
        operator, mocks, _old, _candidate, _state = self.mock_operator()
        operator.github.head.return_value = "3" * 40
        with mocks, self.assertRaises(self.cutover.CutoverError):
            operator.run("apply")
        operator.write_binding.assert_not_called()
        operator.run_in_profile.assert_not_called()

    @staticmethod
    def probe_report(applied):
        history = [[PRIOR, digest(PRIOR_SQL), True]]
        if applied:
            history.append([MIGRATION, digest(ACTIVITY_SQL), True])
        return {
            "history": history,
            "baseline": BASELINE_FINGERPRINT,
            "fingerprint": MIGRATED_FINGERPRINT if applied else BASELINE_FINGERPRINT,
            "schema": "ready" if applied else "absent",
        }

    def mock_operator(self):
        request = {"target": "prod", "base_sha": "b" * 40, "sha": "a" * 40,
                   "run_id": 42, "artifact_id": 44, "schema_sha": digest(CANDIDATE_SCHEMA),
                   "migration_sha": digest(ACTIVITY_SQL)}
        operator = self.cutover.Cutover(mock.Mock(), {"state_file": "test/state.json"}, request)
        old = {"id": "old", "runtime": "/base/runtime", "database_fingerprint": BASELINE_FINGERPRINT,
               "target": "prod", "metadata": {"schemaSha256": self.cutover.BASE_SCHEMA_HASH,
                                             "checkedOutSha": request["base_sha"]}}
        candidate = {"id": operator.candidate_id, "runtime": "/candidate/runtime", "target": "prod"}
        state = {"environments": {"prod": old["id"]}, "releases": {old["id"]: old}}
        operator.manager.load.return_value = state
        operator.manager.activate.return_value = {"result": "active", "readiness": "passed"}
        operator.github.head.return_value = request["sha"]
        operator.journal_binding = mock.Mock(return_value=None)
        operator.database_identity = mock.Mock(return_value=("231", 25432))
        operator.probe = mock.Mock(side_effect=[self.probe_report(False), self.probe_report(True)])
        operator.stage_candidate = mock.Mock(return_value=candidate)
        operator.check_retention = mock.Mock()
        operator.write_binding = mock.Mock()
        operator.run_in_profile = mock.Mock()
        expected = {PRIOR: {digest(PRIOR_SQL)}, MIGRATION: {digest(ACTIVITY_SQL)}}
        mocks = mock.patch.multiple(self.cutover, baseline_files=mock.Mock(return_value={PRIOR: PRIOR_SQL}),
                                    verify_bundles=mock.Mock(return_value=expected))
        return operator, mocks, old, candidate, state


if __name__ == "__main__":
    unittest.main()
