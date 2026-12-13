"""Exercise experimental customer sync in isolated browsers or packaged-ASAR Electron shells."""
import json
import base64
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from playwright.sync_api import expect, sync_playwright
from sync_electron_harness import assert_no_shell_errors, start_electron

ROOT = Path(__file__).resolve().parent.parent
CHROME = os.environ.get("BUSINESSOS_TEST_CHROME", r"C:\Program Files\Google\Chrome\Application\chrome.exe")
PACKAGED = "--packaged" in sys.argv[1:]
ELECTRON = "--electron" in sys.argv[1:]
if ELECTRON and not PACKAGED:
    raise ValueError("--electron requires --packaged")

def start(root):
    env = {**os.environ, "BUSINESSOS_DATA_ROOT": str(root), "BUSINESSOS_STORAGE": "json", "BUSINESSOS_DESKTOP_MODE": "1", "BUSINESSOS_EXPERIMENTAL_CUSTOMER_SYNC": "1", "HOST": "127.0.0.1", "PORT": "0"}
    if PACKAGED:
        executable = ROOT / "dist-desktop" / "win-unpacked" / "BusinessOS.exe"
        server = ROOT / "dist-desktop" / "win-unpacked" / "resources" / "app.asar" / "apps" / "server.mjs"
        env["ELECTRON_RUN_AS_NODE"] = "1"
        command = [str(executable), str(server)]
    else:
        command = ["node", "apps/server.mjs"]
    process = subprocess.Popen(command, cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    line = process.stdout.readline()
    match = re.search(r"http://127\.0\.0\.1:\d+", line)
    if not match:
        process.terminate()
        raise RuntimeError("Isolated server did not start")
    return process, match.group()

def stop(process):
    if process and process.poll() is None:
        process.terminate()
        process.wait(timeout=15)

with tempfile.TemporaryDirectory(prefix="businessos-sync-ui-") as root:
    root_a, root_b = Path(root) / "a", Path(root) / "b"
    processes = []
    try:
        if PACKAGED:
            subprocess.run(["node", "scripts/verify-desktop-package.mjs"], cwd=ROOT, check=True, stdout=subprocess.DEVNULL)
        first, origin = start(root_a / "data" if ELECTRON else root_a)
        processes.append(first)
        body = json.dumps({"name": "Owner", "email": "sync-ui@example.test", "password": "Synthetic-password-123"}).encode()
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
                    process, browser, page = start_electron(playwright, profile, customer_sync=True)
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
                page.get_by_label("Email address").fill("sync-ui@example.test")
                page.get_by_label("Password", exact=True).fill("Synthetic-password-123")
                page.get_by_role("button", name="Sign in", exact=True).click()
                page.get_by_role("link", name="Settings", exact=True).click()
                page.get_by_role("heading", name="Customer sync (experimental)").wait_for()
            a, b = pages
            b.get_by_label("First computer's pairing ID").fill("computer-a")
            b.get_by_label("Include projects").check()
            with b.expect_download() as request_download:
                b.get_by_role("button", name="Create pairing request").click()
            request_path = str(Path(root) / "request.bossync"); request_download.value.save_as(request_path)
            a.get_by_label("This computer's pairing ID").fill("computer-a")
            a.get_by_label("Pairing request file").set_input_files(request_path)
            a.get_by_role("button", name="Review pairing request").click()
            a.get_by_text("Projects are included.", exact=True).wait_for()
            assert a.get_by_role("button", name="Create pairing invitation").is_disabled()
            a.get_by_label("I agree to include projects").check()
            a.get_by_label("Pairing passphrase", exact=True).fill("Synthetic pairing passphrase")
            def interrupted_invitation(route):
                response = route.fetch()
                assert response.status == 200
                route.fulfill(status=503, content_type="application/json", body=json.dumps({"error": "Connection interrupted after saving"}))
            a.route("**/api/customer-sync/invite", interrupted_invitation)
            a.get_by_role("button", name="Create pairing invitation").click()
            a.get_by_role("alert").get_by_text("Connection interrupted after saving").wait_for()
            a.unroute("**/api/customer-sync/invite")
            a.reload(wait_until="domcontentloaded")
            a.get_by_role("heading", name="Customer sync (experimental)").wait_for()
            a.locator("summary", has_text="Download invitation again").click()
            a.get_by_label("Original pairing passphrase").fill("Wrong pairing passphrase")
            a.get_by_role("button", name="Download invitation again").click()
            a.get_by_role("alert").get_by_text("Pairing invitation authentication failed").wait_for()
            a.get_by_label("Original pairing passphrase").fill("Synthetic pairing passphrase")
            with a.expect_download() as retried_download:
                a.get_by_role("button", name="Download invitation again").click()
            invitation_path = str(Path(root) / "invitation.bossync"); retried_download.value.save_as(invitation_path)
            a.get_by_label("Original pairing passphrase").fill("Synthetic pairing passphrase")
            with a.expect_download() as repeated_download:
                a.get_by_role("button", name="Download invitation again").click()
            retry_path = str(Path(root) / "retry.bossync"); repeated_download.value.save_as(retry_path)
            assert Path(invitation_path).read_bytes() == Path(retry_path).read_bytes()
            b.get_by_label("Pairing invitation file").set_input_files(invitation_path)
            b.get_by_label("Invitation passphrase").fill("Synthetic pairing passphrase")
            b.get_by_role("button", name="Accept pairing invitation").click()
            code_a = a.locator("[data-testid='sync-verification-code']").inner_text()
            code_b = b.locator("[data-testid='sync-verification-code']").inner_text()
            assert code_a == code_b
            b.get_by_label("Code shown on the other computer").fill("0000-0000-0000")
            b.get_by_role("button", name="Confirm matching code").click()
            b.get_by_role("alert").get_by_text("Customer pairing code does not match").wait_for()
            for page, code in [(a, code_b), (b, code_a)]:
                page.get_by_label("Code shown on the other computer").fill(code)
                page.get_by_role("button", name="Confirm matching code").click()
                page.get_by_text("Pairing confirmed on this computer.", exact=True).first.wait_for()
            def post(address, path, data):
                request = Request(f"{address}{path}", data=json.dumps(data).encode(), headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}"})
                with urlopen(request, timeout=10) as response:
                    return response.status, json.load(response)
            for address in [origin_a, origin_b]:
                assert post(address, "/api/apps/crm/install", {})[0] == 201
                assert post(address, "/api/apps/projects/install", {})[0] == 201
            status, customer = post(origin_a, "/api/customer-work/contacts", {"name": "Browser sync customer"})
            assert status == 201
            assert post(origin_a, "/api/customer-work/projects", {"title": "Browser sync project", "contactId": customer["id"]})[0] == 201
            transfers = []
            for index, page in enumerate([a, b]):
                with page.expect_download() as exported:
                    page.get_by_role("button", name="Export customer transfer").click()
                path = str(Path(root) / f"snapshot-{index}.bossync"); exported.value.save_as(path); transfers.append(path)
            for page, path in [(a, transfers[1]), (b, transfers[0])]:
                page.get_by_label("Customer transfer file").set_input_files(path)
                page.get_by_role("button", name="Review transfer").click()
                page.get_by_role("heading", name="Changes to this computer").wait_for()
                if page == b:
                    page.get_by_text("Browser sync project", exact=True).wait_for()
                if page == a:
                    def error_after_initial_receive(route):
                        assert route.fetch().status == 200
                        route.fulfill(status=503, content_type="application/json", body='{"error":"Service unavailable"}')
                    page.route("**/api/customer-sync/receive", error_after_initial_receive, times=1)
                    page.get_by_role("button", name="Apply reviewed transfer").click()
                    page.get_by_text(re.compile(r"The connection was interrupted\. The server reports an incoming transfer was applied|We could not confirm whether the customer transfer was applied")).wait_for(timeout=10000)
                    page.get_by_text("incoming transfer applied", exact=False).first.wait_for()
                    continue
                page.route("**/api/customer-sync/receive", lambda route: route.fulfill(status=503, content_type="application/json", body='{"error":"Service unavailable"}'), times=1)
                page.get_by_role("button", name="Apply reviewed transfer").click()
                page.get_by_role("alert").get_by_text("We could not confirm whether the customer transfer was applied", exact=False).wait_for()
                expect(page.get_by_role("button", name="Apply reviewed transfer")).to_be_enabled()
                page.get_by_role("button", name="Apply reviewed transfer").click()
                page.get_by_text("Customer transfer applied on this computer.", exact=False).wait_for()
            if ELECTRON:
                for page in pages:
                    page.close()
                for process in processes[-2:]:
                    process.wait(timeout=15)
                    assert process.returncode == 0, "Electron shell did not shut down cleanly before restart"
                assert_no_shell_errors(root_a, root_b)
                pages = []
                for profile in (root_a, root_b):
                    process, browser, page = start_electron(playwright, profile, customer_sync=True)
                    processes.append(process); browsers.append(browser); pages.append(page)
                a, b = pages
                origin_a, origin_b = [re.match(r"http://127\.0\.0\.1:\d+", page.url).group() for page in pages]
                for index, page in enumerate(pages):
                    page.set_default_timeout(7000)
                    page.get_by_label("Email address").fill("sync-ui@example.test")
                    page.get_by_label("Password", exact=True).fill("Synthetic-password-123")
                    page.get_by_role("button", name="Sign in", exact=True).click()
                    page.get_by_role("link", name="Settings", exact=True).click()
                    page.get_by_text("transfer exported; incoming transfer applied", exact=False).wait_for()
                    with page.expect_download() as downloaded:
                        page.get_by_role("button", name="Download transfer again").click()
                    path = str(Path(root) / f"restart-retry-{index}.bossync")
                    downloaded.value.save_as(path)
                    assert Path(path).read_bytes() == Path(transfers[index]).read_bytes(), "restart must retry the exact outgoing transfer"
            proofs = []
            for index, page in enumerate([a, b]):
                with page.expect_download() as exported:
                    page.get_by_role("button", name="Prepare checkpoint").click()
                path = str(Path(root) / f"checkpoint-{index}.bossync"); exported.value.save_as(path); proofs.append(path)
            for page, path in [(a, proofs[1]), (b, proofs[0])]:
                page.get_by_label("Checkpoint file from the other computer").set_input_files(path)
                page.get_by_role("button", name="Complete checkpoint").click()
                page.get_by_text("Exchange complete on this computer.", exact=False).wait_for()
            req = Request(f"{origin_b}/api/customer-work/projects", headers={"Authorization": f"Bearer {token}"})
            with urlopen(req, timeout=10) as response:
                project_b = next(item for item in json.load(response) if item["title"] == "Browser sync project")
            def update_project(address, record, title):
                request = Request(f"{address}/api/customer-work/projects/{record['id']}", method="PUT", data=json.dumps({"revision": record["revision"], "title": title}).encode(), headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}"})
                with urlopen(request, timeout=10) as response:
                    assert response.status == 200
            update_project(origin_a, project_b, "Conflict from A")
            update_project(origin_b, project_b, "Conflict from B")
            conflict_files = []
            for index, page in enumerate([a, b]):
                with page.expect_download() as exported:
                    page.get_by_role("button", name="Export customer transfer").click()
                path = str(Path(root) / f"conflict-{index}.bossync"); exported.value.save_as(path); conflict_files.append(path)
            for page, path, label, selection in [(a, conflict_files[1], "Version for Conflict from A", "local"), (b, conflict_files[0], "Version for Conflict from B", "remote")]:
                page.get_by_label("Customer transfer file").set_input_files(path)
                page.get_by_role("button", name="Review transfer").click()
                page.get_by_role("heading", name="Choose which version to keep").wait_for()
                assert page.get_by_role("button", name="Review selected changes").is_disabled()
                page.get_by_label(label).select_option(selection)
                page.get_by_role("button", name="Review selected changes").click()
                page.get_by_role("heading", name="Changes to this computer").wait_for()
                page.get_by_role("button", name="Apply reviewed transfer").click()
                page.get_by_text("Customer transfer applied on this computer.", exact=False).wait_for()
            conflict_proofs = []
            for index, page in enumerate([a, b]):
                with page.expect_download() as exported:
                    page.get_by_role("button", name="Prepare checkpoint").click()
                path = str(Path(root) / f"conflict-checkpoint-{index}.bossync"); exported.value.save_as(path); conflict_proofs.append(path)
            for page, path in [(a, conflict_proofs[1]), (b, conflict_proofs[0])]:
                page.get_by_label("Checkpoint file from the other computer").set_input_files(path)
                page.get_by_role("button", name="Complete checkpoint").click()
                page.get_by_text("Exchange complete on this computer.", exact=False).wait_for()
            with urlopen(req, timeout=10) as response:
                assert any(item["title"] == "Conflict from A" for item in json.load(response))
            with urlopen(req, timeout=10) as response:
                before_late_edit = next(item for item in json.load(response) if item["title"] == "Conflict from A")
            update_project(origin_a, before_late_edit, "Before export")
            status, linked_customer = post(origin_a, "/api/customer-work/contacts", {"name": "Linked customer"})
            assert status == 201
            late_files = []
            for index, page in enumerate([a, b]):
                with page.expect_download() as exported:
                    page.get_by_role("button", name="Export customer transfer").click()
                path = str(Path(root) / f"late-{index}.bossync"); exported.value.save_as(path); late_files.append(path)
            for page, path in [(a, late_files[1]), (b, late_files[0])]:
                page.get_by_label("Customer transfer file").set_input_files(path)
                page.get_by_role("button", name="Review transfer").click()
                page.get_by_role("heading", name="Changes to this computer").wait_for()
                page.get_by_role("button", name="Apply reviewed transfer").click()
                page.get_by_text("Customer transfer applied on this computer.", exact=False).wait_for()
            with urlopen(req, timeout=10) as response:
                after_export = next(item for item in json.load(response) if item["title"] == "Before export")
            update_project(origin_b, after_export, "Changed after export")
            b.locator("summary", has_text="Resolve remaining differences").click()
            with b.expect_download() as exported:
                b.get_by_role("button", name="Export reconciliation transfer").click()
            reconcile_path = str(Path(root) / "reconcile.bossync"); exported.value.save_as(reconcile_path)
            a.locator("summary", has_text="Resolve remaining differences").click()
            a.get_by_label("Reconciliation transfer file").set_input_files(reconcile_path)
            a.get_by_role("button", name="Review reconciliation", exact=True).click()
            a.get_by_role("heading", name="Choose versions for remaining differences").wait_for()
            assert a.get_by_role("button", name="Review reconciliation choices").is_disabled()
            a.get_by_label("Reconciliation version for Before export").select_option("remote")
            a.get_by_role("button", name="Review reconciliation choices").click()
            a.get_by_role("heading", name="Changes after reconciliation").wait_for()
            a.get_by_text("Changed after export", exact=True).first.wait_for()
            a.get_by_role("button", name="Apply reviewed reconciliation").click()
            a.get_by_text("Reconciliation applied on this computer.", exact=False).wait_for()
            final_proofs = []
            for index, page in enumerate([a, b]):
                with page.expect_download() as exported:
                    page.get_by_role("button", name="Prepare checkpoint").click()
                path = str(Path(root) / f"final-checkpoint-{index}.bossync"); exported.value.save_as(path); final_proofs.append(path)
            for page, path in [(a, final_proofs[1]), (b, final_proofs[0])]:
                page.get_by_label("Checkpoint file from the other computer").set_input_files(path)
                page.get_by_role("button", name="Complete checkpoint").click()
                page.get_by_text("Exchange complete on this computer.", exact=False).wait_for()
            delete = Request(f"{origin_a}/api/customer-work/contacts/{linked_customer['id']}", method="DELETE", data=json.dumps({"revision": linked_customer["revision"]}).encode(), headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}"})
            with urlopen(delete, timeout=10) as response:
                assert response.status == 200
            status, linked_project = post(origin_b, "/api/customer-work/projects", {"title": "Linked project", "contactId": linked_customer["id"]})
            assert status == 201
            linked_files = []
            for index, page in enumerate([a, b]):
                with page.expect_download() as exported:
                    page.get_by_role("button", name="Export customer transfer").click()
                path = str(Path(root) / f"linked-{index}.bossync"); exported.value.save_as(path); linked_files.append(path)
            encoded = base64.b64encode(Path(linked_files[1]).read_bytes()).decode()
            selected_remote = [{"id": linked_customer["id"], "side": "remote"}, {"id": linked_project["id"], "side": "remote"}]
            _, reviewed = post(origin_a, "/api/customer-sync/review", {"transfer": encoded, "relationshipChoices": selected_remote})
            changed_choices = [{**item, "side": "local"} for item in selected_remote]
            try:
                post(origin_a, "/api/customer-sync/receive", {"transfer": encoded, "reviewToken": reviewed["reviewToken"], "selectionToken": reviewed["relationshipSelectionToken"], "relationshipChoices": changed_choices})
                raise AssertionError("Unreviewed linked-record choices must not be applied")
            except HTTPError as error:
                assert error.code == 400
            for page, path, side in [(a, linked_files[1], "remote"), (b, linked_files[0], "local")]:
                page.get_by_label("Customer transfer file").set_input_files(path)
                page.get_by_role("button", name="Review transfer").click()
                page.get_by_role("heading", name="Resolve linked-record conflicts").wait_for()
                customer_card = page.locator(".card", has=page.get_by_label(re.compile(r"Linked-record version for Linked customer")))
                assert customer_card.locator("dt", has_text="Name").count() >= 1, "customer fields should be presented with readable labels"
                assert customer_card.locator("pre").count() == 0, "review should not require reading raw JSON"
                assert page.get_by_role("button", name="Review linked-record choices").is_disabled()
                if page == a:
                    page.get_by_label(re.compile(r"Linked-record version for Linked customer")).select_option("local")
                    page.get_by_label(re.compile(r"Linked-record version for Linked project")).select_option("remote")
                    page.get_by_role("button", name="Review linked-record choices").click()
                    page.get_by_role("alert").get_by_text("Those choices still leave linked records", exact=False).wait_for()
                    assert page.get_by_role("button", name="Apply reviewed transfer").count() == 0
                page.get_by_label(re.compile(r"Linked-record version for Linked customer")).select_option(side)
                page.get_by_label(re.compile(r"Linked-record version for Linked project")).select_option(side)
                page.get_by_role("button", name="Review linked-record choices").click()
                page.get_by_role("heading", name="Changes to this computer").wait_for()
                if page == a:
                    def lose_receive_response(route):
                        response = route.fetch()
                        assert response.status == 200
                        route.abort("failed")
                    page.route("**/api/customer-sync/receive", lose_receive_response, times=1)
                    page.get_by_role("button", name="Apply reviewed transfer").click()
                    page.get_by_text(re.compile(r"The connection was interrupted\. The server reports an incoming transfer was applied|We could not confirm whether the customer transfer was applied")).wait_for(timeout=10000)
                    page.get_by_text("incoming transfer applied", exact=False).first.wait_for()
                    continue
                page.route("**/api/customer-sync/receive", lambda route: route.abort("failed"), times=1)
                page.route("**/api/customer-sync/status", lambda route: route.abort("failed"), times=2)
                page.get_by_role("button", name="Apply reviewed transfer").click()
                page.get_by_role("alert").wait_for()
                page.get_by_text("Customer sync status is unavailable. Retry status before continuing.").wait_for()
                assert page.get_by_role("button", name="Apply reviewed transfer").is_disabled()
                page.get_by_role("button", name="Retry sync status").click()
                expect(page.get_by_role("button", name="Apply reviewed transfer")).to_be_enabled()
                with page.expect_response(lambda response: "/api/customer-sync/receive" in response.url) as applied:
                    page.get_by_role("button", name="Apply reviewed transfer").click()
                page.get_by_text("Customer transfer applied on this computer.", exact=False).wait_for()
                applied_request = applied.value.request.post_data_json
                origin = origin_a if page == a else origin_b
                assert post(origin, "/api/customer-sync/receive", applied_request)[1]["alreadyApplied"] is True
                try:
                    post(origin, "/api/customer-sync/receive", {**applied_request, "selectionToken": "wrong"})
                    raise AssertionError("Retry must match the reviewed linked-record selection")
                except HTTPError as error:
                    assert error.code == 400
            linked_proofs = []
            for index, page in enumerate([a, b]):
                with page.expect_download() as exported:
                    page.get_by_role("button", name="Prepare checkpoint").click()
                path = str(Path(root) / f"linked-checkpoint-{index}.bossync"); exported.value.save_as(path); linked_proofs.append(path)
            for page, path in [(a, linked_proofs[1]), (b, linked_proofs[0])]:
                page.get_by_label("Checkpoint file from the other computer").set_input_files(path)
                page.get_by_role("button", name="Complete checkpoint").click()
                page.get_by_text("Exchange complete on this computer.", exact=False).wait_for()
            a.locator("summary", has_text="Disconnect this computer").click()
            a.get_by_label("Type DISCONNECT to continue").fill("DISCONNECT")
            a.get_by_role("button", name="Disconnect pairing").click()
            a.get_by_text("Pairing disconnected on this computer.", exact=True).wait_for()
            b.get_by_text("Pairing confirmed on this computer.", exact=True).first.wait_for()
            a.get_by_label("First computer's pairing ID").fill("computer-b")
            with a.expect_download():
                a.get_by_role("button", name="Create pairing request").click()
            a.get_by_role("button", name="Cancel pairing request").click()
            a.get_by_text("Pairing request canceled.", exact=True).wait_for()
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
            support_path = str(Path(root) / "sync-support.json")
            support_download.value.save_as(support_path)
            support = json.loads(Path(support_path).read_text(encoding="utf-8"))
            assert any(event["action"] == "customer-sync.receive" for event in support["events"])
            assert any(event["action"] == "customer-sync.exchange-failed" for event in support["events"])
            assert all(set(event) == {"action", "time"} for event in support["events"])
            assert "Linked customer" not in json.dumps(support) and "Linked project" not in json.dumps(support)
            if ELECTRON:
                before_backup = b.evaluate("""async () => {
                  const headers = {authorization: `Bearer ${localStorage.getItem('businessos.session')}`};
                  return {status: await (await fetch('/api/customer-sync/status', {headers})).json(), projects: await (await fetch('/api/customer-work/projects', {headers})).json()};
                }""")
                assert before_backup["status"]["state"] == "paired" and before_backup["projects"]
                b.get_by_label("Backup password", exact=True).fill("Synthetic-backup-password-2026")
                b.get_by_label("Confirm backup password").fill("Synthetic-backup-password-2026")
                b.get_by_role("button", name="Choose where to save backup").click()
                b.get_by_label("Email address").wait_for(timeout=30000)
                assert (root_b / "sync-test-backup.bos").is_file()
                b.get_by_text("Restore from an encrypted backup", exact=True).click()
                b.get_by_label("Backup password", exact=True).fill("Synthetic-backup-password-2026")
                b.get_by_label("Type RESTORE BUSINESSOS DATA").fill("RESTORE BUSINESSOS DATA")
                before_restore = b.url
                b.get_by_role("button", name="Choose backup to restore").click()
                b.wait_for_url(lambda url: str(url) != before_restore, timeout=30000)
                b.get_by_label("Email address").fill("sync-ui@example.test")
                b.get_by_label("Password", exact=True).fill("Synthetic-password-123")
                b.get_by_role("button", name="Sign in", exact=True).click()
                b.get_by_role("link", name="Settings", exact=True).click()
                b.get_by_role("heading", name="Customer sync (experimental)").wait_for()
                restored = b.evaluate("""async () => {
                  const headers = {authorization: `Bearer ${localStorage.getItem('businessos.session')}`};
                  return {status: await (await fetch('/api/customer-sync/status', {headers})).json(), projects: await (await fetch('/api/customer-work/projects', {headers})).json()};
                }""")
                assert restored["status"]["state"] == "unpaired", "restore must clear old customer pairings"
                assert restored["projects"] == before_backup["projects"], "restore must preserve customer projects"
                for page in pages:
                    page.close()
                for process in processes[-2:]:
                    process.wait(timeout=15)
                    assert process.returncode == 0, "Electron shell did not shut down cleanly"
                assert_no_shell_errors(root_a, root_b)
            for browser in browsers:
                browser.close()
        print(f"experimental {'Electron packaged ASAR' if ELECTRON else 'packaged ASAR' if PACKAGED else 'source'} customer sync UI passed: pairing, exchange, conflicts, reconciliation and checkpoints")
    finally:
        for process in processes:
            stop(process)
