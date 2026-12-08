"""
GLB -> FBX endpoint: runs Blender headless with blender_glb_to_fbx.py (same folder).

Request:   POST /api/convert/glb-to-fbx[?lights=none|keep]     Authorization: Bearer <CONVERT_API_KEY>     body = the raw .glb bytes
Answer:    200 + the FBX (application/octet-stream) and the script's report, base64 JSON, in the X-HF-Report header
           or JSON {"status": "error", "message": ...} with 400/401/413/422/500/503/504

Environment (Railway variables):
    CONVERT_API_KEY   required, 16+ characters (a long random string). Without it the endpoint answers 503 (it never runs open).
    BLENDER_BIN       path to blender. Default: `blender` on the PATH, then /opt/blender/blender.
    CONVERT_MAX_MB    largest GLB accepted, default 100.
    CONVERT_TIMEOUT   seconds Blender may run, default 180.

One conversion at a time: Blender is heavy, so a second request while one runs gets 503 "busy" (the client can try again).
"""
from __future__ import annotations

import base64
import hmac
import json
import os
import shutil
import subprocess
import tempfile
import threading
from pathlib import Path

from flask import Blueprint, Response, jsonify, request

bp = Blueprint("blender_convert", __name__)

_MAGIC = b"glTF"  # every binary glTF starts with it
_SCRIPT = Path(__file__).with_name("blender_glb_to_fbx.py")
_LOCK = threading.Semaphore(1)


def _fail(status: int, message: str, **extra):
    r = jsonify({"status": "error", "message": message, **extra})
    r.status_code = status
    return r


def _blender() -> str | None:
    exe = os.environ.get("BLENDER_BIN") or shutil.which("blender")
    if not exe and os.path.exists("/opt/blender/blender"):
        exe = "/opt/blender/blender"
    return exe


def _authorised() -> bool:
    key = os.environ.get("CONVERT_API_KEY", "")
    sent = request.headers.get("Authorization", "")
    return sent.startswith("Bearer ") and len(key) >= 16 and hmac.compare_digest(sent[7:].encode(), key.encode())


def _report_line(stdout: bytes) -> str | None:
    for line in stdout.decode("utf-8", "replace").splitlines():
        if line.startswith("HF_REPORT "):
            return line[10:]
    return None


@bp.post("/api/convert/glb-to-fbx")
def glb_to_fbx():
    if len(os.environ.get("CONVERT_API_KEY", "")) < 16:
        return _fail(503, "The converter is not configured (CONVERT_API_KEY is missing or too short).")
    if not _authorised():
        return _fail(401, "Unauthorised.")

    lights = request.args.get("lights", "none")
    if lights not in ("none", "keep"):
        return _fail(400, "lights must be none or keep.")
    limit = int(float(os.environ.get("CONVERT_MAX_MB", "100")) * 1024 * 1024)
    if (request.content_length or 0) > limit:
        return _fail(413, f"The GLB is larger than {limit // 1024 // 1024} MB.")
    body = request.get_data(cache=False)
    if len(body) > limit:
        return _fail(413, f"The GLB is larger than {limit // 1024 // 1024} MB.")
    if not body.startswith(_MAGIC):
        return _fail(400, "Not a GLB file.")

    exe = _blender()
    if not exe:
        return _fail(503, "Blender was not found on this server (set BLENDER_BIN).")
    if not _LOCK.acquire(timeout=2):
        return _fail(503, "The converter is busy with another file. Try again in a moment.")
    try:
        # Every request gets its own folder, removed afterwards: nothing of the customer's model stays on the disk.
        with tempfile.TemporaryDirectory(prefix="hf-fbx-") as tmp:
            src, out = Path(tmp, "in.glb"), Path(tmp, "out.fbx")
            src.write_bytes(body)
            try:
                p = subprocess.run([exe, "-b", "--factory-startup", "--python", str(_SCRIPT), "--", str(src), str(out), "--lights", lights],
                                   capture_output=True, timeout=float(os.environ.get("CONVERT_TIMEOUT", "180")), check=False)
            except subprocess.TimeoutExpired:
                return _fail(504, "The conversion took too long.")
            except OSError as e:
                return _fail(500, f"Could not start Blender: {e.strerror or e}")
            report = _report_line(p.stdout)
            if p.returncode == 3:  # the script re-imported its own FBX and it does not match the GLB
                return _fail(422, "The FBX did not match the model after a round trip.", report=json.loads(report) if report else None)
            if p.returncode != 0 or not out.exists() or out.stat().st_size == 0:
                return _fail(500, "Blender could not convert this GLB.", detail=p.stderr.decode("utf-8", "replace")[-300:])
            headers = {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}
            if report:
                headers["X-HF-Report"] = base64.b64encode(report.encode()).decode()
            return Response(out.read_bytes(), mimetype="application/octet-stream", headers=headers)
    finally:
        _LOCK.release()
