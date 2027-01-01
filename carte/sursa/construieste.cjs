// Construiește paginile A4 (imagini + PDF) din rugaciuni.json și versete.json
const fs=require('fs'),path=require('path'),{chromium}=require('playwright');
const S=__dirname,O=path.dirname(S),R=JSON.parse(fs.readFileSync(S+'/rugaciuni.json')),V=JSON.parse(fs.readFileSync(S+'/versete.json'));
const cruce='<svg viewBox="0 0 20 20"><path d="M8.6 1h2.8v5.2H17V9h-5.6v10H8.6V9H3V6.2h5.6z"/></svg>';
const colt=['tl','tr','bl','br'].map(c=>`<i class="c ${c}">${cruce}</i>`).join('');
// fontul titlurilor are doar ş/ţ cu sedilă; se schimbă numai la desenat
const ti=t=>t.replace(/[șțȘȚ]/g,c=>({ș:'ş',ț:'ţ',Ș:'Ş',Ț:'Ţ'})[c]);
// nu rupe cuvintele cu cratimă la capăt de rând
const leg=t=>t.replace(/[^\s]+-[^\s]+/g,'<u>$&</u>');
const pag=(r,i)=>{const [ref,v]=V[r.ps];return `<section class="pg"><div class="fr">${colt}</div>
<header><img src="img/logo-mic.png"><h1>${ti(r.t)}</h1><p>inspirată din Psalmul ${r.ps}</p></header>
<main><blockquote>„${leg(v)}”<cite>Psalmul ${ref}</cite></blockquote>${r.p.map(([c,t])=>`<p class="${c}"><span>${leg(t)}</span></p>`).join('')}</main>
<footer><b>AMIN</b><div><span>Eu Flloriyan · Suflet Cald</span><span>${i+1}</span></div></footer></section>`};
const html=`<!DOCTYPE html><html lang="ro"><meta charset="utf-8"><title>Rugăciuni Puternice</title><style>
@font-face{font-family:K;src:url(../fonturi/kalam-latin-ext-700-normal.woff2);unicode-range:U+100-2FF,U+1E00-1EFF}
@font-face{font-family:K;src:url(../fonturi/kalam-latin-700-normal.woff2);unicode-range:U+0-FF,U+2000-206F}
@font-face{font-family:B;src:url(../fonturi/berkshire-swash-latin-ext-400-normal.woff2);unicode-range:U+100-2FF,U+1E00-1EFF}
@font-face{font-family:B;src:url(../fonturi/berkshire-swash-latin-400-normal.woff2);unicode-range:U+0-FF,U+2000-206F}
@page{size:210mm 297mm;margin:0}*{box-sizing:border-box;margin:0}p,blockquote{text-wrap:pretty}u{white-space:nowrap;text-decoration:none}body{font-family:K;-webkit-print-color-adjust:exact}
.pg{width:210mm;height:297mm;position:relative;overflow:hidden;break-after:page;background:url(img/pergament.jpg) 0 0/100% 100%;padding:13mm 20mm 13mm;display:flex;flex-direction:column;color:#5C3A1A}
.pg:last-child{break-after:auto}
.fr{position:absolute;inset:7mm;border:1.1mm solid #B8862B;outline:.35mm solid #B8862B;outline-offset:-2.6mm}
.c{position:absolute;width:9mm;height:9mm;background:#F0E0BB;border:.5mm solid #B8862B;border-radius:50%;padding:1.5mm;fill:#9A6B17;display:block}.c svg{display:block;width:100%;height:100%}
.tl{top:-4.6mm;left:-4.6mm}.tr{top:-4.6mm;right:-4.6mm}.bl{bottom:-4.6mm;left:-4.6mm}.br{bottom:-4.6mm;right:-4.6mm}
header{text-align:center}header img{width:34mm;display:block;margin:0 auto 1mm}
h1{font:400 27pt/1.1 B;color:#AA1818}header p{font-size:12pt;color:#8A5E14;margin-top:1mm}
main{flex:1;min-height:0;display:flex;flex-direction:column;justify-content:space-evenly;font-size:var(--f,16pt);line-height:1.36;padding:1mm 0}
blockquote{border-block:.5mm solid #B8862B;padding:2mm 5mm;text-align:center;font-size:.94em}cite{display:block;font-style:normal;color:#8A5E14;font-size:.82em}
.b{color:#183A7A}.r{color:#AA1818}.g{color:#1E6E3A}.v{color:#6A2A8A}.y span{background:#FFE45C;box-decoration-break:clone;-webkit-box-decoration-break:clone;padding:0 .25em;color:#5C3A1A}
footer b{display:block;text-align:center;font:400 30pt/1 B;color:#C01414}footer div{display:flex;justify-content:space-between;font-size:10.5pt;color:#8A5E14;margin-top:1mm}
.cv{background-image:url(img/piele.jpg);color:#F2CF7A;text-align:center;align-items:center;padding:30mm 22mm 26mm}
.cv .fr,.cv .c{border-color:#D9A941;outline-color:#D9A941}.cv .c{background:#3E060B;fill:#F2CF7A}
.cv>img{width:150mm}.cv h1{color:#F8DC93;font-size:62pt;line-height:1;margin:14mm 0 9mm}.cv p{font-size:17pt;line-height:1.4}.cv .jos{margin-top:auto;font-size:15pt}
</style><body>
<section class="pg cv"><div class="fr">${colt}</div><img src="img/logo.png"><h1>Rugăciuni<br>Puternice</h1><p>20 de rugăciuni inspirate din Psalmi</p><p class="jos">Eu Flloriyan · Suflet Cald</p></section>
${R.map(pag).join('\n')}
<section class="pg cv"><div class="fr">${colt}</div><img src="img/logo.png" style="width:105mm;margin-top:18mm"><p style="margin-top:20mm;font-size:21pt">Cartea aceasta este pentru zilele în care nu mai găsești cuvinte.</p><p style="margin-top:9mm">Deschide-o la orice pagină și roagă-te cu voce tare. Tatăl te aude.</p><p class="jos">Eu Flloriyan · Suflet Cald</p></section></body></html>`;
fs.writeFileSync(S+'/carte.html',html);
(async()=>{const b=await chromium.launch(),p=await b.newPage({viewport:{width:794,height:1123},deviceScaleFactor:1.6});
await p.goto('file://'+S+'/carte.html');await p.evaluate(()=>document.fonts.ready);
const f=await p.evaluate(()=>[...document.querySelectorAll('.pg:not(.cv)')].map(s=>{const m=s.querySelector('main');let z=21;const ok=()=>{let h=0;for(const c of m.children)h+=c.getBoundingClientRect().height;return h+(m.children.length+1)*8<=m.clientHeight};for(;z>11;z-=.25){m.style.setProperty('--f',z+'pt');if(ok())break}return z}));
console.log('mărime text pe pagini (pt):',f.join(' '));
fs.mkdirSync(O+'/pagini',{recursive:true});
const px=await p.addStyleTag({content:'.pg{width:794px!important;height:1123px!important}'});const s=await p.$$('.pg');for(let i=0;i<s.length;i++)require('child_process').execFileSync('python3',['-c','import io,sys;from PIL import Image;Image.open(io.BytesIO(sys.stdin.buffer.read())).convert("RGB").save(sys.argv[1],quality=80,method=6)',`${O}/pagini/${String(i).padStart(2,'0')}.webp`],{input:await s[i].screenshot()});
await px.evaluate(e=>e.remove());await p.pdf({path:O+'/rugaciuni-puternice.pdf',width:'210mm',height:'297mm',printBackground:true,outline:true,tagged:true});await b.close();
fs.writeFileSync(O+'/text.js','const TEXT='+JSON.stringify(R.map(r=>({...r,v:V[r.ps]})),null,0).replace(/\},\{"ps"/g,'},\n{"ps"')+';\n');})();
