"""Check follow-up counts when an open workspace crosses local midnight."""
from datetime import datetime, timezone
import csv
import io
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
with tempfile.TemporaryDirectory(prefix="bos-follow-up-day-") as root:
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
            page = browser.new_page(timezone_id="America/Los_Angeles")
            page.add_init_script("window.businessosDesktop = {}")
            page.goto(origin)
            page.get_by_label("Your name").fill("Follow-up owner")
            page.get_by_label("Email address").fill("follow-up@example.test")
            page.get_by_label("Password", exact=True).fill("Synthetic-follow-up-password-2026")
            page.get_by_role("button", name="Create workspace").click()
            page.get_by_role("link", name="Settings", exact=True).wait_for()
            assert page.evaluate("""async () => {
              const headers = {'content-type':'application/json', authorization:`Bearer ${localStorage.getItem('businessos.session')}`};
              const post = async (path, input) => { const response = await fetch(path, {method:'POST',headers,body:JSON.stringify(input)}); if (!response.ok) throw new Error(`${path}: ${response.status}`); return response.json(); };
              const profile = await fetch('/api/profile', {method:'PUT', headers, body:JSON.stringify({timezone:'America/New_York'})}); if (!profile.ok) throw new Error('profile update failed');
              await post('/api/apps/crm/install', {});
              const contact = await post('/api/customer-work/contacts', {name:'Customer'});
              await post('/api/customer-work/leads', {title:'Tomorrow follow-up',contactId:contact.id,dueAt:'2026-12-02T07:59:00Z',followUpDate:'2026-12-01'});
              await post('/api/customer-work/leads', {title:'Legacy follow-up',contactId:contact.id,dueAt:'2026-12-02T05:30:00Z'});
              await post('/api/tasks', {title:'Business day task',dueDate:'2026-12-01',dueAt:'2026-12-02T07:59:59Z'});
              return true;
            }""")
            # New York crosses midnight while this browser is still on December 1 in Los Angeles.
            before_midnight = datetime(2026, 12, 2, 4, 59, tzinfo=timezone.utc)
            page.clock.install(time=before_midnight)
            page.route("**/api/profile", lambda route: route.fulfill(status=200, content_type="application/json", body="{}"), times=1)
            page.goto(f"{origin}/apps/crm?view=leads")
            page.get_by_text("Business time zone is unavailable", exact=False).wait_for()
            page.get_by_role("button", name="Try again").click()
            inbox = page.locator("section", has=page.get_by_role("heading", name="Follow-up inbox"))
            inbox.get_by_text("Follow-ups use America/New_York", exact=False).wait_for()
            inbox.get_by_text("Overdue: 0", exact=True).wait_for()
            page.clock.fast_forward("02:00")
            inbox.get_by_text("Overdue: 1", exact=True).wait_for(timeout=3000)
            legacy = page.locator("article", has=page.get_by_role("heading", name="Legacy follow-up"))
            legacy.get_by_text("Follow up: Today", exact=True).wait_for()  # 2026-12-02 in New York
            page.get_by_role("button", name="Edit Legacy follow-up").click()
            assert page.get_by_label("Next follow-up date", exact=True).input_value() == "2026-12-02"
            page.get_by_role("button", name="Cancel edit").click()
            with page.expect_download() as download:
                page.get_by_role("button", name="Export all leads CSV").click()
            rows = list(csv.DictReader(io.StringIO(Path(download.value.path()).read_text(encoding="utf-8-sig"))))
            assert next(row for row in rows if row["Lead"] == "Legacy follow-up")["Follow-up date"] == "2026-12-02"
            page.clock.set_system_time(before_midnight)
            page.goto(f"{origin}/home")
            page.get_by_text("CRM records added each day · America/New_York", exact=False).wait_for()
            assert page.locator(".home-chart-day small").last.inner_text() == "Tue"
            overdue = page.get_by_role("link", name=re.compile("Follow-ups overdue"))
            overdue.get_by_text("Open leads · America/New_York", exact=True).wait_for()
            assert overdue.locator("strong").inner_text() == "0"
            task_section = page.locator("section", has=page.get_by_role("heading", name="Next on your list"))
            task_section.get_by_text("0 overdue · America/New_York", exact=True).wait_for()
            page.clock.fast_forward("02:00")
            overdue.locator("strong").get_by_text("1", exact=True).wait_for(timeout=3000)
            task_section.get_by_text("1 overdue · America/New_York", exact=True).wait_for(timeout=3000)
            assert page.locator(".home-chart-day small").last.inner_text() == "Wed"
            def legacy_profile(route):
                response = route.fetch()
                profile = response.json()
                profile.pop("timezone", None)
                route.fulfill(response=response, json=profile)
            page.route("**/api/profile", legacy_profile, times=1)
            page.goto(f"{origin}/apps/crm?view=leads")
            inbox = page.locator("section", has=page.get_by_role("heading", name="Follow-up inbox"))
            inbox.get_by_text("Overdue: 0", exact=True).wait_for()
            inbox.get_by_text("Follow-ups use this computer's time zone", exact=False).wait_for()
            def legacy_state(route):
                response = route.fetch()
                state = response.json()
                state["profile"].pop("timezone", None)
                route.fulfill(response=response, json=state)
            page.route("**/api/state", legacy_state, times=1)
            page.goto(f"{origin}/home")
            page.get_by_role("link", name=re.compile("Follow-ups overdue")).locator("strong").get_by_text("0", exact=True).wait_for()
            browser.close()
    finally:
        process.terminate()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill(); process.wait(timeout=10)
print("follow-up business timezone midnight rollover passed")
