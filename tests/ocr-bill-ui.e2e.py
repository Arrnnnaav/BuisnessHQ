"""Fill a supplier bill from a picture, offline, under the desktop app's security policy."""
import base64
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
PACKAGED = "--packaged" in sys.argv[1:]
BILL = """<body style="font:15px Arial;width:740px;padding:30px;background:#fff;transform:rotate(1.5deg)">
<h1>Shree Ganesh Paper Mart</h1><p>14 MG Road, Pune 411001<br>GSTIN: 27AAPFU0939F1ZV</p><h3>TAX INVOICE</h3>
<p>Invoice No: SGP/2026/0148 <span style="float:right">Date: 14/12/2026</span></p><p>Due Date: 13/01/2027</p>
<p align=right>Taxable Value 11,400.00<br>CGST @ 9% 1,026.00<br>SGST @ 9% 1,026.00<br><b>Grand Total Rs. 13,452.00</b></p></body>"""

with tempfile.TemporaryDirectory(prefix="bos-ocr-bill-") as root:
    env = {**os.environ, "BUSINESSOS_DATA_ROOT": root, "HOST": "127.0.0.1", "PORT": "0", "BUSINESSOS_STORAGE": "json", "BUSINESSOS_DESKTOP_MODE": "1"}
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
            paper = browser.new_page(viewport={"width": 860, "height": 600}, device_scale_factor=1.5)
            paper.set_content(BILL)
            picture = {"name": "bill.png", "mimeType": "image/png", "buffer": paper.screenshot(full_page=True)}

            digital = paper.pdf(print_background=True)
            encoded = base64.b64encode(picture["buffer"]).decode()
            paper.set_content(f'<body style="margin:0"><img style="width:100%" src="data:image/png;base64,{encoded}">')
            scanned = paper.pdf(print_background=True)

            context = browser.new_context()
            outside = []
            context.on("request", lambda request: None if request.url.startswith((origin, "blob:", "data:")) else outside.append(request.url))
            page = context.new_page()
            page.goto(origin)
            page.get_by_label("Your name").fill("Owner")
            page.get_by_label("Email address").fill("ocr@example.test")
            page.get_by_label("Password", exact=True).fill("Synthetic-password-123")
            page.get_by_role("button", name="Create workspace").click()
            page.get_by_role("region", name="Start with your business").wait_for()
            token = page.evaluate("localStorage.getItem('businessos.session')")

            def call(method, path, data=None):
                response = context.request.fetch(f"{origin}{path}", method=method, headers={"authorization": f"Bearer {token}"}, data=data)
                assert response.ok, f"{path}: {response.status} {response.text()}"
                return response.json()

            call("PUT", "/api/profile", {"currency": "INR"})
            chart = [("1000", "Bank", "asset"), ("1200", "GST input credit", "asset"), ("2000", "Payable", "liability"), ("5000", "Expenses", "expense")]
            ledger = call("POST", "/api/accounting/ledger", {"accounts": [{"code": code, "name": name, "type": kind} for code, name, kind in chart]})
            ids = {account["code"]: account["id"] for account in ledger["accounts"]}
            call("PUT", "/api/payables/settings", {"payableAccountId": ids["2000"], "expenseAccountId": ids["5000"], "settlementAccountId": ids["1000"], "inputTaxAccountId": ids["1200"]})

            page.goto(f"{origin}/payables")
            chooser = page.get_by_label("Picture of the bill")
            chooser.set_input_files({"name": "bill.txt", "mimeType": "text/plain", "buffer": b"bill"})
            page.get_by_text("Choose a photo, screenshot or PDF", exact=False).first.wait_for()
            chooser.set_input_files({"name": "bill.pdf", "mimeType": "application/pdf", "buffer": b"%PDF-1.4"})
            page.get_by_text("This PDF could not be opened", exact=False).wait_for()
            assert chooser.count() == 1

            started = time.monotonic()
            chooser.set_input_files(picture)
            page.get_by_text("Filled in: invoice number, issue date, due date, amount, GST.", exact=False).wait_for(timeout=60000)
            first = time.monotonic() - started
            expected = {"Supplier invoice reference": "SGP/2026/0148", "Issue date": "2026-12-14", "Due date": "2027-01-13", "Amount (INR)": "13452.00", "GST included in amount (optional)": "2052.00", "Supplier name": "Shree Ganesh Paper Mart", "GSTIN (optional)": "27AAPFU0939F1ZV"}
            for label, value in expected.items():
                actual = page.get_by_label(label, exact=True).input_value()
                assert actual == value, f"{label}: {actual!r}"
            # A PDF with real text and a scanned PDF (picture only) fill the same fields.
            for name, document in (("text", digital), ("scan", scanned)):
                page.reload()
                chooser.set_input_files({"name": f"{name}.pdf", "mimeType": "application/pdf", "buffer": document})
                page.get_by_text("Filled in: invoice number, issue date, due date, amount, GST.", exact=False).wait_for(timeout=60000)
                for label, value in expected.items():
                    actual = page.get_by_label(label, exact=True).input_value()
                    assert actual == value, f"{name} PDF {label}: {actual!r}"
            assert call("GET", "/api/payables/bills")["data"] == [], "reading a picture must never record a bill"

            # Save the suggested supplier; reading again selects it, and the owner's click records the bill.
            page.get_by_role("button", name="Save supplier").click()
            page.get_by_text("Supplier saved.").wait_for()
            started = time.monotonic()
            chooser.set_input_files(picture)
            page.get_by_text("Supplier: Shree Ganesh Paper Mart.", exact=False).wait_for(timeout=60000)
            again = time.monotonic() - started
            page.get_by_label("Description", exact=True).fill("Paper")
            page.get_by_role("button", name="Record supplier bill").click()
            page.get_by_text("Supplier bill recorded.").wait_for()
            bill = call("GET", "/api/payables/bills")["data"][0]
            assert (bill["totalMinor"], bill["invoiceReference"]) == (1345200, "SGP/2026/0148"), bill
            assert outside == [], f"the picture reader must stay offline: {outside}"
            if "--shot" in sys.argv:
                page.screenshot(path=sys.argv[sys.argv.index("--shot") + 1], full_page=True)
            browser.close()
            print(f"Bill picture UI passed (first read {first:.1f}s, next {again:.1f}s)")
    finally:
        process.terminate()
        process.wait(timeout=15)
