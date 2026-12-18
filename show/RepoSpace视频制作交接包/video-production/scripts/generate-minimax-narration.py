from pathlib import Path
import json,subprocess,sys,hashlib
r=Path.cwd(); data=json.loads((r/'TEMP/narration.json').read_text()); raw=r/'projects/pico/assets/voice/raw'
for i,line in enumerate(data['lines'],1):
 out=raw/(line['id']+'.mp3')
 if out.exists(): print('CACHE',line['id'],flush=True);continue
 call=subprocess.run([sys.executable,'/home/ma/Desktop/MiniMaxVoice/scripts/speak.py','--text',line['text'],'--out',str(out)],capture_output=True,text=True)
 if call.returncode: print(call.stdout,call.stderr,flush=True);sys.exit(call.returncode)
 print(f'{i}/{len(data["lines"])} {line["id"]} OK',flush=True)
(r/'projects/pico/assets/voice/minimax-provenance.json').write_text(json.dumps({'provider':'MiniMax','model':'speech-2.8-hd','voice':'Chinese (Mandarin)_Radio_Host','speed':1.0,'script_sha256':hashlib.sha256((r/'projects/pico/script.md').read_bytes()).hexdigest(),'lines':len(data['lines'])},indent=2))
