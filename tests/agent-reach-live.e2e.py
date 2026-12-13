"""Opt-in live external search; uses a generic query and temporary test workspace."""
import os, re, subprocess, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent.parent
with tempfile.TemporaryDirectory(prefix="bos-live-research-ui-") as data:
    env=dict(os.environ,BUSINESSOS_DATA_ROOT=data,BUSINESSOS_STORAGE="json",BUSINESSOS_DESKTOP_MODE="1",HOST="127.0.0.1",PORT="0",ELECTRON_RUN_AS_NODE="1")
    command=[str(root/"dist-desktop/win-unpacked/BusinessOS.exe"),str(root/"dist-desktop/win-unpacked/resources/app.asar/apps/server.mjs")]
    server=subprocess.Popen(command,cwd=root,env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
    try:
        origin=re.search(r"http://127\.0\.0\.1:\d+",server.stdout.readline()).group()
        with sync_playwright() as playwright:
            browser=playwright.chromium.launch(executable_path=os.environ.get("BUSINESSOS_TEST_CHROME",r"C:\Program Files\Google\Chrome\Application\chrome.exe"),headless=True)
            page=browser.new_page()
            page.add_init_script("window.businessosDesktop = {}")
            page.goto(origin)
            page.get_by_label("Your name").fill("Test owner")
            page.get_by_label("Email address").fill("live-search-ui@example.test")
            page.get_by_label("Password",exact=True).fill("Synthetic-password-2026")
            page.get_by_role("button",name="Create workspace").click()
            page.get_by_role("link",name="Settings",exact=True).wait_for()
            page.evaluate("""async () => { const r=await fetch('/api/apps/crm/install',{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${localStorage.getItem('businessos.session')}`},body:'{}'}); if(!r.ok) throw new Error('CRM install failed'); }""")
            page.goto(origin+"/apps/crm?view=leads")
            page.get_by_text("Search public sources with Agent Reach",exact=True).click()
            page.get_by_label("Search terms").fill("independent bakery business directory Jaipur")
            page.get_by_role("button",name="Search",exact=True).click()
            page.get_by_role("button",name="Use this source").first.wait_for(timeout=40000)
            page.get_by_role("button",name="Use this source").first.click()
            source=page.get_by_label("Source link (HTTPS)").input_value()
            assert source.startswith("https://")
            page.get_by_label("Business name").fill("Synthetic research prospect")
            page.get_by_label("Date you checked the source").fill("2026-11-26")
            page.get_by_label("What did you observe?").fill("Synthetic observation for an isolated integration test")
            page.get_by_role("button",name="Save prospect").click()
            page.get_by_role("heading",name="Research prospect: Synthetic research prospect").wait_for()
            lead=page.evaluate("""async () => (await (await fetch('/api/customer-work/leads',{headers:{authorization:`Bearer ${localStorage.getItem('businessos.session')}`}})).json()).find(x=>x.title==='Research prospect: Synthetic research prospect')""")
            assert lead["research"]["sourceUrl"]==source
            print("Packaged live Agent Reach UI search-to-lead passed; source retained")
            browser.close()
    finally:
        server.terminate()
        try: server.wait(timeout=10)
        except subprocess.TimeoutExpired: server.kill(); server.wait()
