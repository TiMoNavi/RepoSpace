from pathlib import Path
import json,shutil,subprocess as sp,re
P=Path(__file__).resolve().parent
old={l['text']:l['id'] for s in json.load(open(P.parents[1]/'TEMP/narration.json'))['scenes'] for l in s['lines']}
texts=re.findall(r'^ *> ([^*\n].*)$',next(P.glob('*新.md')).read_text().split('## 附')[0].replace('51%','46%'),re.M)
assert len(texts)==19,len(texts)
prior=json.loads((P/'script.json').read_text())
for j,line in enumerate(texts):
 if prior[j]!=line and (P/f'assets/voice/raw/{j}.mp3').exists():raise SystemExit(f'先备份并移走旧音频 {j}.mp3')
(P/'script.json').write_text(json.dumps(texts,ensure_ascii=False,indent=2))
for i,t in enumerate(texts):
 f=P/f'assets/voice/raw/{i}.mp3'
 print(i,t[:12],flush=True)
 if f.exists():continue
 if t in old:shutil.copy(P.parent/'pico/assets/voice/raw'/(old[t]+'.mp3'),f)
 else:sp.run(['python3',str(P.parents[2]/'MiniMaxVoice/scripts/speak.py'),'--text',t,'--out',str(f)],stdout=sp.DEVNULL,check=True)
