import json
from pathlib import Path
from playwright.sync_api import sync_playwright

folder=Path(__file__).with_name('pelvic-evidence-reassessment')
folder.mkdir(exist_ok=True)
chrome=Path.home()/'AppData/Local/ms-playwright/chromium-1244/chrome-win64/chrome.exe'
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=chrome,headless=True,args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    page=browser.new_page(viewport={'width':1440,'height':1100},reduced_motion='reduce')
    errors=[]
    page.on('pageerror',lambda error:errors.append(str(error)))
    page.goto('http://127.0.0.1:3016/#uterus-study')
    page.locator('.pelvic-tag').wait_for()
    page.locator('.contact-medical-evidence > summary').click()
    def capture():
        return {'tag':page.locator('.pelvic-tag').inner_text(),
                'stopExplanation':page.locator('[data-pelvic-topology]').inner_text(),
                'evidence':page.locator('.contact-medical-evidence').inner_text(),
                'links':page.locator('.contact-medical-evidence a').evaluate_all('nodes=>nodes.map(node=>node.href)')}
    english=capture()
    page.get_by_label('Language',exact=True).select_option('zh-CN')
    chinese=capture()
    page.locator('.contact-medical-evidence').screenshot(path=folder/'sources-zh.png')
    result={'english':english,'chinese':chinese,'pageErrors':errors,
            'scope':'Status and source content captured only. Numerical timeline and new physiological behavior were not verified.'}
    (folder/'browser-content.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({'englishTag':english['tag'],'chineseTag':chinese['tag'],'sourceLinks':len(english['links']),'pageErrors':errors},ensure_ascii=False))
    browser.close()
