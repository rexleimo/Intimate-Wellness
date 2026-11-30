from pathlib import Path

root=Path('E:/coding/nswt/app')
temp=Path(__file__).parent
baseline=(root/'pelvic-embedded-contact.ts').read_text(encoding='utf-8')
(temp/'nswt-embedded-v14-baseline.ts').write_text(baseline.replace("from './", "from 'file:///E:/coding/nswt/app/"),encoding='utf-8')
embedded=baseline.replace("      if (this.lambda[index] === 0 && !query.near(point, 0.002 + 1e-12)) return;\n", '')
embedded=embedded.replace('      const hit = query.closest(point);', '      const hit = query.closest(point, this.lambda[index] === 0 ? radius + 1e-12 : Infinity);')
embedded=embedded.replace('// Positive multipliers still need their release correction, even after their sample moves away.', '''// A zero-multiplier candidate must lie within the global profile radius plus the candidate window.
      // Loaded samples retain the unlimited nearest query so their release correction is unchanged.''')
(temp/'nswt-embedded-bounded-candidate.ts').write_text(embedded.replace("from './", "from 'file:///E:/coding/nswt/app/"),encoding='utf-8')
query=(root/'pelvic-rod-query.ts').read_text(encoding='utf-8')
query=query.replace('  closest(point: V3) {\n    let best = Infinity,', '  closest(point: V3, maximumDistance = Infinity) {\n    let best = maximumDistance * maximumDistance,')
assert query!=(root/'pelvic-rod-query.ts').read_text(encoding='utf-8')
(temp/'nswt-rod-bounded-candidate.ts').write_text(query.replace("from './", "from 'file:///E:/coding/nswt/app/"),encoding='utf-8')
compare=(temp/'nswt-embedded-compare.mjs').read_text(encoding='utf-8')
compare=compare.replace("from './nswt-embedded-baseline.ts'", "from './nswt-embedded-v14-baseline.ts'")
compare=compare.replace("'./nswt-embedded-candidate.ts'", "'./nswt-embedded-bounded-candidate.ts'").replace("'./nswt-rod-candidate.ts'", "'./nswt-rod-bounded-candidate.ts'")
compare=compare.replace('index<24', 'index<48')
compare=compare.replace('surface.lambda.fill(0);', '''surface.lambda.fill(0);
  if(index>=24)for(let at=0;at<surface.lambda.length;at+=1037)surface.lambda[at]=.000001;''')
compare=compare.replace('optimizedMs:after.ms}', 'optimizedMs:after.ms,loaded:after.lambda.some(value=>value!==0)}')
compare=compare.replace("const result={status:'PASS'", "assert.ok(rows.some(row=>row.loaded),'include loaded contact corrections');\nconst result={status:'PASS'")
(temp/'nswt-bounded-embedded-compare.mjs').write_text(compare,encoding='utf-8')
print('Isolated bounded nearest query prepared; old contact order and unlimited loaded-sample queries retained.')
