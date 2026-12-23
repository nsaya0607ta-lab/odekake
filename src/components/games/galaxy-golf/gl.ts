/**
 * 星と夜空の描画（WebGL2）
 * =============================================================
 * 画像は1枚も使わない。みかんの皮のつぶつぶ・すいかのしま・てまりの糸・うめぼしのしわ・金平糖のつのまで、
 * ぜんぶ1画素ずつ球の上の位置から計算して描く（だから、どれだけ拡大しても、回しても、ぼやけない）。
 * ・夜空のもや（天の川）は重いので、はじめに1回だけテクスチャに描いておく
 * ・方眼は「重力のへこみ」。星の重さのぶんだけ、線が引きよせられる（うめぼしは押しひろげる）
 * WebGL2 が使えない端末では create が null を返し、scene.ts がかんたんな絵で描く。
 */
import { BODIES, FIELD, WARP_R, type BodyKind } from "@/lib/games/galaxy-golf/config";
import type { Course } from "@/lib/games/galaxy-golf/types";

/** 世界の座標 → 画面（CSS の px）：X = ox + x * s */
export type Camera = { s: number; ox: number; oy: number };

const NOISE = `
float hash(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float hash2(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float noise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
 return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*noise(p);p=p*2.03+7.1;a*=.5;}return s;}
`;

const QUAD_VS = `#version 300 es
in vec2 a;out vec2 v;void main(){v=a;gl_Position=vec4(a,0.,1.);}`;

/** 天の川のもや（1回だけ） */
const NEBULA_FS = `#version 300 es
precision highp float;in vec2 v;out vec4 o;uniform vec3 uTop,uMid,uLow,uAccent;uniform float uSeed;uniform float uAspect;
${NOISE}
void main(){
 vec2 p=v*vec2(1.,uAspect);float h=v.y*.5+.5;
 vec3 c=h>.45?mix(uMid,uTop,smoothstep(.45,1.,h)):mix(uLow,uMid,smoothstep(-.12,.45,h));
 vec3 q=vec3(p*1.7+uSeed,uSeed*.7);
 vec2 w=vec2(fbm(q),fbm(q+4.7))-.5;
 float band=exp(-pow(abs(dot(p,normalize(vec2(.62,.78)))+w.x*.9+.12)*1.7,2.));
 float m=fbm(vec3(p*3.2+w*2.4,uSeed+2.));
 float dust=smoothstep(.42,.72,fbm(vec3(p*5.4-w*3.,uSeed+9.)));
 c+=band*m*mix(uAccent,vec3(.72,.78,1.),.55)*.42;
 c+=uAccent*.07*smoothstep(.45,.85,fbm(vec3(p*1.4-3.,uSeed+5.)));
 c*=1.-band*dust*.2;
 float g=hash2(gl_FragCoord.xy)*.012;
 o=vec4(c+g,1.);
}`;

/** 夜空：もや＋またたく星＋重力の方眼 */
const SKY_FS = `#version 300 es
precision highp float;in vec2 v;out vec4 o;
uniform sampler2D uTex;uniform vec2 uRes;uniform vec3 uCam;uniform float uTime,uDpr;uniform vec4 uBody[12];uniform int uCount;uniform vec3 uAccent;uniform vec2 uField;
${NOISE}
void main(){
 vec2 px=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y)/uDpr;
 vec2 w=(px-uCam.yz)/uCam.x;
 vec2 g=w;float heat=0.;vec2 lens=vec2(0.);
 for(int i=0;i<uCount;i++){
  vec4 b=uBody[i];vec2 d=w-b.xy;float r=max(length(d),b.z*.85);
  // 重さは √ で効かせて、軽い星のへこみも見えるように
  float k=b.w/(r+18.);g+=d/r*k;heat+=abs(k);
  if(b.z<12.&&b.w>0.)lens+=d/r*exp(-r/26.)*26.;
 }
 vec2 uv=(px+lens*uCam.x)/(uRes/uDpr);
 vec3 c=texture(uTex,vec2(uv.x,1.-uv.y)).rgb;
 // 星
 for(int l=0;l<2;l++){
  float cell=l==0?26.:58.;vec2 q=(px+lens*uCam.x)/cell+float(l)*17.3;vec2 id=floor(q);vec2 f=fract(q)-.5;
  float h=hash2(id+float(l)*31.);
  if(h>(l==0?.62:.7)){vec2 o2=vec2(hash2(id+3.1),hash2(id+7.7))*.7-.35;float d=length(f-o2)*cell;
   float tw=.62+.38*sin(uTime*(1.+h*2.4)+h*40.);float rad=l==0?.55+h*.35:.9+h*.7;
   float s=smoothstep(rad+.55,rad-.35,d)*tw;c+=s*mix(vec3(1.,.93,.8),vec3(.76,.88,1.),hash2(id+1.))*(l==0?.5:.95);
   if(l==1){vec2 e=abs(f-o2)*cell;c+=tw*.35*exp(-min(e.x,e.y)*2.6)*exp(-max(e.x,e.y)*.62)*vec3(.9,.95,1.);}}
 }
 // 方眼
 vec2 cg=g/28.;vec2 fw=fwidth(cg);vec2 ln=abs(fract(cg-.5)-.5)/max(fw,1e-4);float line=1.-min(min(ln.x,ln.y),1.);
 float dense=clamp(max(fw.x,fw.y)*3.2,0.,1.);
 vec2 edge=smoothstep(vec2(-64.),vec2(46.),w)*smoothstep(uField+64.,uField-46.,w);
 float vis=edge.x*edge.y*(1.-dense*.6);
 c+=line*vis*mix(vec3(.55,.66,.95),uAccent,clamp(heat*.03,0.,.7))*(.1+clamp(heat*.008,0.,.16));
 o=vec4(c,1.);
}`;

const BODY_VS = `#version 300 es
in vec2 a;out vec2 v;uniform vec4 uBox;uniform float uPad;
void main(){v=vec2(a.x,a.y)*uPad;gl_Position=vec4(uBox.xy+a*uBox.zw,0.,1.);}`;

/** 0 みかん 1 すいか 2 だいふく 3 てまり 4 だんご 5 うめぼし 6 くろまめ 7 いぬの星 8 ちくわ 9 わたあめ 10 金平糖 */
const BODY_FS = `#version 300 es
precision highp float;in vec2 v;out vec4 o;
uniform int uKind;uniform float uTime,uSeed,uPx,uGlow;uniform vec3 uTint;uniform vec3 uSun;
${NOISE}
mat3 ry(float a){float c=cos(a),s=sin(a);return mat3(c,0,-s,0,1,0,s,0,c);}
mat3 rx(float a){float c=cos(a),s=sin(a);return mat3(1,0,0,0,c,s,0,-s,c);}
mat3 rz(float a){float c=cos(a),s=sin(a);return mat3(c,s,0,-s,c,0,0,0,1);}
float heightAt(vec3 q){
 if(uKind==0){float d=noise(q*21.+uSeed);float e=noise(q*44.);return -smoothstep(.62,.86,d)*.55-e*.16;}
 if(uKind==5){float w=abs(noise(q*vec3(2.5,1.1,2.5)+uSeed)-.5)*2.;float w2=noise(q*vec3(6.,3.,6.)+uSeed*2.);return sqrt(w+.02)*1.5+w2*.5;}
 if(uKind==7){return noise(q*vec3(17.,17.,17.))*.7+noise(q*38.)*.5;}
 if(uKind==2){return noise(q*3.1+uSeed)*.35+noise(q*30.)*.05;}
 return 0.;
}
vec3 bump(vec3 n,mat3 m,float k){
 vec3 t=normalize(cross(n,abs(n.y)<.9?vec3(0,1,0):vec3(1,0,0)));vec3 b=cross(n,t);float e=.022;
 float h=heightAt(m*n);float hx=heightAt(m*normalize(n+t*e));float hy=heightAt(m*normalize(n+b*e));
 return normalize(n-(t*(hx-h)+b*(hy-h))/e*k);
}
/** てまり：立方体の6つの面のまん中に、菊をかがる */
vec3 temari(vec3 q){
 vec3 a=abs(q);vec3 ax=a.x>a.y&&a.x>a.z?vec3(sign(q.x),0,0):a.y>a.z?vec3(0,sign(q.y),0):vec3(0,0,sign(q.z));
 vec3 u=abs(ax.y)>.5?vec3(1,0,0):vec3(0,1,0);vec3 w=cross(ax,u);
 float th=acos(clamp(dot(q,ax),-1.,1.));float an=atan(dot(q,w),dot(q,u));
 float pet=abs(fract(an/6.2831853*8.)-.5)*2.;
 float d=th+pet*.21;float band=d/.115;float id=floor(band);
 vec3 red=uTint,cream=vec3(1.,.95,.86),gold=vec3(.96,.75,.28),teal=vec3(.12,.52,.58),pink=vec3(1.,.66,.74);
 vec3 c=red;
 if(id<1.)c=gold;else if(id<2.)c=cream;else if(id<3.)c=pink;else if(id<4.)c=cream;else if(id<5.)c=teal;else if(id<6.)c=gold;
 // 糸のすじ
 float th1=.5+.5*sin(d*250.);float th2=.5+.5*sin((q.x+q.y*1.3+q.z*.7)*120.);
 c*=id<6.?.86+.2*th1:.9+.14*th2;
 c*=1.-.34*smoothstep(.32,.5,abs(fract(band)-.5));
 // 地の境目の金の糸（大円）
 float g=min(min(abs(a.x-a.y),abs(a.y-a.z)),abs(a.x-a.z));float mx=max(a.x,max(a.y,a.z));float se=mx-(a.x+a.y+a.z-mx-min(a.x,min(a.y,a.z)));
 c=mix(c,gold*1.05,smoothstep(.045,.02,se)*step(6.,id));
 return c;
}
vec4 over(vec4 a,vec4 b){return vec4(a.rgb*a.a+b.rgb*(1.-a.a),a.a+b.a*(1.-a.a));}
void main(){
 vec2 p=v;float r=length(p);float aa=max(uPx*1.1,.002);
 if(uKind==9){ // わたあめ
  float t=uTime*.08;float an=atan(p.y,p.x);
  vec3 q=vec3(p*2.2,t+uSeed);vec2 w=vec2(fbm(q),fbm(q+5.2))-.5;
  float edge=.98+.16*(noise(vec3(cos(an)*2.4,sin(an)*2.4,uSeed+t*.6))-.5)+w.x*.24;
  float d=smoothstep(edge+.1,edge-.26,r);
  float f=fbm(vec3(p*3.4+w*1.7,uSeed+t));float strand=.5+.5*sin((r*16.+an*2.+w.y*15.+f*7.));
  vec3 c=mix(vec3(1.,.66,.82),vec3(1.,.93,.97),smoothstep(.25,.72,f+(.32*(p.y-p.x)*.7)));
  c=mix(c,vec3(.74,.84,1.),smoothstep(.45,.85,noise(vec3(p*1.7,uSeed+3.)))*.5);
  c+=strand*.07;
  c*=.86+.2*(p.y*.6-p.x*.4);
  o=vec4(c,1.)*d*(.58+.42*f);return;
 }
 if(uKind==8){ // ちくわ（正面から見た輪）
  float ro=1.,ri=.56;float an=atan(p.y,p.x);float mid=(ro+ri)*.5,hw=(ro-ri)*.5;
  float wob=(noise(vec3(cos(an)*2.,sin(an)*2.,uSeed))-.5)*.06;
  float u=(r-mid-wob)/hw;float ring=smoothstep(1.+aa/hw,1.-aa/hw,abs(u));
  vec3 n=normalize(vec3(p/max(r,.001)*u*.95,sqrt(max(0.,1.-u*u*.9))));
  vec3 c=mix(vec3(.98,.9,.74),vec3(.86,.6,.33),smoothstep(-.1,.95,u));
  float burn=smoothstep(.48,.74,noise(vec3(cos(an)*3.1,sin(an)*3.1,uSeed*3.)))*smoothstep(-.25,.8,u);
  c=mix(c,vec3(.47,.24,.1),burn*.8);c*=uTint;c*=.93+.12*noise(vec3(p*24.,1.));
  float df=clamp(dot(n,uSun),0.,1.);c=c*(.5+.62*df)+pow(clamp(dot(reflect(-uSun,n),vec3(0,0,1)),0.,1.),26.)*.32;
  // 穴のうず
  float sw=an*2.+7.*log(max(r,.02))+uTime*3.4;float s=.5+.5*sin(sw);float s2=.5+.5*sin(sw*2.+1.3);
  vec3 hole=mix(vec3(.08,.06,.24),vec3(.5,.72,1.),pow(s,3.)*.7*smoothstep(0.,.55,r))+vec3(.9,.8,1.)*pow(s2,8.)*.35;
  hole=mix(hole,hole.gbr*vec3(.8,1.15,.75),step(uTint.r,.99));
  hole+=vec3(.95,.97,1.)*exp(-r*7.)*.9;float inner=smoothstep(ri+.05,ri-.02,r);
  float glow=exp(-max(r-1.,0.)*5.)*(1.-smoothstep(1.,uPx*0.+1.75,r))*.34;
  vec4 out0=vec4(vec3(.62,.76,1.)*glow,glow*.0);
  out0=vec4(mix(out0.rgb,hole,inner),max(out0.a,inner));out0=vec4(mix(out0.rgb,c,ring),max(out0.a,ring));o=out0;return;
 }
 if(uKind==10){ // 金平糖
  float an=atan(p.y,p.x)+uTime*.5+uSeed;float bumps=.5+.5*cos(an*9.);
  float R=.66+.17*pow(bumps,.8);float rr=r/R;float al=smoothstep(1.+aa/R,1.-aa/R,rr);
  float z=sqrt(max(0.,1.-rr*rr));vec3 n=normalize(vec3(p/R,z));
  // 前むきのつの
  vec3 q=ry(uTime*.5+uSeed)*rx(.5)*n;vec3 k=normalize(q)*4.6;vec3 cell=floor(k+.5);float dd=length(k-cell);
  float kn=smoothstep(.62,.05,dd);n=normalize(n+(n-normalize(cell)*.4)*kn*.25);
  float df=clamp(dot(n,uSun)*.6+.5,0.,1.);
  vec3 c=mix(uTint*.72,mix(uTint,vec3(1.),.45),df)+kn*.12;c+=pow(clamp(dot(reflect(-uSun,n),vec3(0,0,1)),0.,1.),22.)*.8;
  c=mix(c,vec3(1.),pow(1.-z,2.5)*.35);
  float glow=exp(-max(r-.7,0.)*3.6)*(1.-smoothstep(1.2,2.2,r))*(.42+.14*sin(uTime*2.6+uSeed));
  o=vec4(mix(uTint*glow,c,al),al);return;
 }
 if(uKind==6){ // くろまめホール
  float an=atan(p.y,p.x);float cap=1.56;
  float swirl=an*3.+6.5*log(max(r,.3))+uTime*2.6;float arms=pow(.5+.5*sin(swirl+noise(vec3(p*1.6,uTime*.2))*2.4),2.);
  float disc=exp(-pow((r-2.35)/1.05,2.));
  vec3 dc=mix(vec3(.62,.34,.95),vec3(1.,.74,.36),smoothstep(3.6,1.7,r));
  vec3 c=dc*disc*(.18+.85*arms);c+=vec3(1.,.86,.62)*exp(-pow((r-cap)/.12,2.))*.95;
  float dark=smoothstep(cap+.04,cap-.12,r);float veil=max(dark,exp(-pow(max(r-cap,0.)/1.2,2.))*.55);
  c*=1.-dark;
  float bean=smoothstep(1.+aa,1.-aa,r);
  if(bean>0.){float z=sqrt(max(0.,1.-r*r));vec3 n=vec3(p,z);float sp=pow(clamp(dot(reflect(-uSun,n),vec3(0,0,1)),0.,1.),34.);
   vec3 b=vec3(.045,.035,.055)+vec3(.24,.18,.3)*pow(1.-z,3.)+sp*.95;c=mix(c,b,bean);}
  o=vec4(c,clamp(veil,0.,1.));return;
 }
 // ここから球
 float hz=1.;
 float z=sqrt(max(0.,1.-r*r));vec3 n=vec3(p,z);
 if(r>1.)n=vec3(p/r,0.);
 mat3 m=ry(uTime*(uKind==4?.5:.13)+uSeed*6.)*rx(uKind==1?-.42:uKind==0?-.62:.38)*rz(sin(uSeed*9.)*.45);
 vec3 q=m*n;vec3 c;float spec=.25,gloss=24.,wrap=.18,edge=1.;vec3 nn=n;vec3 rim=vec3(.65,.75,1.);
 if(uKind==0){
  nn=bump(n,m,.036);float s=noise(q*2.3+uSeed);c=mix(vec3(.98,.47,.05),vec3(1.,.66,.16),s*.7+.2*q.y);
  c*=1.-.16*smoothstep(.62,.86,noise(q*21.+uSeed));
  float pr=length(q.xz);if(q.y>0.){float a=atan(q.z,q.x);c*=1.-.28*smoothstep(.42,.12,pr);
   float st=.13+.085*cos(a*5.);c=mix(c,mix(vec3(.24,.5,.16),vec3(.5,.72,.28),noise(q*14.)),smoothstep(st+.02,st-.01,pr));c=mix(c,vec3(.34,.27,.13),smoothstep(.052,.035,pr));}
  spec=.38;gloss=18.;rim=vec3(1.,.72,.4);
 }else if(uKind==1){
  float a=atan(q.z,q.x);float y=q.y;float pr=sqrt(max(0.,1.-y*y));
  float jag=(noise(vec3(a*0.+q*7.+uSeed))-.5)*1.5+(noise(q*17.)-.5)*.9;
  float s=sin(a*9.+jag);float k=smoothstep(.12,.5,s)*smoothstep(.06,.3,pr);
  vec3 lt=mix(vec3(.46,.72,.28),vec3(.62,.82,.38),noise(q*5.));vec3 dk=mix(vec3(.05,.24,.1),vec3(.1,.33,.14),noise(q*9.));
  c=mix(lt,dk,k);c=mix(c,dk*1.1,smoothstep(.84,.94,fbm(q*7.+3.)+.2)*.4);
  if(y>0.){c=mix(c,vec3(.52,.44,.24),smoothstep(.075,.045,pr));}
  spec=.5;gloss=30.;rim=vec3(.7,1.,.7);
 }else if(uKind==2){
  nn=bump(n,m,.05);c=mix(vec3(1.,.93,.93),vec3(1.,.8,.85),smoothstep(.3,.7,noise(q*1.9+uSeed)));
  float ank=smoothstep(.62,.2,length(q-normalize(vec3(.4,-.3,.7)))*.8);c=mix(c,vec3(.86,.62,.68),ank*.42);
  float pw=noise(q*34.);c+=smoothstep(.66,.9,pw)*.07;spec=.06;gloss=8.;wrap=.5;rim=vec3(1.,.9,.95);
 }else if(uKind==3){c=temari(q);spec=.12;gloss=10.;wrap=.25;rim=vec3(1.,.85,.8);}
 else if(uKind==4){c=mix(uTint,vec3(1.),.12*noise(q*3.));spec=.42;gloss=28.;wrap=.45;rim=vec3(1.,.97,.85);}
 else if(uKind==5){
  nn=bump(n,m,.075);float h=heightAt(q);c=mix(vec3(.55,.06,.13),vec3(.93,.3,.31),smoothstep(.45,1.5,h));
  c=mix(c,vec3(.3,.06,.2),smoothstep(.66,.8,noise(q*4.6+9.))*.5);spec=.55;gloss=22.;rim=vec3(1.,.5,.45);
 }else{
  nn=bump(n,m,.05);float s=noise(q*4.+uSeed);c=mix(vec3(.24,.55,.2),vec3(.55,.8,.31),s*.65+.35*noise(q*26.));
  // 小さな花
  vec3 k=q*7.5;vec3 id=floor(k);float best=9.;vec3 bi=id;for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)for(int zz=-1;zz<=1;zz++){vec3 g=id+vec3(x,y,zz);if(hash(g+uSeed)<.945)continue;vec3 c2=normalize(g+vec3(hash(g),hash(g+3.),hash(g+7.)));float d=length(q-c2);if(d<best){best=d;bi=g;}}
  float f=smoothstep(.075,.055,best);vec3 fc=hash(bi+11.)>.5?vec3(1.):hash(bi+13.)>.5?vec3(1.,.72,.82):vec3(1.,.92,.5);c=mix(c,fc,f);c=mix(c,vec3(1.,.8,.2),smoothstep(.028,.018,best));
  float an=atan(p.y,p.x);edge=1.+.05*(abs(fract(an*22.)-.5)*2.-.3)*(.6+noise(vec3(an*9.,uSeed,2.)));
  spec=.05;gloss=8.;rim=vec3(.85,1.,.7);
 }
 float df=dot(nn,uSun);float li=clamp((df+wrap)/(1.+wrap),0.,1.);
 vec3 amb=mix(vec3(.2,.2,.4),vec3(.42,.42,.6),nn.y*.5+.5);
 vec3 col=c*(amb*.95+li*vec3(1.08,1.02,.92));
 float sp=pow(clamp(dot(reflect(-uSun,nn),vec3(0.,0.,1.)),0.,1.),gloss);col+=sp*spec*vec3(1.,.97,.9);
 float fr=pow(1.-z,3.2);col+=fr*rim*.3*(0.35+li);
 float al=smoothstep(edge+aa,edge-aa,r);
 float gl=exp(-max(r-1.,0.)*6.5)*(1.-smoothstep(1.,1.55,r))*uGlow;
 vec3 halo=rim*gl;
 if(uKind==5){ // 押しかえす波
  float w=fract(r*1.9-uTime*.55);float ringw=smoothstep(.0,.12,w)*smoothstep(.4,.12,w)*smoothstep(2.5,1.05,r)*step(1.,r);halo+=vec3(1.,.42,.4)*ringw*.34;}
 o=vec4(mix(halo,col,al),al);
}`;

const KIND_ID: Record<BodyKind, number> = { mikan: 0, suika: 1, daifuku: 2, temari: 3, dango: 4, ume: 5, mame: 6, home: 7 };
const PAD: Record<BodyKind, number> = { mikan: 1.5, suika: 1.35, daifuku: 1.5, temari: 1.5, dango: 1.6, ume: 2.5, mame: 5, home: 1.5 };

export const STAR_COLORS = ["#ff9fc6", "#ffe07a", "#8fe6d2"] as const;
/** ちくわが2組あるとき、2組めは青のり（いそべ揚げ）の緑。つながっているものどうしが同じ色 */
const WARP_TINTS: [number, number, number][] = [[1, 1, 1], [0.5, 0.86, 0.42]];
const DANGO_COLORS = ["#fff6de", "#ffc4d2", "#cfe6a4"] as const;
const TEMARI_COLORS = ["#d9365c", "#3c62b8", "#7a4fb0"] as const;

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

type Prog = { p: WebGLProgram; u: (name: string) => WebGLUniformLocation | null; a: number };

function compile(gl: WebGL2RenderingContext, vs: string, fs: string): Prog {
  const p = gl.createProgram();
  if (!p) throw new Error("program");
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ] as const) {
    const s = gl.createShader(type);
    if (!s) throw new Error("shader");
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(p, s);
    gl.deleteShader(s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    const logs = (gl.getAttachedShaders(p) ?? []).map((s) => gl.getShaderInfoLog(s)).join("\n");
    throw new Error(`galaxy-golf shader: ${gl.getProgramInfoLog(p)} ${logs}`);
  }
  const cache = new Map<string, WebGLUniformLocation | null>();
  return {
    p,
    a: gl.getAttribLocation(p, "a"),
    u: (name) => {
      if (!cache.has(name)) cache.set(name, gl.getUniformLocation(p, name));
      return cache.get(name) ?? null;
    },
  };
}

export type BadgeKind = BodyKind | "cloud" | "warp" | "star";

const badges = new Map<string, string>();

/** 星1つだけの小さな絵（図鑑・説明カード用）。1回描いたら覚えておく */
export function drawBadges(kinds: readonly BadgeKind[], size = 160): Map<BadgeKind, string> {
  const out = new Map<BadgeKind, string>();
  const todo = kinds.filter((k) => !badges.has(`${k}:${size}`));
  if (todo.length) {
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true });
    if (gl) {
      try {
        const prog = compile(gl, BODY_VS, BODY_FS);
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
        gl.useProgram(prog.p);
        gl.enableVertexAttribArray(prog.a);
        gl.vertexAttribPointer(prog.a, 2, gl.FLOAT, false, 0, 0);
        gl.viewport(0, 0, size, size);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        const pads: Record<BadgeKind, number> = { mikan: 1.12, suika: 1.12, daifuku: 1.12, temari: 1.12, dango: 1.12, ume: 1.7, mame: 3.6, home: 1.16, cloud: 1.2, warp: 1.25, star: 1.05 };
        for (const kind of todo) {
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
          gl.uniform1i(prog.u("uKind"), kind === "cloud" ? 9 : kind === "warp" ? 8 : kind === "star" ? 10 : KIND_ID[kind]);
          gl.uniform1f(prog.u("uTime"), 1.2);
          gl.uniform3f(prog.u("uSun"), -0.46, 0.6, 0.655);
          gl.uniform4f(prog.u("uBox"), 0, 0, 1, 1);
          gl.uniform1f(prog.u("uPad"), pads[kind]);
          gl.uniform1f(prog.u("uSeed"), 1.3);
          gl.uniform1f(prog.u("uPx"), (pads[kind] * 2) / size);
          gl.uniform1f(prog.u("uGlow"), 0);
          gl.uniform3fv(prog.u("uTint"), hexToRgb(kind === "temari" ? TEMARI_COLORS[0] : kind === "star" ? STAR_COLORS[1] : kind === "warp" ? "#ffffff" : DANGO_COLORS[0]));
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          badges.set(`${kind}:${size}`, canvas.toDataURL("image/png"));
        }
      } catch (error) {
        console.warn("Galaxy golf badges are unavailable", error);
      }
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
  }
  for (const k of kinds) {
    const src = badges.get(`${k}:${size}`);
    if (src) out.set(k, src);
  }
  return out;
}

export class GalaxyGL {
  private gl: WebGL2RenderingContext;
  private nebula: Prog;
  private sky: Prog;
  private body: Prog;
  private buf: WebGLBuffer;
  private tex: WebGLTexture;
  private accent: [number, number, number] = [1, 0.7, 0.4];
  private lost = false;
  private onLost = (e: Event) => {
    e.preventDefault();
    this.lost = true;
  };

  static create(canvas: HTMLCanvasElement): GalaxyGL | null {
    try {
      const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "low-power" });
      return gl ? new GalaxyGL(canvas, gl) : null;
    } catch (error) {
      console.warn("Galaxy golf WebGL is unavailable", error);
      return null;
    }
  }

  private constructor(private canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.nebula = compile(gl, QUAD_VS, NEBULA_FS);
    this.sky = compile(gl, QUAD_VS, SKY_FS);
    this.body = compile(gl, BODY_VS, BODY_FS);
    this.buf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    this.tex = gl.createTexture()!;
    canvas.addEventListener("webglcontextlost", this.onLost);
  }

  get isLost(): boolean {
    return this.lost;
  }

  private use(prog: Prog): void {
    const gl = this.gl;
    gl.useProgram(prog.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.enableVertexAttribArray(prog.a);
    gl.vertexAttribPointer(prog.a, 2, gl.FLOAT, false, 0, 0);
  }

  /** 夜空のもやを、テクスチャに描いておく */
  setSky(colors: readonly [string, string, string], accent: string, seed: number): void {
    const gl = this.gl;
    const w = 384;
    const h = 768;
    this.accent = hexToRgb(accent);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT],
      [gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT],
    ] as const) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tex, 0);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    this.use(this.nebula);
    gl.uniform3fv(this.nebula.u("uTop"), hexToRgb(colors[0]));
    gl.uniform3fv(this.nebula.u("uMid"), hexToRgb(colors[1]));
    gl.uniform3fv(this.nebula.u("uLow"), hexToRgb(colors[2]));
    gl.uniform3fv(this.nebula.u("uAccent"), this.accent);
    gl.uniform1f(this.nebula.u("uSeed"), (seed % 97) * 0.37);
    gl.uniform1f(this.nebula.u("uAspect"), h / w);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb);
  }

  resize(w: number, h: number, dpr: number): void {
    const cw = Math.max(1, Math.round(w * dpr));
    const ch = Math.max(1, Math.round(h * dpr));
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw;
      this.canvas.height = ch;
    }
  }

  render(course: Course, xs: ArrayLike<number>, ys: ArrayLike<number>, cam: Camera, dpr: number, time: number, starsTaken: number): void {
    if (this.lost) return;
    const gl = this.gl;
    const W = this.canvas.width;
    const H = this.canvas.height;
    gl.viewport(0, 0, W, H);
    gl.disable(gl.BLEND);
    this.use(this.sky);
    const s = this.sky;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.uniform1i(s.u("uTex"), 0);
    gl.uniform2f(s.u("uRes"), W, H);
    gl.uniform1f(s.u("uDpr"), dpr);
    gl.uniform3f(s.u("uCam"), cam.s, cam.ox, cam.oy);
    gl.uniform1f(s.u("uTime"), time);
    gl.uniform3fv(s.u("uAccent"), this.accent);
    gl.uniform2f(s.u("uField"), FIELD.w, FIELD.h);
    const n = Math.min(12, course.bodies.length);
    const data = new Float32Array(48);
    for (let i = 0; i < n; i += 1) {
      const b = course.bodies[i]!;
      const gm = BODIES[b.k].g * b.r * b.r;
      data[i * 4] = xs[i]!;
      data[i * 4 + 1] = ys[i]!;
      data[i * 4 + 2] = b.r;
      data[i * 4 + 3] = Math.sign(gm) * Math.sqrt(Math.abs(gm)) * 1.9;
    }
    gl.uniform4fv(s.u("uBody"), data);
    gl.uniform1i(s.u("uCount"), n);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.use(this.body);
    const u = this.body;
    gl.uniform1f(u.u("uTime"), time);
    gl.uniform3f(u.u("uSun"), -0.46, 0.6, 0.655);
    const quad = (kind: number, x: number, y: number, r: number, pad: number, seed: number, tint: readonly [number, number, number], glow: number) => {
      const px = cam.ox + x * cam.s;
      const py = cam.oy + y * cam.s;
      const half = r * pad * cam.s;
      if (px + half < 0 || px - half > W / dpr || py + half < 0 || py - half > H / dpr) return;
      gl.uniform1i(u.u("uKind"), kind);
      gl.uniform4f(u.u("uBox"), ((px * dpr) / W) * 2 - 1, 1 - ((py * dpr) / H) * 2, ((half * dpr) / W) * 2, ((half * dpr) / H) * 2);
      gl.uniform1f(u.u("uPad"), pad);
      gl.uniform1f(u.u("uSeed"), seed);
      gl.uniform1f(u.u("uPx"), 1 / (r * cam.s * dpr));
      gl.uniform3f(u.u("uTint"), tint[0], tint[1], tint[2]);
      gl.uniform1f(u.u("uGlow"), glow);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    course.clouds.forEach((c, i) => quad(9, c.x, c.y, c.r, 1.28, 1.7 + i * 2.3, [1, 1, 1], 0));
    course.warps.forEach((w, i) => {
      quad(8, w.ax, w.ay, WARP_R + 5, 1.8, 1 + i, WARP_TINTS[i % 2]!, 0);
      quad(8, w.bx, w.by, WARP_R + 5, 1.8, 4 + i, WARP_TINTS[i % 2]!, 0);
    });
    for (let i = 0; i < n; i += 1) {
      const b = course.bodies[i]!;
      const tint = hexToRgb(b.k === "dango" ? DANGO_COLORS[i % 3]! : TEMARI_COLORS[i % 3]!);
      quad(KIND_ID[b.k], xs[i]!, ys[i]!, b.r, PAD[b.k], (b.x * 0.13 + b.y * 0.07) % 5, tint, b.k === "home" ? 0.62 : 0.4);
    }
    course.stars.forEach((p, i) => {
      if (!(starsTaken & (1 << i))) quad(10, p.x, p.y, 12, 2.2, i * 1.7, hexToRgb(STAR_COLORS[i % 3]!), 1);
    });
  }

  destroy(): void {
    this.canvas.removeEventListener("webglcontextlost", this.onLost);
    const gl = this.gl;
    for (const p of [this.nebula, this.sky, this.body]) gl.deleteProgram(p.p);
    gl.deleteBuffer(this.buf);
    gl.deleteTexture(this.tex);
    // 画面から外れた canvas なら、WebGL の席もすぐに返す（銀河をつぎつぎ遊んでも、たまらないように）
    window.setTimeout(() => {
      if (!this.canvas.isConnected) gl.getExtension("WEBGL_lose_context")?.loseContext();
    }, 0);
  }
}
