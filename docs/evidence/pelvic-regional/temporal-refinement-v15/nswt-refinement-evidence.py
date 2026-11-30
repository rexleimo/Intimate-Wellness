import json
import shutil
from pathlib import Path

temp=Path(__file__).parent
folder=Path('E:/coding/nswt/docs/evidence/pelvic-regional/temporal-refinement-v15')
folder.mkdir(exist_ok=True,parents=True)
reports=[]
for size,index,variant,delta in [('M',85,'v14-debug',0.00125),('M',85,'refined',0.00125),('M',194,'refined',-0.001),('M',85,'adaptive',0.00125)]:
    source=temp/f'nswt-probe-{size}-{index}-{variant}-{delta}.json'
    if not source.exists():continue
    result=json.loads(source.read_text(encoding='utf-8'))
    shutil.copy2(source,folder/source.name)
    initial=Path('E:/coding/nswt/docs/evidence/pelvic-regional/joint-dual-v14/diagnostics/owned-state-36008.json') if index==85 else Path('E:/coding/nswt/docs/evidence/pelvic-regional/wall-contact-v11/diagnostics/owned-state-4328.json')
    state=json.loads(initial.read_text(encoding='utf-8'))
    checks={'completeTime':abs(result['elapsed']-1/48)<1e-10,'completeCommand':abs(result['advance']-state['command']-delta)<1e-10,
        'noFailure':result['limit'] is None,'contactResidual':result['residual']<=.0001,'wallStrain':result['strain']<=1.2,
        'displayedSurfaces':all(gap>=-.00015 for gap in result['gaps'].values())}
    reports.append({'variant':variant,'size':size,'frame':index,'milliseconds':result['ms'],'advance':result['advance'],
        'elapsed':result['elapsed'],'gaps':result['gaps'],'checks':checks,'status':'PASS' if all(checks.values()) else 'FAIL'})
    if variant!='v14-debug':assert all(checks.values()),reports[-1]
(folder/'controlled-replays.json').write_text(json.dumps(reports,indent=2),encoding='utf-8')
for name in ['nswt-v14-diagnostic-setup.py','nswt-adaptive-substeps-setup.py','nswt-refinement-evidence.py','nswt-probe-v10.mjs','nswt-transfer-cycle.mjs']:
    shutil.copy2(temp/name,folder/name)
print(json.dumps(reports))
