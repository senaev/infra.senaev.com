import logging
import runpy
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, field
from functools import wraps
from time import monotonic
from urllib.parse import urlsplit

import flaresolverr_service
from dtos import STATUS_ERROR, V1RequestBase, V1ResponseBase


LOGGER = logging.getLogger("flaresolverr.trackers")
RUTRACKER_OPERATIONS = {"/forum/login.php": "login", "/forum/tracker.php": "search"}
TRACKERS = {
    "kinozal.guru": (
        "Kinozal",
        {"/login.php": "login", "/takelogin.php": "login", "/browse.php": "search"},
    ),
    "rutracker.net": ("RuTracker", RUTRACKER_OPERATIONS),
    "rutracker.org": ("RuTracker", RUTRACKER_OPERATIONS),
    "rutracker.nl": ("RuTracker", RUTRACKER_OPERATIONS),
}
METHODS = {"request.get": "GET", "request.post": "POST"}


class PhaseTiming:
    def __init__(self) -> None:
        # Keep completed and in-flight timing together when a timeout leaves the worker active.
        self._timing: tuple[float, float | None] = (0.0, None)

    @contextmanager
    def measure(self):
        elapsed, _ = self._timing
        started = monotonic()
        self._timing = (elapsed, started)
        try:
            yield
        finally:
            self._timing = (elapsed + (monotonic() - started), None)

    def milliseconds(self) -> int:
        elapsed, started = self._timing
        if started is not None:
            elapsed += monotonic() - started
        return round(elapsed * 1000)


@dataclass
class BrowserTimings:
    browser_startup: PhaseTiming = field(default_factory=PhaseTiming)
    page_load: PhaseTiming = field(default_factory=PhaseTiming)
    challenge_wait: PhaseTiming = field(default_factory=PhaseTiming)
    browser_cleanup: PhaseTiming = field(default_factory=PhaseTiming)
    challenge_retries: int = 0


REQUEST_TIMINGS = ContextVar[BrowserTimings | None]("tracker_request_timings", default=None)


def time_phase(function, phase):
    @wraps(function)
    def with_timing(*args, **kwargs):
        timings = REQUEST_TIMINGS.get()
        if timings is None:
            return function(*args, **kwargs)
        with getattr(timings, phase).measure():
            return function(*args, **kwargs)

    return with_timing


def install_timing_hooks() -> None:
    service = flaresolverr_service
    chrome = service.utils.uc.Chrome
    func_timeout = service.func_timeout
    click_verify = service.click_verify

    def func_timeout_with_context(timeout, function, args=(), kwargs=None):
        timings = REQUEST_TIMINGS.get()
        if timings is None:
            return func_timeout(timeout, function, args, kwargs)

        # FlareSolverr's timeout runs the browser work on a separate thread.
        @wraps(function)
        def run_in_context(*function_args, **function_kwargs):
            token = REQUEST_TIMINGS.set(timings)
            try:
                return function(*function_args, **function_kwargs)
            finally:
                REQUEST_TIMINGS.reset(token)

        return func_timeout(timeout, run_in_context, args, kwargs)

    @wraps(click_verify)
    def click_verify_with_timing(*args, **kwargs):
        timings = REQUEST_TIMINGS.get()
        if timings is None:
            return click_verify(*args, **kwargs)
        timings.challenge_retries += 1
        with timings.challenge_wait.measure():
            return click_verify(*args, **kwargs)

    class TimedChallengeWait(service.WebDriverWait):
        until = time_phase(service.WebDriverWait.until, "challenge_wait")
        until_not = time_phase(service.WebDriverWait.until_not, "challenge_wait")

    service.func_timeout = func_timeout_with_context
    service.utils.get_webdriver = time_phase(service.utils.get_webdriver, "browser_startup")
    chrome.get = time_phase(chrome.get, "page_load")
    chrome.quit = time_phase(chrome.quit, "browser_cleanup")
    service.WebDriverWait = TimedChallengeWait
    service.click_verify = click_verify_with_timing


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


def log_browser_result(
    tracker: str,
    host: str,
    operation: str,
    method: str,
    result: V1ResponseBase,
    timings: BrowserTimings,
) -> None:
    solution = result.solution
    cookie_count = len(solution.cookies or []) if solution else 0
    browser_login_marker = "unavailable"
    if tracker == "RuTracker" and solution and solution.response is not None:
        browser_login_marker = (
            "present" if 'id="logged-in-username"' in solution.response else "absent"
        )

    LOGGER.info(
        "%s browser request host=%s operation=%s method=%s solver=%s "
        "elapsed_ms=%d cookies_returned=%d browser_login_marker=%s "
        "browser_startup_ms=%d page_load_ms=%d challenge_wait_ms=%d "
        "challenge_retries=%d browser_cleanup_ms=%d",
        tracker,
        host,
        operation,
        method,
        solver_outcome(result),
        result.endTimestamp - result.startTimestamp,
        cookie_count,
        browser_login_marker,
        timings.browser_startup.milliseconds(),
        timings.page_load.milliseconds(),
        timings.challenge_wait.milliseconds(),
        timings.challenge_retries,
        timings.browser_cleanup.milliseconds(),
    )


def log_tracker_requests(controller):
    @wraps(controller)
    def controller_with_logging(request: V1RequestBase) -> V1ResponseBase:
        if not isinstance(request.url, str) or not isinstance(request.cmd, str):
            return controller(request)
        try:
            url = urlsplit(request.url)
        except ValueError:
            return controller(request)

        host = url.hostname
        tracker_config = TRACKERS.get(host)
        if tracker_config is None:
            return controller(request)
        tracker, operations = tracker_config
        operation = operations.get(url.path)
        method = METHODS.get(request.cmd)
        if operation is None or method is None:
            return controller(request)

        timings = BrowserTimings()
        token = REQUEST_TIMINGS.set(timings)
        try:
            result = controller(request)
        finally:
            REQUEST_TIMINGS.reset(token)
        log_browser_result(tracker, host, operation, method, result, timings)
        return result

    return controller_with_logging


def main() -> None:
    # Emit only these diagnostics at INFO while the upstream logger uses LOG_LEVEL.
    LOGGER.setLevel(logging.INFO)
    install_timing_hooks()
    flaresolverr_service.controller_v1_endpoint = log_tracker_requests(
        flaresolverr_service.controller_v1_endpoint
    )
    runpy.run_module("flaresolverr", run_name="__main__", alter_sys=True)


if __name__ == "__main__":
    main()
