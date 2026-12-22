"""Launch an isolated Electron shell around the current packaged application archive."""
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import time
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent.parent


def assert_no_shell_errors(*profiles):
    for profile in profiles:
        log = profile / "test-shell-errors.log"
        if log.exists():
            raise AssertionError(f"Electron reported an error dialog: {log.read_text(encoding='utf-8')}")


def start_electron(playwright, profile, *, task_sync=False, customer_sync=False):
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]
    env = {**os.environ, "BUSINESSOS_TEST_PROFILE": str(profile), "BUSINESSOS_TEST_CDP_PORT": str(port),
           "BUSINESSOS_TEST_PACKAGED_ASAR": str(ROOT / "dist-desktop/win-unpacked/resources/app.asar"),
           "BUSINESSOS_TEST_ARCHIVE": str(profile / "sync-test-backup.bos"),
           "BUSINESSOS_EXPERIMENTAL_TASK_SYNC": "1" if task_sync else "0",
           "BUSINESSOS_EXPERIMENTAL_CUSTOMER_SYNC": "1" if customer_sync else "0"}
    process = subprocess.Popen([str(ROOT / "node_modules/electron/dist/electron.exe"), str(ROOT / "tests/desktop-ui-harness.cjs")], cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    try:
        deadline = time.monotonic() + 30
        while True:
            if process.poll() is not None:
                raise RuntimeError(f"Isolated Electron shell exited ({process.returncode}): {process.stderr.read().decode(errors='replace')}")
            if time.monotonic() >= deadline:
                raise RuntimeError("Isolated Electron shell did not start")
            try:
                targets = json.loads(urlopen(f"http://127.0.0.1:{port}/json/list", timeout=1).read())
                if any(item.get("type") == "page" and item.get("url", "").startswith("http://127.0.0.1:") for item in targets):
                    break
            except Exception:
                pass
            time.sleep(0.2)
        browser = playwright.chromium.connect_over_cdp(f"http://127.0.0.1:{port}")
        while time.monotonic() < deadline:
            for context in browser.contexts:
                for page in context.pages:
                    try:
                        page.wait_for_url(re.compile(r"^http://127\.0\.0\.1:\d+"), timeout=1000)
                        return process, browser, page
                    except Exception:
                        pass
            if process.poll() is not None:
                raise RuntimeError("Isolated Electron shell exited before the workspace opened")
            time.sleep(0.2)
        targets = urlopen(f"http://127.0.0.1:{port}/json/list", timeout=2).read().decode(errors="replace")
        observed = [[page.url for page in context.pages] for context in browser.contexts]
        raise RuntimeError(f"Isolated Electron workspace did not open; pages={observed}; targets={targets}")
    except Exception:
        if process.poll() is None:
            process.terminate()
            process.wait(timeout=15)
        raise
