// The exported points are ordered by summit class, elevation and distance.
export function summits(ctx,request){
  let list,loading=false,key='',projected=[];
  const status=document.querySelector('#peakStatus');
  const fades=new Map();
  let lastFrame=performance.now();
  async function load(){
    loading=true;
    try{
      const r=await fetch('/himmel/peaks.json');
      if(!r.ok)throw Error();
      list=(await r.json()).map(([name,h,x,z,d])=>({
        name,x,z,info:h.toLocaleString('de-CH')+' m · '+(d/1000).toFixed(1).replace('.',',')+' km'
      }));
      request();
    }catch{
      status.textContent='Bergnamen konnten nicht geladen werden.';
      status.hidden=false;
    }
  }
  return (world,s,bodies)=>{
    if(!list){if(!loading)load();return}
    const now=performance.now(),dt=Math.min(0.05,(now-lastFrame)/1000);
    lastFrame=now;
    const g=s.globe,pose=[s.w,s.h,s.view,s.yaw,s.pitch,s.dist,s.fov,s.elevation,s.buildings,g?.cx,g?.cy,g?.r,g?.tilt].join('/');
    if(pose!==key){
      projected=[];
      for(const peak of list){
        const point=world.peakPoint(peak.x,peak.z);
        if(point)projected.push({...peak,point});
      }
      key=pose;
    }
    const blocked=Array.from(document.querySelectorAll('header,nav,#panel,#analysis:not([hidden]),#tools,#bottom'),el=>el.getBoundingClientRect());
    for(const body of Object.values(bodies)){
      const p=world.projectSky(body[0],body[1]);
      if(p)blocked.push({left:p[0]-24,right:p[0]+24,top:p[1]-44,bottom:p[1]+22});
    }
    const small=s.w<700,h=small?35:39,limit=small?4:9,stem=18;
    const font='600 '+(small?11:13)+'px system-ui';
    const visible=new Map();
    ctx.save();ctx.textAlign='center';ctx.textBaseline='middle';
    let shown=0;
    for(const peak of projected){
      const {name,point:[x,y]}=peak;
      ctx.font=font;
      const w=Math.max(small?100:114,Math.ceil(ctx.measureText(name).width)+18);
      const cx=Math.max(w/2+5,Math.min(s.w-5-w/2,x));
      const left=cx-w/2,right=cx+w/2,top=y-stem-h,bottom=y-stem;
      if(top<6||blocked.some(b=>left<b.right+6&&right>b.left-6&&top<b.bottom+6&&bottom>b.top-6))continue;
      if(blocked.some(b=>x>=b.left-4&&x<=b.right+4&&bottom<b.bottom&&y+5>b.top))continue;
      visible.set(name,{peak,w,cx,left,right,top,bottom});
      blocked.push({left,top,right,bottom},{left:x-3,right:x+3,top:bottom,bottom:y+4});
      shown++;
      if(shown>=limit)break;
    }
    let animating=false;
    for(const [name,entry] of fades){
      if(!visible.has(name)){
        entry.alpha=Math.max(0,entry.alpha-dt*7);
        if(entry.alpha<=0){fades.delete(name);continue}
        animating=true;
      }
    }
    for(const [name,layout] of visible){
      const prev=fades.get(name);
      const alpha=prev?Math.min(1,prev.alpha+dt*6):Math.min(1,dt*6||0.2);
      fades.set(name,{...layout,alpha});
      if(alpha<1)animating=true;
    }
    for(const {peak:{name,info,point:[x,y]},w,cx,left,top,bottom,alpha} of fades.values()){
      ctx.globalAlpha=alpha;
      ctx.lineWidth=2.5;ctx.strokeStyle='#0a1c30ab';
      ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(cx,bottom);ctx.stroke();
      ctx.lineWidth=1;ctx.strokeStyle='#f3f8ff';ctx.stroke();
      ctx.beginPath();ctx.arc(x,y,3,0,2*Math.PI);ctx.fillStyle='#fff';ctx.fill();ctx.strokeStyle='#13283f';ctx.stroke();
      ctx.beginPath();ctx.roundRect(left,top,w,h,8);
      ctx.fillStyle='rgba(10,28,46,.85)';ctx.fill();ctx.strokeStyle='#d2e5fa66';ctx.stroke();
      ctx.font=font;ctx.fillStyle='#fff';ctx.fillText(name,cx,top+h*.31);
      ctx.font=(small?10:11)+'px system-ui';ctx.fillStyle='#c3e5fc';ctx.fillText(info,cx,top+h*.72);
    }
    ctx.restore();
    if(animating)request();
  };
}
