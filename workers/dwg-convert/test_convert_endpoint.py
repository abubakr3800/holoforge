"""Runs without ODA: a tiny shell script stands in for the converter. `python -m pytest workers/dwg-convert` (needs flask, pytest)."""
import os
import stat
import sys

import pytest
from flask import Flask

sys.path.insert(0, os.path.dirname(__file__))
from convert_endpoint import bp  # noqa: E402

KEY = "k" * 32
DWG = b"AC1032" + b"\0" * 100


@pytest.fixture()
def client(tmp_path, monkeypatch):
    fake = tmp_path / "ODAFileConverter"
    # Same arguments as ODA: in-dir out-dir version type recurse audit filter. Writes a.dxf unless the input says "FAIL".
    fake.write_text('#!/bin/sh\nif grep -q FAIL "$1/a.dwg"; then exit 1; fi\nprintf "0\\nSECTION\\n2\\nENTITIES\\n0\\nENDSEC\\n0\\nEOF\\n" > "$2/a.dxf"\n')
    fake.chmod(fake.stat().st_mode | stat.S_IEXEC)
    monkeypatch.setenv("ODA_BIN", str(fake))
    monkeypatch.setenv("ODA_USE_XVFB", "0")
    monkeypatch.setenv("CONVERT_API_KEY", KEY)
    app = Flask(__name__)
    app.register_blueprint(bp)
    return app.test_client()


def post(c, body=DWG, key=KEY):
    h = {"Authorization": f"Bearer {key}"} if key is not None else {}
    return c.post("/api/convert/dwg-to-dxf", data=body, headers=h, content_type="application/octet-stream")


def test_converts(client):
    r = post(client)
    assert r.status_code == 200 and b"ENTITIES" in r.data and r.mimetype == "text/plain"


def test_needs_the_key(client):
    assert post(client, key=None).status_code == 401
    assert post(client, key="x" * 32).status_code == 401
    assert post(client, key=KEY[:-1]).status_code == 401


def test_closed_without_a_configured_key(client, monkeypatch):
    monkeypatch.delenv("CONVERT_API_KEY")
    assert post(client).status_code == 503
    monkeypatch.setenv("CONVERT_API_KEY", "short")
    assert post(client, key="short").status_code == 503


def test_refuses_what_is_not_a_dwg(client):
    assert post(client, body=b"<?php echo 1;").status_code == 400
    assert post(client, body=b"").status_code == 400


def test_size_limit(client, monkeypatch):
    monkeypatch.setenv("CONVERT_MAX_MB", "0.0001")
    assert post(client, body=DWG + b"\0" * 5000).status_code == 413


def test_converter_failure_is_a_clean_error(client):
    r = post(client, body=DWG + b"FAIL")
    assert r.status_code == 500 and r.json["status"] == "error"


def test_missing_converter(client, monkeypatch):
    monkeypatch.setenv("ODA_BIN", "/nonexistent/ODA")
    assert post(client).status_code == 500


def test_timeout(client, monkeypatch, tmp_path):
    slow = tmp_path / "slow"
    slow.write_text("#!/bin/sh\nsleep 5\n")
    slow.chmod(slow.stat().st_mode | stat.S_IEXEC)
    monkeypatch.setenv("ODA_BIN", str(slow))
    monkeypatch.setenv("CONVERT_TIMEOUT", "0.3")
    assert post(client).status_code == 504
