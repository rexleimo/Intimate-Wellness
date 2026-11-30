import json
import time
from pathlib import Path
from playwright.sync_api import expect,sync_playwright

folder=Path(__file__).with_name('contact-performance')
folder.mkdir(exist_ok=True)
chrome=Path.home()/'AppData/Local/ms-playwright/chromium-1244/chrome-win64/chrome.exe'
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=chrome,headless=True,args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    page=browser.new_page(viewport={'width':1440,'height':1100},reduced_motion='reduce')
    errors=[]
    page.on('pageerror',lambda error:errors.append(str(error)))
    page.on('console',lambda event:errors.append(event.text) if event.type=='error' else None)
    page.add_init_script('''window.__jobs=[];window.__workerTerminations=0;window.__finishes=[];
      const NativeWorker=window.Worker;
      window.Worker=class extends NativeWorker {
        constructor(...args){super(...args);this.addEventListener('message',({data})=>{
          if(!data.timeline)return;const buffers=new Set();for(const frame of data.timeline.frames){
            for(const values of [frame.pose,frame.field,frame.abdomen,frame.channelCenters,frame.contactOutline])if(values)buffers.add(values.buffer);
            for(const values of frame.surfacePoints?.values()??[])buffers.add(values.buffer);}
          window.__finishes.push({id:data.id,bytes:[...buffers].reduce((sum,buffer)=>sum+buffer.byteLength,0)});
        });}
        postMessage(data,...args){if(data.profile)window.__jobs.push({id:data.id,angle:data.settings.angle,length:data.profile.length});return super.postMessage(data,...args);}
        terminate(){window.__workerTerminations++;return super.terminate();}
      };''')
    button=lambda name:page.get_by_role('button',name=name,exact=True)
    started=time.monotonic()
    page.goto('http://127.0.0.1:3016/#uterus-study')
    expect(page.get_by_role('progressbar',name='Calculation progress')).to_be_visible(timeout=15000)
    page.wait_for_function('''()=>{const progress=document.querySelector('.contact-status progress');return progress&&progress.value>0&&progress.value<1;}''',timeout=20000)
    visibleProgress=page.locator('.contact-status').inner_text()
    page.screenshot(path=folder/'loading-progress.png')
    button('Side').click()
    expect(button('Peak contact')).to_be_enabled(timeout=25000)
    firstMs=(time.monotonic()-started)*1000
    print('first-ready',round(firstMs),flush=True)
    page.select_option('#mold-family','clear')
    started=time.monotonic()
    expect(button('Peak contact')).to_be_enabled(timeout=15000)
    clearMs=(time.monotonic()-started)*1000
    expect(page.locator('[data-total]')).to_have_text('135 mm')
    count=page.evaluate('window.__jobs.length')
    started=time.monotonic()
    page.select_option('#mold-family','original')
    expect(button('Peak contact')).to_be_enabled(timeout=2000)
    cachedMs=(time.monotonic()-started)*1000
    assert page.evaluate('window.__jobs.length')==count,'cached configuration started another worker solve'
    expect(page.locator('[data-total]')).to_have_text('290 mm')
    button('Peak contact').click()
    peak=page.locator('[data-inside]').inner_text()
    button('Rebound').click()
    expect(page.locator('[data-inside]')).to_have_text('0.0')
    button('Play').click()
    page.wait_for_function('document.querySelector("#contact-progress").value>0',timeout=3000)
    button('Pause').click()
    assert page.evaluate('window.__jobs.length')==count,'playback started another worker solve'
    page.select_option('#mold-family','clear')
    expect(button('Peak contact')).to_be_enabled(timeout=2000)
    def angle(value):
        page.locator('#contact-angle').evaluate('''(input,value)=>{
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);
          input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));
        }''',str(value))
    angle(6)
    page.wait_for_function('(count)=>window.__jobs.length>count',arg=count,timeout=3000)
    angle(8)
    expect(page.locator('.contact-study')).to_have_attribute('data-solved-angle','8',timeout=15000)
    assert page.evaluate('window.__workerTerminations')>0,'superseded computation was not terminated'
    assert page.evaluate('window.__jobs.length')==count+2
    assert not errors,errors
    result={'status':'PASS','firstReadyMs':firstMs,'clearReadyMs':clearMs,'cachedReturnMs':cachedMs,
      'progressText':visibleProgress,'cachedAndPlaybackNoNewSolve':True,'defaultPeakInsideMM':peak,
      'supersededWorkerCancelled':True,'jobs':page.evaluate('window.__jobs'),
      'completed':page.evaluate('window.__finishes'),'errors':errors}
    (folder/'browser.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
    print(json.dumps(result))
    browser.close()
