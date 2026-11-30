"""Inspect the authored rest model in the real built UI without starting a service."""
import atexit
import json
import time
from pathlib import Path
from playwright.sync_api import sync_playwright
from helpers.pelvic_browser import route_offline_assets

root = Path(__file__).resolve().parent.parent
folder = root / 'docs/evidence/pelvic-coupled-repair/browser' / f'authored-rest-{time.time_ns() // 1000000}'
folder.mkdir(parents=True, exist_ok=True)
result = {'scope': 'Rest model and initial frame in actual production UI; not full-cycle acceptance',
          'serverStarted': False, 'completeCycle': False, 'errors': [], 'captures': []}
atexit.register(lambda: (folder / 'captures.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8'))
with sync_playwright() as pw:
    chrome = Path.home() / 'AppData/Local/ms-playwright/chromium-1244/chrome-win64/chrome.exe'
    options = {'headless': True, 'args': ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']}
    if chrome.exists():
        options['executable_path'] = str(chrome)
    browser = pw.chromium.launch(**options)
    context = browser.new_context(viewport={'width': 1280, 'height': 900}, reduced_motion='reduce')
    route_offline_assets(context, root)
    page = context.new_page()
    page.on('pageerror', lambda error: result['errors'].append(str(error)))
    page.goto('http://pelvic-offline.test/#uterus-study', wait_until='domcontentloaded')
    page.locator('#mold-family').wait_for(timeout=30000)
    page.locator('.pelvic-language select').select_option('zh-CN')
    page.locator('#mold-family').select_option('original')
    page.locator('#mold-size').select_option('S')
    page.wait_for_function('Number(document.querySelector("[data-contact-ready-frames]")?.dataset.contactReadyFrames) > 0', timeout=30000)
    page.get_by_role('button', name='侧面', exact=True).click()
    for label in ['透视组织', '路径', '腹壁表面']:
        button = page.get_by_role('button', name=label, exact=True)
        if button.get_attribute('aria-pressed') == 'true':
            button.click()
    page.get_by_label('显示邻近结构', exact=True).uncheck()
    close = page.get_by_role('button', name='接触近景', exact=True)
    if close.get_attribute('aria-pressed') != 'true':
        close.click()
    for name in ['整体', '剖面']:
        if name == '剖面':
            page.get_by_role('button', name='剖面', exact=True).click()
        page.evaluate('() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
        page.locator('.organ-stage').screenshot(path=str(folder / f'{name}.png'), animations='disabled')
        result['captures'].append({'image': f'{name}.png', 'frame': page.locator('#contact-progress').input_value(),
                                   'depth': page.locator('[data-contact-depth]').inner_text()})
    result['requested'] = page.locator('[data-requested]').inner_text()
    result['actual'] = page.locator('[data-advance]').inner_text()
    result['alerts'] = page.get_by_role('alert').all_inner_texts()
    context.close()
    browser.close()
print(json.dumps({'folder': str(folder), **result}, ensure_ascii=False))
if result['errors'] or result['alerts']:
    raise SystemExit(1)
