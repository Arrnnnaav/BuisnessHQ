"""Verify account creation when session storage becomes unavailable."""
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
with tempfile.TemporaryDirectory(prefix="bos-auth-storage-") as root:
    env = {**os.environ, "BUSINESSOS_DATA_ROOT": root, "HOST": "127.0.0.1", "PORT": "0", "BUSINESSOS_STORAGE": "json"}
    if "--packaged" in sys.argv:
        subprocess.run(["node", "scripts/verify-desktop-package.mjs"], cwd=ROOT, check=True, stdout=subprocess.DEVNULL)
        env["ELECTRON_RUN_AS_NODE"] = "1"
        command = [str(ROOT / "dist-desktop/win-unpacked/BusinessOS.exe"), str(ROOT / "dist-desktop/win-unpacked/resources/app.asar/apps/server.mjs")]
    else:
        command = ["node", "apps/server.mjs"]
    process = subprocess.Popen(command, cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    try:
        address = re.search(r"http://127\.0\.0\.1:\d+", process.stdout.readline())
        if not address:
            raise RuntimeError("Local server did not start")
        with sync_playwright() as playwright:
            chrome = os.environ.get("BUSINESSOS_TEST_CHROME", r"C:\Program Files\Google\Chrome\Application\chrome.exe")
            browser = playwright.chromium.launch(executable_path=chrome, headless=True)
            page = browser.new_page()
            page.goto(address.group())
            page.get_by_label("Your name").fill("Storage Test Owner")
            page.get_by_label("Email address").fill("storage-owner@example.test")
            page.get_by_label("Password", exact=True).fill("Storage-owner-password-2026")
            page.evaluate("() => { window.__setItem = Storage.prototype.setItem; Storage.prototype.setItem = function () { throw new Error('Synthetic storage failure'); }; }")
            page.get_by_role("button", name="Create workspace").click()
            page.get_by_role("alert").get_by_text("Your workspace was created, but sign-in could not be saved", exact=False).wait_for(timeout=5000)
            assert page.get_by_role("button", name="Sign in", exact=True).is_visible()
            assert not page.evaluate("Boolean(localStorage.getItem('businessos.session'))")
            page.evaluate("() => { Storage.prototype.setItem = window.__setItem; }")
            page.get_by_role("button", name="Sign in", exact=True).click()
            page.get_by_role("link", name="Settings", exact=True).click()
            page.route("**/api/auth/logout", lambda route: route.fulfill(status=503, content_type="application/json", body='{"error":"Unavailable"}'), times=1)
            page.get_by_role("button", name="Sign out", exact=True).click()
            page.get_by_role("alert").get_by_text("Sign-out could not be confirmed", exact=False).wait_for(timeout=5000)
            assert page.evaluate("Boolean(localStorage.getItem('businessos.session'))")
            page.evaluate("() => { window.__removeItem = Storage.prototype.removeItem; Storage.prototype.removeItem = function () { throw new Error('Synthetic storage failure'); }; }")
            page.get_by_role("button", name="Sign out", exact=True).click()
            page.get_by_role("alert").get_by_text("Sign-in was revoked, but this computer could not remove the saved token", exact=False).wait_for(timeout=5000)
            assert page.evaluate("""async () => (await fetch('/api/state', {headers: {authorization: `Bearer ${localStorage.getItem('businessos.session')}`}})).status === 401""")
            page.evaluate("() => { Storage.prototype.removeItem = window.__removeItem; }")
            page.get_by_role("button", name="Sign out", exact=True).click()
            page.get_by_label("Email address").wait_for()
            assert not page.evaluate("Boolean(localStorage.getItem('businessos.session'))")
            page.get_by_label("Email address").fill("storage-owner@example.test")
            page.get_by_label("Password", exact=True).fill("Storage-owner-password-2026")
            page.get_by_role("button", name="Sign in", exact=True).click()
            page.get_by_role("link", name="Settings", exact=True).click()
            password_card = page.locator("div.card", has=page.get_by_role("heading", name="Change password"))
            password_card.get_by_label("Current password").fill("Storage-owner-password-2026")
            password_card.get_by_label("New password", exact=True).fill("New-storage-owner-password-2026")
            password_card.get_by_label("Confirm new password").fill("New-storage-owner-password-2026")
            page.evaluate("() => { window.__removeItem = Storage.prototype.removeItem; Storage.prototype.removeItem = function () { throw new Error('Synthetic storage failure'); }; }")
            page.route("**/api/auth/password", lambda route: route.abort("failed"), times=1)
            password_card.get_by_role("button", name="Change password and sign out").click()
            password_card.get_by_text("We could not confirm whether your password was changed", exact=False).wait_for()
            password_card.get_by_role("button", name="Continue to sign in").click()
            password_card.get_by_text("could not remove the saved sign-in", exact=False).wait_for(timeout=5000)
            assert page.evaluate("Boolean(localStorage.getItem('businessos.session'))")
            page.evaluate("() => { Storage.prototype.removeItem = window.__removeItem; }")
            password_card.get_by_role("button", name="Continue to sign in").click()
            page.get_by_label("Email address").wait_for()
            assert not page.evaluate("Boolean(localStorage.getItem('businessos.session'))")
            page.get_by_label("Email address").fill("storage-owner@example.test")
            page.get_by_label("Password", exact=True).fill("Storage-owner-password-2026")
            page.get_by_role("button", name="Sign in", exact=True).click()
            page.get_by_role("link", name="Settings", exact=True).click()
            password_card.get_by_label("Current password").fill("Storage-owner-password-2026")
            password_card.get_by_label("New password", exact=True).fill("New-storage-owner-password-2026")
            password_card.get_by_label("Confirm new password").fill("New-storage-owner-password-2026")
            page.evaluate("() => { window.__removeItem = Storage.prototype.removeItem; Storage.prototype.removeItem = function () { throw new Error('Synthetic storage failure'); }; }")
            password_card.get_by_role("button", name="Change password and sign out").click()
            password_card.get_by_text("Your password was changed.", exact=False).wait_for(timeout=5000)
            password_card.get_by_text("could not remove the saved sign-in", exact=False).wait_for()
            page.evaluate("() => { Storage.prototype.removeItem = window.__removeItem; }")
            password_card.get_by_role("button", name="Continue to sign in").click()
            page.get_by_label("Email address").fill("storage-owner@example.test")
            page.get_by_label("Password", exact=True).fill("New-storage-owner-password-2026")
            page.get_by_role("button", name="Sign in", exact=True).click()
            page.get_by_role("link", name="Settings", exact=True).wait_for()
            browser.close()
    finally:
        process.terminate()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=10)
print("account creation storage recovery test passed")
