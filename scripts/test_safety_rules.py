"""Static checks for the safety rules in AGENTS.md. They read the repository's source and compose files only,
so they run anywhere and fail the pull request that breaks a rule."""
import re
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = (".mjs", ".py", ".jsx", ".js", ".sh")


def tracked(*suffixes):
    out = subprocess.run(["git", "ls-files"], cwd=ROOT, capture_output=True, text=True, check=True).stdout.split("\n")
    return [ROOT / f for f in out if f and f.endswith(suffixes or SOURCE)]


def is_test(path):
    n = path.name
    return ".test." in n or n.startswith("test_") or n.endswith(".integration.mjs") or n.endswith(".spec.mjs") or "/tests/" in str(path)


def lines(path):
    return path.read_text(encoding="utf8", errors="replace").split("\n")


class OrderPaths(unittest.TestCase):
    ORDER_PATH = re.compile(r"/(v[0-9]/)?(order|orders)/(place|modify|cancel|regular)|placeOrder|place_order|orders/regular", re.I)

    def test_broker_order_endpoints_exist_only_in_the_sandbox_adapter(self):
        found = {}
        for p in tracked():
            if is_test(p) or p.relative_to(ROOT).parts[0] == "docs":
                continue
            for i, line in enumerate(lines(p), 1):
                if self.ORDER_PATH.search(line):
                    found.setdefault(str(p.relative_to(ROOT)), []).append(i)
        self.assertEqual(sorted(found), ["packages/broker-adapters/sandbox.mjs"], found)

    def test_the_sandbox_adapter_talks_only_to_the_sandbox_host(self):
        text = (ROOT / "packages/broker-adapters/sandbox.mjs").read_text(encoding="utf8")
        hosts = set(re.findall(r"https://[a-z0-9.-]+", text))
        self.assertEqual(hosts, {"https://api-sandbox.upstox.com"})

    def test_only_the_sandbox_service_imports_the_sandbox_adapter(self):
        importers = [str(p.relative_to(ROOT)) for p in tracked(".mjs", ".jsx") if not is_test(p) and "sandbox.mjs'" in p.read_text(encoding="utf8", errors="replace") and "import" in p.read_text(encoding="utf8", errors="replace")]
        self.assertEqual(sorted(importers), ["apps/api/app.mjs"])

    def test_live_trading_stays_locked(self):
        text = (ROOT / "packages/live/readiness.mjs").read_text(encoding="utf8")
        self.assertIn("mode: 'LOCKED'", text)
        self.assertIn("liveExecution: false", text)


class ExecutionFlags(unittest.TestCase):
    def test_no_source_enables_execution_or_live_eligibility(self):
        bad = []
        for p in tracked():
            if is_test(p):
                continue
            for i, line in enumerate(lines(p), 1):
                if re.search(r"(executionAllowed|eligibleForLive|liveExecution)\s*[:=]\s*(true|True)\b", line):
                    bad.append(f"{p.relative_to(ROOT)}:{i}")
        self.assertEqual(bad, [])


class AiServerBoundary(unittest.TestCase):
    # Read-only valuation and the pure strategy validators; nothing that reaches a broker or an order.
    ALLOWED = {"../paper-store/valuation.mjs", "../strategy-engine/index.mjs"}

    def test_ai_client_modules_import_no_broker_or_order_code(self):
        bad = []
        for folder in ("packages/ai-client", "packages/ai-conversations"):
            for p in (ROOT / folder).glob("*.mjs"):
                if is_test(p):
                    continue
                for spec in re.findall(r"from\s+'([^']+)'", p.read_text(encoding="utf8")):
                    if spec.startswith("node:") or spec.startswith("./") or spec in self.ALLOWED:
                        continue
                    bad.append(f"{p.name}: {spec}")
        self.assertEqual(bad, [])

    def test_gateway_paths_contain_no_order_or_broker_routes(self):
        text = (ROOT / "packages/ai-client/index.mjs").read_text(encoding="utf8")
        paths = re.findall(r"'(/v1/[a-z/-]+)'", text)
        self.assertGreater(len(paths), 20)
        self.assertEqual([x for x in paths if re.search(r"order|broker|trade|position|fund|credential", x)], [])

    def test_ai_server_code_holds_no_broker_credentials(self):
        bad = []
        for p in (ROOT / "services").rglob("*.py"):
            if is_test(p):
                continue
            for i, line in enumerate(lines(p), 1):
                if re.search(r"access_token|api_secret|QF_BROKER|upstox\.com", line, re.I):
                    bad.append(f"{p.relative_to(ROOT)}:{i}")
        self.assertEqual(bad, [])


class Exposure(unittest.TestCase):
    def services(self, name):
        text = (ROOT / name).read_text(encoding="utf8")
        block = re.search(r"^services:\n(.*?)(?=^\S|\Z)", text, re.S | re.M).group(1)
        parts = re.split(r"^  (?=[a-z][a-z0-9-]*:\s*$)", block, flags=re.M)
        return {re.match(r"([a-z0-9-]+):", s).group(1): s for s in parts if s.strip()}

    def test_every_published_port_is_bound_to_loopback(self):
        published = []
        for name in ("docker-compose.core.yml", "docker-compose.ai.yml"):
            for service, body in self.services(name).items():
                m = re.search(r"^    ports:\n((?:      - .*\n?)+)", body, re.M)
                for entry in re.findall(r"- \"?([^\"\n]+)\"?", m.group(1)) if m else []:
                    published.append((name, service, entry))
        self.assertGreaterEqual(len(published), 2)
        self.assertEqual([p for p in published if not p[2].startswith("127.0.0.1:")], [])

    def test_data_stores_and_the_model_service_publish_nothing(self):
        found = []
        for name in ("docker-compose.core.yml", "docker-compose.ai.yml"):
            for service, body in self.services(name).items():
                if service in ("mysql", "redis") and re.search(r"^    ports:", body, re.M):
                    found.append((name, service))
                if re.search(r"network_mode:\s*host", body):
                    found.append((name, service, "host network"))
                if "11434" in "".join(re.findall(r"^      - .*$", body.split("environment:")[0] if "ports:" in body else "", re.M)) or re.search(r"^      - .*11434", body, re.M):
                    found.append((name, service, "model port published"))
        self.assertEqual(found, [])

    def test_the_model_service_listens_on_loopback_and_only_the_gateway_port_is_published(self):
        ai = self.services("docker-compose.ai.yml")
        # The gateway shares the model container's network, so the model container publishes the gateway's port 8000.
        self.assertIn("127.0.0.1:11434", ai["ollama"])
        self.assertRegex(ai["ollama"], r'- "127\.0\.0\.1:\$\{QF_AI_PORT:-8000\}:8000"')
        self.assertIn("network_mode: \"service:ollama\"", ai["gateway"])
        self.assertNotIn("ports:", ai["gateway"])

    def test_runtime_images_do_not_run_as_root(self):
        for f in ("infrastructure/Dockerfile.core", "infrastructure/Dockerfile.research", "infrastructure/Dockerfile.sentiment", "services/ai-intelligence/Dockerfile"):
            text = (ROOT / f).read_text(encoding="utf8")
            users = re.findall(r"^USER\s+(\S+)", text, re.M)
            self.assertTrue(users and users[-1] not in ("root", "0"), f)


class SecretsStayOut(unittest.TestCase):
    def test_no_secret_or_state_files_are_tracked(self):
        names = [str(p.relative_to(ROOT)) for p in tracked("")]
        bad = [n for n in names if re.search(r"(^|/)(config\.env|\.env)$|\.(pem|key|p12|pfx|db|sqlite|duckdb|gguf|safetensors|pkl)$|^runtime/", n)]
        self.assertEqual(bad, [])

    def test_ignore_file_covers_runtime_and_keys(self):
        text = (ROOT / ".gitignore").read_text(encoding="utf8").split("\n")
        for pattern in ("runtime/", "*.pem", "*.key"):
            self.assertIn(pattern, text)

    def test_no_literal_credentials_in_source(self):
        pattern = re.compile(r"(AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----|xox[abp]-[0-9A-Za-z-]{10,}|ghp_[0-9A-Za-z]{30,}|sk-[A-Za-z0-9]{32,}|[0-9]{8,10}:[A-Za-z0-9_-]{35})")
        bad = []
        for p in tracked("") + []:
            if p.suffix in (".png", ".jpg", ".ico", ".woff2", ".lock", ".json") and p.name != "package.json":
                continue
            try:
                text = p.read_text(encoding="utf8")
            except (UnicodeDecodeError, OSError):
                continue
            if pattern.search(text) and not is_test(p):
                bad.append(str(p.relative_to(ROOT)))
        self.assertEqual(bad, [])


if __name__ == "__main__":
    unittest.main()
