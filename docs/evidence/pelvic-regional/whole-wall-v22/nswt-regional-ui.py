import json
import re
import shutil
import sys
import time
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

sys.stdout.reconfigure(encoding='utf-8')
family=sys.argv[1] if len(sys.argv)>1 else 'original'
folder=Path('E:/coding/nswt/docs/evidence/pelvic-regional')/(sys.argv[2] if len(sys.argv)>2 else '.')
folder.mkdir(exist_ok=True,parents=True)
captures=Path(__file__).parent/'pelvic-regional-captures'/(sys.argv[2] if len(sys.argv)>2 else 'initial')
captures.mkdir(exist_ok=True,parents=True)
chrome=Path.home()/'AppData/Local/ms-playwright/chromium-1244/chrome-win64/chrome.exe'
report={'family':family,'status':'RUNNING','errors':[],'checks':{},'frames':[]}
started=time.monotonic()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=chrome,headless=True,args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    page=browser.new_page(viewport={'width':1440,'height':1100},reduced_motion='reduce')
    page.on('pageerror',lambda error:report['errors'].append(str(error)))
    page.on('console',lambda message:print(message.text,flush=True) if message.text.startswith('[validation-progress]') else None)
    page.add_init_script('''window.__renderers=[];window.__THREE_DEVTOOLS__=new EventTarget();
      window.__THREE_DEVTOOLS__.addEventListener('observe',({detail})=>{
        if(typeof detail.render!=='function')return;window.__renderers.push(detail);
        const render=detail.render;detail.render=function(scene,camera){window.__scene=scene;return render.call(this,scene,camera);};
      });''')
    button=lambda name:page.get_by_role('button',name=name,exact=True)
    def capture(name):
        page.locator('.pelvic-study').evaluate('node=>node.scrollTop=0')
        page.locator('.organ-stage').screenshot(path=captures/f'{family}-{name}.png')
    def state():
        selectors={'inside':'[data-inside]','total':'[data-total]','phase':'[data-contact-phase]',
            'contact':'[data-contact-state]','bulge':'[data-bulge]','shift':'[data-vault-shift]',
            'bend':'[data-bend-angle]','force':'[data-contact-force]'}
        return {name:page.locator(selector).inner_text() for name,selector in selectors.items()}
    def seek(index):
        page.locator('#contact-progress').evaluate('''(node,value)=>{
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(node,String(value));
          node.dispatchEvent(new Event('input',{bubbles:true}));node.dispatchEvent(new Event('change',{bubbles:true}));
        }''',index)
        expect(page.locator('.pelvic-progress output')).to_have_text(f'{int(index/3+0.5)}%')
    def changes():
        return page.evaluate('''()=>{const result={};window.__scene.traverse(object=>{
          const id=object.userData.contactPart;if(!id)return;const p=object.geometry.attributes.position.array,r=window.__rest[id];
          let max=0,minY=Infinity,maxY=-Infinity;for(let i=0;i<p.length;i+=3){max=Math.max(max,Math.hypot(p[i]-r[i],p[i+1]-r[i+1],p[i+2]-r[i+2]));
          minY=Math.min(minY,p[i+1]-r[i+1]);maxY=Math.max(maxY,p[i+1]-r[i+1]);}result[id]={maximum:max,minY,maxY};});return result;}''')
    def abdomen_points():
        return page.evaluate('''()=>{let result=[];window.__scene.traverse(object=>{
          if(!object.userData.contactAbdomen)return;object.traverse(child=>{
            if(child.isMesh)result=Array.from(child.geometry.attributes.position.array);});});return result;}''')
    try:
        page.goto('http://127.0.0.1:3016/#uterus-study',wait_until='domcontentloaded',timeout=60000)
        page.locator('#mold-family').wait_for(timeout=120000)
        if family!='original':page.select_option('#mold-family',family)
        page.evaluate('''family=>{let last=-10;const report=()=>{
          const text=document.querySelector('.contact-status p')?.textContent||'',match=text.match(/([0-9]+)%/);
          if(!match)return;const progress=Number(match[1]);if(progress<last+10)return;last=progress;
          console.info('[validation-progress] '+JSON.stringify({family,progress,seconds:performance.now()/1000}));};
          const stage=document.querySelector('.contact-stage');if(stage)new MutationObserver(report).observe(stage,{subtree:true,childList:true,characterData:true});report();}''',family)
        expect(button('Peak contact')).to_be_enabled(timeout=900000)
        report['readySeconds']=time.monotonic()-started
        print('ready',family,report['readySeconds'],flush=True)
        report['checks']['englishDefault']=page.locator('.contact-study').get_attribute('lang')=='en'
        report['chineseLines']=re.findall(r'[^\n]*[\u3400-\u9fff][^\n]*',page.locator('.contact-study').inner_text())
        visibleText=page.locator('.contact-study').evaluate('''node=>{
          const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT),text=[];
          while(walker.nextNode()){const parent=walker.currentNode.parentElement;
            if(parent&&!parent.closest('.pelvic-language')&&parent.getClientRects().length)text.push(walker.currentNode.textContent);}
          return text.join(String.fromCharCode(10));}''')
        report['untranslated']=re.findall(r'[^\n]*[\u3400-\u9fff][^\n]*',visibleText)
        report['checks']['englishVisibleContent']=not report['untranslated']
        report['rest']=state()
        abdomenRest=abdomen_points()
        page.evaluate('''()=>{window.__rest={};window.__scene.traverse(o=>{if(o.userData.contactPart)window.__rest[o.userData.contactPart]=Array.from(o.geometry.attributes.position.array);});}''')
        capture('rest')
        for index in [50,75,100,125,150,160,180]:
            seek(index);report['frames'].append({'index':index,**state()})
        button('Peak contact').click()
        report['peak']=state();report['active']=changes()
        report['checks']['wallMoves']=report['active']['vagina']['maximum']>.001
        report['checks']['bonesFixed']=all(report['active'][id]['maximum']==0 for id in ['sacrum','pubis'])
        report['checks']['noNumericalPeakStop']='not converged' not in report['peak']['contact']
        report['checks']['noFirstContactBoundary']='modeled vaginal vault' not in report['peak']['contact']
        report['checks']['deepVaultContact']=float(report['peak']['inside'].split()[0])>80
        report['checks']['visibleModeledAbdomen']=float(page.locator('[data-abdomen-color-peak]').inner_text().split()[0])>0.1
        capture('peak')
        button('Abdomen').click();button('Contact close-up').click();button('Side').click()
        capture('contact-side')
        button('Cutaway').click();capture('contact-cutaway')
        button('Cutaway').click();button('Contact close-up').click();button('Abdomen').click()
        button('X-ray').click();capture('abdomen-1x')
        abdomenOne=abdomen_points()
        originalBulge=page.locator('[data-bulge]').inner_text()
        page.select_option('#contact-abdomen-scale','5')
        expect(page.locator('.organ-stage-caption')).to_contain_text('×5')
        if any(abs(one-rest)>1e-8 for rest,one in zip(abdomenRest,abdomenOne)):
            page.wait_for_function('''prior=>{let changed=false;window.__scene.traverse(object=>{
              if(!object.userData.contactAbdomen)return;object.traverse(child=>{
                if(child.isMesh&&child.geometry.attributes.position.array.some((value,index)=>Math.abs(value-prior[index])>1e-8))changed=true;
              });});return changed;}''',arg=abdomenOne,timeout=5000)
        abdomenFive=abdomen_points()
        componentError=max((abs((five-rest)-5*(one-rest)) for rest,one,five in zip(abdomenRest,abdomenOne,abdomenFive)),default=0)
        maximumOne=max((sum((abdomenOne[i+axis]-abdomenRest[i+axis])**2 for axis in range(3))**.5 for i in range(0,len(abdomenRest),3)),default=0)
        maximumFive=max((sum((abdomenFive[i+axis]-abdomenRest[i+axis])**2 for axis in range(3))**.5 for i in range(0,len(abdomenRest),3)),default=0)
        report['abdomenGeometry']={'points':len(abdomenRest)//3,'maximumOne':maximumOne,'maximumFive':maximumFive,'componentScaleError':componentError}
        report['checks']['actualAbdomenScale']=len(abdomenRest)>0 and maximumOne>0 and componentError<5e-7 and maximumFive>=maximumOne
        capture('abdomen-5x')
        report['checks']['displayScaleDoesNotChangeReadout']=page.locator('[data-bulge]').inner_text()==originalBulge
        page.select_option('#contact-abdomen-scale','1');button('X-ray').click()
        if family=='clear':
            report['checks']['rigidOriginalLength']=report['peak']['total']=='135 mm'
            report['checks']['rigidNoBend']=report['peak']['bend']=='0.0°'
        button('Rebound').click();report['released']=state();report['releasedChanges']=changes()
        report['checks']['fullWithdrawal']=report['released']['inside']=='0.0'
        report['checks']['wallRebounds']=report['releasedChanges']['vagina']['maximum']<.0001
        report['checks']['bellyRebounds']=float(report['released']['bulge'].split()[0])<.01
        page.get_by_label('Language',exact=True).select_option('zh-CN')
        report['checks']['chineseSwitch']=page.locator('.contact-study').get_attribute('lang')=='zh-CN'
        page.set_viewport_size({'width':390,'height':844})
        report['checks']['mobileNoOverflow']=page.locator('.pelvic-study').evaluate('node=>node.scrollWidth<=node.clientWidth')
        page.locator('.pelvic-study').evaluate('node=>node.scrollTop=0');page.screenshot(path=captures/f'{family}-mobile-zh.png')
        page.get_by_label('语言',exact=True).select_option('en')
        page.get_by_role('link',name='Bowel',exact=True).click()
        expect(button('Peak contact')).to_be_enabled(timeout=120000)
        report['rendererMemory']=page.evaluate('window.__renderers.map(renderer=>renderer.info.memory)')
        report['checks']['oldResourcesDisposed']=all(item['geometries']==0 and item['textures']==0 for item in report['rendererMemory'][:-1])
        report['checks']['noPageErrors']=not report['errors']
        report['status']='PASS' if all(report['checks'].values()) else 'FAIL'
    except Exception as error:
        report['status']='FAIL';report['failure']=str(error)
        report['url']=page.url
        try:report['pageText']=page.locator('body').inner_text(timeout=5000)[:2000]
        except Exception:pass
        try:page.screenshot(path=captures/f'{family}-failure.png')
        except Exception:pass
    report['seconds']=time.monotonic()-started
    for image in captures.glob(f'{family}-*.png'):shutil.copy2(image,folder/image.name)
    (folder/f'browser-{family}.json').write_text(json.dumps(report,indent=2,ensure_ascii=False),encoding='utf-8')
    print(json.dumps(report,ensure_ascii=False),flush=True)
    browser.close()
sys.exit(0 if report['status']=='PASS' else 1)
