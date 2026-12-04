#!/usr/bin/env python3
"""Run periodically from the production Compose directory (one service named app)."""
import fcntl
import json
import os
import re
import subprocess
import time
from pathlib import Path

channel = Path(os.environ["UPDATE_HOST_DIR"])
image = os.environ["UPDATE_IMAGE"]
if not re.fullmatch(r"ghcr\.io/[a-z0-9._-]+/[a-z0-9._-]+", image):
    raise ValueError("Expected a GHCR repository")
lock = (channel / "lock").open("a")
try:
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
except BlockingIOError:
    raise SystemExit(0)

def run(*args):
    return subprocess.check_output(args, text=True, timeout=600).strip()

def publish(status, **fields):
    tmp = channel / "status.tmp"
    tmp.write_text(json.dumps(dict(status=status, **fields)))
    tmp.chmod(0o644)
    tmp.replace(channel / "status.json")

def healthy(container):
    return run("docker", "inspect", "-f", "{{.State.Health.Status}}", container) == "healthy"

def activate(ref):
    os.environ["APP_IMAGE"] = ref
    run("docker", "compose", "up", "-d", "--no-deps", "app")
    container = run("docker", "compose", "ps", "-q", "app")
    for _ in range(45):
        if healthy(container):
            return
        time.sleep(4)
    raise RuntimeError("Readiness check failed")

request = channel / "inbox/request.json"
pin = Path("production-image.env")
os.environ["APP_IMAGE"] = pin.read_text().strip().removeprefix("APP_IMAGE=")
try:
    manifest = run("docker", "buildx", "imagetools", "inspect", image + ":tested", "--format", "{{json .Manifest}}")
    digest = json.loads(manifest)["digest"]
    if not re.fullmatch(r"sha256:[a-f0-9]{64}", digest):
        raise ValueError("Invalid registry digest")
    ref = image + "@" + digest
    if request.exists():
        # Never follow a path supplied by the app into host files.
        fd = os.open(request, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd) as stream:
            intent = json.loads(stream.read(4096))
        if intent.get("digest") == digest and ref != os.environ["APP_IMAGE"]:
            publish("updating", digest=digest)
            previous = os.environ["APP_IMAGE"]
            run("docker", "pull", ref)
            try:
                activate(ref)
                tmp = pin.with_suffix(".tmp")
                tmp.write_text("APP_IMAGE=" + ref + "\n")
                tmp.replace(pin)
            except Exception:
                activate(previous)
                raise
            print("Installed", digest, "requested by", repr(intent.get("actor")), flush=True)
        request.unlink(missing_ok=True)
    current = os.environ["APP_IMAGE"] == ref
    publish("current" if current else "available", digest=digest)
except Exception:
    request.unlink(missing_ok=True)
    publish("failed")
    raise
