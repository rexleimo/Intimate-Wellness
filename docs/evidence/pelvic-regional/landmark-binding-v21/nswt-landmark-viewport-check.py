import json
import random
import shutil
from pathlib import Path

from playwright.sync_api import sync_playwright

root = Path('E:/coding/nswt')
temp = Path(__file__).parent
captures = root / 'aios/temp/landmark-binding-v21'
captures.mkdir(parents=True, exist_ok=True)
folder = root / 'docs/evidence/pelvic-regional/landmark-binding-v21'
chrome = Path.home() / 'AppData/Local/ms-playwright/chromium-1244/chrome-win64/chrome.exe'
report = {'status': 'RUNNING', 'complete': False, 'scope': 'Saved rejected v16 state in current viewport; reference binding and disposal only.', 'errors': []}

with sync_playwright() as pw:
    launched = pw.chromium.launch(executable_path=chrome, headless=True, args=[
        '--remote-debugging-port=9335', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    browser = pw.chromium.connect_over_cdp('http://127.0.0.1:9335')
    context = browser.new_context(viewport={'width': 1100, 'height': 860}, reduced_motion='reduce')
    page = context.new_page()
    page.on('pageerror', lambda error: report['errors'].append(str(error)))
    page.add_init_script('''window.__renderers=[];window.__THREE_DEVTOOLS__=new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener('observe',({detail})=>{
        if(typeof detail.render!=='function')return;window.__renderers.push(detail);
        const render=detail.render;detail.render=function(scene,camera){window.__scene=scene;window.__camera=camera;return render.call(this,scene,camera);};
      });''')
    page.route('http://127.0.0.1:3016/diagnostic-landmarks', lambda route: route.fulfill(
        status=200, content_type='text/html', body='''<!doctype html><style>
        body{margin:0;background:#12161b;color:#dce4eb;font:14px system-ui}h1{font-size:15px;margin:12px;height:36px}
        #stage{width:100vw;height:calc(100vh - 60px)}</style>
        <h1>Saved v16 state · reference binding check · effect REJECTED</h1><div id="stage"></div>'''))
    try:
        page.goto('http://127.0.0.1:3016/diagnostic-landmarks', wait_until='domcontentloaded')
        page.wait_for_timeout(random.randint(5000, 6000))
        report['pageText'] = page.locator('h1').inner_text()
        page.evaluate('''async packed=>{
          const {loadContactAnatomy}=await import('/@fs/E:/coding/nswt/app/contact-anatomy.ts');
          const {parseMolds}=await import('/@fs/E:/coding/nswt/app/pelvic-mold.ts');
          const {createMoldCatalog}=await import('/@fs/E:/coding/nswt/app/pelvic-mold-catalog.ts');
          const {openContactViewport}=await import('/@fs/E:/coding/nswt/app/contact-viewport.ts');
          const anatomy=await loadContactAnatomy('uterus',new AbortController().signal);
          const mold=createMoldCatalog(await parseMolds(await(await fetch('/models/pelvic-molds.glb')).arrayBuffer())).original().get('M');
          for(const key of ['pose','field','abdomen','abdomenPoints','channelCenters','contactOutline','pelvicLandmarks','cervicalReference'])
            if(packed[key])packed[key]=new Float32Array(packed[key]);
          packed.surfacePoints=new Map(packed.surfacePoints.map(([id,points])=>[id,new Float32Array(points)]));
          window.__frame=packed;window.__anatomy=anatomy;
          window.view=openContactViewport(document.querySelector('#stage'),anatomy,()=>{throw new Error('Unexpected context loss');});
          window.options={frame:packed,mold,entryAngle:0,xray:true,context:true,cutaway:false,framing:'contact',path:true,
            showAbdomen:false,abdomenScale:1,selected:null,language:'en'};
          window.draw=change=>{Object.assign(options,change);view.update(options);};draw({});view.view('side');
          window.check=()=>{
            const markers=[],lines=[],labels=[];
            __scene.traverse(object=>{
              if(object.userData.pelvicLandmark){
                const index=__anatomy.pelvic.markers.findIndex(marker=>marker.id===object.userData.pelvicLandmark);
                const expected=Array.from(__frame.pelvicLandmarks.subarray(index*3,index*3+3));
                markers.push({id:object.userData.pelvicLandmark,error:Math.hypot(...expected.map((value,axis)=>value-object.position.getComponent(axis)))});
              }
              if(object.userData.contactPath==='cervical-reference'){
                const actual=object.geometry.attributes.position.array;
                lines.push({points:actual.length/3,error:Math.max(...actual.map((value,index)=>Math.abs(value-__frame.cervicalReference[index])))});
              }
              if(object.isSprite&&object.parent.userData.pelvicReference){
                const point=object.position.clone().project(__camera);labels.push({x:point.x,y:point.y,finite:[point.x,point.y,point.z].every(Number.isFinite)});
              }
            });
            return {markers,lines,labels};
          };
        }''', json.loads((temp / 'nswt-landmark-preview-frame.json').read_text(encoding='utf-8')))
        page.wait_for_function('window.__scene && window.__camera')
        report['desktopEnglish'] = page.evaluate('check()')
        page.locator('canvas').screenshot(path=captures / 'reference-side-en.png')
        page.set_viewport_size({'width': 390, 'height': 844})
        page.evaluate("draw({language:'zh'});view.view('side')")
        page.wait_for_function("document.querySelector('canvas').clientWidth===390")
        report['mobileChinese'] = page.evaluate('check()')
        page.locator('canvas').screenshot(path=captures / 'reference-mobile-zh.png')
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
        for key in ['desktopEnglish', 'mobileChinese']:
            check = report[key]
            assert len(check['markers']) == 7 and max(row['error'] for row in check['markers']) == 0
            assert len(check['lines']) == 1 and check['lines'][0]['error'] == 0
            assert len(check['labels']) == 7 and all(row['finite'] and abs(row['x']) <= 1 and abs(row['y']) <= 1 for row in check['labels'])
        assert report['disposal']['resources'] == report['disposal']['disposed'] and report['disposal']['canvases'] == 0
        assert not report['errors']
        report['status'] = 'PASS'
    except Exception as error:
        report['status'] = 'FAIL'
        report['failure'] = str(error)
        raise
    finally:
        (folder / 'viewport-reference-check.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
        context.close()
        browser.close()
        launched.close()
if report['status'] == 'PASS':
    target = folder / 'diagnostic-images'
    target.mkdir(exist_ok=True)
    for source in captures.glob('*.png'):
        destination = target / source.name
        if destination.exists() and destination.read_bytes() != source.read_bytes():
            raise RuntimeError(f'Existing evidence differs: {destination}')
        if not destination.exists():
            shutil.copy2(source, destination)
print(json.dumps(report))
