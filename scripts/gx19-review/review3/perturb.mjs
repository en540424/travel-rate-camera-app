import { writeFileSync } from 'node:fs';
const {main,smart,tab,track,same}=await import(new URL('../lib.mjs', import.meta.url).href);
const extra=(await import('./extra.mjs')).default;const has=(l,v)=>l.some(x=>same(x,v));
const CONF={0:'OoDQ',1:'lI|i!',2:'Zz',3:'BE',4:'A',5:'Ss',6:'Gb',7:'T/',8:'B',9:'gq'};
const SEP=[' ','·',':',';','-',"'",'_','•','。','、','..','. ',' .','/','"','*','~','…','’','،','‚','∙'];
const NOISE=['.',',',"'",'`','-','|','*','~','^',':',';','_','"','•','l','O','\u00a0','°','“'];
const isD=(c)=>c>='0'&&c<='9';
function* ops(t){
 for(let i=0;i<t.length;i++){const ch=t[i],p=t.slice(0,i),q=t.slice(i+1);
  const near=isD(ch)||isD(t[i-1]??'')||isD(t[i+1]??'')||'$đ₫元'.includes(ch);
  if(isD(ch))for(const x of CONF[ch])yield['字',p+x+q];
  if((ch==='.'||ch===',')&&isD(t[i-1]??'')&&isD(t[i+1]??'')){for(const x of SEP)yield['区切り',p+x+q];yield['点とカンマの入れ替え',p+(ch==='.'?',':'.')+q];yield['区切りの欠け',p+q];}
  if(near){yield['空白',p+' '+ch+q];for(const x of NOISE)yield['余分な字',p+x+ch+q];}
  if(ch==='$')for(const x of ['S','8','5','§','s','£','$$','$.','$,','$-','$:'])yield['$の崩れ',p+x+q];
  if(ch==='đ'||ch==='₫')for(const x of ['d','0','o','4','đ.','a'])yield['đの崩れ',p+x+q];
  if(ch==='元')for(const x of ['兀','无','元.','元、'])yield['元の崩れ',p+x+q];
  if(isD(ch)){yield['数字の欠け',p+q];yield['全角',p+String.fromCharCode(ch.charCodeAt(0)+0xfee0)+q];}
  if(ch===' '&&isD(t[i+1]??''))yield['空白の欠け',p+q];
 }}
const T={},bad=[];
for(const c of ['aud','cad','nzd','sgd','hkd','mxn','idr','vnd']){const C=c.toUpperCase();
 const rows=[...(await import('./'+c+'.mjs')).default,...extra[c]].filter(r=>'pc'.includes(r[0]));
 for(const [k,t,all] of rows){const base=main(t,C).filter(r=>!r.uncertain).map(r=>+r.value);const seen=new Set([t]);
  for(const [op,x] of ops(t)){if(seen.has(op+x))continue;seen.add(op+x);const g=((T[op]??={})[C]??={n:0,bad:0});g.n++;
   const mc=main(x,C).filter(r=>!r.uncertain).map(r=>+r.value).filter(v=>!has(all,v));
   if(mc.length){g.bad++;bad.push([op,C,k,t,x,mc]);}}}}
writeFileSync('perturb-bad.json',JSON.stringify(bad));
for(const op in T){let n=0,b=0;const s=[];for(const c in T[op]){n+=T[op][c].n;b+=T[op][c].bad;s.push(c+':'+T[op][c].bad);}console.log(op,n,'間違い',b,s.join(' '));}
