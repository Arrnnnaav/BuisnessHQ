"""Check unsaved-draft guards on profile, Company Brain and lazily loaded CRM pages."""

import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent


def leave_with(page, answer, link):
    """Click a sidebar link and answer the discard prompt; return the prompt text."""
    seen = []

    def respond(dialog):
        seen.append(dialog.message)
        dialog.accept() if answer else dialog.dismiss()

    page.once("dialog", respond)
    page.get_by_role("link", name=link, exact=True).click()
    page.wait_for_timeout(300)
    assert seen, f"no discard prompt when leaving via {link}"
    return seen[0]


with tempfile.TemporaryDirectory(prefix="bos-draft-guard-") as root:
    env = {
        **os.environ,
        "BUSINESSOS_DATA_ROOT": root,
        "HOST": "127.0.0.1",
        "PORT": "0",
        "BUSINESSOS_STORAGE": "json",
        "BUSINESSOS_DESKTOP_MODE": "1",
    }
    if "--packaged" in sys.argv:
        subprocess.run(
            ["node", "scripts/verify-desktop-package.mjs"],
            cwd=ROOT,
            check=True,
            stdout=subprocess.DEVNULL,
        )
        env["ELECTRON_RUN_AS_NODE"] = "1"
        command = [
            str(ROOT / "dist-desktop/win-unpacked/BusinessOS.exe"),
            str(ROOT / "dist-desktop/win-unpacked/resources/app.asar/apps/server.mjs"),
        ]
    else:
        command = ["node", "apps/server.mjs"]
    process = subprocess.Popen(
        command,
        cwd=ROOT,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    try:
        origin = re.search(
            r"http://127\.0\.0\.1:\d+", process.stdout.readline()
        ).group()
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(
                executable_path=os.environ.get(
                    "BUSINESSOS_TEST_CHROME",
                    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
                ),
                headless=True,
            )
            page = browser.new_page()
            page.add_init_script("window.businessosDesktop = {}")
            page.goto(origin)
            page.get_by_label("Your name").fill("Draft owner")
            page.get_by_label("Email address").fill("draft@example.test")
            page.get_by_label("Password", exact=True).fill(
                "Synthetic-draft-guard-password-2026"
            )
            page.get_by_role("button", name="Create workspace").click()
            page.get_by_role("link", name="Settings", exact=True).wait_for()

            # Business profile: cancel keeps the edit, confirm leaves.
            page.get_by_role("link", name="Business Profile", exact=True).click()
            name = page.get_by_label("Business name", exact=True)
            name.fill("Unsaved Bakery")
            assert "profile" in leave_with(page, False, "Home")
            assert (
                page.url.endswith("/business-profile")
                and name.input_value() == "Unsaved Bakery"
            )
            leave_with(page, True, "Home")
            page.wait_for_url(re.compile(r"/home$"))

            # Clean profile leaves without a prompt.
            page.get_by_role("link", name="Business Profile", exact=True).click()
            page.get_by_label("Business name", exact=True).wait_for()
            page.get_by_role("link", name="Home", exact=True).click()
            page.wait_for_url(re.compile(r"/home$"))

            # Company Brain entry.
            page.get_by_role("link", name="Company Brain", exact=True).click()
            page.get_by_label("Knowledge name").fill("Opening hours")
            assert "knowledge" in leave_with(page, False, "Tasks")
            assert page.get_by_label("Knowledge name").input_value() == "Opening hours"
            leave_with(page, True, "Tasks")
            page.wait_for_url(re.compile(r"/tasks$"))

            # CRM workspace loads as a separate chunk and keeps its existing guard.
            assert page.evaluate("""async () => {
              const response = await fetch('/api/apps/crm/install', {method:'POST', headers:{'content-type':'application/json', authorization:`Bearer ${localStorage.getItem('businessos.session')}`}, body:'{}'});
              return response.ok;
            }""")
            page.goto(f"{origin}/apps/crm?view=leads")
            page.get_by_role("heading", name="Follow-up inbox").wait_for()
            assert any(
                "CustomerWorkWorkspace" in entry
                for entry in page.evaluate(
                    "performance.getEntriesByType('resource').map((entry) => entry.name)"
                )
            )

            # SEO workspace owns one guard for its visibility log and fix editors.
            assert page.evaluate(
                """async () => (await fetch('/api/apps/seo/install', {method:'POST', headers:{'content-type':'application/json', authorization:`Bearer ${localStorage.getItem('businessos.session')}`}, body:'{}'})).ok"""
            )
            page.goto(f"{origin}/apps/seo")
            page.get_by_role("tab", name=re.compile("GEO")).click()
            section = page.get_by_role(
                "region", name="Search and AI observations", exact=True
            )
            question = section.get_by_role("textbox", name="Buyer question", exact=True)
            question.fill("Who prints cards?")
            seen = []
            page.once(
                "dialog", lambda dialog: (seen.append(dialog.message), dialog.dismiss())
            )
            page.get_by_role("tab", name=re.compile("AEO")).click()
            page.wait_for_timeout(300)
            assert seen and "switch tabs" in seen[0], (
                "no prompt when a tab switch would drop the draft"
            )
            assert question.input_value() == "Who prints cards?"
            assert "visibility check" in leave_with(page, False, "Tasks")
            assert question.input_value() == "Who prints cards?"
            leave_with(page, True, "Tasks")
            page.wait_for_url(re.compile(r"/tasks$"))
            browser.close()
    finally:
        process.terminate()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=10)
print("draft guard UI passed (profile, Company Brain, lazy CRM workspace, SEO visibility log)")
