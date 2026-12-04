"""Apply the reviewed activity migration and activate its exact CI release."""

import argparse
import json
import os
import re
import sys
from pathlib import Path

from weekly_financial_cutover import TARGETS, CutoverError, digest, migration_files
from weekly_financial_cutover import Cutover as ReviewedCutover

MIGRATION = "20261204010000_transaction_activity"
BASE_SCHEMA_HASH = "b7052a5447cf6b8e32bb1b75f734f52a624dff6c8b5558c2c350f7e7979743fa"
RETENTION_JOB = "pos-transaction-activity-retention"
RETENTION_SCHEDULE = "10 17 * * *"
RETENTION_COMMAND = "SELECT public.pos_purge_transaction_activities();"


def baseline_files(prisma):
    files = migration_files(prisma)
    if digest((prisma / "schema.prisma").read_bytes()) != BASE_SCHEMA_HASH or MIGRATION in files:
        raise CutoverError("Schema awal aktivitas transaksi berbeda dari hasil review")
    return files


def expected_checksums(historical_files, migration_sha):
    checksums = {}
    for name, data in historical_files.items():
        lf = data.replace(b"\r\n", b"\n")
        checksums[name] = {digest(data), digest(lf), digest(lf.replace(b"\n", b"\r\n"))}
    checksums[MIGRATION] = {migration_sha}
    return checksums


def verify_bundles(active, candidate, schema_sha, migration_sha):
    historical_files = baseline_files(active)
    candidate_files = migration_files(candidate)
    added_sql = candidate_files.pop(MIGRATION, b"")
    if (digest((candidate / "schema.prisma").read_bytes()) != schema_sha
            or digest(added_sql) != migration_sha
            or not re.match(rb"(?:\s*--[^\r\n]*)*\s*BEGIN\s*;", added_sql, re.IGNORECASE)
            or not re.search(rb"\bCOMMIT\s*;\s*$", added_sql, re.IGNORECASE)
            or candidate_files != historical_files
            or (active / "migrations/migration_lock.toml").read_bytes()
            != (candidate / "migrations/migration_lock.toml").read_bytes()):
        raise CutoverError("Paket Prisma berbeda dari migrasi aktivitas yang ditinjau")
    return expected_checksums(historical_files, migration_sha)


def verify_database(report, expected, old_fingerprint, allow_applied):
    if report["baseline"] != old_fingerprint or not re.fullmatch(r"[a-f0-9]{64}", report["fingerprint"]):
        raise CutoverError("Struktur database awal berubah di luar migrasi aktivitas")
    applied = set()
    for name, checksum, finished in report["history"]:
        if finished is not True or name in applied or checksum not in expected.get(name, ()):
            raise CutoverError("Riwayat Prisma berbeda dari paket yang ditinjau")
        applied.add(name)
    pending = set(expected) - applied
    if pending == {MIGRATION} and report["fingerprint"] == old_fingerprint and report["schema"] == "absent":
        return False
    if not pending and allow_applied and report["fingerprint"] != old_fingerprint and report["schema"] == "ready":
        return True
    raise CutoverError("Status migrasi atau struktur aktivitas belum sesuai")


def retention_sql(mode):
    begin = "BEGIN;" if mode == "configure" else "BEGIN READ ONLY;"
    declaration = f"""
DO $retention$
DECLARE
    activity_job CONSTANT text := '{RETENTION_JOB}';
    activity_schedule CONSTANT text := '{RETENTION_SCHEDULE}';
    activity_command CONSTANT text := '{RETENTION_COMMAND}';
BEGIN
"""
    validate_config = """
    IF current_database() <> 'postgres' OR current_user <> 'postgres'
       OR COALESCE(current_setting('cron.timezone', true), '') NOT IN ('GMT', 'UTC')
       OR NOT COALESCE(has_function_privilege(to_regprocedure('cron.schedule(text,text,text)'), 'EXECUTE'), false)
    THEN
        RAISE EXCEPTION 'Konfigurasi penjadwal pembersihan aktivitas berbeda dari target';
    END IF;
"""
    lock = ""
    if mode == "configure":
        lock = """
    PERFORM pg_advisory_xact_lock(hashtextextended(activity_job, 0));
"""
    validate_job = """
    IF EXISTS (
        SELECT 1 FROM cron.job WHERE jobname = activity_job
          AND NOT (active AND schedule = activity_schedule AND command = activity_command
                   AND database = current_database() AND username = current_user)
    ) THEN
        RAISE EXCEPTION 'Jadwal pembersihan aktivitas yang tersimpan berbeda';
    END IF;
"""
    require_purge, verify_job = "", ""
    if mode != "preflight":
        require_purge = """
    IF to_regprocedure('public.pos_purge_transaction_activities()') IS NULL THEN
        RAISE EXCEPTION 'Fungsi pembersihan aktivitas belum tersedia';
    END IF;
"""
        verify_job = """
    IF (SELECT count(*) FROM cron.job WHERE jobname = activity_job) <> 1 THEN
        RAISE EXCEPTION 'Jadwal pembersihan aktivitas belum terverifikasi';
    END IF;
"""
    register = ""
    if mode == "configure":
        register = """
    PERFORM cron.schedule(activity_job, activity_schedule, activity_command)
      WHERE NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = activity_job);
"""
    return (
        f"{begin}{declaration}{validate_config}{lock}{validate_job}{require_purge}"
        f"{register}{verify_job}END\n$retention$;\nCOMMIT;"
    )


class Cutover(ReviewedCutover):
    def __init__(self, release, config, request):
        super().__init__(release, config, request)
        self.journal = Path(config["state_file"]).parent / f"transaction-activity-cutover-{self.target}.json"

    def stage_candidate(self, baseline):
        if self.github.head(self.target) != self.request["sha"]:
            raise CutoverError("SHA kandidat berbeda dari branch rilis saat ini")
        target, services = self.target, self.services
        schema_sha = self.request["schema_sha"]

        class ReviewedCandidateSettings:
            def expected(self, asked_target, runtime):
                if asked_target != target or runtime != baseline["runtime"]:
                    raise CutoverError("Identitas baseline artefak berubah")
                return {**services.expected(target, runtime), "schemaSha256": schema_sha}

        github = self.release.Github(self.config, ReviewedCandidateSettings())
        request = {key: self.request[key] for key in ("target", "run_id", "artifact_id")}
        candidate = github.prepare(request, baseline)
        if (candidate["id"] != self.candidate_id or candidate["target"] != self.target
                or candidate["metadata"]["checkedOutSha"] != self.request["sha"]):
            raise CutoverError("Artefak CI berbeda dari SHA rilis yang dipilih")
        return candidate

    def probe(self, runtime, cluster, port):
        probe = Path(__file__).resolve().with_name("probe-transaction-activity-cutover.cjs")
        report = json.loads(self.run_in_profile(runtime, ["/usr/local/bin/node", str(probe), runtime, str(port)]))
        if report["cluster"] != cluster:
            raise CutoverError("Koneksi PostgreSQL layanan berbeda dari database target")
        return report

    def check_retention(self, mode):
        _, container, _ = TARGETS[self.target]
        self.release.command(["docker", "exec", container, "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1",
                              "-U", "postgres", "-d", "postgres", "-c", retention_sql(mode)], timeout=30)

    def verify_active(self, state, active, binding, action):
        if (not binding or binding["request"] != self.request or state.get("pending")
                or active["target"] != self.target or active["metadata"]["checkedOutSha"] != self.request["sha"]
                or active["run_id"] != self.request["run_id"] or active["artifact_id"] != self.request["artifact_id"]
                or not self.services.ready(self.target, active)):
            raise CutoverError("Rilis aktif belum cocok dengan jurnal dan bukti cutover")
        self.services.reconcile(state)
        self.check_retention("configure" if action == "apply" else "required")
        return {"phase": "active", "release": active["id"], "readiness": "passed",
                "migration": MIGRATION, "retention_job": RETENTION_JOB}

    def recover_pending(self, state, active, report, binding, action):
        pending = state.get("pending")
        if not pending:
            return state
        if (not binding or action == "preflight" or pending["target"] != self.target
                or pending["old"] != active["id"] or pending["candidate"] != self.candidate_id):
            raise CutoverError("Ada operasi rilis yang perlu dipulihkan terlebih dahulu")
        if report["schema"] != "ready" or active["database_fingerprint"] != report["fingerprint"]:
            raise CutoverError("Fingerprint pemulihan aktivitas belum terverifikasi")
        self.manager.recover()
        recovered = self.manager.load()
        if recovered.get("pending") or recovered["environments"][self.target] != active["id"]:
            raise CutoverError("Layanan masih dipulihkan, periksa status operasi VPS")
        return recovered

    def attest_old_runtime(self, state, active, fingerprint):
        verified = {**active, "database_fingerprint": fingerprint}
        if not self.services.ready(self.target, verified):
            raise CutoverError("Runtime sebelumnya belum sehat pada skema aditif")
        if active["database_fingerprint"] != fingerprint:
            state["releases"][active["id"]] = verified
            self.manager.save(state)

    def run(self, action):
        state = self.manager.load()
        active = state["releases"][state["environments"][self.target]]
        binding = self.journal_binding()
        cluster, port = self.database_identity()
        if binding and binding["cluster"] != cluster:
            raise CutoverError("Identitas database berubah sejak cutover dimulai")
        if active["id"] == self.candidate_id:
            return self.verify_active(state, active, binding, action)

        if (active["target"] != self.target or active["metadata"]["checkedOutSha"] != self.request["base_sha"]
                or active["metadata"]["schemaSha256"] != BASE_SCHEMA_HASH):
            raise CutoverError("Rilis aktif berbeda dari baseline yang dipilih")
        old_fingerprint = binding["fingerprint"] if binding else active["database_fingerprint"]
        intended = {"request": self.request, "release": active["id"], "cluster": cluster,
                    "fingerprint": old_fingerprint}
        if binding and binding != intended:
            raise CutoverError("Baseline berbeda dari jurnal cutover")

        active_prisma = Path(active["runtime"]) / "packages/db/prisma"
        expected = expected_checksums(baseline_files(active_prisma), self.request["migration_sha"])
        report = self.probe(active["runtime"], cluster, port)
        applied = verify_database(report, expected, old_fingerprint, binding is not None)
        if active["database_fingerprint"] not in (old_fingerprint, report["fingerprint"]):
            raise CutoverError("Fingerprint runtime aktif tidak sesuai dengan jurnal")
        state = self.recover_pending(state, active, report, binding, action)
        self.services.reconcile(state)
        if not applied and not self.services.compatible(active):
            raise CutoverError("Baseline rilis aktif belum sehat")
        if action == "recover":
            if not binding:
                raise CutoverError("Jurnal cutover belum tersedia")
            if applied:
                self.attest_old_runtime(state, active, report["fingerprint"])
            return {"phase": "migrated" if applied else "ready", "release": active["id"]}

        self.check_retention("preflight")
        baseline = {**active, "database_fingerprint": old_fingerprint}
        candidate = self.stage_candidate(baseline)
        runtime = Path(candidate["runtime"])
        candidate_prisma = runtime / "packages/db/prisma"
        expected = verify_bundles(active_prisma, candidate_prisma,
                                  self.request["schema_sha"], self.request["migration_sha"])
        if any(any(path.glob(".env*")) for path in (runtime, candidate_prisma.parent, candidate_prisma)):
            raise CutoverError("Artefak tidak boleh menyediakan environment lokal untuk Prisma")
        if action == "preflight":
            return {"phase": "migrated" if applied else "ready", "candidate": candidate["id"],
                    "migration": MIGRATION, "retention_job": RETENTION_JOB}
        if self.github.head(self.target) != self.request["sha"]:
            raise CutoverError("Branch berubah setelah artefak CI diperiksa")
        if not binding:
            self.write_binding(intended)
        if not applied:
            self.run_in_profile(candidate["runtime"], ["/usr/local/bin/pnpm", f"db:migrate:{self.target}"])
            report = self.probe(active["runtime"], cluster, port)
        if not verify_database(report, expected, old_fingerprint, True):
            raise CutoverError("Migrasi aktivitas belum terpasang")
        self.run_in_profile(candidate["runtime"], ["/usr/local/bin/pnpm", "--filter", "@pos/db", "exec",
                                                    "prisma", "migrate", "status"])

        self.attest_old_runtime(state, active, report["fingerprint"])
        self.check_retention("configure")
        result = self.manager.activate(state, self.target, {**candidate, "database_fingerprint": report["fingerprint"]})
        return {**result, "migration": MIGRATION, "retention_job": RETENTION_JOB}


def main(argv):
    import pos_release as release

    parser = argparse.ArgumentParser(description="Cutover aktivitas transaksi dan jadwal retensi")
    parser.add_argument("action", choices=("preflight", "apply", "recover"))
    parser.add_argument("target", choices=TARGETS)
    parser.add_argument("base_sha")
    parser.add_argument("sha")
    parser.add_argument("run_id", type=int)
    parser.add_argument("artifact_id", type=int)
    parser.add_argument("schema_sha")
    parser.add_argument("migration_sha")
    request = vars(parser.parse_args(argv))
    action = request.pop("action")
    if (os.geteuid() != 0 or request["base_sha"] == request["sha"]
            or any(not re.fullmatch(r"[a-f0-9]{40}", request[key]) for key in ("base_sha", "sha"))
            or any(not re.fullmatch(r"[a-f0-9]{64}", request[key]) for key in ("schema_sha", "migration_sha"))
            or any(not 0 < request[key] < 10 ** 16 for key in ("run_id", "artifact_id"))):
        raise CutoverError("Jalankan sebagai root dengan SHA, checksum, dan ID CI yang tepat")
    config = json.loads(release.CONFIG.read_text())
    with release.locked(wait=False):
        print(json.dumps(Cutover(release, config, request).run(action)))


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except CutoverError as exc:
        print(str(exc), file=sys.stderr)
        sys.exit(1)
