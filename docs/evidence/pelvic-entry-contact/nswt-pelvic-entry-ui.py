import json
import time
from pathlib import Path
from playwright.sync_api import expect,sync_playwright

folder=Path(__file__).with_name('pelvic-entry-contact')
folder.mkdir(exist_ok=True)
chrome=Path.home()/'AppData/Local/ms-playwright/chromium-1244/chrome-win64/chrome.exe'
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=chrome,headless=True,args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    page=browser.new_page(viewport={'width':1440,'height':1100},reduced_motion='reduce')
    errors=[]
    page.on('pageerror',lambda error:errors.append(str(error)))
    page.on('console',lambda event:errors.append(event.text) if event.type=='error' else None)
    page.add_init_script('''window.__jobs=0;const NativeWorker=window.Worker;
      window.Worker=class extends NativeWorker{postMessage(data,...rest){if(data.profile)window.__jobs++;return super.postMessage(data,...rest);}};
      window.__THREE_DEVTOOLS__=new EventTarget();window.__THREE_DEVTOOLS__.addEventListener('observe',({detail})=>{
        if(typeof detail.render!=='function')return;const render=detail.render;detail.render=function(scene,camera){window.__scene=scene;window.__camera=camera;return render.call(this,scene,camera);};});''')
    button=lambda name:page.get_by_role('button',name=name,exact=True)
    started=time.monotonic()
    page.goto('http://127.0.0.1:3016/#uterus-study')
    expect(button('Peak contact')).to_be_enabled(timeout=45000)
    readyMs=(time.monotonic()-started)*1000
    print('initial-ready',round(readyMs),flush=True)
    page.evaluate('''()=>{window.__wallRest={};window.__scene.traverse(object=>{if(object.userData.contactPart)window.__wallRest[object.userData.contactPart]=Array.from(object.geometry.attributes.position.array);});}''')
    def changes():
        return page.evaluate('''()=>{const changes={};window.__scene.traverse(object=>{const rest=window.__wallRest[object.userData.contactPart];if(!rest)return;
          const points=object.geometry.attributes.position.array;let maximum=0;for(let i=0;i<points.length;i+=3)maximum=Math.max(maximum,Math.hypot(points[i]-rest[i],points[i+1]-rest[i+1],points[i+2]-rest[i+2]));changes[object.userData.contactPart]=maximum;});return changes;}''')
    button('Peak contact').click()
    peak=float(page.locator('[data-inside]').inner_text())
    assert peak>40,peak
    moved=changes()
    assert moved['vagina']>.003,moved
    assert moved['ovaries']==0 and moved['tubes']==0 and moved['sacrum']==0,moved
    button('Contact close-up').click()
    extent=page.evaluate('''()=>{let wall;window.__scene.traverse(object=>{if(object.userData.contactPart==='vagina')wall=object;});
      const points=wall.geometry.attributes.position;let extent=0;for(let i=0;i<points.count;i++){
        const p=window.__camera.position.clone().fromBufferAttribute(points,i).applyMatrix4(wall.matrixWorld).project(window.__camera);extent=Math.max(extent,Math.abs(p.x),Math.abs(p.y));}return extent;}''')
    assert extent<1,extent
    page.locator('.pelvic-study').evaluate('node=>node.scrollTop=0')
    page.screenshot(path=folder/'original-M-entry-close-up.png')
    button('Contact close-up').click()
    button('Full prop').click()
    page.screenshot(path=folder/'original-M-full-prop.png')
    button('Full prop').click()
    button('Start').click()
    button('Loop playback').click()
    jobs=page.evaluate('window.__jobs')
    button('Play').click()
    page.wait_for_function('Number(document.querySelector("#contact-progress").value)>70',timeout=6000)
    midInside=float(page.locator('[data-inside]').inner_text())
    assert midInside>10,midInside
    page.wait_for_function('Number(document.querySelector("#contact-progress").value)>255',timeout=7000)
    expect(page.locator('[data-inside]')).to_have_text('0.0')
    if button('Pause').count():button('Pause').click()
    released=changes()
    assert released['vagina']<.0001,released
    assert page.evaluate('window.__jobs')==jobs,'playback recomputed the timeline'
    page.screenshot(path=folder/'withdrawn.png')
    page.get_by_label('Language',exact=True).select_option('zh-CN')
    page.set_viewport_size({'width':390,'height':844})
    assert page.locator('.pelvic-study').evaluate('node=>node.scrollWidth<=node.clientWidth')
    page.locator('.pelvic-study').evaluate('node=>node.scrollTop=0')
    page.screenshot(path=folder/'mobile-zh.png')
    assert not errors,errors
    result={'status':'PASS','readyMs':readyMs,'defaultPeakInsideMM':peak,'duringPlaybackInsideMM':midInside,
      'loadedDisplacementsM':moved,'releasedDisplacementsM':released,'closeupProjectionExtent':extent,
      'continuousPlaybackAndWithdrawal':True,'playbackNoRecompute':True,'mobileAndChinese':True,'errors':errors}
    (folder/'browser.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
    print(json.dumps(result))
    browser.close()
