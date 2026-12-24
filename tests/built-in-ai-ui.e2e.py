"""AI & Connections: the built-in AI downloads with progress, cancels, continues, installs and is removed without Ollama. Speech is sent to it as WAV."""
import base64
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
with tempfile.TemporaryDirectory(prefix="bos-built-in-ai-ui-") as root:
    env = {**os.environ, "BUSINESSOS_DATA_ROOT": root, "HOST": "127.0.0.1", "PORT": "0", "BUSINESSOS_STORAGE": "json", "BUSINESSOS_DESKTOP_MODE": "1", "OLLAMA_URL": "http://127.0.0.1:9"}
    if PACKAGED:
        env["ELECTRON_RUN_AS_NODE"] = "1"
        command = [str(ROOT / "dist-desktop/win-unpacked/BusinessOS.exe"), str(ROOT / "dist-desktop/win-unpacked/resources/app.asar/apps/server.mjs")]
    else:
        command = ["node", "apps/server.mjs"]
        env["BUSINESSOS_AI_ENGINE"] = sys.executable  # present is enough; no model is started here
    process = subprocess.Popen(command, cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    try:
        origin = re.search(r"http://127\.0\.0\.1:\d+", process.stdout.readline()).group()
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path=os.environ.get("BUSINESSOS_TEST_CHROME", r"C:\Program Files\Google\Chrome\Application\chrome.exe"), headless=True, args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
            page = browser.new_context(permissions=["microphone"]).new_page()
            page.goto(origin)
            page.get_by_label("Your name").fill("Owner")
            page.get_by_label("Email address").fill("ai@example.test")
            page.get_by_label("Password", exact=True).fill("Synthetic-password-123")
            page.get_by_role("button", name="Create workspace").click()
            page.get_by_role("region", name="Start with your business").wait_for()
            token = page.evaluate("localStorage.getItem('businessos.session')")

            # The real server reports the engine. The download itself is replaced below.
            status = page.request.get(f"{origin}/api/built-in-ai", headers={"authorization": f"Bearer {token}"}).json()
            assert status["supported"] and not status["installed"] and status["canChange"], status
            now = dict(status)
            def built_in(route):
                method = route.request.method
                if method == "POST": now.update(downloading=True, bytes=status["totalBytes"] // 4)
                if method == "DELETE": now.update(downloading=False, installed=False, ready=False, bytes=0)
                route.fulfill(status=200, content_type="application/json", body=json.dumps(now))
            page.route("**/api/built-in-ai", built_in)
            page.goto(f"{origin}/connections")
            section = page.locator(".local-ai")
            section.get_by_role("button", name="Download AI").wait_for()
            section.get_by_text("English and Hindi speech").wait_for()
            assert section.get_by_text("Install Ollama").count() == 0, "the engine is built in"
            section.get_by_role("button", name="Download AI").click()
            section.get_by_role("progressbar", name="AI download progress").wait_for()
            section.get_by_text("25% of 3.1 GB").wait_for()
            section.get_by_role("button", name="Cancel").click()
            section.get_by_role("button", name="Download AI").click()
            section.get_by_text("25% of 3.1 GB").wait_for()
            now.update(downloading=False, bytes=status["totalBytes"] // 2, error="The download stopped early. Try again; it continues where it stopped.")
            section.get_by_role("alert").get_by_text("continues where it stopped").wait_for()
            section.get_by_role("button", name="Continue download").click()
            now.update(downloading=False, installed=True, ready=True, bytes=status["totalBytes"], error=None)
            section.get_by_text("with no internet needed").wait_for()
            section.locator(".tag.green").get_by_text("Ready").wait_for()
            section.get_by_role("button", name="Remove").click()
            section.get_by_role("button", name="Download AI").wait_for()


            # With the voice model installed, a recording reaches this computer's AI as 16 kHz mono WAV.
            heard = []
            page.route("**/api/voice-model", lambda route: route.fulfill(status=200, content_type="application/json", body=json.dumps({"installed": True, "supported": True, "canRemove": True, "cloudVoiceAllowed": False, "totalBytes": 1, "progress": {"bytes": 1}})))
            def transcribe(route):
                heard.append(route.request.post_data_json)
                route.fulfill(status=200, content_type="application/json", body=json.dumps({"text": "open invoices"}))
            page.route("**/api/guide/transcribe", transcribe)
            page.goto(f"{origin}/tasks")
            page.get_by_role("button", name="Open the assistant").click()
            page.get_by_role("button", name="Speak to the assistant").click()
            page.get_by_text("Listening…").wait_for()
            page.wait_for_timeout(1500)
            page.get_by_role("button", name="Stop listening").click()
            page.get_by_text("open invoices", exact=True).first.wait_for()
            wav = base64.b64decode(heard[0]["audio"])
            assert heard[0]["mimeType"] == "audio/wav" and wav[:4] == b"RIFF" and wav[8:16] == b"WAVEfmt ", heard[0]["mimeType"]
            assert int.from_bytes(wav[22:24], "little") == 1 and int.from_bytes(wav[24:28], "little") == 16000 and int.from_bytes(wav[34:36], "little") == 16
            assert len(wav) == 44 + int.from_bytes(wav[40:44], "little") and len(wav) > 16000 and any(wav[44:]), len(wav)
            browser.close()
    finally:
        process.terminate(); process.wait(timeout=10)
print("built-in AI setup UI passed")
