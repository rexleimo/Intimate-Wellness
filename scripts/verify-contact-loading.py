"""Verify progressive loading in the real local viewport, without waiting for a pelvic cycle."""
import json
import re
import time
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[1]
folder = root / 'docs/evidence/contact-loading'
folder.mkdir(parents=True, exist_ok=True)
report = {'status': 'RUNNING', 'checks': {}, 'errors': [], 'timings': {}}
with sync_playwright() as pw:
    chrome = Path.home() / 'AppData/Local/ms-playwright/chromium-1244/chrome-win64/chrome.exe'
    browser = pw.chromium.launch(headless=True, executable_path=str(chrome) if chrome.exists() else None,
                                 args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    page = browser.new_page(viewport={'width': 1440, 'height': 1100}, reduced_motion='reduce')
    page.on('pageerror', lambda error: report['errors'].append(str(error)))
    page.add_init_script('''window.__contactWorkers=[];const NativeWorker=window.Worker;
      window.Worker=class extends NativeWorker{constructor(...args){super(...args);
        const entry={url:String(args[0]),terminated:false,messages:[]};window.__contactWorkers.push(entry);this.__entry=entry;
        this.addEventListener('message',({data})=>entry.messages.push({completed:data.completed,final:!!data.timeline,at:performance.now()}));}
        terminate(){this.__entry.terminated=true;return super.terminate();}};''')
    button = lambda name: page.get_by_role('button', name=name, exact=True)
    seek = lambda value: page.locator('#contact-progress').evaluate('''(node,value)=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(node,String(value));
      node.dispatchEvent(new Event('input',{bubbles:true}));node.dispatchEvent(new Event('change',{bubbles:true}));}''', value)
    try:
        started = time.monotonic()
        page.goto('http://127.0.0.1:3016/#uterus-study', wait_until='domcontentloaded')
        expect(button('Play')).to_be_enabled(timeout=30000)
        report['timings']['originalMPagePlayableSeconds'] = time.monotonic() - started
        report['initialReadyFrames'] = int(page.locator('.contact-study').get_attribute('data-contact-ready-frames'))
        report['checks']['usableBeforeFullCycle'] = 1 < report['initialReadyFrames'] < 301
        report['checks']['initialOverlayGone'] = page.locator('.contact-status').count() == 0
        expect(button('Peak contact')).to_be_disabled()
        report['checks']['unknownPeakUnavailable'] = True
        button('Play').click()
        expect(page.locator('.pelvic-progress output')).not_to_have_text('0%', timeout=10000)
        button('Pause').click()
        seek(300)
        report['checks']['seekClampsToReadyFrames'] = int(page.locator('#contact-progress').input_value()) < 300
        button('Play').click()
        expect(page.locator('.contact-preparation')).to_contain_text('Waiting for more animation', timeout=10000)
        buffered_step = int(page.locator('#contact-progress').input_value())
        page.wait_for_function('before=>Number(document.querySelector("#contact-progress").value)>before', arg=buffered_step, timeout=15000)
        report['checks']['bufferingAutomaticallyResumes'] = True
        button('Pause').click()
        page.locator('.organ-stage').screenshot(path=folder / 'uterus-progressive-desktop.png')
        page.get_by_label('Language', exact=True).select_option('zh-CN')
        page.set_viewport_size({'width': 390, 'height': 844})
        expect(page.locator('.contact-preparation')).to_contain_text('正在准备后续动画')
        report['checks']['mobileNoOverflow'] = page.locator('.pelvic-study').evaluate('node=>node.scrollWidth<=node.clientWidth')
        page.locator('.pelvic-study').evaluate('node=>node.scrollTop=0')
        page.screenshot(path=folder / 'uterus-progressive-mobile.png')
        page.get_by_label('语言', exact=True).select_option('en')
        started = time.monotonic()
        page.select_option('#mold-family', 'clear')
        expect(button('Play')).to_be_enabled(timeout=30000)
        page.wait_for_function('()=>document.querySelector(".contact-study").dataset.contactReadyFrames>1 && document.querySelector("[data-total]").textContent.includes("135")')
        report['timings']['clearMChangePlayableSeconds'] = time.monotonic() - started
        report['checks']['supersededWorkerTerminated'] = page.evaluate('window.__contactWorkers[0].terminated')
        report['checks']['noEnglishTranslationGaps'] = not re.search(r'[\u3400-\u9fff]', page.locator('.contact-preparation').inner_text())
        page.get_by_role('link', name='Bowel', exact=True).click()
        expect(button('Peak contact')).to_be_enabled(timeout=120000)
        report['checks']['bowelCompletesNormally'] = page.locator('.contact-study').get_attribute('data-contact-ready-frames') == '301'
        report['checks']['completedStatusGone'] = page.locator('.contact-preparation').count() == 0
        seek(300)
        report['checks']['fullTimelineSeek'] = page.locator('#contact-progress').input_value() == '300'
        button('Loop playback').click()
        seek(295)
        button('Play').click()
        expect(button('Play')).to_be_visible(timeout=10000)
        report['checks']['completedPlaybackStopsAtEnd'] = page.locator('#contact-progress').input_value() == '300'
        button('Loop playback').click()
        seek(295)
        button('Play').click()
        page.wait_for_function('()=>Number(document.querySelector("#contact-progress").value)<295', timeout=10000)
        button('Pause').click()
        report['checks']['completedPlaybackLoops'] = True
        original_total = page.locator('[data-total]').inner_text().strip()
        alternate_total = re.search(r'(\d+) mm', page.locator('#mold-size option[value="L"]').inner_text()).group(1)
        page.select_option('#mold-size', 'L')
        page.wait_for_function('total=>document.querySelector("[data-total]").textContent.trim().startsWith(total)', arg=alternate_total)
        expect(button('Peak contact')).to_be_enabled(timeout=30000)
        messages_before = page.evaluate('window.__contactWorkers.map(worker=>worker.messages.length)')
        started = time.monotonic()
        page.select_option('#mold-size', 'M')
        page.wait_for_function('total=>document.querySelector("[data-total]").textContent.trim()===total', arg=original_total)
        expect(button('Peak contact')).to_be_enabled(timeout=30000)
        report['timings']['cachedBowelMReadySeconds'] = time.monotonic() - started
        report['checks']['completedCacheAvoidsRecalculation'] = messages_before == page.evaluate('window.__contactWorkers.map(worker=>worker.messages.length)')
        report['workers'] = page.evaluate('window.__contactWorkers')
        report['checks']['noPageErrors'] = not report['errors']
        assert all(report['checks'].values()), report['checks']
        report['status'] = 'PASS'
    except Exception as error:
        report['status'] = 'FAIL'
        report['failure'] = str(error)
        page.screenshot(path=folder / 'failure.png')
    finally:
        page.goto('about:blank')
        browser.close()
        (folder / 'browser.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
        print(json.dumps({key: value for key, value in report.items() if key != 'workers'}, ensure_ascii=True))
if report['status'] != 'PASS':
    raise SystemExit(1)
