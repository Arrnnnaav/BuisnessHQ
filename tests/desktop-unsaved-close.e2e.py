"""Verify the desktop close prompt with a temporary packaged-ASAR profile."""
import os
from pathlib import Path
import subprocess
import tempfile
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
from sync_electron_harness import assert_no_shell_errors, start_electron

ROOT = Path(__file__).resolve().parent.parent
subprocess.run(["node", "scripts/verify-desktop-package.mjs"], cwd=ROOT, check=True, stdout=subprocess.DEVNULL)
os.environ["BUSINESSOS_TEST_CANCEL_UNSAVED_CLOSE"] = "1"
with tempfile.TemporaryDirectory(prefix="businessos-unsaved-close-") as root:
    profile = Path(root)
    process = None
    try:
        with sync_playwright() as playwright:
            process, browser, page = start_electron(playwright, profile)
            page.get_by_label("Your name").fill("Test Owner")
            page.get_by_label("Email address").fill("draft-owner@example.test")
            page.get_by_label("Password", exact=True).fill("Synthetic-password-123")
            page.get_by_role("button", name="Create workspace").click()
            page.get_by_role("link", name="Settings", exact=True).wait_for()
            page.evaluate("""async () => {
              const response = await fetch('/api/apps/crm/install', {method:'POST', headers:{'content-type':'application/json', authorization:`Bearer ${localStorage.getItem('businessos.session')}`}, body:'{}'});
              if (!response.ok) throw new Error(`CRM installation failed: ${response.status}`);
            }""")
            page.reload()
            address = urlsplit(page.url)
            page.goto(f"{address.scheme}://{address.netloc}/apps/crm")
            page.get_by_label("Contact name").fill("Unsaved local customer")
            page.on("dialog", lambda _dialog: None)
            (profile / "test-request-close").write_text("close", encoding="utf-8")
            page.wait_for_timeout(1000)
            assert not page.is_closed(), "cancelling close must leave the window open"
            assert page.get_by_label("Contact name").input_value() == "Unsaved local customer"
            (profile / "test-request-quit").write_text("quit", encoding="utf-8")
            page.wait_for_timeout(1000)
            assert not page.is_closed(), "cancelling app quit must leave the window open"
            assert page.get_by_label("Contact name").input_value() == "Unsaved local customer"
            page.get_by_role("button", name="Save", exact=True).click()
            page.get_by_role("heading", name="Unsaved local customer").wait_for()
            page.get_by_role("button", name="Leads", exact=True).click()
            page.get_by_label("Business name").fill("Unsaved prospect")
            (profile / "test-request-close").write_text("close", encoding="utf-8")
            page.wait_for_timeout(1000)
            assert page.get_by_label("Business name").input_value() == "Unsaved prospect", "cancelling close must retain the prospect draft"
            page.get_by_label("Business name").fill("")
            page.evaluate("""async () => {
              const headers = {'content-type':'application/json', authorization:`Bearer ${localStorage.getItem('businessos.session')}`};
              const contacts = await (await fetch('/api/customer-work/contacts', {headers})).json();
              const response = await fetch('/api/customer-work/leads', {method:'POST', headers, body:JSON.stringify({title:'Activity lead', contactId:contacts[0].id})});
              if (!response.ok) throw new Error(`Lead creation failed: ${response.status}`);
            }""")
            page.reload()
            page.goto(f"{address.scheme}://{address.netloc}/apps/crm?view=leads")
            lead = page.locator("article", has=page.get_by_role("heading", name="Activity lead"))
            lead.get_by_role("button", name="Log activity").click()
            lead.get_by_label("What happened?").fill("Unsaved customer call")
            (profile / "test-request-close").write_text("close", encoding="utf-8")
            page.wait_for_timeout(1000)
            assert lead.get_by_label("What happened?").input_value() == "Unsaved customer call", "cancelling close must retain the activity draft"
            lead.get_by_role("button", name="Save activity").click()
            lead.get_by_text("Unsaved customer call").wait_for()
            lead.get_by_label("What happened?").wait_for(state="detached")
            page.get_by_role("link", name="Tasks", exact=True).click()
            page.get_by_label("Task title").fill("Unsaved task")
            (profile / "test-request-close").write_text("close", encoding="utf-8")
            page.wait_for_timeout(1000)
            assert page.get_by_label("Task title").input_value() == "Unsaved task", "cancelling close must retain the task draft"
            page.get_by_role("button", name="Add task").click()
            page.get_by_role("heading", name="Unsaved task").wait_for()
            assert page.get_by_label("Task title").input_value() == ""
            (profile / "test-request-close").write_text("close", encoding="utf-8")
            process.wait(timeout=15)
            assert process.returncode == 0, "saved workspace must close cleanly"
            assert (profile / "test-unsaved-close.log").read_text(encoding="utf-8").splitlines() == ["Unsaved work"] * 5
            assert_no_shell_errors(profile)
            browser.close()
            process = None
    finally:
        if process and process.poll() is None:
            process.terminate()
            process.wait(timeout=15)
print("packaged desktop keeps an unsaved form when close is cancelled and closes after save")
