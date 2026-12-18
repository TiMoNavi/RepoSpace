from pathlib import Path
import json, math, html, shutil
from PIL import Image
R=Path(__file__).resolve().parents[1];P=R/'projects/pico';T=json.loads((P/'timing.json').read_text())
E=html.escape
# Real captured screens, resized without changing their appearance.
for f in (P/'assets/images').glob('*.png'):
 im=Image.open(f); im.thumbnail((2000,1250));im.save(f.with_suffix('.jpg'),quality=93)
shutil.copy2('/home/ma/Desktop/pico/RepoSpace-poster/RepoSpace-4K.jpg',P/'assets/images/hero.jpg')
source=Path('/home/ma/Desktop/pico/runtime/archify-data/diagrams/dependency-3d.json')
g=json.loads(source.read_text())['graph']; (P/'assets/data').mkdir(exist_ok=True)
shutil.copy2(source,P/'assets/data/dependency-3d.json')
mods=g['modules']; pos={m['id']:(770+math.cos(i*2*math.pi/len(mods))*(310+(i%3)*30),370+math.sin(i*2*math.pi/len(mods))*260) for i,m in enumerate(mods)}
svg='<svg viewBox="0 0 1540 760" xmlns="http://www.w3.org/2000/svg"><g fill="none" stroke="#285362" stroke-width="1.6">'
for e in g.get('edges',[]):
 a=e.get('source',e.get('from'));b=e.get('target',e.get('to'))
 if a in pos and b in pos:
  x,y=pos[a];xx,yy=pos[b]; svg+=f'<path d="M{x} {y} Q770 370 {xx} {yy}"/>'
svg+='</g>'
for i,m in enumerate(mods):
 x,y=pos[m['id']];col=['#65ebd5','#7ea5ff','#e9be76'][i%3]
 svg+=f'<circle cx="{x}" cy="{y}" r="{8+min(18,math.sqrt(m["files"])*2)}" fill="{col}" opacity=".15"/><circle cx="{x}" cy="{y}" r="5" fill="{col}"/><text x="{x+15}" y="{y+5}" fill="#c9dde6" font-family="monospace" font-size="16">{E(m["label"])}</text>'
svg+='</svg>'; (P/'assets/images/real-network.svg').write_text(svg)
base='''
*{box-sizing:border-box}#root{position:absolute;inset:0;overflow:hidden;color:#e9f3f5;background:#060d14;font-family:"Workshop Sans","Noto Sans CJK SC",sans-serif}
.backdrop{position:absolute;inset:0;background:radial-gradient(ellipse at 70% 35%,#11303d 0%,#09151f 40%,#060d14 75%)}
.mesh{position:absolute;inset:0;background-image:linear-gradient(#3a67730d 1px,transparent 1px),linear-gradient(90deg,#3a67730d 1px,transparent 1px);background-size:80px 80px}
.brand{position:absolute;left:112px;top:58px;font-size:28px;font-weight:700;letter-spacing:-1px}.brand span{color:#66e6d3}
.chapter{position:absolute;right:112px;top:64px;font-size:16px;letter-spacing:2px;color:#a6bbc8}.chapter b{color:#66e6d3;margin-right:22px}
.bottom-rule{position:absolute;left:112px;right:112px;bottom:122px;height:1px;background:#355361}
.shot{position:absolute;inset:0}.body{position:absolute;inset:0}.kicker{font-family:"DejaVu Sans Mono",monospace;font-size:19px;letter-spacing:4px;color:#6ce8d5;margin-bottom:25px}.headline{font-size:78px;line-height:1.2;letter-spacing:-2px;font-weight:600;margin:0}.headline em{font-style:normal;color:#6ce8d5}.desc{font-size:25px;line-height:1.75;color:#acc0ce;max-width:710px;margin-top:25px}.copy{position:absolute;left:130px;top:210px;width:690px}.small{font-size:18px;color:#9cb2bf;letter-spacing:1px}.pill{display:inline-block;padding:11px 20px;border:1px solid #305461;border-radius:7px;color:#b4d8dd;font-size:18px;margin:23px 10px 0 0;background:#0a1c26}.line{height:3px;width:72px;background:#6ce8d5;margin-top:30px}
.frame{position:absolute;overflow:hidden;border:1px solid #355360;border-radius:14px;background:#080e15;box-shadow:0 24px 60px #0008}.chrome{height:38px;background:#10202a;border-bottom:1px solid #263c48;display:flex;align-items:center;padding:0 16px;gap:8px;color:#a9beca;font-size:13px;letter-spacing:1px}.dot{height:6px;width:6px;border-radius:50%;background:#54818c}.chrome strong{margin-left:12px;font-weight:400}.screen{width:100%;height:calc(100% - 38px);object-fit:cover;object-position:top}.screen.contain{object-fit:contain}.hero-screen{left:820px;top:220px;width:990px;height:575px}.full-screen{left:250px;top:205px;width:1420px;height:640px}.wide-title{position:absolute;left:130px;top:135px;font-size:46px;font-weight:600;letter-spacing:-1px}.tag{position:absolute;left:130px;bottom:205px;color:#9db8c5;font-size:19px;letter-spacing:2px}.statrow{position:absolute;left:180px;right:180px;top:340px;display:flex;gap:45px}.stat{flex:1;border-top:1px solid #41616c;padding:30px 20px}.stat .num{font-size:132px;letter-spacing:-7px;line-height:1.1;color:#edf5f6;font-weight:500}.stat .num span{font-size:50px;letter-spacing:0}.stat p{font-size:23px;color:#bdd1da;margin-top:24px}.stat.warn .num{color:#f29485}.quote{position:absolute;font-size:26px;border:1px solid #32515e;padding:23px 32px;border-radius:12px;background:#112531}.code{font-family:monospace;font-size:20px;line-height:1.8;color:#9eb5ca;white-space:pre;padding:25px 32px}.code em{color:#6ce8d5;font-style:normal}.badge{position:absolute;padding:14px 22px;font-size:20px;border:1px solid #345a65;background:#132630;border-radius:8px;color:#68e6d1}.alert{color:#f6a096;border-color:#b25952;background:#291c23}
.stage{position:absolute;inset:0;perspective:1800px}.floor{position:absolute;left:120px;top:610px;width:1680px;height:420px;background:repeating-linear-gradient(90deg,#4b8a9621 0 1px,transparent 1px 100px),repeating-linear-gradient(#4b8a9621 0 1px,transparent 1px 100px);transform:rotateX(65deg);transform-origin:center top}.sp-left{left:120px;top:270px;width:510px;height:350px;transform:rotateY(18deg)}.sp-center{left:655px;top:235px;width:610px;height:405px}.sp-right{left:1290px;top:270px;width:510px;height:350px;transform:rotateY(-18deg)}.orb{position:absolute;width:190px;height:190px;border:1px solid #3a819080;border-radius:50%;overflow:hidden;background:#091720;box-shadow:0 0 42px #47d2c315}.orb img{width:100%;height:100%;object-fit:cover}.inventory{position:absolute;left:620px;top:780px;display:flex;gap:14px;padding:12px;border-radius:12px;background:#0e222c;border:1px solid #31535f}.block{width:93px;height:66px;border:1px solid #3f7180;background:linear-gradient(140deg,#1a3b48,#0b1c26);font-size:15px;display:flex;align-items:center;justify-content:center;color:#b6dbe2}.block.active{border-color:#66e6d3;box-shadow:0 0 15px #66e6d322}.route{position:absolute;left:220px;top:400px;display:flex;gap:55px;align-items:center}.node{width:250px;padding:35px 15px;text-align:center;border:1px solid #426371;background:#10232e;border-radius:12px;font-size:28px}.arrow{color:#67dcca;font-size:32px}.mini{position:absolute;width:280px;height:165px}.network{position:absolute;left:350px;top:180px;width:1420px;height:650px;opacity:.8}.strip{position:absolute;left:200px;right:200px;bottom:180px;display:flex;gap:14px}.step{flex:1;height:50px;padding:14px 20px;background:#10242f;color:#bcd0dc;font-size:18px;border-left:3px solid #66e6d3}.red-node{border-color:#de7d73;color:#ffb2a7;background:#342129}.huge-zero{position:absolute;left:210px;top:260px;font-size:250px;font-weight:500;color:#6ce8d5;line-height:1}.huge-zero small{font-size:48px;letter-spacing:1px;margin-left:20px}.portrait-hero{position:absolute;left:0;top:0;width:1920px;height:1080px;object-fit:cover;opacity:.72}.shade{position:absolute;inset:0;background:linear-gradient(90deg,#050c16 3%,#050c16ed 20%,#050c1622 65%)}
'''
def frame(image,cls='hero-screen',label='RepoSpace · Live architecture',extra=''):
 return f'<div class="frame {cls} rise" {extra}><div class="chrome"><i class="dot"></i><i class="dot"></i><i class="dot"></i><strong>{label}</strong></div><img class="screen" src="assets/images/{image}"/></div>'
def copy(k,h,d='',chips=[]):
 return f'<div class="copy rise"><div class="kicker">{k}</div><h1 class="headline">{h}</h1><div class="line"></div><div class="desc">{d}</div>'+''.join(f'<span class="pill">{x}</span>' for x in chips)+'</div>'
def full(image,title,label='RepoSpace'):
 return f'<div class="wide-title rise">{title}</div>'+frame(image,'full-screen',label)
def space(title='PICO · 空间多屏工作台',inv=False):
 return f'<div class="wide-title rise">{title}</div><div class="stage"><div class="floor"></div>'+frame('architecture.jpg','sp-left','全局功能架构')+frame('dependency.jpg','sp-center','3D 依赖视图')+frame('tree.jpg','sp-right','源码目录')+''.join(f'<div class="orb rise" style="left:{x}px;top:630px"><img src="assets/images/{im}.jpg"/></div>' for x,im in [(450,'dependency'),(865,'galaxy'),(1280,'dependency')])+('</div><div class="inventory rise">'+''.join(f'<div class="block {"active" if i==1 else ""}">{x}</div>' for i,x in enumerate(['依赖图','功能图','蓝图','时序图','关注','文档']))+'</div>' if inv else '</div>')
shots={}
shots['s1-hook']=[
 (0,6.3,copy('VIBE CODING','代码在加速。<br/><em>结构呢？</em>','上下文越来越长，工程全局却越来越难看清。')+frame('dependency.jpg')+'<div class="badge rise" style="left:1220px;top:730px">AI 工作流 / 持续迭代</div>'),
 (6.3,13.1,copy('THE TRUST GAP','“完成了”<br/>不等于<em>完成。</em>','重构、接口与依赖，需要回到实际代码中确认。')+'<div class="quote rise" style="left:1000px;top:280px">✓ 重构完成了</div><div class="quote rise" style="left:1080px;top:410px">✓ 接口接好了</div><div class="badge alert rise" style="left:1000px;top:600px">检查源码 → 结构发生偏离</div>'),
 (13.1,None,'<div class="wide-title rise">使用越来越普遍，信任仍有距离。</div><div class="statrow"><div class="stat rise"><div class="num">84<span>%</span></div><p>正在使用或计划使用 AI 工具</p></div><div class="stat rise"><div class="num">33<span>%</span></div><p>信任 AI 输出的准确性</p></div><div class="stat warn rise"><div class="num">46<span>%</span></div><p>不信任 AI 输出的准确性</p></div></div><div class="tag">Stack Overflow Developer Survey 2025 · AI</div>')]
# Scene-local paragraph starts keep picture edits attached to narration.
for s in T['scenes']:
 s['ls']=[round(l['start']-s['start'],3) for l in s['lines']]
s=T['scenes'][1];b=s['ls']
shots[s['id']]=[
 (0,b[1],copy('MEET REPOSPACE','让项目结构<br/><em>始终清晰可控。</em>','VS Code + MCP + Skill<br/>继续使用熟悉的 AI 编程方式。',['真实源码','增量同步'])+frame('galaxy.jpg')),
 (b[1],b[2],copy('SECOND SCREEN','架构在手边。<br/>主屏留给代码。','一台手机或平板，接入局域网，就是实时架构副屏。')+frame('architecture-full.jpg','hero-screen','RepoSpace · Android / Web')),
 (b[2],b[2]+(b[3]-b[2])*.5,full('dependency-full.jpg','每轮任务完成，结构同步更新。','3D 依赖图 · 本地源码解析')),
 (b[2]+(b[3]-b[2])*.5,b[3],full('galaxy.jpg','从依赖关系，到功能全貌。','功能星云 · 架构 / 目录 / 时序')),
 (b[3],None,full('tree-full.jpg','沿时间轴，回看结构演变。','源码目录 · 项目历史')+'<div class="strip rise"><div class="step">#0 基线</div><div class="step">第 1 轮修改</div><div class="step">第 2 轮修改</div><div class="step">当前结构 →</div></div>')]
shots['s3-space']=[(0,5.1,copy('BEYOND THE SCREEN','一块屏幕，<br/>不必是边界。','从手机与平板，走进空间工作台。')+frame('galaxy.jpg')),(5.1,None,space())]
s=T['scenes'][3];b=s['ls']
shots[s['id']]=[(0,b[1],space('全局架构 · 编码界面 · 理想蓝图')),
 (b[1],b[2],copy('WITHIN REACH','把立体架构<br/><em>放到桌面上。</em>','三个近处视图位<br/>触碰放大 · 闲置归位')+'<div class="orb rise" style="left:1100px;top:260px;width:500px;height:500px"><img src="assets/images/galaxy.jpg"/></div>'),
 (b[2],b[2]+7,space('空间物品栏 · 让窗口各就其位',True)),
 (b[2]+7,None,full('architecture.jpg','拖出展开，收回整理。','架构面板 · 后台保持增量同步')+'<div class="inventory rise" style="top:785px">'+''.join(f'<div class="block">{x}</div>' for x in ['依赖图','功能图','蓝图','时序图','关注','文档'])+'</div>')]
shots['s5-focus']=[(0,6.5,full('sequence.jpg','聚焦一条链路，跟住每轮变化。','业务时序 · 持续关注')),(6.5,None,'<div class="wide-title rise">从当前修改，追踪上下游影响。</div><div class="route"><div class="node rise">入口</div><div class="arrow">→</div><div class="node rise" style="border-color:#68e6d1;color:#68e6d1">核心逻辑</div><div class="arrow">→</div><div class="node rise">依赖模块</div><div class="arrow">→</div><div class="node rise">输出</div></div><div class="tag">聚焦模式 · 持续跟踪，直到手动取消</div>')]
s=T['scenes'][5];b=s['ls']
shots[s['id']]=[(0,b[1],'<div class="wide-title rise">偏离发生时，让问题变得可见。</div><img class="network rise" src="assets/images/real-network.svg"/><div class="badge alert rise" style="left:175px;top:310px">严重偏离 · 需要修正</div><div class="badge alert rise" style="left:1200px;top:650px">相关架构图同步标红</div><div class="tag">真实实现 ↔ 理想蓝图</div>'),
 (b[1],None,copy('HUMAN IN CONTROL','设计基准，<br/><em>始终由你掌握。</em>','蓝图修改与偏离确认<br/>保留开发者的最终决定权。')+'<div class="frame rise" style="left:930px;top:250px;width:750px;height:490px"><div class="chrome"><strong>架构复核 / Review</strong></div><div style="padding:48px"><div style="font-size:31px">发现偏离理想蓝图的依赖</div><p class="desc">确认后继续处理，或暂缓本次告警。</p><div class="pill" style="color:#76ead8;border-color:#65c8b8">确认并修正</div><div class="pill" style="color:#efb7b0">暂缓 · 降为浅红</div><p class="small" style="margin-top:40px">理想蓝图变更需要人工确认</p></div></div>')]
s=T['scenes'][6];b=s['ls']
shots[s['id']]=[(0,b[1],'<div class="huge-zero rise">0<small>Token</small></div><div class="copy rise" style="left:970px;top:300px;width:800px"><div class="kicker">SOURCE OF TRUTH</div><h1 class="headline" style="font-size:64px">视图来自<br/><em>真实源码。</em></h1><div class="desc">本地 AST 静态解析<br/>增量生成 · 无需大模型推断</div></div><div class="tag">仅指本地代码解析与视图生成</div>'),
 (b[1],None,'<div class="wide-title rise">照常开发，结构在后台同步。</div><div class="route" style="left:250px"><div class="node rise">源码变化</div><div class="arrow">→</div><div class="node rise">增量解析</div><div class="arrow">→</div><div class="node rise">蓝图对照</div><div class="arrow">→</div><div class="node rise">跨端同步</div></div><div class="strip rise"><div class="step">VS Code</div><div class="step">Web</div><div class="step">Android</div><div class="step">PICO</div></div>')]
shots['s8-close']=[(0,6.2,'<img class="portrait-hero" src="assets/images/hero.jpg"/><div class="shade"></div>'+copy('BUILD FAST. STAY CLEAR.','AI 加快编码。<br/><em>你掌握全局。</em>','跨端实时代码可视化工作台。')),(6.2,None,'<img class="portrait-hero" src="assets/images/hero.jpg"/><div class="shade"></div><div class="copy rise" style="top:300px;width:1100px"><div class="kicker">SPATIAL CODE WORKSPACE</div><h1 class="headline" style="font-size:132px">Repo<span style="color:#6ce8d5">Space</span></h1><div class="desc" style="font-size:32px">让项目结构始终清晰可控。</div><div class="line"></div><div class="small" style="margin-top:36px">VS CODE / WEB / ANDROID / PICO</div></div>')]
manifest=[]
for s in T['scenes']:
 sid=s['id'];dur=s['duration']; elements=[];js=[]
 for k,(a,b,body) in enumerate(shots[sid]):
  b=dur if b is None else min(b,dur);d=b-a;ident=f'{sid}-shot{k}'
  elements.append(f'<section id="{ident}" class="clip shot" data-start="{a}" data-duration="{d}" data-track-index="0"><div class="body" id="{ident}-body">{body}</div></section>')
  js.append(f'tl.fromTo("#{ident}-body",{{opacity:0}},{{opacity:1,duration:.4,ease:"power1.out"}},{a});')
  js.append(f'tl.fromTo("#{ident}-body .rise",{{y:22,opacity:0}},{{y:0,opacity:1,duration:.8,stagger:.08,ease:"power2.out"}},{a+.06});')
  js.append(f'tl.fromTo("#{ident}-body .screen",{{scale:1}},{{scale:1.035,duration:{max(.1,d-.3)},ease:"none"}},{a});')
  if d>2:js.append(f'tl.to("#{ident}-body",{{opacity:0,duration:.25,ease:"none"}},{b-.25});')
  manifest.append({'scene':sid,'shot':k,'start':round(s['start']+a,3),'end':round(s['start']+b,3)})
 content=f'''<template><style>{base}</style><div id="root" data-composition-id="{sid}" data-start="0" data-duration="{dur}" data-width="1920" data-height="1080" data-layout-allow-overlap><div class="backdrop"></div><div class="mesh"></div>{''.join(elements)}<div class="brand">Repo<span>Space</span></div><div class="chapter"><b>{s['index']+1:02d} / 08</b>{E(s['title'])}</div><div class="bottom-rule"></div></div><script>window.__timelines=window.__timelines||{{}};var tl=gsap.timeline({{paused:true}});{''.join(js)}window.__timelines["{sid}"]=tl;</script></template>'''
 (P/'compositions'/f'{sid}.html').write_text(content)
(P/'shots.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2))
(P/'assets/SOURCES.md').write_text('''# 素材来源
- Web 画面：当前工作区 poster-assets/ 中由 RepoSpace 本地运行实例采集的截图。
- 图结构：runtime/archify-data/diagrams/dependency-3d.json；SVG 按实际模块关系构造。
- 空间镜头：使用产品截图、当前源码的视图概念构建可编辑动画布局；不称为头显实录。
- 收尾插画：RepoSpace-poster/RepoSpace-4K.jpg，由用户工作区提供。
- 旁白：MiniMax speech-2.8-hd / 电台男主播，18 段，本次真实生成。
- 音乐：Quiet Structure，76 BPM，原创加法合成，克制电子氛围。
- 调查数据：Stack Overflow Developer Survey 2025，https://survey.stackoverflow.co/2025/ai 。将原稿“已使用”修正为“正在使用或计划使用”。
''')
print('Built',len(manifest),'shots in',len(T['scenes']),'scenes')
