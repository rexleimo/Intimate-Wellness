"""Capture actual UI only after numerical and displayed-geometry acceptance and candidate installation."""
import argparse
import atexit
import hashlib
import json
import time
from pathlib import Path
from playwright.sync_api import sync_playwright
from helpers.pelvic_browser import route_offline_assets

parser = argparse.ArgumentParser()
parser.add_argument('reports', nargs='+', help='Cycle reports already checked by verify-pelvic-candidate.mjs --install')
parser.add_argument('--url', default='http://localhost:3016/#uterus-study')
parser.add_argument('--offline', action='store_true', help='Render the production build through intercepted local files; starts no HTTP server')
args = parser.parse_args()
root = Path(__file__).resolve().parent.parent
folder = root / 'docs/evidence/pelvic-coupled-repair/browser' / f'run-{time.time_ns() // 1000000}'
folder.mkdir(parents=True, exist_ok=True)
reports = []
for value in args.reports:
    source = root / value
    cycle = json.loads(source.read_text(encoding='utf-8'))
    geometry = json.loads(source.with_name(source.stem + '-geometry.json').read_text(encoding='utf-8'))
    if not cycle['numericalCycleComplete'] or not geometry['geometryAccepted']:
        raise RuntimeError(f'Candidate has not passed numerical and displayed geometry checks: {value}')
    for name, expected in cycle['sourceHashes'].items():
        if hashlib.sha256((root / 'app' / name).read_bytes()).hexdigest() != expected:
            raise RuntimeError(f'Candidate source changed: app/{name}')
    spec = f"{cycle['family']}-{cycle['size']}"
    installed = root / 'public/models/pelvic-timelines' / f'{spec}.plt'
    if installed.read_bytes() != (root / cycle['candidate']['file']).read_bytes():
        raise RuntimeError(f'Installed candidate differs: {spec}')
    reports.append((spec, cycle))

result = {'complete': False, 'visualAcceptance': 'PENDING_IMAGE_REVIEW', 'cycleReports': args.reports,
          'cases': [], 'errors': []}
# Preserve partial evidence if a UI wait, screenshot or assertion fails.
atexit.register(lambda: (folder / 'captures.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8'))
with sync_playwright() as pw:
    chrome = Path.home() / 'AppData/Local/ms-playwright/chromium-1244/chrome-win64/chrome.exe'
    options = {'headless': True, 'args': ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']}
    if chrome.exists():
        options['executable_path'] = str(chrome)
    browser = pw.chromium.launch(**options)
    context = browser.new_context(viewport={'width': 1280, 'height': 900}, reduced_motion='reduce',
                                  record_video_dir=str(folder / 'video'), record_video_size={'width': 1280, 'height': 900})
    if args.offline:
        route_offline_assets(context, root)
    page = context.new_page()
    page.on('pageerror', lambda error: result['errors'].append(str(error)))
    page.goto('http://pelvic-offline.test/#uterus-study' if args.offline else args.url, wait_until='domcontentloaded')
    page.locator('#mold-family').wait_for(timeout=30000)
    stage = page.locator('.organ-stage')

    def button(name):
        return page.get_by_role('button', name=name, exact=True)

    def begin_trace():
        page.evaluate('''() => {
            window.__pelvicPlayback = [];
            const sample = () => {
                const frame = Number(document.querySelector('#contact-progress').value);
                if (window.__pelvicPlayback.at(-1)?.frame !== frame)
                    window.__pelvicPlayback.push({frame, milliseconds: performance.now(),
                        phase: document.querySelector('[data-contact-phase]').textContent});
                if (frame < 300) requestAnimationFrame(sample);
            };
            requestAnimationFrame(sample);
        }''')

    def playback_trace():
        page.wait_for_function('window.__pelvicPlayback.at(-1)?.frame === 300', timeout=1000)
        trace = page.evaluate('window.__pelvicPlayback')
        if len(trace) < 20 or any(b['frame'] <= a['frame'] for a, b in zip(trace, trace[1:])):
            raise RuntimeError('Continuous playback did not produce increasing intermediate frames')
        return trace

    def capture(name):
        stage.screenshot(path=str(folder / f'{name}.png'), animations='disabled')
        return {'image': f'{name}.png', 'frame': int(page.locator('#contact-progress').input_value()),
                'phase': page.locator('[data-contact-phase]').inner_text(),
                'depth': page.locator('[data-contact-depth]').inner_text(),
                'language': page.locator('.contact-study').get_attribute('lang'),
                'viewport': page.viewport_size}

    for spec, cycle in reports:
        page.locator('.pelvic-language select').select_option('en')
        page.locator('#mold-family').select_option(cycle['family'])
        page.locator('#mold-size').select_option(cycle['size'])
        page.locator('[data-contact-ready-frames="301"]').wait_for(timeout=30000)
        button('Peak contact').wait_for(state='visible')
        if not button('Contact close-up').get_attribute('aria-pressed') == 'true':
            button('Contact close-up').click()
        button('Side').click()
        case = {'spec': spec, 'captures': [], 'playback': []}
        result['cases'].append(case)
        entered = next(frame['index'] for frame in cycle['frames'] if frame['inside'] >= max(item['inside'] for item in cycle['frames']) / 2)
        slider = page.locator('#contact-progress')
        slider.press('Home')
        for _ in range(entered):
            slider.press('ArrowRight')
        case['captures'].append(capture(f'{spec}-advancing-en'))
        for chapter in ['Start', 'Peak contact', 'Hold', 'Withdrawing', 'Rebound']:
            button(chapter).click()
            case['captures'].append(capture(f'{spec}-{chapter.lower().replace(" ", "-")}-en'))
        button('Peak contact').click()
        button('Cutaway').click()
        case['captures'].append(capture(f'{spec}-peak-cutaway-en'))
        button('Cutaway').click()
        button('Full prop').click()
        case['captures'].append(capture(f'{spec}-peak-full-prop-en'))
        button('Full prop').click()
        for scale in ['1', '5']:
            page.locator('#contact-abdomen-scale').select_option(scale)
            case['captures'].append(capture(f'{spec}-peak-abdomen-{scale}x-en'))
        page.locator('#contact-abdomen-scale').select_option('1')
        page.set_viewport_size({'width': 390, 'height': 844})
        for language in ['en', 'zh-CN']:
            page.locator('.pelvic-language select').select_option(language)
            case['captures'].append(capture(f'{spec}-peak-mobile-{language}'))
            page.screenshot(path=str(folder / f'{spec}-mobile-page-{language}.png'), full_page=True, animations='disabled')
            overflow = page.evaluate('document.documentElement.scrollWidth - window.innerWidth')
            if overflow > 1:
                raise RuntimeError(f'{spec}/{language}: mobile page overflows by {overflow}px')
        page.set_viewport_size({'width': 1280, 'height': 900})
        page.locator('.pelvic-language select').select_option('en')
        button('Start').click()
        loop = button('Loop playback')
        if loop.get_attribute('aria-pressed') == 'true':
            loop.click()
        page.locator('#contact-speed').select_option('0.5')
        begin_trace()
        button('Play').click()
        for threshold in range(0, 301, 30):
            page.wait_for_function('(target) => Number(document.querySelector("#contact-progress").value) >= target', arg=threshold, timeout=10000)
            case['playback'].append(capture(f'{spec}-playback-{threshold:03d}'))
        if page.get_by_role('alert').count():
            raise RuntimeError(page.get_by_role('alert').all_inner_texts())
        if case['playback'][-1]['frame'] != 300:
            raise RuntimeError('Playback did not reach the final solved frame')
        case['playbackTrace'] = playback_trace()
        page.locator('#contact-speed').select_option('1')
        button('Start').click()
        begin_trace()
        button('Play').click()
        page.wait_for_function('Number(document.querySelector("#contact-progress").value) === 300', timeout=15000)
        case['defaultSpeedTrace'] = playback_trace()
        case['defaultSpeedFinal'] = capture(f'{spec}-default-speed-final-en')
    result['video'] = str(Path(page.video.path()).relative_to(folder))
    context.close()
    browser.close()
(folder / 'captures.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps({'cases': len(result['cases']), 'errors': result['errors'], 'report': str(folder / 'captures.json'),
                  'visualAcceptance': result['visualAcceptance']}, ensure_ascii=False))
if result['errors']:
    raise SystemExit(1)
