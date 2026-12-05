import re
import unittest
from pathlib import Path

import yaml


ROOT = Path(__file__).resolve().parents[2]
PROD = ROOT / "deploy" / "coolify" / "prod"


class CoolifyProdTopologyTests(unittest.TestCase):
    def test_bind_mounts_use_coolify_compatible_sources_and_require_existing_host_paths(self):
        for filename in ("app.compose.yaml", "supabase.compose.yaml"):
            compose = yaml.safe_load((PROD / filename).read_text(encoding="utf-8"))
            for name, service in compose["services"].items():
                for volume in service.get("volumes", []):
                    with self.subTest(compose=filename, service=name, target=volume["target"]):
                        self.assertEqual(volume["type"], "bind")
                        self.assertRegex(volume["source"], r"^\$\{[A-Z0-9_]+\}(?:/[\w.-]+)*$")
                        self.assertIs(volume.get("bind", {}).get("create_host_path"), False)

    def test_runtime_env_is_loaded_from_a_read_only_mount(self):
        compose = yaml.safe_load((PROD / "app.compose.yaml").read_text(encoding="utf-8"))
        services = compose["services"]
        path = "/run/pos-runtime.env"
        env_file_option = f"--env-file={path}"
        for name in ("web", "worker"):
            with self.subTest(service=name):
                service = services[name]
                self.assertNotIn("env_file", service)
                mount = next((volume for volume in service["volumes"] if volume["target"] == path), None)
                self.assertIsNotNone(mount)
                self.assertEqual(mount["source"], "${POS_PROD_RUNTIME_ENV_FILE}")
                self.assertIs(mount["read_only"], True)
                node_commands = [
                    line for line in service["command"][-1].splitlines()
                    if re.search(r"\bnode\b", line)
                ]
                self.assertEqual(len(node_commands), 2)
                for command in node_commands:
                    self.assertIn(env_file_option, command)
        self.assertNotIn(path, [mount["target"] for mount in services["gateway"]["volumes"]])
        runner = (PROD / "systemd/run-job.sh").read_text(encoding="utf-8")
        self.assertIn(f"node {env_file_option} scripts/deploy/check-coolify-db.cjs", runner)
        self.assertIn(f"node {env_file_option} --import tsx", runner)
        promoter = (ROOT / "scripts/deploy/coolify_prod.py").read_text(encoding="utf-8")
        self.assertIn(f"node {env_file_option} /opt/pos/runtime/scripts/deploy/check-coolify-db.cjs --report", promoter)

    def test_web_and_worker_share_the_production_image_and_private_network(self):
        compose = yaml.safe_load((PROD / "app.compose.yaml").read_text(encoding="utf-8"))
        services = compose["services"]
        self.assertEqual(services["web"]["image"], services["worker"]["image"])
        self.assertIn("POS_PROD_IMAGE", services["web"]["image"])
        self.assertEqual(services["web"]["networks"], ["prod"])
        self.assertEqual(services["worker"]["networks"], ["prod"])
        self.assertTrue(compose["networks"]["prod"]["external"])
        self.assertIn("POS_PROD_NETWORK", compose["networks"]["prod"]["name"])
        for service in services.values():
            self.assertNotIn("ports", service)
            self.assertNotIn("network_mode", service)

    def test_worker_and_gateway_start_fenced(self):
        compose = yaml.safe_load((PROD / "app.compose.yaml").read_text(encoding="utf-8"))
        worker = compose["services"]["worker"]
        self.assertEqual(
            worker["environment"]["POS_PROD_WORKER_ENABLED"],
            "${POS_PROD_WORKER_ENABLED:-false}",
        )
        self.assertIn("POS_PROD_WORKER_ENABLED", " ".join(worker["command"]))
        ingress = (PROD / "nginx.conf").read_text(encoding="utf-8")
        self.assertRegex(ingress, r"if \(!-f /run/pos-prod/open\)\s*\{\s*return 503;")

    def test_public_supabase_paths_preserve_production_policy(self):
        ingress = (PROD / "nginx.conf").read_text(encoding="utf-8")
        for path in ("auth", "rest", "storage", "realtime"):
            self.assertIn(f"location ^~ /supabase/{path}/v1/", ingress)
            self.assertIn(f"/{path}/v1/;", ingress)
        self.assertIn("client_max_body_size 50m;", ingress)
        self.assertIn("proxy_set_header Upgrade $http_upgrade;", ingress)
        for location in (
            "= /supabase/auth/v1/admin",
            "^~ /supabase/auth/v1/admin/",
            "= /api/wa/webhook",
            "^~ /supabase/",
        ):
            self.assertRegex(
                ingress, rf"location {re.escape(location)}\s*\{{\s*return 404;"
            )


    def test_database_and_storage_use_production_directories_with_jobs_fenced(self):
        compose = yaml.safe_load((PROD / "supabase.compose.yaml").read_text(encoding="utf-8"))
        services = compose["services"]
        self.assertTrue(compose["networks"]["prod"]["external"])
        self.assertIn("POS_PROD_NETWORK", compose["networks"]["prod"]["name"])
        self.assertEqual(services["db"]["image"], "supabase/postgres:17.6.1.136")
        command = services["db"]["command"]
        self.assertEqual(command[0], "postgres")
        self.assertEqual(len(command[1:]) % 2, 0)
        for setting in command[2::2]:
            self.assertIn("=", setting)
        self.assertIn(
            "cron.launch_active_jobs=${POS_PROD_DB_CRON_ACTIVE:-off}",
            services["db"]["command"],
        )
        for name in ("db", "auth", "rest", "storage", "realtime", "api-gw"):
            self.assertEqual(list(services[name]["networks"]), ["prod"])
            self.assertNotIn("ports", services[name])
        self.assertTrue(any("POS_PROD_PGDATA" in volume["source"] for volume in services["db"]["volumes"]))
        self.assertTrue(
            any("POS_PROD_STORAGE_DIR" in volume["source"] for volume in services["storage"]["volumes"])
        )
        for name in ("db", "storage", "imgproxy"):
            for volume in services[name]["volumes"]:
                self.assertEqual(volume["type"], "bind")
                self.assertFalse(volume["bind"]["create_host_path"])
        self.assertEqual(services["storage"]["environment"]["FILE_SIZE_LIMIT"], "52428800")
        self.assertEqual(services["auth"]["environment"]["GOTRUE_DISABLE_SIGNUP"], "true")



    def test_production_timers_retain_wall_clock_and_approval_fence(self):
        calendars = {
            "giro": "*-*-* 00:05:00 Asia/Jakarta",
            "month-close": "*-*-* 00:05:00 Asia/Jakarta",
            "financial-monthly": "*-*-* 00:25:00 Asia/Jakarta",
            "financial-retry": "*-*-* *:*:00",
            "financial-weekly": "Mon *-*-* 07:00:00 Asia/Jakarta",
        }
        systemd = PROD / "systemd"
        for name, calendar in calendars.items():
            timer = (systemd / f"pos-coolify-prod-{name}.timer").read_text(encoding="utf-8")
            self.assertIn(f"OnCalendar={calendar}\n", timer)
            self.assertIn(f"Unit=pos-coolify-prod-job@{name}.service\n", timer)
        service = (systemd / "pos-coolify-prod-job@.service").read_text(encoding="utf-8")
        self.assertIn("ConditionPathExists=/srv/pos-coolify-prod/live/ingress/open", service)
        self.assertIn("StateDirectory=pos-coolify-prod-jobs", service)
        runner = (systemd / "run-job.sh").read_text(encoding="utf-8")
        self.assertIn("com.docker.compose.project=", runner)
        self.assertIn("check-coolify-db.cjs", runner)
        self.assertIn("flock", runner)

    def test_data_preparation_defaults_to_database_only(self):
        compose = yaml.safe_load((PROD / "supabase.compose.yaml").read_text(encoding="utf-8"))
        for name, service in compose["services"].items():
            if name == "db":
                self.assertNotIn("profiles", service)
            else:
                self.assertEqual(service["profiles"], ["active"])

    def test_web_readiness_is_independent_of_gateway_maintenance_health(self):
        compose = yaml.safe_load((PROD / "app.compose.yaml").read_text(encoding="utf-8"))
        self.assertIn("127.0.0.1:8080/health", " ".join(compose["services"]["gateway"]["healthcheck"]["test"]))
        self.assertIn("127.0.0.1:3000/login", " ".join(compose["services"]["web"]["healthcheck"]["test"]))
        self.assertNotIn("depends_on", compose["services"]["gateway"])

if __name__ == "__main__":
    unittest.main()
