import importlib.util
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

import yaml


ROOT = Path(__file__).resolve().parents[2]


def load_workflow(name):
    source = ROOT / ".github" / "workflows" / name
    return yaml.load(source.read_text(encoding="utf-8"), Loader=yaml.BaseLoader)


class CoolifyProdReleaseTests(unittest.TestCase):
    def test_production_pipeline_uses_verified_main_artifacts(self):
        workflow = load_workflow("coolify-prod.yml")
        self.assertEqual(workflow["on"]["workflow_run"]["branches"], ["main"])
        image = workflow["jobs"]["image"]
        for gate in (
            "head_branch == 'main'",
            "head_repository.full_name == github.repository",
            "conclusion == 'success'",
            "path == '.github/workflows/ci.yml'",
        ):
            self.assertIn(gate, image["if"])
        self.assertEqual(image["permissions"]["packages"], "write")

    def test_promotion_needs_a_serial_production_only_gate(self):
        promote = load_workflow("coolify-prod.yml")["jobs"]["promote"]
        self.assertIn("COOLIFY_PROD_PROMOTION_ENABLED == 'true'", promote["if"])
        self.assertIn("POS_DISABLE_LEGACY_PROD == 'true'", promote["if"])
        self.assertEqual(promote["needs"], ["image"])
        self.assertEqual(promote["environment"], "pos-coolify-prod")
        self.assertEqual(promote["concurrency"]["queue"], "max")
        self.assertNotIn("packages", promote["permissions"])

    def test_legacy_fence_preserves_the_dev_dispatcher(self):
        condition = load_workflow("deploy.yml")["jobs"]["deploy"]["if"]
        self.assertIn("POS_DISABLE_LEGACY_PROD != 'true'", condition)
        self.assertIn("inputs.target == 'dev'", condition)
        self.assertIn("github.event.workflow_run.head_branch == 'dev'", condition)


    def test_retry_reuses_the_verified_release_manifest(self):
        jobs = load_workflow("coolify-prod.yml")["jobs"]
        upload = next(step["with"] for step in jobs["image"]["steps"] if step.get("uses") == "actions/upload-artifact@v4")
        download = next(step["with"] for step in jobs["promote"]["steps"] if step.get("uses") == "actions/download-artifact@v4")
        self.assertEqual(upload["name"], download["name"])
        self.assertNotIn("github.run_attempt", download["name"])
        self.assertEqual(upload["overwrite"], "true")


    def test_database_probe_uses_existing_coolify_task_without_extra_token(self):
        promote = load_workflow("coolify-prod.yml")["jobs"]["promote"]
        config = next(step["env"] for step in promote["steps"] if "env" in step)
        self.assertIn("COOLIFY_PROD_DATABASE_PROBE_TASK_UUID", config)
        self.assertNotIn("COOLIFY_PROD_DATABASE_PROBE_TOKEN", config)
        guard = ROOT / "deploy" / "coolify" / "prod" / "check-coolify-db.cjs"
        self.assertIn("--report", guard.read_text(encoding="utf-8"))


    def test_database_probe_rejects_stale_and_mismatched_evidence(self):
        path = ROOT / "scripts" / "deploy"
        with patch.object(sys, "path", [str(path), *sys.path]):
            spec = importlib.util.spec_from_file_location("coolify_prod", path / "coolify_prod.py")
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
        task = "test-task-uuid"
        settings = {
            "COOLIFY_PROD_DATABASE_PROBE_TASK_UUID": task,
            "POS_PROD_DATABASE_SYSTEM_ID": "1234567890123456789",
            "POS_PROD_DATABASE_FINGERPRINT": "a" * 64,
        }
        correct = {
            "endpoint": "db:5432/postgres",
            "system_id": settings["POS_PROD_DATABASE_SYSTEM_ID"],
            "fingerprint": settings["POS_PROD_DATABASE_FINGERPRINT"],
        }
        tasks = [{
            "uuid": task,
            "enabled": False,
            "command": module.DATABASE_PROBE_COMMAND,
            "container": "worker",
        }]
        old = {"uuid": "old-execution", "status": "success", "message": json.dumps(correct)}
        invalid = {"uuid": "new-execution", "status": "success",
                   "message": json.dumps({**correct, "fingerprint": "b" * 64})}
        for execution, passes in ((invalid, False), ({**invalid, "message": old["message"]}, True)):
            with (patch.dict(module.os.environ, settings),
                  patch.object(module, "request_json", side_effect=[tasks, [old], {"message": "queued"}, [old, execution]]) as request):
                if passes:
                    module.verify_database_gate("https://coolify.example/api/v1", "prod-app-id", "fake-token")
                else:
                    with self.assertRaisesRegex(module.ReleaseError, "tidak cocok"):
                        module.verify_database_gate("https://coolify.example/api/v1", "prod-app-id", "fake-token")
                self.assertEqual([item.args[0] for item in request.call_args_list], ["GET", "GET", "POST", "GET"])


    def test_production_proof_uses_unique_release_id_and_rechecks_main(self):
        release = (ROOT / "scripts" / "deploy" / "coolify_prod.py").read_text(encoding="utf-8")
        publication = (ROOT / ".github" / "workflows" / "coolify-prod.yml").read_text(encoding="utf-8")
        self.assertIn("release_id", publication)
        self.assertIn('verify_main_head(expected_sha)\n        request_json("PATCH"', release)
        self.assertIn('verify_main_head(expected_sha)\n        try:\n            queued =', release)
        self.assertIn('running_worker == release_evidence(release)', release)


    def test_rebuilt_digest_has_different_runtime_evidence_and_stale_main_is_rejected(self):
        path = ROOT / "scripts" / "deploy"
        with patch.object(sys, "path", [str(path), *sys.path]):
            spec = importlib.util.spec_from_file_location("coolify_prod", path / "coolify_prod.py")
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
        first = {"commit": "a" * 40, "build_id": "same-release-build", "release_id": "1234-1",
                 "image": "sha256:" + "1" * 64}
        second = {**first, "release_id": "1234-2", "image": "sha256:" + "2" * 64}
        self.assertNotEqual(module.release_evidence(first), module.release_evidence(second))
        with patch.object(module.subprocess, "run") as github:
            github.return_value.stdout = first["commit"] + "\n"
            module.verify_main_head(first["commit"])
            github.return_value.stdout = "b" * 40 + "\n"
            with self.assertRaisesRegex(module.ReleaseError, "Main berubah"):
                module.verify_main_head(first["commit"])


if __name__ == "__main__":
    unittest.main()
