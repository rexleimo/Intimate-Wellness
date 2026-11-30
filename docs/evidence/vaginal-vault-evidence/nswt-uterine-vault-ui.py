import json
from pathlib import Path
from playwright.sync_api import expect,sync_playwright

folder=Path(__file__).with_name('uterine-evidence')
folder.mkdir(exist_ok=True)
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
        const render=detail.render;detail.render=function(scene,camera){window.__scene=scene;window.__camera=camera;return render.call(this,scene,camera);};
      });''')
    page.goto('http://127.0.0.1:3016/#uterus-study')
    button=lambda name:page.get_by_role('button',name=name,exact=True)
    expect(button('Peak contact')).to_be_enabled(timeout=30000)
    expect(page.get_by_role('heading',name='Vaginal, cervical & uterine anatomy')).to_be_visible()
    button('Peak contact').click()
    default={'tip':page.locator('[data-tip]').inner_text(),'lift':page.locator('[data-vault-lift]').inner_text(),
      'angle':page.locator('[data-bend-angle]').inner_text(),'outside':page.locator('[data-outside]').inner_text()}
    assert default['tip']=='Vaginal fornix',default
    expect(page.locator('[data-vault-lift]')).to_have_text('24.0 mm')
    state=page.evaluate('''()=>{const parts={},markers=[],paths=[];
      window.__scene.traverse(object=>{
        if(object.userData.contactPart){const program=window.__renderers.at(-1).properties.get(object.material).currentProgram;
          parts[object.userData.contactPart]={visible:object.visible,liftWeights:Array.from(object.geometry.attributes.contactLift.array).slice(0,5),
            uniformLift:program?.getUniforms().map.vaultLift?.cache?.[0]};}
        if(object.userData.pelvicLandmark)markers.push(object.userData.pelvicLandmark);
        if(object.userData.contactPath)paths.push(object.userData.contactPath);
      });return {parts,markers,paths};}''')
    assert len(state['markers'])==5,state
    assert set(state['paths'])=={'vaginal-vault','cervical-reference'},state
    assert abs(state['parts']['uterus']['uniformLift']-.024)<1e-7,state
    assert all(x==1 for x in state['parts']['uterus']['liftWeights']),state
    page.locator('.pelvic-study').evaluate('node=>node.scrollTop=0')
    page.screenshot(path=folder/'vaginal-default-desktop.png')
    page.select_option('#mold-family','clear')
    expect(page.locator('[data-total]')).to_have_text('135 mm',timeout=30000)
    button('Peak contact').click()
    expect(page.locator('[data-bend-angle]')).to_have_text('0.0°')
    expect(page.locator('[data-full-entry]')).to_have_text('Base has not fully cleared the entrance')
    def lift(value):
        page.locator('#pelvic-vault-lift').evaluate('''(input,value)=>{
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,String(value));
          input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));
        }''',value)
        expect(button('Peak contact')).to_be_enabled(timeout=30000)
    lift(60)
    button('Peak contact').click()
    expect(page.locator('[data-vault-lift]')).to_have_text('60.0 mm')
    expect(page.locator('[data-full-entry]')).to_have_text('Entire prop is inside')
    expect(page.locator('[data-outside]')).to_have_text('0.0 mm')
    full={'total':page.locator('[data-total]').inner_text(),'inside':page.locator('[data-inside]').inner_text(),
      'lift':page.locator('[data-vault-lift]').inner_text(),'angle':page.locator('[data-bend-angle]').inner_text()}
    button('Side').click()
    page.locator('.pelvic-study').evaluate('node=>node.scrollTop=0')
    page.screenshot(path=folder/'clear-M-explicit-60mm-scenario.png')
    page.get_by_text('Medical evidence & imaging',exact=True).click()
    evidence=page.locator('.contact-medical-evidence')
    assert evidence.locator('a').count()==4
    assert 'PMC28302/figure/F3' in evidence.locator('a').first.get_attribute('href')
    page.get_by_label('Language',exact=True).select_option('zh-CN')
    expect(page.locator('[data-tip]')).to_have_text('阴道穹窿')
    expect(page.locator('[data-vault-lift]')).to_have_text('60.0 mm')
    page.set_viewport_size({'width':390,'height':844})
    assert page.locator('.pelvic-study').evaluate('node=>node.scrollWidth<=node.clientWidth')
    page.locator('.pelvic-study').evaluate('node=>node.scrollTop=0')
    page.screenshot(path=folder/'vaginal-mobile-zh.png')
    page.get_by_label('语言',exact=True).select_option('en')
    button('Rebound').click()
    expect(page.locator('[data-inside]')).to_have_text('0.0')
    expect(page.locator('[data-vault-lift]')).to_have_text('0.0 mm')
    button('Reset').click()
    expect(page.locator('#pelvic-vault-lift')).to_have_value('24')
    expect(button('Peak contact')).to_be_enabled(timeout=30000)
    button('Play').click()
    page.wait_for_function('Number(document.querySelector("#contact-progress").value)>5',timeout=8000)
    button('Pause').click()
    step=page.locator('#contact-progress').input_value()
    page.wait_for_timeout(250)
    expect(page.locator('#contact-progress')).to_have_value(step)
    page.get_by_role('link',name='Bowel',exact=True).click()
    expect(button('Peak contact')).to_be_enabled(timeout=30000)
    counts=page.evaluate('window.__renderers.map(renderer=>renderer.info.memory.geometries)')
    assert all(value==0 for value in counts[:-1]),counts
    textures=page.evaluate('window.__renderers.map(renderer=>renderer.info.memory.textures)')
    assert all(value==0 for value in textures[:-1]),textures
    assert not errors,errors
    result={'status':'PASS','default':default,'explicit60mmScenarioFullEntry':full,'renderState':state,'phoneNoOverflow':True,
      'languageKeepsState':True,'pauseKeepsProgress':True,'resetRestores24mm':True,'recoilReturnsVault':True,'disposedRendererGeometries':counts,'disposedRendererTextures':textures,'errors':errors}
    (folder/'browser.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
    print(json.dumps(result))
