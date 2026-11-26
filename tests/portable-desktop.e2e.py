"""Exercise the real portable BusinessOS executable with an isolated Windows profile."""

import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import time
from urllib.request import urlopen

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parent.parent
VERSION = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
PORTABLE = ROOT / "dist-desktop" / f"BusinessOS Portable {VERSION}.exe"


def unused_port():
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        return listener.getsockname()[1]


def launch(playwright, profile):
    port = unused_port()
    roaming = profile / "AppData" / "Roaming"
    local = profile / "AppData" / "Local"
    roaming.mkdir(parents=True, exist_ok=True)
    local.mkdir(parents=True, exist_ok=True)
    env = {
        **os.environ,
        "APPDATA": str(roaming),
        "LOCALAPPDATA": str(local),
        "USERPROFILE": str(profile),
        "BUSINESSOS_EXPERIMENTAL_CUSTOMER_SYNC": "0",
        "BUSINESSOS_EXPERIMENTAL_TASK_SYNC": "0",
    }
    process = subprocess.Popen(
        [str(PORTABLE), f"--user-data-dir={profile}", f"--remote-debugging-port={port}", "--no-first-run"],
        cwd=ROOT,
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    try:
        deadline = time.monotonic() + 60
        while True:
            try:
                targets = json.loads(urlopen(f"http://127.0.0.1:{port}/json/list", timeout=1).read())
                if any(item.get("type") == "page" and item.get("url", "").startswith("http://127.0.0.1:") for item in targets):
                    break
            except Exception:
                pass
            if time.monotonic() >= deadline:
                raise RuntimeError(f"Portable BusinessOS did not open; launcher exit code: {process.poll()}")
            time.sleep(0.25)
        browser = playwright.chromium.connect_over_cdp(f"http://127.0.0.1:{port}", timeout=10000)
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline:
            pages = [page for context in browser.contexts for page in context.pages]
            if pages:
                return process, browser, pages[0]
            time.sleep(0.2)
        raise RuntimeError("Portable BusinessOS opened without a testable window")
    except Exception:
        if process.poll() is None:
            process.terminate()
            process.wait(timeout=15)
        raise


def stop(process, browser, page):
    page.close()
    deadline = time.monotonic() + 20
    while process.poll() is None and time.monotonic() < deadline:
        time.sleep(0.2)
    if process.poll() is None:
        process.terminate()
        process.wait(timeout=15)
        raise RuntimeError("Portable BusinessOS did not exit after its window closed")
    if process.returncode != 0:
        raise RuntimeError(f"Portable BusinessOS exited with code {process.returncode}")
    browser.close()


if not PORTABLE.is_file():
    raise RuntimeError("Build the portable desktop artifact with npm run build:desktop")

profile = Path(tempfile.mkdtemp(prefix="businessos-portable-e2e-"))
try:
    with sync_playwright() as playwright:
        process, browser, page = launch(playwright, profile)
        page.get_by_label("Your name").fill("Portable Test Owner")
        page.get_by_label("Email address").fill("portable@example.test")
        page.get_by_label("Password", exact=True).fill("Portable-test-password-2026")
        page.get_by_role("button", name="Create workspace").click()
        page.get_by_role("link", name="Tasks", exact=True).click()
        page.get_by_label("Task title").fill("Portable task survives restart")
        page.get_by_role("button", name="Add task").click()
        page.get_by_role("heading", name="Portable task survives restart").wait_for()
        assert (profile / "data" / "auth.json").is_file(), "portable app must keep its workspace in the isolated user profile"
        stop(process, browser, page)

        process, browser, page = launch(playwright, profile)
        page.get_by_label("Email address").fill("portable@example.test")
        page.get_by_label("Password", exact=True).fill("Portable-test-password-2026")
        page.get_by_role("button", name="Sign in", exact=True).click()
        page.get_by_role("link", name="Tasks", exact=True).click()
        page.get_by_role("heading", name="Portable task survives restart").wait_for()
        stop(process, browser, page)
    print("portable desktop e2e passed: first run, local workspace, restart and sign-in persistence")
finally:
    shutil.rmtree(profile, ignore_errors=True)
