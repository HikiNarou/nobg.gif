const Core = require('../../src/core.js'); const fs = require('fs'); const path = require('path'); const OUT = path.join(__dirname, '..', 'out'); fs.mkdirSync(OUT, { recursive: true });
function img(kind, W, H) { const rgba = new Uint8ClampedArray(W*H*4);
  for (let y=0;y<H;y++) for (let x=0;x<W;x++){ const o=(y*W+x)*4;
    if (kind==='noise'){ rgba[o]=(x*255/W)|0; rgba[o+1]=(y*255/H)|0; rgba[o+2]=(x*y)&255; }
    else { // smooth "photo-like": gradients + soft blobs
      const a=Math.sin(x/23)+Math.cos(y/17), b=Math.sin((x+y)/31);
      rgba[o]=128+90*Math.sin(a); rgba[o+1]=128+80*Math.cos(b*1.3+a*0.4); rgba[o+2]=128+100*Math.sin(x/40-y/55); }
    rgba[o+3]=255; }
  return rgba; }
(async()=>{ for (const kind of ['noise','smooth']) { const W=160,H=120, rgba=img(kind,W,H);
  fs.writeFileSync(path.join(OUT, `raw_${kind}.bin`), Buffer.from(rgba.buffer));
  const bytes = await Core.encodeGIF([{rgba,delay:5}],W,H,{loop:null,colors:256,thr:128});
  const d = Core.decodeGIF(bytes).frames[0].rgba; let e=0; for(let i=0;i<d.length;i++) if(i%4!==3) e+=Math.abs(d[i]-rgba[i]);
  console.log(kind, 'ours MAE', (e/(W*H*3)).toFixed(2)); } })();
