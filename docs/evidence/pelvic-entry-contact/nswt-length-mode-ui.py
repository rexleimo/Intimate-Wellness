import json
from pathlib import Path
from playwright.sync_api import expect,sync_playwright

folder=Path(__file__).with_name('length-mode-consistency')
folder.mkdir(exist_ok=True)
chrome=Path.home()/'AppData/Local/ms-playwright/chromium-1244/chrome-win64/chrome.exe'
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=chrome,headless=True,args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    page=browser.new_page(viewport={'width':1440,'height':1080},reduced_motion='reduce')
    errors=[]
    page.on('pageerror',lambda error:errors.append(str(error)))
    page.on('console',lambda event:errors.append(event.text) if event.type=='error' else None)
    page.add_init_script('''window.__renderers=[];window.__THREE_DEVTOOLS__=new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener('observe',({detail})=>{
        if(typeof detail.render!=='function')return;window.__renderers.push(detail);
        const render=detail.render;detail.render=function(scene,camera){window.__scene=scene;return render.call(this,scene,camera);};
      });''')
    page.goto('http://127.0.0.1:3016/#pelvic-study')
    button=lambda name:page.get_by_role('button',name=name,exact=True)
    expect(button('Peak contact')).to_be_enabled(timeout=30000)
    page.select_option('#mold-family','clear')
    expect(page.locator('[data-total]')).to_have_text('135 mm',timeout=30000)
    page.locator('#contact-angle').evaluate('''input=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'8');
      input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));
    }''')
    expect(page.locator('.contact-study')).to_have_attribute('data-solved-angle','8',timeout=30000)
    button('Peak contact').click()
    modernProgress=page.locator('#contact-progress').input_value()
    modernBulge=float(page.locator('[data-bulge]').inner_text().split()[0])
    page.evaluate('''()=>{let prop;window.__scene.traverse(object=>{if(object.userData.pelvicProp)prop=object;});
      window.__modernPositions=Array.from(prop.geometry.attributes.position.array);}''')
    page.select_option('#contact-abdomen-scale','5')
    button('Full-length illustration').click()
    expect(page.locator('.pelvic-stage canvas')).to_be_visible(timeout=30000)
    expect(page.locator('#mold-family')).to_have_value('clear')
    expect(page.locator('#mold-size')).to_have_value('M')
    expect(page.locator('[data-total]')).to_have_text('135 mm')
    expect(page.locator('#length-abdomen-scale')).to_have_value('5')
    expect(page.locator('#pelvic-progress')).to_have_value(modernProgress)
    button('Full-length hold').click()
    error=page.evaluate('''()=>{let prop;window.__scene.traverse(object=>{if(object.userData.pelvicProp)prop=object;});
      const positions=prop.geometry.attributes.position.array, expected=window.__modernPositions;
      if(positions.length!==expected.length)throw new Error('Geometry changed between modes');
      let maximum=0;for(let i=0;i<positions.length;i+=3){
        maximum=Math.max(maximum,Math.abs(positions[i]-expected[i+2]),Math.abs(positions[i+1]-expected[i]),Math.abs(positions[i+2]-expected[i+1]));
      }return maximum;}''')
    assert error<1e-6,error
    fullBulge=float(page.locator('[data-bulge]').inner_text().split()[0])
    assert fullBulge==modernBulge,(fullBulge,modernBulge)
    page.select_option('#length-abdomen-scale','1')
    page.locator('.pelvic-study').evaluate('node=>node.scrollTop=0')
    page.screenshot(path=folder/'clear-M-full-length.png')
    page.select_option('#mold-size','L')
    expect(page.locator('[data-total]')).to_have_text('161 mm',timeout=30000)
    button('Contact mechanics').click()
    expect(button('Peak contact')).to_be_enabled(timeout=30000)
    if button('Pause').count():
        button('Pause').click()
    held=page.locator('#contact-progress').input_value()
    button('Play').click()
    page.wait_for_function('(value)=>document.querySelector("#contact-progress").value!==value',arg=held,timeout=5000)
    button('Full-length illustration').click()
    expect(button('Pause')).to_be_enabled(timeout=30000)
    button('Pause').click()
    paused=page.locator('#pelvic-progress').input_value()
    assert int(paused)>0
    button('Contact mechanics').click()
    expect(button('Peak contact')).to_be_enabled(timeout=30000)
    expect(page.locator('#contact-progress')).to_have_value(paused)
    expect(button('Play')).to_be_enabled()
    expect(page.locator('#mold-family')).to_have_value('clear')
    expect(page.locator('#mold-size')).to_have_value('L')
    expect(page.locator('[data-total]')).to_have_text('161 mm')
    expect(page.locator('#contact-angle')).to_have_value('8')
    expect(page.locator('#contact-abdomen-scale')).to_have_value('1')
    button('Full-length illustration').click()
    expect(page.locator('[data-total]')).to_have_text('161 mm',timeout=30000)
    page.select_option('#mold-family','silver')
    expect(page.locator('[data-total]')).to_have_text('1500 mm',timeout=30000)
    button('Full-length hold').click()
    expect(page.locator('[data-outside]')).to_have_text('0 mm')
    expect(page.locator('[data-small-bowel]')).to_have_text('Illustrated tip is in the small bowel')
    button('Rebound').click()
    expect(page.locator('[data-inside]')).to_have_text('0')
    page.select_option('#mold-family','clear')
    page.select_option('#mold-size','M')
    expect(page.locator('[data-total]')).to_have_text('135 mm',timeout=30000)
    button('Full-length hold').click()
    page.set_viewport_size({'width':390,'height':844})
    assert page.locator('.pelvic-study').evaluate('node=>node.scrollWidth<=node.clientWidth')
    page.locator('.pelvic-study').evaluate('node=>node.scrollTop=0')
    page.screenshot(path=folder/'clear-M-full-length-mobile.png')
    button('Contact mechanics').click()
    expect(button('Peak contact')).to_be_enabled(timeout=30000)
    counts=page.evaluate('window.__renderers.map(renderer=>renderer.info.memory.geometries)')
    assert all(value==0 for value in counts[:-1]),counts
    assert page.locator('canvas').count()==1
    assert not errors,errors
    result={'status':'PASS','selectionRetainedBothDirections':True,'progressAndPlaybackRetainedOnModeChange':True,'sharedAngleDegrees':8,'scaleRetainedBothDirections':True,
        'clearMTotalMM':135,'renderedMeshDifferenceM':error,'contactBulgeMM':modernBulge,'fullLengthBulgeMM':fullBulge,
        'silver1500SmallBowelAndWithdrawal':True,'mobileNoOverflow':True,'oldRendererGeometries':counts,'pageErrors':errors}
    (folder/'browser.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
    print(json.dumps(result))
