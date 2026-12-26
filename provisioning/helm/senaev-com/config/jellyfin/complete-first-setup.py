"""Does the setup wizard of a new Jellyfin: creates the administrator and completes the wizard.

Until the wizard is completed, Jellyfin lets anyone create the administrator. READY_FILE is the
readiness probe of the container, so the Service sends no requests to the pod before that. The host
port does not wait for it: on a new server, the home network can reach the wizard for some seconds.
"""
import json
import os
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

JELLYFIN_URL = "http://127.0.0.1:8096"
READY_FILE = Path("/tmp/ready")
RETRY_INTERVAL_SECONDS = 5
REQUEST_TIMEOUT_SECONDS = 30
PINO_INFO = 30
PINO_WARNING = 40


def log(level: int, message: str) -> None:
    print(json.dumps({
        "level": level,
        "time": int(time.time() * 1000),
        "name": "complete-first-setup",
        "msg": message,
    }, ensure_ascii=False), flush=True)


def request_jellyfin(*, method: str, path: str, body: dict[str, str] | None) -> Any:
    request = urllib.request.Request(
        f"{JELLYFIN_URL}{path}",
        data=json.dumps(body).encode("utf-8") if body is not None else None,
        headers={"Content-Type": "application/json"},
        method=method,
    )
    with urllib.request.urlopen(request, timeout=REQUEST_TIMEOUT_SECONDS) as response:
        text = response.read()

    return json.loads(text) if text else None


def is_wizard_completed() -> bool:
    info = request_jellyfin(method="GET", path="/System/Info/Public", body=None)
    return info["StartupWizardCompleted"] is True


def set_administrator(username: str, password: str) -> None:
    # Creates the first user, which the next request renames.
    request_jellyfin(method="GET", path="/Startup/User", body=None)
    try:
        request_jellyfin(
            method="POST",
            path="/Startup/User",
            body={"Name": username, "Password": password},
        )
    except urllib.error.HTTPError as error:
        # The user already has a password: an earlier run stopped before it completed the wizard.
        if error.code != 403:
            raise


def ensure_first_setup(username: str, password: str) -> None:
    if is_wizard_completed():
        log(PINO_INFO, "✅ The setup wizard is already completed, changing nothing")
        return

    log(PINO_INFO, f"👉 New server, creating the administrator [{username}]...")
    set_administrator(username, password)
    request_jellyfin(method="POST", path="/Startup/Complete", body=None)

    if not is_wizard_completed():
        raise RuntimeError("Jellyfin still asks for the setup wizard")

    log(PINO_INFO, "✅ Completed the setup wizard")


def main() -> None:
    username = os.environ["JELLYFIN_ADMIN_USERNAME"]
    password = os.environ["JELLYFIN_ADMIN_PASSWORD"]

    while True:
        try:
            ensure_first_setup(username, password)
            break
        except Exception as error:
            log(PINO_WARNING, f"⏳ Jellyfin is not set up yet: {error}")
            time.sleep(RETRY_INTERVAL_SECONDS)

    READY_FILE.touch()
    # The container must keep running, or Kubernetes restarts it.
    while True:
        time.sleep(60 * 60)


if __name__ == "__main__":
    main()
