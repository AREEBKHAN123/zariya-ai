"""Deploy the web app to AWS Amplify Hosting (manual deployment, no Git connection).

    python scripts/deploy_web.py                # builds frontend/ (React SPA) and deploys frontend/dist
    python scripts/deploy_web.py --legacy       # deploys the old single-file web/ instead
    python scripts/deploy_web.py --app <id>     # app id; default: `terraform output`, else the Amplify app named *zariya*/*unseen*

The SPA calls /api on the same origin (Amplify proxies /api/<*> to API Gateway), and Amplify's
"/<*> -> /index.html (404-200)" rule serves client-side routes such as /whatsapp or /team.
Uploads the zip to the presigned URL Amplify returns and waits for the deployment to finish."""
from __future__ import annotations

import io
import json
import subprocess
import sys
import time
import urllib.request
import zipfile
from pathlib import Path

import boto3

ROOT = Path(__file__).resolve().parents[1]
TF = ROOT / "infra" / "terraform" / "envs" / "hackathon"


def tf_out(name: str) -> str:
    return subprocess.run(["terraform", "output", "-raw", name], cwd=TF, capture_output=True, text=True, check=True, shell=sys.platform == "win32").stdout.strip()


def find_app(amp) -> str:
    try:
        return tf_out("amplify_app_id")
    except Exception:  # terraform not installed on this machine: find the app by name
        apps = [a for a in amp.list_apps(maxResults=50)["apps"] if any(k in a["name"].lower() for k in ("zariya", "unseen"))]
        if len(apps) != 1:
            sys.exit(f"pass --app <id>: found {[a['name'] for a in apps]}")
        return apps[0]["appId"]


def build_spa() -> Path:
    fe = ROOT / "frontend"
    npm = "npm.cmd" if sys.platform == "win32" else "npm"
    if not (fe / "node_modules").exists():
        subprocess.run([npm, "ci"], cwd=fe, check=True)
    subprocess.run([npm, "run", "build"], cwd=fe, check=True)
    return fe / "dist"


def build_zip(src: Path, legacy: bool) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(src.rglob("*")):
            if f.is_file() and f.name != "config.js" and "__pycache__" not in f.parts:
                z.write(f, f.relative_to(src).as_posix())
        if legacy:
            z.writestr("config.js", 'window.ZARIYA_CONFIG={"api":"","stage":"aws-amplify"};')
    return buf.getvalue()


def main() -> None:
    args = sys.argv[1:]
    legacy = "--legacy" in args
    amp = boto3.client("amplify", region_name="us-east-1")
    app_id = args[args.index("--app") + 1] if "--app" in args else find_app(amp)
    data = build_zip(ROOT / "web" if legacy else build_spa(), legacy)
    dep = amp.create_deployment(appId=app_id, branchName="main")
    req = urllib.request.Request(dep["zipUploadUrl"], data=data, method="PUT", headers={"content-type": "application/zip"})
    urllib.request.urlopen(req, timeout=120).read()
    amp.start_deployment(appId=app_id, branchName="main", jobId=dep["jobId"])
    job = {"status": "UNKNOWN"}
    for _ in range(60):
        try:
            job = amp.get_job(appId=app_id, branchName="main", jobId=dep["jobId"])["job"]["summary"]
        except Exception as e:  # network blips while polling must not abort a deployment that is running
            print("poll retry:", type(e).__name__, file=sys.stderr); time.sleep(5); continue
        if job["status"] in ("SUCCEED", "FAILED", "CANCELLED"):
            break
        time.sleep(5)
    print(json.dumps({"app": app_id, "job": dep["jobId"], "status": job["status"], "bytes": len(data)}))
    if job["status"] != "SUCCEED":
        sys.exit(1)


if __name__ == "__main__":
    main()
