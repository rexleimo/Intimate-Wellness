import json
import sys
from pathlib import Path
from playwright.sync_api import expect,sync_playwright

folder=Path(__file__).with_name('pelvic-elastic')
folder.mkdir(exist_ok=True)
mode=sys.argv[1] if len(sys.argv)>1 else 'default'
chrome=Path.home()/'AppData/Local/ms-playwright/chromium-1244/chrome-win64/chrome.exe'
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=chrome,headless=True,args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    page=browser.new_page(viewport={'width':1440,'height':1100},reduced_motion='reduce')
    errors=[]
    page.on('pageerror',lambda error:errors.append(str(error)))
    page.on('console',lambda event:errors.append(event.text) if event.type=='error' else None)
    page.add_init_script('''window.__renderers=[];window.__THREE_DEVTOOLS__=new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener('observe',({detail})=>{
        if(typeof detail.render!=='function')return;window.__renderers.push(detail);
        const render=detail.render;detail.render=function(scene,camera){window.__scene=scene;return render.call(this,scene,camera);};
      });''')
    page.goto('http://127.0.0.1:3016/#uterus-study')
    button=lambda name:page.get_by_role('button',name=name,exact=True)
    if mode=='clear':
        page.select_option('#mold-family','clear')
    try:
        expect(button('Peak contact')).to_be_enabled(timeout=90000)
    except Exception:
        (folder/f'failure-{mode}.json').write_text(json.dumps({'errors':errors,'text':page.locator('.contact-study').inner_text()[:1800]}),encoding='utf-8')
        raise
    print('initial-ready',flush=True)
    assert page.locator('#pelvic-vault-lift').count()==0
    page.evaluate('''()=>{window.__rest={};window.__scene.traverse(object=>{if(object.userData.contactPart)window.__rest[object.userData.contactPart]=Array.from(object.geometry.attributes.position.array);});}''')
    def changes():
        return page.evaluate('''()=>{const result={};window.__scene.traverse(object=>{
          const id=object.userData.contactPart;if(!id)return;const points=object.geometry.attributes.position.array,rest=window.__rest[id];
          let maximum=0,minY=Infinity,maxY=-Infinity;for(let i=0;i<points.length;i+=3){
            maximum=Math.max(maximum,Math.hypot(points[i]-rest[i],points[i+1]-rest[i+1],points[i+2]-rest[i+2]));
            minY=Math.min(minY,points[i+1]-rest[i+1]);maxY=Math.max(maxY,points[i+1]-rest[i+1]);}
          result[id]={maximum,minY,maxY};});return result;}''')
    button('Peak contact').click()
    active=changes()
    assert active['vagina']['maximum']>.001,active
    assert active['sacrum']['maximum']==0,active
    assert active['ovaries']['maximum']<active['vagina']['maximum']*.1,active
    if active['uterus']['maximum']>1e-7:
        assert active['uterus']['maxY']-active['uterus']['minY']>1e-7,active
    assert page.evaluate('''()=>{let entrance;window.__scene.traverse(object=>{if(object.userData.contactEntrance)entrance=object;});return entrance.isLineLoop&&entrance.scale.x===1;}''')
    assert 'reaction does not lock progress' not in page.locator('.contact-loading-note').first.inner_text()
    expect(page.locator('.pelvic-tag')).to_have_text('Contact and unfolding study · assumed parameters')
    first={'angle':page.locator('[data-bend-angle]').inner_text(),'inside':page.locator('[data-inside]').inner_text(),
      'vaultShift':page.locator('[data-vault-shift]').inner_text(),'changes':active}
    page.locator('.pelvic-study').evaluate('node=>node.scrollTop=0')
    page.screenshot(path=folder/('clear-M-contact.png' if mode=='clear' else 'default-contact.png'))
    if mode=='default':
        result={'status':'PASS','default':first,'manualLiftRemoved':True,'errors':errors}
        (folder/'default.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
        print(json.dumps(result));browser.close();sys.exit(0)
    if mode=='clear':
        page.select_option('#mold-family','clear')
        expect(button('Peak contact')).to_be_enabled(timeout=40000)
        button('Peak contact').click()
        expect(page.locator('[data-total]')).to_have_text('135 mm')
        expect(page.locator('[data-bend-angle]')).to_have_text('0.0°')
        clearInside=page.locator('[data-inside]').inner_text()
        assert float(clearInside)>60,clearInside
        expect(page.locator('[data-contact-phase]')).to_have_text('At the modeled vaginal vault')
        button('Side').click()
        page.locator('.pelvic-study').evaluate('node=>node.scrollTop=0')
        page.screenshot(path=folder/'clear-M-contact-side.png')
        button('Rebound').click()
        expect(page.locator('[data-inside]')).to_have_text('0.0')
        released=changes()
        assert released['vagina']['maximum']<.0001,released
        page.get_by_label('Language',exact=True).select_option('zh-CN')
        page.set_viewport_size({'width':390,'height':844})
        assert page.locator('.pelvic-study').evaluate('node=>node.scrollWidth<=node.clientWidth')
        page.locator('.pelvic-study').evaluate('node=>node.scrollTop=0')
        page.screenshot(path=folder/'released-mobile.png')
        page.get_by_label('语言',exact=True).select_option('en')
        page.get_by_role('link',name='Bowel',exact=True).click()
        expect(button('Peak contact')).to_be_enabled(timeout=30000)
        memories=page.evaluate('window.__renderers.map(renderer=>renderer.info.memory)')
        assert all(item['geometries']==0 and item['textures']==0 for item in memories[:-1]),memories
        assert not errors,errors
        result={'status':'PASS','clearTotalMM':135,'clearBendDegrees':0,'clearInsideMM':float(clearInside),'vaultContactRatherThanSolverStop':True,'released':released,'oldRendererMemory':memories,'errors':errors}
        (folder/'clear.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
        print(json.dumps(result));browser.close();sys.exit(0)
    page.select_option('#contact-response','1000000')
    expect(button('Peak contact')).to_be_enabled(timeout=40000)
    button('Peak contact').click()
    firm={'angle':page.locator('[data-bend-angle]').inner_text(),'inside':page.locator('[data-inside]').inner_text()}
    assert first['angle']!=firm['angle'] or first['inside']!=firm['inside'],(first,firm)
    if mode=='firm':
        result={'status':'PASS','default':first,'firm':firm,'errors':errors}
        (folder/'firm.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
        print(json.dumps(result));browser.close();sys.exit(0)
    page.select_option('#mold-family','clear')
    expect(button('Peak contact')).to_be_enabled(timeout=40000)
    button('Peak contact').click()
    expect(page.locator('[data-total]')).to_have_text('135 mm')
    expect(page.locator('[data-bend-angle]')).to_have_text('0.0°')
    button('Side').click()
    page.locator('.pelvic-study').evaluate('node=>node.scrollTop=0')
    page.screenshot(path=folder/'clear-M-contact-side.png')
    button('Rebound').click()
    expect(page.locator('[data-inside]')).to_have_text('0.0')
    released=changes()
    assert released['vagina']['maximum']<.0001,released
    page.get_by_label('Language',exact=True).select_option('zh-CN')
    page.set_viewport_size({'width':390,'height':844})
    assert page.locator('.pelvic-study').evaluate('node=>node.scrollWidth<=node.clientWidth')
    page.locator('.pelvic-study').evaluate('node=>node.scrollTop=0')
    page.screenshot(path=folder/'released-mobile.png')
    page.get_by_label('语言',exact=True).select_option('en')
    page.get_by_role('link',name='Bowel',exact=True).click()
    expect(button('Peak contact')).to_be_enabled(timeout=30000)
    memories=page.evaluate('window.__renderers.map(renderer=>renderer.info.memory)')
    assert all(item['geometries']==0 and item['textures']==0 for item in memories[:-1]),memories
    assert not errors,errors
    result={'status':'PASS','manualLiftRemoved':True,'default':first,'firm':firm,'released':released,'oldRendererMemory':memories,'errors':errors}
    (folder/'browser.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
    print(json.dumps(result))
