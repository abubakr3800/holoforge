"""Blender converter service (Railway). `gunicorn app:app` is started by the Dockerfile."""
import os
import shutil

from flask import Flask, jsonify

from convert_endpoint import bp

app = Flask(__name__)
app.register_blueprint(bp)


@app.get("/health")
def health():
    # No key needed and nothing secret in it: Railway can use it as the health check.
    exe = os.environ.get("BLENDER_BIN") or shutil.which("blender")
    return jsonify({"status": "ok", "blender": bool(exe and os.path.exists(exe)), "configured": len(os.environ.get("CONVERT_API_KEY", "")) >= 16})
