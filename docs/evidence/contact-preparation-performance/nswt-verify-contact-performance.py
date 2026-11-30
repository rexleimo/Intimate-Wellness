import json
import shutil
from pathlib import Path

temporary=Path(__file__).parent
folder=temporary/'contact-performance'
comparisons=[]
for family in ['original','clear']:
    before=json.loads((folder/f'baseline-{family}.json').read_text(encoding='utf-8'))
    after=json.loads((folder/f'optimized-{family}.json').read_text(encoding='utf-8'))
    assert before['hash']==after['hash'],f'{family}: geometry/field buffers changed'
    assert before['metrics']==after['metrics'],f'{family}: solver metrics changed'
    assert before['peakFrame']==after['peakFrame'],f'{family}: peak changed'
    comparisons.append({'family':family,'beforeMs':before['elapsedMs'],'afterMs':after['elapsedMs'],
        'speedup':before['elapsedMs']/after['elapsedMs'],'allFrameBuffersIdentical':True,'allMetricsIdentical':True,
        'hash':after['hash'],'maxAdvance':after['maxAdvance']})
result={'status':'PASS','scope':'Preparation performance and numerical equivalence only; pelvic physical acceptance remains rejected',
    'comparisons':comparisons,'browser':json.loads((folder/'browser.json').read_text(encoding='utf-8'))}
(folder/'verification.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
target=Path('E:/coding/nswt/docs/evidence/contact-preparation-performance')
target.mkdir(parents=True,exist_ok=True)
for filename in ['baseline-original.json','baseline-clear.json','optimized-original.json','optimized-clear.json','verification.json','browser.json','loading-progress.png']:
    shutil.copy2(folder/filename,target/filename)
for filename in ['nswt-contact-performance.mjs','nswt-contact-performance-ui.py','nswt-verify-contact-performance.py']:
    shutil.copy2(temporary/filename,target/filename)
for group in ['core','clear']:
    shutil.copy2(temporary/'pelvic-elastic'/f'test-{group}.txt',target/f'test-{group}.txt')
shutil.copy2(temporary/'length-mode-consistency/browser.json',target/'bowel-mode-browser.json')
root=Path('E:/coding/nswt')
paths=['app/pelvic-elastic-system.ts','app/pelvic-contact-solver.ts','app/pelvic-contact-surface.ts',
    'app/contact-mechanics.ts','app/contact-simulation.worker.ts','app/use-contact-simulation.ts',
    'app/contact-study.tsx','app/contact-study.css','app/contact-i18n.ts']
(target/'reviewed-files.json').write_text(json.dumps([{'path':path,'lines':[1,len((root/path).read_text(encoding='utf-8').splitlines())],'status':'changed'} for path in paths],indent=2),encoding='utf-8')
print(json.dumps({'status':'PASS','comparisons':comparisons,'evidence':str(target)}))
