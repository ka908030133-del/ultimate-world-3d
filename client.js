// ULTIMATE WORLD 3D — lightweight, touch-first pseudo-3D open-world prototype.
const canvas = document.querySelector('#game');
const ctx = canvas.getContext('2d', { alpha: false });
const mapCanvas = document.querySelector('#map');
const mapCtx = mapCanvas.getContext('2d');
const $ = (id) => document.getElementById(id);
const state = { x: 0, y: 0, vx: 0, vy: 0, angle: 0, cash: 1500000, cam: 3, car: false, carX: 110, carY: -40, speed: 0, jump: 0, time: 'day', quality: 'medium', mission: 0, sound: true, crouch: false, trainT: 0, npcT: 0, bank: 250000, sensitivity: 0.78 };

// Local single-player save: restore progress and settings on the next visit.
const SAVE_KEY='uw3d-save-v1';
let saveClock=0;
function loadSave(){
  try{
    const raw=localStorage.getItem(SAVE_KEY);if(!raw)return;
    const s=JSON.parse(raw);if(!s||s.version!==1)return;
    for(const k of ['x','y','cash','bank','mission','cam','sensitivity'])
      if(Number.isFinite(s[k]))state[k]=s[k];
    if(['day','sunset','night'].includes(s.time))state.time=s.time;
    if(['low','medium','high'].includes(s.quality))state.quality=s.quality;
    state.x=clamp(state.x,-2600,2600);state.y=clamp(state.y,-2600,2600);
    state.cash=Math.max(0,state.cash);state.bank=Math.max(0,state.bank);
    state.mission=clamp(Math.floor(state.mission),0,2);
    state.cam=[1,2,3].includes(state.cam)?state.cam:3;
    state.sensitivity=clamp(state.sensitivity,.45,1.25);
  }catch{}
}
function saveGame(){
  try{
    localStorage.setItem(SAVE_KEY,JSON.stringify({
      version:1,x:state.x,y:state.y,cash:state.cash,bank:state.bank,
      mission:state.mission,cam:state.cam,time:state.time,
      quality:state.quality,sensitivity:state.sensitivity
    }));
    const hint=$('hint');if(hint&&!$('settingsPanel').classList.contains('open'))hint.textContent='GAME SAVED · PROGRESS STORED';
  }catch{}
}
loadSave();

// World NPCs have stable world coordinates; one companion follows KUZE.
const worldNpcs=Array.from({length:16},(_,i)=>{
  // Place pedestrians on sidewalks beside road lanes, never inside building footprints.
  const homeX=((i%4)-1.5)*roadGap+(i%2? -22:22);
  const homeY=(Math.floor(i/4)-1.5)*roadGap+26;
  return {x:homeX,y:homeY,homeX,homeY,vx:0,vy:0,phase:i*1.37,companion:false};
});
const keys = new Set();
const touch = { x: 0, y: 0, active: false, sprint: false };
let last = 0, width = 0, height = 0, dpr = 1, gameReady = false;
let THREE = null, avatarRenderer = null, avatarScene = null, avatarCamera = null, avatarRoot = null, avatarReady = false, walkClock = 0;
const clamp = (v,a,b)=>Math.max(a,Math.min(b,v));
const hash = (x,y)=>{let n=(x*374761393+y*668265263)|0;n=(n^(n>>>13))*1274126177;return (n^(n>>>16))>>>0;};
const roadGap = 360, blockSize = 250;

// Solid building footprints: keep KUZE on the streets instead of walking through walls.
function blockedByBuilding(x,y){
  const gx=Math.floor(x/roadGap),gy=Math.floor(y/roadGap),radius=14;
  for(let ix=gx-1;ix<=gx+1;ix++)for(let iy=gy-1;iy<=gy+1;iy++){
    const seed=hash(ix,iy),bx=ix*roadGap+55,by=iy*roadGap+55;
    const bw=190+(seed%85),bd=175+((seed>>>7)%90);
    if(x>bx-radius&&x<bx+bw+radius&&y>by-radius&&y<by+bd+radius)return true;
  }
  return false;
}
function resize(){dpr=Math.min(devicePixelRatio||1,state.quality==='low'?1:1.5);width=innerWidth;height=innerHeight;canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);canvas.style.width=width+'px';canvas.style.height=height+'px';ctx.setTransform(dpr,0,0,dpr,0,0);mapCanvas.width=mapCanvas.height=220;}
addEventListener('resize',()=>{resize();resizeAvatar3D();});resize();
function project(x,y,z=0){const scale=Math.min(width,height)*0.00145;const dx=x-state.x,dy=y-state.y;return {x:width*.5+(dx-dy*.72)*scale,y:height*.53+(dx*.30+dy*.52-z)*scale};}
function poly(points,fill,stroke=null,lw=1){ctx.beginPath();points.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();ctx.fillStyle=fill;ctx.fill();if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=lw;ctx.stroke();}}
function box3(x,y,w,d,h,base,detail){const p=[project(x,y),project(x+w,y),project(x+w,y+d),project(x,y+d)];const top=p.map(v=>({x:v.x,y:v.y-h}));poly([p[0],p[1],top[1],top[0]],detail||'#26364b');poly([p[1],p[2],top[2],top[1]],base);poly(top,'#33465d','#71839a55');const win='#7ce8f0';for(let i=0;i<Math.min(5,Math.floor(h/16));i++){const z=(i+1)*h/(Math.floor(h/16)+1);for(let j=0;j<2;j++){const a=project(x+w*.25+j*w*.38,y,z);ctx.fillStyle=state.time==='night'?(hash(x+i,y+j)%3?'#5a9eb2':'#ffbd68'):'#9dcbd0';ctx.fillRect(a.x-2,a.y-2,4,5);}}}
function roadLine(x1,y1,x2,y2){const a=project(x1,y1,0),b=project(x2,y2,0);ctx.strokeStyle='#e9dca1aa';ctx.lineWidth=2;ctx.setLineDash([13,13]);ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();ctx.setLineDash([]);}
function drawGround(){const sky=ctx.createLinearGradient(0,0,0,height);if(state.time==='day'){sky.addColorStop(0,'#5a9bc2');sky.addColorStop(1,'#d0a77c');}else if(state.time==='sunset'){sky.addColorStop(0,'#4b426f');sky.addColorStop(1,'#e47b5b');}else{sky.addColorStop(0,'#080f25');sky.addColorStop(1,'#18233c');}ctx.fillStyle=sky;ctx.fillRect(0,0,width,height);const horizon=height*.46;ctx.fillStyle=state.time==='night'?'#121d30':'#596f77';ctx.fillRect(0,horizon,width,height-horizon);for(let i=-7;i<=7;i++){const x=state.x+i*roadGap;const a=project(x,-1800),b=project(x,1800);ctx.strokeStyle='#263446';ctx.lineWidth=22;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();roadLine(x,-1800,x,1800);}for(let j=-7;j<=7;j++){const y=state.y+j*roadGap;const a=project(-1800,y),b=project(1800,y);ctx.strokeStyle='#263446';ctx.lineWidth=22;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();roadLine(-1800,y,1800,y);} }
function drawCity(){const bx=Math.floor(state.x/roadGap),by=Math.floor(state.y/roadGap);for(let gx=bx-4;gx<=bx+4;gx++)for(let gy=by-4;gy<=by+4;gy++){const seed=hash(gx,gy);const x=gx*roadGap+55,y=gy*roadGap+55;const w=190+(seed%85),d=175+((seed>>>7)%90),h=145+((seed>>>13)%215);const hue=['#26384f','#263448','#3a314d','#273e48'][seed%4];box3(x,y,w,d,h,hue, '#1a2638');if(seed%4===0){const p=project(x+w*.5,y+d*.5,h+8);ctx.fillStyle='#ff3657';ctx.shadowColor='#ff3657';ctx.shadowBlur=12;ctx.beginPath();ctx.arc(p.x,p.y,4,0,Math.PI*2);ctx.fill();ctx.shadowBlur=0;}if(seed%3===0){const p=project(x-14,y+d*.5);ctx.fillStyle='#1b2733';ctx.fillRect(p.x-2,p.y-12,4,12);ctx.fillStyle='#f7c76b';ctx.fillRect(p.x-4,p.y-15,8,4);}}}
function drawTree(x,y){const p=project(x,y);ctx.fillStyle='#15252c';ctx.fillRect(p.x-2,p.y-13,4,13);ctx.fillStyle='#1c665c';ctx.beginPath();ctx.arc(p.x,p.y-17,9,0,Math.PI*2);ctx.fill();ctx.fillStyle='#2c8c73';ctx.beginPath();ctx.arc(p.x-4,p.y-21,5,0,Math.PI*2);ctx.fill();}
function drawCar(x,y,color,angle=0,scale=1){const p=project(x,y);ctx.save();ctx.translate(p.x,p.y);ctx.rotate(angle*.3);ctx.scale(scale,scale);ctx.fillStyle='#070b12aa';ctx.beginPath();ctx.ellipse(0,2,19,10,0,0,Math.PI*2);ctx.fill();ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(-18,-7);ctx.lineTo(-12,-15);ctx.lineTo(10,-15);ctx.lineTo(18,-7);ctx.lineTo(16,6);ctx.lineTo(-16,6);ctx.closePath();ctx.fill();ctx.fillStyle='#9ad5e2';ctx.fillRect(-8,-13,13,6);ctx.fillStyle='#ff4b5f';ctx.fillRect(-17,2,4,3);ctx.fillRect(13,2,4,3);ctx.restore();}
function drawNpc(x,y,i,companion=false){const p=project(x,y);const bob=Math.sin(state.npcT+i*1.7)*.65;ctx.fillStyle='#070b12aa';ctx.beginPath();ctx.ellipse(p.x,p.y,7,2.5,0,0,Math.PI*2);ctx.fill();ctx.fillStyle=companion?'#42dce8':['#e7b98b','#d5dce8','#9fcae0','#d7a4b9'][i%4];ctx.fillRect(p.x-4,p.y-13+bob,8,11);ctx.fillStyle='#d7c5ad';ctx.beginPath();ctx.arc(p.x,p.y-16+bob,4,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#202938';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(p.x-2,p.y-3+bob);ctx.lineTo(p.x-3,p.y+1);ctx.moveTo(p.x+2,p.y-3+bob);ctx.lineTo(p.x+3,p.y+1);ctx.stroke();if(companion){ctx.fillStyle='#42dce8';ctx.font='bold 9px system-ui';ctx.textAlign='center';ctx.fillText('ALLY',p.x,p.y-25);}}
function drawTrain(){const railY=state.y-330;const a=project(state.x-1500,railY,-42),b=project(state.x+1500,railY,-42);ctx.strokeStyle='#8998a9';ctx.lineWidth=9;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();ctx.strokeStyle='#263344';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(a.x,a.y+8);ctx.lineTo(b.x,b.y+8);ctx.stroke();const tx=((state.trainT*190+state.x+900)%1800)-900;for(let i=0;i<4;i++){const p=project(state.x+tx-i*95,railY,-45);ctx.fillStyle='#d9e4ed';ctx.fillRect(p.x-43,p.y-24,84,24);ctx.fillStyle='#1685bd';ctx.fillRect(p.x-43,p.y-9,84,7);for(let k=0;k<3;k++){ctx.fillStyle='#283b53';ctx.fillRect(p.x-34+k*27,p.y-20,17,9);}ctx.fillStyle='#f7d77a';ctx.fillRect(p.x+35,p.y-15,4,5);}}
function drawShop(){const p=project(250,220,0);ctx.fillStyle='#111a28';ctx.fillRect(p.x-37,p.y-44,74,43);ctx.fillStyle='#ffbf36';ctx.fillRect(p.x-33,p.y-39,66,8);ctx.fillStyle='#fff2c8';ctx.font='bold 11px system-ui';ctx.textAlign='center';ctx.fillText('SHOP',p.x,p.y-15);ctx.fillStyle='#ffbf36';ctx.beginPath();ctx.arc(p.x,p.y-54,5,0,Math.PI*2);ctx.fill();}
function drawMissionMarker(){const target=state.mission===0?[250,220]:state.mission===1?[850,-500]:[0,0];if(state.mission>=2)return;const p=project(target[0],target[1],0);ctx.save();ctx.strokeStyle='#ffcf36';ctx.lineWidth=3;ctx.beginPath();ctx.arc(p.x,p.y-25,12+Math.sin(performance.now()/240)*3,0,Math.PI*2);ctx.stroke();ctx.fillStyle='#ffcf36';ctx.font='bold 10px system-ui';ctx.textAlign='center';ctx.fillText('MISSION',p.x,p.y-45);ctx.restore();}

// Self-made low-poly 3D anime avatar. This is a real WebGL mesh character,
// rendered as a transparent overlay above the existing prototype world.
function makeKuze3D(T){
  const canvas=document.createElement('canvas');canvas.id='avatar3d';
  Object.assign(canvas.style,{position:'fixed',inset:'0',width:'100%',height:'100%',pointerEvents:'none',zIndex:'1'});
  document.body.appendChild(canvas);
  avatarRenderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true});
  avatarRenderer.setPixelRatio(Math.min(devicePixelRatio||1,1.5));
  avatarRenderer.setSize(innerWidth,innerHeight);
  avatarRenderer.setClearColor(0x000000,0);
  avatarRenderer.outputColorSpace=T.SRGBColorSpace;
  avatarScene=new T.Scene();
  avatarCamera=new T.OrthographicCamera(-innerWidth/2,innerWidth/2,innerHeight/2,-innerHeight/2,.1,2000);
  avatarCamera.position.set(0,0,700);avatarCamera.lookAt(0,0,0);
  avatarScene.add(new T.HemisphereLight(0xc9e7ff,0x172033,2.0));
  const key=new T.DirectionalLight(0xffffff,2.4);key.position.set(-120,180,260);avatarScene.add(key);
  const rim=new T.PointLight(0xff244d,1.8,500);rim.position.set(40,20,100);avatarScene.add(rim);
  avatarRoot=new T.Group();avatarScene.add(avatarRoot);
  const mat=(color,metalness=0,roughness=.72,emissive=0x000000,intensity=0)=>new T.MeshStandardMaterial({color,metalness,roughness,emissive,emissiveIntensity:intensity});
  const black=mat(0x111827,.18),hood=mat(0x151d2b,.12,.58),red=mat(0xe52b4b,.1,.48,0x5b0718,.25),white=mat(0xe7edf5,.05),skin=mat(0xf0cdbb),hair=mat(0xe4edf6,.25,.38),dark=mat(0x090d17),eye=mat(0xff254d,.1,.25,0xff153e,1.2),sole=mat(0xe7edf4);
  const sphere=(parent,x,y,z,sx,sy,sz,m)=>{const o=new T.Mesh(new T.SphereGeometry(1,16,12),m);o.position.set(x,y,z);o.scale.set(sx,sy,sz);parent.add(o);return o;};
  const box=(parent,x,y,z,sx,sy,sz,m)=>{const o=new T.Mesh(new T.BoxGeometry(sx,sy,sz),m);o.position.set(x,y,z);parent.add(o);return o;};
  const limb=(parent,x,y,z,top,bottom,len,m)=>{const o=new T.Mesh(new T.CylinderGeometry(top,bottom,len,10),m);o.position.set(x,y,z);parent.add(o);return o;};
  // legs and high-top sneakers
  const legL=new T.Group(),legR=new T.Group();legL.position.set(-5,19,0);legR.position.set(5,19,0);avatarRoot.add(legL,legR);
  limb(legL,0,-8,0,4.2,4.8,18,black);limb(legR,0,-8,0,4.2,4.8,18,black);
  box(legL,0,-17,3,7,5,11,red);box(legR,0,-17,3,7,5,11,red);
  box(legL,0,-19,4,8,3,13,sole);box(legR,0,-19,4,8,3,13,sole);
  box(legL,0,-5,4,2,9,1.5,red);box(legR,0,-5,4,2,9,1.5,red);
  // torso, hoodie, hood and red trim
  box(avatarRoot,0,30,0,23,23,13,hood);
  box(avatarRoot,-10,30,7,2,19,1.5,red);box(avatarRoot,10,30,7,2,19,1.5,red);
  box(avatarRoot,0,26,7.2,5,7,1.4,red);
  sphere(avatarRoot,0,43,-1,9,4,7,black);
  // neck and head
  limb(avatarRoot,0,44,0,3.5,3.5,6,skin);
  sphere(avatarRoot,0,55,1,8.4,10,7,skin);
  // fringe and layered spiky hair
  sphere(avatarRoot,0,63,-.3,9.2,5,7,hair);
  const spike=(x,y,z,rx,ry,rz,rot=0)=>{const o=new T.Mesh(new T.ConeGeometry(4.4,15,6),hair);o.position.set(x,y,z);o.rotation.z=rot;o.rotation.x=rz;avatarRoot.add(o);};
  spike(-6,68,0,0,0,.25,-.48);spike(-2,71,0,0,0,.2,-.15);spike(3,70,0,0,0,.2,.2);spike(7,66,-1,0,0,.25,.55);spike(-8,62,-1,0,0,.3,-.75);
  // face details: eyes, brows, nose and mouth
  box(avatarRoot,-3.4,56.5,7.1,2.6,1.15,1,eye);box(avatarRoot,3.4,56.5,7.1,2.6,1.15,1,eye);
  box(avatarRoot,-3.4,59,7.1,3.3,1,1,dark);box(avatarRoot,3.4,59,7.1,3.3,1,1,dark);
  box(avatarRoot,0,52,7.4,1,2,1,mat(0xd49f91));box(avatarRoot,0,49.5,7.3,2.5,.7,1,red);
  // sleeves and articulated arms
  const armL=new T.Group(),armR=new T.Group();armL.position.set(-14,37,0);armR.position.set(14,37,0);avatarRoot.add(armL,armR);
  limb(armL,0,-6,0,4.2,3.5,14,hood);limb(armR,0,-6,0,4.2,3.5,14,hood);
  sphere(armL,0,-14,1,3.5,3.5,3.5,skin);sphere(armR,0,-14,1,3.5,3.5,3.5,skin);
  box(armL,0,-4,3,5,4,2,red);box(armR,0,-4,3,5,4,2,red);
  avatarRoot.userData={legL,legR,armL,armR};
  avatarRoot.scale.setScalar(1);
  return avatarRoot;
}
function initKuze3D(){
  import('https://cdn.jsdelivr.net/npm/three@0.161.0/build/three.module.js').then(T=>{
    THREE=T;makeKuze3D(T);avatarReady=true;
  }).catch(()=>{avatarReady=false;});
}
function render3DAvatar(){
  if(!avatarReady||!avatarRenderer||!avatarRoot)return false;
  const p=project(state.x,state.y,0);
  avatarRoot.visible=!state.car&&state.cam!==1;
  if(avatarRoot.visible){
    // Keep the feet on the projected ground point; turn around the upright Y axis.
    avatarRoot.position.set(p.x-width/2,height/2-p.y+21,0);
    avatarRoot.rotation.set(0,-state.angle,0);
    const moving=Math.min(1,Math.hypot(state.vx,state.vy)/48);
    walkClock+=Math.min(.12,Math.hypot(state.vx,state.vy)*.0009);
    const swing=Math.sin(walkClock*2.4)*.58*moving;
    const a=avatarRoot.userData;
    avatarRoot.position.y+=Math.abs(Math.sin(walkClock*2.4))*.9*moving;
    a.legL.rotation.set(0,0,swing);
    a.legR.rotation.set(0,0,-swing);
    a.armL.rotation.set(0,0,-swing*.82);
    a.armR.rotation.set(0,0,swing*.82);
  }
  avatarRenderer.render(avatarScene,avatarCamera);
  return true;
}
function resizeAvatar3D(){
  if(!avatarRenderer||!avatarCamera)return;
  avatarRenderer.setSize(innerWidth,innerHeight);
  avatarCamera.left=-innerWidth/2;avatarCamera.right=innerWidth/2;
  avatarCamera.top=innerHeight/2;avatarCamera.bottom=-innerHeight/2;
  avatarCamera.updateProjectionMatrix();
}
initKuze3D();

function drawKuze(){const p=project(state.x,state.y,state.jump);ctx.save();ctx.translate(p.x,p.y);if(state.cam===1){ctx.restore();return;}ctx.fillStyle='#03060c99';ctx.beginPath();ctx.ellipse(0,0,12,5,0,0,Math.PI*2);ctx.fill();ctx.fillStyle='#151b28';ctx.fillRect(-8,-21,6,21);ctx.fillRect(2,-21,6,21);ctx.fillStyle='#d92b48';ctx.fillRect(-8,-8,6,3);ctx.fillRect(2,-8,6,3);ctx.fillStyle='#101827';ctx.fillRect(-10,-36,20,18);ctx.fillStyle='#e92f4d';ctx.fillRect(-10,-34,3,14);ctx.fillRect(7,-34,3,14);ctx.fillStyle='#f0d5c7';ctx.beginPath();ctx.arc(0,-41,8,0,Math.PI*2);ctx.fill();ctx.fillStyle='#dce7f2';for(let i=0;i<7;i++){ctx.beginPath();ctx.moveTo(-7+i*2,-45);ctx.lineTo(-9+i*2,-56-(i%3)*3);ctx.lineTo(-2+i*2,-47);ctx.fill();}ctx.fillStyle='#f22c4a';ctx.fillRect(-5,-42,3,2);ctx.fillRect(2,-42,3,2);ctx.restore();}
function drawFirstPerson(){if(state.cam!==1)return;const g=ctx.createLinearGradient(0,height*.5,0,height);g.addColorStop(0,'#101a2b00');g.addColorStop(1,'#080d18cc');ctx.fillStyle=g;ctx.fillRect(0,height*.48,width,height*.52);ctx.fillStyle='#101827';ctx.beginPath();ctx.moveTo(width*.35,height);ctx.lineTo(width*.42,height*.72);ctx.lineTo(width*.58,height*.72);ctx.lineTo(width*.66,height);ctx.fill();ctx.fillStyle='#e8d5c8';ctx.fillRect(width*.46,height*.72,width*.08,height*.13);}
function drawSecondPerson(){if(state.cam!==2||state.car)return;const p=project(state.x,state.y);ctx.save();ctx.translate(p.x,p.y-24);ctx.fillStyle='#111827';ctx.fillRect(-10,-18,20,22);ctx.fillStyle='#e8edf5';ctx.beginPath();ctx.arc(0,-25,8,0,Math.PI*2);ctx.fill();ctx.fillStyle='#ff304b';ctx.fillRect(-5,-27,3,2);ctx.fillRect(2,-27,3,2);ctx.restore();}
function drawWorld(){drawGround();drawCity();drawTrain();drawShop();drawMissionMarker();const near=[];for(let i=-5;i<=5;i++)for(let j=-5;j<=5;j++){const x=(Math.floor(state.x/roadGap)+i)*roadGap+25,y=(Math.floor(state.y/roadGap)+j)*roadGap+25;if(hash(i,j)%3===0)near.push([x,y]);}near.forEach(v=>drawTree(v[0],v[1]));if(avatarReady&&!state.car&&state.cam!==1){const foot=project(state.x,state.y,0);ctx.fillStyle='#05091388';ctx.beginPath();ctx.ellipse(foot.x,foot.y,12,4,0,0,Math.PI*2);ctx.fill();}worldNpcs.forEach((n,i)=>drawNpc(n.x,n.y,i,false));for(let i=0;i<7;i++){const x=state.carX+Math.sin(i*1.8)*270,y=state.carY+Math.cos(i*2.1)*300;drawCar(x,y,['#d62e4a','#d7e1e9','#e0a74b'][i%3],i*.2,.8);}drawCar(state.carX,state.carY,'#e62e4d',0,1.05);if(!state.car&&!avatarReady)drawKuze();else if(state.car){const p=project(state.x,state.y);drawCar(state.x,state.y,'#f23c57',state.angle,1.18);}if(!avatarReady)drawSecondPerson();drawFirstPerson();}
function drawMap(){mapCtx.clearRect(0,0,220,220);mapCtx.fillStyle='#111c2b';mapCtx.fillRect(0,0,220,220);mapCtx.strokeStyle='#52647b';mapCtx.lineWidth=9;for(let i=0;i<220;i+=58){mapCtx.beginPath();mapCtx.moveTo(i,0);mapCtx.lineTo(i,220);mapCtx.stroke();mapCtx.beginPath();mapCtx.moveTo(0,i);mapCtx.lineTo(220,i);mapCtx.stroke();}mapCtx.fillStyle='#ff405d';mapCtx.beginPath();mapCtx.arc(110,110,6,0,Math.PI*2);mapCtx.fill();mapCtx.save();mapCtx.translate(110,110);mapCtx.rotate(state.angle);mapCtx.fillStyle='#fff';mapCtx.beginPath();mapCtx.moveTo(0,-17);mapCtx.lineTo(-8,8);mapCtx.lineTo(0,4);mapCtx.lineTo(8,8);mapCtx.closePath();mapCtx.fill();mapCtx.restore();mapCtx.fillStyle='#49e6f5';mapCtx.beginPath();mapCtx.arc(155,66,5,0,Math.PI*2);mapCtx.fill();}
function update(dt){
  const forward=(keys.has('KeyW')||keys.has('ArrowUp')?-1:0)+(keys.has('KeyS')||keys.has('ArrowDown')?1:0);
  const strafe=(keys.has('KeyD')||keys.has('ArrowRight')?1:0)+(keys.has('KeyA')||keys.has('ArrowLeft')?-1:0);
  let f=forward+touch.y,sx=strafe+touch.x;const inputLen=Math.hypot(f,sx);
  if(inputLen>1){f/=inputLen;sx/=inputLen;}
  const running=keys.has('ShiftLeft')||touch.sprint;
  if(state.car){
    const steer=sx*state.sensitivity;state.speed=clamp(state.speed+(-f)*dt*190,-80,225);
    state.speed*=Math.pow(.985,dt*60);state.angle+=steer*dt*(1.65+Math.abs(state.speed)*.002);
    const carNextX=state.x+Math.sin(state.angle)*state.speed*dt;
    const carNextY=state.y-Math.cos(state.angle)*state.speed*dt;
    // Vehicles also respect solid buildings; a blocked car slows instead of clipping through walls.
    if(!blockedByBuilding(carNextX,carNextY)){state.x=carNextX;state.y=carNextY;}
    else{state.speed*=-.16;}
  }else{
    const max=(state.crouch?34:(running?132:82))*state.sensitivity;
    const tx=sx*max,ty=f*max;const response=inputLen>.04?11:7;
    const blend=1-Math.exp(-response*dt);state.vx+=(tx-state.vx)*blend;state.vy+=(ty-state.vy)*blend;
    if(inputLen<.04&&Math.abs(state.vx)+Math.abs(state.vy)<1.2){state.vx=0;state.vy=0;}
    const nextX=state.x+state.vx*dt,nextY=state.y+state.vy*dt;
    // Resolve each axis independently so the player can slide along building walls.
    if(!blockedByBuilding(nextX,state.y))state.x=nextX;else state.vx=0;
    if(!blockedByBuilding(state.x,nextY))state.y=nextY;else state.vy=0;
    if(Math.hypot(state.vx,state.vy)>2.5){const target=Math.atan2(state.vx,-state.vy);let delta=((target-state.angle+Math.PI*3)%(Math.PI*2))-Math.PI;state.angle+=delta*(1-Math.exp(-13*dt));}
  }
  state.x=clamp(state.x,-2600,2600);state.y=clamp(state.y,-2600,2600);
  // Pedestrians stay in their own district area and wander independently.
  worldNpcs.forEach((n,i)=>{
    n.phase+=dt*(.28+(i%3)*.07);
    const tx=n.homeX+Math.cos(n.phase+i)*34;
    const ty=n.homeY+Math.sin(n.phase*.83+i)*26;
    const dx=tx-n.x,dy=ty-n.y,dist=Math.hypot(dx,dy);
    const desired=dist>3?Math.min(22,dist*.8):0;
    const blend=1-Math.exp(-1.8*dt);
    n.vx+=((dist>1?dx/dist*desired:0)-n.vx)*blend;
    n.vy+=((dist>1?dy/dist*desired:0)-n.vy)*blend;
    n.x+=n.vx*dt;n.y+=n.vy*dt;
  });
  state.carX+=Math.sin(.22)*dt*4;state.trainT+=dt;state.npcT+=dt*5;state.jump=Math.max(0,state.jump-dt*115);
  $('hpText').textContent='HP 100/100';$('spText').textContent='SP '+Math.max(0,Math.round(100-(running?35:0)))+'/100';$('spFill').style.width=(running?'65%':'100%');
}
function loop(t){const dt=Math.min(.04,(t-last)/1000||0);last=t;if(gameReady)update(dt);saveClock+=dt;if(saveClock>=8){saveClock=0;saveGame();}drawWorld();drawMap();render3DAvatar();requestAnimationFrame(loop);}requestAnimationFrame(loop);
function setCam(n){state.cam=n;$('camMode').value=String(n);if($('camera'))$('camera').textContent=n===1?'①':n===2?'②':'③';$('hint').textContent=['','FIRST PERSON','SECOND PERSON','THIRD PERSON'][n]+' · WASD / ARROWS · E INTERACT';}
function interact(){const shop=Math.hypot(state.x-250,state.y-220);const bank=Math.hypot(state.x+650,state.y-300);if(state.mission===0&&shop<300){state.mission=1;$('missionTitle').textContent='Reach the City Center';$('missionText').textContent='Checkpoint reached · Reward +100';state.cash+=100;}else if(state.mission===1&&Math.hypot(state.x-850,state.y+500)<300){state.mission=2;$('missionTitle').textContent='City Explorer';$('missionText').textContent='Mission complete · Reward +500';state.cash+=500;}else if(shop<170){openQuick('CITY SHOP','Welcome to the Neon District store.',[['Streetwear','Browse outfits in Wardrobe'],['Sneakers','Style collection'],['City Pass','Explore the district']]);}else if(bank<190){openQuick('KUZE BANK','Account overview.',[['Wallet',state.cash.toLocaleString('en-US')],['Savings',state.bank.toLocaleString('en-US')],['Transfer','Bank services available']]);}else{$('missionText').textContent='Follow the gold marker or explore the city.';}$('cash').textContent=state.cash.toLocaleString('en-US');}
function toggleCar(){if(!state.car){if(Math.hypot(state.x-state.carX,state.y-state.carY)<180){state.car=true;$('drive').textContent='EXIT';$('hint').textContent='DRIVING · STEER + ACCELERATE';}else{$('missionText').textContent='Move closer to the red sports car to enter.';}}else{state.car=false;state.carX=state.x+30;state.carY=state.y+20;$('drive').textContent='DRIVE';}}
$('camera')?.addEventListener('click',()=>setCam(state.cam===3?1:state.cam===1?2:3));$('interact').onclick=interact;$('drive').onclick=toggleCar;$('jump').onclick=()=>{state.jump=42;};
$('attack').onclick=()=>{$('hint').textContent='KUZE ACTION · READY';$('attack').classList.add('primary');setTimeout(()=>$('attack').classList.remove('primary'),220);};
$('crouch').onclick=()=>{state.crouch=!state.crouch;$('crouch').classList.toggle('active',state.crouch);$('crouch').lastChild.textContent=state.crouch?'Stand':'Crouch';};$('sprint').onpointerdown=()=>touch.sprint=true;$('sprint').onpointerup=$('sprint').onpointerleave=$('sprint').onpointercancel=()=>touch.sprint=false;
$('settings').onclick=()=>$('settingsPanel').classList.add('open');$('closeSettings').onclick=$('resume').onclick=()=>$('settingsPanel').classList.remove('open');
function openQuick(title,subtitle,items){$('featureTitle').textContent=title;$('featureText').textContent=subtitle;$('featureContent').innerHTML=items.map(([a,b])=>`<div class="setting"><b>${a}</b><span class="muted">${b}</span></div>`).join('');$('featurePanel').classList.add('open');}
$('bag').onclick=()=>openQuick('KUZE BAG','Your carried essentials.',[['City Pass','Ready to use'],['First Aid','Basic recovery item'],['Mission Log','Track current objectives'],['Collectibles','Explore to discover more']]);
$('wardrobe').onclick=()=>openQuick('WARDROBE','Outfits available in the city.',[['Streetwear','Current outfit · KUZE'],['Crimson Runner','Locked · Explore more'],['Night District','Locked · Explore more'],['Sneakers','Current red / white pair']]);
$('phone').onclick=()=>openQuick('KUZE PHONE','City services and quick access.',[['Map','District navigation'],['Missions','Current city objective'],['Contacts','No new messages'],['Bank','Wallet '+state.cash.toLocaleString('en-US')]]);
$('slot1').onclick=()=>{$('slot1').classList.add('active');['slot2','slot3','slot4'].forEach(id=>$(id).classList.remove('active'));$('hint').textContent='KUZE · READY';};
$('slot2').onclick=()=>{$('slot2').classList.add('active');['slot1','slot3','slot4'].forEach(id=>$(id).classList.remove('active'));$('hint').textContent='CITY PASS · SELECTED';};
$('slot3').onclick=()=>{$('slot3').classList.add('active');['slot1','slot2','slot4'].forEach(id=>$(id).classList.remove('active'));$('hint').textContent='EMOTE · SELECTED';};
$('slot4').onclick=()=>{$('slot4').classList.add('active');['slot1','slot2','slot3'].forEach(id=>$(id).classList.remove('active'));$('hint').textContent='MAP MARKER · SELECTED';};
$('closeFeature').onclick=()=>$('featurePanel').classList.remove('open');
$('camMode').onchange=e=>setCam(Number(e.target.value));$('sensitivity').oninput=e=>{state.sensitivity=Number(e.target.value);};$('quality').onchange=e=>{state.quality=e.target.value;resize();};$('time').onchange=e=>state.time=e.target.value;$('sound').onchange=e=>state.sound=e.target.checked;
addEventListener('keydown',e=>{keys.add(e.code);if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))e.preventDefault();if(e.code==='KeyC')setCam(state.cam===3?1:state.cam===1?2:3);if(e.code==='KeyE')interact();if(e.code==='KeyF')toggleCar();if(e.code==='Space')state.jump=42;if(e.code==='ControlLeft'){$('crouch').click();}});addEventListener('keyup',e=>keys.delete(e.code));
const stick=$('stick'),nub=$('nub');function stickMove(e){const r=stick.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;let dx=(e.clientX-cx)/(r.width*.36),dy=(e.clientY-cy)/(r.height*.36);const l=Math.hypot(dx,dy);if(l>1){dx/=l;dy/=l;}const magnitude=Math.hypot(dx,dy);if(magnitude<.10){dx=dy=0;}else{const shaped=Math.pow((magnitude-.10)/.90,1.18);dx=dx/magnitude*shaped;dy=dy/magnitude*shaped;}touch.x=dx;touch.y=dy;nub.style.transform=`translate(${dx*26/state.sensitivity}px,${dy*26/state.sensitivity}px)`;}stick.onpointerdown=e=>{touch.active=true;stick.setPointerCapture(e.pointerId);stickMove(e);};stick.onpointermove=e=>{if(touch.active)stickMove(e);};stick.onpointerup=stick.onpointercancel=()=>{touch.active=false;touch.x=touch.y=0;nub.style.transform='';};
// The single-player world is client-simulated; the room handshake provides availability and a stable game entry.
const roomName=new URLSearchParams(location.search).get('room')||'neon-district';const proto=location.protocol==='https:'?'wss:':'ws:';let ws;function connect(){try{ws=new WebSocket(`${proto}//${location.host}/ws/${encodeURIComponent(roomName)}`);ws.onopen=()=>{let id=localStorage.getItem('uw3d-player');if(!id){id='kuze-'+Math.random().toString(36).slice(2,10);localStorage.setItem('uw3d-player',id);}ws.send(JSON.stringify({type:'join',playerId:id}));gameReady=true;$('hint').textContent='WASD / ARROWS · E INTERACT · C CAMERA';};ws.onclose=()=>{gameReady=true;};ws.onerror=()=>{gameReady=true;};}catch{gameReady=true;}}connect();
setCam(state.cam);$('cash').textContent=state.cash.toLocaleString('en-US');$('camMode').value=String(state.cam);$('time').value=state.time;$('quality').value=state.quality;$('sensitivity').value=String(state.sensitivity);$('missionTitle').textContent=state.mission===0?'Find the City Shop':state.mission===1?'Reach the City Center':'City Explorer';$('missionText').textContent=state.mission===2?'All current missions complete. Explore the city.':'Progress restored · Continue exploring';addEventListener('beforeunload',saveGame);
