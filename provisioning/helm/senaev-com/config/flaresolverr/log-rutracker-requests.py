import logging
import runpy
from urllib.parse import urlsplit

import flaresolverr_service
from dtos import STATUS_ERROR, V1RequestBase, V1ResponseBase


LOGGER = logging.getLogger("flaresolverr.rutracker")
TRACKER_HOSTS = {"rutracker.net", "rutracker.org", "rutracker.nl"}
OPERATIONS = {"/forum/login.php": "login", "/forum/tracker.php": "search"}
METHODS = {"request.get": "GET", "request.post": "POST"}


def solver_outcome(result: V1ResponseBase) -> str:
    if result.message == "Challenge solved!":
        return "challenge_solved"
    if result.message == "Challenge not detected!":
        return "no_challenge"
    if result.status != STATUS_ERROR:
        return "unknown"

    detail = (result.message or "").removeprefix("Error: Error solving the challenge. ")
    if detail.startswith("Timeout after "):
        return "timeout"
    if detail.startswith("Cloudflare has blocked this request."):
        return "blocked"
    return "error"


def log_browser_result(request: V1RequestBase, result: V1ResponseBase) -> None:
    if not isinstance(request.url, str) or not isinstance(request.cmd, str):
        return
    try:
        url = urlsplit(request.url)
    except ValueError:
        return

    operation = OPERATIONS.get(url.path)
    method = METHODS.get(request.cmd)
    if url.hostname not in TRACKER_HOSTS or operation is None or method is None:
        return

    solution = result.solution
    cookie_count = len(solution.cookies or []) if solution else 0
    browser_login_marker = "unavailable"
    if solution and solution.response is not None:
        browser_login_marker = (
            "present" if 'id="logged-in-username"' in solution.response else "absent"
        )

    LOGGER.info(
        "RuTracker browser request host=%s operation=%s method=%s solver=%s "
        "elapsed_ms=%d cookies_returned=%d browser_login_marker=%s",
        url.hostname,
        operation,
        method,
        solver_outcome(result),
        result.endTimestamp - result.startTimestamp,
        cookie_count,
        browser_login_marker,
    )


def main() -> None:
    controller = flaresolverr_service.controller_v1_endpoint

    def controller_with_logging(request: V1RequestBase) -> V1ResponseBase:
        result = controller(request)
        log_browser_result(request, result)
        return result

    # Emit only these diagnostics at INFO while the upstream logger uses LOG_LEVEL.
    LOGGER.setLevel(logging.INFO)
    flaresolverr_service.controller_v1_endpoint = controller_with_logging
    runpy.run_module("flaresolverr", run_name="__main__", alter_sys=True)


if __name__ == "__main__":
    main()
