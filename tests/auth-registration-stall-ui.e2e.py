"""Interrupted registration remains recoverable when the status check stalls."""
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
STALL_REGISTRATION = "--stall-registration" in sys.argv
STALL_INITIAL = "--stall-initial" in sys.argv
with tempfile.TemporaryDirectory(prefix="bos-auth-stall-") as root:
    env = {**os.environ, "BUSINESSOS_DATA_ROOT": root, "HOST": "127.0.0.1", "PORT": "0", "BUSINESSOS_STORAGE": "json"}
    if "--packaged" in sys.argv:
        subprocess.run(["node", "scripts/verify-desktop-package.mjs"], cwd=ROOT, check=True, stdout=subprocess.DEVNULL)
        env["ELECTRON_RUN_AS_NODE"] = "1"
        command = [str(ROOT / "dist-desktop/win-unpacked/BusinessOS.exe"), str(ROOT / "dist-desktop/win-unpacked/resources/app.asar/apps/server.mjs")]
    else:
        command = ["node", "apps/server.mjs"]
    process = subprocess.Popen(command, cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    try:
        origin = re.search(r"http://127\.0\.0\.1:\d+", process.stdout.readline()).group()
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path=os.environ.get("BUSINESSOS_TEST_CHROME", r"C:\Program Files\Google\Chrome\Application\chrome.exe"), headless=True)
            page = browser.new_page()
            if STALL_INITIAL:
                page.add_init_script("""(() => {
                  const normal = window.fetch; let first = true;
                  window.fetch = (url, options = {}) => {
                    if (first && url === '/api/auth/status') {
                      first = false;
                      window.__initialStatusStalled = true;
                      return new Promise((resolve, reject) => options.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), {once:true}));
                    }
                    return normal(url, options);
                  };
                })();""")
            page.goto(origin)
            if STALL_INITIAL:
                page.wait_for_function("window.__initialStatusStalled === true")
                page.get_by_role("alert").get_by_text("The workspace could not be reached.").wait_for(timeout=20000)
                page.get_by_role("button", name="Try again").click()
            page.get_by_label("Your name").fill("Owner")
            page.get_by_label("Email address").fill("stall@example.test")
            page.get_by_label("Password", exact=True).fill("Synthetic-password-123")
            page.evaluate("""(stallRegistration) => {
              window.__normalFetch = window.fetch;
              const stall = (signal) => new Promise((resolve, reject) => signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), {once:true}));
              window.fetch = (url, options = {}) => {
                if (stallRegistration && url === '/api/auth/register') return window.__normalFetch(url, options).then(() => stall(options.signal));
                if (!stallRegistration && url === '/api/auth/status') return stall(options.signal);
                return window.__normalFetch(url, options);
              };
            }""", STALL_REGISTRATION)
            def lose_response(route):
                assert route.fetch().status == 201
                route.fulfill(status=503, content_type="application/json", body='{"error":"Synthetic interruption"}')
            if not STALL_REGISTRATION:
                page.route("**/api/auth/register", lose_response, times=1)
            with page.expect_response("**/api/auth/register", timeout=30000):
                page.get_by_role("button", name="Create workspace").click()
            page.get_by_role("alert").get_by_text("We could not confirm whether the workspace was created", exact=False).wait_for(timeout=20000 if STALL_REGISTRATION else 3000)
            if not STALL_REGISTRATION:
                page.get_by_role("button", name="Return to sign in").wait_for(timeout=7000)
                expect(page.get_by_role("button", name="Return to sign in")).to_be_enabled(timeout=7000)
            page.evaluate("window.fetch = window.__normalFetch")
            if not STALL_REGISTRATION:
                page.get_by_role("button", name="Return to sign in").click()
            page.get_by_role("button", name="Sign in", exact=True).click()
            page.get_by_role("link", name="Settings", exact=True).wait_for()
            browser.close()
    finally:
        process.terminate()
        try: process.wait(timeout=10)
        except subprocess.TimeoutExpired: process.kill(); process.wait(timeout=10)
print("Interrupted registration with stalled status recovery passed")
