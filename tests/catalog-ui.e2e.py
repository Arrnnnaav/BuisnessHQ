"""Exercise catalog review without touching an existing workspace."""
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
with tempfile.TemporaryDirectory(prefix="bos-catalog-ui-") as root:
    env = {**os.environ, "BUSINESSOS_DATA_ROOT": root, "HOST": "127.0.0.1", "PORT": "0", "BUSINESSOS_STORAGE": "json", "BUSINESSOS_DESKTOP_MODE": "1"}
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
            page.add_init_script("window.businessosDesktop = {}")
            page.goto(address.group())
            page.get_by_label("Your name").fill("Catalog Owner")
            page.get_by_label("Email address").fill("catalog-ui@example.test")
            page.get_by_label("Password", exact=True).fill("Synthetic-catalog-password-2026")
            page.get_by_role("button", name="Create workspace").click()
            page.get_by_role("link", name="Settings", exact=True).wait_for()
            page.goto(f"{address.group()}/apps/catalog")
            upload = page.get_by_label("Review catalog CSV files")
            upload.set_input_files({"name": "bad.csv", "mimeType": "text/csv", "buffer": b'Name,Price\n"Flyer"unexpected,20\n'})
            page.get_by_role("alert").get_by_text("Invalid catalog CSV quoting").wait_for()
            assert page.get_by_role("region", name="Catalog import review").count() == 0
            upload.set_input_files({"name": "initial.csv", "mimeType": "text/csv", "buffer": b"Name,Price\nFlyers,10\n"})
            review = page.get_by_role("region", name="Catalog import review")
            review.get_by_text("1 new rows", exact=False).wait_for()
            assert "Flyers" in review.inner_text() and "10" in review.inner_text()
            assert page.evaluate("""async () => (await (await fetch('/api/catalog/workbook', {headers:{authorization:`Bearer ${localStorage.getItem('businessos.session')}`}})).json()).rows.length""") == 0
            review.get_by_role("button", name="Apply reviewed catalog import").click()
            page.get_by_text("Catalog import applied.").wait_for()
            upload.set_input_files({"name": "prices.csv", "mimeType": "text/csv", "buffer": b"Name,Price\nFlyers,20\nCards,5\n"})
            review.get_by_text("1 matching rows updated", exact=False).wait_for()
            assert "10" in review.inner_text() and "20" in review.inner_text() and "Cards" in review.inner_text()
            assert page.get_by_role("button", name="Add row").is_disabled()
            review.get_by_role("button", name="Cancel import").click()
            current = page.evaluate("""async () => (await (await fetch('/api/catalog/workbook', {headers:{authorization:`Bearer ${localStorage.getItem('businessos.session')}`}})).json())""")
            assert current["rows"][0]["cells"]["price"] == "10"
            upload.set_input_files({"name": "prices.csv", "mimeType": "text/csv", "buffer": b"Name,Price\nFlyers,20\nCards,5\n"})
            review.get_by_text("1 matching rows updated", exact=False).wait_for()
            status = page.evaluate("""async ({row}) => (await fetch('/api/catalog/workbook', {method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${localStorage.getItem('businessos.session')}`},body:JSON.stringify({type:'update-cell',rowId:row,columnId:'price',value:'15'})})).status""", {"row": current["rows"][0]["id"]})
            assert status == 200
            review.get_by_role("button", name="Apply reviewed catalog import").click()
            page.get_by_role("alert").get_by_text("changed; review", exact=False).wait_for()
            page.get_by_role("button", name="Review selected files again").click()
            review.get_by_text("1 matching rows updated", exact=False).wait_for()
            assert "15" in review.inner_text()
            review.get_by_role("button", name="Apply reviewed catalog import").click()
            page.get_by_text("Catalog import applied.").wait_for()
            current = page.evaluate("""async () => (await (await fetch('/api/catalog/workbook', {headers:{authorization:`Bearer ${localStorage.getItem('businessos.session')}`}})).json())""")
            assert next(row for row in current["rows"] if row["cells"].get("name") == "Flyers")["cells"]["price"] == "20"
            assert any(row["cells"].get("name") == "Cards" for row in current["rows"])
            def failed_edit(route):
                if route.request.method == "POST":
                    route.fulfill(status=400, content_type="application/json", body='{"error":"Synthetic edit refusal"}')
                else:
                    route.continue_()
            page.route("**/api/catalog/workbook", failed_edit, times=1)
            price = page.get_by_label("Price, row 1")
            price.fill("999")
            price.blur()
            page.get_by_role("alert").get_by_text("Synthetic edit refusal", exact=False).wait_for()
            assert price.input_value() == "20", "a rejected edit must not remain displayed as saved"
            def lost_add_response(route):
                if route.request.method == "POST":
                    assert route.fetch().status == 200
                    route.fulfill(status=503, content_type="application/json", body='{"error":"Unavailable"}')
                else:
                    route.continue_()
            page.route("**/api/catalog/workbook", lost_add_response, times=1)
            page.get_by_role("button", name="Add row").click()
            page.get_by_role("alert").get_by_text("We could not confirm whether the catalog change was saved", exact=False).wait_for()
            assert page.get_by_label("Name, row 3").is_visible()
            for _ in range(2):
                status = page.evaluate("""async () => (await fetch('/api/catalog/workbook', {method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${localStorage.getItem('businessos.session')}`},body:JSON.stringify({type:'add-row',cells:{name:'Duplicate'}})})).status""")
                assert status == 200
            upload.set_input_files({"name": "duplicate.csv", "mimeType": "text/csv", "buffer": b"Name,Price\nDuplicate,30\n"})
            page.get_by_role("alert").get_by_text("Multiple catalog rows share the same name", exact=False).wait_for()
            assert page.get_by_role("region", name="Catalog import review").count() == 0
            browser.close()
    finally:
        process.terminate()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill(); process.wait(timeout=10)
print("catalog import review UI passed")
