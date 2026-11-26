"""Exercise profile recovery with isolated local data and real server writes."""
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
with tempfile.TemporaryDirectory(prefix="bos-profile-") as root:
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
            page.goto(origin)
            page.get_by_label("Your name").fill("Owner")
            page.get_by_label("Email address").fill("profile@example.test")
            page.get_by_label("Password", exact=True).fill("Synthetic-password-123")
            page.get_by_role("button", name="Create workspace").click()
            page.get_by_role("link", name="Settings", exact=True).wait_for()
            auth = {"authorization": "Bearer " + page.evaluate("localStorage.getItem('businessos.session')")}
            invalid = page.request.put(f"{origin}/api/profile", headers=auth, data={"serviceAreas": 42, "businessName": "Must not save"})
            assert invalid.status == 400
            assert page.request.get(f"{origin}/api/state", headers=auth).json()["profile"]["businessName"] == ""
            safety = page.request.put(f"{origin}/api/safety", headers=auth, data={"externalWritesEnabled": True, "confirmation": "ENABLE EXTERNAL WRITES"})
            assert safety.status == 200
            page.route("**/api/state", lambda route: route.fulfill(status=200, content_type="application/json", body="{}"))
            page.route("**/api/industry-packs", lambda route: route.fulfill(status=200, content_type="application/json", body="{}"))
            page.goto(f"{origin}/business-profile")
            page.get_by_text("Profile unavailable:", exact=False).wait_for()
            page.unroute("**/api/state")
            page.get_by_role("button", name="Retry profile").click()
            page.get_by_text("Follow-up dates, dashboard chart periods and manual appointments use this business time zone when set", exact=False).wait_for()
            assert page.get_by_label("Street address").get_attribute("maxlength") == "500"
            assert page.get_by_label("Legal business name").get_attribute("maxlength") == "500"
            page.get_by_text("Industry starter packs are unavailable", exact=False).wait_for()
            page.unroute("**/api/industry-packs")
            page.get_by_role("button", name="Retry starter packs").click()
            page.get_by_label("Business name", exact=True).fill("Example Shop")
            page.get_by_label("Choose your business type").select_option("printing")
            task_button = page.get_by_role("button", name=re.compile("^Create task:")).first
            task_title = task_button.inner_text().removeprefix("Create task: ")
            def incomplete_task(route):
                response = route.fetch()
                assert response.status == 201
                route.fulfill(status=200, content_type="application/json", body="{}")
            page.route("**/api/tasks", incomplete_task, times=1)
            task_button.click()
            page.get_by_text("could not confirm whether", exact=False).wait_for()
            assert task_button.is_disabled()
            page.get_by_role("button", name="Allow another attempt").click()
            assert task_button.is_enabled()
            response = page.request.get(f"{origin}/api/tasks", headers={"authorization": "Bearer " + page.evaluate("localStorage.getItem('businessos.session')")})
            assert sum(task.get("title") == task_title for task in response.json()) == 1
            safety = page.request.put(f"{origin}/api/safety", headers=auth, data={"externalWritesEnabled": False})
            assert safety.status == 200
            assert page.get_by_role("button", name="Apply onboarding defaults").is_disabled()
            def incomplete_after_save(route):
                response = route.fetch()
                assert response.status == 200
                route.fulfill(status=200, content_type="application/json", body="{}")
            page.route("**/api/profile", incomplete_after_save, times=1)
            page.get_by_role("button", name="Save profile").click()
            page.get_by_text("could not confirm whether your profile was saved", exact=False).wait_for()
            assert page.get_by_label("Business name", exact=True).input_value() == "Example Shop"
            assert page.get_by_role("button", name="Apply onboarding defaults").is_disabled()
            page.get_by_role("button", name="Save profile").click()
            page.get_by_text("Profile saved", exact=True).wait_for()
            assert page.request.get(f"{origin}/api/state", headers=auth).json()["profile"]["externalWritesEnabled"] is False
            page.get_by_role("button", name="Apply onboarding defaults").click()
            page.get_by_text("Applied pack:", exact=False).wait_for()
            assert page.get_by_label("Business name", exact=True).input_value() == "Example Shop"
            page.reload()
            page.get_by_text("Applied pack:", exact=False).wait_for()
            assert page.get_by_label("Business name", exact=True).input_value() == "Example Shop"
            browser.close()
    finally:
        process.terminate()
        try: process.wait(timeout=10)
        except subprocess.TimeoutExpired: process.kill(); process.wait(timeout=10)
print("Business profile recovery UI passed")
