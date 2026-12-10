const { chromium } = require('playwright');const fs=require('fs');const {execSync}=require('child_process');
const W=1280,H=960,FPS=30,SEC=15;
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:800,height:600}});
await p.goto('http://localhost:8792/');await p.waitForFunction(()=>window.AHV&&window.AHV.sky.complete);await p.evaluate(()=>window.AHV.events(40));await p.waitForTimeout(800);
fs.mkdirSync('./mp4',{recursive:true});
for(const [bg,dark,tag] of [['#F6F3EE',false,'light'],['#141311',true,'dark']]){
  const dir='./frames';execSync('rm -rf '+dir+' && mkdir -p '+dir);
  for(let i=0;i<FPS*SEC;i++){
    const d=await p.evaluate(([bg,dark,t,W,H])=>{const A=window.AHV,[ox,oy,vw,vh]=A.box;let c=window._cv;if(!c){c=window._cv=document.createElement('canvas');c.width=W;c.height=H;}
      const x=c.getContext('2d');x.setTransform(1,0,0,1,0,0);x.fillStyle=bg;x.fillRect(0,0,W,H);const k=900/vw;
      x.setTransform(k,0,0,k,(W-vw*k)/2-ox*k,(H-vh*k)/2-oy*k);A.mark(x,t,dark);return c.toDataURL('image/jpeg',.95);},[bg,dark,i/FPS+0.2,W,H]);
    fs.writeFileSync(`${dir}/${String(i).padStart(4,'0')}.jpg`,Buffer.from(d.split(',')[1],'base64'));}
  const out=`./mp4/AH-turning-sky-${tag}.mp4`;
  execSync(`ffmpeg -y -loglevel error -framerate ${FPS} -i ${dir}/%04d.jpg -c:v libx264 -preset slow -crf 16 -pix_fmt yuv420p -movflags +faststart "${out}"`);
  console.log(out,(fs.statSync(out).size/1e6).toFixed(1)+'MB');}
execSync('rm -rf ./frames');await b.close();})();
