#!/usr/bin/env python3
"""Audit pinned Python dependencies with pip-audit, including packages pinned inline in Dockerfiles.

Fails on any known vulnerability that is not in ACCEPTED below. Every accepted entry names the reason it
cannot be exploited in this deployment and an expiry date; after that date it fails again until reviewed.
"""
import datetime
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REQUIREMENTS = ["services/ai-intelligence/requirements.txt", "services/ml-engine/requirements.txt", "services/historical-archive/requirements.txt"]
DOCKERFILE_PINS = ["infrastructure/Dockerfile.sentiment"]

# The sentiment worker loads one owner-provisioned FinBERT checkpoint from a read-only local directory with
# local_files_only=True, trust_remote_code=False and use_safetensors=True: no hub downloads, remote code, pickle
# checkpoints, training or saving. These advisories need one of those paths, or write access to the model files.
# Upgrading needs a check against the real weights (transformers 5 is a major release), so it is tracked as a task.
LOADER = "FinBERT loaded only from a read-only local safetensors directory with local_files_only and trust_remote_code=False"
ACCEPTED = {
    ("torch", "PYSEC-2026-139"): LOADER, ("torch", "PYSEC-2025-194"): "torch.jit.script is not used", ("torch", "PYSEC-2025-195"): "LSTM cells are not used",
    ("torch", "PYSEC-2026-2286"): "torch.load is not called; weights are safetensors", ("torch", "PYSEC-2026-1856"): "torch.load is not called; weights are safetensors",
    ("transformers", "PYSEC-2025-217"): "X-CLIP checkpoint conversion is not used", ("transformers", "PYSEC-2026-2288"): "Trainer is not used",
    ("transformers", "PYSEC-2026-2289"): LOADER + "; config.json is owner-provisioned and mounted read-only", ("transformers", "PYSEC-2026-2290"): "LightGlue is not used",
    ("transformers", "PYSEC-2026-3929"): "save_pretrained is not called", ("transformers", "PYSEC-2026-4174"): "load_custom_generate is not used",
}
ACCEPTED_UNTIL = datetime.date(2027, 3, 31)


def dockerfile_pins(path):
    text = (ROOT / path).read_text()
    return sorted(set(re.findall(r"\b([A-Za-z0-9_.-]+==[0-9][A-Za-z0-9_.+-]*)", text)))


def audit(requirements, no_deps):
    cmd = [sys.executable, "-m", "pip_audit", "-r", str(requirements), "-f", "json", "--progress-spinner", "off"] + (["--no-deps", "--disable-pip"] if no_deps else [])
    out = subprocess.run(cmd, capture_output=True, text=True)
    if out.returncode not in (0, 1):
        sys.exit(f"pip-audit failed for {requirements}:\n{out.stderr[-2000:]}")
    return [(d["name"], d["version"], v["id"], v.get("fix_versions") or []) for d in json.loads(out.stdout)["dependencies"] for v in d.get("vulns", [])]


def main():
    findings = []
    for req in REQUIREMENTS:
        findings += [(req, *f) for f in audit(ROOT / req, no_deps=False)]
    with tempfile.TemporaryDirectory() as tmp:
        for path in DOCKERFILE_PINS:
            req = Path(tmp) / "requirements.txt"
            req.write_text("\n".join(dockerfile_pins(path)) + "\n")
            findings += [(path, *f) for f in audit(req, no_deps=True)]
    expired = datetime.date.today() > ACCEPTED_UNTIL
    failing = []
    for source, name, version, vuln, fixes in sorted(set((s, n, v, i, tuple(f)) for s, n, v, i, f in findings)):
        reason = ACCEPTED.get((name.lower(), vuln))
        status = "accepted" if reason and not expired else "FAIL"
        print(f"{status:8} {source}: {name} {version} {vuln} fixed in {', '.join(fixes) or 'no release'}" + (f" ({reason})" if reason else ""))
        if status == "FAIL":
            failing.append(vuln)
    if expired:
        print(f"Accepted exceptions expired on {ACCEPTED_UNTIL}; review and upgrade.")
    print(f"{len(findings)} finding(s), {len(failing)} failing.")
    sys.exit(1 if failing else 0)


if __name__ == "__main__":
    main()
