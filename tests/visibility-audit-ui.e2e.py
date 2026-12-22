"""Exercise visibility save outcomes in an isolated workspace."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
with tempfile.TemporaryDirectory(prefix="bos-visibility-ui-") as root:
    env = {**os.environ, "BUSINESSOS_DATA_ROOT": root, "HOST": "127.0.0.1", "PORT": "0", "BUSINESSOS_STORAGE": "json", "BUSINESSOS_DESKTOP_MODE": "1"}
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
            page.add_init_script("window.businessosDesktop = {}")
            page.goto(origin)
            page.get_by_label("Your name").fill("Visibility owner")
            page.get_by_label("Email address").fill("visibility-ui@example.test")
            page.get_by_label("Password", exact=True).fill("Synthetic-visibility-password-2026")
            page.get_by_role("button", name="Create workspace").click()
            page.get_by_role("link", name="Settings", exact=True).wait_for()
            assert page.evaluate("""async () => (await fetch('/api/apps/seo/install', {method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${localStorage.getItem('businessos.session')}`},body:'{}'})).ok""")
            page.goto(f"{origin}/apps/seo")
            page.route("**/api/seo/visibility", lambda route: route.fulfill(status=200, content_type="application/json", body="{}"), times=1)
            page.get_by_role("tab", name=re.compile("GEO")).click()
            section = page.get_by_role("region", name="Search and AI observations", exact=True)
            section.get_by_role("alert").get_by_text("Visibility data was incomplete", exact=False).wait_for()
            assert section.get_by_role("button", name="Record observation").is_disabled()
            section.get_by_role("button", name="Retry visibility data").click()
            section.get_by_text("No questions saved yet.").wait_for()
            section.get_by_role("textbox", name="Buyer question", exact=True).fill("Who prints cards?")
            section.get_by_label("Engine").fill("Search")
            section.get_by_label("Locale and location").fill("Pune")
            section.get_by_label("Model and session context").fill("Public search")
            section.get_by_label("Answer excerpt and evidence notes").fill("Synthetic observation")
            def warning(route):
                response = route.fetch()
                assert response.status == 201
                data = response.json(); data["auditWarning"] = "Synthetic event log warning."
                route.fulfill(response=response, body=json.dumps(data))
            page.route("**/api/seo/visibility/prompts", warning, times=1)
            page.route("**/api/seo/visibility", lambda route: route.fulfill(status=200, content_type="application/json", body="{}"), times=1)
            section.get_by_role("button", name="Save question for repeat checks").click()
            section.get_by_role("status").get_by_text("Synthetic event log warning.", exact=False).wait_for()
            section.get_by_role("status").get_by_text("Reload to see the updated list.", exact=False).wait_for()
            section.get_by_role("button", name="Retry visibility data").click()
            # Wait for the reload to render before counting; counting at once raced it.
            section.get_by_role("button", name="Use question").first.wait_for()
            assert section.get_by_role("button", name="Use question").count() == 1
            def lost(route):
                assert route.fetch().status == 201
                route.abort("failed")
            page.route("**/api/seo/visibility", lost, times=1)
            section.get_by_role("button", name="Record observation").click()
            section.get_by_role("alert").get_by_text("The result could not be confirmed", exact=False).wait_for()
            assert section.locator("details", has_text="Who prints cards?").count() == 1
            assert section.get_by_label("Answer excerpt and evidence notes").input_value() == "Synthetic observation"
            page.on("dialog", lambda dialog: dialog.accept())
            def delete_warning(route):
                response = route.fetch(); assert response.status == 200
                data = response.json(); data["auditWarning"] = "Synthetic delete log warning."
                route.fulfill(response=response, body=json.dumps(data))
            page.route("**/api/seo/visibility/prompts/*", delete_warning, times=1)
            section.get_by_role("button", name="Remove saved question").click()
            section.get_by_role("status").get_by_text("Synthetic delete log warning.", exact=False).wait_for()
            assert section.get_by_role("button", name="Use question").count() == 0
            details = section.locator("details", has_text="Who prints cards?")
            details.locator("summary").click()
            def incomplete_delete(route):
                response = route.fetch(); assert response.status == 200
                route.fulfill(status=200, content_type="application/json", body="{}")
            page.route("**/api/seo/visibility/*", incomplete_delete, times=1)
            details.get_by_role("button", name="Delete observation").click()
            section.get_by_role("alert").get_by_text("The result could not be confirmed", exact=False).wait_for()
            assert section.locator("details", has_text="Who prints cards?").count() == 0
            browser.close()
    finally:
        process.terminate()
        try: process.wait(timeout=10)
        except subprocess.TimeoutExpired: process.kill(); process.wait(timeout=10)
print("visibility saved and uncertain outcome UI passed")
