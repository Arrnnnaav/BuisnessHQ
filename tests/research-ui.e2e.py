"""Exercise research imports in an isolated local workspace; requires Python Playwright and Chrome."""

import json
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
CHROME = os.environ.get(
    "BUSINESSOS_TEST_CHROME", r"C:\Program Files\Google\Chrome\Application\chrome.exe"
)
PACKAGED = "--packaged" in sys.argv[1:]

with tempfile.TemporaryDirectory(prefix="businessos-research-ui-") as root:
    env = {
        **os.environ,
        "BUSINESSOS_DATA_ROOT": root,
        "HOST": "127.0.0.1",
        "PORT": "0",
        "BUSINESSOS_STORAGE": "json",
    }
    if PACKAGED:
        subprocess.run(
            ["node", "scripts/verify-desktop-package.mjs"],
            cwd=ROOT,
            check=True,
            stdout=subprocess.DEVNULL,
        )
        env["ELECTRON_RUN_AS_NODE"] = "1"
        executable = ROOT / "dist-desktop" / "win-unpacked" / "BusinessOS.exe"
        server = (
            ROOT
            / "dist-desktop"
            / "win-unpacked"
            / "resources"
            / "app.asar"
            / "apps"
            / "server.mjs"
        )
        command = [str(executable), str(server)]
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
        line = process.stdout.readline()
        match = re.search(r"http://127\.0\.0\.1:\d+", line)
        if not match:
            raise RuntimeError("Isolated server did not report a listening address")
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path=CHROME, headless=True)
            page = browser.new_page(timezone_id="America/Los_Angeles")
            pending_dialog = []
            dialog_errors = []

            def settle_dialog(timeout_ms=5000):
                # A dialog raised by navigation (e.g. browser back) can arrive just after the
                # action returns on a slow machine; keep the event loop running until it does.
                waited = 0
                while pending_dialog and waited < timeout_ms:
                    page.wait_for_timeout(100)
                    waited += 100

            def expect_dialog(handler):
                settle_dialog()
                assert not pending_dialog, "A previously expected dialog did not appear"

                def wrapped(dialog):
                    pending_dialog.clear()
                    try:
                        handler(dialog)
                    except Exception as error:
                        dialog_errors.append(str(error))
                        try:
                            dialog.dismiss()
                        except Exception:
                            pass

                pending_dialog.append(wrapped)
                page.once("dialog", wrapped)

            page.add_init_script("window.businessosDesktop = {}")
            integrity_checks = []

            def audit_integrity(route):
                integrity_checks.append(True)
                if len(integrity_checks) == 5:
                    route.abort("failed")
                else:
                    route.fulfill(
                        status=200,
                        content_type="application/json",
                        body=json.dumps(
                            {
                                "status": "inconsistent"
                                if len(integrity_checks) in (1, 3)
                                else "consistent"
                            }
                        ),
                    )

            page.route("**/api/audit/integrity", audit_integrity)
            page.route(
                "**/api/crm/research-search",
                lambda route: route.fulfill(
                    status=200,
                    content_type="application/json",
                    body=json.dumps(
                        {
                            "results": [
                                {
                                    "title": "Public source",
                                    "url": "https://example.test/research",
                                    "snippet": "Review this source",
                                }
                            ],
                            "auditWarning": "The search completed, but the event log could not record it. Check the event log before continuing.",
                        }
                    ),
                ),
            )
            page.route(
                "**/api/auth/status",
                lambda route: route.fulfill(
                    status=200, content_type="application/json", body="{}"
                ),
                times=1,
            )
            page_errors = []
            page.on("pageerror", lambda error: page_errors.append(str(error)))
            page.goto(match.group(), wait_until="domcontentloaded")
            page.get_by_role("alert").get_by_text(
                "The workspace could not be reached."
            ).wait_for()
            assert page.get_by_role("button", name="Create workspace").count() == 0
            page.get_by_role("button", name="Try again").click()
            page.get_by_label("Your name").fill("Test Owner")
            page.get_by_label("Email address").fill("research-ui@example.test")
            page.get_by_label("Password", exact=True).fill("Research-ui-password-2026")

            def lose_registration_response(route):
                assert route.fetch().status == 201
                route.abort("failed")

            page.route("**/api/auth/register", lose_registration_response, times=1)
            page.get_by_role("button", name="Create workspace").click()
            page.get_by_role("alert").get_by_text(
                "We could not confirm whether the workspace was created", exact=False
            ).wait_for(timeout=5000)
            page.route(
                "**/api/auth/login",
                lambda route: route.fulfill(
                    status=200, content_type="application/json", body='{"session":{}}'
                ),
                times=1,
            )
            page.get_by_role("button", name="Sign in", exact=True).click()
            page.get_by_role("alert").get_by_text(
                "Sign-in response was incomplete", exact=False
            ).wait_for(timeout=5000)
            assert not page.evaluate(
                "Boolean(localStorage.getItem('businessos.session'))"
            )
            page.evaluate("""() => {
              window.__originalStorageSet = Storage.prototype.setItem;
              Storage.prototype.setItem = function (key, value) {
                if (key === 'businessos.session') throw new Error('Synthetic storage failure');
                return window.__originalStorageSet.call(this, key, value);
              };
            }""")
            page.route(
                "**/api/auth/login",
                lambda route: route.fulfill(
                    status=200,
                    content_type="application/json",
                    body=json.dumps({"session": {"token": "a" * 43}}),
                ),
                times=1,
            )
            page.get_by_role("button", name="Sign in", exact=True).click()
            page.get_by_role("alert").get_by_text(
                "Sign-in could not be saved on this computer", exact=False
            ).wait_for(timeout=5000)
            assert page.get_by_role("link", name="Settings", exact=True).count() == 0
            assert not page.evaluate(
                "Boolean(localStorage.getItem('businessos.session'))"
            )
            page.evaluate(
                "() => { Storage.prototype.setItem = window.__originalStorageSet; }"
            )
            page.get_by_role("button", name="Sign in", exact=True).click()
            page.get_by_text(
                "Create a recovery code before you need it.", exact=False
            ).wait_for()
            page.goto(f"{match.group()}/business-profile")
            page.locator("summary", has_text="More details").click()
            page.get_by_label("Legal business name").fill(
                "Example Printer Private Limited"
            )
            page.get_by_label("Street address").fill("42 Example Street")
            page.get_by_label("Postal code").fill("123456")
            page.get_by_role("button", name="Save profile").click()
            page.get_by_text("Profile saved", exact=True).wait_for()
            page.goto(match.group())
            page.get_by_text(
                "Create a recovery code before you need it.", exact=False
            ).wait_for()
            page.route(
                "**/api/state",
                lambda route: route.fulfill(
                    status=503,
                    content_type="application/json",
                    body=json.dumps({"error": "Synthetic safety load failure"}),
                ),
            )
            page.get_by_role("link", name="Set up recovery in Settings").click()
            safety_card = page.locator(
                "div.card", has=page.get_by_role("heading", name="Safety and privacy")
            )
            safety_card.get_by_role("alert").get_by_text(
                "Synthetic safety load failure"
            ).wait_for()
            assert "Unknown" in safety_card.inner_text()
            assert (
                safety_card.get_by_role(
                    "button", name="Turn on external writes"
                ).count()
                == 0
            )
            page.unroute("**/api/state")
            page.route(
                "**/api/state",
                lambda route: route.fulfill(
                    status=200,
                    content_type="application/json",
                    body=json.dumps({"profile": {}}),
                ),
            )
            page.evaluate("""() => {
              window.__originalSafetyFetch = window.fetch;
              window.fetch = (...args) => String(args[0]) === '/api/state'
                ? new Promise((resolve, reject) => { window.__releaseSafety = () => window.__originalSafetyFetch(...args).then(resolve, reject); })
                : window.__originalSafetyFetch(...args);
            }""")
            safety_card.get_by_role("button", name="Retry safety settings").click()
            assert safety_card.get_by_role(
                "button", name="Checking safety settings…"
            ).is_disabled()
            page.evaluate("window.__releaseSafety()")
            safety_card.get_by_role("alert").get_by_text(
                "Safety settings could not be verified."
            ).wait_for()
            page.evaluate("window.fetch = window.__originalSafetyFetch")
            assert "Unknown" in safety_card.inner_text()
            page.unroute("**/api/state")
            safety_card.get_by_role("button", name="Retry safety settings").click()
            safety_card.get_by_role("button", name="Turn on external writes").wait_for()
            page.route(
                "**/api/safety",
                lambda route: route.fulfill(
                    status=503,
                    content_type="application/json",
                    body=json.dumps({"error": "Synthetic write failure"}),
                ),
            )
            safety_card.get_by_label("Type ENABLE EXTERNAL WRITES to turn on").fill(
                "ENABLE EXTERNAL WRITES"
            )
            safety_card.get_by_role("button", name="Turn on external writes").click()
            safety_card.get_by_role("alert").get_by_text(
                "Synthetic write failure", exact=False
            ).wait_for()
            assert "Unknown" in safety_card.inner_text()
            page.unroute("**/api/safety")
            safety_card.get_by_role("button", name="Retry safety settings").click()
            safety_card.get_by_role("button", name="Turn on external writes").wait_for()
            page.route(
                "**/api/safety",
                lambda route: route.fulfill(
                    status=200,
                    content_type="application/json",
                    body=json.dumps(
                        {"environment": "development", "externalWritesEnabled": False}
                    ),
                ),
            )
            safety_card.get_by_role("button", name="Turn on external writes").click()
            safety_card.get_by_role("alert").get_by_text(
                "Safety settings could not be verified.", exact=False
            ).wait_for()
            assert "Unknown" in safety_card.inner_text()
            page.unroute("**/api/safety")
            safety_card.get_by_role("button", name="Retry safety settings").click()
            safety_card.get_by_role("button", name="Turn on external writes").wait_for()

            def safety_with_log_warning(route):
                response = route.fetch()
                assert response.status == 200
                result = response.json()
                result["auditWarning"] = "The event log could not record this action."
                route.fulfill(
                    status=200, content_type="application/json", body=json.dumps(result)
                )

            page.route("**/api/safety", safety_with_log_warning, times=1)
            safety_card.get_by_label("Type ENABLE EXTERNAL WRITES to turn on").fill(
                "ENABLE EXTERNAL WRITES"
            )
            safety_card.get_by_role("button", name="Turn on external writes").click()
            safety_card.get_by_role("status").get_by_text(
                "event log could not record", exact=False
            ).wait_for()
            safety_card.get_by_role("button", name="Turn off external writes").click()
            safety_card.get_by_role("button", name="Turn on external writes").wait_for()
            backup_card = page.locator(
                "div.card",
                has=page.get_by_role("heading", name="Encrypted desktop backup"),
            )
            backup_card.get_by_label("Backup password", exact=True).fill(
                "synthetic-backup-password"
            )
            backup_card.get_by_label("Confirm backup password").fill(
                "different-backup-password"
            )
            backup_card.get_by_role(
                "button", name="Choose where to save backup"
            ).click()
            backup_card.get_by_role("alert").get_by_text(
                "The backup passwords do not match."
            ).wait_for()
            page.locator("#recovery-current-password").fill("incorrect-password")
            page.get_by_role("button", name="Create recovery code").click()
            recovery_card = page.locator(
                "div.card", has=page.get_by_role("heading", name="Recovery code")
            )
            recovery_card.get_by_role("alert").get_by_text(
                "Current password is incorrect"
            ).wait_for()
            assert page.evaluate(
                "Boolean(localStorage.getItem('businessos.session'))"
            ), "a wrong current password must not discard a valid session"
            page.locator("#recovery-current-password").fill("Research-ui-password-2026")

            def lose_recovery_code_response(route):
                assert route.fetch().status == 200
                route.abort("failed")

            page.route(
                "**/api/auth/recovery-code", lose_recovery_code_response, times=1
            )
            page.get_by_role("button", name="Create recovery code").click()
            recovery_card.get_by_role("alert").get_by_text(
                "The new recovery code could not be confirmed", exact=False
            ).wait_for(timeout=5000)
            assert page.evaluate("Boolean(localStorage.getItem('businessos.session'))")

            def incomplete_recovery_code_response(route):
                assert route.fetch().status == 200
                route.fulfill(status=200, content_type="application/json", body="{}")

            page.route(
                "**/api/auth/recovery-code", incomplete_recovery_code_response, times=1
            )
            page.get_by_role("button", name="Create recovery code").click()
            recovery_card.get_by_role("alert").get_by_text(
                "The new recovery code could not be confirmed", exact=False
            ).wait_for(timeout=5000)
            assert recovery_card.locator("[role=status] code").count() == 0

            def failed_after_commit(route):
                assert route.fetch().status in (200, 201)
                route.fulfill(
                    status=503,
                    content_type="application/json",
                    body='{"error":"Service unavailable"}',
                )

            page.route("**/api/auth/recovery-code", failed_after_commit, times=1)
            page.get_by_role("button", name="Create recovery code").click()
            recovery_card.get_by_role("alert").get_by_text(
                "The new recovery code could not be confirmed", exact=False
            ).wait_for(timeout=5000)
            assert page.evaluate("Boolean(localStorage.getItem('businessos.session'))")

            def recovery_with_log_warning(route):
                response = route.fetch()
                result = response.json()
                result["auditWarning"] = (
                    "The data was saved, but the event log could not record this action. Check the event log before continuing."
                )
                route.fulfill(response=response, json=result)

            page.route("**/api/auth/recovery-code", recovery_with_log_warning)
            page.get_by_role("button", name="Create recovery code").click()
            page.get_by_text(
                "Save this code now. It will not be shown again."
            ).wait_for()
            recovery_card.get_by_text(
                "The data was saved, but the event log could not record this action.",
                exact=False,
            ).wait_for()
            saved_recovery_code = recovery_card.locator(
                "[role=status] code"
            ).inner_text()
            assert saved_recovery_code
            page.unroute("**/api/auth/recovery-code")
            page.goto(match.group(), wait_until="domcontentloaded")
            page.locator(".home-summary").wait_for()
            assert (
                page.get_by_text(
                    "Create a recovery code before you need it.", exact=False
                ).count()
                == 0
            )
            page.route(
                "**/api/apps",
                lambda route: route.fulfill(
                    status=503,
                    content_type="application/json",
                    body='{"error":"Synthetic marketplace failure"}',
                ),
                times=1,
            )
            page.get_by_role("link", name="Marketplace", exact=True).click()
            page.get_by_role("alert").get_by_text(
                "Synthetic marketplace failure"
            ).wait_for(timeout=5000)
            assert (
                page.get_by_text("You have already added every available app.").count()
                == 0
            )
            page.route(
                "**/api/apps",
                lambda route: route.fulfill(
                    status=200, content_type="application/json", body="[null]"
                ),
                times=1,
            )
            page.get_by_role("button", name="Retry marketplace").click()
            page.get_by_role("alert").get_by_text(
                "Marketplace app list was incomplete", exact=False
            ).wait_for(timeout=3000)
            page.route(
                "**/api/marketplace/packages",
                lambda route: route.fulfill(
                    status=503,
                    content_type="application/json",
                    body='{"error":"Synthetic package failure"}',
                ),
                times=1,
            )
            page.get_by_role("button", name="Retry marketplace").click()
            page.get_by_role("alert").get_by_text(
                "Some marketplace information is unavailable", exact=False
            ).wait_for(timeout=5000)
            page.locator(
                ".market-card", has_text="Customer Relationship Manager"
            ).get_by_role("button", name="Add to my business").wait_for()
            page.route(
                "**/api/marketplace/packages/installed",
                lambda route: route.fulfill(
                    status=503,
                    content_type="application/json",
                    body='{"error":"Synthetic installed-package failure"}',
                ),
                times=1,
            )
            page.get_by_role("button", name="Retry marketplace").click()
            page.get_by_text("Package status unavailable", exact=True).first.wait_for(
                timeout=5000
            )
            assert (
                page.get_by_role("button", name="Add package", exact=True).count() == 0
            )
            page.get_by_role("button", name="Retry marketplace").click()
            assert (
                page.get_by_role("alert")
                .get_by_text("Some marketplace information is unavailable", exact=False)
                .count()
                == 0
            )
            for path in [
                "**/api/marketplace/control-plane",
                "**/api/marketplace/packages",
                "**/api/marketplace/packages/installed",
            ]:
                page.route(
                    path,
                    lambda route: route.fulfill(
                        status=200, content_type="application/json", body="[null]"
                    ),
                    times=1,
                )
                page.get_by_role(
                    "button", name="Retry marketplace"
                ).click() if page.get_by_role(
                    "button", name="Retry marketplace"
                ).count() else page.reload()
                page.get_by_role("alert").get_by_text(
                    "Some marketplace information is unavailable", exact=False
                ).wait_for(timeout=5000)
                page.locator(
                    ".market-card", has_text="Customer Relationship Manager"
                ).get_by_role("button", name="Add to my business").wait_for()
            page.get_by_role("button", name="Retry marketplace").click()
            page.locator(
                ".market-card", has_text="Customer Relationship Manager"
            ).get_by_role("button", name="Add to my business").click()
            page.get_by_role(
                "link", name="Customer Relationship Manager", exact=True
            ).click()
            page.get_by_label("Contact name").fill("Unsaved contact")
            expect_dialog(lambda dialog: dialog.dismiss())
            page.get_by_role("link", name="Settings", exact=True).click()
            assert (
                page.get_by_label("Contact name").input_value() == "Unsaved contact"
            ), "cancelling navigation must retain the draft"
            expect_dialog(lambda dialog: dialog.dismiss())
            page.go_back(wait_until="commit")
            assert (
                page.get_by_label("Contact name").input_value() == "Unsaved contact"
            ), "cancelling browser back must retain the draft"
            expect_dialog(lambda dialog: dialog.accept())
            page.get_by_role("link", name="Settings", exact=True).click()
            page.get_by_role("heading", name="Recovery code").wait_for()
            page.go_back(wait_until="commit")
            assert page.get_by_label("Contact name").input_value() == "", (
                "confirming navigation discards the old draft"
            )
            page.get_by_label("Contact name").fill("Unsaved contact")
            expect_dialog(lambda dialog: dialog.dismiss())
            page.get_by_role("button", name="Leads", exact=True).click()
            assert (
                page.get_by_label("Contact name").input_value() == "Unsaved contact"
            ), "cancelling a section switch must retain the contact draft"
            expect_dialog(lambda dialog: dialog.accept())
            page.get_by_role("button", name="Leads", exact=True).click()
            page.get_by_label("Business name").wait_for()
            page.get_by_role("button", name="Contacts", exact=True).click()
            assert page.get_by_label("Contact name").input_value() == "", (
                "confirming the switch discards the old contact draft"
            )
            page.get_by_label("Contact name").fill("Previous tab contact")

            def contact_with_log_warning(route):
                if route.request.method != "POST":
                    route.continue_()
                    return
                response = route.fetch()
                result = response.json()
                result["auditWarning"] = (
                    "The data was saved, but the event log could not record this action. Check the event log before continuing."
                )
                route.fulfill(response=response, json=result)

            page.route("**/api/customer-work/contacts", contact_with_log_warning)
            page.get_by_role("button", name="Save", exact=True).click()
            page.get_by_role("heading", name="Previous tab contact").wait_for()
            page.get_by_text(
                "The data was saved, but the event log could not record this action.",
                exact=False,
            ).wait_for()
            page.unroute("**/api/customer-work/contacts")
            page.get_by_label("Contact name").fill("Another unsaved contact")
            expect_dialog(lambda dialog: dialog.dismiss())
            page.get_by_role("button", name="Edit Previous tab contact").click()
            assert (
                page.get_by_label("Contact name").input_value()
                == "Another unsaved contact"
            ), "cancelling edit must keep the new contact draft"
            expect_dialog(lambda dialog: dialog.accept())
            page.get_by_role("button", name="Edit Previous tab contact").click()
            page.get_by_label("Notes").fill("Unsaved owner notes")
            expect_dialog(lambda dialog: dialog.dismiss())
            page.get_by_role("button", name="Leads", exact=True).click()
            assert page.get_by_label("Notes").input_value() == "Unsaved owner notes", (
                "cancelling a switch must keep edits to an existing contact"
            )
            page.get_by_role("button", name="Cancel edit").click()
            with page.expect_download() as contacts_download:
                page.get_by_role("button", name="Export contacts CSV").click()
            assert (
                contacts_download.value.suggested_filename == "businessos-contacts.csv"
            )
            exported = list(
                csv.DictReader(
                    io.StringIO(
                        Path(contacts_download.value.path()).read_text(
                            encoding="utf-8-sig"
                        )
                    )
                )
            )
            assert exported[0]["Name"] == "Previous tab contact"
            page.get_by_label("Contact name").fill("Timeout contact")

            def timed_out_contact(route):
                if route.request.method != "POST":
                    route.continue_()
                    return
                assert route.fetch().status == 201
                route.fulfill(
                    status=408,
                    content_type="application/json",
                    body='{"error":"Request timed out"}',
                )

            page.route("**/api/customer-work/contacts", timed_out_contact)
            page.get_by_role("button", name="Save", exact=True).click()
            page.get_by_role("alert").get_by_text(
                "We could not confirm whether the action completed", exact=False
            ).wait_for(timeout=5000)
            page.get_by_role("heading", name="Timeout contact").wait_for()
            assert page.get_by_label("Contact name").input_value() == "Timeout contact"
            page.unroute("**/api/customer-work/contacts")
            page.get_by_label("Contact name").fill("Incomplete response contact")

            def incomplete_contact(route):
                if route.request.method != "POST":
                    route.continue_()
                    return
                assert route.fetch().status == 201
                route.fulfill(status=200, content_type="application/json", body="{}")

            page.route("**/api/customer-work/contacts", incomplete_contact)
            page.get_by_role("button", name="Save", exact=True).click()
            page.get_by_role("alert").get_by_text(
                "We could not confirm whether the action completed", exact=False
            ).wait_for(timeout=5000)
            page.get_by_role("heading", name="Incomplete response contact").wait_for()
            assert (
                page.get_by_label("Contact name").input_value()
                == "Incomplete response contact"
            )
            page.unroute("**/api/customer-work/contacts")
            page.get_by_label("Contact name").fill("Unrefreshed contact")

            def failed_contact_refresh(route):
                if route.request.method == "POST":
                    assert route.fetch().status == 201
                route.fulfill(
                    status=503,
                    content_type="application/json",
                    body='{"error":"Unavailable"}',
                )

            page.route("**/api/customer-work/contacts", failed_contact_refresh)
            page.get_by_role("button", name="Save", exact=True).click()
            page.get_by_role("alert").get_by_text(
                "could not confirm whether the action completed or refresh", exact=False
            ).wait_for(timeout=5000)
            assert (
                page.get_by_label("Contact name").input_value() == "Unrefreshed contact"
            )
            page.unroute("**/api/customer-work/contacts")
            page.get_by_label("Contact CSV", exact=True).set_input_files(
                {
                    "name": "contacts.csv",
                    "mimeType": "text/csv",
                    "buffer": b"Name,Company,Email,Phone\nImported Owner,Small Shop,imported@example.test,+1 555 0142\n",
                }
            )
            page.get_by_text(
                "Imported 1 contact; skipped 0 matching contacts."
            ).wait_for()
            page.get_by_role("heading", name="Imported Owner").wait_for()
            for name, response_status, body in [
                ("Timed out import", 408, '{"error":"Timeout"}'),
                ("Incomplete import", 200, "{}"),
            ]:

                def interrupted_contact_import(route):
                    assert route.fetch().status == 201
                    route.fulfill(
                        status=response_status,
                        content_type="application/json",
                        body=body,
                    )

                page.route(
                    "**/api/crm/contacts/import", interrupted_contact_import, times=1
                )
                page.get_by_label("Contact CSV", exact=True).set_input_files(
                    {
                        "name": "uncertain.csv",
                        "mimeType": "text/csv",
                        "buffer": f"Name,Email\n{name},{response_status}@example.test\n".encode(),
                    }
                )
                page.get_by_role("alert").get_by_text(
                    "We could not confirm whether the import completed", exact=False
                ).wait_for(timeout=5000)
                page.get_by_role("heading", name=name).wait_for()

            def interrupted_harvey(route):
                assert route.fetch().status == 201
                route.fulfill(
                    status=503,
                    content_type="application/json",
                    body='{"error":"Unavailable"}',
                )

            page.route(
                "**/api/customer-work/harvey/import", interrupted_harvey, times=1
            )
            page.get_by_label("Harvey CSV").set_input_files(
                {
                    "name": "harvey.csv",
                    "mimeType": "text/csv",
                    "buffer": b"email,first_name,last_name,company_name,title,website,linkedin_url,industry,personalization,email_status,score,seniority,source,status,created_at\nharvey-test@example.test,Harvey,Owner,Small Shop,,,,,,verified,9,,osm,new,2026-11-01\n",
                }
            )
            page.get_by_role("alert").get_by_text(
                "We could not confirm whether the import completed", exact=False
            ).wait_for(timeout=5000)
            page.get_by_role("heading", name="Harvey Owner").wait_for()
            page.route(
                "**/api/customer-work/leads",
                lambda route: route.fulfill(
                    status=503,
                    content_type="application/json",
                    body=json.dumps({"error": "Synthetic load failure"}),
                ),
            )
            expect_dialog(lambda dialog: dialog.accept())
            page.get_by_role("button", name="Leads", exact=True).click()
            page.get_by_role("heading", name="Customer work unavailable").wait_for()
            assert page.get_by_label("Business name").count() == 0
            assert page.get_by_role("heading", name="Previous tab contact").count() == 0
            assert "Synthetic load failure" in page.get_by_role("alert").inner_text()
            page.unroute("**/api/customer-work/leads")
            page.get_by_role("button", name="Try again").click()
            page.get_by_label("Business name").wait_for()
            page.get_by_role("button", name="Contacts", exact=True).click()
            page.get_by_role("button", name="Leads", exact=True).wait_for()
            page.evaluate("""() => {
              const original = window.fetch;
              window.__delayLeadLoad = true;
              window.fetch = (...args) => {
                const response = original(...args);
                return window.__delayLeadLoad && String(args[0]).includes('/api/customer-work/leads')
                  ? response.then(value => new Promise(resolve => setTimeout(() => resolve(value), 1000)))
                  : response;
              };
            }""")
            page.get_by_role("button", name="Leads", exact=True).click()
            page.get_by_text("Loading customer work…").wait_for()
            assert page.get_by_label("Business name").count() == 0, (
                "the new form must not appear before its data finishes loading"
            )
            page.get_by_label("Business name").wait_for()
            page.evaluate("window.__delayLeadLoad = false")

            def upload(label, filename, content):
                page.get_by_label(label).set_input_files(
                    {
                        "name": filename,
                        "mimeType": "application/json"
                        if filename.endswith(".json")
                        else "text/csv",
                        "buffer": content.encode(),
                    }
                )

            today = page.evaluate("""() => {
              const d = new Date();
              return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
            }""")
            upload(
                "Lead CSV",
                "leads.csv",
                f"contact_name,email,lead_title,follow_up_date\nCSV Owner,csv-owner@example.test,CSV follow-up,{today}\n",
            )
            csv_lead = page.locator(
                "article", has=page.get_by_role("heading", name="CSV follow-up")
            )
            csv_lead.wait_for()

            def interrupted_lead_import(route):
                assert route.fetch().status == 201
                route.fulfill(status=200, content_type="application/json", body="{}")

            page.route("**/api/crm/leads/import", interrupted_lead_import, times=1)
            upload(
                "Lead CSV",
                "uncertain-lead.csv",
                "contact_name,email,lead_title\nUncertain Lead,uncertain-lead@example.test,Lead import recovery\n",
            )
            page.get_by_role("alert").get_by_text(
                "We could not confirm whether the import completed", exact=False
            ).wait_for(timeout=5000)
            page.get_by_role("heading", name="Lead import recovery").wait_for()
            upload(
                "Lead CSV",
                "search-lead.csv",
                "contact_name,email,lead_title\nImported Owner,imported@example.test,Searchable opportunity\n",
            )
            search_lead = page.locator(
                "article",
                has=page.get_by_role("heading", name="Searchable opportunity"),
            )
            search_lead.wait_for()
            search = page.get_by_label("Search leads")
            search.fill("IMPORTED@EXAMPLE.TEST")
            search_lead.wait_for()
            assert csv_lead.count() == 0
            search.fill("555 0142")
            search_lead.wait_for()
            assert csv_lead.count() == 0
            search.fill("555-0142")
            search_lead.wait_for(timeout=5000)
            assert csv_lead.count() == 0
            search.fill("5550142")
            search_lead.wait_for(timeout=5000)
            assert csv_lead.count() == 0
            search.fill("")
            assert "Follow up: Today" in csv_lead.inner_text()
            with page.expect_download() as leads_download:
                page.get_by_role("button", name="Export all leads CSV").click()
            assert leads_download.value.suggested_filename == "businessos-leads.csv"
            exported_leads = list(
                csv.DictReader(
                    io.StringIO(
                        Path(leads_download.value.path()).read_text(
                            encoding="utf-8-sig"
                        )
                    )
                )
            )
            exported_lead = next(
                item for item in exported_leads if item["Lead"] == "CSV follow-up"
            )
            assert exported_lead["Contact"] == "CSV Owner"
            assert exported_lead["Follow-up date"] == today

            def import_with_log_warning(route):
                response = route.fetch()
                result = response.json()
                result["auditWarning"] = (
                    "The data was saved, but the event log could not record this action. Check the event log before continuing."
                )
                route.fulfill(response=response, json=result)

            page.route("**/api/crm/leads/import", import_with_log_warning)
            upload(
                "Lead CSV",
                "more-leads.csv",
                "contact_name,email,lead_title\nChanged Name,csv-owner@example.test,Another opportunity\nChanged Name,CSV-OWNER@example.test,another opportunity\n",
            )
            page.get_by_text(
                "Imported 1 lead; skipped 1 lead with the same customer and title.",
                exact=False,
            ).wait_for()
            page.get_by_text(
                "The data was saved, but the event log could not record this action.",
                exact=False,
            ).wait_for()
            page.unroute("**/api/crm/leads/import")
            page.get_by_role("heading", name="Another opportunity").wait_for()
            follow_up_filter = page.locator("select").filter(
                has=page.locator('option[value="upcoming"]')
            )
            follow_up_filter.select_option("upcoming")
            csv_lead.wait_for()
            follow_up_filter.select_option("overdue")
            assert csv_lead.count() == 0, (
                "today's imported follow-up must not be overdue"
            )
            follow_up_filter.select_option("all")
            page.goto(match.group(), wait_until="domcontentloaded")
            overdue_card = page.get_by_role(
                "link", name=re.compile("Follow-ups overdue")
            )
            overdue_card.wait_for()
            assert overdue_card.locator("strong").inner_text() == "0"
            page.get_by_role("link", name=re.compile("Leads added")).click()
            page.get_by_role("heading", name="Follow-up inbox").wait_for()
            page.goto(match.group(), wait_until="domcontentloaded")
            overdue_card.wait_for()
            overdue_card.click()
            page.get_by_role("heading", name="Follow-up inbox").wait_for()
            follow_up_filter = page.locator("select").filter(
                has=page.locator('option[value="upcoming"]')
            )
            assert follow_up_filter.input_value() == "overdue"
            assert csv_lead.count() == 0
            follow_up_filter.select_option("all")
            csv_lead.get_by_role("button", name="Log activity").click()
            csv_lead.get_by_label("Activity type").select_option("call")
            csv_lead.get_by_label("What happened?").fill(
                "Discussed a quote with the customer"
            )
            csv_lead.get_by_label("Next follow-up date (optional)").fill(today)
            expect_dialog(lambda dialog: dialog.dismiss())
            csv_lead.get_by_role("button", name="Log activity").click()
            assert (
                csv_lead.get_by_label("What happened?").input_value()
                == "Discussed a quote with the customer"
            ), "cancelling activity close must retain the entry"
            expect_dialog(lambda dialog: dialog.dismiss())
            page.get_by_role("link", name="Settings", exact=True).click()
            assert (
                csv_lead.get_by_label("What happened?").input_value()
                == "Discussed a quote with the customer"
            ), "cancelling navigation must retain the activity draft"
            csv_lead.get_by_role("button", name="Save activity").click()
            csv_lead.get_by_text("(owner logged)", exact=True).wait_for()
            assert "Discussed a quote with the customer" in csv_lead.inner_text()
            follow_up_filter.select_option("overdue")
            assert csv_lead.count() == 0, (
                "a follow-up logged for today stays out of overdue"
            )
            follow_up_filter.select_option("all")

            page.get_by_text(
                "Review a First Customer Finder analysis", exact=True
            ).click()
            page.evaluate("""() => {
              window.__originalFileText = File.prototype.text;
              File.prototype.text = function () {
                if (this.name === 'slow-analysis.json') return new Promise((resolve, reject) => {
                  window.__releaseOldReport = () => window.__originalFileText.call(this).then(resolve, reject);
                });
                return window.__originalFileText.call(this);
              };
            }""")
            upload(
                "Finder analysis JSON",
                "slow-analysis.json",
                json.dumps(
                    {
                        "prospects": [
                            {
                                "name": "Old report",
                                "source_url": "https://example.test/old",
                                "evidence": "Old",
                            }
                        ]
                    }
                ),
            )
            upload(
                "Finder analysis JSON",
                "analysis.json",
                json.dumps(
                    {
                        "demo": True,
                        "prospects": [
                            {
                                "name": "Fictional",
                                "source_url": "https://example.test/demo",
                                "evidence": "Demo",
                                "checked_at": "2026-11-05",
                            }
                        ],
                    }
                ),
            )
            page.get_by_role("button", name="Fictional — review").wait_for()
            page.evaluate("window.__releaseOldReport()")
            page.wait_for_timeout(100)
            assert (
                page.get_by_role("button", name="Old report — review").count() == 0
            ), "an older file read must not replace the latest report"
            page.evaluate("() => { File.prototype.text = window.__originalFileText; }")
            page.get_by_role("button", name="Fictional — review").click()
            assert page.get_by_role("button", name="Save prospect").is_disabled()
            expect_dialog(lambda dialog: dialog.dismiss())
            page.get_by_role("link", name="Settings", exact=True).click()
            assert page.get_by_label("Business name").input_value() == "Fictional", (
                "cancelling navigation must retain the prospect draft"
            )
            page.get_by_role("button", name="Contacts", exact=True).click()
            page.get_by_label("Contact name").wait_for()
            expect_dialog(lambda dialog: dialog.dismiss())
            page.get_by_role("link", name="Settings", exact=True).click()
            assert page.get_by_label("Contact name").is_visible(), (
                "a retained prospect draft must still block navigation from another CRM section"
            )
            page.get_by_role("button", name="Leads", exact=True).click()
            page.get_by_label("Business name").wait_for()
            assert page.get_by_label("Business name").input_value() == "Fictional"
            assert page.get_by_role("button", name="Save prospect").is_disabled(), (
                "switching sections must not make a demo savable"
            )
            page.get_by_text(
                "Research source compatibility and privacy", exact=True
            ).click()
            page.get_by_text(
                "Optional separate install; locally verified with Agent Reach 1.6.0.",
                exact=False,
            ).wait_for()
            page.get_by_text(
                "AGPL-3.0; upstream also offers commercial licensing.", exact=False
            ).wait_for()
            assert "8d9ecc1f5521fe7d223cde782aaa4005695e2671" in page.get_by_role(
                "link", name="Agent Reach reviewed setup"
            ).get_attribute("href")
            page.get_by_text(
                "Search public sources with Agent Reach", exact=True
            ).click()
            page.get_by_text("technical helper or AI assistant", exact=False).wait_for()
            page.get_by_text(
                "search in your browser and enter a source link", exact=False
            ).wait_for()
            assert (
                page.get_by_role("link", name="official setup guide").get_attribute(
                    "href"
                )
                == "https://github.com/Panniantong/Agent-Reach/blob/8d9ecc1f5521fe7d223cde782aaa4005695e2671/docs/install.md"
            )
            page.get_by_label("Search terms").fill("local printing businesses")
            held_search = []
            page.route(
                "**/api/crm/research-search",
                lambda route: held_search.append(route),
                times=1,
            )
            page.get_by_role("button", name="Search", exact=True).click()
            page.get_by_role("button", name="Searching…").wait_for()
            assert held_search, "the pending research request should be captured"
            page.get_by_role("button", name="Contacts", exact=True).click()
            page.get_by_label("Contact name").wait_for()
            held_search[0].fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps(
                    {
                        "results": [
                            {
                                "title": "Delayed public source",
                                "url": "https://example.test/delayed",
                                "snippet": "Review this source",
                            }
                        ],
                        "auditWarning": "Synthetic audit warning",
                    }
                ),
            )
            page.get_by_role("button", name="Leads", exact=True).click()
            page.get_by_text(
                "Search public sources with Agent Reach", exact=True
            ).click()
            assert (
                page.get_by_label("Search terms").input_value()
                == "local printing businesses"
            )
            page.get_by_role("link", name="Delayed public source").wait_for()
            page.get_by_role("alert").get_by_text("Synthetic audit warning").wait_for()
            page.get_by_role("button", name="Contacts", exact=True).click()
            page.get_by_label("Contact name").wait_for()
            page.get_by_role("button", name="Leads", exact=True).click()
            page.get_by_text(
                "Search public sources with Agent Reach", exact=True
            ).click()
            page.get_by_role("link", name="Delayed public source").wait_for()
            for malformed in [
                {},
                {"results": "incomplete"},
                {
                    "results": [
                        {"title": "Unsafe", "url": "javascript:alert(1)", "snippet": ""}
                    ]
                },
            ]:

                def malformed_search(route):
                    route.fulfill(
                        status=200,
                        content_type="application/json",
                        body=json.dumps(malformed),
                    )

                page.route("**/api/crm/research-search", malformed_search, times=1)
                page.get_by_role("button", name="Search", exact=True).click()
                page.get_by_role("alert").get_by_text(
                    "The search response was incomplete. Try again."
                ).wait_for(timeout=5000)
                assert page.get_by_role("button", name="Use this source").count() == 0
            page.get_by_role("button", name="Search", exact=True).click()
            page.get_by_role("button", name="Use this source").wait_for()
            page.get_by_role("alert").get_by_text(
                "The search completed, but the event log could not record it.",
                exact=False,
            ).wait_for()
            page.get_by_label("Search terms").fill("local signage businesses")
            assert page.get_by_role("button", name="Use this source").count() == 0, (
                "old results must not appear under edited search terms"
            )
            assert (
                page.get_by_text(
                    "The search completed, but the event log could not record it.",
                    exact=False,
                ).count()
                == 0
            )
            page.get_by_role("button", name="Search", exact=True).click()
            page.get_by_role("button", name="Use this source").click()
            assert page.get_by_label("Business name").input_value() == "Fictional"
            assert page.get_by_role("button", name="Save prospect").is_disabled()
            page.get_by_role("button", name="Clear demo prospect").click()
            page.get_by_label("Business name").fill("Small Shop")
            page.get_by_text("Possible matching contacts", exact=False).wait_for()
            assert (
                page.get_by_label(
                    "Link to an existing contact (optional)"
                ).input_value()
                == ""
            ), "suggestions must not auto-link"
            page.get_by_role(
                "button", name="Use existing contact: Imported Owner"
            ).click()
            assert page.get_by_label(
                "Link to an existing contact (optional)"
            ).input_value()
            page.get_by_label("Link to an existing contact (optional)").select_option(
                ""
            )
            page.get_by_label("Business name").fill("Keep my draft")
            upload(
                "Finder analysis JSON",
                "analysis.json",
                json.dumps(
                    {
                        "prospects": [
                            {
                                "name": "Finder Shop",
                                "source_url": "https://example.test/finder",
                                "evidence": "Public request",
                                "checked_at": "2026-11-05",
                                "why_fit": "Small local team",
                                "next_step": "Review the public discussion",
                            }
                        ]
                    }
                ),
            )
            expect_dialog(lambda dialog: dialog.dismiss())
            page.get_by_role("button", name="Finder Shop — review").click()
            assert (
                page.get_by_label("Business name").input_value() == "Keep my draft"
            ), "cancel must preserve unsaved research"
            expect_dialog(lambda dialog: dialog.accept())
            page.get_by_role("button", name="Finder Shop — review").click()
            page.get_by_text("Small local team", exact=True).wait_for()
            page.get_by_text("Review the public discussion", exact=True).wait_for()
            page.get_by_text(
                "Report suggestions are unverified and are not saved with the prospect.",
                exact=True,
            ).wait_for()
            upload(
                "Finder analysis JSON",
                "other.json",
                json.dumps(
                    {
                        "prospects": [
                            {
                                "name": "Another business",
                                "source_url": "https://example.test/other",
                                "evidence": "Other",
                            },
                            {
                                "name": "Bakery",
                                "source_url": "https://example.test/bakery",
                                "evidence": "Needs signage",
                            },
                        ]
                    }
                ),
            )
            page.get_by_role("button", name="Another business — review").wait_for()
            page.get_by_text("Small local team", exact=True).wait_for()
            filter_input = page.get_by_label("Filter imported prospects")
            assert filter_input.is_visible(timeout=1000), (
                "large reports need a local filter"
            )
            filter_input.fill("signage")
            assert page.get_by_role("button", name="Bakery — review").is_visible()
            assert (
                page.get_by_role("button", name="Another business — review").count()
                == 0
            )
            filter_input.fill("no matching prospect")
            page.get_by_text("No imported prospects match this filter.").wait_for()
            filter_input.fill("another")

            def dismiss_unexpected(dialog):
                dialog.dismiss()

            page.on("dialog", dismiss_unexpected)
            page.get_by_role("button", name="Another business — review").click()
            page.remove_listener("dialog", dismiss_unexpected)
            assert (
                page.get_by_label("Business name").input_value() == "Another business"
            ), "an untouched selection should not prompt"
            upload(
                "Finder analysis JSON",
                "analysis.json",
                json.dumps(
                    {
                        "prospects": [
                            {
                                "name": "Finder Shop",
                                "source_url": "https://example.test/finder",
                                "evidence": "Public request",
                                "checked_at": "2026-11-05",
                                "why_fit": "Small local team",
                                "next_step": "Review the public discussion",
                            }
                        ]
                    }
                ),
            )
            assert page.get_by_label("Filter imported prospects").input_value() == "", (
                "a new report resets the old filter"
            )
            page.get_by_role("button", name="Finder Shop — review").click()
            assert page.get_by_label("Date you checked the source").input_value() == ""
            page.get_by_text(
                "Report date: 2026-11-05. Enter the date you personally checked the source below."
            ).wait_for()
            page.get_by_role("button", name="Use this source").click()
            assert page.get_by_label("Business name").input_value() == "Finder Shop"
            assert (
                page.get_by_label("What did you observe?").input_value()
                == "Public request"
            )
            assert (
                page.get_by_label("Source link (HTTPS)").input_value()
                == "https://example.test/research"
            )
            assert page.get_by_label("Date you checked the source").input_value() == ""
            page.get_by_label("Date you checked the source").fill("2026-11-05")
            page.get_by_label("Source link (HTTPS)").fill(
                "https://example.test/reviewed"
            )
            assert page.get_by_label("Date you checked the source").input_value() == ""
            page.get_by_label("Date you checked the source").fill("2026-11-05")
            page.get_by_label("Follow-up date (optional)").fill("2026-12-01")
            page.get_by_role("button", name="Contacts", exact=True).click()
            page.get_by_label("Contact name").wait_for()
            page.get_by_role("button", name="Leads", exact=True).click()
            page.get_by_label("Business name").wait_for()
            assert page.get_by_label("Business name").input_value() == "Finder Shop"
            assert (
                page.get_by_label("Source link (HTTPS)").input_value()
                == "https://example.test/reviewed"
            )
            assert (
                page.get_by_label("Date you checked the source").input_value()
                == "2026-11-05"
            )
            assert (
                page.get_by_label("Follow-up date (optional)").input_value()
                == "2026-12-01"
            )
            page.get_by_text("Small local team", exact=True).wait_for()
            page.evaluate("""() => {
              window.__originalProspectFetch = window.fetch;
              window.fetch = (...args) => String(args[0]) === '/api/crm/research-prospects'
                ? new Promise((resolve, reject) => { window.__releaseProspect = () => window.__originalProspectFetch(...args).then(resolve, reject); })
                : window.__originalProspectFetch(...args);
            }""")
            with page.expect_response(
                lambda response: (
                    response.url.endswith("/api/crm/research-prospects")
                    and response.request.method == "POST"
                )
            ) as saved_response:
                page.get_by_role("button", name="Save prospect").click()
                assert page.get_by_role(
                    "button", name="Contacts", exact=True
                ).is_disabled(), (
                    "workspace navigation must wait for the save and refresh"
                )
                page.evaluate("window.__releaseProspect()")
            assert saved_response.value.json()["lead"]["followUpDate"] == "2026-12-01"
            page.evaluate("() => { window.fetch = window.__originalProspectFetch; }")
            finder_lead = page.locator(
                "article",
                has=page.get_by_role("heading", name="Research prospect: Finder Shop"),
            )
            finder_lead.wait_for()
            finder_lead.get_by_role(
                "link", name="Add Draft Quotations to create a quote"
            ).wait_for()
            assert "Follow up:" in finder_lead.inner_text()
            assert (
                finder_lead.get_by_role(
                    "link", name="Open reviewed source"
                ).get_attribute("href")
                == "https://example.test/reviewed"
            )
            assert "Checked 2026-11-05" in finder_lead.inner_text()

            page.get_by_text("Review a Lead Signal Scout run", exact=True).click()
            upload(
                "Scout run JSON",
                "run.json",
                json.dumps(
                    {
                        "meta": {
                            "schema_version": "2.3",
                            "product_url": "https://www.example.com",
                        },
                        "prospects": [
                            {
                                "company": "Fictional Scout",
                                "final_url": "https://forum.example.com/demo",
                                "fetched_at": "2026-11-05",
                                "evidence_quote": "Example",
                            }
                        ],
                    }
                ),
            )
            page.get_by_role("button", name="Fictional Scout — review").click()
            assert page.get_by_role("button", name="Save prospect").is_disabled()
            page.get_by_role("button", name="Clear demo prospect").click()
            page.get_by_text("Review a Lead Signal Scout run", exact=True).click()

            examples = [
                (
                    "Review a Google Maps Scraper Kit CSV",
                    "Maps CSV",
                    "maps.csv",
                    "title,phone,website,category,address,place_id\nMap Shop,123,,Printer,Jaipur,ChIJ-Example_123\n",
                    "Map Shop",
                ),
                (
                    "Review a Lead Signal Scout run",
                    "Scout run JSON",
                    "run.json",
                    json.dumps(
                        {
                            "meta": {"schema_version": "2.3"},
                            "prospects": [
                                {
                                    "company": "Scout Shop",
                                    "source_url": "https://example.test/scout",
                                    "fetched_at": "2026-11-05",
                                    "evidence_quote": "Public request",
                                    "purchase_readiness": "adjacent",
                                    "channel_fit": "inappropriate",
                                    "caution": "Applicant form only",
                                }
                            ],
                        }
                    ),
                    "Scout Shop",
                ),
                (
                    "Review a YC Outreach company export",
                    "YC Outreach JSON",
                    "yc.json",
                    json.dumps(
                        [
                            {
                                "name": "YC Company",
                                "yc_url": "https://www.ycombinator.com/companies/example",
                                "one_liner": "Makes tools",
                                "founders": [{"email_guesses": ["guess@example.test"]}],
                            }
                        ]
                    ),
                    "YC Company",
                ),
            ]
            for summary, label, filename, contents, name in examples:
                page.get_by_text(summary, exact=True).click()
                upload(label, filename, contents)
                page.get_by_role("button", name=f"{name} — review").click()
                assert (
                    page.get_by_label("Date you checked the source").input_value() == ""
                )
                if name == "Scout Shop":
                    page.get_by_text("inappropriate", exact=True).wait_for()
                    page.get_by_text("Applicant form only", exact=True).wait_for()
                if name == "Map Shop":
                    source = page.get_by_label("Source link (HTTPS)").input_value()
                    assert (
                        source.startswith("https://www.google.com/maps/search/?")
                        and "query_place_id=ChIJ-Example_123" in source
                    )
                    select = page.get_by_label("Link to an existing contact (optional)")
                    existing_id = select.locator(
                        "option", has_text="Finder Shop"
                    ).get_attribute("value")
                    select.select_option(value=existing_id)
                    page.get_by_text(
                        "The existing contact stays unchanged.", exact=False
                    ).wait_for()
                assert page.get_by_label("Email (optional)").input_value() == ""
                if not page.get_by_label("Date you checked the source").input_value():
                    page.get_by_label("Date you checked the source").fill("2026-11-05")
                page.get_by_role("button", name="Save prospect").click()
                page.get_by_text(
                    "Prospect saved. Review the source and decide your next step; no message was sent."
                ).wait_for()
                page.get_by_role(
                    "heading", name=f"Research prospect: {name}"
                ).wait_for()
            for name, mode in [
                ("Interrupted prospect", "lost"),
                ("Incomplete prospect", "incomplete"),
                ("Timed out prospect", "timeout"),
            ]:
                page.get_by_label("Business name").fill(name)
                page.get_by_label("Source link (HTTPS)").fill(
                    f"https://example.test/{mode}"
                )
                page.get_by_label("Date you checked the source").fill("2026-11-05")
                page.get_by_label("What did you observe?").fill(
                    "Reviewed public source"
                )
                page.evaluate(
                    """mode => {
                  window.__prospectFetch = window.fetch;
                  window.fetch = async (...args) => {
                    const response = await window.__prospectFetch(...args);
                    if (String(args[0]) !== '/api/crm/research-prospects') return response;
                    if (mode === 'lost') throw new Error('Connection lost');
                    if (mode === 'timeout') return new Response('{"error":"Request timed out"}', {status: 408, headers: {'Content-Type': 'application/json'}});
                    return new Response('{}', {status: 200, headers: {'Content-Type': 'application/json'}});
                  };
                }""",
                    mode,
                )
                page.get_by_role("button", name="Save prospect").click()
                page.get_by_role("alert").get_by_text(
                    "We could not confirm whether the prospect was saved", exact=False
                ).wait_for()
                page.get_by_role(
                    "heading", name=f"Research prospect: {name}"
                ).wait_for()
                assert page.get_by_label("Business name").input_value() == name
                assert page.get_by_role("button", name="Save prospect").is_disabled()
                if mode == "lost":
                    page.get_by_role("button", name="Contacts", exact=True).click()
                    page.get_by_role("button", name="Leads", exact=True).click()
                    assert page.get_by_role(
                        "button", name="Save prospect"
                    ).is_disabled(), "uncertainty must survive switching CRM sections"
                page.get_by_role(
                    "button", name="I checked my leads; allow another save"
                ).click()
                assert page.get_by_role("button", name="Save prospect").is_enabled()
                page.evaluate("window.fetch = window.__prospectFetch")
            expect_dialog(lambda dialog: dialog.accept())
            page.get_by_role("link", name="Marketplace", exact=True).click()
            page.locator(".market-card", has_text="Draft Quotations").get_by_role(
                "button", name="Add to my business"
            ).click()
            assert (
                page.evaluate(
                    """async () => (await fetch('/api/apps/quotations/disable', {method:'POST', headers:{authorization:`Bearer ${localStorage.getItem('businessos.session')}`}})).status"""
                )
                == 200
            )
            page.get_by_role(
                "link", name="Customer Relationship Manager", exact=True
            ).click()
            page.get_by_role("button", name="Leads", exact=True).click()
            finder_lead.get_by_role(
                "link", name="Turn on Draft Quotations to create a quote"
            ).wait_for()
            assert (
                page.evaluate(
                    """async () => (await fetch('/api/apps/quotations/enable', {method:'POST', headers:{authorization:`Bearer ${localStorage.getItem('businessos.session')}`}})).status"""
                )
                == 200
            )
            page.reload(wait_until="domcontentloaded")
            page.get_by_role("button", name="Leads", exact=True).click()
            finder_lead.get_by_role("link", name="Create a quote for this lead").click()
            # Workspaces load lazily; wait for the quote form before reading it.
            page.get_by_label("Linked lead (optional)").wait_for()
            assert page.get_by_label("Customer").input_value() != ""
            assert page.get_by_label("Linked lead (optional)").input_value() != ""
            page.get_by_label("Title", exact=True).fill("Browser quote")
            page.get_by_label("Currency code (for example, USD)").fill("INR")
            page.get_by_label("Description 1").fill("Business cards")
            page.get_by_label("Quantity 1").fill("2")
            page.get_by_label("Unit price 1").fill("10.50")
            page.get_by_label("Terms and exclusions").fill("Delivery excluded")
            page.get_by_role("button", name="Save", exact=True).click()
            quote = page.locator(
                "article", has=page.get_by_role("heading", name="Browser quote")
            )
            quote.wait_for()
            assert (
                quote.get_by_role("button", name="Download printable quote").count()
                == 0
            )
            mismatch = page.evaluate("""async () => {
              const headers = {authorization: `Bearer ${localStorage.getItem('businessos.session')}`, 'content-type': 'application/json'};
              const quotes = await (await fetch('/api/customer-work/quotes', {headers})).json();
              return (await fetch(`/api/customer-work/quotes/${quotes[0].id}/decision`, {method:'POST', headers, body:JSON.stringify({revision:quotes[0].revision, status:'approved', expectedSeller:{email:'outdated@example.test'}})})).status;
            }""")
            assert mismatch == 409
            changed_contact = page.evaluate("""async () => {
              const headers = {authorization: `Bearer ${localStorage.getItem('businessos.session')}`, 'content-type': 'application/json'};
              const contacts = await (await fetch('/api/customer-work/contacts', {headers})).json();
              const contact = contacts.find(item => item.name === 'Finder Shop');
              return (await fetch(`/api/customer-work/contacts/${contact.id}`, {method:'PUT', headers, body:JSON.stringify({revision:contact.revision, phone:'555-9876'})})).status;
            }""")
            assert changed_contact == 200
            expect_dialog(lambda dialog: dialog.accept())
            quote.get_by_role("button", name="Approve exact quote").click()
            page.get_by_text(
                "Customer details changed. The quote has been refreshed", exact=False
            ).wait_for()
            assert (
                quote.get_by_role("button", name="Download printable quote").count()
                == 0
            )

            def approve(dialog):
                assert "research-ui@example.test" in dialog.message
                assert "Example Printer Private Limited" in dialog.message
                assert "Finder Shop" in dialog.message
                assert "555-9876" in dialog.message
                dialog.accept()

            expect_dialog(approve)
            quote.get_by_role("button", name="Approve exact quote").click()
            with page.expect_download() as quote_download:
                quote.get_by_role("button", name="Download printable quote").click()
            printable = Path(quote_download.value.path()).read_text(encoding="utf-8")
            assert (
                "Finder Shop" in printable
                and "INR 21.00" in printable
                and "Delivery excluded" in printable
            )
            assert "research-ui@example.test" in printable, (
                "approved quote must include the business profile contact"
            )
            assert "42 Example Street" in printable and "123456" in printable, (
                "approved quote must include saved business address"
            )
            assert "Legal name: Example Printer Private Limited" in printable
            expect_dialog(lambda dialog: dialog.accept("Customer confirmed by phone"))
            quote.get_by_role("button", name="Record customer acceptance").click()
            quote.get_by_text(
                "Customer decision evidence: Customer confirmed by phone"
            ).wait_for()
            page.get_by_role(
                "link", name="Customer Relationship Manager", exact=True
            ).click()
            page.get_by_role("button", name="Leads", exact=True).click()
            finder_lead.wait_for()
            assert "won" in finder_lead.inner_text()
            assert "Customer confirmed by phone" in finder_lead.inner_text()
            page.route(
                "**/api/state",
                lambda route: route.fulfill(
                    status=200, content_type="application/json", body='{"workflows":[]}'
                ),
                times=1,
            )
            # Activity lives under the folded "More tools" sidebar group. In icon-only
            # (narrow or high-zoom) mode the group header is hidden and every link shows.
            page.get_by_role("link", name="Settings", exact=True).wait_for()  # menu loaded
            more_tools = page.get_by_role("button", name="More tools")
            if more_tools.is_visible() and more_tools.get_attribute("aria-expanded") == "false":
                more_tools.click()
            page.get_by_role("link", name="Activity", exact=True).click()
            page.get_by_role("heading", name="Activity unavailable").wait_for(
                timeout=5000
            )
            assert page.get_by_text("No system events recorded yet.").count() == 0
            page.get_by_role("button", name="Try again").click()
            page.get_by_text(
                "The system event log failed its consistency check.", exact=False
            ).wait_for()
            page.locator("summary", has_text="System events").click()
            page.get_by_role("button", name="Check event log consistency").click()
            page.get_by_text(
                "The event log passed its consistency check.", exact=False
            ).wait_for()
            assert len(integrity_checks) == 2
            assert (
                page.evaluate(
                    """async () => (await fetch('/api/workspace/export', {headers:{authorization:`Bearer ${localStorage.getItem('businessos.session')}`}})).status"""
                )
                == 200
            )
            with page.expect_download() as download_info:
                page.get_by_role("button", name="Download support events").click()
            report = json.loads(
                Path(download_info.value.path()).read_text(encoding="utf-8")
            )
            assert report["logConsistency"] == "inconsistent", (
                "export must recheck rather than reuse the earlier consistent status"
            )
            assert report["eventsStatus"] == "available"
            assert any(
                event["action"] == "workspace.export-generated"
                for event in report["events"]
            ), "export must include events recorded after Activity opened"
            assert any(
                event["action"] == "crm.research-prospect-saved"
                for event in report["events"]
            )
            assert "research-ui@example.test" not in json.dumps(report)
            assert "Public request" not in json.dumps(report)

            def malformed_activity(route):
                response = route.fetch()
                payload = response.json()
                payload["audit"] = [None]
                route.fulfill(response=response, json=payload)

            page.route("**/api/state", malformed_activity, times=1)
            with page.expect_download() as malformed_download:
                page.get_by_role("button", name="Download support events").click()
            malformed_report = json.loads(
                Path(malformed_download.value.path()).read_text(encoding="utf-8")
            )
            assert (
                malformed_report["eventsStatus"] == "unavailable"
                and malformed_report["events"] == []
            )
            page.get_by_text(
                "Recent events could not be retrieved.", exact=False
            ).wait_for()
            page.get_by_role("button", name="Download support events").wait_for()
            page.route("**/api/state", lambda route: route.abort("failed"), times=1)
            with page.expect_download() as unavailable_download:
                page.get_by_role("button", name="Download support events").click()
            unavailable_report = json.loads(
                Path(unavailable_download.value.path()).read_text(encoding="utf-8")
            )
            assert unavailable_report["logConsistency"] == "unavailable", (
                "a failed export-time check must not report stale consistency"
            )
            assert (
                unavailable_report["eventsStatus"] == "unavailable"
                and unavailable_report["events"] == []
            )
            page.get_by_role("link", name="Settings", exact=True).click()
            page.get_by_role("button", name="Sign out", exact=True).click()
            page.get_by_label("Email address").fill("research-ui@example.test")
            page.get_by_label("Password", exact=True).fill("Research-ui-password-2026")
            page.get_by_role("button", name="Sign in", exact=True).click()
            page.get_by_role(
                "link", name="Customer Relationship Manager", exact=True
            ).wait_for()
            page.goto(match.group(), wait_until="domcontentloaded")
            page.get_by_role("link", name=re.compile("Follow-ups overdue")).wait_for()
            assert (
                page.get_by_text(
                    "Create a recovery code before you need it.", exact=False
                ).count()
                == 0
            )
            page.get_by_role(
                "link", name="Customer Relationship Manager", exact=True
            ).click()
            page.get_by_role("button", name="Leads", exact=True).click()
            page.get_by_role("heading", name="Research prospect: YC Company").wait_for()
            assert "Discussed a quote with the customer" in csv_lead.inner_text()
            restored_finder = page.locator(
                "article",
                has=page.get_by_role("heading", name="Research prospect: Finder Shop"),
            )
            assert (
                restored_finder.get_by_role(
                    "link", name="Open reviewed source"
                ).get_attribute("href")
                == "https://example.test/reviewed"
            )

            def malformed_source(route):
                response = route.fetch()
                records = response.json()
                for record in records:
                    if record.get("title") == "Research prospect: Finder Shop":
                        record["research"]["sourceUrl"] = (
                            "http://user:secret@example.test/unsafe"
                        )
                route.fulfill(response=response, json=records)

            page.route("**/api/customer-work/leads", malformed_source)
            page.reload(wait_until="domcontentloaded")
            page.get_by_role("button", name="Leads", exact=True).click()
            restored_finder.get_by_text("Link unavailable").wait_for()
            assert (
                restored_finder.locator('a[href*="example.test/unsafe"]').count() == 0
            )
            assert (
                "Research observation: Public request" in restored_finder.inner_text()
            )
            page.get_by_role("link", name="Settings", exact=True).click()
            password_card = page.locator(
                "div.card", has=page.get_by_role("heading", name="Change password")
            )

            def password_with_log_warning(route):
                response = route.fetch()
                result = response.json()
                result["auditWarning"] = (
                    "The data was saved, but the event log could not record this action. Check the event log before continuing."
                )
                route.fulfill(response=response, json=result)

            page.route("**/api/auth/password", password_with_log_warning)
            password_card.get_by_label("Current password").fill(
                "Research-ui-password-2026"
            )
            password_card.get_by_label("New password", exact=True).fill(
                "Research-ui-new-password-2026"
            )
            password_card.get_by_label("Confirm new password").fill(
                "Research-ui-new-password-2026"
            )
            password_card.get_by_role(
                "button", name="Change password and sign out"
            ).click()
            password_card.get_by_text(
                "Your password was changed.", exact=False
            ).wait_for()
            assert not page.evaluate(
                "Boolean(localStorage.getItem('businessos.session'))"
            )
            password_card.get_by_text(
                "The data was saved, but the event log could not record this action.",
                exact=False,
            ).wait_for()
            password_card.get_by_role("button", name="Continue to sign in").click()
            page.get_by_label("Email address").fill("research-ui@example.test")
            page.get_by_label("Password", exact=True).fill(
                "Research-ui-new-password-2026"
            )
            page.get_by_role("button", name="Sign in", exact=True).click()
            page.get_by_role(
                "link", name="Customer Relationship Manager", exact=True
            ).wait_for()
            page.get_by_role("link", name="Tasks", exact=True).click()
            page.get_by_label("Task title").fill("Keep unsaved task")
            expect_dialog(lambda dialog: dialog.dismiss())
            page.get_by_role("link", name="Settings", exact=True).click()
            assert page.get_by_label("Task title").input_value() == "Keep unsaved task"
            for name, mode in [
                ("Interrupted task", "lost"),
                ("Incomplete task", "incomplete"),
            ]:
                page.get_by_label("Task title").fill(name)

                def interrupted_task(route):
                    assert route.fetch().status == 201
                    if mode == "lost":
                        route.abort("failed")
                    else:
                        route.fulfill(
                            status=200, content_type="application/json", body="{}"
                        )

                page.route("**/api/tasks", interrupted_task, times=1)
                page.get_by_role("button", name="Add task").click()
                page.get_by_role("alert").get_by_text(
                    "We could not confirm whether the task was saved", exact=False
                ).wait_for()
                page.get_by_role("heading", name=name).wait_for()
                assert page.get_by_label("Task title").input_value() == name, (
                    "uncertain task saves must retain the draft"
                )
            page.get_by_label("Task title").fill("")
            interrupted = page.locator(
                "article", has=page.get_by_role("heading", name="Interrupted task")
            )

            def interrupted_status(route):
                assert route.fetch().status == 200
                route.abort("failed")

            page.route("**/api/tasks/*", interrupted_status, times=1)
            interrupted.get_by_role("button", name="Done").click()
            page.get_by_role("alert").get_by_text(
                "We could not confirm whether the task was updated", exact=False
            ).wait_for()
            page.get_by_label("Show tasks").select_option("done")
            page.get_by_role("heading", name="Interrupted task").wait_for()
            page.get_by_label("Show tasks").select_option("open")
            page.get_by_label("Task title").fill("Follow up after log failure")
            page.get_by_label("Due date").fill("2026-12-01")
            task_saved = []

            def task_with_failures(route):
                if route.request.method == "POST":
                    response = route.fetch()
                    result = response.json()
                    assert result["dueDate"] == "2026-12-01"
                    result["auditWarning"] = (
                        "The data was saved, but the event log could not record this action. Check the event log before continuing."
                    )
                    task_saved.append(True)
                    route.fulfill(response=response, json=result)
                elif task_saved:
                    route.fulfill(
                        status=503,
                        content_type="application/json",
                        body=json.dumps({"error": "Synthetic refresh failure"}),
                    )
                else:
                    route.continue_()

            page.route("**/api/tasks**", task_with_failures)
            page.get_by_role("button", name="Add task").click()
            page.get_by_text(
                "Task was saved; reload to refresh the list.", exact=False
            ).wait_for()
            page.get_by_text(
                "The data was saved, but the event log could not record this action.",
                exact=False,
            ).wait_for()
            assert page.get_by_label("Task title").input_value() == ""
            page.unroute("**/api/tasks**")
            page.reload(wait_until="domcontentloaded")
            page.get_by_role("heading", name="Follow up after log failure").wait_for()
            date_text = page.evaluate(
                "new Intl.DateTimeFormat(undefined, {weekday:'short', day:'numeric', month:'short', year:'numeric', timeZone:'UTC'}).format(new Date('2026-12-01T00:00:00Z'))"
            )
            assert (
                f"due {date_text}"
                in page.locator(
                    "article",
                    has=page.get_by_role("heading", name="Follow up after log failure"),
                ).inner_text()
            )
            page.get_by_role("link", name="Settings", exact=True).click()
            page.get_by_role("button", name="Sign out", exact=True).click()
            page.get_by_role("button", name="Use a recovery code").click()
            page.get_by_label("Email address").fill("research-ui@example.test")
            page.get_by_label("Recovery code").fill(saved_recovery_code)
            page.get_by_label("New password", exact=True).fill(
                "Recovered-research-password-2026"
            )
            page.get_by_label("Confirm new password").fill(
                "Recovered-research-password-2026"
            )

            def incomplete_reset_response(route):
                assert route.fetch().status == 200
                route.fulfill(status=200, content_type="application/json", body="{}")

            page.route("**/api/auth/recover", incomplete_reset_response, times=1)
            page.get_by_role("button", name="Reset password").click()
            page.get_by_role("alert").get_by_text(
                "We could not confirm whether your password was reset", exact=False
            ).wait_for(timeout=5000)
            page.get_by_role("button", name="Return to sign in", exact=True).click()
            page.get_by_label("Password", exact=True).fill(
                "Recovered-research-password-2026"
            )
            page.get_by_role("button", name="Sign in", exact=True).click()
            page.get_by_role("link", name="Settings", exact=True).click()
            page.locator("#recovery-current-password").fill(
                "Recovered-research-password-2026"
            )
            page.get_by_role("button", name="Create recovery code").click()
            new_recovery_code = page.locator("[role=status] code").inner_text()
            assert new_recovery_code != saved_recovery_code
            page.get_by_role("button", name="I've saved this code").click()
            page.get_by_role("button", name="Sign out", exact=True).click()
            page.get_by_role("button", name="Use a recovery code").click()
            page.get_by_label("Email address").fill("research-ui@example.test")
            page.get_by_label("Recovery code").fill(new_recovery_code)
            page.get_by_label("New password", exact=True).fill(
                "Recovered-again-password-2026"
            )
            page.get_by_label("Confirm new password").fill(
                "Recovered-again-password-2026"
            )
            page.route("**/api/auth/recover", failed_after_commit, times=1)
            page.get_by_role("button", name="Reset password").click()
            page.get_by_role("alert").get_by_text(
                "We could not confirm whether your password was reset", exact=False
            ).wait_for(timeout=5000)
            page.get_by_role("button", name="Return to sign in", exact=True).click()
            page.get_by_label("Password", exact=True).fill(
                "Recovered-again-password-2026"
            )
            page.get_by_role("button", name="Sign in", exact=True).click()
            page.get_by_role("link", name="Settings", exact=True).click()
            password_card.get_by_label("Current password").fill(
                "Recovered-again-password-2026"
            )
            password_card.get_by_label("New password", exact=True).fill(
                "Interrupted-change-password-2026"
            )
            password_card.get_by_label("Confirm new password").fill(
                "Interrupted-change-password-2026"
            )
            page.unroute("**/api/auth/password")
            page.route(
                "**/api/auth/password", lambda route: route.abort("failed"), times=1
            )
            password_card.get_by_role(
                "button", name="Change password and sign out"
            ).click()
            password_card.get_by_text(
                "We could not confirm whether your password was changed", exact=False
            ).wait_for(timeout=5000)
            assert not page.evaluate(
                "Boolean(localStorage.getItem('businessos.session'))"
            )
            password_card.get_by_role("button", name="Continue to sign in").click()
            page.get_by_label("Email address").fill("research-ui@example.test")
            page.get_by_label("Password", exact=True).fill(
                "Recovered-again-password-2026"
            )
            page.get_by_role("button", name="Sign in", exact=True).click()
            page.get_by_role("link", name="Settings", exact=True).click()
            password_card.get_by_label("Current password").fill(
                "Recovered-again-password-2026"
            )
            password_card.get_by_label("New password", exact=True).fill(
                "Interrupted-change-password-2026"
            )
            password_card.get_by_label("Confirm new password").fill(
                "Interrupted-change-password-2026"
            )

            def lose_password_response(route):
                assert route.fetch().status == 200
                route.fulfill(
                    status=503,
                    content_type="application/json",
                    body='{"error":"Service unavailable"}',
                )

            page.route("**/api/auth/password", lose_password_response, times=1)
            password_card.get_by_role(
                "button", name="Change password and sign out"
            ).click()
            password_card.get_by_text(
                "We could not confirm whether your password was changed", exact=False
            ).wait_for(timeout=5000)
            assert not page.evaluate(
                "Boolean(localStorage.getItem('businessos.session'))"
            )
            password_card.get_by_role("button", name="Continue to sign in").click()
            page.get_by_label("Email address").fill("research-ui@example.test")
            page.get_by_label("Password", exact=True).fill(
                "Interrupted-change-password-2026"
            )
            page.get_by_role("button", name="Sign in", exact=True).click()
            page.get_by_role("link", name="Settings", exact=True).wait_for()
            page.get_by_role("link", name="Settings", exact=True).click()
            page.get_by_role("button", name="Sign out", exact=True).click()
            page.get_by_role("button", name="New here? Create a workspace").click()
            page.get_by_label("Your name").fill("Second Owner")
            page.get_by_label("Email address").fill("second-owner@example.test")
            page.get_by_label("Password", exact=True).fill("Second-owner-password-2026")
            page.route("**/api/auth/register", failed_after_commit, times=1)
            page.route(
                "**/api/auth/status", lambda route: route.abort("failed"), times=1
            )
            page.get_by_role("button", name="Create workspace").click()
            page.get_by_role("alert").get_by_text(
                "We could not confirm whether the workspace was created", exact=False
            ).wait_for(timeout=5000)
            page.get_by_role("button", name="Return to sign in", exact=True).click()
            page.get_by_role("button", name="Sign in", exact=True).click()
            page.get_by_role("link", name="Settings", exact=True).wait_for()
            settle_dialog()
            assert not pending_dialog, "An expected dialog did not appear"
            assert not dialog_errors, dialog_errors
            assert not page_errors, page_errors
            browser.close()
        print(
            "research UI browser test passed: imports, approved quote download, support export and sign-out/sign-in persistence"
        )
    finally:
        process.terminate()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=10)
