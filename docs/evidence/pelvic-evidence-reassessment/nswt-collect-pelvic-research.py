import hashlib
import json
import re
import shutil
from pathlib import Path

root=Path('E:/coding/nswt')
temporary=Path(__file__).parent
destination=root/'docs/evidence/pelvic-evidence-reassessment'
for source in (temporary/'pelvic-evidence-reassessment').iterdir():
    if source.is_file():shutil.copy2(source,destination/source.name)
for name in ['nswt-pelvic-research-checks.py','nswt-capture-pelvic-research.py','nswt-collect-pelvic-research.py']:
    shutil.copy2(temporary/name,destination/name)
baseline=json.loads((root/'docs/evidence/pelvic-entry-contact/reviewed-files.json').read_text(encoding='utf-8'))
content_files={'app/contact-study.tsx','app/contact-i18n.ts','app/contact-medical-evidence.tsx'}
reviewed=[]
for name in [record['path'] for record in baseline]+['app/contact-medical-evidence.tsx']:
    data=(root/name).read_bytes()
    previous=next((record for record in baseline if record['path']==name),None)
    reviewed.append({'path':name,'lines':len(data.splitlines()),'sha256':hashlib.sha256(data).hexdigest(),
                     'contentChange':name in content_files,
                     'matchesPreviousSnapshot':previous['sha256']==hashlib.sha256(data).hexdigest() if previous else None})
unchanged=[record for record in reviewed if not record['contentChange']]
assert all(record['matchesPreviousSnapshot'] for record in unchanged)
sources=json.loads((destination/'sources.json').read_text(encoding='utf-8'))
browser=json.loads((destination/'browser-content.json').read_text(encoding='utf-8'))
assert len(sources['sources'])==9
assert len(browser['english']['links'])==len(browser['chinese']['links'])==9
assert browser['chinese']['tag']=='模型待重建 · 医学效果未验收'
assert not browser['pageErrors']
documents=['README.md','CONTEXT.md','MOTION.md','docs/adr/0009-pelvic-evidence-reassessment.md',
           'docs/research/pelvic-anatomy-and-accommodation.md','docs/verification/pelvic-evidence-reassessment.md',
           'docs/evidence/pelvic-evidence-reassessment/README.md']
for name in documents:
    path=root/name
    for target in re.findall(r'\[[^\]]*\]\(([^)]+)\)',path.read_text(encoding='utf-8')):
        if re.match(r'^[a-z]+:',target) or target.startswith('#'):continue
        assert (path.parent/target.split('#')[0]).exists(),(name,target)
verdict=(root/'docs/verification/pelvic-evidence-reassessment.md').read_text(encoding='utf-8')
headers=['FILES_REVIEWED:','CHECKS:','CODE:','VALIDATION:']
for index,header in enumerate(headers):
    start=verdict.index(header)+len(header)
    end=verdict.index(headers[index+1],start) if index+1<len(headers) else len(verdict)
    assert verdict[start:end].strip(),header
assert 'REJECTED — score: 0.3, complete: false' in verdict
(destination/'reviewed-files.json').write_text(json.dumps(reviewed,indent=2),encoding='utf-8')
verification={'overallModelAcceptance':'REJECTED','completePhysiologicalEffect':False,
              'researchAndContentWork':'verified','sourceCount':9,'sourceAccess':'Per-source access and limitations recorded in sources.json.',
              'engineeringChecks':json.loads((destination/'checks.json').read_text(encoding='utf-8')),
              'browserContent':{'languages':['en','zh-CN'],'linksPerLanguage':9,'pageErrors':[],'numericalTimelineValidated':False},
              'unchangedNumericalAndRuntimeFiles':len(unchanged),'matchesPreviousNumericalSnapshot':True,
              'documentLinksExist':True,'verdictSections':4,'fullTestSuiteRun':False,
              'graph':'Target not indexed; changed symbols unresolved; Git history unavailable. Direct source audit used.',
              'previousCompletionVerdictSuperseded':True}
(destination/'verification.json').write_text(json.dumps(verification,indent=2),encoding='utf-8')
print(json.dumps({'researchAndContent':'verified','overallModel':'REJECTED','sources':9,'unchangedNumericalFiles':len(unchanged),'links':True,'verdictSections':4}))
