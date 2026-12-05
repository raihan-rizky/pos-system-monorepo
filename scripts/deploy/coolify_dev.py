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
        raise ReleaseError(f"Permintaan {method} gagal dengan HTTP {error.code}") from None
    except (URLError, TimeoutError, ValueError):
        raise ReleaseError(f"Respons {method} tidak dapat diverifikasi") from None


def validate_release(release, expected_sha, expected_variant, expected_auth_url):
    if (release.get("repository") != REPOSITORY or release.get("ref") != "refs/heads/dev"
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


def promote_dev_release(release, app_uuid, expected_sha):
    auth_url = os.environ.get("POS_COOLIFY_DEV_PUBLIC_AUTH_URL", "")
    if not re.fullmatch(r"https://(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}/supabase", auth_url):
        raise ReleaseError("URL Auth publik Coolify dev tidak valid")
    image = validate_release(release, expected_sha, "canonical", auth_url)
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
            or not isinstance(settings, dict)
            or settings.get("is_auto_deploy_enabled") is not False):
        raise ReleaseError("Resource Coolify bukan aplikasi Compose dev yang telah disetujui")

    history = request_json("GET", f"{api}/deployments/applications/{app_uuid}", token=token)
    for item in history["deployments"]:
        if item.get("status") not in TERMINAL:
            operation = item.get("deployment_uuid", "tidak diketahui")
            raise ReleaseError(f"Deployment dev masih berjalan ({operation})")

    request_json("PATCH", resource_url, token=token, body={"git_commit_sha": expected_sha})
    request_json("PATCH", resource_url + "/envs/bulk", token=token, body={
        "data": [{"key": "POS_DEV_IMAGE", "value": image, "is_preview": False,
                  "is_runtime": True, "is_buildtime": False}],
    })
    queued = request_json("POST", f"{api}/deploy?{urlencode({'uuid': app_uuid})}", token=token)
    deployments = queued.get("deployments", [])
    if len(deployments) != 1 or deployments[0].get("resource_uuid") != app_uuid:
        raise ReleaseError("Deployment dev belum terkonfirmasi. Periksa Coolify sebelum mencoba lagi.")
    deployment_id = deployments[0].get("deployment_uuid", "")
    if not re.fullmatch(r"[a-zA-Z0-9-]{8,64}", deployment_id):
        raise ReleaseError("Coolify belum mengembalikan UUID deployment yang valid")

    deadline = time.monotonic() + 900
    while time.monotonic() < deadline:
        result = request_json("GET", f"{api}/deployments/{deployment_id}", token=token)
        status = result.get("status")
        if result.get("deployment_uuid") != deployment_id or status not in {"queued", "in_progress", *TERMINAL}:
            raise ReleaseError(f"Status deployment {deployment_id} belum dapat diverifikasi")
        if status == "finished":
            if result.get("commit") != expected_sha:
                raise ReleaseError(f"Commit deployment {deployment_id} tidak sesuai")
            break
        if status in TERMINAL:
            raise ReleaseError(f"Deployment {deployment_id} berakhir dengan status {status}")
        time.sleep(8)
    else:
        raise ReleaseError(f"Batas tunggu deployment {deployment_id} habis. Periksa Coolify sebelum mencoba lagi.")

    origin = auth_url.removesuffix("/supabase")
    evidence = request_json(
        "GET", f"{origin}/.well-known/pos-dev-release.json?rev={expected_sha}",
        headers={"Cache-Control": "no-cache"},
    )
    if evidence != {"commit": expected_sha, "build_id": release["build_id"]}:
        raise ReleaseError(f"Build yang dilayani deployment {deployment_id} tidak sesuai")
    request_json("GET", auth_url + "/auth/v1/health", headers={"apikey": anon_key})
    return deployment_id


if __name__ == "__main__":
    try:
        manifest = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
        print("Coolify dev:", promote_dev_release(
            manifest, os.environ["COOLIFY_DEV_APP_UUID"], os.environ["POS_DEV_EXPECTED_SHA"]
        ))
    except (ReleaseError, OSError, KeyError, TypeError, ValueError, IndexError) as error:
        print(str(error) if isinstance(error, ReleaseError) else "Deployment Coolify dev belum terverifikasi", file=sys.stderr)
        sys.exit(1)
