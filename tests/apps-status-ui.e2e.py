"""An unavailable app list must not appear empty or allow stale actions."""
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
PACKAGED = "--packaged" in sys.argv[1:]
with tempfile.TemporaryDirectory(prefix="bos-apps-status-") as root:
    env = {**os.environ, "BUSINESSOS_DATA_ROOT": root, "HOST": "127.0.0.1", "PORT": "0", "BUSINESSOS_STORAGE": "json"}
    if PACKAGED:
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
            page.goto(origin)
            page.get_by_label("Your name").fill("Owner")
            page.get_by_label("Email address").fill("apps@example.test")
            page.get_by_label("Password", exact=True).fill("Synthetic-password-123")
            page.get_by_role("button", name="Create workspace").click()
            page.get_by_role("link", name="Settings", exact=True).wait_for()
            page.route("**/api/apps", lambda route: route.fulfill(status=503, content_type="application/json", body='{"error":"Synthetic app list failure"}'))
            page.goto(f"{origin}/apps")
            page.get_by_role("alert").get_by_text("Synthetic app list failure", exact=False).wait_for()
            assert page.get_by_text("No apps installed yet.").count() == 0
            page.unroute("**/api/apps")
            page.get_by_role("button", name="Retry app status").click()
            page.get_by_role("heading", name=re.compile("Available")).wait_for()
            page.route("**/api/apps", lambda route: route.fulfill(status=200, content_type="application/json", body="{}"))
            page.goto(f"{origin}/apps")
            page.get_by_role("alert").get_by_text("App status was incomplete", exact=False).wait_for()
            assert page.get_by_text("No apps installed yet.").count() == 0
            page.unroute("**/api/apps")
            page.get_by_role("button", name="Retry app status").click()
            page.get_by_role("heading", name=re.compile("Available")).wait_for()
            page.evaluate("""async () => {
              const response = await fetch('/api/apps/crm/install', {method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${localStorage.getItem('businessos.session')}`},body:'{}'});
              if (!response.ok) throw new Error('CRM installation failed');
            }""")
            page.reload()
            crm = page.locator("div.app-row", has=page.get_by_text("Customer Relationship Manager", exact=True))
            crm.get_by_role("button", name="Turn off").wait_for()
            page.route("**/api/apps", lambda route: route.fulfill(status=503, content_type="application/json", body='{"error":"Synthetic app list failure"}'))
            crm.get_by_role("button", name="Turn off").click()
            page.get_by_role("heading", name="App status unavailable").wait_for()
            assert page.get_by_role("button", name="Turn off").count() == 0
            page.unroute("**/api/apps")
            page.get_by_role("button", name="Retry app status").click()
            crm.get_by_role("button", name="Turn on").wait_for()
            crm.get_by_role("button", name="Turn on").click()
            crm.get_by_role("button", name="Turn off").wait_for()
            def lose_disable_response(route):
                assert route.fetch().status == 200
                route.abort("failed")
            page.route("**/api/apps/crm/disable", lose_disable_response, times=1)
            crm.get_by_role("button", name="Turn off").click()
            page.get_by_role("alert").get_by_text("could not confirm the app change", exact=False).wait_for()
            crm.get_by_role("button", name="Turn on").wait_for()
            browser.close()
    finally:
        process.terminate()
        try: process.wait(timeout=10)
        except subprocess.TimeoutExpired: process.kill(); process.wait(timeout=10)
print("App status recovery UI passed")
