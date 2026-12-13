"""Exercise reply uncertainty with synthetic inboxes; never contacts a provider."""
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
with tempfile.TemporaryDirectory(prefix="bos-reply-ui-") as root:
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
            page = browser.new_page(); page.add_init_script("window.businessosDesktop = {}")
            page.goto(origin)
            page.get_by_label("Your name").fill("Owner")
            page.get_by_label("Email address").fill("reply-ui@example.test")
            page.get_by_label("Password", exact=True).fill("Synthetic-password-123")
            page.get_by_role("button", name="Create workspace").click()
            page.get_by_role("link", name="Settings", exact=True).wait_for()
            page.evaluate("""async () => {
              const response = await fetch('/api/apps/crm/install', {method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${localStorage.getItem('businessos.session')}`},body:'{}'});
              if (!response.ok) throw new Error('CRM installation failed');
            }""")
            email = [{"id": mode, "subject": f"Email {mode}", "fromEmail": "buyer@example.test", "content": "Synthetic message", "createdAt": "2026-11-22T00:00:00Z", "reply": None} for mode in ("warning", "lost", "refresh")]
            whatsapp = [{"id": mode, "from": "1234567890", "content": f"WhatsApp {mode}", "receivedAt": "2099-01-01T00:00:00Z", "reply": None} for mode in ("warning", "lost")]
            fail_email_refresh = []
            initial_email_failure = [True]
            def email_route(route):
                if route.request.method == "GET":
                    if initial_email_failure:
                        initial_email_failure.pop(); route.fulfill(status=503, content_type="application/json", body='{"error":"Synthetic initial inbox failure"}'); return
                    if fail_email_refresh:
                        fail_email_refresh.pop(); route.fulfill(status=503, content_type="application/json", body='{"error":"Synthetic refresh failure"}'); return
                    route.fulfill(status=200, content_type="application/json", body=json.dumps(email)); return
                mode = route.request.url.split("/")[-2]
                next(item for item in email if item["id"] == mode)["reply"] = {"status": "sent"}
                if mode == "lost": route.abort("failed"); return
                if mode == "refresh": fail_email_refresh.append(True)
                route.fulfill(status=200, content_type="application/json", body=json.dumps({"reply": {"status": "sent"}, "auditWarning": "Synthetic event log warning"}))
            def whatsapp_route(route):
                if route.request.method == "GET": route.fulfill(status=200, content_type="application/json", body=json.dumps(whatsapp)); return
                mode = route.request.url.split("/")[-2]
                next(item for item in whatsapp if item["id"] == mode)["reply"] = {"status": "sent"}
                if mode == "lost": route.abort("failed"); return
                route.fulfill(status=200, content_type="application/json", body=json.dumps({"reply": {"status": "sent"}, "auditWarning": "Synthetic event log warning"}))
            page.route("**/api/crm/messages**", email_route)
            page.route("**/api/crm/whatsapp/messages**", whatsapp_route)
            config_state = {"ownerId": "synthetic", "configured": False, "phoneNumberId": ""}
            reject_config = [True]
            def config_route(route):
                if route.request.method == "PUT":
                    if reject_config:
                        reject_config.pop()
                        route.fulfill(status=400, content_type="application/json", body='{"error":"Synthetic save rejected"}')
                    else:
                        config_state.update(configured=True, phoneNumberId="1234567890")
                        route.fulfill(status=200, content_type="application/json", body=json.dumps(config_state))
                else:
                    route.fulfill(status=200, content_type="application/json", body=json.dumps(config_state))
            page.route("**/api/crm/whatsapp/config", config_route)
            page.goto(f"{origin}/apps/crm?view=leads")
            page.get_by_text("This local workspace cannot receive Resend webhooks.", exact=False).wait_for()
            page.get_by_text("This local workspace cannot receive Meta webhooks.", exact=False).wait_for()
            email_inbox = page.get_by_role("region", name="Customer email inbox")
            email_inbox.get_by_role("alert").get_by_text("Synthetic initial inbox failure").wait_for()
            assert email_inbox.get_by_text("No customer email received yet.").count() == 0
            email_inbox.get_by_role("button", name="Refresh inbox").click()
            email_inbox.get_by_text("Email warning", exact=True).wait_for()
            assert page.get_by_text("Webhook URL:", exact=False).count() == 0
            page.get_by_label("Receiving address").fill("inbox@example.test")
            page.wait_for_timeout(250)
            prompts = []
            page.once("dialog", lambda dialog: (prompts.append(dialog.message), dialog.dismiss()))
            page.get_by_role("link", name="Settings", exact=True).click()
            page.wait_for_timeout(300)
            assert prompts, "editing the email connection must protect against leaving"
            assert page.get_by_label("Receiving address").input_value() == "inbox@example.test"
            page.get_by_label("Receiving address").fill("")
            page.reload()
            page.get_by_text("This local workspace cannot receive Resend webhooks.", exact=False).wait_for()
            page.get_by_label("Webhook signing secret").fill("whsec_synthetic")
            page.wait_for_timeout(250)
            prompts = []
            page.once("dialog", lambda dialog: (prompts.append(dialog.message), dialog.dismiss()))
            page.get_by_role("link", name="Settings", exact=True).click()
            page.wait_for_timeout(300)
            assert prompts, "an unsaved email secret must protect against leaving"
            page.get_by_label("Webhook signing secret").fill("")
            email_saves = []
            def email_config_route(route):
                if route.request.method != "PUT":
                    route.continue_(); return
                email_saves.append(route.request.post_data_json)
                if len(email_saves) == 1:
                    route.fulfill(status=400, content_type="application/json", body='{"error":"Synthetic email rejection"}')
                elif len(email_saves) == 2:
                    route.fulfill(status=200, content_type="application/json", body='{}')
                else:
                    route.fulfill(status=200, content_type="application/json", body=json.dumps({"ownerId": "synthetic", "emailConfigured": True, "webhookConfigured": False, "fromEmail": "owner@example.test", "inboundAddress": "", "enabled": False, "auditWarning": "Synthetic event log warning"}))
            page.route("**/api/crm/replies/config", email_config_route)
            page.get_by_label("Verified sender email").fill("owner@example.test")
            page.get_by_label("Resend API key").fill("synthetic-email-key")
            page.get_by_role("button", name="Save reply settings").click()
            page.get_by_role("alert").get_by_text("Synthetic email rejection").wait_for()
            assert page.get_by_label("Resend API key").input_value() == "synthetic-email-key"
            page.get_by_role("button", name="Save reply settings").click()
            page.get_by_role("alert").get_by_text("could not confirm whether the email settings were saved", exact=False).wait_for()
            assert page.get_by_label("Resend API key").input_value() == "synthetic-email-key"
            page.get_by_role("button", name="Save reply settings").click()
            page.get_by_text("Email reply settings saved. Synthetic event log warning").wait_for()
            assert page.get_by_label("Resend API key").input_value() == ""
            rotations = []
            def intake_route(route):
                rotations.append(True)
                if len(rotations) == 2:
                    route.abort("failed"); return
                route.fulfill(status=201, content_type="application/json", body=json.dumps({"key": ("a" if len(rotations) == 1 else "b") * 64, "auditWarning": "Synthetic intake event log warning"}))
            page.route("**/api/crm/replies/intake-key", intake_route)
            page.get_by_role("button", name="Create intake key").click()
            page.get_by_text("Synthetic intake event log warning", exact=False).wait_for()
            assert page.get_by_label("New intake key — copy now").input_value() == "a" * 64
            page.once("dialog", lambda dialog: dialog.accept())
            page.get_by_role("button", name="Rotate intake key").click()
            page.get_by_role("alert").get_by_text("previous key may no longer work", exact=False).wait_for()
            assert page.get_by_label("New intake key — copy now").count() == 0
            page.once("dialog", lambda dialog: dialog.accept())
            page.get_by_role("button", name="Rotate intake key").click()
            page.get_by_text("Synthetic intake event log warning", exact=False).wait_for()
            assert page.get_by_label("New intake key — copy now").input_value() == "b" * 64
            for mode in ("warning", "lost", "refresh"):
                card = page.locator("article", has=page.get_by_text(f"Email {mode}", exact=True))
                card.get_by_label("Your reply").fill("Synthetic response")
                page.once("dialog", lambda dialog: dialog.accept())
                card.get_by_role("button", name="Send reply").click()
                inbox = page.get_by_role("region", name="Customer email inbox")
                if mode == "lost": inbox.get_by_role("alert").get_by_text("We could not confirm the reply outcome", exact=False).wait_for()
                elif mode == "refresh":
                    inbox.get_by_text("The inbox could not be refreshed", exact=False).wait_for()
                    inbox.get_by_role("button", name="Refresh inbox").click()
                else: inbox.get_by_text("Synthetic event log warning", exact=False).wait_for()
                card.get_by_text("Reply sent", exact=False).wait_for()
                assert card.get_by_role("button", name="Send reply").count() == 0
            inbox = page.get_by_role("region", name="WhatsApp inbox")
            inbox.get_by_label("Phone number ID").fill("1234567890")
            inbox.get_by_label("System user access token").fill("synthetic-access")
            inbox.get_by_label("Meta app secret").fill("synthetic-secret")
            inbox.get_by_label("Webhook verification token").fill("synthetic-verify")
            inbox.get_by_role("button", name="Save WhatsApp connection").click()
            inbox.get_by_role("alert").get_by_text("Synthetic save rejected").wait_for()
            assert inbox.get_by_label("System user access token").input_value() == "synthetic-access"
            assert inbox.get_by_label("Meta app secret").input_value() == "synthetic-secret"
            assert inbox.get_by_label("Webhook verification token").input_value() == "synthetic-verify"
            inbox.get_by_role("button", name="Save WhatsApp connection").click()
            inbox.get_by_text("WhatsApp connection saved.").wait_for()
            assert inbox.get_by_label("System user access token").input_value() == ""
            inbox.get_by_label("Phone number ID").fill("1234567891")
            prompts = []
            page.once("dialog", lambda dialog: (prompts.append(dialog.message), dialog.dismiss()))
            page.get_by_role("link", name="Settings", exact=True).click()
            page.wait_for_timeout(300)
            assert prompts, "editing only the phone number ID must protect against leaving"
            assert inbox.get_by_label("Phone number ID").input_value() == "1234567891"
            inbox.get_by_label("Phone number ID").fill("1234567890")
            for mode in ("warning", "lost"):
                card = page.locator("article", has=page.get_by_text(f"WhatsApp {mode}", exact=True))
                card.get_by_label("Your reply").fill("Synthetic response")
                page.once("dialog", lambda dialog: dialog.accept())
                card.get_by_role("button", name="Send reply").click()
                inbox = page.get_by_role("region", name="WhatsApp inbox")
                if mode == "lost": inbox.get_by_role("alert").get_by_text("We could not confirm the reply outcome", exact=False).wait_for()
                else: inbox.get_by_text("Synthetic event log warning", exact=False).wait_for()
                card.get_by_text("Reply sent", exact=False).wait_for()
                assert card.get_by_role("button", name="Send reply").count() == 0
            email_disconnects = []
            whatsapp_disconnects = []
            def email_disconnect(route):
                if route.request.method != "DELETE": route.fallback(); return
                email_disconnects.append(True)
                if len(email_disconnects) == 1: route.fulfill(status=200, content_type="application/json", body='{}'); return
                route.fulfill(status=200, content_type="application/json", body=json.dumps({"emailConfigured": False, "enabled": False, "auditWarning": "Synthetic email disconnect log warning"}))
            def whatsapp_disconnect(route):
                if route.request.method != "DELETE": route.fallback(); return
                whatsapp_disconnects.append(True)
                if len(whatsapp_disconnects) == 1: route.fulfill(status=200, content_type="application/json", body='{}'); return
                config_state.update(configured=False, phoneNumberId="")
                route.fulfill(status=200, content_type="application/json", body=json.dumps({**config_state, "auditWarning": "Synthetic WhatsApp disconnect log warning"}))
            page.route("**/api/crm/replies/config", email_disconnect)
            page.route("**/api/crm/whatsapp/config", whatsapp_disconnect)
            page.get_by_label("Receiving address").fill("pending@example.test")
            page.get_by_label("Webhook signing secret").fill("whsec_pending")
            page.once("dialog", lambda dialog: dialog.accept())
            page.get_by_role("button", name="Disconnect email sender").click()
            page.get_by_role("alert").get_by_text("could not confirm whether email was disconnected", exact=False).wait_for()
            assert page.get_by_label("Webhook signing secret").input_value() == "whsec_pending"
            page.once("dialog", lambda dialog: dialog.accept())
            page.get_by_role("button", name="Disconnect email sender").click()
            page.get_by_text("Synthetic email disconnect log warning", exact=False).wait_for()
            assert page.get_by_label("Receiving address").input_value() == ""
            assert page.get_by_label("Webhook signing secret").input_value() == ""
            inbox.get_by_label("System user access token").fill("pending-token")
            page.once("dialog", lambda dialog: dialog.accept())
            inbox.get_by_role("button", name="Disconnect WhatsApp").click()
            inbox.get_by_role("alert").get_by_text("could not confirm whether WhatsApp was disconnected", exact=False).wait_for()
            assert inbox.get_by_label("System user access token").input_value() == "pending-token"
            page.once("dialog", lambda dialog: dialog.accept())
            inbox.get_by_role("button", name="Disconnect WhatsApp").click()
            inbox.get_by_text("Synthetic WhatsApp disconnect log warning", exact=False).wait_for()
            assert inbox.get_by_label("System user access token").input_value() == ""
            assert inbox.get_by_label("Phone number ID").input_value() == ""
            browser.close()
    finally:
        process.terminate()
        try: process.wait(timeout=10)
        except subprocess.TimeoutExpired: process.kill(); process.wait(timeout=10)
print("CRM reply uncertainty UI passed with synthetic providers")
