"""Promote the CI-verified POS produksi release to its Coolify application."""

import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from release_policy import REPOSITORY, ReleaseError


IMAGE_REPOSITORY = "ghcr.io/raihan-rizky/pos-system-monorepo-prod"
COMPOSE_LOCATION = "deploy/coolify/prod/app.compose.yaml"
TERMINAL = {"finished", "failed", "cancelled-by-user", "skipped"}
IN_PROGRESS = {"queued", "in_progress"}
TEMPORARY_HTTP_FAILURES = {502, 503, 504}
PUBLIC_READY_TIMEOUT_SECONDS = 90


class TemporaryResponseError(ReleaseError):
    pass


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def request_json(method, url, *, token=None, body=None, headers=None):
    request_headers = {"Accept": "application/json", **(headers or {})}
    if token:
        request_headers["Authorization"] = "Bearer " + token
    data = None
    if body is not None:
        request_headers["Content-Type"] = "application/json"
        data = json.dumps(body).encode()
    request = Request(url, method=method, data=data, headers=request_headers)
    try:
        with build_opener(NoRedirect()).open(request, timeout=25) as response:
            return json.load(response)
    except HTTPError as error:
        status = error.code
        error.close()
        exception_type = TemporaryResponseError if status in TEMPORARY_HTTP_FAILURES else ReleaseError
        raise exception_type(f"Permintaan {method} gagal dengan HTTP {status}") from None
    except (URLError, TimeoutError):
        raise TemporaryResponseError(f"Respons {method} tidak dapat diverifikasi") from None
    except ValueError:
        raise ReleaseError(f"Respons {method} tidak dapat diverifikasi") from None


def validate_release(release, expected_sha, expected_variant, expected_auth_url):
    if (not isinstance(release, dict)
            or release.get("repository") != REPOSITORY or release.get("ref") != "refs/heads/main"
            or not re.fullmatch(r"[a-f0-9]{40}", expected_sha)
            or release.get("commit") != expected_sha
            or release.get("variant") != expected_variant
            or release.get("auth_url") != expected_auth_url
            or not re.fullmatch(r"[0-9]+-[0-9]+", release.get("release_id", ""))
            or not re.fullmatch(r"[A-Za-z0-9_-]{1,200}", release.get("build_id", ""))):
        raise ReleaseError("Manifest rilis produksi tidak sesuai")
    image = release.get("image", "")
    if not re.fullmatch(re.escape(IMAGE_REPOSITORY) + r"@sha256:[a-f0-9]{64}", image):
        raise ReleaseError("Digest image produksi tidak valid")
    return image


def deployment_records(response):
    records = response.get("deployments") if isinstance(response, dict) else None
    if not isinstance(records, list) or any(not isinstance(record, dict) for record in records):
        raise ReleaseError("Daftar deployment Coolify tidak dapat diverifikasi")
    return records


def gateway_domains(resource):
    domains = resource.get("docker_compose_domains")
    if isinstance(domains, str):
        try:
            domains = json.loads(domains)
        except ValueError:
            return None
    gateway = domains.get("gateway") if isinstance(domains, dict) else None
    domain = gateway.get("domain") if isinstance(gateway, dict) else None
    return {item.strip().rstrip("/") for item in domain.split(",")} if isinstance(domain, str) else set()


def release_evidence(release):
    return {key: release[key] for key in ("commit", "build_id", "release_id")}


def verify_main_head(expected_sha):
    result = subprocess.run(
        ["gh", "api", f"repos/{REPOSITORY}/git/ref/heads/main", "--jq", ".object.sha"],
        check=True, capture_output=True, text=True, timeout=15,
    )
    if result.stdout.strip() != expected_sha:
        raise ReleaseError("Main berubah sejak verifikasi. Promosi commit lama dibatalkan")


def verify_public_release(release, auth_url, anon_key, deployment_id):
    origin = auth_url.removesuffix("/supabase")
    commit = release["commit"]
    deadline = time.monotonic() + PUBLIC_READY_TIMEOUT_SECONDS
    while True:
        try:
            evidence = request_json(
                "GET", f"{origin}/.well-known/pos-prod-release.json?rev={commit}",
                headers={"Cache-Control": "no-cache"},
            )
            if evidence != release_evidence(release):
                raise TemporaryResponseError("Build publik belum sesuai dengan manifest rilis")
            request_json("GET", auth_url + "/auth/v1/health", headers={"apikey": anon_key})
            return deployment_id
        except TemporaryResponseError as error:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise ReleaseError(f"Deployment {deployment_id} belum siap. {error}") from None
            time.sleep(min(4, remaining))


DATABASE_PROBE_COMMAND = "node --env-file=/run/pos-runtime.env /opt/pos/runtime/scripts/deploy/check-coolify-db.cjs --report"


def verify_database_gate(api, app_uuid, token):
    task_uuid = os.environ["COOLIFY_PROD_DATABASE_PROBE_TASK_UUID"]
    system_id = os.environ["POS_PROD_DATABASE_SYSTEM_ID"]
    fingerprint = os.environ["POS_PROD_DATABASE_FINGERPRINT"]
    if (not valid_deployment_id(task_uuid) or not re.fullmatch(r"[0-9]{14,24}", system_id)
            or not re.fullmatch(r"[a-f0-9]{64}", fingerprint)):
        raise ReleaseError("Pemeriksaan database produksi belum dikonfigurasi")

    tasks_url = f"{api}/applications/{app_uuid}/scheduled-tasks"
    tasks = request_json("GET", tasks_url, token=token)
    if not isinstance(tasks, list) or any(not isinstance(item, dict) for item in tasks):
        raise ReleaseError("Daftar pemeriksaan Coolify tidak dapat diverifikasi")
    matches = [item for item in tasks if item.get("uuid") == task_uuid]
    if (len(matches) != 1 or matches[0].get("enabled") is not False
            or matches[0].get("command") != DATABASE_PROBE_COMMAND
            or matches[0].get("container") != "worker"):
        raise ReleaseError("Task pemeriksaan database belum cocok dengan resource produksi")

    execution_url = f"{tasks_url}/{task_uuid}/executions"
    before = request_json("GET", execution_url, token=token)
    if not isinstance(before, list) or any(not isinstance(item, dict) or not valid_deployment_id(item.get("uuid")) for item in before):
        raise ReleaseError("Riwayat pemeriksaan database tidak dapat diverifikasi")
    prior = {item["uuid"] for item in before}
    request_json("POST", f"{tasks_url}/{task_uuid}/execute", token=token)
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        runs = request_json("GET", execution_url, token=token)
        if not isinstance(runs, list) or any(not isinstance(item, dict) or not valid_deployment_id(item.get("uuid")) for item in runs):
            raise ReleaseError("Hasil pemeriksaan database tidak dapat diverifikasi")
        current = [item for item in runs if item["uuid"] not in prior]
        if len(current) > 1 or any(item.get("status") == "failed" for item in current):
            raise ReleaseError("Pemeriksaan database gagal atau tumpang tindih")
        if current and current[0].get("status") == "success":
            report = current[0].get("message")
            try:
                observed = json.loads(report) if isinstance(report, str) else None
            except ValueError:
                observed = None
            expected = {"endpoint": "db:5432/postgres", "system_id": system_id, "fingerprint": fingerprint}
            if not isinstance(observed, dict) or any(observed.get(key) != value for key, value in expected.items()):
                raise ReleaseError("Endpoint, identitas, atau skema database produksi tidak cocok")
            return observed.get("release")
        time.sleep(3)
    raise ReleaseError("Batas tunggu pemeriksaan database produksi habis")


def promote_prod_release(release, app_uuid, expected_sha):
    auth_url = os.environ.get("POS_COOLIFY_PROD_PUBLIC_AUTH_URL", "")
    if auth_url != "https://teladanpos.biz.id/supabase":
        raise ReleaseError("URL Auth publik produksi tidak sesuai")
    image = validate_release(release, expected_sha, "canonical", auth_url)
    schema = os.environ.get("COOLIFY_PROD_PRISMA_SCHEMA_SHA256", "")
    if not re.fullmatch(r"[a-f0-9]{64}", schema) or release.get("schema_sha256") != schema:
        raise ReleaseError("Checksum schema Prisma belum disetujui untuk database produksi")
    if not re.fullmatch(r"[a-zA-Z0-9-]{8,64}", app_uuid):
        raise ReleaseError("UUID aplikasi produksi tidak valid")
    api = os.environ["COOLIFY_PROD_API_URL"].rstrip("/")
    parsed = urlsplit(api)
    if (parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password
            or parsed.path != "/api/v1" or parsed.query or parsed.fragment):
        raise ReleaseError("URL API Coolify produksi tidak valid")
    token = os.environ["COOLIFY_PROD_API_TOKEN"]
    anon_key = os.environ["POS_COOLIFY_PROD_ANON_KEY"]
    if not token or not anon_key:
        raise ReleaseError("Kredensial deployment produksi belum tersedia")
    resource_url = f"{api}/applications/{app_uuid}"
    resource = request_json("GET", resource_url, token=token)
    if not isinstance(resource, dict):
        raise ReleaseError("Resource Coolify tidak dapat diverifikasi")
    repository = resource.get("git_repository", "").removesuffix(".git")
    base_directory = (resource.get("base_directory") or "/").rstrip("/")
    compose_file = (resource.get("docker_compose_location") or "").lstrip("/")
    compose_location = f"{base_directory}/{compose_file}".lstrip("/")
    settings = resource.get("settings", resource)
    if (resource.get("uuid") != app_uuid or resource.get("git_branch") != "main"
            or repository not in {REPOSITORY, "https://github.com/" + REPOSITORY,
                                  "git@github.com:" + REPOSITORY}
            or resource.get("build_pack") != "dockercompose"
            or compose_location != COMPOSE_LOCATION
            or gateway_domains(resource) != {"https://teladanpos.biz.id", "https://www.teladanpos.biz.id"}
            or not isinstance(settings, dict)
            or settings.get("is_auto_deploy_enabled") is not False):
        raise ReleaseError("Resource Coolify bukan aplikasi Compose produksi yang telah disetujui")

    running_worker = verify_database_gate(api, app_uuid, token)

    history_url = f"{api}/deployments/applications/{app_uuid}"
    history = deployment_records(request_json("GET", history_url, token=token))
    active = [item for item in history if item.get("status") not in TERMINAL]
    if active:
        candidate = active[0]
        if len(active) != 1 or candidate.get("commit") != expected_sha or candidate.get("status") not in IN_PROGRESS:
            operation = candidate.get("deployment_uuid", "tidak diketahui")
            raise ReleaseError(f"Deployment produksi masih berjalan ({operation})")
    elif (history and history[0].get("status") == "finished" and history[0].get("commit") == expected_sha
          and running_worker == release_evidence(release)):
        candidate = history[0]
    else:
        verify_main_head(expected_sha)
        request_json("PATCH", resource_url, token=token, body={"git_commit_sha": expected_sha})
        request_json("PATCH", resource_url + "/envs/bulk", token=token, body={
            "data": [{"key": "POS_PROD_IMAGE", "value": image, "is_preview": False,
                      "is_runtime": True, "is_buildtime": False}],
        })
        verify_main_head(expected_sha)
        try:
            queued = request_json("POST", f"{api}/deploy?{urlencode({'uuid': app_uuid})}", token=token)
            deployments = deployment_records(queued)
            if (len(deployments) != 1 or deployments[0].get("resource_uuid") != app_uuid
                    or not valid_deployment_id(deployments[0].get("deployment_uuid"))):
                raise ReleaseError("Respons antrean deployment tidak sesuai")
            candidate = deployments[0]
        except ReleaseError:
            known_ids = {item.get("deployment_uuid") for item in history if valid_deployment_id(item.get("deployment_uuid"))}
            updated = deployment_records(request_json("GET", history_url, token=token))
            matches = [item for item in updated if item.get("commit") == expected_sha
                       and valid_deployment_id(item.get("deployment_uuid"))
                       and item.get("deployment_uuid") not in known_ids]
            if len(matches) != 1:
                raise ReleaseError("Deployment produksi belum terkonfirmasi. Periksa Coolify sebelum mencoba lagi.") from None
            candidate = matches[0]
    deployment_id = candidate.get("deployment_uuid")
    if not valid_deployment_id(deployment_id):
        raise ReleaseError("Coolify belum mengembalikan UUID deployment yang valid")
    if candidate.get("status") != "finished" or candidate.get("commit") != expected_sha:
        wait_for_deployment(api, token, deployment_id, expected_sha)
    verify_public_release(release, auth_url, anon_key, deployment_id)
    if verify_database_gate(api, app_uuid, token) != release_evidence(release):
        raise ReleaseError("Versi image worker aktif belum cocok dengan digest rilis")
    return deployment_id


def valid_deployment_id(deployment_id):
    return isinstance(deployment_id, str) and re.fullmatch(r"[a-zA-Z0-9-]{8,64}", deployment_id)


def wait_for_deployment(api, token, deployment_id, expected_sha):
    deadline = time.monotonic() + 1200
    while time.monotonic() < deadline:
        result = request_json("GET", f"{api}/deployments/{deployment_id}", token=token)
        if not isinstance(result, dict) or result.get("deployment_uuid") != deployment_id:
            raise ReleaseError(f"Status deployment {deployment_id} belum dapat diverifikasi")
        status = result.get("status")
        if not isinstance(status, str) or status not in IN_PROGRESS | TERMINAL:
            raise ReleaseError(f"Status deployment {deployment_id} belum dapat diverifikasi")
        if status == "finished":
            if result.get("commit") != expected_sha:
                raise ReleaseError(f"Commit deployment {deployment_id} tidak sesuai")
            return
        if status in TERMINAL:
            raise ReleaseError(f"Deployment {deployment_id} berakhir dengan status {status}")
        time.sleep(8)
    raise ReleaseError(f"Batas tunggu deployment {deployment_id} habis. Periksa Coolify sebelum mencoba lagi.")


if __name__ == "__main__":
    try:
        manifest = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
        print("Coolify produksi:", promote_prod_release(
            manifest, os.environ["COOLIFY_PROD_APP_UUID"], os.environ["POS_PROD_EXPECTED_SHA"]
        ))
    except (ReleaseError, OSError, subprocess.SubprocessError, KeyError, TypeError, ValueError, IndexError) as error:
        print(str(error) if isinstance(error, ReleaseError) else "Deployment Coolify produksi belum terverifikasi", file=sys.stderr)
        sys.exit(1)
