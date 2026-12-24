const {main,smart,tab,track,same}=await import(new URL('../lib.mjs', import.meta.url).href);
const rows=(await import('./scenes.mjs')).default;const has=(l,v)=>l.some(x=>same(x,v));
for(const [C,ls,all] of rows){const m=main(ls.join('\n'),C),mc=m.filter(r=>!r.uncertain).map(r=>+r.value),mu=m.filter(r=>r.uncertain).map(r=>+r.value);
const s=smart(ls.map((t,i)=>track(t,i)),C,{maxEntries:20});const tb=tab(ls.join('\n'),C).map(Number);
const bad=[mc,s.filter(e=>e.kind==='price').map(e=>e.amount),tb].map(l=>l.filter(v=>!has(all,v)));
console.log(bad.some(b=>b.length)?'×':'○',C,JSON.stringify(ls),'\n   正',all.join(' '),'| 確',mc.join(' '),'| ?',mu.join(' '),'| t',tb.join(' '),'\n   s',s.map(e=>e.kind==='price'?`${e.label}→${e.amount}`:`[${e.label??e.text??''}]`).join(' / '));}
