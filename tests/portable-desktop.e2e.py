"""Exercise the real portable BusinessOS executable with an isolated Windows profile."""

import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import re
import time
from urllib.request import urlopen

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parent.parent
VERSION = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
PORTABLE = ROOT / "dist-desktop" / f"BusinessOS Portable {VERSION}.exe"
TEST_TEMP = ROOT / ".tmp" / "portable-tests"


def unused_port():
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        return listener.getsockname()[1]


def launch(playwright, profile):
    port = unused_port()
    roaming = profile / "AppData" / "Roaming"
    local = profile / "AppData" / "Local"
    process_temp = profile / "Temp"
    roaming.mkdir(parents=True, exist_ok=True)
    local.mkdir(parents=True, exist_ok=True)
    process_temp.mkdir(parents=True, exist_ok=True)
    env = {
        **os.environ,
        "APPDATA": str(roaming),
        "LOCALAPPDATA": str(local),
        "USERPROFILE": str(profile),
        "TEMP": str(process_temp),
        "TMP": str(process_temp),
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

TEST_TEMP.mkdir(parents=True, exist_ok=True)
profile = Path(tempfile.mkdtemp(prefix="businessos-portable-e2e-", dir=TEST_TEMP))
process = None
try:
    with sync_playwright() as playwright:
        process, browser, page = launch(playwright, profile)
        page.get_by_label("Your name").fill("Portable Test Owner")
        page.get_by_label("Email address").fill("portable@example.test")
        page.get_by_label("Password", exact=True).fill("Portable-test-password-2026")
        page.get_by_role("button", name="Create workspace").click()
        page.get_by_role("link", name="Business Profile", exact=True).click()
        page.get_by_label("Business name", exact=True).fill("Portable Test Business")
        page.get_by_label("Industry", exact=True).fill("Professional services")
        page.get_by_label("Country", exact=True).fill("India")
        page.get_by_label("Business time zone").fill("Asia/Kolkata")
        page.get_by_label("Business currency").fill("INR")
        page.get_by_role("button", name="Save profile").click()
        page.get_by_text("Profile saved").wait_for()
        page.get_by_role("link", name="Tasks", exact=True).click()
        page.get_by_label("Task title").fill("Portable task survives restart")
        page.get_by_role("button", name="Add task").click()
        page.get_by_role("heading", name="Portable task survives restart").wait_for()
        page.get_by_role("link", name="Marketplace", exact=True).click()
        page.locator(".market-card", has_text="Customer Relationship Manager").get_by_role("button", name="Add to my business").click()
        page.locator(".market-card", has_text="Draft Quotations").get_by_role("button", name="Add to my business").click()
        page.get_by_role("link", name="Customer Relationship Manager", exact=True).click()
        page.get_by_role("button", name="Leads", exact=True).click()
        page.get_by_label("Business name").fill("Portable Prospect")
        page.get_by_label("Source link (HTTPS)").fill("https://example.test/portable-prospect")
        page.get_by_label("Date you checked the source").fill("2026-11-26")
        page.get_by_label("What did you observe?").fill("Needs local business support")
        page.get_by_role("button", name="Save prospect").click()
        prospect = page.locator("article", has=page.get_by_role("heading", name="Research prospect: Portable Prospect"))
        prospect.wait_for()
        prospect.get_by_role("link", name="Create a quote for this lead").click()
        # Like an owner, start typing once the form shows the lead's customer.
        customer = page.locator("form label", has_text=re.compile(r"^Customer")).locator("select")
        deadline = time.time() + 30
        while not customer.input_value():
            if time.time() > deadline:
                raise TimeoutError("The quote form never selected the lead's customer")
            page.wait_for_timeout(100)
        page.get_by_label("Title", exact=True).fill("Portable Quote")
        page.get_by_label("Currency code (for example, USD)").fill("INR")
        page.get_by_label("Description 1").fill("Business support package")
        page.get_by_label("Quantity 1").fill("1")
        page.get_by_label("Unit price 1").fill("2500")
        page.get_by_role("button", name="Save", exact=True).click()
        try:
            page.locator("article", has=page.get_by_role("heading", name="Portable Quote")).wait_for()
        except Exception:
            # CI-only failure so far: print what the page shows so the cause is in the log.
            print("Quote diagnostic URL:", page.url, flush=True)
            print("Quote diagnostic alerts:", page.locator("[role=alert]").all_inner_texts(), flush=True)
            print("Quote diagnostic headings:", page.get_by_role("heading").all_inner_texts()[:20], flush=True)
            print("Quote diagnostic form:", page.evaluate("""() => [...document.querySelectorAll('form')].map((form) => ({ valid: form.checkValidity(), invalid: [...form.elements].filter((el) => el.willValidate && !el.checkValidity()).map((el) => `${el.closest('label')?.innerText?.split('\\n')[0] ?? el.name}: ${el.validationMessage} [${el.value}]`) }))"""), flush=True)
            print("Quote diagnostic text:", page.locator("main").inner_text()[:1500].replace("\n", " | "), flush=True)
            raise
        assert (profile / "data" / "auth.json").is_file(), "portable app must keep its workspace in the isolated user profile"
        stop(process, browser, page)

        process, browser, page = launch(playwright, profile)
        page.get_by_label("Email address").fill("portable@example.test")
        page.get_by_label("Password", exact=True).fill("Portable-test-password-2026")
        page.get_by_role("button", name="Sign in", exact=True).click()
        page.get_by_role("link", name="Tasks", exact=True).click()
        page.get_by_role("heading", name="Portable task survives restart").wait_for()
        page.get_by_role("link", name="Customer Relationship Manager", exact=True).click()
        page.get_by_role("button", name="Leads", exact=True).click()
        page.get_by_role("heading", name="Research prospect: Portable Prospect").wait_for()
        page.get_by_role("link", name="Draft Quotations", exact=True).click()
        page.get_by_role("heading", name="Portable Quote").wait_for()
        stop(process, browser, page)
    print("portable desktop e2e passed: onboarding, task, prospect, quote, restart and sign-in persistence")
finally:
    if process is not None and process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=15)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=15)
    shutil.rmtree(profile, ignore_errors=True)
