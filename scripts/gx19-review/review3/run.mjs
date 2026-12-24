
const {main,smart,tab,track,same}=await import(new URL('../lib.mjs', import.meta.url).href);
const extra=(await import('./extra.mjs')).default;
const has=(l,v)=>l.some(x=>same(x,v));
const out=[];
for(const c of ['aud','cad','nzd','sgd','hkd','mxn','idr','vnd']){
 for(const [k,t,all,b] of [...(await import('./'+c+'.mjs')).default,...extra[c]]){
  const C=c.toUpperCase(),best=b??all[0]??null;
  const m=main(t,C),mc=m.filter(r=>!r.uncertain).map(r=>+r.value),mu=m.filter(r=>r.uncertain).map(r=>+r.value);
  const s=smart([track(t)],C).map(e=>e.amount??('?'+e.kind)),tb=tab(t,C).map(Number);
  const o={c:C,k,t,all,best,mc,mu,s,tb};
  o.badM=mc.filter(v=>!has(all,v));o.badS=s.filter(v=>typeof v==='number'&&!has(all,v));o.badT=tb.filter(v=>!has(all,v));
  o.miss=all.filter(v=>!has([...mc,...mu],v));o.notConf=all.filter(v=>!has(mc,v));o.badU=mu.filter(v=>!has(all,v));
  o.first=s.length&&best!=null&&!same(s[0],best);
  out.push(o);}}

const T={};for(const o of out){const g=(T[o.c]??={});const h=(g[o.k]??={n:0,bad:0,allCand:0,allConf:0,tabAll:0,smartBest:0,firstWrong:0});h.n++;if(o.badM.length||o.badS.length||o.badT.length)h.bad++;if(!o.miss.length)h.allCand++;if(!o.notConf.length)h.allConf++;if(o.all.every(v=>has(o.tb,v)))h.tabAll++;if(o.best!=null&&o.s.length&&same(o.s[0],o.best))h.smartBest++;if(o.first)h.firstWrong++;}
for(const c in T)for(const k in T[c])console.log(c,k,JSON.stringify(T[c][k]));
console.log('--- 間違いの確かな値');
for(const o of out)if(o.badM.length||o.badS.length||o.badT.length)console.log(o.c,o.k,JSON.stringify(o.t),'正',JSON.stringify(o.all),'main',JSON.stringify(o.mc),'?',JSON.stringify(o.mu),'smart',JSON.stringify(o.s),'tab',JSON.stringify(o.tb));
