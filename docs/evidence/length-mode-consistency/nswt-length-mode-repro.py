import json
from pathlib import Path
from playwright.sync_api import expect,sync_playwright

folder=Path(__file__).with_name('length-mode-consistency')
folder.mkdir(exist_ok=True)
chrome=Path.home()/'AppData/Local/ms-playwright/chromium-1244/chrome-win64/chrome.exe'
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=chrome,headless=True,args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    page=browser.new_page(viewport={'width':1440,'height':1080},reduced_motion='reduce')
    page.goto('http://127.0.0.1:3016/#pelvic-study')
    expect(page.get_by_role('button',name='Peak contact',exact=True)).to_be_enabled(timeout=30000)
    page.select_option('#mold-family','clear')
    expect(page.locator('[data-total]')).to_have_text('135 mm',timeout=30000)
    before={'family':page.locator('#mold-family').input_value(),'size':page.locator('#mold-size').input_value(),'total':page.locator('[data-total]').inner_text()}
    page.get_by_role('button',name='Full-length illustration',exact=True).click()
    expect(page.locator('.pelvic-stage canvas')).to_be_visible(timeout=30000)
    after={'family':page.locator('#mold-family').input_value(),'size':page.locator('#mold-size').input_value(),'total':page.locator('[data-total]').inner_text()}
    result={'before':before,'after':after}
    (folder/'selection-before.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
    print(json.dumps(result))
