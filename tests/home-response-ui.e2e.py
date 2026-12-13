"""Check that an incomplete dashboard response is not presented as a clear workspace."""
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
PACKAGED = "--packaged" in sys.argv[1:]
with tempfile.TemporaryDirectory(prefix="bos-home-response-") as root:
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
            page.get_by_label("Email address").fill("home@example.test")
            page.get_by_label("Password", exact=True).fill("Synthetic-password-123")
            page.get_by_role("button", name="Create workspace").click()
            page.get_by_role("link", name="Settings", exact=True).wait_for()
            start = page.get_by_role("region", name="Start with your business")
            start.get_by_text("without connecting an AI provider", exact=False).wait_for()
            assert start.get_by_role("link", name="Add your business details").get_attribute("href") == "/business-profile"
            assert start.get_by_role("link", name="Add CRM from the marketplace").get_attribute("href") == "/marketplace"
            assert start.get_by_role("link", name="Add a task").get_attribute("href") == "/tasks"
            for name, path in [("Add your business details", "/business-profile"), ("Add CRM from the marketplace", "/marketplace"), ("Add a task", "/tasks")]:
                start.get_by_role("link", name=name).click()
                page.wait_for_url(f"{origin}{path}")
                page.go_back()
                start.get_by_text("without connecting an AI provider", exact=False).wait_for()
            page.route("**/api/tasks", lambda route: route.fulfill(status=200, content_type="application/json", body="{}"))
            page.goto(f"{origin}/home")
            page.get_by_role("heading", name="Workspace unavailable").wait_for(timeout=5000)
            assert page.get_by_text("Your task list is clear.").count() == 0
            page.unroute("**/api/tasks")
            page.get_by_role("button", name="Try again").click()
            page.get_by_role("region", name="Start with your business").wait_for()
            page.route("**/api/tasks", lambda route: route.fulfill(status=200, content_type="application/json", body='[{"id":"bad","title":{},"status":"open"}]'), times=1)
            page.goto(f"{origin}/home")
            page.get_by_role("heading", name="Workspace unavailable").wait_for(timeout=5000)
            page.get_by_role("button", name="Try again").click()
            page.get_by_role("region", name="Start with your business").wait_for()
            page.route("**/api/state", lambda route: route.fulfill(status=200, content_type="application/json", body="{}"))
            page.goto(f"{origin}/home")
            page.get_by_role("heading", name="Workspace unavailable").wait_for(timeout=5000)
            assert page.get_by_text("No decisions are waiting for you.", exact=False).count() == 0
            page.unroute("**/api/state")
            page.get_by_role("button", name="Try again").click()
            page.get_by_role("region", name="Start with your business").wait_for()
            page.get_by_role("region", name="Start with your business").get_by_role("link", name="Add CRM from the marketplace").click()
            crm = page.locator("div.market-card", has=page.get_by_text("Customer Relationship Manager", exact=True))
            crm.get_by_text("cannot receive public booking requests", exact=False).wait_for()
            crm.get_by_role("button", name="Add to my business").click()
            page.get_by_role("tab", name="Installed").click()
            crm.get_by_role("link", name="Open").wait_for()
            page.route("**/api/customer-work/leads", lambda route: route.fulfill(status=200, content_type="application/json", body="{}"))
            page.goto(f"{origin}/home")
            page.get_by_text("CRM data unavailable", exact=True).wait_for()
            page.get_by_text("Lead sources are unavailable until CRM data is loaded.").wait_for()
            assert page.get_by_text("No leads recorded yet").count() == 0
            page.unroute("**/api/customer-work/leads")
            page.get_by_role("button", name="Retry unavailable data").click()
            page.get_by_text("No leads recorded yet").wait_for()
            page.get_by_role("region", name="Start with your business").get_by_role("link", name="Open customer leads").click()
            page.get_by_role("group", name="Customer workspace").get_by_role("button", name="Contacts").click()
            contact_form = page.locator("form", has=page.get_by_role("heading", name="Create Contacts"))
            contact_form.get_by_label("Contact name").fill("Example Customer")
            contact_form.get_by_role("button", name="Save", exact=True).click()
            page.get_by_role("heading", name="Example Customer").wait_for()
            page.get_by_role("group", name="Customer workspace").get_by_role("button", name="Leads").click()
            lead_form = page.locator("form", has=page.get_by_role("heading", name="Create Leads"))
            lead_form.get_by_label("Title", exact=True).fill("First enquiry")
            lead_form.get_by_label("Next follow-up date").fill("2020-01-01")
            try:
                lead_form.get_by_role("combobox", name="Customer").select_option(label="Example Customer", timeout=5000)
            except Exception:
                print("Lead form diagnostic:", lead_form.inner_text(), flush=True)
                raise
            lead_form.get_by_role("button", name="Save", exact=True).click()
            page.get_by_role("heading", name="First enquiry").wait_for()
            page.goto(f"{origin}/home")
            page.get_by_text("First enquiry", exact=True).wait_for()
            page.get_by_text("Open leads · computer time zone", exact=True).wait_for()
            assert "1" in page.get_by_label("Business snapshot").get_by_role("link", name=re.compile("Follow-ups overdue")).inner_text()
            page.goto(f"{origin}/apps")
            installed_crm = page.locator("div.app-row", has=page.get_by_text("Customer Relationship Manager", exact=True))
            installed_crm.get_by_role("button", name="Turn off").click()
            installed_crm.get_by_role("button", name="Turn on").wait_for()
            page.goto(f"{origin}/home")
            start = page.get_by_role("region", name="Start with your business")
            start.get_by_role("link", name="Turn on CRM").click(timeout=5000)
            page.wait_for_url(f"{origin}/apps")
            installed_crm.get_by_role("button", name="Turn on").click()
            installed_crm.get_by_role("button", name="Turn off").wait_for()
            page.goto(f"{origin}/home")
            page.get_by_text("First enquiry", exact=True).wait_for()
            auth = {"authorization": "Bearer " + page.evaluate("localStorage.getItem('businessos.session')")}
            assert page.request.post(f"{origin}/api/tasks", headers=auth, data={"title": "Invalid task", "dueAt": 42}).status == 400
            for task in [
                {"title": "Later task", "dueDate": "2026-11-06", "dueAt": "2026-11-06T09:59:59Z"},
                {"title": "Earlier task", "dueDate": "2026-11-05", "dueAt": "2026-11-06T11:59:59Z"},
            ]:
                assert page.request.post(f"{origin}/api/tasks", headers=auth, data=task).status == 201
            page.reload()
            task_list = page.locator("section", has=page.get_by_role("heading", name="Next on your list"))
            task_list.get_by_text("Earlier task", exact=True).wait_for()
            task_rows = task_list.locator("li").all_inner_texts()
            earlier = next(i for i, row in enumerate(task_rows) if row.startswith("Earlier task"))
            later = next(i for i, row in enumerate(task_rows) if row.startswith("Later task"))
            assert earlier < later, task_rows
            for body in ['{}', '[{"id":"bad","title":{},"status":"open"}]']:
                page.route("**/api/tasks?status=open", lambda route: route.fulfill(status=200, content_type="application/json", body=body), times=1)
                page.goto(f"{origin}/tasks")
                page.get_by_role("alert").get_by_text("Task list was incomplete", exact=False).wait_for(timeout=5000)
                assert page.get_by_text("No open tasks", exact=True).count() == 0
                page.get_by_role("button", name="Try again").click()
                page.get_by_role("heading", name="Earlier task").wait_for()
            browser.close()
    finally:
        process.terminate()
        try: process.wait(timeout=10)
        except subprocess.TimeoutExpired: process.kill(); process.wait(timeout=10)
print("Home response recovery UI passed")
