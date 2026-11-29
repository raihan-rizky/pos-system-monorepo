"""Apply the reviewed additive weekly-finance migration and activate its CI release."""

import argparse
import hashlib
import json
import os
import re
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlsplit


MIGRATION = "20261130100000_financial_ai_analysis"
MIGRATION_HASH = "ab1b725757ae28606f8c364b8543f731f47df9a5c8d27f102d83a7a5b04ffa45"
BASE_SCHEMA = "3205a1774263e7f7986e9558efa2ee1d0074b969849de9d6d572555cce5b3b9f"
CANDIDATE_SCHEMA = "d7b36f773791d01180685580ac0f9cd7836580d27cf87a2637e787ae57aea72c"
TARGETS = {
    "dev": (15432, "posdev-db", "/etc/pos-system/development.env"),
    "prod": (25432, "posprod-db", "/etc/pos-system/production.env"),
}


class CutoverError(Exception):
    """Safe operator-facing failure."""


def digest(data):
    return hashlib.sha256(data).hexdigest()


def migration_files(directory):
    files = {}
    for entry in (directory / "migrations").iterdir():
        if entry.name == "migration_lock.toml" and entry.is_file() and not entry.is_symlink():
            continue
        sql = entry / "migration.sql"
        if entry.is_symlink() or sql.is_symlink() or not sql.is_file():
            raise CutoverError("Folder migrasi Prisma tidak lengkap")
        files[entry.name] = sql.read_bytes()
    return files


def baseline_files(prisma):
    data = (prisma / "schema.prisma").read_bytes()
    if digest(data) != BASE_SCHEMA:
        raise CutoverError("Schema release lama tidak sesuai dengan review")
    files = migration_files(prisma)
    if MIGRATION in files:
        raise CutoverError("Release lama sudah memuat migrasi ini")
    return files


def expected_checksums(files):
    result = {}
    for name, data in files.items():
        lf = data.replace(b"\r\n", b"\n")
        result[name] = {digest(data), digest(lf), digest(lf.replace(b"\n", b"\r\n"))}
    return {**result, MIGRATION: {MIGRATION_HASH}}


def verify_bundles(active, candidate):
    files = baseline_files(active)
    candidate_files = migration_files(candidate)
    if (digest((candidate / "schema.prisma").read_bytes()) != CANDIDATE_SCHEMA
            or digest(candidate_files.pop(MIGRATION, b"")) != MIGRATION_HASH
            or candidate_files != files
            or (active / "migrations/migration_lock.toml").read_bytes()
            != (candidate / "migrations/migration_lock.toml").read_bytes()):
        raise CutoverError("Bundle Prisma kandidat berbeda dari migrasi aditif yang ditinjau")
    return expected_checksums(files)


def verify_urls(target, values):
    port, _, _ = TARGETS[target]
    for key in ("DATABASE_URL", "DIRECT_URL"):
        parsed = urlsplit(values.get(key, ""))
        if (parsed.scheme not in ("postgres", "postgresql") or parsed.hostname != "127.0.0.1"
                or parsed.port != port or parsed.path != "/postgres" or parsed.fragment
                or parse_qs(parsed.query, keep_blank_values=True).get("schema", ["public"]) != ["public"]):
            raise CutoverError("Endpoint database tidak sesuai dengan target cutover")


def verify_database(report, expected, old_fingerprint, allow_applied):
    if report["baseline"] != old_fingerprint or not re.fullmatch(r"[a-f0-9]{64}", report["fingerprint"]):
        raise CutoverError("Struktur database lama berubah di luar migrasi yang ditinjau")
    applied = set()
    for name, checksum, finished in report["history"]:
        if finished is not True or name in applied or checksum not in expected.get(name, ()):
            raise CutoverError("Riwayat Prisma tidak sesuai")
        applied.add(name)
    pending = set(expected) - applied
    if pending == {MIGRATION} and report["fingerprint"] == old_fingerprint and not report["ready"]:
        return False
    if (not pending and allow_applied and report["ready"] is True
            and report["fingerprint"] != old_fingerprint):
        return True
    raise CutoverError("Status migrasi atau hak akses tabel baru tidak sesuai")


class RecoveryServices:
    """Scope compatibility of the unchanged old artifact to this verified recovery."""

    def __init__(self, services, old, verified_fingerprint):
        self.services = services
        self.old = old
        self.fingerprint = verified_fingerprint

    def recovery_record(self, record):
        if record == self.old:
            return {**record, "database_fingerprint": self.fingerprint}
        return record

    def compatible(self, record):
        return self.services.compatible(self.recovery_record(record))

    def ready(self, target, record):
        return self.services.ready(target, self.recovery_record(record))

    def __getattr__(self, name):
        return getattr(self.services, name)


class Cutover:
    def __init__(self, release, config, request):
        self.release, self.config, self.request = release, config, request
        self.target = request["target"]
        self.candidate_id = f'{self.target}-{request["sha"][:16]}-{request["run_id"]}'
        self.services = release.Services(config)
        self.github = release.Github(config, self.services)
        self.manager = release.ReleaseManager(config, self.services, self.github)
        self.journal = Path(config["state_file"]).parent / f"weekly-financial-cutover-{self.target}.json"

    def journal_binding(self):
        if self.journal.is_symlink():
            raise CutoverError("Jurnal cutover tidak aman")
        if not self.journal.exists():
            return None
        if not self.journal.is_file() or self.journal.stat().st_uid != 0 or self.journal.stat().st_mode & 0o077:
            raise CutoverError("Jurnal cutover tidak aman")
        binding = json.loads(self.journal.read_text())
        if binding["request"] != self.request:
            raise CutoverError("Jurnal telah terikat ke rilis lain")
        return binding

    def write_binding(self, binding):
        self.release.write_json(self.journal, binding)
        directory = os.open(self.journal.parent, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)

    def stage_candidate(self, old):
        if self.github.head(self.target) != self.request["sha"]:
            raise CutoverError("SHA kandidat berbeda dari branch rilis saat ini")
        services = self.services
        target = self.target

        class ReviewedCandidateSettings:
            def expected(self, asked_target, runtime):
                if asked_target != target or runtime != old["runtime"]:
                    raise CutoverError("Identitas rilis untuk verifikasi artefak berubah")
                return {**services.expected(target, runtime), "schemaSha256": CANDIDATE_SCHEMA}

        artifact = self.release.Github(self.config, ReviewedCandidateSettings())
        request = {key: self.request[key] for key in ("target", "run_id", "artifact_id")}
        candidate = artifact.prepare(request, old)
        if (candidate["id"] != self.candidate_id or candidate["target"] != self.target
                or candidate["metadata"]["checkedOutSha"] != self.request["sha"]):
            raise CutoverError("Artefak CI berbeda dari SHA rilis yang dipilih")
        return candidate

    def run_in_profile(self, runtime, command):
        return self.release.command([
            "systemd-run", "--quiet", "--wait", "--pipe", "--collect", "--property=RuntimeMaxSec=180",
            "--setenv=CI=1", *self.services.candidate_properties(self.target, runtime), *command,
        ], timeout=210)

    def database_identity(self):
        port, container, env_file = TARGETS[self.target]
        if self.services.settings(self.target)["env_file"] != env_file:
            raise CutoverError("File environment database tidak sesuai dengan target cutover")
        verify_urls(self.target, self.services.environment(self.target))
        bindings = self.release.command(["docker", "port", container, "5432/tcp"])
        if f"127.0.0.1:{port}" not in bindings.splitlines():
            raise CutoverError("Port database VPS tidak sesuai dengan target cutover")
        identity = self.release.command([
            "docker", "exec", container, "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1",
            "-U", "supabase_admin", "-d", "postgres", "-c",
            "SELECT system_identifier::text FROM pg_catalog.pg_control_system()",
        ])
        if not re.fullmatch(r"[1-9][0-9]{0,29}", identity):
            raise CutoverError("Identitas database VPS tidak valid")
        return identity, port

    def probe(self, runtime, cluster, port):
        probe = Path(__file__).resolve().with_name("probe-weekly-financial-cutover.cjs")
        report = self.run_in_profile(runtime, ["/usr/local/bin/node", str(probe), runtime, str(port)])
        result = json.loads(report)
        if result["cluster"] != cluster:
            raise CutoverError("Koneksi PostgreSQL layanan berbeda dari database target")
        return result

    def run(self, action):
        state = self.manager.load()
        active_id = state["environments"][self.target]
        active = state["releases"][active_id]
        binding = self.journal_binding()
        cluster, port = self.database_identity()
        if binding and binding["cluster"] != cluster:
            raise CutoverError("Identitas database berubah sejak cutover dimulai")
        if active_id == self.candidate_id:
            if (not binding or state.get("pending") or active["metadata"]["checkedOutSha"] != self.request["sha"]
                    or not self.services.compatible(active)):
                raise CutoverError("Rilis aktif belum cocok dengan jurnal cutover")
            self.services.reconcile(state)
            return {"phase": "active", "release": active_id}

        if (active["target"] != self.target or active["metadata"]["checkedOutSha"] != self.request["base_sha"]
                or active["metadata"]["schemaSha256"] != BASE_SCHEMA):
            raise CutoverError("Rilis aktif berbeda dari baseline yang dipilih")
        expected_binding = {"request": self.request, "release": active_id, "cluster": cluster,
                            "fingerprint": active["database_fingerprint"]}
        if binding and binding != expected_binding:
            raise CutoverError("Baseline berbeda dari jurnal cutover")
        pending = state.get("pending")
        if pending and (not binding or pending["target"] != self.target or pending["old"] != active_id
                        or pending["candidate"] != self.candidate_id):
            raise CutoverError("Ada operasi rilis lain yang perlu dipulihkan terlebih dahulu")
        if pending and action == "preflight":
            raise CutoverError("Cutover masih menunggu; jalankan recover lebih dahulu")
        if not pending:
            self.services.reconcile(state)

        old_prisma = Path(active["runtime"]) / "packages/db/prisma"
        expected = expected_checksums(baseline_files(old_prisma))
        report = self.probe(active["runtime"], cluster, port)
        applied = verify_database(report, expected, active["database_fingerprint"], bool(binding))
        if not applied and not self.services.compatible(active):
            raise CutoverError("Baseline rilis aktif belum sehat")
        if pending:
            if not applied:
                raise CutoverError("Jurnal aktivasi ada, tetapi migrasi belum terverifikasi")
            recovery = RecoveryServices(self.services, active, report["fingerprint"])
            self.release.ReleaseManager(self.config, recovery, self.github).recover()
            state = self.manager.load()
            if state.get("pending"):
                raise CutoverError("Worker sedang berhenti aman; ulangi recover")
            self.services.reconcile(state)
        if action == "recover":
            if not binding:
                raise CutoverError("Jurnal cutover belum tersedia")
            return {"phase": "migrated" if applied else "ready", "release": active_id}

        candidate = self.stage_candidate(active)
        runtime = Path(candidate["runtime"])
        expected = verify_bundles(old_prisma, runtime / "packages/db/prisma")
        for path in (runtime, runtime / "packages/db", runtime / "packages/db/prisma"):
            if any(path.glob(".env*")):
                raise CutoverError("Artefak tidak boleh menyediakan environment lokal untuk Prisma")
        if action == "preflight":
            return {"phase": "migrated" if applied else "ready", "release": active_id,
                    "candidate": self.candidate_id, "migration": MIGRATION}
        if not binding:
            self.write_binding(expected_binding)
        if not applied:
            self.run_in_profile(str(runtime), ["/usr/local/bin/pnpm", f"db:migrate:{self.target}"])
            report = self.probe(active["runtime"], cluster, port)
        if not verify_database(report, expected, active["database_fingerprint"], True):
            raise CutoverError("Migrasi belum terpasang; ulangi cutover setelah memeriksa riwayat")
        self.run_in_profile(str(runtime), ["/usr/local/bin/pnpm", "--filter", "@pos/db", "exec",
                                           "prisma", "migrate", "status"])

        candidate = {**candidate, "database_fingerprint": report["fingerprint"]}
        recovery = RecoveryServices(self.services, active, report["fingerprint"])
        manager = self.release.ReleaseManager(self.config, recovery, self.github)
        return manager.activate(state, self.target, candidate)


def main(argv):
    import pos_release as release

    parser = argparse.ArgumentParser(description="Cutover schema aditif Analisis AI Keuangan")
    parser.add_argument("action", choices=("preflight", "apply", "recover"))
    parser.add_argument("target", choices=TARGETS)
    parser.add_argument("base_sha")
    parser.add_argument("sha")
    parser.add_argument("run_id", type=int)
    parser.add_argument("artifact_id", type=int)
    values = vars(parser.parse_args(argv))
    action = values.pop("action")
    if (os.geteuid() != 0 or values["base_sha"] == values["sha"]
            or any(not re.fullmatch(r"[a-f0-9]{40}", values[key]) for key in ("base_sha", "sha"))
            or any(not 0 < values[key] < 10 ** 16 for key in ("run_id", "artifact_id"))):
        raise CutoverError("Jalankan sebagai root dengan SHA dan ID CI yang tepat")
    config = json.loads(release.CONFIG.read_text())
    with release.locked(wait=False):
        print(json.dumps(Cutover(release, config, values).run(action)))


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except CutoverError as exc:
        print(str(exc), file=sys.stderr)
        sys.exit(1)
    except Exception as exc:
        print(f"Cutover gagal: {type(exc).__name__}", file=sys.stderr)
        sys.exit(1)
