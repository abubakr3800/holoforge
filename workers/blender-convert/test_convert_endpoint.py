"""Runs without Blender: a tiny shell script stands in for it. `python -m pytest workers/blender-convert` (needs flask, pytest)."""
import base64
import json
import os
import stat
import sys

import pytest
from flask import Flask

sys.path.insert(0, os.path.dirname(__file__))
import convert_endpoint  # noqa: E402
from convert_endpoint import bp  # noqa: E402

KEY = "k" * 32
GLB = b"glTF" + b"\0" * 100


@pytest.fixture()
def client(tmp_path, monkeypatch):
    fake = tmp_path / "blender"
    # Same arguments as the real call: -b --factory-startup --python script -- in.glb out.fbx --lights x. Looks at the input for FAIL / MISMATCH.
    fake.write_text('#!/bin/sh\nwhile [ "$1" != "--" ]; do shift; done; shift\nsrc=$1; out=$2; echo "lights=$4" >&2\n'
                    'if grep -q FAIL "$src"; then echo boom >&2; exit 1; fi\n'
                    'if grep -q MISMATCH "$src"; then echo \'HF_REPORT {"problems":["fixtures 3 -> 2"]}\'; exit 3; fi\n'
                    'printf "Kaydara FBX Binary  " > "$out"\necho \'HF_REPORT {"problems":[]}\'\n')
    fake.chmod(fake.stat().st_mode | stat.S_IEXEC)
    monkeypatch.setenv("BLENDER_BIN", str(fake))
    monkeypatch.setenv("CONVERT_API_KEY", KEY)
    app = Flask(__name__)
    app.register_blueprint(bp)
    return app.test_client()


def post(c, body=GLB, key=KEY, query=""):
    h = {"Authorization": f"Bearer {key}"} if key is not None else {}
    return c.post("/api/convert/glb-to-fbx" + query, data=body, headers=h, content_type="application/octet-stream")


def test_converts_and_reports(client):
    r = post(client)
    assert r.status_code == 200 and r.data.startswith(b"Kaydara FBX Binary") and r.mimetype == "application/octet-stream"
    assert json.loads(base64.b64decode(r.headers["X-HF-Report"])) == {"problems": []}


def test_lights_option_validated(client):
    assert post(client, query="?lights=keep").status_code == 200
    assert post(client, query="?lights=all").status_code == 400


def test_needs_the_key(client):
    assert post(client, key=None).status_code == 401
    assert post(client, key="x" * 32).status_code == 401
    assert post(client, key=KEY[:-1]).status_code == 401


def test_closed_without_a_configured_key(client, monkeypatch):
    monkeypatch.delenv("CONVERT_API_KEY")
    assert post(client).status_code == 503
    monkeypatch.setenv("CONVERT_API_KEY", "short")
    assert post(client, key="short").status_code == 503


def test_refuses_what_is_not_a_glb(client):
    assert post(client, body=b"<?php echo 1;").status_code == 400
    assert post(client, body=b"").status_code == 400


def test_size_limit(client, monkeypatch):
    monkeypatch.setenv("CONVERT_MAX_MB", "0.0001")
    assert post(client, body=GLB + b"\0" * 5000).status_code == 413


def test_blender_failure_is_a_clean_error(client):
    r = post(client, body=GLB + b"FAIL")
    assert r.status_code == 500 and r.json["status"] == "error" and "boom" in r.json["detail"]


def test_round_trip_mismatch_is_422_with_the_report(client):
    r = post(client, body=GLB + b"MISMATCH")
    assert r.status_code == 422 and r.json["report"]["problems"] == ["fixtures 3 -> 2"]


def test_missing_blender(client, monkeypatch):
    monkeypatch.setenv("BLENDER_BIN", "/nonexistent/blender")
    assert post(client).status_code == 500


def test_timeout(client, monkeypatch, tmp_path):
    slow = tmp_path / "slow"
    slow.write_text("#!/bin/sh\nsleep 5\n")
    slow.chmod(slow.stat().st_mode | stat.S_IEXEC)
    monkeypatch.setenv("BLENDER_BIN", str(slow))
    monkeypatch.setenv("CONVERT_TIMEOUT", "0.3")
    assert post(client).status_code == 504


def test_busy_while_another_conversion_runs(client, monkeypatch):
    monkeypatch.setattr(convert_endpoint._LOCK, "acquire", lambda timeout=None: False)
    assert post(client).status_code == 503
