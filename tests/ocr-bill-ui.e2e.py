"""Fill a supplier bill from a picture, keep the picture, repeat a bill and read the GST summary,
offline, under the desktop app's security policy."""
import base64
from datetime import date, timedelta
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
            chart = [("1000", "Bank", "asset"), ("1200", "GST input credit", "asset"), ("2000", "Payable", "liability"), ("5000", "Expenses", "expense"), ("4000", "Sales", "revenue")]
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

            # The picture is kept with the bill and can be saved again as a file.
            page.get_by_text("Photo saved").wait_for()
            with page.expect_download() as download:
                page.get_by_role("button", name="Download", exact=True).click()
            assert download.value.suggested_filename == f"{bill['number']}.png", download.value.suggested_filename
            assert Path(download.value.path()).read_bytes() == picture["buffer"]
            page.once("dialog", lambda dialog: dialog.accept())
            page.get_by_role("button", name="Remove", exact=True).click()
            page.get_by_text("Bill file removed.").wait_for()
            page.get_by_label("Add a photo or PDF of this bill").set_input_files({"name": "bill.pdf", "mimeType": "application/pdf", "buffer": digital})
            page.get_by_text("PDF saved").wait_for()

            # Last month's rent repeats: this month is prepared, and only the owner's click records it.
            started_on = (date.today().replace(day=1) - timedelta(days=1)).replace(day=1).isoformat()
            supplier = call("GET", "/api/payables/suppliers")[0]["id"]
            rent = call("POST", "/api/payables/bills", {"supplierId": supplier, "invoiceReference": "RENT-1", "issueDate": started_on, "dueDate": started_on, "lines": [{"description": "Rent", "amountMinor": 1180050}], "taxMinor": 180050, "idempotencyKey": "rent-1"})
            page.reload()
            page.get_by_role("button", name=rent["number"]).click()
            page.get_by_role("button", name="Repeat every month").click()
            page.get_by_role("button", name=re.compile("^Review Shree Ganesh Paper Mart")).click()
            assert (page.locator("form.billing-form").get_by_label("Amount (INR)", exact=True).input_value(), page.get_by_label("GST included in amount (optional)").input_value(), page.get_by_label("Issue date", exact=True).input_value()) == ("11800.50", "1800.50", date.today().replace(day=1).isoformat())
            assert len(call("GET", "/api/payables/bills")["data"]) == 2, "a repeat must never record a bill by itself"
            if "--shot" in sys.argv:
                page.screenshot(path=sys.argv[sys.argv.index("--shot") + 1], full_page=True)
            page.get_by_label("Supplier invoice reference").fill("RENT-2")
            page.get_by_role("button", name="Record supplier bill").click()
            page.get_by_text("Supplier bill recorded.").wait_for()
            page.get_by_text("Ready to check").wait_for(state="detached")
            assert len(call("GET", "/api/payables/bills")["data"]) == 3

            # A sale repeats the same way from Create bill.
            tax = {key: ids["2000"] for key in ("cgstAccountId", "sgstAccountId", "igstAccountId", "cessAccountId")}
            call("PUT", "/api/india-billing/settings", {"supplier": {"legalName": "Seller", "address": "Pune", "gstin": "", "stateCode": "27", "phone": "", "email": ""}, "accounts": {"settlementAccountId": ids["1000"], "receivableAccountId": ids["1200"], "revenueAccountId": ids["4000"], **tax}})
            call("POST", "/api/india-billing/sales", {"mode": "gst_tax_invoice", "issueDate": started_on, "dueDate": started_on, "placeOfSupplyStateCode": "27", "customer": {"name": "Retainer Client", "address": "Pune", "gstin": "", "stateCode": "27"}, "settlement": "credit", "idempotencyKey": "sale-1", "notes": "", "lines": [{"description": "Retainer", "hsnSac": "9983", "quantity": 1, "unitMinor": 1000000, "discountMinor": 0, "gstRateBasisPoints": 1800}]})
            page.goto(f"{origin}/billing")
            page.get_by_role("button", name=re.compile("^Repeat B")).click()
            page.get_by_role("button", name=re.compile("^Review Retainer Client")).click()
            assert len(call("GET", "/api/india-billing/sales")["data"]) == 1
            page.locator("form.billing-form button.btn-primary").click()
            page.get_by_text("Bill issued and recorded as a sale.").wait_for()
            page.get_by_text("Ready to check").wait_for(state="detached")
            repeated = call("GET", "/api/india-billing/sales")["data"][1]
            assert (repeated["totals"]["totalMinor"], repeated["issueDate"], repeated["customerSnapshot"]["name"]) == (1180000, date.today().replace(day=1).isoformat(), "Retainer Client"), repeated

            page.goto(f"{origin}/financial-reports")
            page.get_by_role("tab", name="GST summary").click()
            page.get_by_role("heading", name="GST summary").wait_for()
            with page.expect_download() as download:
                page.get_by_role("button", name="Download CSV").click()
            assert "RENT-2" in Path(download.value.path()).read_text(encoding="utf-8")
            if "--shot" in sys.argv:
                page.screenshot(path=sys.argv[sys.argv.index("--shot") + 1].replace(".png", "-gst.png"), full_page=True)
            assert outside == [], f"the picture reader must stay offline: {outside}"
            browser.close()
            print(f"Bill picture UI passed (first read {first:.1f}s, next {again:.1f}s)")
    finally:
        process.terminate()
        process.wait(timeout=15)
