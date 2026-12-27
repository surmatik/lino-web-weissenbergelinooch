// The exported points are ordered by summit class, elevation and distance.
export function summits(ctx,request){
  let list,loading=false,key='',projected=[];
  const status=document.querySelector('#peakStatus');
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
    const small=s.w<700,h=small?35:39,limit=small?4:9;
    const font='600 '+(small?11:13)+'px system-ui';
    ctx.save();ctx.textAlign='center';ctx.textBaseline='middle';
    let shown=0;
    for(const {name,info,point:[x,y]} of projected){
      ctx.font=font;
      const w=Math.max(small?100:114,Math.ceil(ctx.measureText(name).width)+18);
      const cx=Math.max(w/2+5,Math.min(s.w-5-w/2,x));
      for(const stem of [16,62,106]){
        const left=cx-w/2,right=cx+w/2,top=y-stem-h,bottom=y-stem;
        if(top<6||blocked.some(b=>left<b.right+4&&right>b.left-4&&top<b.bottom+4&&bottom>b.top-4))continue;
        if(blocked.some(b=>x>=b.left-4&&x<=b.right+4&&bottom<b.bottom&&y+5>b.top))continue;
        ctx.lineWidth=2.5;ctx.strokeStyle='#0a1c30ab';
        ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(cx,bottom);ctx.stroke();
        ctx.lineWidth=1;ctx.strokeStyle='#f3f8ff';ctx.stroke();
        ctx.beginPath();ctx.arc(x,y,3,0,2*Math.PI);ctx.fillStyle='#fff';ctx.fill();ctx.strokeStyle='#13283f';ctx.stroke();
        ctx.beginPath();ctx.roundRect(left,top,w,h,8);
        ctx.fillStyle='rgba(10,28,46,.85)';ctx.fill();ctx.strokeStyle='#d2e5fa66';ctx.stroke();
        ctx.fillStyle='#fff';ctx.fillText(name,cx,top+h*.31);
        ctx.font=(small?10:11)+'px system-ui';ctx.fillStyle='#c3e5fc';ctx.fillText(info,cx,top+h*.72);
        blocked.push({left,top,right,bottom},{left:x-3,right:x+3,top:bottom,bottom:y+4});
        shown++;break;
      }
      if(shown>=limit)break;
    }
    ctx.restore();
  };
}
