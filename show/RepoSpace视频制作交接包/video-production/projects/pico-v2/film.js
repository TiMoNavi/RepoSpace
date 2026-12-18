const c=film.getContext('2d',{alpha:false,willReadFrequently:true}), mint='#70efda',white='#f1f7ff',blue='#76baff',red='#ff6177',sub='#92aec9',pi=Math.PI,{sin,cos}=Math,I={},ease=x=>gsap.parseEase('power2.inOut')(Math.min(1,Math.max(0,x))),rand=i=>seededRand('sky'+i)
function box(x,y,w,h,col,r=0,b){c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle=col;c.fill();if(b){c.strokeStyle=b;c.lineWidth=2;c.stroke()}}
function text(s,x,y,n=32,col=white,align='center',weight=500,max=1700){c.fillStyle=col;c.font=weight+' '+n+'px "Microsoft YaHei UI","Microsoft YaHei",Arial,"Noto Sans CJK SC",sans-serif';c.textAlign=align;c.textBaseline='middle';c.fillText(s,x,y,max)}
function dot(x,y,r,col){c.fillStyle=col;c.beginPath();c.arc(x,y,r,0,2*pi);c.fill()}
function glow(x,y,r,col){let g=c.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,col);g.addColorStop(1,col.slice(0,7)+'00');dot(x,y,r,g)}
function line(x,y,a,b,color,w=2){c.beginPath();c.moveTo(x,y);c.bezierCurveTo((x+a)/2,y,(x+a)/2,b,a,b);c.strokeStyle=color;c.lineWidth=w;c.stroke()}
function local(x,y,z,fn,rot=0){c.save();c.translate(x,y);c.rotate(rot);c.scale(z,z);fn();c.restore()}
const stars=G.map((d,i)=>{let sp=makeSpiral(d,new THREE.Vector3(0,1,0),new THREE.Vector3(1,0,0),350);return Array.from({length:950},(_,k)=>k<d.groups.length?armSlot(sp,k,d.groups.length,d.groups[k].id):sp.at(12+315*rand(k+i*987),k%sp.arms,(rand(k+567)-.5)*.66,45*(rand(k+253)-.5)))})
function galaxy(t,x,y,z){local(x,y,z,()=>{let a=t*.22,b=.45+.22*cos(t*.35),P=new THREE.PerspectiveCamera(46,1,1,5000);P.position.z=1160-190*sin(t*.44);P.updateMatrixWorld();let points=[];G.forEach((d,i)=>{let theta=i*2*pi/5+a*.35,X=i?560*cos(theta):0,Y=i?265*sin(theta):0,S=i?.46:1,col=d.color;glow(X,Y,300*S,col+'40');let mat=new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(b+1.56,a*.22,a*.04)).multiply(new THREE.Matrix4().makeRotationY(a+i));let v=new THREE.Vector3();c.fillStyle=col;stars[i].forEach((u,j)=>{v.copy(u).applyMatrix4(mat).project(P);let xx=X+v.x*650*S,yy=Y-v.y*650*S,r=(j%7?1.65:3.2)*S;c.fillRect(xx,yy,r,r)});points.push([X,Y,31*S,col,d.name]);if(!i)for(let k=1;k<=5;k++){let r=90+k*49,th=a*(2.5-k*.28)+k*3.8;c.beginPath();c.ellipse(X,Y,r,r*sin(b),0,0,pi*2);c.strokeStyle=col+'66';c.lineWidth=1.6;c.stroke();points.push([r*cos(th),r*sin(th)*sin(b), (8+k*2)*(1+.46*sin(th)),G[k].color,''])}});for(let [xx,yy,r,col,n] of points){glow(xx,yy,r*3,col+'99');let g=c.createRadialGradient(xx-r*.36,yy-r*.47,1,xx,yy,r);g.addColorStop(0,white);g.addColorStop(.48,col);g.addColorStop(1,'#081531');dot(xx,yy,r,g);if(n){box(xx-83,yy+r+9,166,38,'#041221db',9);text(n,xx,yy+r+28,21,white,'center',500,155)}}})}
function architectureMap(t,x,y,w,h,p=1,risk=0){
  p=Math.min(1,Math.max(0,p));box(x,y,w,h,'#f5f8fb',14,'#7894a7');
  const nodes=[
    {id:'root',label:'RepoSpace 工作区',x:.50,y:.15,level:0},
    {id:'ui',label:'前端交互',x:.20,y:.40,level:.16},
    {id:'analysis',label:'源码分析',x:.50,y:.40,level:.25},
    {id:'render',label:'视图渲染',x:.80,y:.40,level:.34},
    {id:'tree',label:'功能架构',x:.20,y:.70,level:.52},
    {id:'deps',label:'依赖关系',x:.50,y:.70,level:.63},
    {id:'sync',label:'多端同步',x:.80,y:.70,level:.73},
    {id:'new',label:'新增功能模块',x:.50,y:.89,level:.84}
  ];
  const edges=[[0,1],[0,2],[0,3],[1,4],[2,5],[3,6],[5,7]];
  const nw=Math.min(w*.24,190),nh=Math.min(h*.13,52),px=x+30,py=y+34,iw=w-60,ih=h-66;
  const pos=n=>[px+n.x*iw,py+n.y*ih];
  for(const [ai,bi] of edges){const a=nodes[ai],b=nodes[bi],q=ease((p-b.level+.12)/.22);if(q<=0)continue;const [ax,ay]=pos(a),[bx,by]=pos(b),ex=ax+(bx-ax)*q,ey=ay+(by-ay)*q;line(ax,ay+nh/2,ex,ey-nh/2,'#75a7bd',2.5)}
  nodes.forEach((n,i)=>{const q=ease((p-n.level)/.19);if(q<=0)return;const [cx,cy]=pos(n),hot=i===7&&risk;local(cx,cy,q,()=>{box(-nw/2,-nh/2,nw,nh,hot?'#fff0f1':'#ffffff',10,hot?red:i===2?blue:mint);if(hot)glow(0,0,32,'#ff617733');text(n.label,0,-2,Math.max(17,Math.min(24,nw/8)),hot?'#b73548':'#153149','center',600,nw-14);})});
  if(p>.12){const pulse=.5+.5*Math.sin(t*5);dot(x+w*.08,y+h*.10,5+3*pulse,'#35b7a0');text('ARCHITECTURE  /  LIVE UPDATE',x+22,y+18,14,'#547184','left',600,w-40)}
}
function fade(v,fn){if(v<=0)return;c.save();c.globalAlpha*=Math.min(1,v);fn();c.restore()}
function screen(name,x,y,w,r=14){
 const im=I[name],h=w*im.height/im.width
 c.save();c.beginPath();c.roundRect(x-w/2,y-h/2,w,h,r);c.clip();c.drawImage(im,x-w/2,y-h/2,w,h);c.restore()
}
function editor(t,x,y,w){
 const h=w*I.vscode.height/I.vscode.width
 box(x-w/2-9,y-h/2-9,w+18,h+18,'#111b28',17,'#597288')
 screen('vscode',x,y,w,9)
 const row=Math.floor((t*1.35)%6)
 box(x-w*.34,y+h*(.068+row*.048),w*.735,h*.046,'#78d1ec21')
 box(x-w*.34,y+h*(.068+row*.048),4,h*.046,mint)
}
function tablet(x,y,w,p=0,light=false){
 const h=w*.625
 box(x-w/2-18,y-h/2-18,w+36,h+36,'#07090f',32,'#9aabba')
 box(x-w/2-14,y-h/2-14,w+28,h+28,'#13151c',28,'#272e3c')
 dot(x,y-h/2-8,3,'#506580')
 screen(light?'tablet-arch':'tablet-night',x,y,w)
 if(p>0)fade(ease(p*1.8),()=>screen('tablet-focus',x,y,w))
 if(p>0&&p<1){
  const k=1-p
  fade(Math.min(1,k*3),()=>{for(const [a,b] of [[.584,.316],[.339,.486],[.43,.71],[.738,.71]]){
   let u=ease(p*1.6),X,Y
   const tx=x+w*.329,ty=y-h*.016
   X=x+w*(a-.5);Y=y+h*(b-.5)
   dot(X+(tx-X)*u,Y+(ty-Y)*u,6,mint)
  }})
 }
}
function phone(x,y,h,tilt=0,held=false){
 local(x,y,h/760,()=>{
  if(held){
   let g=c.createLinearGradient(-110,60,180,470)
   g.addColorStop(0,'#efb493');g.addColorStop(1,'#a65d48')
   c.fillStyle=g;c.fill(new Path2D('M-128 92 Q-220 180 -145 317 L-42 465 L-26 610 L249 610 L204 405 Q294 219 197 15 L153 -80Z'))
   for(let j=0;j<3;j++)box(-215,57+71*j,74,66,'#d79374',31,'#ad6d58')
  }
  box(-186,-392,372,784,'#0c1016',43,'#afc0cc')
  box(-183,-389,366,778,'#090d16',40,'#354452')
  screen('phone-arch',0,0,342,32)
  dot(0,-360,8,'#0a111a')
  if(held){c.fillStyle='#ecad8c';c.fill(new Path2D('M214 276 C171 251 161 195 158 133 L141 45 C137 -4 188 -11 207 35 Q243 113 246 208Z'))}
 },tilt)
}
function link(x,y,end,p){
 line(x,y,end,y,'#43687f',3)
 dot(x+(end-x)*ease(p),y,9,mint)
}
function title(s,x,y){text(s,x,y,30,mint,'center',600)}
function work(t,u,reverse=false){
 const a=ease((u-.4)/.8),b=ease((u-1.4)/.8),d=ease((u-2.25)/.85),e=ease((u-3.3)/1.0)
 const width=1520-496*a
 editor(t,960-390*a,509-49*a,width)
 fade(b,()=>{
  local(95,601+290*(1-b),1,()=>{
   box(0,0,934,290,'#080e17',17,'#5b7187');box(1,1,932,46,'#172231',15)
   text('PowerShell     /     Android',31,24,22,sub,'left')
   ;['> .\\gradlew.bat assembleDebug', '> Task :app:compileDebugKotlin','> Task :app:assembleDebug','BUILD SUCCESSFUL','36 actionable tasks: 4 executed, 32 up-to-date'].forEach((s,j)=>{
    fade(ease((u-1.5-j*.28)/.25),()=>text(s,32,85+j*40,22,j===3?mint:white,'left'))})
  })
 })
 fade(d,()=>local(1133+700*(1-d),129,1,()=>{
   box(0,0,704,300,'#e8edf4',16);text('RepoSpace   /   开发文档',44,52,23,'#4b6176','left')
   text('工作区架构同步',44,125,40,'#122b42','left',700)
   text('01    解析代码，生成模块关系',45,194,26,'#284154','left')
   text('02    同步功能架构与依赖视图',45,242,26,'#284154','left')
 }))
 fade(e,()=>{if(reverse)screen('pico-arch',1480,678,732);else tablet(1480,682,670,ease((u-5)/3))})
}
function update(t,u){
 const s=ease((u-1.3)/1.1),e=ease((u-3.8)/1.65)
 editor(t,478,513,802)
 title('galaxy-3d-client.js',478,199)
 link(907,515,1014,ease((u-2.8)/1.25))
 title(u<3.7?'功能架构与依赖':'图表渲染  ·  6 条直接关系',1426,199)
 tablet(1426,513,764,e)
 fade(s,()=>{box(265,810,433,57,'#143e46',25);text('✓   本轮任务完成',481,839,26,mint)})
 const g=ease((u-5.28)/.55)*(1-ease((u-7.65)/.68))
 fade(g,()=>{box(0,116,1920,794,'#061125');galaxy(t,960,494,.48+.68*ease((u-5.4)/2.46))})
 fade(ease((u-7.7)/.63),()=>{box(0,117,1920,790,'#071120');architectureMap(t,238,137,1444,744,.44+.6*ease((u-7.96)/2.55))})
}
function treeGrowth(u){
 const list=['shared','architecture','dataflow','sequence','tree','workflow']
 const p=ease((u-1)/7)
 box(714,148,1118,725,'#0b1828',22,'#2d465c')
 text('renderers /',759,496,34,white,'left',600)
 list.forEach((name,j)=>{
   const y=222+j*114,k=ease((p*7-j)/1.55)
   fade(k,()=>{
    line(951,496,1077,y,'#3a7187',3);dot(1077,y,6,mint)
    text(name,1098,y,24,mint,'left')
    const files=Object.keys(M.fileModules).filter(f=>M.fileModules[f]==='renderers/'+name).slice(0,3)
    files.forEach((s,i)=>fade(ease((k-.18-i*.12)/.56),()=>{
      let Y=y+(i-1)*30;line(1265,y,1380,Y,'#3c5972');dot(1380,Y,4,blue);text(s.split('/').pop(),1396,Y,20,white,'left',500,395)
    }))
   })
 })
 text('本地 AST',342,376,72,white,'center',700)
 text('静态解析源码',342,472,40,sub)
 fade(ease((u-7.7)/1.2),()=>{text('0',340,610,118,mint,'center',700);text('云端 Token 消耗',340,708,31,mint)})
}
function draw(t){let i=Math.max(0,A.findLastIndex(a=>a.start<=t)),a=A[i],u=t-a.start,f=u/a.dur,q=(j,d=.8)=>ease((u-a.cuts[j])/d),cl=C.find(([a,b])=>a<=t&&t<b);box(0,0,1920,1080,'#050d19');glow(1050,470,1000,'#15375699');for(let k=0;k<430;k++)dot(rand(k)*1920,(rand(k+500)*1080+t*(k%3))%1080,.6+rand(k)*1.2,'#94ceff55');text('◈   RepoSpace',92,70,35,mint,'left',700);text(['VIBE CODING','结构复核','STACK OVERFLOW   /   2025','从 Diff 到架构','实时架构','Android   /   工作区副屏','跨端同步','单屏视野','PICO   /   多屏视野','依赖告警','PICO   /   Shared Space','视野边缘','空间交互','上下文调度','多窗口协同','无感交互','Ollama 2B','本地静态解析',u<14?'多端同步':''][i],1820,70,27,sub,'right');
if(!i){text(u<11?'AI 说，已经完成了。':'代码里，真的有吗？',960,180,66,u<11?white:red);let idx=u<6?2:u<10?0:u<13?1:2;for(let j=0;j<3;j++){let k=[2,1,0][j],e=ease((t-.8*j)/.68);if(!e)continue;let im=I['chat'+k],w=750,h=w*im.height/im.width;local(490+j*470,530+600*(1-e),e*.84,()=>{box(-393,-h/2-18,786,h+36,'#000000',20,sub);c.drawImage(im,-375,-h/2,w,h)},(.5-e)*.12*(j-1)+(1-e)*.4)}let e=ease((t-2.55)/.6);if(e){box(0,240,1920,660,'#060e19dd');let im=I['chat'+[2,1,0][idx]],z=Math.min(1420/im.width,605/im.height);local(960,561,e*z,()=>{box(-im.width/2-20,-im.height/2-16,im.width+40,im.height+32,'#000',19,mint);c.drawImage(im,-im.width/2,-im.height/2)})}}
else if(i===1){
 editor(t,572,515,976)
 title('任务复核',1450,296)
 ;['重构未完成','接口待检查','结构出现偏离'].forEach((s,j)=>fade(ease((u-j*1.25)/.7),()=>{
  box(1178,371+j*125,539,95,'#231826',16,'#763649')
  dot(1228,419+j*125,8,red);text(s,1272,419+j*125,34,white,'left')
 }))
}
else if(i===2){text('开发者信任 AI 输出的准确性吗？',960,245,64);[33,46].forEach((n,k)=>{let col=k?red:mint,y=440+196*k;text(k?'不信任':'信任',350,y,42,col);box(520,y-32,890,64,'#162c42',15);box(520,y-32,890*n/50*ease((u-k*.55)/1.6),64,col,15);text(n+'%',1550,y,83,col)});text('Stack Overflow Developer Survey 2025   /   AI sentiment',960,815,25,sub)}
else if(i===3||i===4){
 const k=i===3?ease((u-1)/5.6):.47+.56*ease((u-3.45)/3.9)
 editor(t,499,481,825)
 architectureMap(t,968,225,882,520,k)
 if(i===3){title('逐行查看 Diff',499,157);title('查看模块关系',1409,157)}
 else{
  const p=ease((u-1.6)/1.4)
  box(236,785,516,82,p>.85?'#10443c':'#152e46',18,mint)
  text(p>.85?'✓   MCP 和 Skill 已配置':'配置 MCP 和 Skill',494,825,29)
  fade(1-ease((u-3)/.5),()=>{let X=824-173*ease(u/2),Y=692+124*ease(u/2);dot(X,Y,10,white);if(p>0)fade(1-p,()=>dot(X,Y,65*p,'#70efda88'))})
  title('代码结构实时更新',1410,825)
 }
}
else if(i===5){
 const k=ease((u-4.2)/1.55),lift=ease((u-5.0)/1.2),hold=ease((u-8.6)/1.1)
 editor(t,875-436*k,504,1220-485*k)
 fade(1-k,()=>{box(886,312,885,479,'#152333',22,sub);screen('architecture',1328,550,858)})
 fade(k,()=>tablet(1213-25*hold,505+623*(1-k),688-12*hold,0,true))
 fade(lift,()=>phone(1732+2*hold,1350-852*lift,660+65*hold,-.13+.115*hold,true))
}
else if(i===6)update(t,u)
else if(i===7){
 let p=ease((u-3.5)/1.45),k=ease((u-5.6)/1.1)
 tablet(960-384*k,507,1124-212*k,p)
 fade(k,()=>{title('隐藏的依赖',1469,216);screen('dependency',1472,456,678)
 for(let j=0;j<28;j++){
  let a=j*5.3,b=a+1.9,e=ease((u-6-j*.11)/.52)
  fade(e,()=>{let x=1472+Math.sin(a)*260,y=484+Math.cos(a)*113;line(x,y,1472+Math.sin(b)*248,484+Math.cos(b)*109,'#ff546c94',2);dot(x,y,5,red)})
 }
 text('耦合持续增加',1470,731,37,red)})
}
else if(i===8){
 const k=ease(u/1.7)
 screen('pico-arch',960,508,1330-564*k)
 fade(k,()=>{screen('dependency',370,411,636);screen('tree',1550,411,636);title('全局依赖',370,184);title('代码复杂度',1550,184);title('核心架构',960,245)})
 fade(ease((u-2.3)/1.15),()=>galaxy(t,960,768,.45))
}
else if(i===9){
 const e=ease((u-1.38)/1.35),k=ease((u-5.7)/1.36)
 screen('pico-depth',960,540,1920,0)
 fade(e,()=>screen('picoRed',960,540,1920+64*k,0))
 fade(k,()=>{box(0,0,1920,1080,'#38000926');box(83,787,509,80,'#210e1af2',19,red)
 dot(129,827,9+4*sin(t*5),red);text('全局告警   /   过度依赖',165,826,32,white,'left',600)})
}
else if(i===10||i===14)work(t,u,i===14)
else if(i===11||i===12||i===15){
 const k=ease((u-.8)/2.7)
 editor(t,826-115*k,498,1236)
 if(i===12)fade(1-k,()=>screen('pico-arch',1062,491,1085))
 local(1350+260*k,483-121*k,1-.46*k,()=>tablet(0,0,825,ease((u-4.3)/2.2)))
 title(i===11?'视图退到边缘':i===12?'减少手势操作':'双手留在键盘上',1598,640)
}
else if(i===13||i===16){
 const p=i===13?ease((u-5.85)/1.4):ease((u-3.15)/1.42)
 const k=i===13?ease((u-7.15)/3.4):ease((u-4.66)/2.26)
 editor(t,445,473,751)
 box(865,380,250,178,'#0c2236',24,mint)
 text('Ollama 2B',990,437,35,mint);text('本地调度',990,500,26)
 link(1116,468,1177,p)
 title('galaxy-3d-client.js',445,173)
 title(k>.4?'图表渲染  ·  关联聚焦':'功能架构与依赖',1522,173)
 tablet(1520,435,642,k)
 fade(k,()=>galaxy(t,1447,752,.42))
 fade(p,()=>{box(170,770,570,74,'#102a39',18);text('当前模块    /    图表渲染',455,807,30,mint)})
}
else if(i===17)treeGrowth(u)
else if(i===18&&u<20.19){
 const p=ease((u-5.7)/1.3),e=ease((u-8.3)/1.5)
 editor(t,657-122*p,484,1090-197*p)
 fade(1-p,()=>{screen('chat1',1320,558,932);title('Agent 对话',1444,284)})
 fade(p,()=>{tablet(1394,451,686,e);phone(1741,599,556,-.06)})
 fade(e,()=>screen('picoRed',892,683,690))
 fade(ease((u-14.45)/1.14),()=>{box(0,105,1920,803,'#071222');galaxy(t,960,470,1.05);box(0,105,1920,803,'#05112199');text(u<17?'AI 加速写代码':'RepoSpace 守住结构底线',960,512,78,white,'center',700)})
}
else{galaxy(t,960,462,1.1);box(0,0,1920,1080,'#030b16af');text('RepoSpace',960,448,158,white,'center',700);text('跨端实时代码可视化工作台',960,604,42,mint)}
if(cl){c.font='500 44px "Microsoft YaHei UI","Microsoft YaHei",Arial,"Noto Sans CJK SC",sans-serif';let w=Math.min(c.measureText(cl[2]).width+76,1760);box(960-w/2,925,w,86,'#020813ed',18);text(cl[2],960,967,44,white,'center',500,1680)}if(t>T-1)box(0,0,1920,1080,'rgba(0,0,0,'+ease(t-T+1)+')')}
window.ready=Promise.all(['architecture','tree','dependency','sequence','galaxy','chat0','chat1','chat2','webAi','picoRed','tablet-arch','tablet-night','tablet-focus','phone-arch','vscode','pico-arch','pico-depth'].map(n=>{let a=I[n]=new Image;a.src=n==='picoRed'?'assets/images/pico-red-dependency-live-crop.png':/^(tablet-|phone-|vscode|pico-)/.test(n)?'assets/images/runtime-captures/'+n+'.png':'assets/images/'+n+(n.startsWith('chat')||n==='webAi'?'.png':'.jpg');return a.decode()})).then(()=>{let play={t:0};window.__timelines={main:gsap.timeline({paused:true}).to(play,{t:T,duration:T,ease:'none',onUpdate:()=>draw(play.t)})};draw(0)})
