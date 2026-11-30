import hashlib
import json
import shutil
from pathlib import Path

root=Path('E:/coding/nswt')
temporary=Path(__file__).parent
destination=root/'docs/evidence/pelvic-entry-contact'
destination.mkdir(exist_ok=True)
old_clear=destination/'clear-browser.json'
if old_clear.exists() and not json.loads(old_clear.read_text(encoding='utf-8')).get('vaultContactRatherThanSolverStop'):
    archived=destination/'intermediate-clear-160-browser.json'
    if not archived.exists():shutil.copy2(old_clear,archived)
    archived_image=destination/'intermediate-clear-160-side.png'
    if not archived_image.exists():shutil.copy2(destination/'clear-M-contact-side.png',archived_image)
families={'original':['S','M','L','XL'],'textured':['S','M','L'],'beads':['S','M','L','XL'],
          'gradient':['S','M','L'],'silver':['standard'],'clear':['S','M','L','XL'],'straight':['sand','black'],'red':['S','M','L']}
groups=[f'{family}-{size}' for family,sizes in families.items() for size in sizes]+['core','primitive','stiffness','surface-original','surface-clear']
for group in groups:
    source=temporary/f'pelvic-elastic/test-{group}.txt'
    text=source.read_text(encoding='utf-8')
    assert 'fail 0' in text and 'pass ' in text,source
    shutil.copy2(source,destination/source.name)
for source in (temporary/'pelvic-entry-contact').iterdir():
    if source.is_file():shutil.copy2(source,destination/source.name)
for source,name in [('pelvic-elastic/clear.json','clear-browser.json'),
                    ('pelvic-elastic/clear-M-contact-side.png','clear-M-contact-side.png'),
                    ('pelvic-elastic/released-mobile.png','clear-released-mobile.png'),
                    ('pelvic-elastic/failure-clear.json','parallel-clear-timeout.json'),
                    ('length-mode-consistency/browser.json','bowel-mode-browser.json'),
                    ('uterine-evidence/contact-core.txt','legacy-contact-core.txt'),
                    ('uterine-evidence/shared.txt','legacy-shared.txt')]:
    shutil.copy2(temporary/source,destination/name)
scripts=['nswt-pelvic-contact-tests.py','nswt-pelvic-entry-ui.py','nswt-pelvic-elastic-ui.py',
         'nswt-length-mode-ui.py','nswt-uterine-tests.py','nswt-final-checks.py','nswt-run-clear-ui.py','nswt-collect-entry-evidence.py']
for name in scripts:shutil.copy2(temporary/name,destination/name)
files=['app/pelvic-contact-solver.ts','app/pelvic-elastic-system.ts','app/pelvic-wall-geometry.ts','app/pelvic-rod-query.ts',
       'app/pelvic-contact-surface.ts','app/uterine-contact-anatomy.ts','app/contact-profile.ts','app/contact-mechanics.ts',
       'app/contact-types.ts','app/contact-viewport.ts','app/contact-study.tsx','app/contact-i18n.ts',
       'app/use-contact-simulation.ts','tests/pelvic-contact.test.mjs','tests/helpers/pelvic-surface-gap.mjs']
reviewed=[]
for name in files:
    data=(root/name).read_bytes()
    reviewed.append({'path':name,'lines':len(data.splitlines()),'sha256':hashlib.sha256(data).hexdigest()})
(destination/'reviewed-files.json').write_text(json.dumps(reviewed,indent=2),encoding='utf-8')
verification={'scope':'Local software mechanism and browser validation; human calibration and user visual acceptance remain separate.',
              'pelvicCatalogue':{'status':'PASS','specifications':24,'fullTimelines':True},
              'pelvicFocused':{'core':6,'primitive':4,'surfaceAndVaultOriginal':4,'surfaceClear':1,'stiffness':1},
              'legacyFocused':{'contactCore':21,'sharedModes':2},
              'engineeringChecks':json.loads((destination/'checks.json').read_text(encoding='utf-8')),
              'browser':json.loads((destination/'browser.json').read_text(encoding='utf-8')),
              'clearBrowser':json.loads((destination/'clear-browser.json').read_text(encoding='utf-8')),
              'bowelBrowser':json.loads((destination/'bowel-mode-browser.json').read_text(encoding='utf-8')),
              'fullNpmTestRun':False,
              'limitations':['Discrete surface samples do not prove continuous nonpenetration.',
                             'Catalogue PASS does not prove human capacity or deepest physically feasible insertion.',
                             'No active arousal physiology, tangential stick/slip, self-contact, or human calibration.',
                             'CRG did not resolve changed symbols; no Git baseline exists.',
                             'One parallel browser run timed out at 68% without page errors; isolated rerun passed.']}
(destination/'verification.json').write_text(json.dumps(verification,indent=2),encoding='utf-8')
assert verification['clearBrowser']['vaultContactRatherThanSolverStop'] is True
assert json.loads((destination/'clear-ui-runner.json').read_text(encoding='utf-8'))['exitCode']==0
print(json.dumps({'status':'PASS','catalogueLogs':24,'focusedPelvicTests':16,'legacyFocusedTests':23,'evidence':str(destination)}))
