"""Checks of the installer helpers that run without Docker."""
import pathlib
import socket
import subprocess
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent


def lib(command):
    return subprocess.run(["bash", "-c", f"source scripts/installer-lib.sh; {command}"], cwd=ROOT, capture_output=True, text=True, timeout=60)


class InstallerTest(unittest.TestCase):
    def test_menu_lists_the_ten_options(self):
        text = (ROOT / "deploy.sh").read_text()
        for n, label in enumerate(["Install Trading Core Server", "Install AI Intelligence Server", "Update Existing Installation", "Run System Diagnostics",
                                   "Restart Services", "Generate Server Pairing Code", "Backup Application", "Restore Application", "View Service Logs", "Uninstall Application"], 1):
            self.assertIn(f"{n}. {label}", text)

    def test_help_needs_no_docker_and_lists_the_commands(self):
        r = subprocess.run(["bash", "deploy.sh", "help"], cwd=ROOT, capture_output=True, text=True, timeout=60)
        self.assertEqual(r.returncode, 1)
        for word in ("uninstall", "rollback", "install-docker", "setup-deploy-key", "--password-file", "--yes"):
            self.assertIn(word, r.stderr)

    def test_system_summary(self):
        r = lib("qf_system_summary")
        self.assertEqual(r.returncode, 0)
        for field in ("OS:", "Architecture:", "CPUs:", "Memory:", "Free disk here:"):
            self.assertIn(field, r.stdout)

    def test_port_conflict_is_detected(self):
        s = socket.socket()
        s.bind(("127.0.0.1", 0))
        s.listen()
        port = s.getsockname()[1]
        try:
            if subprocess.run(["bash", "-c", "command -v ss"], capture_output=True).returncode != 0:
                self.skipTest("ss not installed")
            busy = lib(f"qf_check_ports core {port}")
            self.assertEqual(busy.returncode, 1)
            self.assertIn("already in use", busy.stderr)
        finally:
            s.close()
        free = lib(f"qf_check_ports core {port}")
        self.assertEqual(free.returncode, 0)
        self.assertIn("free", free.stdout)

    def test_migration_count_from_a_commit(self):
        r = lib("qf_migrations_at HEAD")
        self.assertEqual(r.returncode, 0)
        names = (ROOT / "packages/paper-store/migrate.mjs").read_text().count(".sql'")
        self.assertEqual(int(r.stdout.strip()), names)

    def test_rollback_needs_a_journal_and_confirmation(self):
        r = lib("cd \"$(mktemp -d)\" && mkdir runtime && qf_rollback core")
        self.assertEqual(r.returncode, 1)
        self.assertIn("No update journal", r.stderr)

    def test_report_is_written_without_secrets(self):
        r = lib('set -u; cd "$(mktemp -d)" && mkdir -p runtime/core && printf "QF_REDIS_PASSWORD=supersecret\n" > runtime/core/config.env && docker(){ return 1; } && qf_report core http://127.0.0.1:4000 "Sign in" >/dev/null && cat runtime/core/install-report.txt && stat -c %a runtime/core/install-report.txt')
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("Role: core", r.stdout)
        self.assertIn("Next step: Sign in", r.stdout)
        self.assertNotIn("supersecret", r.stdout)
        self.assertTrue(r.stdout.strip().endswith("600"))

    def test_uninstall_without_installed_roles_changes_nothing(self):
        r = lib("cd \"$(mktemp -d)\" && qf_uninstall")
        self.assertEqual(r.returncode, 0)
        self.assertEqual(r.stdout, "")

    def test_data_deletion_requires_typed_confirmation(self):
        text = (ROOT / "scripts/installer-lib.sh").read_text()
        self.assertIn('Type DELETE-QUANTFLOW-$role to continue', text)
        self.assertIn('down --rmi local', text)
        self.assertNotIn("ufw", text)
        self.assertNotIn("iptables", text)


if __name__ == "__main__":
    unittest.main()
