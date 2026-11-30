"""Real Chromium desktop/mobile checks; no mocked rendering or simulation."""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(os.environ.get('PELVIC_CHECK_ROOT', Path(__file__).parent))
VIEWER_URL = os.environ.get('PELVIC_VIEWER_URL', 'http://127.0.0.1:3027/')
(ROOT / 'output').mkdir(parents=True, exist_ok=True)
errors = []
results = {}
with sync_playwright() as p:
    browser = p.chromium.launch(channel='chrome', headless=True)
    for name, size in [('desktop', {'width': 1440, 'height': 1000}), ('mobile', {'width': 390, 'height': 844})]:
        page = browser.new_page(viewport=size, device_scale_factor=1, reduced_motion='reduce')
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(VIEWER_URL)
        try:
            page.wait_for_function('window.rebuildState !== undefined', timeout=30000)
        except Exception:
            print(json.dumps({'pageErrors': errors, 'loading': page.locator('#loading').inner_text()}, ensure_ascii=False))
            raise
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'Horizontal overflow'
        assert page.evaluate('window.rebuildState.playing === false'), 'Unexpected autoplay'
        assert page.evaluate('window.rebuildState.closedWall && window.rebuildState.propVisible')
        assert page.evaluate('window.rebuildState.opened === false')
        page.screenshot(path=str(ROOT / f'output/viewer-{name}-checked.png'), full_page=True)
        page.locator('#viewport').screenshot(path=str(ROOT / f'output/viewer-{name}-insertion.png'))
        page.locator('#whole').click()
        page.wait_for_function('window.rebuildState.framing === "whole"')
        assert page.evaluate('window.rebuildState.closedWall && window.rebuildState.propVisible')
        page.locator('#viewport').screenshot(path=str(ROOT / f'output/viewer-{name}-whole.png'))
        page.locator('#entry').click()
        assert page.evaluate('window.rebuildState.closedWall && window.rebuildState.view === "entry"')
        page.locator('#viewport').screenshot(path=str(ROOT / f'output/viewer-{name}-entry.png'))
        page.locator('#front').click()
        if page.locator('#open').is_enabled():
            assert page.evaluate('window.rebuildState.opened === true')
            page.locator('#viewport').screenshot(path=str(ROOT / f'output/viewer-{name}-front.png'))
            page.locator('#open').click()
            assert page.evaluate('window.rebuildState.opened === false')
        page.locator('#viewport').screenshot(path=str(ROOT / f'output/viewer-{name}-exterior.png'))
        if page.locator('#section').is_enabled():
            page.locator('#section').click()
            assert page.locator('#section').get_attribute('aria-pressed') == 'true'
            assert page.evaluate('window.rebuildState.sectionCaps === true')
            page.locator('#viewport').screenshot(path=str(ROOT / f'output/viewer-{name}-section.png'))
        neighbors_before = page.locator('#neighbors').get_attribute('aria-pressed')
        page.locator('#neighbors').click()
        assert page.locator('#neighbors').get_attribute('aria-pressed') != neighbors_before
        page.locator('#front').click()
        page.locator('#reset').click()
        assert page.locator('#section').get_attribute('aria-pressed') == 'false'
        assert page.locator('#neighbors').get_attribute('aria-pressed') == 'true'
        assert page.evaluate('window.rebuildState.closedWall && window.rebuildState.propVisible')
        assert page.evaluate('window.rebuildState.opened === false')
        assert page.evaluate('window.rebuildState.framing === "contact"')
        page.wait_for_function('window.rebuildState.frame === 0')
        phase_frames = {}
        played_phases = []
        if page.evaluate('window.rebuildState.frameCount > 1'):
            page.locator('#step').click()
            page.wait_for_function('window.rebuildState.frame === 1')
            page.locator('#play').click()
            page.wait_for_function('window.rebuildState.frame > 1')
            page.locator('#play').click()
            frame = page.evaluate('window.rebuildState.frame')
            # Browser animation frames provide the observation interval.
            page.evaluate('() => new Promise(resolve => { let count = 0; function next() { if (++count === 12) resolve(); else requestAnimationFrame(next); } next(); })')
            assert page.evaluate('window.rebuildState.frame') == frame, 'Pause did not freeze time'
            phase_frames = page.evaluate('''async () => {
                const data = await (await fetch('/output/preview.json')).json();
                const result = {};
                const offset = data.report.frames.length === data.frameCount ? 0 : 1;
                if (data.report.frames.length + offset !== data.frameCount) {
                    throw new Error('Frame metadata count does not match playback');
                }
                for (const phase of ['settle','load','hold','withdraw','recover']) {
                    const indices = data.report.frames.flatMap((frame, index) => frame.phase === phase ? [index+offset] : []);
                    result[phase] = phase === 'load' || phase === 'recover' ? indices.at(-1) : indices[Math.floor(indices.length/2)];
                }
                return result;
            }''')
            for phase, index in phase_frames.items():
                page.locator('#scrub').evaluate('''(element, value) => {
                    element.value = String(value);
                    element.dispatchEvent(new Event('input', {bubbles:true}));
                }''', index)
                page.wait_for_function('index => window.rebuildState.frame === index', arg=index)
                assert page.evaluate('window.rebuildState.closedWall && window.rebuildState.propVisible')
                assert page.evaluate('window.rebuildState.playing === false')
                page.locator('#viewport').screenshot(path=str(ROOT / f'output/viewer-{name}-phase-{phase}.png'))
            page.locator('#reset').click()
            page.wait_for_function('window.rebuildState.frame === 0')
            page.locator('#speed').select_option('1')
            page.evaluate('''() => {
                window.rebuildObservedPhases = [];
                window.rebuildPhaseObserver = new MutationObserver(() => {
                    window.rebuildObservedPhases.push(document.querySelector('#phase').textContent);
                });
                window.rebuildPhaseObserver.observe(document.querySelector('#phase'), {childList:true});
            }''')
            page.locator('#play').click()
            page.wait_for_function('window.rebuildState.frame === window.rebuildState.frameCount-1 && window.rebuildState.playing === false', timeout=30000)
            played_phases = page.evaluate('''() => {
                window.rebuildPhaseObserver.disconnect();
                return [...new Set(window.rebuildObservedPhases)];
            }''')
            assert {'静止', '加载', '保持', '退出', '恢复'} <= set(played_phases), played_phases
            page.locator('#reset').click()
            page.wait_for_function('window.rebuildState.frame === 0')
            assert page.locator('#speed').input_value() == '0.5'
        page.screenshot(path=str(ROOT / f'output/viewer-{name}-checked.png'), full_page=True)
        results[name] = page.evaluate('window.rebuildState')
        results[name]['phaseFramesChecked'] = phase_frames
        results[name]['fullPlaybackPhases'] = played_phases
        page.close()
    browser.close()
assert not errors, errors
results['pageErrors'] = errors
(ROOT / 'output/viewer-check.json').write_text(json.dumps(results, indent=2))
print(json.dumps(results))
