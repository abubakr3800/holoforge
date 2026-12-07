// @ts-nocheck
/**
 * The Aura Mall scene of the lighting lab (index.html, "مختبر إضاءة واجهة أورا مول"): the building with its stone panels, glass,
 * frames, Corten columns and entrance, shop fronts with signs, street, cars, grass, palms and trees.
 *
 * This is the lab's own scene code, moved here nearly as it was (same dimensions, same seeded randomness, so it looks the same).
 * Changes: it runs on current three.js (colour space instead of encoding), it takes the project file instead of the lab's globals,
 * and the sky, the fixtures and the UI of the lab are left out (HoloForge draws the sky and the lights itself).
 * `raw` is the lab project file: `dim` sets the building sizes, `mat` the materials and `led` the LED strip.
 * Not type-checked on purpose: it is the lab's code, kept close to the original so the two can be compared.
 */
import * as THREE from 'three';

export function buildAuraWorld(raw: Record<string, unknown>): THREE.Group {
const S = new THREE.Group();
S.name = 'aura-world';
let seed=11;const rn=()=>{seed=seed*16807%2147483647;return(seed-1)/2147483646};
const cvs=(w,h,f)=>{const c=document.createElement('canvas');c.width=w;c.height=h;f(c.getContext('2d'),w,h);return c};
const tx=c=>{const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;return t};
const M={},ML={stone:'حجر الواجهة (بلاطات)',glass:'الزجاج',frame:'الإطارات والمولنات',corten:'كورتن / أعمدة',ground:'الأسفلت المبلول',sign:'لوحات المحلات',acr:'حروف الأكريليك المضيئة',shop:'خلفية المحلات',ceil:'أسقف الداخل',intl:'كشافات الداخل الخطية',mez:'ميزانين',led:'LED Strip'};
const mk=(k,c,r,m,e,ei)=>M[k]=new THREE.MeshStandardMaterial({color:c,roughness:r,metalness:m,emissive:e||0,emissiveIntensity:ei||0});
const stoneC=cvs(512,512,(g,w,h)=>{g.fillStyle='#a5a39e';g.fillRect(0,0,w,h);for(let i=0;i<60;i++){const x=rn()*w,y=rn()*h,rd=40+rn()*90,q=g.createRadialGradient(x,y,0,x,y,rd),l=rn()<.5?'255,255,255':'120,116,110';q.addColorStop(0,'rgba('+l+','+(.03+rn()*.03)+')');q.addColorStop(1,'rgba('+l+',0)');g.fillStyle=q;g.fillRect(x-rd,y-rd,rd*2,rd*2)}
g.strokeStyle='#6f6d69';g.lineWidth=2;let y=0;while(y<h){const rh=[64,128,96][rn()*3|0];let x=0;while(x<w){const rw=[85,128,170][rn()*3|0];g.fillStyle='rgba(255,255,255,'+rn()*.08+')';g.fillRect(x,y,rw,rh);g.strokeRect(x,y,rw,rh);x+=rw}y+=rh}});
const shelfC=cvs(256,128,(g,w,h)=>{g.fillStyle='#2b2620';g.fillRect(0,0,w,h);for(let r=0;r<6;r++){g.fillStyle='#ffe0a8';g.fillRect(0,r*21+14,w,3);for(let i=0;i<20;i++){g.fillStyle='rgba(255,230,190,'+(.3+rn()*.5)+')';g.fillRect(i*13+rn()*3,r*21+2+rn()*6,5,11)}}});
mk('stone',0xffffff,.85,0);M.stone.map=tx(stoneC);M.stone.bumpMap=new THREE.CanvasTexture(stoneC);M.stone.bumpScale=1.5;[M.stone.map,M.stone.bumpMap].forEach(t=>t.wrapS=t.wrapT=THREE.RepeatWrapping);
mk('glass',0x0a0f14,.04,.9);Object.assign(M.glass,{transparent:true,opacity:.28,depthWrite:false,envMapIntensity:1});
mk('frame',0x131416,.4,.75);mk('corten',0x5a2f1e,.65,.45);
const asC=cvs(512,512,(g,w,h)=>{g.fillStyle='#1b1c1f';g.fillRect(0,0,w,h);for(let i=0;i<16000;i++){const v=18+rn()*50|0;g.fillStyle='rgba('+v+','+v+','+(v+4)+','+(.25+rn()*.5)+')';g.fillRect(rn()*w,rn()*h,1+rn()*2,1+rn()*2)}for(let i=0;i<30;i++){g.strokeStyle='rgba(6,6,8,.55)';g.lineWidth=1+rn()*2;g.beginPath();let x=rn()*w,y=rn()*h;g.moveTo(x,y);for(let j=0;j<7;j++){x+=rn()*40-20;y+=rn()*40-20;g.lineTo(x,y)}g.stroke()}});
const rgC=cvs(256,256,(g,w,h)=>{g.fillStyle='rgb(0,175,0)';g.fillRect(0,0,w,h);for(let i=0;i<26;i++){const x=rn()*w,y=rn()*h,rd=14+rn()*40,q=g.createRadialGradient(x,y,0,x,y,rd);q.addColorStop(0,'rgba(0,25,0,.95)');q.addColorStop(.6,'rgba(0,60,0,.5)');q.addColorStop(1,'rgba(0,175,0,0)');g.fillStyle=q;g.fillRect(x-rd,y-rd,rd*2,rd*2)}});
mk('ground',0xffffff,1,.15);M.ground.map=tx(asC);M.ground.bumpMap=new THREE.CanvasTexture(asC);M.ground.bumpScale=.8;M.ground.roughnessMap=new THREE.CanvasTexture(rgC);[M.ground.map,M.ground.bumpMap].forEach(t=>{t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(70,70)});M.ground.roughnessMap.wrapS=M.ground.roughnessMap.wrapT=THREE.RepeatWrapping;M.ground.roughnessMap.repeat.set(14,14);M.ground.envMapIntensity=.9;
mk('sign',0x9a9a9a,.5,.2,0xffe2b0,.9);mk('acr',0,.1,0,0xffe2b0,1.4);
mk('shop',0x2a2a28,.5,0,0xffd9a8,.75);M.shop.map=M.shop.emissiveMap=tx(shelfC);
mk('ceil',0xe8e4de,.8,0,0xffe6c4,.8);mk('intl',0xffffff,.5,0,0xfff4e0,2);mk('mez',0xcfcac2,.6,0,0xffe0b0,.15);mk('led',0,1,0,0xffc880,3);
mk('side',0x2b2c2f,.5,.1);mk('plant',0x2f4a30,1,0);mk('line',0xdddddd,.6,0);
const G=new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(cvs(4,64,(g,w,h)=>{const q=g.createLinearGradient(0,h,0,0);q.addColorStop(0,'rgba(255,255,255,.95)');q.addColorStop(.25,'rgba(255,255,255,.35)');q.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=q;g.fillRect(0,0,w,h)})),color:0xffc880,transparent:true,blending:THREE.AdditiveBlending,depthWrite:false});
const SIGNS=[],ACRS=[];
const W=44,D=26,r=3.5,KK=40.5/4400;let GH=5.2,HU=6.97,H=12.17;
const P={gh:5.2,hu:6.97,stT:.3,tile:3,stW:.97,glT:.08,colW:.3,colD:.4,mulW:.06,hdrH:.9,parH:.9,cW:.7,cD:.9,pW:6,pD:2.4,pT:1.1,pH:.1,sgH:.75,sgY:3,acS:1,acY:4.2,ledH:.06,glH:1.9,shD:5.8,mzY:3,mzD:6.5,inL:2.8};
if(raw.dim&&typeof raw.dim==='object')for(const k in P){const v=(raw.dim as any)[k];if(typeof v==='number'&&Number.isFinite(v))(P as any)[k]=v}
const DIM={stone:[['سُمك اللوح (م)','stT',.1,.8,.01],['حجم البلاطة (م)','tile',1,6,.1],['عرض اللوح (نسبة)','stW',.7,1.1,.01]],glass:[['سُمك الزجاج','glT',.02,.4,.01]],
frame:[['عرض العمود الإنشائي','colW',.1,.9,.01],['عمق العمود','colD',.2,1.2,.01],['عرض القواطع الرفيعة','mulW',.02,.25,.01],['ارتفاع بيم الدور الأرضي','hdrH',.3,1.8,.01],['ارتفاع الباراپيت','parH',.3,1.8,.01]],
corten:[['عرض عمود الكورتن','cW',.3,1.4,.01],['عمق عمود الكورتن','cD',.3,1.6,.01],['عرض فتحة المدخل','pW',3,10,.1],['عمق المدخل (بروز)','pD',1,4,.1],['سُمك جدران المدخل','pT',.4,2,.05],['ارتفاع المدخل فوق الدور الأرضي','pH',-1,3,.05]],
sign:[['ارتفاع اللوحة','sgH',.3,1.5,.01],['ارتفاع التركيب','sgY',1.5,4.5,.05]],acr:[['حجم الحروف','acS',.4,2.2,.05],['ارتفاع الحروف','acY',2.5,5,.05]],
shop:[['عمق المحل','shD',3,9,.1]],mez:[['ارتفاع الميزانين','mzY',2.2,4.2,.05],['عمق الميزانين','mzD',3,10,.1]],intl:[['طول الكشاف الداخلي','inL',1,5,.1]],led:[['سُمك الشريط','ledH',.02,.25,.01],['ارتفاع التوهج','glH',.4,3.5,.05]]};
const BLD=new THREE.Group();S.add(BLD);let CUR=S;const mx=new THREE.Matrix4();
const B=(w,h,d,m,x,y,z,g)=>{const o=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),M[m]);o.position.set(x,y,z);(g||CUR).add(o);return o};
function stoneBox(w,h,d){const g=new THREE.BoxGeometry(w,h,d),u=g.attributes.uv,t=P.tile;for(let i=0;i<u.count;i++)u.setXY(i,u.getX(i)*w/t,u.getY(i)*h/t);return g}
function signM(t){const m=new THREE.MeshStandardMaterial({emissive:0xffe2b0,roughness:.5,metalness:.2,map:tx(cvs(512,64,(g,w,h)=>{g.fillStyle='#8d9091';g.fillRect(0,0,w,h);g.fillStyle='#f6e7c8';g.font='600 34px sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText(t,w/2,h/2+2)})),emissiveMap:tx(cvs(512,64,(g,w,h)=>{g.fillStyle='#000';g.fillRect(0,0,w,h);g.fillStyle='#fff';g.font='600 34px sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText(t,w/2,h/2+2)}))});SIGNS.push(m);return m}
function acrM(t){const T=new THREE.CanvasTexture(cvs(512,128,(g,w,h)=>{g.fillStyle='#000';g.fillRect(0,0,w,h);g.fillStyle='#fff';g.font='700 78px sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText(t,w/2,h/2+4)}));const m=new THREE.MeshStandardMaterial({color:0,emissive:0xffe2b0,emissiveMap:T,alphaMap:T,transparent:true,depthWrite:false});ACRS.push(m);return m}
// ألواح الواجهة الأمامية مقاسة من صورة الـ elevation (x0,x1,y0,y1 بالبكسل)
const FPR=[[54,112,40,485],[260,421,40,334],[536,603,40,334],[659,807,40,485],[967,1030,43,485],[240,386,352,795],[489,545,350,795],[160,224,503,795],[619,691,503,795],[874,1004,503,795],
[1223,1301,42,331],[1399,1552,42,331],[1679,1742,42,481],[1832,1977,42,481],[2128,2202,42,331],[1135,1283,347,798],[1436,1495,350,798],[1623,1745,503,792],[1884,1944,507,792],[2012,2156,350,798],
[2295,2449,42,331],[2554,2701,42,480],[2836,2900,42,480],[3039,3196,42,326],[3349,3427,40,326],[2342,2401,350,792],[2494,2553,507,792],[2836,2960,505,792],[2975,3030,350,792],[3200,3347,350,792],
[3450,3590,40,482],[3800,3865,40,482],[3925,3997,40,326],[4005,4148,348,786],[3670,3796,500,786],[3510,3572,500,786],[4250,4297,45,480],[4333,4442,45,480],[4262,4399,500,786]];
const FCX=[45,232,427,610,811,1085,1614,2010,2488,2965,3438,3920,4230];
const YB={b1:[4.26,6.97],b12:[2.87,6.97],b23:[.02,4.1],b3:[.02,2.7]};
const LB=[[[.1,.6,'b12']],[[.3,.9,'b12'],[.2,.9,'b3']],[[.1,.8,'b23']],[[.15,.75,'b12'],[.25,.85,'b3']],[[.7,1,'b12'],[.1,.45,'b23'],[.7,.95,'b3']],[[.5,.95,'b12'],[.15,.3,'b12'],[.3,.7,'b3'],[.8,.95,'b3']],[[.1,.5,'b12'],[.55,.9,'b23']]];
function bayPl(w,sv){const n=Math.round(w/3.2),bw=w/n,pl=[],cl=[];for(let i=0;i<=n;i++)cl.push(-w/2+i*bw);for(let i=0;i<n;i++)LB[i%7].forEach(q=>{const b=YB[q[2]];pl.push({x:-w/2+i*bw+(q[0]+q[1])/2*bw,w:(q[1]-q[0])*bw,y0:b[0]*sv,y1:b[1]*sv})});return{pl,cl}}
function face(w,sh,cx,pl,cl,sv){const g=new THREE.Group();
B(w,HU,P.glT,'glass',0,GH+HU/2,0,g);B(w,GH-P.hdrH,P.glT,'glass',0,(GH-P.hdrH)/2,0,g);
B(w+.2,P.parH,.7,'frame',0,GH+HU+P.parH/2-.25,.15,g);B(w+.2,.5,.5,'frame',0,GH+.1,.15,g);[2.78,4.18].forEach(y=>B(w+.1,.14,.3,'frame',0,GH+y*sv,.12,g));B(w+.2,P.hdrH,.7,'frame',0,GH-P.hdrH/2,.2,g);
cl.forEach(x=>B(P.colW,HU,P.colD,'frame',x,GH+HU/2,P.colD/2-.04,g));
for(let i=0;i<cl.length-1;i++){const a=cl[i],b=cl[i+1],n=Math.max(1,Math.round((b-a)/1.7));for(let j=1;j<n;j++)B(P.mulW,HU,.2,'frame',a+(b-a)*j/n,GH+HU/2,.1,g)}
pl.forEach(p=>{const h=p.y1-p.y0,y=GH+(p.y0+p.y1)/2,gh=Math.min(P.glH,h*.55),zf=.22+P.stT;const s=new THREE.Mesh(stoneBox(p.w,h,P.stT),M.stone);s.position.set(p.x,y,.22+P.stT/2);g.add(s);
B(p.w*.96,P.ledH,.08,'led',p.x,GH+p.y0+P.ledH,zf+.04,g);const gl=new THREE.Mesh(new THREE.PlaneGeometry(p.w*.96,gh),G);gl.position.set(p.x,GH+p.y0+P.ledH+gh/2,zf+.005);g.add(gl)});
sh.forEach(s=>{const x=s.x-cx,cz=P.cD/2-.05;B(P.cW,GH,P.cD,'corten',x-s.w/2,GH/2,cz,g);B(P.cW,GH,P.cD,'corten',x+s.w/2,GH/2,cz,g);B(s.w,.1,.2,'frame',x,GH-1.5,.1,g);B(.1,GH-1,.12,'frame',x,(GH-1)/2,.05,g);
const bk=new THREE.Mesh(new THREE.PlaneGeometry(s.w,GH-1),M.shop);bk.position.set(x,(GH-1)/2+.3,-P.shD);g.add(bk);
if(s.name){const o=new THREE.Mesh(new THREE.BoxGeometry(s.w*.9,P.sgH,.1),signM(s.name));o.position.set(x,P.sgY,.62);g.add(o)}
if(s.acr){const big=(s.big?1.5:1)*P.acS,o=new THREE.Mesh(new THREE.PlaneGeometry(3.4*big,.85*big),acrM(s.acr));o.position.set(x,P.acY,-.35);g.add(o)}});
return g}
const sp=(w,nm)=>nm.map((n,i)=>({x:-w/2+(i+.5)*w/nm.length,w:w/nm.length,name:n}));
const FS={front:[{x:-16.08,w:4.83,name:'Mocha Muse',acr:'Co.'},{x:-11.25,w:4.83,name:'Brews',acr:'La Belle'},{x:-6.42,w:4.83,name:'Biscotti'},{x:0,w:8,acr:'Grill',big:1},{x:7,w:6,name:'Sip',acr:'Chow'},{x:13,w:6,name:'Comfort Corner',acr:'Nourish'},{x:19,w:6}],
right:sp(D,['Bloom','Juice Lab','Deli','Pulse']),back:[{x:0,w:W}],left:sp(D-r,['Doughy Delights','Savor','Gelato','Brew Bar'])};
const FD={front:{p:[r/2,0,D/2],ry:0,w:W-r,n:[0,0,1],t:[1,0,0]},right:{p:[W/2,0,0],ry:Math.PI/2,w:D,n:[1,0,0],t:[0,0,-1]},back:{p:[0,0,-D/2],ry:Math.PI,w:W,n:[0,0,-1],t:[-1,0,0]},left:{p:[-W/2,0,-r/2],ry:-Math.PI/2,w:D-r,n:[-1,0,0],t:[0,0,1]}};
const PNL={};
function shadowFix(){BLD.traverse(o=>{if(o.isMesh&&o.material&&!o.material.transparent&&o.material!==G&&o.material!==M.glass){o.castShadow=true;o.receiveShadow=true}})}
function buildBuilding(){
BLD.traverse(o=>{if(o.geometry)o.geometry.dispose()});while(BLD.children.length)BLD.remove(BLD.children[0]);SIGNS.length=0;ACRS.length=0;
CUR=BLD;GH=P.gh;HU=P.hu;H=GH+HU;const sv=HU/6.97;
const FP=FPR.map(a=>({x:((a[0]+a[1])/2-2240)*KK,w:(a[1]-a[0])*KK*P.stW,y0:(797-a[3])/108.6*sv,y1:(797-a[2])/108.6*sv})),FC=FCX.map(x=>(x-2240)*KK);
for(const k in FD){const f=FD[k],cx=k=='front'?r/2:0,q=k=='front'?{pl:FP,cl:FC}:bayPl(f.w,sv),g=face(f.w,FS[k],cx,q.pl,q.cl,sv);g.position.set(...f.p);g.rotation.y=f.ry;BLD.add(g);PNL[k]=q.pl}
const cg=new THREE.Group();cg.position.set(-W/2+r,0,D/2-r);BLD.add(cg);
const cy=(rd,h,m,y,oe)=>{const o=new THREE.Mesh(new THREE.CylinderGeometry(rd,rd,h,24,1,!!oe,-Math.PI/2,Math.PI/2),M[m]);o.position.y=y;cg.add(o);return o};
cy(r,HU,'glass',GH+HU/2,1);cy(r,GH-P.hdrH,'glass',(GH-P.hdrH)/2,1);cy(r+.3,P.parH,'frame',GH+HU+P.parH/2-.25);cy(r+.3,.5,'frame',GH+.1);cy(r+.3,P.hdrH,'frame',GH-P.hdrH/2);[1.4,2.78,4.18].forEach(y=>cy(r+.06,.14,'frame',GH+y*sv,1));
for(let a=0;a<=6;a++){const t=-Math.PI/2+a*Math.PI/12,o=B(P.colW*.55,HU,.32,'frame',r*Math.sin(t),GH+HU/2,r*Math.cos(t),cg);o.rotation.y=t;if(a%3==0){const c=B(P.cW,GH,P.cD,'corten',(r+.1)*Math.sin(t),GH/2,(r+.1)*Math.cos(t),cg);c.rotation.y=t}}
// مدخل الكورتن: بارتفاع الدور الأرضي بس
const pz=D/2+P.pD/2-.2,ph=GH+P.pH,px=P.pW/2+P.pT/2;B(P.pT,ph,P.pD,'corten',-px,ph/2,pz);B(P.pT,ph,P.pD,'corten',px,ph/2,pz);B(P.pW+2*P.pT,1.2,P.pD,'corten',0,ph-.6,pz);
const slab=(m,t,y0,ins)=>{const rr=r-ins,cx=-W/2+r,cz=D/2-r,pts=[[-W/2+ins,-D/2+ins],[W/2-ins,-D/2+ins],[W/2-ins,D/2-ins],[cx,D/2-ins]];for(let a=0;a<=12;a++){const q=Math.PI/2+a*Math.PI/24;pts.push([cx+rr*Math.cos(q),cz+rr*Math.sin(q)])}const g=new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(v=>new THREE.Vector2(v[0],-v[1]))),{depth:t,bevelEnabled:false});g.rotateX(-Math.PI/2);const o=new THREE.Mesh(g,M[m]);o.position.y=y0;BLD.add(o)};
const lv=[GH,GH+2.8*sv,H];lv.forEach(y=>slab('ceil',.2,y-.2,.4));B(W-3,.2,P.mzD,'mez',0,P.mzY,D/2-.4-P.mzD/2);B(W-3,.8,.1,'frame',0,P.mzY+.4,D/2-.4);slab('frame',.3,H+.1,0);
const rows=[];for(const z of[D/2-3.5,D/2-7.5,-D/2+3.5,-D/2+7.5])for(let x=-W/2+3;x<W/2-2;x+=4.4)rows.push([x,z,0]);for(const x of[W/2-3.5,W/2-7.5,-W/2+3.5,-W/2+7.5])for(let z=-D/2+3;z<D/2-2;z+=4.4)rows.push([x,z,1]);
const IM=new THREE.InstancedMesh(new THREE.BoxGeometry(1,.05,1),M.intl,rows.length*lv.length);let ci=0;lv.forEach(y=>rows.forEach(q=>{mx.makeScale(q[2]?.12:P.inL,1,q[2]?P.inL:.12);mx.setPosition(q[0],y-.25,q[1]);IM.setMatrixAt(ci++,mx)}));BLD.add(IM);CUR=S;shadowFix()}

buildBuilding();
// street
const gr=new THREE.Mesh(new THREE.PlaneGeometry(400,400),M.ground);gr.rotation.x=-Math.PI/2;S.add(gr);
B(W+16,.12,5,'side',0,.06,D/2+2.5);B(5,.12,D+4,'side',-W/2-2.5,.06,0);
mk('bed',0x1d1a16,1,0);mk('gab',0x5d5a55,1,0);B(W+16,.14,2.6,'bed',0,.07,D/2+6.3);B(W+16,.45,.5,'gab',0,.22,D/2+5.2);B(5,.45,.5,'gab',-W/2-5,.22,0).rotation.y=Math.PI/2;B(W+16,.18,.25,'side',0,.09,D/2+7.7);
for(let x=-70;x<70;x+=9)B(4,.02,.18,'line',x,.02,D/2+19);B(140,.02,.16,'line',0,.02,D/2+9.2);B(140,.02,.16,'line',0,.02,D/2+29);
function car(x,z,c,fl){const g=new THREE.Group(),bm=new THREE.MeshStandardMaterial({color:c,roughness:.22,metalness:.85}),bk=new THREE.MeshStandardMaterial({color:0x08080a,roughness:.7});
const a=new THREE.Mesh(new THREE.BoxGeometry(4.5,.6,1.95),bm);a.position.y=.62;const b=new THREE.Mesh(new THREE.BoxGeometry(2.1,.48,1.7),M.glass);b.position.set(-.2,1.15,0);g.add(a,b);
[[-1.4,.78],[1.4,.78],[-1.4,-.78],[1.4,-.78]].forEach(q=>{const w=new THREE.Mesh(new THREE.CylinderGeometry(.36,.36,.28,14),bk);w.rotation.x=Math.PI/2;w.position.set(q[0],.36,q[1]);g.add(w)});
const tl=new THREE.MeshBasicMaterial({color:0xff1a1a}),hl=new THREE.MeshBasicMaterial({color:0xfff2d6});[.7,-.7].forEach(zz=>{const t=new THREE.Mesh(new THREE.BoxGeometry(.06,.1,.4),tl);t.position.set(-2.25,.75,zz);const h=new THREE.Mesh(new THREE.BoxGeometry(.06,.1,.4),hl);h.position.set(2.25,.7,zz);g.add(t,h)});
g.position.set(x,0,z);if(fl)g.rotation.y=Math.PI;S.add(g)}
car(-4,D/2+12,0xd9501f);car(24,D/2+14.5,0xe9e9ec,0);
// نباتات الزينة (حشائش)
const BL=new THREE.InstancedMesh(new THREE.ConeGeometry(.035,1,3),new THREE.MeshStandardMaterial({color:0xffffff,roughness:.9}),9*70),qq=new THREE.Quaternion(),ee=new THREE.Euler(),vv=new THREE.Vector3(),sc=new THREE.Vector3(),cc=new THREE.Color();let bi=0;
for(let c=0;c<9;c++){const cx=-W/2+2+c*5.4,cz=D/2+6;for(let j=0;j<70;j++){const a=rn()*6.28,d=Math.pow(rn(),.6)*1.1,hh=.5+rn()*.6;ee.set((rn()-.5)*.9,rn()*6,(rn()-.5)*.9);qq.setFromEuler(ee);vv.set(cx+Math.cos(a)*d,hh/2,cz+Math.sin(a)*d*.6);sc.set(1,hh,1);mx.compose(vv,qq,sc);BL.setMatrixAt(bi,mx);BL.setColorAt(bi++,cc.setHSL(.24+rn()*.08,.45,.14+rn()*.14))}}S.add(BL);S.children.forEach(o=>{if(o.isMesh&&[M.ground,M.side,M.bed,M.gab,M.line].includes(o.material))o.receiveShadow=true});gr.receiveShadow=true;
// نخيل
const frC=cvs(256,512,(g,w,h)=>{g.strokeStyle='#355f27';g.lineWidth=5;g.beginPath();g.moveTo(w/2,h);g.lineTo(w/2,0);g.stroke();for(let y=6;y<h;y+=5){const t=1-y/h,len=(w/2-3)*Math.max(.12,Math.sin(Math.PI*Math.pow(t,.55))*(1-.25*t));g.lineWidth=3;for(const s of[-1,1]){g.strokeStyle='hsl('+(95+rn()*25)+',45%,'+(22+rn()*14)+'%)';g.beginPath();g.moveTo(w/2,y);g.lineTo(w/2+s*len,y-len*.55);g.stroke()}}});
const frM=new THREE.MeshStandardMaterial({map:tx(frC),alphaTest:.4,side:THREE.DoubleSide,roughness:.8,color:0xffffff});
const frG=[1.1,.8,.55,.3,.1,-.1].map(e=>{const L=4.4,g=new THREE.PlaneGeometry(1,L,4,12),p=g.attributes.position;for(let i=0;i<p.count;i++){const t=(p.getY(i)+L/2)/L;p.setXYZ(i,p.getX(i)*3.2,L*t*Math.sin(e)-.9*t*t*L*.6,L*t*Math.cos(e))}g.computeVertexNormals();return g});
const trM=new THREE.MeshStandardMaterial({color:0x6a5440,roughness:1});
function palm(x,z,h){const g=new THREE.Group();g.position.set(x,0,z);const lean=(rn()-.5)*.15;const tr=new THREE.Mesh(new THREE.CylinderGeometry(.2,.32,h,8,6),trM);tr.position.y=h/2;g.add(tr);tr.rotation.z=lean;
const top=new THREE.Group();top.position.set(-Math.sin(lean)*h/2*0+(-lean*h/2),h,0);g.add(top);
for(let i=0;i<20;i++){const f=new THREE.Mesh(frG[i<5?0:i<10?1:i<14?2:i<17?3:i<19?4:5],frM);f.rotation.y=i*2.4+rn()*.4;f.scale.setScalar(.8+rn()*.4);top.add(f)}S.add(g)}
function tree(x,z,s){const g=new THREE.Group();g.position.set(x,0,z);const tr=new THREE.Mesh(new THREE.CylinderGeometry(.25*s,.4*s,4*s,8),trM);tr.position.y=2*s;g.add(tr);
const n=40,IC=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,1),new THREE.MeshStandardMaterial({color:0xffffff,roughness:1}),n);for(let i=0;i<n;i++){const a=rn()*6.28,d=Math.pow(rn(),.5)*3.2*s,rr=(1.1+rn()*1.1)*s;vv.set(Math.cos(a)*d,(4.2+rn()*3.2)*s,Math.sin(a)*d);sc.set(rr,rr*.8,rr);qq.identity();mx.compose(vv,qq,sc);IC.setMatrixAt(i,mx);IC.setColorAt(i,cc.setHSL(.25+rn()*.07,.4,.1+rn()*.11))}g.add(IC);S.add(g)}
[[-W/2-8,D/2-2,9],[-W/2-11,D/2-8,11],[-W/2-7,-2,10],[-W/2-13,-6,8.5],[-W/2-10,D/2+1,7]].forEach(a=>palm(...a));
[[-W/2-18,D/2-4,1.1],[W/2+11,D/2-5,1],[W/2+16,3,1.2],[W/2+9,-10,.9]].forEach(a=>tree(...a));



// Materials and LED strip from the project file (what the lab's load() does).
{
  const mats = (raw.mat && typeof raw.mat === 'object' ? raw.mat : {}) as Record<string, any>;
  for (const k in mats) {
    const m = (M as any)[k], v = mats[k];
    if (!m || !v || typeof v !== 'object') continue;
    if (typeof v.c === 'string') m.color.set(v.c);
    if (typeof v.r === 'number') m.roughness = v.r;
    if (typeof v.m === 'number') m.metalness = v.m;
    if (typeof v.e === 'string') m.emissive.set(v.e);
    if (typeof v.ei === 'number') m.emissiveIntensity = v.ei;
  }
  const led = (raw.led && typeof raw.led === 'object' ? raw.led : {}) as Record<string, any>;
  const lc = typeof led.c === 'string' ? led.c : '#ffc880', li = typeof led.i === 'number' ? led.i : 3, lon = led.on === undefined ? true : !!led.on;
  M.led.emissive.set(lc); M.led.emissiveIntensity = li; M.led.visible = lon; G.visible = lon;
  G.color.set(lc).multiplyScalar(Math.min(1.6, li / 3));
}
return S;
}
