// Serve this folder first (for example: python3 -m http.server 8790), then run: node render-videos.js
const { chromium } = require('playwright');const fs=require('fs');const {execSync}=require('child_process');
const W=1280,H=960,FPS=30,SEC=15;
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:800,height:600}});
await p.goto('http://localhost:8790/');await p.waitForFunction(()=>window.AHV&&[...document.images].length>=0);await p.waitForTimeout(1500);
fs.mkdirSync('./mp4',{recursive:true});
const names={orbit:'1-turning-sky',pan:'2-milky-way-drift',space:'3-deep-space',galaxy:'4-spiral-galaxy'};
for(const v of Object.keys(names)) for(const [bg,stroke,tag] of [['#F6F3EE','rgba(20,19,17,.28)','light'],['#141311','rgba(255,255,255,.28)','dark']]){
  const dir='./frames';execSync('rm -rf '+dir+' && mkdir -p '+dir);
  for(let i=0;i<FPS*SEC;i++){
    const d=await p.evaluate(([v,bg,stroke,t,W,H])=>{const A=window.AHV;let c=window._cv;if(!c){c=window._cv=document.createElement('canvas');c.width=W;c.height=H;}
      const x=c.getContext('2d');x.setTransform(1,0,0,1,0,0);x.fillStyle=bg;x.fillRect(0,0,W,H);const k=880/108;
      x.setTransform(k,0,0,k,(W-880)/2-10*k,(H-88*k)/2-10*k);A.shape(x);x.lineWidth=.9;x.strokeStyle=stroke;x.stroke();x.save();A.shape(x);x.clip();A.V[v](x,t);x.restore();
      return c.toDataURL('image/jpeg',.95);},[v,bg,stroke,i/FPS+2,W,H]);
    fs.writeFileSync(`${dir}/${String(i).padStart(4,'0')}.jpg`,Buffer.from(d.split(',')[1],'base64'));
  }
  const out=`./mp4/AH-${names[v]}-${tag}.mp4`;
  execSync(`ffmpeg -y -loglevel error -framerate ${FPS} -i ${dir}/%04d.jpg -c:v libx264 -preset slow -crf 16 -pix_fmt yuv420p -movflags +faststart "${out}"`);
  console.log(out, (fs.statSync(out).size/1e6).toFixed(1)+'MB');
}
await b.close();})();
