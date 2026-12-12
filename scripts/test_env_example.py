"""Keep .env.example in step with the settings the deployment actually reads."""
import pathlib
import re
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
EXAMPLE = (ROOT / ".env.example").read_text()
DOCUMENTED = dict(re.findall(r"^(QF_[A-Z0-9_]+)=(.*)$", EXAMPLE, re.M))
SECRETS = {
    "QF_PASSWORD_HASH", "QF_DB_ROOT_PASSWORD", "QF_DB_PASSWORD", "QF_DB_RUNTIME_PASSWORD",
    "QF_REDIS_PASSWORD", "QF_AI_ENCRYPTION_KEY", "QF_BROKER_ENCRYPTION_KEY",
    "QF_TOTP_SECRET", "QF_TELEGRAM_TOKEN", "QF_TELEGRAM_CHAT_ID",
}
AUTOMATIC = {"QF_BUILD_COMMIT"}


def compose_settings(name):
    return set(re.findall(r"\$\{(QF_[A-Z0-9_]+)", (ROOT / name).read_text())) - AUTOMATIC


class EnvExampleTest(unittest.TestCase):
    def test_every_compose_setting_is_documented(self):
        for name in ("docker-compose.core.yml", "docker-compose.ai.yml"):
            missing = compose_settings(name) - DOCUMENTED.keys()
            self.assertFalse(missing, f"{name} reads settings missing from .env.example: {sorted(missing)}")

    def test_every_installer_setting_is_documented(self):
        deploy = (ROOT / "deploy.sh").read_text()
        written = set(re.findall(r"\b(QF_[A-Z0-9_]+)=%s", deploy))
        for line in re.findall(r"for key in ([A-Z0-9_ ]+); do", deploy):
            written |= set(line.split())
        self.assertTrue({"QF_ORIGIN", "QF_AI_MODELS", "QF_BROKER_ENCRYPTION_KEY"} <= written)
        missing = written - DOCUMENTED.keys()
        self.assertFalse(missing, f"deploy.sh writes settings missing from .env.example: {sorted(missing)}")

    def test_no_documented_setting_is_unused(self):
        used = compose_settings("docker-compose.core.yml") | compose_settings("docker-compose.ai.yml")
        self.assertFalse(DOCUMENTED.keys() - used, "documented settings that nothing reads")

    def test_secrets_are_left_empty(self):
        for key in SECRETS:
            self.assertIn(key, DOCUMENTED)
            self.assertEqual(DOCUMENTED[key].strip(), "", f"{key} must not carry a value in .env.example")


if __name__ == "__main__":
    unittest.main()
