import json
import sys
from pathlib import Path

path=Path(sys.argv[1])
result=json.loads(path.read_text(encoding='utf-8'))
checks={'allFrames':len(result['rows'])==301,
    'noNumericalFrames':all(row['limit']!='solver' for row in result['rows']),
    'noNumericalPeak':result['rows'][result['peakFrame']]['limit']!='solver',
    'fullWithdrawal':result['inside']==0,'wallAtRest':not result['wallMoved'],
    'physicalClock':abs(result['elapsed']-301/48)<1e-10,
    'acceptedResiduals':all(row['residual']<=.0001 for row in result['rows']),
    'wallStrain':all(row['strain']<=1.2+1e-7 for row in result['rows']),
    'displayedGaps':all(row[part] is None or row[part]>=-.00015 for row in result['surfaces'] for part in ['vagina','cervix','uterus']),
    'preparationUnder900Seconds':result['ms']<=900000}
print(json.dumps({'status':'PASS' if all(checks.values()) else 'FAIL','source':str(path),'checks':checks,
    'numericalFrames':[row['index'] for row in result['rows'] if row['limit']=='solver']}))
sys.exit(0 if all(checks.values()) else 1)
