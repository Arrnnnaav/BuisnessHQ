"""Ask BusinessOS: web search runs only on request, shows sources first and handles failure."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
PACKAGED = "--packaged" in sys.argv[1:]
with tempfile.TemporaryDirectory(prefix="bos-ask-web-ui-") as root:
    env = {**os.environ, "BUSINESSOS_DATA_ROOT": root, "HOST": "127.0.0.1", "PORT": "0", "BUSINESSOS_STORAGE": "json", "BUSINESSOS_DESKTOP_MODE": "1", "OLLAMA_URL": "http://127.0.0.1:9"}
    if PACKAGED:
        subprocess.run(["node", "scripts/verify-desktop-package.mjs"], cwd=ROOT, check=True, stdout=subprocess.DEVNULL)
        env["ELECTRON_RUN_AS_NODE"] = "1"
        command = [str(ROOT / "dist-desktop/win-unpacked/BusinessOS.exe"), str(ROOT / "dist-desktop/win-unpacked/resources/app.asar/apps/server.mjs")]
    else:
        command = ["node", "apps/server.mjs"]
    process = subprocess.Popen(command, cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    try:
        origin = re.search(r"http://127\.0\.0\.1:\d+", process.stdout.readline()).group()
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path=os.environ.get("BUSINESSOS_TEST_CHROME", r"C:\Program Files\Google\Chrome\Application\chrome.exe"), headless=True)
            page = browser.new_page()
            page.add_init_script("window.businessosDesktop = {appVersion: async () => 'test'}")
            page.goto(origin)
            page.get_by_label("Your name").fill("Owner")
            page.get_by_label("Email address").fill("ask@example.test")
            page.get_by_label("Password", exact=True).fill("Synthetic-password-123")
            page.get_by_role("button", name="Create workspace").click()
            page.get_by_role("region", name="Start with your business").wait_for()

            # A money question is answered from saved records, even with no AI model.
            token = page.evaluate("localStorage.getItem('businessos.session')")
            page.request.put(f"{origin}/api/profile", headers={"authorization": f"Bearer {token}"}, data={"currency": "INR"})
            made = page.request.post(f"{origin}/api/accounting/ledger", headers={"authorization": f"Bearer {token}"}, data={"accounts": [{"code": "1000", "name": "Bank", "type": "asset"}, {"code": "3000", "name": "Capital", "type": "equity"}]})
            assert made.ok, made.text()
            page.goto(f"{origin}/ask")
            page.get_by_label("Ask BusinessOS", exact=True).fill("Who owes me money?")
            page.get_by_role("button", name="Ask BusinessOS").click()
            page.get_by_text("No customer has an unpaid invoice or bill.").wait_for()
            page.get_by_role("link", name="Open invoices").wait_for()

            sent = []
            result = {"title": "Paper bags <b>GST</b>", "url": "https://example.test/gst", "snippet": "Paper bags attract 5% GST."}
            def search(route):
                sent.append(route.request.post_data_json)
                assert button.is_disabled(), "a second search must wait for the first"
                route.fulfill(status=200, content_type="application/json", body=json.dumps({"results": [result]}))
            page.route("**/api/ask/web-search", search)
            page.goto(f"{origin}/ask")
            button = page.get_by_role("button", name="Search the web")
            assert button.is_disabled()
            page.get_by_label("Ask BusinessOS", exact=True).fill("GST on\n paper bags")
            assert sent == [], "typing must not search"

            # No AI model: sources still show, with a hint instead of a summary.
            button.click()
            link = page.get_by_role("link", name="Paper bags <b>GST</b>")
            link.wait_for()
            page.get_by_text("Add a free local model", exact=False).wait_for()
            assert link.get_attribute("href") == result["url"] and link.get_attribute("rel") == "noreferrer"
            assert sent == [{"query": "GST on paper bags"}], sent

            answers = []
            def answer(route):
                answers.append(route.request.post_data_json)
                route.fulfill(status=200, content_type="application/json", body=json.dumps({"text": "It is 5% [1].", "provider": "ollama", "model": "test"}))
            page.route("**/api/ask/web-answer", answer)
            button.click()
            page.get_by_text("It is 5% [1].").wait_for()
            page.get_by_text("can be wrong", exact=False).wait_for()
            assert len(sent) == 2 and answers == [{"query": "GST on paper bags", "results": [result]}]
            if "--shot" in sys.argv:
                page.screenshot(path=sys.argv[sys.argv.index("--shot") + 1], full_page=True)

            page.unroute("**/api/ask/web-search")
            page.route("**/api/ask/web-search", lambda route: route.fulfill(status=503, content_type="application/json", body='{"error":"Agent Reach was not found."}'))
            button.click()
            page.get_by_role("alert").get_by_text("Agent Reach was not found.").wait_for()
            page.get_by_role("link", name="Setup guide").wait_for()
            assert page.get_by_text("It is 5% [1].").count() == 0, "an old answer must not sit under a failed search"
            page.unroute("**/api/ask/web-search")
            page.route("**/api/ask/web-search", lambda route: route.fulfill(status=400, content_type="application/json", body='{"error":"Enter a search query of up to 200 characters."}'))
            button.click()
            page.get_by_text("up to 200 characters").wait_for()
            assert page.get_by_role("link", name="Setup guide").count() == 0, "setup help is only for a missing tool"
            browser.close()
            print("Ask web search UI passed")
    finally:
        process.terminate()
        process.wait(timeout=15)
