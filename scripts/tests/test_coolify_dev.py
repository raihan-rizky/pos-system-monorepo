import importlib.util
from io import StringIO
import json
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
from urllib.error import HTTPError


DEPLOY = Path(__file__).resolve().parents[1] / "deploy"
COMMIT = "a" * 40
APP = "dev-application-123"
DEPLOYMENT = "dev-deployment-456"
ORIGIN = "https://dev.pos.example.test"
API = "https://coolify.example.test/api/v1"
SCHEMA = "d" * 64
RELEASE = {
    "repository": "raihan-rizky/pos-system-monorepo",
    "ref": "refs/heads/dev",
    "commit": COMMIT,
    "variant": "canonical",
    "image": "ghcr.io/raihan-rizky/pos-system-monorepo-dev@sha256:" + "b" * 64,
    "auth_url": ORIGIN + "/supabase",
    "build_id": "pos-dev-build",
    "schema_sha256": SCHEMA,
}
RESOURCE = {
    "uuid": APP,
    "git_repository": RELEASE["repository"],
    "git_branch": "dev",
    "build_pack": "dockercompose",
    "base_directory": "/deploy/coolify/dev",
    "docker_compose_location": "/app.compose.yaml",
    "docker_compose_domains": json.dumps({"gateway": {"domain": ORIGIN}}),
    "settings": {"is_auto_deploy_enabled": False},
}


class CoolifyPromotionTests(unittest.TestCase):
    def setUp(self):
        path = DEPLOY / "coolify_dev.py"
        self.assertTrue(path.is_file(), "Missing dev promotion client")
        sys.path.insert(0, str(DEPLOY))
        self.addCleanup(sys.path.remove, str(DEPLOY))
        spec = importlib.util.spec_from_file_location("coolify_dev", path)
        self.client = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.client)
        self.env = patch.dict(os.environ, {
            "COOLIFY_DEV_API_URL": API, "COOLIFY_DEV_API_TOKEN": "test-token",
            "POS_COOLIFY_DEV_ANON_KEY": "test-dev-anon-key",
            "POS_COOLIFY_DEV_PUBLIC_AUTH_URL": ORIGIN + "/supabase",
            "COOLIFY_DEV_PRISMA_SCHEMA_SHA256": SCHEMA,
        })
        self.env.start()
        self.addCleanup(self.env.stop)

    def test_reject_non_dev_stale_sha_and_wrong_origin(self):
        for update in (
            {"ref": "refs/heads/main"},
            {"commit": "c" * 40},
            {"repository": "unrelated/repository"},
            {"auth_url": "https://rehearsal.example.test/supabase"},
            {"auth_url": "https://app-teladan-pos-84d9ee-dev.abyte.my.id/supabase"},
            {"image": "ghcr.io/raihan-rizky/pos-system-monorepo-dev:latest"},
        ):
            with self.subTest(update=update), patch.object(self.client, "request_json") as request:
                with self.assertRaises(self.client.ReleaseError):
                    self.client.promote_dev_release({**RELEASE, **update}, APP, COMMIT)
                request.assert_not_called()

    def test_requires_a_clean_https_auth_origin_before_contacting_coolify(self):
        for url in ("", "http://dev.pos.example.test/supabase",
                    "https://dev.pos.example.test/supabase#fragment",
                    "https://dev.pos.example.test:8000/supabase"):
            with self.subTest(url=url), patch.dict(os.environ, {
                "POS_COOLIFY_DEV_PUBLIC_AUTH_URL": url,
            }), patch.object(self.client, "request_json") as request:
                with self.assertRaisesRegex(self.client.ReleaseError, "URL Auth"):
                    self.client.promote_dev_release({**RELEASE, "auth_url": url}, APP, COMMIT)
                request.assert_not_called()

    def test_poll_exact_deployment_and_report_terminal_failure(self):
        responses = [
            RESOURCE, {"deployments": []}, {}, {},
            {"deployments": [{"resource_uuid": APP, "deployment_uuid": DEPLOYMENT}]},
            {"deployment_uuid": DEPLOYMENT, "commit": COMMIT, "status": "failed"},
        ]
        with patch.object(self.client, "request_json", side_effect=responses) as request:
            with self.assertRaisesRegex(self.client.ReleaseError, "failed"):
                self.client.promote_dev_release(RELEASE, APP, COMMIT)
        self.assertEqual(request.call_args_list[2].args[:2], ("PATCH", API + f"/applications/{APP}"))
        self.assertEqual(request.call_args_list[2].kwargs["body"], {"git_commit_sha": COMMIT})
        self.assertEqual(request.call_args_list[-1].args[:2], ("GET", API + f"/deployments/{DEPLOYMENT}"))

    def test_refuses_to_queue_while_application_is_already_deploying(self):
        with patch.object(self.client, "request_json", side_effect=[
            RESOURCE, {"deployments": [{"status": "in_progress", "deployment_uuid": DEPLOYMENT}]},
        ]) as request:
            with self.assertRaisesRegex(self.client.ReleaseError, DEPLOYMENT):
                self.client.promote_dev_release(RELEASE, APP, COMMIT)
        self.assertTrue(all(call.args[0] == "GET" for call in request.call_args_list))

    def test_refuses_to_promote_when_coolify_can_deploy_automatically(self):
        resource = {**RESOURCE, "settings": {"is_auto_deploy_enabled": True}}
        with patch.object(self.client, "request_json", return_value=resource) as request:
            with self.assertRaises(self.client.ReleaseError):
                self.client.promote_dev_release(RELEASE, APP, COMMIT)
        request.assert_called_once()

    def test_refuses_unapproved_schema_before_contacting_coolify(self):
        with patch.object(self.client, "request_json") as request:
            with self.assertRaisesRegex(self.client.ReleaseError, "schema"):
                self.client.promote_dev_release({**RELEASE, "schema_sha256": "e" * 64}, APP, COMMIT)
        request.assert_not_called()

    def test_refuses_to_mutate_a_rehearsal_gateway(self):
        resource = {**RESOURCE, "docker_compose_domains": json.dumps({
            "gateway": {"domain": "https://rehearsal.pos.example.test"},
        })}
        with patch.object(self.client, "request_json", return_value=resource) as request:
            with self.assertRaises(self.client.ReleaseError):
                self.client.promote_dev_release(RELEASE, APP, COMMIT)
        request.assert_called_once()

    def test_reconciles_a_finished_release_without_queuing_again(self):
        finished = {"status": "finished", "commit": COMMIT, "deployment_uuid": DEPLOYMENT}
        evidence = {"commit": COMMIT, "build_id": RELEASE["build_id"]}
        with patch.object(self.client, "request_json", side_effect=[
            RESOURCE, {"deployments": [finished]}, evidence, {},
        ]) as request:
            self.assertEqual(self.client.promote_dev_release(RELEASE, APP, COMMIT), DEPLOYMENT)
        self.assertTrue(all(call.args[0] == "GET" for call in request.call_args_list))

    def test_recovers_an_accepted_deployment_after_a_lost_post_response(self):
        pending = {"status": "queued", "commit": COMMIT, "deployment_uuid": DEPLOYMENT}
        finished = {**pending, "status": "finished"}
        evidence = {"commit": COMMIT, "build_id": RELEASE["build_id"]}
        with patch.object(self.client, "request_json", side_effect=[
            RESOURCE, {"deployments": []}, {}, {}, self.client.ReleaseError("transport lost"),
            {"deployments": [pending]}, finished, evidence, {},
        ]) as request:
            self.assertEqual(self.client.promote_dev_release(RELEASE, APP, COMMIT), DEPLOYMENT)
        self.assertEqual(sum(call.args[0] == "POST" for call in request.call_args_list), 1)

    def test_verifies_the_public_build_and_auth_without_the_control_plane_token(self):
        responses = [
            RESOURCE, {"deployments": []}, {}, {},
            {"deployments": [{"resource_uuid": APP, "deployment_uuid": DEPLOYMENT}]},
            {"deployment_uuid": DEPLOYMENT, "commit": COMMIT, "status": "finished"},
            {"commit": COMMIT, "build_id": RELEASE["build_id"]}, {},
        ]
        with patch.object(self.client, "request_json", side_effect=responses) as request:
            self.assertEqual(self.client.promote_dev_release(RELEASE, APP, COMMIT), DEPLOYMENT)
        live, auth = request.call_args_list[-2:]
        self.assertTrue(live.args[1].startswith(ORIGIN + "/.well-known/pos-dev-release.json"))
        self.assertEqual(auth.args, ("GET", ORIGIN + "/supabase/auth/v1/health"))
        self.assertNotIn("token", live.kwargs)
        self.assertNotIn("token", auth.kwargs)

    def test_retries_https_while_coolify_switches_the_gateway(self):
        evidence = {"commit": COMMIT, "build_id": RELEASE["build_id"]}
        with patch.object(self.client, "build_opener") as opener, patch.object(self.client.time, "sleep") as pause:
            opener.return_value.open.side_effect = [
                HTTPError(ORIGIN, 503, "Service Unavailable", {}, None),
                StringIO(json.dumps({**evidence, "commit": "c" * 40})),
                StringIO(json.dumps(evidence)),
                HTTPError(ORIGIN, 502, "Bad Gateway", {}, None),
                StringIO(json.dumps(evidence)),
                StringIO("{}"),
            ]
            self.assertEqual(self.client.verify_public_release(RELEASE, RELEASE["auth_url"], "anon", DEPLOYMENT), DEPLOYMENT)
        self.assertEqual(pause.call_count, 3)

    def test_does_not_retry_after_authentication_is_rejected(self):
        evidence = {"commit": COMMIT, "build_id": RELEASE["build_id"]}
        with patch.object(self.client, "build_opener") as opener, patch.object(self.client.time, "sleep") as pause:
            opener.return_value.open.side_effect = [
                StringIO(json.dumps(evidence)), HTTPError(ORIGIN, 401, "Unauthorized", {}, None),
            ]
            with self.assertRaisesRegex(self.client.ReleaseError, "401"):
                self.client.verify_public_release(RELEASE, RELEASE["auth_url"], "anon", DEPLOYMENT)
        pause.assert_not_called()
