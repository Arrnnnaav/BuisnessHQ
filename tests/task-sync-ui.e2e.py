"""Exercise experimental task sync in isolated browser sessions or packaged-ASAR Electron shells."""
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from urllib.request import Request, urlopen
from playwright.sync_api import expect, sync_playwright
from sync_electron_harness import assert_no_shell_errors, start_electron

ROOT = Path(__file__).resolve().parent.parent
CHROME = os.environ.get("BUSINESSOS_TEST_CHROME", r"C:\Program Files\Google\Chrome\Application\chrome.exe")
PACKAGED = "--packaged" in sys.argv[1:]
ELECTRON = "--electron" in sys.argv[1:]
if ELECTRON and not PACKAGED:
    raise ValueError("--electron requires --packaged")

def start(root):
    env = {**os.environ, "BUSINESSOS_DATA_ROOT": str(root), "BUSINESSOS_STORAGE": "json", "BUSINESSOS_DESKTOP_MODE": "1", "BUSINESSOS_EXPERIMENTAL_TASK_SYNC": "1", "BUSINESSOS_EXPERIMENTAL_CUSTOMER_SYNC": "0", "HOST": "127.0.0.1", "PORT": "0"}
    if PACKAGED:
        env["ELECTRON_RUN_AS_NODE"] = "1"
        command = [str(ROOT / "dist-desktop/win-unpacked/BusinessOS.exe"), str(ROOT / "dist-desktop/win-unpacked/resources/app.asar/apps/server.mjs")]
    else:
        command = ["node", "apps/server.mjs"]
    process = subprocess.Popen(command, cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    match = re.search(r"http://127\.0\.0\.1:\d+", process.stdout.readline())
    if not match:
        process.terminate()
        raise RuntimeError("Isolated task sync server did not start")
    return process, match.group()

def stop(process):
    if process and process.poll() is None:
        process.terminate()
        process.wait(timeout=15)



with tempfile.TemporaryDirectory(prefix="businessos-task-sync-ui-") as root:
    root_a, root_b = Path(root) / "a", Path(root) / "b"
    processes = []
    try:
        if PACKAGED:
            subprocess.run(["node", "scripts/verify-desktop-package.mjs"], cwd=ROOT, check=True, stdout=subprocess.DEVNULL)
        first, origin = start(root_a / "data" if ELECTRON else root_a); processes.append(first)
        body = json.dumps({"name": "Owner", "email": "task-ui@example.test", "password": "Synthetic-password-123"}).encode()
        with urlopen(Request(f"{origin}/api/auth/register", data=body, headers={"Content-Type": "application/json"}), timeout=10) as response:
            assert response.status == 201
            token = json.load(response)["session"]["token"]
        stop(first)
        shutil.copytree(root_a, root_b, ignore=shutil.ignore_patterns(".businessos.lock", ".businessos.lock-recovery"))
        with sync_playwright() as playwright:
            browsers = []
            pages = []
            if ELECTRON:
                for profile in (root_a, root_b):
                    process, browser, page = start_electron(playwright, profile, task_sync=True)
                    processes.append(process); browsers.append(browser); pages.append(page)
                origin_a, origin_b = [re.match(r"http://127\.0\.0\.1:\d+", page.url).group() for page in pages]
            else:
                server_a, origin_a = start(root_a); processes.append(server_a)
                server_b, origin_b = start(root_b); processes.append(server_b)
                browser = playwright.chromium.launch(executable_path=CHROME, headless=True); browsers.append(browser)
                for address in (origin_a, origin_b):
                    context = browser.new_context(accept_downloads=True)
                    page = context.new_page(); page.add_init_script("window.businessosDesktop = {}")
                    page.goto(address, wait_until="domcontentloaded"); pages.append(page)
            for page in pages:
                page.set_default_timeout(7000)
                page.get_by_label("Email address").fill("task-ui@example.test")
                page.get_by_label("Password", exact=True).fill("Synthetic-password-123")
                page.get_by_role("button", name="Sign in", exact=True).click()
                page.get_by_role("link", name="Settings", exact=True).click()
                page.get_by_role("heading", name="Task sync (experimental)").wait_for()
            a, b = pages
            b.get_by_label("First computer's task pairing ID").fill("computer-a")
            with b.expect_download() as request_download:
                b.get_by_role("button", name="Create task pairing request").click()
            request_path = str(Path(root) / "request.bossync"); request_download.value.save_as(request_path)
            a.get_by_label("This computer's task pairing ID").fill("computer-a")
            a.get_by_label("Task pairing request file").set_input_files(request_path)
            a.get_by_role("button", name="Review task pairing request").click()
            a.get_by_text("The task fingerprint matches this computer.").wait_for()
            a.get_by_label("Task pairing passphrase", exact=True).fill("synthetic pairing password")
            with a.expect_download() as invitation_download:
                a.get_by_role("button", name="Create task invitation").click()
            invitation_path = str(Path(root) / "invitation.bossync"); invitation_download.value.save_as(invitation_path)
            b.get_by_label("Task pairing invitation file").set_input_files(invitation_path)
            b.get_by_label("Task invitation passphrase").fill("synthetic pairing password")
            b.get_by_role("button", name="Accept task invitation").click()
            for page in pages:
                page.get_by_role("button", name="Show task pairing code").click()
                page.get_by_test_id("task-sync-verification-code").wait_for()
            code_a, code_b = [page.get_by_test_id("task-sync-verification-code").inner_text() for page in pages]
            assert code_a == code_b
            for page, code in [(a, code_b), (b, code_a)]:
                page.get_by_label("Task code shown on the other computer").fill(code)
                page.get_by_role("button", name="Confirm task pairing code").click()
                page.get_by_role("heading", name="Exchange tasks").wait_for()
            request = Request(f"{origin_a}/api/tasks", method="POST", data=json.dumps({"title": "Private task from A"}).encode(), headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}"})
            with urlopen(request, timeout=10) as response:
                assert response.status == 201
                task = json.load(response)
            files = []
            for index, page in enumerate(pages):
                with page.expect_download() as exported:
                    page.get_by_role("button", name="Export task transfer").click()
                path = str(Path(root) / f"task-{index}.bossync"); exported.value.save_as(path); files.append(path)
            for page, path in [(a, files[1]), (b, files[0])]:
                page.get_by_label("Task transfer file").set_input_files(path)
                page.get_by_role("button", name="Review task transfer").click()
                page.get_by_role("heading", name="Changes to tasks on this computer").wait_for()
                if page == b:
                    def lose_apply_response(route):
                        assert route.fetch().status == 200
                        route.abort("failed")
                    page.route("**/api/task-sync/receive", lose_apply_response, times=1)
                    page.route("**/api/task-sync/status", lambda route: route.abort("failed"), times=1)
                    page.get_by_role("button", name="Apply reviewed task transfer").click()
                    page.get_by_role("alert").get_by_text("We could not confirm whether the task transfer was applied", exact=False).wait_for()
                    page.get_by_text("Task sync status is unavailable. Retry status before continuing.").wait_for()
                    assert page.get_by_role("button", name="Apply reviewed task transfer").is_disabled()
                    page.get_by_role("button", name="Retry task sync status").click()
                    expect(page.get_by_role("button", name="Apply reviewed task transfer")).to_be_enabled()
                page.get_by_role("button", name="Apply reviewed task transfer").click()
                page.get_by_text("Task transfer applied on this computer.", exact=False).wait_for()
            if ELECTRON:
                for page in pages:
                    page.close()
                for process in processes[-2:]:
                    process.wait(timeout=15)
                    assert process.returncode == 0, "Electron shell did not shut down cleanly before restart"
                assert_no_shell_errors(root_a, root_b)
                pages = []
                for profile in (root_a, root_b):
                    process, browser, page = start_electron(playwright, profile, task_sync=True)
                    processes.append(process); browsers.append(browser); pages.append(page)
                a, b = pages
                origin_a, origin_b = [re.match(r"http://127\.0\.0\.1:\d+", page.url).group() for page in pages]
                for index, page in enumerate(pages):
                    page.set_default_timeout(7000)
                    page.get_by_label("Email address").fill("task-ui@example.test")
                    page.get_by_label("Password", exact=True).fill("Synthetic-password-123")
                    page.get_by_role("button", name="Sign in", exact=True).click()
                    page.get_by_role("link", name="Settings", exact=True).click()
                    page.get_by_text("transfer exported; incoming transfer applied", exact=False).wait_for()
                    with page.expect_download() as downloaded:
                        page.get_by_role("button", name="Download task transfer again").click()
                    path = str(Path(root) / f"restart-retry-{index}.bossync")
                    downloaded.value.save_as(path)
                    assert Path(path).read_bytes() == Path(files[index]).read_bytes(), "restart must retry the exact outgoing transfer"
            proofs = []
            for index, page in enumerate(pages):
                with page.expect_download() as exported:
                    page.get_by_role("button", name="Prepare task checkpoint").click()
                path = str(Path(root) / f"proof-{index}.bossync"); exported.value.save_as(path); proofs.append(path)
            for page, path in [(a, proofs[1]), (b, proofs[0])]:
                page.get_by_label("Task checkpoint from the other computer").set_input_files(path)
                page.get_by_role("button", name="Complete task checkpoint").click()
                page.get_by_text("Task exchange complete on this computer.", exact=False).wait_for()
            b.get_by_role("link", name="Tasks", exact=True).click()
            b.get_by_role("heading", name="Private task from A").wait_for()
            b.get_by_role("link", name="Settings", exact=True).click()
            for address, task_status in [(origin_a, "done"), (origin_b, "dismissed")]:
                change = Request(f"{address}/api/tasks/{task['id']}", method="POST", data=json.dumps({"status": task_status}).encode(), headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}"})
                with urlopen(change, timeout=10) as response:
                    assert response.status == 200
            files = []
            for index, page in enumerate(pages):
                with page.expect_download() as exported:
                    page.get_by_role("button", name="Export task transfer").click()
                path = str(Path(root) / f"conflict-{index}.bossync"); exported.value.save_as(path); files.append(path)
            for page, path in [(a, files[1]), (b, files[0])]:
                page.get_by_label("Task transfer file").set_input_files(path)
                page.get_by_role("button", name="Review task transfer").click()
                page.get_by_role("heading", name="Choose task versions").wait_for()
                page.get_by_label("Version for Private task from A").select_option("local")
                page.get_by_role("button", name="Review selected task changes").click()
                page.get_by_role("heading", name="Changes to tasks on this computer").wait_for()
                page.get_by_role("button", name="Apply reviewed task transfer").click()
                page.get_by_text("Task transfer applied on this computer.", exact=False).wait_for()
            proofs = []
            for index, page in enumerate(pages):
                with page.expect_download() as exported:
                    page.get_by_role("button", name="Prepare task checkpoint").click()
                path = str(Path(root) / f"mismatch-{index}.bossync"); exported.value.save_as(path); proofs.append(path)
            a.get_by_label("Task checkpoint from the other computer").set_input_files(proofs[1])
            a.get_by_role("button", name="Complete task checkpoint").click()
            a.get_by_role("alert").wait_for()
            with a.expect_download() as exported:
                a.get_by_role("button", name="Export task reconciliation").click()
            reconciliation = str(Path(root) / "reconciliation.bossync"); exported.value.save_as(reconciliation)
            b.get_by_label("Review mode").select_option("reconcile")
            b.get_by_label("Task transfer file").set_input_files(reconciliation)
            b.get_by_role("button", name="Review task transfer").click()
            b.get_by_role("heading", name="Choose task versions").wait_for()
            b.get_by_label("Version for Private task from A").select_option("remote")
            b.get_by_role("button", name="Review selected task changes").click()
            b.get_by_role("button", name="Apply reviewed task transfer").click()
            b.get_by_text("Task transfer applied on this computer.", exact=False).wait_for()
            proofs = []
            for index, page in enumerate(pages):
                with page.expect_download() as exported:
                    page.get_by_role("button", name=re.compile(r"Prepare task checkpoint")).click()
                path = str(Path(root) / f"resolved-{index}.bossync"); exported.value.save_as(path); proofs.append(path)
            for page, path in [(a, proofs[1]), (b, proofs[0])]:
                page.get_by_label("Task checkpoint from the other computer").set_input_files(path)
                page.get_by_role("button", name="Complete task checkpoint").click()
                page.get_by_text("Task exchange complete on this computer.", exact=False).wait_for()
            # Activity lives under the folded "More tools" sidebar group. In icon-only
            # (narrow or high-zoom) mode the group header is hidden and every link shows.
            a.get_by_role("link", name="Settings", exact=True).wait_for()  # menu loaded
            more_tools = a.get_by_role("button", name="More tools")
            if more_tools.is_visible() and more_tools.get_attribute("aria-expanded") == "false":
                more_tools.click()
            a.get_by_role("link", name="Activity", exact=True).click()
            a.locator("summary", has_text="System events").click()
            with a.expect_download() as support_download:
                a.get_by_role("button", name="Download support events").click()
            support_path = str(Path(root) / "task-support.json"); support_download.value.save_as(support_path)
            support = json.loads(Path(support_path).read_text(encoding="utf-8"))
            assert any(event["action"] == "task-sync.receive" for event in support["events"])
            assert any(event["action"] == "task-sync.exchange-failed" for event in support["events"])
            assert all(set(event) == {"action", "time"} for event in support["events"])
            assert "Private task from A" not in json.dumps(support)
            if ELECTRON:
                a.get_by_role("link", name="Settings", exact=True).click()
                a.get_by_label("Backup password", exact=True).fill("Synthetic-backup-password-2026")
                a.get_by_label("Confirm backup password").fill("Synthetic-backup-password-2026")
                a.get_by_role("button", name="Choose where to save backup").click()
                a.get_by_label("Email address").wait_for(timeout=30000)
                assert (root_a / "sync-test-backup.bos").is_file()
                a.get_by_text("Restore from an encrypted backup", exact=True).click()
                a.get_by_label("Backup password", exact=True).fill("Synthetic-backup-password-2026")
                a.get_by_label("Type RESTORE BUSINESSOS DATA").fill("RESTORE BUSINESSOS DATA")
                before_restore = a.url
                a.get_by_role("button", name="Choose backup to restore").click()
                a.wait_for_url(lambda url: str(url) != before_restore, timeout=30000)
                a.get_by_label("Email address").fill("task-ui@example.test")
                a.get_by_label("Password", exact=True).fill("Synthetic-password-123")
                a.get_by_role("button", name="Sign in", exact=True).click()
                a.get_by_role("link", name="Settings", exact=True).click()
                a.get_by_role("heading", name="Task sync (experimental)").wait_for()
                restored = a.evaluate("""async () => {
                  const headers = {authorization: `Bearer ${localStorage.getItem('businessos.session')}`};
                  return {status: await (await fetch('/api/task-sync/status', {headers})).json(), tasks: await (await fetch('/api/tasks', {headers})).json()};
                }""")
                assert restored["status"]["pairs"] == [], "restore must clear old task pairings"
                assert any(item["id"] == task["id"] and item["title"] == "Private task from A" for item in restored["tasks"]), "restore must retain the task"
                assert b.get_by_role("heading", name="Exchange tasks").is_visible(), "the other computer remains paired locally"
                for page in pages:
                    page.close()
                for process in processes[-2:]:
                    process.wait(timeout=15)
                    assert process.returncode == 0, "Electron shell did not shut down cleanly"
                assert_no_shell_errors(root_a, root_b)
            for browser in browsers:
                browser.close()
        print(f"experimental {'Electron packaged ASAR' if ELECTRON else 'packaged ASAR' if PACKAGED else 'source'} task sync UI passed: pairing, reviewed exchange, conflicts, reconciliation and checkpoints")
    finally:
        for process in processes:
            stop(process)
