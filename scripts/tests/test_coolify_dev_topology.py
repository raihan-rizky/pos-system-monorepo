import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
import unittest
from urllib.error import HTTPError, URLError
from urllib.request import urlopen
from uuid import uuid4


ROOT = Path(__file__).resolve().parents[2]
CONFIG = ROOT / "deploy" / "coolify" / "dev"


@unittest.skipUnless(shutil.which("docker"), "Docker Compose is required")
class CoolifyDevTopologyTests(unittest.TestCase):
    def compose(self, filename):
        path = CONFIG / filename
        self.assertTrue(path.is_file(), f"Missing dev Compose definition {filename}")
        output = subprocess.run(
            ["docker", "compose", "-f", str(path), "config", "--no-interpolate",
             "--no-env-resolution", "--format", "json"],
            cwd=ROOT, capture_output=True, text=True, check=True,
        )
        return json.loads(output.stdout)

    def test_only_gateway_is_a_public_ingress(self):
        stack = self.compose("app.compose.yaml")
        services = stack["services"]
        self.assertEqual(set(services), {"gateway", "web", "worker"})
        self.assertEqual(services["web"]["image"], services["worker"]["image"])
        self.assertEqual(services["worker"]["environment"]["POS_DEV_WORKER_ENABLED"],
                         "${POS_DEV_WORKER_ENABLED:-false}")
        for service in services.values():
            self.assertNotIn("ports", service)
        self.assertTrue(stack["networks"]["dev"]["external"])

    def test_data_uses_external_mounts_and_starts_with_cron_paused(self):
        stack = self.compose("supabase.compose.yaml")
        services = stack["services"]
        self.assertEqual(set(services), {"api-gw", "auth", "db", "imgproxy", "realtime", "rest", "storage"})
        self.assertEqual(services["db"]["image"], "supabase/postgres:17.6.1.136")
        self.assertIn("cron.launch_active_jobs=${POS_DEV_DB_CRON_ENABLED:-off}", services["db"]["command"])
        self.assertIn("/var/lib/postgresql/data", {mount["target"] for mount in services["db"]["volumes"]})
        mounts = {mount["target"]: mount for mount in services["storage"]["volumes"]}
        self.assertEqual(mounts["/var/lib/storage"]["source"],
                         next(mount["source"] for mount in services["imgproxy"]["volumes"]
                              if mount["target"] == "/var/lib/storage"))
        for service in services.values():
            self.assertNotIn("ports", service)
        self.assertTrue(stack["networks"]["dev"]["external"])

    def test_app_database_urls_are_bound_to_the_private_dev_service(self):
        services = self.compose("app.compose.yaml")["services"]
        for name in ("web", "worker"):
            for key in ("DATABASE_URL", "DIRECT_URL"):
                with self.subTest(service=name, variable=key):
                    self.assertIn("@db:5432/postgres", services[name]["environment"][key])

    def test_web_keeps_9router_on_a_separate_network(self):
        stack = self.compose("app.compose.yaml")
        services = stack["services"]
        self.assertTrue(stack["networks"].get("assistant", {}).get("external"))
        self.assertEqual(set(services["web"]["networks"]), {"dev", "assistant"})
        for name in ("gateway", "worker"):
            self.assertEqual(set(services[name]["networks"]), {"dev"})
        for variable in ("AI_ASSISTANT_PROVIDER", "NINEROUTER_BASE_URL", "NINEROUTER_API_KEY", "NINEROUTER_MODEL"):
            with self.subTest(variable=variable):
                self.assertIn(variable, services["web"]["environment"])
                self.assertNotIn(variable, services["worker"]["environment"])

    def test_web_and_enabled_worker_require_the_verified_dev_database(self):
        services = self.compose("app.compose.yaml")["services"]
        for name in ("web", "worker"):
            service = services[name]
            with self.subTest(service=name):
                for setting in ("POS_DEV_DATABASE_SYSTEM_ID", "POS_DEV_DATABASE_FINGERPRINT"):
                    self.assertTrue(service["environment"].get(setting, "").startswith("${" + setting + ":?"))
                command = " ".join(service["command"])
                self.assertLess(command.index("check-coolify-db.cjs"), command.index("exec node"))

    def test_coolify_mount_names_use_supported_defaults_that_require_provisioning(self):
        gateway = self.compose("app.compose.yaml")["services"]["gateway"]
        state = next(mount for mount in gateway["volumes"] if mount["target"] == "/run/pos-dev")
        self.assertTrue(state["source"].replace("\\", "/").endswith(
            "${POS_DEV_GATEWAY_STATE_DIR:-/srv/pos-coolify-dev/unconfigured}"
        ))
        self.assertFalse(state["bind"]["create_host_path"])
        volumes = self.compose("supabase.compose.yaml")["volumes"]
        for name, variable in (
            ("postgres-data", "POS_DEV_PGDATA_VOLUME"),
            ("postgres-config", "POS_DEV_PGCONFIG_VOLUME"),
            ("storage-files", "POS_DEV_STORAGE_VOLUME"),
        ):
            self.assertEqual(volumes[name]["name"], "${" + variable + ":-pos-coolify-dev-unconfigured-" + name + "}")
            self.assertTrue(volumes[name]["external"])

    @unittest.skipUnless(os.environ.get("POS_COOLIFY_GATEWAY_TEST") == "1",
                         "Gateway smoke requires local Docker images")
    def test_gateway_fences_writes_and_preserves_public_route_policy(self):
        suffix = uuid4().hex[:12]
        network = f"pos-dev-qa-{suffix}"
        upstream = f"{network}-upstream"
        gateway = f"{network}-gateway"

        def docker(*args):
            return subprocess.check_output(["docker", *args], text=True).strip()

        server = """
const http = require('node:http');
for (const port of [3000, 8000]) {
    http.createServer((req, res) => res.end(JSON.stringify({
        port, path: req.url, protocol: req.headers['x-forwarded-proto']
    }))).listen(port, '0.0.0.0');
}
"""
        docker("network", "create", network)
        try:
            docker("run", "-d", "--name", upstream, "--network", network,
                   "--network-alias", "web", "--network-alias", "api-gw",
                   "node:22-bookworm-slim", "node", "-e", server)
            with tempfile.TemporaryDirectory() as state:
                Path(state).chmod(0o755)
                docker("run", "-d", "--name", gateway, "--network", network,
                       "-p", "127.0.0.1::80",
                       "--mount", f"type=bind,source={CONFIG / 'nginx.conf'},target=/etc/nginx/conf.d/default.conf,readonly",
                       "--mount", f"type=bind,source={state},target=/run/pos-dev,readonly",
                       "nginx:1.30.8-alpine")
                address = "http://" + docker("port", gateway, "80/tcp")

                def request(path):
                    try:
                        with urlopen(address + path, timeout=2) as response:
                            return response.status, response.read()
                    except HTTPError as error:
                        with error:
                            return error.code, b""

                for _ in range(20):
                    try:
                        if request("/")[0] == 503:
                            break
                    except URLError:
                        time.sleep(0.25)
                self.assertEqual(request("/")[0], 503)
                self.assertEqual(request("/supabase/auth/v1/health")[0], 503)
                Path(state, "open").touch()
                for route, path, port in (
                    ("/", "/", 3000),
                    ("/supabase/auth/v1/health", "/auth/v1/health", 8000),
                    ("/supabase/rest/v1/pos_users?select=id", "/rest/v1/pos_users?select=id", 8000),
                    ("/supabase/rest/v1/pos_role_permissions", "/rest/v1/pos_role_permissions", 8000),
                ):
                    with self.subTest(route=route):
                        status, payload = request(route)
                        self.assertEqual(status, 200)
                        self.assertEqual(json.loads(payload), {"port": port, "path": path, "protocol": "https"})
                for route in ("/supabase/auth/v1/admin/", "/supabase/storage/v1/status",
                              "/supabase/realtime/v1/websocket"):
                    self.assertEqual(request(route)[0], 404)
        finally:
            subprocess.run(["docker", "rm", "-f", gateway, upstream], capture_output=True)
            subprocess.run(["docker", "network", "rm", network], capture_output=True)
