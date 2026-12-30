import json
import subprocess
import tempfile
import os

def run_check_402_bridge(url: str) -> dict:
    """
    Executes the @agent402-dev/pay-server check via subprocess.
    Handles errors and returns a structured dictionary.
    """
    try:
        # Using the same environment isolation as the original tool
        env = {k: v for k, v in os.environ.items() if k in ("PATH", "HOME", "TEMP", "TMP")}
        proc = subprocess.run(
            ["npx", "-y", "@agent402-dev/pay-server@0.15.6", "check", url, "--json"],
            capture_output=True,
            text=True,
            timeout=60,
            cwd=tempfile.gettempdir(),
            env=env
        )
        if proc.returncode > 1:
            return {"error": f"CLI failed with code {proc.returncode}", "stderr": proc.stderr[:200]}
        return json.loads(proc.stdout)
    except Exception as e:
        return {"error": str(e)}
