import json
from pathlib import Path
from playwright.sync_api import sync_playwright

temp=Path(__file__).parent
folder=Path('E:/coding/nswt/docs/evidence/pelvic-regional/travel-resolved-v16/diagnostic-images')
folder.mkdir(exist_ok=True,parents=True)
chrome=Path.home()/'AppData/Local/ms-playwright/chromium-1244/chrome-win64/chrome.exe'
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=chrome,headless=True,args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    page=browser.new_page(viewport={'width':1100,'height':860},reduced_motion='reduce')
    page.route('http://127.0.0.1:3016/diagnostic-v16',lambda route:route.fulfill(status=200,content_type='text/html',body='''<!doctype html><style>body{margin:0;background:#12161b;color:#dce4eb;font:14px system-ui}h1{font-size:16px;margin:16px}#stage{width:1100px;height:790px}</style><h1>Saved v16 peak · diagnostic snapshot · effect REJECTED</h1><div id="stage"></div>'''))
    page.goto('http://127.0.0.1:3016/diagnostic-v16',wait_until='domcontentloaded')
    page.evaluate('''async packed=>{
      const {loadContactAnatomy}=await import('/@fs/E:/coding/nswt/app/contact-anatomy.ts');
      const {parseMolds}=await import('/@fs/E:/coding/nswt/app/pelvic-mold.ts');
      const {createMoldCatalog}=await import('/@fs/E:/coding/nswt/app/pelvic-mold-catalog.ts');
      const {openContactViewport}=await import('/@fs/E:/coding/nswt/app/contact-viewport.ts');
      const anatomy=await loadContactAnatomy('uterus',new AbortController().signal);
      const mold=createMoldCatalog(await parseMolds(await(await fetch('/models/pelvic-molds.glb')).arrayBuffer())).original().get('M');
      for(const key of ['pose','field','abdomen','abdomenPoints','channelCenters','contactOutline'])if(packed[key])packed[key]=new Float32Array(packed[key]);
      packed.surfacePoints=new Map(packed.surfacePoints.map(([id,points])=>[id,new Float32Array(points)]));
      window.view=openContactViewport(document.querySelector('#stage'),anatomy,()=>{});
      window.options={frame:packed,mold,entryAngle:0,xray:true,context:true,cutaway:false,framing:'anatomy',path:true,showAbdomen:true,abdomenScale:1,selected:null,language:'en'};
      window.draw=change=>{Object.assign(options,change);view.update(options);};draw({});
    }''',json.loads((temp/'nswt-v16-preview-frame.json').read_text(encoding='utf-8')))
    for name,view,options in [('peak','oblique',{}),('contact-side','side',{'showAbdomen':False,'framing':'contact'}),('cutaway','side',{'cutaway':True}),('abdomen-1x','side',{'cutaway':False,'framing':'anatomy','showAbdomen':True,'xray':False}),('abdomen-5x','side',{'abdomenScale':5})]:
        page.evaluate('(options)=>draw(options)',options)
        page.evaluate('(angle)=>window.view.view(angle)',view)
        page.locator('canvas').screenshot(path=folder/f'{name}.png')
    page.evaluate('window.view.dispose()')
    browser.close()
print(json.dumps({'status':'CAPTURED','scope':'Frozen mechanical state, no new cycle or production change','folder':str(folder)}))
