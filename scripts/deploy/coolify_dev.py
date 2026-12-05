"""Promote the CI-verified POS dev release to its Coolify application."""

import json
import os
from pathlib import Path
import re
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from release_policy import REPOSITORY, ReleaseError


IMAGE_REPOSITORY = "ghcr.io/raihan-rizky/pos-system-monorepo-dev"
COMPOSE_LOCATION = "deploy/coolify/dev/app.compose.yaml"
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
            or release.get("repository") != REPOSITORY or release.get("ref") != "refs/heads/dev"
            or not re.fullmatch(r"[a-f0-9]{40}", expected_sha)
            or release.get("commit") != expected_sha
            or release.get("variant") != expected_variant
            or release.get("auth_url") != expected_auth_url
            or not re.fullmatch(r"[A-Za-z0-9_-]{1,200}", release.get("build_id", ""))):
        raise ReleaseError("Manifest rilis dev tidak sesuai")
    image = release.get("image", "")
    if not re.fullmatch(re.escape(IMAGE_REPOSITORY) + r"@sha256:[a-f0-9]{64}", image):
        raise ReleaseError("Digest image dev tidak valid")
    return image


def deployment_records(response):
    records = response.get("deployments") if isinstance(response, dict) else None
    if not isinstance(records, list) or any(not isinstance(record, dict) for record in records):
        raise ReleaseError("Daftar deployment Coolify tidak dapat diverifikasi")
    return records


def gateway_domain(resource):
    domains = resource.get("docker_compose_domains")
    if isinstance(domains, str):
        try:
            domains = json.loads(domains)
        except ValueError:
            return None
    gateway = domains.get("gateway") if isinstance(domains, dict) else None
    return gateway.get("domain") if isinstance(gateway, dict) else None


def verify_public_release(release, auth_url, anon_key, deployment_id):
    origin = auth_url.removesuffix("/supabase")
    commit = release["commit"]
    deadline = time.monotonic() + PUBLIC_READY_TIMEOUT_SECONDS
    while True:
        try:
            evidence = request_json(
                "GET", f"{origin}/.well-known/pos-dev-release.json?rev={commit}",
                headers={"Cache-Control": "no-cache"},
            )
            if evidence != {"commit": commit, "build_id": release["build_id"]}:
                raise TemporaryResponseError("Build publik belum sesuai dengan manifest rilis")
            request_json("GET", auth_url + "/auth/v1/health", headers={"apikey": anon_key})
            return deployment_id
        except TemporaryResponseError as error:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise ReleaseError(f"Deployment {deployment_id} belum siap. {error}") from None
            time.sleep(min(4, remaining))


def promote_dev_release(release, app_uuid, expected_sha):
    auth_url = os.environ.get("POS_COOLIFY_DEV_PUBLIC_AUTH_URL", "")
    if not re.fullmatch(r"https://(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}/supabase", auth_url):
        raise ReleaseError("URL Auth publik Coolify dev tidak valid")
    image = validate_release(release, expected_sha, "canonical", auth_url)
    schema = os.environ.get("COOLIFY_DEV_PRISMA_SCHEMA_SHA256", "")
    if not re.fullmatch(r"[a-f0-9]{64}", schema) or release.get("schema_sha256") != schema:
        raise ReleaseError("Checksum schema Prisma belum disetujui untuk database dev")
    if not re.fullmatch(r"[a-zA-Z0-9-]{8,64}", app_uuid):
        raise ReleaseError("UUID aplikasi dev tidak valid")
    api = os.environ["COOLIFY_DEV_API_URL"].rstrip("/")
    parsed = urlsplit(api)
    if (parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password
            or parsed.path != "/api/v1" or parsed.query or parsed.fragment):
        raise ReleaseError("URL API Coolify dev tidak valid")
    token = os.environ["COOLIFY_DEV_API_TOKEN"]
    anon_key = os.environ["POS_COOLIFY_DEV_ANON_KEY"]
    if not token or not anon_key:
        raise ReleaseError("Kredensial deployment dev belum tersedia")
    resource_url = f"{api}/applications/{app_uuid}"
    resource = request_json("GET", resource_url, token=token)
    if not isinstance(resource, dict):
        raise ReleaseError("Resource Coolify tidak dapat diverifikasi")
    repository = resource.get("git_repository", "").removesuffix(".git")
    base_directory = (resource.get("base_directory") or "/").rstrip("/")
    compose_file = (resource.get("docker_compose_location") or "").lstrip("/")
    compose_location = f"{base_directory}/{compose_file}".lstrip("/")
    settings = resource.get("settings", resource)
    if (resource.get("uuid") != app_uuid or resource.get("git_branch") != "dev"
            or repository not in {REPOSITORY, "https://github.com/" + REPOSITORY,
                                  "git@github.com:" + REPOSITORY}
            or resource.get("build_pack") != "dockercompose"
            or compose_location != COMPOSE_LOCATION
            or gateway_domain(resource) != auth_url.removesuffix("/supabase")
            or not isinstance(settings, dict)
            or settings.get("is_auto_deploy_enabled") is not False):
        raise ReleaseError("Resource Coolify bukan aplikasi Compose dev yang telah disetujui")

    history_url = f"{api}/deployments/applications/{app_uuid}"
    history = deployment_records(request_json("GET", history_url, token=token))
    active = [item for item in history if item.get("status") not in TERMINAL]
    if active:
        candidate = active[0]
        if len(active) != 1 or candidate.get("commit") != expected_sha or candidate.get("status") not in IN_PROGRESS:
            operation = candidate.get("deployment_uuid", "tidak diketahui")
            raise ReleaseError(f"Deployment dev masih berjalan ({operation})")
    elif history and history[0].get("status") == "finished" and history[0].get("commit") == expected_sha:
        candidate = history[0]
    else:
        request_json("PATCH", resource_url, token=token, body={"git_commit_sha": expected_sha})
        request_json("PATCH", resource_url + "/envs/bulk", token=token, body={
            "data": [{"key": "POS_DEV_IMAGE", "value": image, "is_preview": False,
                      "is_runtime": True, "is_buildtime": False}],
        })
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
                raise ReleaseError("Deployment dev belum terkonfirmasi. Periksa Coolify sebelum mencoba lagi.") from None
            candidate = matches[0]
    deployment_id = candidate.get("deployment_uuid")
    if not valid_deployment_id(deployment_id):
        raise ReleaseError("Coolify belum mengembalikan UUID deployment yang valid")
    if candidate.get("status") == "finished" and candidate.get("commit") == expected_sha:
        return verify_public_release(release, auth_url, anon_key, deployment_id)

    wait_for_deployment(api, token, deployment_id, expected_sha)
    return verify_public_release(release, auth_url, anon_key, deployment_id)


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
        print("Coolify dev:", promote_dev_release(
            manifest, os.environ["COOLIFY_DEV_APP_UUID"], os.environ["POS_DEV_EXPECTED_SHA"]
        ))
    except (ReleaseError, OSError, KeyError, TypeError, ValueError, IndexError) as error:
        print(str(error) if isinstance(error, ReleaseError) else "Deployment Coolify dev belum terverifikasi", file=sys.stderr)
        sys.exit(1)
