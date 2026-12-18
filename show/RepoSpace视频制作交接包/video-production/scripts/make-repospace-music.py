import numpy as np, wave, subprocess,json
from pathlib import Path
sr=32000; duration=120; a=np.zeros((sr*duration,2),dtype=np.float32)
def note(start,length,freq,amp,pan=.5,pluck=False):
 n=int(length*sr);t=np.arange(n)/sr
 env=(1-np.exp(-t/(.012 if pluck else 1.8)))*np.exp(-t/(1.5 if pluck else 30))
 env*=np.minimum(1,(length-t)/(min(2,length/3)))
 sig=np.sin(2*np.pi*freq*t)+.17*np.sin(2*np.pi*freq*2*t)+.06*np.sin(2*np.pi*freq*3*t)
 sig*=amp*env
 i=int(start*sr); j=min(i+n,len(a));sig=sig[:j-i]
 if j>i:a[i:j,0]+=sig*np.sqrt(1-pan);a[i:j,1]+=sig*np.sqrt(pan)
chords=[[164.8138,246.9417,293.6648,369.9944],[130.8128,195.9977,246.9417,293.6648],[195.9977,293.6648,369.9944,440],[146.8324,220,293.6648,329.6276]]
beat=60/76
for k in range(10):
 start=k*beat*16;chord=chords[k%4]
 for j,f in enumerate(chord):note(start,beat*17,f,.038,.2+.2*j)
 note(start,beat*16,chord[0]/2,.075,.5)
 for j in range(8):
  f=chord[[0,2,1,3,2,1,3,2][j]]*2
  note(start+j*beat*2,3.8,f,.036,.25 if j%2 else .75,True)
  note(start+j*beat*2+beat*.75,3.2,f,.008,.75 if j%2 else .25,True)
t=np.arange(len(a))/sr;a*=np.minimum(1,t/5)[:,None]*np.minimum(1,(duration-t)/7)[:,None]
a=np.tanh(a*.9); a*=.65/max(.01,np.max(np.abs(a)))
p=Path('TEMP/repospace-restrained.wav')
with wave.open(str(p),'wb') as w:w.setnchannels(2);w.setsampwidth(2);w.setframerate(sr);w.writeframes((a*32767).astype('<i2').tobytes())
subprocess.run(['ffmpeg','-y','-v','error','-i',str(p),'-codec:a','libmp3lame','-b:a','192k','projects/pico/assets/bgm/repospace-restrained.mp3'],check=True)
Path('projects/pico/assets/bgm/source.json').write_text(json.dumps({'title':'Quiet Structure','created_for':'RepoSpace','method':'Original additive synthesis','bpm':76,'duration':duration,'license':'Original production for user; no third-party recording','source':'TEMP/music.py','style':'restrained, rational ambient; soft pads and sparse plucks'},indent=2))
print('MUSIC READY')
