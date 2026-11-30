import json
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path('E:/coding/nswt')
folder = root / 'docs/evidence/pelvic-regional/contact-guard-v23'
captures = folder / 'diagnostic-images'
captures.mkdir(parents=True, exist_ok=True)
chrome = Path.home() / 'AppData/Local/ms-playwright/chromium-1244/chrome-win64/chrome.exe'
report = {'status': 'RUNNING', 'complete': False, 'scope': 'Current v23 clear M saved peak in the actual contact viewport; no simulation or physics change.', 'errors': []}
packed = json.loads((folder / 'clear-peak-frame.json').read_text(encoding='utf-8'))
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=chrome, headless=True, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    page = browser.new_page(viewport={'width': 1440, 'height': 1100}, reduced_motion='reduce')
    page.on('pageerror', lambda error: report['errors'].append(str(error)))
    page.add_init_script('''window.__renderers=[];window.__THREE_DEVTOOLS__=new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener('observe',({detail})=>{
        if(typeof detail.render!=='function')return;window.__renderers.push(detail);
        const render=detail.render;detail.render=function(scene,camera){window.__scene=scene;window.__camera=camera;return render.call(this,scene,camera);};
      });''')
    page.route('http://127.0.0.1:3016/diagnostic-v23', lambda route: route.fulfill(
        status=200, content_type='text/html', body='''<!doctype html><style>
        body{margin:0;background:#12161b;color:#dce4eb;font:14px system-ui}h1{font-size:15px;margin:12px;height:36px}
        #stage{width:100vw;height:calc(100vh - 60px)}</style>
        <h1>Current v23 · clear M saved peak · effect REJECTED</h1><div id="stage"></div>'''))
    try:
        page.goto('http://127.0.0.1:3016/diagnostic-v23', wait_until='domcontentloaded')
        page.evaluate('''async packed=>{
          const {loadContactAnatomy}=await import('/@fs/E:/coding/nswt/app/contact-anatomy.ts');
          const {parseMolds}=await import('/@fs/E:/coding/nswt/app/pelvic-mold.ts');
          const {createMoldCatalog}=await import('/@fs/E:/coding/nswt/app/pelvic-mold-catalog.ts');
          const {openContactViewport}=await import('/@fs/E:/coding/nswt/app/contact-viewport.ts');
          const anatomy=await loadContactAnatomy('uterus',new AbortController().signal);
          const mold=createMoldCatalog(await parseMolds(await(await fetch('/models/pelvic-molds.glb')).arrayBuffer())).clear().get('M');
          for(const key of ['pose','field','abdomen','abdomenPoints','channelCenters','contactOutline','pelvicLandmarks','cervicalReference'])
            if(packed[key])packed[key]=new Float32Array(packed[key]);
          packed.surfacePoints=new Map(packed.surfacePoints.map(([id,points])=>[id,new Float32Array(points)]));
          window.__frame=packed;window.__anatomy=anatomy;
          window.view=openContactViewport(document.querySelector('#stage'),anatomy,()=>{throw new Error('Unexpected context loss');});
          window.options={frame:packed,mold,entryAngle:0,xray:true,context:true,cutaway:false,framing:'contact',path:true,
            showAbdomen:false,abdomenScale:1,selected:null,language:'en'};
          window.draw=change=>{Object.assign(options,change);view.update(options);};draw({});view.view('side');
        }''', packed)
        page.wait_for_function('window.__scene && window.__camera')
        page.locator('canvas').screenshot(path=captures / 'clear-peak-side.png')
        page.evaluate("draw({cutaway:true,framing:'contact',showAbdomen:false,xray:true})")
        page.locator('canvas').screenshot(path=captures / 'clear-peak-cutaway.png')
        page.evaluate("draw({cutaway:false,framing:'prop',showAbdomen:false,xray:false})")
        page.locator('canvas').screenshot(path=captures / 'clear-peak-full-prop.png')
        page.evaluate("draw({framing:'anatomy',showAbdomen:true,xray:true,abdomenScale:1})")
        page.locator('canvas').screenshot(path=captures / 'clear-peak-abdomen-1x.png')
        page.evaluate("draw({abdomenScale:5})")
        page.locator('canvas').screenshot(path=captures / 'clear-peak-abdomen-5x.png')
        page.evaluate("draw({abdomenScale:1,framing:'contact',showAbdomen:false,xray:true,language:'zh'})")
        page.set_viewport_size({'width': 390, 'height': 844})
        page.wait_for_function("document.querySelector('canvas').clientWidth===390")
        page.locator('canvas').screenshot(path=captures / 'clear-peak-mobile-zh.png')
        report['frame'] = {'advance': packed['advance'], 'inside': packed['inside'], 'residual': packed['residual'], 'bulge': packed['bulge'], 'limit': packed['limit']}
        report['disposal'] = page.evaluate('''()=>{
          const resources=new Set(),disposed=new Set();
          __scene.traverse(object=>{
            if(object.geometry)resources.add(object.geometry);
            for(const material of object.material?(Array.isArray(object.material)?object.material:[object.material]):[]){
              resources.add(material);if(material.map)resources.add(material.map);
            }
          });
          for(const resource of resources)resource.addEventListener('dispose',()=>disposed.add(resource));
          view.dispose();
          return {resources:resources.size,disposed:disposed.size,unreleased:[...resources].filter(item=>!disposed.has(item)).map(item=>item.type),
            canvases:document.querySelectorAll('#stage canvas').length,rendererMemory:__renderers.map(item=>({...item.info.memory}))};
        }''')
        report['status'] = 'PASS' if not report['errors'] and report['disposal']['resources'] == report['disposal']['disposed'] else 'FAIL'
    except Exception as error:
        report['status'] = 'FAIL'
        report['failure'] = str(error)
        raise
    finally:
        (folder / 'clear-peak-viewport.json').write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding='utf-8')
        browser.close()
print(json.dumps(report, ensure_ascii=False))
