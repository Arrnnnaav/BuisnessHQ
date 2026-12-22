"""Check appointment editing at daylight-saving boundaries in an isolated workspace."""
import os, re, subprocess, sys, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
with tempfile.TemporaryDirectory(prefix="bos-appointment-time-") as data:
    env = dict(os.environ, BUSINESSOS_DATA_ROOT=data, BUSINESSOS_STORAGE="json", BUSINESSOS_DESKTOP_MODE="1", HOST="127.0.0.1", PORT="0")
    command = ["node", "apps/server.mjs"]
    if "--packaged" in sys.argv:
        subprocess.run(["node", "scripts/verify-desktop-package.mjs"], cwd=ROOT, check=True, stdout=subprocess.DEVNULL)
        env["ELECTRON_RUN_AS_NODE"] = "1"
        command = [str(ROOT / "dist-desktop/win-unpacked/BusinessOS.exe"), str(ROOT / "dist-desktop/win-unpacked/resources/app.asar/apps/server.mjs")]
    server = subprocess.Popen(command, cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    try:
        origin = re.search(r"http://127\.0\.0\.1:\d+", server.stdout.readline()).group()
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path=os.environ.get("BUSINESSOS_TEST_CHROME", r"C:\Program Files\Google\Chrome\Application\chrome.exe"), headless=True)
            page = browser.new_page(timezone_id="America/New_York")
            page.add_init_script("window.businessosDesktop = {}")
            page.goto(origin)
            page.get_by_label("Your name").fill("Test owner")
            page.get_by_label("Email address").fill("appointment@example.test")
            page.get_by_label("Password", exact=True).fill("Synthetic-password-2026")
            page.get_by_role("button", name="Create workspace").click()
            page.get_by_role("link", name="Settings", exact=True).wait_for()
            page.evaluate("""async () => {
              const headers = {'content-type':'application/json', authorization:`Bearer ${localStorage.getItem('businessos.session')}`};
              const post = async (path, data) => { const r=await fetch(path,{method:'POST',headers,body:JSON.stringify(data)}); if(!r.ok) throw new Error(path); return r.json(); };
              await post('/api/apps/crm/install', {});
              const c=await post('/api/customer-work/contacts',{name:'Test customer'});
              await post('/api/customer-work/appointments',{title:'Repeated hour',contactId:c.id,startAt:'2026-11-01T06:30:00.000Z',endAt:'2026-11-01T07:30:00.000Z'});
            }""")
            page.goto(f"{origin}/apps/crm?view=appointments")
            page.get_by_role("button", name="Edit Repeated hour").click()
            assert page.get_by_label("Start time", exact=True).input_value() == "2026-11-01T01:30"
            page.get_by_label("Details").fill("Changed details")
            page.get_by_role("button", name="Save", exact=True).click()
            page.get_by_text("Saved", exact=True).wait_for()
            saved = page.evaluate("""async () => (await (await fetch('/api/customer-work/appointments',{headers:{authorization:`Bearer ${localStorage.getItem('businessos.session')}`}})).json())[0]""")
            assert saved["startAt"] == "2026-11-01T06:30:00.000Z"
            page.get_by_label("Title", exact=True).fill("Skipped hour")
            page.get_by_label("Start time", exact=True).fill("2026-03-08T02:30")
            page.get_by_label("End time", exact=True).fill("2026-03-08T03:30")
            page.get_by_role("combobox", name=re.compile("^Customer")).select_option(index=1)
            page.get_by_role("button", name="Save", exact=True).click()
            page.get_by_text("This time does not exist", exact=False).wait_for()
            assert page.get_by_label("Title", exact=True).input_value() == "Skipped hour"
            page.get_by_label("Title", exact=True).fill("Second occurrence")
            page.get_by_label("Start time", exact=True).fill("2027-11-07T01:30")
            page.get_by_label("End time", exact=True).fill("2027-11-07T03:30")
            page.get_by_role("button", name="Save", exact=True).click()
            page.get_by_text("This time occurs twice", exact=False).wait_for()
            page.get_by_label("Start time occurs twice").select_option(index=2)
            page.get_by_role("button", name="Save", exact=True).click()
            page.get_by_text("Saved", exact=True).wait_for()
            saved = page.evaluate("""async () => (await (await fetch('/api/customer-work/appointments',{headers:{authorization:`Bearer ${localStorage.getItem('businessos.session')}`}})).json()).find(x => x.title === 'Second occurrence')""")
            assert saved["startAt"] == "2027-11-07T06:30:00.000Z"
            page.evaluate("""async () => { const r=await fetch('/api/profile',{method:'PUT',headers:{'content-type':'application/json',authorization:`Bearer ${localStorage.getItem('businessos.session')}`},body:JSON.stringify({timezone:'America/Los_Angeles'})}); if(!r.ok) throw new Error('profile'); }""")
            page.reload()
            page.get_by_text("Appointment times use America/Los_Angeles.", exact=True).wait_for()
            page.get_by_label("Title", exact=True).fill("Business zone meeting")
            page.get_by_role("combobox", name=re.compile("^Customer")).select_option(index=1)
            page.get_by_label("Start time", exact=True).fill("2027-12-02T10:00")
            page.get_by_label("End time", exact=True).fill("2027-12-02T11:00")
            page.get_by_role("button", name="Save", exact=True).click()
            page.get_by_text("Saved", exact=True).wait_for()
            saved = page.evaluate("""async () => (await (await fetch('/api/customer-work/appointments',{headers:{authorization:`Bearer ${localStorage.getItem('businessos.session')}`}})).json()).find(x => x.title === 'Business zone meeting')""")
            assert saved["startAt"] == "2027-12-02T18:00:00.000Z"
            page.get_by_role("button", name="Edit Business zone meeting").click()
            assert page.get_by_label("Start time", exact=True).input_value() == "2027-12-02T10:00"
            page.get_by_label("Details").fill("Still in progress")
            page.route("**/api/profile", lambda route: route.abort("failed"), times=1)
            page.get_by_role("button", name="Save", exact=True).click()
            page.get_by_text("Business time zone could not be checked", exact=False).wait_for(timeout=3000)
            assert page.get_by_label("Details").input_value() == "Still in progress"
            page.evaluate("""async () => { const r=await fetch('/api/profile',{method:'PUT',headers:{'content-type':'application/json',authorization:`Bearer ${localStorage.getItem('businessos.session')}`},body:JSON.stringify({timezone:'America/New_York'})}); if(!r.ok) throw new Error('profile'); }""")
            page.get_by_role("button", name="Save", exact=True).click()
            page.get_by_text("Business time zone changed", exact=False).wait_for(timeout=3000)
            assert page.get_by_label("Details").input_value() == "Still in progress"
            def stale_profile(route):
                response = route.fetch()
                profile = response.json()
                profile["timezone"] = "America/Los_Angeles"
                route.fulfill(response=response, json=profile)
            page.route("**/api/profile", stale_profile, times=1)
            with page.expect_response(lambda response: "/api/customer-work/appointments/" in response.url and response.request.method == "PUT") as stale_save:
                page.get_by_role("button", name="Save", exact=True).click()
            assert stale_save.value.status == 409
            page.get_by_text("Business time zone changed", exact=False).wait_for(timeout=3000)
            current = page.evaluate("""async () => (await (await fetch('/api/customer-work/appointments',{headers:{authorization:`Bearer ${localStorage.getItem('businessos.session')}`}})).json()).find(x => x.title === 'Business zone meeting')""")
            assert current["revision"] == saved["revision"] and current["startAt"] == saved["startAt"]
            browser.close()
    finally:
        server.terminate()
        try: server.wait(timeout=10)
        except subprocess.TimeoutExpired: server.kill(); server.wait()
print("appointment daylight-saving browser walkthrough passed")
