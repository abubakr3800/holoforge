"""
DWG -> DXF endpoint for the Railway cad-analyzer service (the Flask app that already ships ODA File Converter).

Drop this file next to app.py and add two lines there:

    from convert_endpoint import bp as convert_bp
    app.register_blueprint(convert_bp)

Request:   POST /api/convert/dwg-to-dxf      Authorization: Bearer <CONVERT_API_KEY>      body = the raw .dwg bytes
Answer:    200 + the DXF text (text/plain)   or   JSON {"status": "error", "message": ...} with 400/401/413/500/503/504

Environment (Railway variables):
    CONVERT_API_KEY   required. A long random string. Without it the endpoint answers 503 (it never runs open).
    ODA_BIN           path to ODAFileConverter. Default: found on PATH or in /usr/bin/ODAFileConverter, /opt/ODAFileConverter.
    ODA_USE_XVFB      "1" (default) wraps ODA in `xvfb-run -a` (the Qt build needs a display); "0" to run it directly.
    CONVERT_MAX_MB    largest DWG accepted, default 30.
    CONVERT_TIMEOUT   seconds ODA may run, default 120.
"""
from __future__ import annotations

import hmac
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

from flask import Blueprint, Response, jsonify, request

bp = Blueprint("convert", __name__)

# Versions ODA can read start with AC10xx (R13 .. 2018). AC1.50 / AC2.x are the very old formats it also reads; a DWG sniffed any other way is refused.
_MAGIC = b"AC1"


def _fail(status: int, message: str):
    r = jsonify({"status": "error", "message": message})
    r.status_code = status
    return r


def _oda_command() -> list[str] | None:
    exe = os.environ.get("ODA_BIN") or shutil.which("ODAFileConverter")
    if not exe:
        for p in ("/usr/bin/ODAFileConverter", "/opt/ODAFileConverter/ODAFileConverter", "/usr/local/bin/ODAFileConverter"):
            if os.path.exists(p):
                exe = p
                break
    if not exe:
        return None
    if os.environ.get("ODA_USE_XVFB", "1") != "0":
        xvfb = shutil.which("xvfb-run")
        if xvfb:
            return [xvfb, "-a", exe]
    return [exe]


def _authorised() -> bool:
    key = os.environ.get("CONVERT_API_KEY", "")
    sent = request.headers.get("Authorization", "")
    if not sent.startswith("Bearer "):
        return False
    return len(key) >= 16 and hmac.compare_digest(sent[7:].encode(), key.encode())


@bp.post("/api/convert/dwg-to-dxf")
def dwg_to_dxf():
    if len(os.environ.get("CONVERT_API_KEY", "")) < 16:
        return _fail(503, "The converter is not configured (CONVERT_API_KEY is missing or too short).")
    if not _authorised():
        return _fail(401, "Unauthorised.")

    limit = int(float(os.environ.get("CONVERT_MAX_MB", "30")) * 1024 * 1024)
    if (request.content_length or 0) > limit:
        return _fail(413, f"The DWG is larger than {limit // 1024 // 1024} MB.")
    body = request.get_data(cache=False)
    if len(body) > limit:
        return _fail(413, f"The DWG is larger than {limit // 1024 // 1024} MB.")
    if not body.startswith(_MAGIC):
        return _fail(400, "Not a DWG file.")

    cmd = _oda_command()
    if not cmd:
        return _fail(503, "ODA File Converter was not found on this server (set ODA_BIN).")

    # Every request gets its own folder, removed afterwards: nothing of the customer's drawing stays on the disk.
    with tempfile.TemporaryDirectory(prefix="hf-dwg-") as tmp:
        src, out = Path(tmp, "in"), Path(tmp, "out")
        src.mkdir()
        out.mkdir()
        (src / "a.dwg").write_bytes(body)
        try:
            # args: input folder, output folder, output version, output type, recurse, audit, filter
            subprocess.run(cmd + [str(src), str(out), "ACAD2018", "DXF", "0", "1", "*.DWG"],
                           capture_output=True, timeout=float(os.environ.get("CONVERT_TIMEOUT", "120")), check=False)
        except subprocess.TimeoutExpired:
            return _fail(504, "The conversion took too long.")
        except OSError as e:
            return _fail(500, f"Could not start the converter: {e.strerror or e}")
        dxf = out / "a.dxf"
        if not dxf.exists() or dxf.stat().st_size == 0:
            return _fail(500, "The converter could not read this DWG.")
        return Response(dxf.read_bytes(), mimetype="text/plain", headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})
