const {main,smart,tab,track,same}=await import(new URL('../lib.mjs', import.meta.url).href);
const rows=(await import(new URL(process.argv[2]??'./r2.mjs',import.meta.url))).default;const has=(l,v)=>l.some(x=>same(x,v));
let bad=0,cand=0,conf=0,n=0;const show=process.argv[3]??'bad';
for(const [C,t,all] of rows){n++;const m=main(t,C),mc=m.filter(r=>!r.uncertain).map(r=>+r.value),mu=m.filter(r=>r.uncertain).map(r=>+r.value);
 const s=smart([track(t)],C).filter(e=>e.kind==='price').map(e=>e.amount),tb=tab(t,C).map(Number);
 const b=[mc,s,tb].some(l=>l.some(v=>!has(all,v)));if(b)bad++;const miss=all.some(v=>!has([...mc,...mu],v));if(!miss)cand++;const nc=all.some(v=>!has(mc,v));if(!nc)conf++;
 if(b||(show==='miss'&&miss)||show==='all')console.log(b?'×':miss?'△':nc?'?':'○',C,JSON.stringify(t),'正',all.join(' '),'| 確',mc.join(' '),'| ?',mu.join(' '),'| s',s.join(' '),'| t',tb.join(' '));}
console.log({n,bad,cand,conf});
