"""Check that a server exit during a canceled native dialog is surfaced."""
import os
from pathlib import Path
import re
import socket
import subprocess
import sys
import tempfile
import time
from urllib.request import urlopen
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
mode = "open" if "--restore" in sys.argv else "save"
with tempfile.TemporaryDirectory(prefix="bos-dialog-exit-") as directory:
    profile = Path(directory)
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]
    env = {**os.environ, "BUSINESSOS_TEST_PROFILE": str(profile), "BUSINESSOS_TEST_CDP_PORT": str(port), "BUSINESSOS_TEST_ARCHIVE": str(profile / "backup.bos"), "BUSINESSOS_TEST_EXIT_DURING_DIALOG": mode}
    if "--packaged" in sys.argv:
        env["BUSINESSOS_TEST_PACKAGED_ASAR"] = str(ROOT / "dist-desktop/win-unpacked/resources/app.asar")
    process = subprocess.Popen([str(ROOT / "node_modules/electron/dist/electron.exe"), str(ROOT / "tests/desktop-ui-harness.cjs")], cwd=ROOT, env=env, stdout=subprocess.DEVNULL)
    try:
        with sync_playwright() as playwright:
            deadline = time.monotonic() + 30
            while True:
                if process.poll() is not None:
                    raise RuntimeError("Desktop exited before opening")
                try:
                    urlopen(f"http://127.0.0.1:{port}/json/version", timeout=1).close()
                    break
                except Exception:
                    if time.monotonic() > deadline:
                        raise
                    time.sleep(0.2)
            browser = playwright.chromium.connect_over_cdp(f"http://127.0.0.1:{port}")
            deadline = time.monotonic() + 15
            while not browser.contexts or not browser.contexts[0].pages:
                if process.poll() is not None or time.monotonic() > deadline:
                    raise RuntimeError("Desktop window did not open")
                time.sleep(0.1)
            page = browser.contexts[0].pages[0]
            page.get_by_label("Your name").fill("Test Owner")
            page.get_by_label("Email address").fill("dialog-test@example.test")
            page.get_by_label("Password", exact=True).fill("Dialog-test-password-2026")
            page.get_by_role("button", name="Create workspace").click()
            page.get_by_role("link", name="Settings", exact=True).click()
            if mode == "open":
                page.get_by_role("button", name="Sign out", exact=True).click()
                page.get_by_text("Restore from an encrypted backup", exact=True).click()
                page.get_by_label("Backup password", exact=True).fill("Synthetic-backup-password-2026")
                page.get_by_label("Type RESTORE BUSINESSOS DATA").fill("RESTORE BUSINESSOS DATA")
                action = "Choose backup to restore"
            else:
                page.get_by_label("Backup password", exact=True).fill("Synthetic-backup-password-2026")
                page.get_by_label("Confirm backup password").fill("Synthetic-backup-password-2026")
                action = "Choose where to save backup"
            before = (profile / "data" / "auth.json").read_bytes()
            try:
                page.get_by_role("button", name=action).click(timeout=5000)
            except Exception:
                pass  # The intended app shutdown can close the page during the click.
            process.wait(timeout=15)
            errors = (profile / "test-shell-errors.log").read_text(encoding="utf-8")
            assert re.search("BusinessOS stopped", errors), errors
            assert not (profile / "backup.bos").exists()
            assert (profile / "data" / "auth.json").read_bytes() == before
            assert not list(profile.glob(".data-before-restore-*"))
            browser.close()
            with socket.socket() as listener:
                listener.bind(("127.0.0.1", 0))
                restart_port = listener.getsockname()[1]
            env.pop("BUSINESSOS_TEST_EXIT_DURING_DIALOG")
            env["BUSINESSOS_TEST_CDP_PORT"] = str(restart_port)
            process = subprocess.Popen([str(ROOT / "node_modules/electron/dist/electron.exe"), str(ROOT / "tests/desktop-ui-harness.cjs")], cwd=ROOT, env=env, stdout=subprocess.DEVNULL)
            deadline = time.monotonic() + 30
            while True:
                if process.poll() is not None:
                    raise RuntimeError("Desktop could not reopen after server exit")
                try:
                    urlopen(f"http://127.0.0.1:{restart_port}/json/version", timeout=1).close()
                    break
                except Exception:
                    if time.monotonic() > deadline:
                        raise
                    time.sleep(0.2)
            browser = playwright.chromium.connect_over_cdp(f"http://127.0.0.1:{restart_port}")
            deadline = time.monotonic() + 15
            while not browser.contexts or not browser.contexts[0].pages:
                if process.poll() is not None or time.monotonic() > deadline:
                    raise RuntimeError("Desktop window did not reopen")
                time.sleep(0.1)
            page = browser.contexts[0].pages[0]
            page.get_by_label("Email address").fill("dialog-test@example.test")
            page.get_by_label("Password", exact=True).fill("Dialog-test-password-2026")
            page.get_by_role("button", name="Sign in", exact=True).click()
            page.get_by_role("link", name="Settings", exact=True).wait_for()
            page.close()
            process.wait(timeout=15)
            assert process.returncode == 0
            assert (profile / "test-shell-errors.log").read_text(encoding="utf-8") == errors
            browser.close()
    finally:
        if process.poll() is None:
            process.kill()
            process.wait(timeout=10)
print(f"desktop {mode} dialog server-exit recovery test passed")
