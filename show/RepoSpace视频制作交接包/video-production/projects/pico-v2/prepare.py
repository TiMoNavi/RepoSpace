import array,itertools,bisect,audioop
import subprocess as sp,json,re,wave,shutil
from pathlib import Path
from PIL import Image
P=Path.cwd(); O=P.parents[1]/'output/pico-v2'; D=P/'assets'; web=P/'vendor/galaxy-3d-client.js'; O.mkdir(exist_ok=True,parents=True)
for i,(name,y,h) in enumerate([('',110,610),(' (2)',0,328),(' (3)',385,414)]):
 a=Image.open('assets/images/粘贴的图像'+name+'.png');a.crop((0,y,a.width,y+h)).save('assets/images/chat%d.png'%i)
s=web.read_text(encoding='utf-8').splitlines();Path('web.js').write_text('\n'.join(s[53:61]+s[1240:1277]),encoding='utf-8')
g=json.load(open(D/'galaxy-3d.json',encoding='utf-8'))['liveDataset']['clustersDef'];m=json.load(open(D/'dependency-3d.json',encoding='utf-8'))['graph'];print(Path('web.js').read_text(encoding='utf-8')[-200:]);

A=[];C=[];t=.48;rate=32000;audio=[bytes(int(rate*t)*2)];texts=json.load(open('script.json',encoding='utf-8'))
for i,line in enumerate(texts):
 x=(sp.check_output(['ffmpeg','-loglevel','error','-i',f'assets/voice/raw/{i}.mp3','-ac','1','-ar','32000','-f','s16le','-']));x=x[:len(x)//640*640];v=[audioop.rms(x[j:j+640],2) for j in range(0,len(x),640)]; dur=len(v)/100; parts=re.findall('[^，。]+[，。]?',line);weights=[len(re.sub('[A-Za-z0-9 ]','',a))+sum(max(1.6,len(w)*.52) for w in re.findall('[A-Za-z0-9]+',a))+.42 for a in parts];cuts=[0];u=[min(1,z/280) for z in v];q=[sum(u[max(0,k-5):k+6])/11 for k in range(len(v))];cum=list(itertools.accumulate(.28+a for a in q))
 for w in list(itertools.accumulate(weights))[:-1]:
  target=bisect.bisect_left(cum,cum[-1]*w/sum(weights));ix=range(max(cuts[-1]+36,target-73),min(len(v)-30,target+74));cuts.append(min(ix,key=lambda k:q[k]*.77+((k-target)/67)**2,default=target))
 cuts.append(len(v));A.append(dict(start=t,dur=dur,cuts=[z/100 for z in cuts]));C.extend([[round(t+a/100,3),round(t+b/100,3),l] for a,b,l in zip(cuts,cuts[1:],parts)]);audio.extend([x,bytes(38400)]);t+=dur+.6
T=round(t+2.5,2);audio.append(bytes(160000));
with wave.open('voice.wav','wb') as f:f.setparams((1,2,rate,0,'NONE','NONE'));f.writeframes(b''.join(audio))
def stamp(t):return '00:%02d:%02d,%03d'%(int(t//60),int(t%60),round(t*1000)%1000)
assert all(b>a for a,b,l in C)
(O/'pico-v2.srt').write_text(''.join(f'{i+1}\n{stamp(a)} --> {stamp(b)}\n{l}\n\n' for i,(a,b,l) in enumerate(C)),encoding='utf-8')
Path('timing.json').write_text(json.dumps([A,C,T],ensure_ascii=False),encoding='utf-8');Path('data.js').write_text('const [A,C,T,G,M]='+json.dumps([A,C,T,g,m],ensure_ascii=False)+';',encoding='utf-8');print(T,len(C));
sp.run(['ffmpeg','-y','-loglevel','error','-i','voice.wav','-i',str(next(Path('assets/bgm').glob('*.mp3'))),'-filter_complex',f'[0:a]loudnorm=I=-16:TP=-2.5:LRA=7,aresample=48000,pan=stereo|c0=c0|c1=c0[vo];[1:a]loudnorm=I=-33:TP=-8:LRA=6,aresample=48000,afade=t=in:d=2,afade=t=out:st={T-3}:d=3[bg];[vo][bg]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.88:level=false','-vn','-ar','48000','-c:a','aac','-b:a','224k','mix.m4a'],check=True)
