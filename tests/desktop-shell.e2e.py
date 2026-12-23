"""Exercise the Electron shell using a temporary profile; requires Python Playwright."""
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from urllib.request import urlopen


def wait_until(page, expression, timeout=30):
    # page.wait_for_function re-evaluates string predicates inside the page, which the
    # app's Content Security Policy (no 'unsafe-eval') blocks. Poll from Python instead.
    deadline = time.time() + timeout
    def ready():
        try:
            return page.evaluate(expression)
        except Error as error:  # the window may still be loading its first page
            if "Execution context was destroyed" not in str(error):
                raise
            return False
    while not ready():
        if time.time() > deadline:
            raise TimeoutError(f"Timed out waiting for: {expression}")
        page.wait_for_timeout(100)
from urllib.parse import urlsplit
from playwright.sync_api import Error, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
ELECTRON = ROOT / "node_modules" / "electron" / "dist" / "electron.exe"
PACKAGED_ASAR = ROOT / "dist-desktop" / "win-unpacked" / "resources" / "app.asar"
PACKAGED = "--packaged" in sys.argv[1:]
OFFLINE = "--offline" in sys.argv[1:]
HIGH_ZOOM = "--high-zoom" in sys.argv[1:]


def nav_link(page, name):
    """A sidebar link. In the phone layout (high zoom) the sidebar opens from the bottom bar's Menu."""
    link = page.get_by_role("link", name=name, exact=True)
    page.locator(".sidebar a", has_text=name).first.wait_for(state="attached")
    menu = page.get_by_role("button", name="Menu", exact=True)
    if menu.is_visible() and not link.is_visible():
        menu.click()
    return link
def launch(playwright, profile):
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]
    env = {**os.environ, "BUSINESSOS_TEST_PROFILE": str(profile), "BUSINESSOS_TEST_CDP_PORT": str(port), "BUSINESSOS_EXPERIMENTAL_CUSTOMER_SYNC": "0"}
    env["BUSINESSOS_TEST_ARCHIVE"] = str(profile / "test-backup.bos")
    if OFFLINE:
        env["BUSINESSOS_TEST_BLOCK_OUTBOUND"] = "1"
        env["BUSINESSOS_TEST_OFFLINE_MARKER"] = str(profile / "offline-test-active")
        (profile / "offline-test-active").unlink(missing_ok=True)
    if HIGH_ZOOM:
        env["BUSINESSOS_TEST_HIGH_ZOOM"] = "1"
    if PACKAGED:
        if not PACKAGED_ASAR.is_file():
            raise RuntimeError("Build the desktop package before running this test")
        env["BUSINESSOS_TEST_PACKAGED_ASAR"] = str(PACKAGED_ASAR)
    process = subprocess.Popen([str(ELECTRON), str(ROOT / "tests" / "desktop-ui-harness.cjs")], cwd=ROOT, env=env, stdout=subprocess.DEVNULL, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    try:
        deadline = time.monotonic() + 30
        while True:
            if process.poll() is not None:
                raise RuntimeError("Electron exited before a test window was available")
            try:
                targets = json.loads(urlopen(f"http://127.0.0.1:{port}/json/list", timeout=1).read())
                if any(item.get("type") == "page" and item.get("url", "").startswith("http://127.0.0.1:") for item in targets):
                    break
            except Exception:
                pass
            if time.monotonic() >= deadline:
                raise RuntimeError("Electron test window did not start")
            time.sleep(0.2)
        browser = playwright.chromium.connect_over_cdp(f"http://127.0.0.1:{port}", timeout=5000)
        deadline = time.monotonic() + 15
        page = None
        while page is None:
            if process.poll() is not None or time.monotonic() >= deadline:
                try:
                    targets = urlopen(f"http://127.0.0.1:{port}/json/list", timeout=2).read().decode()
                except Exception:
                    targets = "unavailable"
                raise RuntimeError(f"Electron did not open the workspace; CDP targets: {targets}")
            pages = [candidate for context in browser.contexts for candidate in context.pages]
            if pages:
                page = pages[0]
                break
            time.sleep(0.2)
        if OFFLINE:
            assert (profile / "offline-test-active").read_text(encoding="utf-8") == "external fetch and TCP blocked"
            page.route("**/*", lambda route: route.continue_() if urlsplit(route.request.url).hostname in ("127.0.0.1", "localhost", "::1") else route.abort("internetdisconnected"))
        return process, browser, page
    except Exception:
        if process.poll() is None:
            process.terminate()
            process.wait(timeout=10)
        raise


def stop(process, browser, page):
    page.close()
    process.wait(timeout=15)
    if process.returncode != 0:
        raise RuntimeError("Electron did not exit cleanly")
    if (profile / "test-shell-errors.log").exists():
        raise RuntimeError("Electron reported an error dialog; the isolated profile was retained for inspection")
    browser.close()


profile = Path(tempfile.mkdtemp(prefix="businessos-electron-ui-"))
process = None
clean_exit = False
try:
    with sync_playwright() as playwright:
        process, browser, page = launch(playwright, profile)
        if HIGH_ZOOM:
            wait_until(page, "window.innerWidth <= 500")
            assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 2"), "sign-in must fit at high zoom"
        if HIGH_ZOOM:
            page.get_by_label("Your name").focus()
            page.keyboard.type("Desktop Test Owner")
            page.keyboard.press("Tab")
            assert page.get_by_label("Email address").evaluate("element => element === document.activeElement")
            page.keyboard.type("desktop-ui@example.test")
            page.keyboard.press("Tab")
            assert page.get_by_label("Password", exact=True).evaluate("element => element === document.activeElement")
            page.keyboard.type("Desktop-ui-password-2026")
            page.keyboard.press("Tab")
            assert page.get_by_role("button", name="Create workspace").evaluate("element => element === document.activeElement")
            page.keyboard.press("Enter")
        else:
            page.get_by_label("Your name").fill("Desktop Test Owner")
            page.get_by_label("Email address").fill("desktop-ui@example.test")
            page.get_by_label("Password", exact=True).fill("Desktop-ui-password-2026")
            page.get_by_role("button", name="Create workspace").click()
        with page.expect_response(lambda response: "/api/customer-sync/capabilities" in response.url) as sync_capabilities:
            nav_link(page, "Settings").click()
        assert sync_capabilities.value.json() == {"experimental": False}
        assert page.get_by_role("heading", name="About BusinessOS").is_visible(timeout=2000), "owners need an app version for support"
        version = page.evaluate("window.businessosDesktop.appVersion()")
        assert isinstance(version, str) and version
        page.get_by_text(f"Version: {version}", exact=True).wait_for()
        page.get_by_text("Automatic updates are not currently available.", exact=False).wait_for()
        page.get_by_role("heading", name="Encrypted desktop backup").wait_for()
        page.get_by_text("Backups support up to 192 MiB of data and 10,000 files.", exact=False).wait_for()
        if HIGH_ZOOM:
            assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 2"), "settings must fit at high zoom"
        assert page.get_by_role("heading", name="Customer sync (experimental)").count() == 0, "experimental sync must be hidden by default"
        assert page.get_by_role("heading", name="Task sync (experimental)").count() == 0, "experimental task sync must be hidden by default"
        assert (profile / "data" / "auth.json").is_file(), "workspace must be stored in the isolated profile"
        page.get_by_role("button", name="Sign out", exact=True).click()
        page.get_by_label("Email address").fill("desktop-ui@example.test")
        page.get_by_label("Password", exact=True).fill("Desktop-ui-password-2026")
        page.get_by_role("button", name="Sign in", exact=True).click()
        # Print opens the app's own document and asks to print it; other new windows stay blocked.
        with page.context.expect_page() as printed:
            page.evaluate("""() => { const opened = window.open(URL.createObjectURL(new Blob(['<h1>Printable bill</h1>'], { type: 'text/html' })), '_blank'); opened.opener = null; }""")
        printed.value.get_by_role("heading", name="Printable bill").wait_for()
        assert printed.value.evaluate("typeof window.businessosDesktop") == "undefined", "print window must not reach the desktop bridge"
        print_log = profile / "test-print.log"
        deadline = time.time() + 10
        while not print_log.exists() and time.time() < deadline:
            page.wait_for_timeout(100)
        assert print_log.read_text(encoding="utf-8").startswith("blob:http://127.0.0.1:")
        assert page.evaluate("window.open(location.href, '_blank') === null && window.open('data:text/html,x', '_blank') === null")
        nav_link(page, "Tasks").click()
        page.get_by_label("Task title").fill("Follow up after restart")
        page.get_by_role("button", name="Add task").click()
        page.get_by_role("heading", name="Follow up after restart").wait_for()
        if HIGH_ZOOM:
            assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 2"), "tasks must fit at high zoom"
        page.evaluate("""() => {
          window.__taskFetch = window.fetch;
          window.fetch = (url, options) => {
            if (String(url).includes('/api/tasks?status=done')) {
              return new Promise(resolve => { window.__releaseDone = () => resolve(new Response(JSON.stringify([{id:'old', title:'Stale done task', status:'done'}]), {headers:{'Content-Type':'application/json'}})); });
            }
            if (window.__failTasks && String(url).includes('/api/tasks?status=open')) return Promise.reject(new Error('Task list offline'));
            return window.__taskFetch(url, options);
          };
        }""")
        page.get_by_label("Show tasks").select_option("done")
        wait_until(page, "typeof window.__releaseDone === 'function'")
        page.get_by_label("Show tasks").select_option("dismissed")
        page.get_by_role("heading", name="No dismissed tasks").wait_for()
        page.evaluate("window.__releaseDone()")
        page.wait_for_timeout(200)
        assert page.get_by_role("heading", name="Stale done task").count() == 0
        page.evaluate("window.__failTasks = true")
        page.get_by_label("Show tasks").select_option("open")
        page.get_by_text("Task list offline").wait_for()
        assert page.get_by_role("heading", name="No open tasks").count() == 0
        page.evaluate("window.__failTasks = false")
        page.get_by_role("button", name="Try again").click()
        page.get_by_role("heading", name="Follow up after restart").wait_for()
        page.evaluate("window.fetch = window.__taskFetch")
        nav_link(page, "Marketplace").click()
        page.locator(".market-card", has_text="Customer Relationship Manager").get_by_role("button", name="Add to my business").click()
        page.locator(".market-card", has_text="Draft Quotations").get_by_role("button", name="Add to my business").click()
        nav_link(page, "Draft Quotations").wait_for()
        nav_link(page, "Customer Relationship Manager").click()
        page.get_by_role("button", name="Leads", exact=True).click()
        if HIGH_ZOOM:
            page.get_by_label("Business name").wait_for()
            assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 2"), "lead form must fit at high zoom"
        page.get_by_label("Business name").fill("Desktop prospect")
        page.get_by_label("Source link (HTTPS)").fill("https://example.test/desktop-prospect")
        page.get_by_label("Date you checked the source").fill("2026-11-06")
        page.get_by_label("What did you observe?").fill("Offers local printing")
        page.get_by_role("button", name="Save prospect").click()
        page.get_by_text("Prospect saved. Review the source and decide your next step; no message was sent.").wait_for(timeout=10000)
        prospect = page.locator("article", has=page.get_by_role("heading", name="Research prospect: Desktop prospect"))
        prospect.wait_for()
        prospect.get_by_role("link", name="Create a quote for this lead").click()
        page.get_by_role("heading", name="Quote lines").wait_for()
        if HIGH_ZOOM:
            assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 2"), "quote form must fit at high zoom"
        assert page.get_by_label("Customer").input_value()
        assert page.get_by_label("Linked lead (optional)").input_value()
        page.get_by_label("Title", exact=True).fill("Desktop quote")
        page.get_by_label("Currency code (for example, USD)").fill("INR")
        page.get_by_label("Description 1").fill("Flyers")
        page.get_by_label("Quantity 1").fill("2")
        page.get_by_label("Unit price 1").fill("10.50")
        page.get_by_role("button", name="Save", exact=True).click()
        quote = page.locator("article", has=page.get_by_role("heading", name="Desktop quote"))
        quote.wait_for()
        page.evaluate("window.confirm = () => true")
        quote.get_by_role("button", name="Approve exact quote").click()
        quote.get_by_role("button", name="Download printable quote").wait_for()
        # Activity lives under the folded "More tools" sidebar group. In icon-only
        # (narrow or high-zoom) mode the group header is hidden and every link shows.
        nav_link(page, "Settings").wait_for()  # menu loaded
        more_tools = page.get_by_role("button", name="More tools")
        if more_tools.is_visible() and more_tools.get_attribute("aria-expanded") == "false":
            more_tools.click()
        nav_link(page, "Activity").click()
        page.locator("summary", has_text="System events").click()
        page.get_by_text("The event log passed its consistency check.", exact=False).wait_for()
        if HIGH_ZOOM:
            assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 2"), "activity must fit at high zoom"
        audit_path = profile / "data" / "audit.jsonl"
        original_audit = audit_path.read_bytes()
        try:
            with audit_path.open("ab") as audit_file:
                audit_file.write(b"invalid event\n")
            page.get_by_role("button", name="Check event log consistency").click()
            page.get_by_text("The system event log failed its consistency check.", exact=False).wait_for()
        finally:
            audit_path.write_bytes(original_audit)
        page.get_by_role("button", name="Check event log consistency").click()
        page.get_by_text("The event log passed its consistency check.", exact=False).wait_for()
        nav_link(page, "Settings").click()
        page.get_by_label("Type ENABLE EXTERNAL WRITES to turn on").fill("ENABLE EXTERNAL WRITES")
        page.get_by_role("button", name="Turn on external writes").click()
        page.get_by_role("button", name="Turn off external writes").wait_for()
        assert page.evaluate("async () => (await (await fetch('/api/state', {headers: {authorization: `Bearer ${localStorage.getItem('businessos.session')}`}})).json()).profile.externalWritesEnabled") is True
        unusual_folder = profile / "data" / "..owner-files"
        unusual_folder.mkdir()
        (unusual_folder / "receipt.txt").write_text("test receipt", encoding="utf-8")
        page.get_by_label("Backup password", exact=True).fill("Desktop-backup-password-2026")
        page.get_by_label("Confirm backup password").fill("Different-backup-password-2026")
        page.get_by_role("button", name="Choose where to save backup").click()
        page.get_by_role("alert").get_by_text("The backup passwords do not match.").wait_for()
        page.get_by_label("Confirm backup password").fill("Desktop-backup-password-2026")
        page.get_by_role("button", name="Choose where to save backup").click()
        page.get_by_label("Email address").wait_for(timeout=30000)
        assert (profile / "test-backup.bos").is_file()
        page.get_by_label("Email address").fill("desktop-ui@example.test")
        page.get_by_label("Password", exact=True).fill("Desktop-ui-password-2026")
        page.get_by_role("button", name="Sign in", exact=True).click()
        nav_link(page, "Tasks").click()
        page.get_by_label("Task title").fill("Added after backup")
        page.get_by_role("button", name="Add task").click()
        page.get_by_role("heading", name="Added after backup").wait_for()
        nav_link(page, "Settings").click()
        page.get_by_role("button", name="Sign out", exact=True).click()
        page.get_by_text("Restore from an encrypted backup", exact=True).click()
        page.get_by_text("Restore turns off external writes and clears device sync pairings.", exact=False).wait_for()
        page.get_by_label("Backup password", exact=True).fill("Desktop-backup-password-2026")
        page.get_by_label("Type RESTORE BUSINESSOS DATA").fill("RESTORE BUSINESSOS DATA")
        before_restore_url = page.url
        page.get_by_role("button", name="Choose backup to restore").click()
        page.wait_for_url(lambda url: str(url) != before_restore_url, timeout=30000)
        assert (profile / "data" / "..owner-files" / "receipt.txt").read_text(encoding="utf-8") == "test receipt"
        page.get_by_label("Email address").wait_for(timeout=30000)
        page.get_by_label("Email address").fill("desktop-ui@example.test")
        page.get_by_label("Password", exact=True).fill("Desktop-ui-password-2026")
        page.get_by_role("button", name="Sign in", exact=True).click()
        nav_link(page, "Tasks").click()
        page.get_by_role("heading", name="Follow up after restart").wait_for()
        assert page.get_by_role("heading", name="Added after backup").count() == 0
        nav_link(page, "Customer Relationship Manager").click()
        page.get_by_role("button", name="Leads", exact=True).click()
        page.get_by_role("heading", name="Research prospect: Desktop prospect").wait_for()
        nav_link(page, "Draft Quotations").click()
        page.locator("article", has=page.get_by_role("heading", name="Desktop quote")).get_by_role("button", name="Download printable quote").wait_for()
        previous = list(profile.glob(".data-before-restore-*"))
        assert len(previous) == 1, "previous workspace must be retained"
        assert any("Added after backup" in file.read_text(encoding="utf-8") for file in previous[0].rglob("*.json")), "newer work must remain in the previous workspace"
        nav_link(page, "Settings").click()
        page.get_by_role("button", name="Turn on external writes").wait_for()
        assert page.evaluate("async () => (await (await fetch('/api/state', {headers: {authorization: `Bearer ${localStorage.getItem('businessos.session')}`}})).json()).profile.externalWritesEnabled") is False
        page.get_by_role("button", name="Sign out", exact=True).click()
        stop(process, browser, page)
        process = None
        process, browser, page = launch(playwright, profile)
        page.get_by_label("Email address").fill("desktop-ui@example.test")
        page.get_by_label("Password", exact=True).fill("Desktop-ui-password-2026")
        page.get_by_role("button", name="Sign in", exact=True).click()
        nav_link(page, "Tasks").click()
        page.get_by_role("heading", name="Follow up after restart").wait_for()
        nav_link(page, "Settings").click()
        page.locator("#recovery-current-password").fill("incorrect-password")
        page.get_by_role("button", name="Create recovery code").click()
        page.get_by_role("alert").get_by_text("Current password is incorrect").wait_for()
        assert page.evaluate("Boolean(localStorage.getItem('businessos.session'))")
        page.locator("#recovery-current-password").fill("Desktop-ui-password-2026")
        page.get_by_role("button", name="Create recovery code").click()
        recovery = page.locator("[role=status] code")
        recovery.wait_for()
        recovery_code = recovery.inner_text()
        assert page.get_by_role("button", name="Create recovery code").count() == 0, "the one-time code must not be replaced before the owner acknowledges it"
        page.get_by_role("button", name="I've saved this code").click()
        assert recovery.count() == 0
        page.get_by_role("button", name="Create recovery code").wait_for()
        page.get_by_role("button", name="Sign out", exact=True).click()
        page.get_by_role("button", name="Use a recovery code").click()
        page.get_by_label("Email address").fill("desktop-ui@example.test")
        page.get_by_label("Recovery code").fill(recovery_code)
        page.get_by_label("New password", exact=True).fill("Recovered-ui-password-2026")
        page.get_by_label("Confirm new password").fill("Recovered-ui-password-2026")
        def recovered_with_warning(route):
            response = route.fetch()
            result = response.json()
            result["auditWarning"] = "The data was saved, but the event log could not record this action. Check the event log before continuing."
            route.fulfill(response=response, json=result)
        page.route("**/api/auth/recover", recovered_with_warning)
        page.evaluate("""() => {
          window.__originalRecoverFetch = window.fetch;
          window.fetch = (...args) => String(args[0]) === '/api/auth/recover'
            ? new Promise((resolve, reject) => { window.__releaseRecover = () => window.__originalRecoverFetch(...args).then(resolve, reject); })
            : window.__originalRecoverFetch(...args);
        }""")
        page.get_by_role("button", name="Reset password").click()
        assert page.get_by_role("button", name="Return to sign in", exact=True).is_disabled()
        assert page.get_by_label("Recovery code").is_disabled()
        page.evaluate("window.__releaseRecover()")
        page.get_by_text("Your password was reset.", exact=False).wait_for()
        page.get_by_text("The data was saved, but the event log could not record this action.", exact=False).wait_for()
        page.evaluate("() => { window.fetch = window.__originalRecoverFetch; }")
        page.unroute("**/api/auth/recover")
        replacement_code = page.locator("[role=status] code").inner_text()
        assert replacement_code and replacement_code != recovery_code
        assert page.get_by_role("button", name="Return to sign in", exact=True).count() == 1
        assert page.get_by_text("Restore from an encrypted backup", exact=True).count() == 0
        page.locator("[role=status]").get_by_role("button", name="Return to sign in", exact=True).click()
        page.get_by_label("Email address").fill("desktop-ui@example.test")
        page.get_by_label("Password", exact=True).fill("Recovered-ui-password-2026")
        page.get_by_role("button", name="Sign in", exact=True).click()
        nav_link(page, "Tasks").click()
        page.get_by_role("heading", name="Follow up after restart").wait_for()
        nav_link(page, "Settings").click()
        page.get_by_role("button", name="Sign out", exact=True).click()
        page.get_by_role("button", name="Use a recovery code").click()
        page.get_by_label("Email address").fill("desktop-ui@example.test")
        page.get_by_label("Recovery code").fill(replacement_code)
        page.get_by_label("New password", exact=True).fill("Interrupted-ui-password-2026")
        page.get_by_label("Confirm new password").fill("Interrupted-ui-password-2026")
        def lose_recovery_response(route):
            assert route.fetch().status == 200
            route.abort("failed")
        page.route("**/api/auth/recover", lose_recovery_response, times=1)
        page.get_by_role("button", name="Reset password").click()
        page.get_by_role("alert").get_by_text("We could not confirm whether your password was reset", exact=False).wait_for(timeout=5000)
        page.get_by_role("button", name="Return to sign in", exact=True).click()
        page.get_by_label("Password", exact=True).fill("Interrupted-ui-password-2026")
        page.get_by_role("button", name="Sign in", exact=True).click()
        nav_link(page, "Settings").click()
        page.locator("#recovery-current-password").fill("Interrupted-ui-password-2026")
        page.get_by_role("button", name="Create recovery code").click()
        assert page.locator("[role=status] code").inner_text() != replacement_code
        stop(process, browser, page)
        process = None
        clean_exit = True
    print(f"Electron {'packaged ASAR' if PACKAGED else 'development'} shell test passed: sign-in, recovery code, encrypted backup/restore, and task persistence after restart")
finally:
    if process is not None and process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            pass
    if clean_exit:
        shutil.rmtree(profile)
    else:
        print(f"Test profile retained for inspection: {profile}")
