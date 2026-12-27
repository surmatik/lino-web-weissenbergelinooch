import {summits} from './peaks.js?v=simple2';
import {setup} from './layers.js?v=simple2';
import {terrain,direction} from './land.js?v=peaks1';
const $=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)];
const screen=$('#overlay'),ctx=screen.getContext('2d'),slider=$('#slider'),dateField=$('#day'),notice=$('#loading');
const zone='Europe/Zurich', form=(locale,options)=>new Intl.DateTimeFormat(locale,{timeZone:zone,...options});
const clock=form('de-CH',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const calendar=form('sv-SE',{year:'numeric',month:'2-digit',day:'2-digit'});
const title=form('de-CH',{day:'numeric',month:'short',year:'numeric'});
const time=t=>clock.format(t*1000),today=()=>calendar.format(Date.now());
const deg=v=>v.toFixed(1).replace('.',',')+'°', clamp=(n,l,h)=>Math.max(l,Math.min(n,h));
const state={view:'orbit',focus:'sun',elevation:null,yaw:180,pitch:15,dist:1850,fov:62,w:0,h:0};
const palette={sun:'#ffce79',moon:'#a6ddff','03-21':'#8ef2cd','06-21':'#ffd27b','12-21':'#d6b4ff'};
const names={sun:'Sonne',moon:'Mond'};
let world,day,stamp,playing=false,following=false,frame,last,hit,detail=true,track=false,revision=0;
const cache=new Map(),comparisons=new Map();
let snapshot;
const snowDate=form('de-CH',{day:'2-digit',month:'2-digit'});
function updateSnow(){
  if(!day)return;
  const date=Date.parse(snapshot?.updated), age=Date.now()-date;
  const current=day.date===today(), usable=current&&age>=0&&age<72*3600000;
  state.snow=usable?snapshot.curve:null;
  const table=$('#snowInfo table'),body=table.tBodies[0];
  table.hidden=!usable;
  body.replaceChildren();
  let label='Saison',status=current?'Keine ausreichend aktuellen Messdaten verfügbar.':'Für andere Tage gibt es keine Messwerte in dieser Ansicht.';
  if(usable){
    label=snowDate.format(date)+' '+clock.format(date);
    status='Regionale Schätzung · Datenabruf '+label+' Uhr.';
    if(age>26*3600000)status+=' Die Aktualisierung ist überfällig. Wir zeigen den letzten verfügbaren Stand.';
    for(const station of snapshot.stations){
      const row=body.insertRow();
      for(const value of [station.name,station.altitude+' m',station.cm.toLocaleString('de-CH')+' cm',clock.format(Date.parse(station.at))]){
        row.insertCell().textContent=value;
      }
    }
  }else status+=' Die Ansicht zeigt eine saisonale Simulation nach Monat und Höhe.';
  $('#snow').textContent='Schnee · '+label;
  $('#snowStatus').textContent=status;
  request();
}
async function fetchSnow(){
  try{
    const response=await fetch('/api/schnee',{signal:AbortSignal.timeout(8000)});
    if(!response.ok)throw Error();
    const data=await response.json();
    if(Number.isFinite(Date.parse(data.updated))&&data.stations?.length>=3&&
       data.stations.every(s=>Number.isFinite(s.cm)&&Number.isFinite(Date.parse(s.at)))&&
       data.curve?.length>=3&&data.curve.every(([h,c],i)=>Number.isFinite(h)&&Number.isFinite(c)&&
         c>=0&&c<=1&&(!i||h>data.curve[i-1][0])))snapshot=data;
  }catch{/* Keep the last usable snapshot on network errors. */}
  updateSnow();
}
$('#snow').onclick=()=>$('#snowInfo').showModal();
fetchSnow();
// Refresh the local copy after the morning job, including on long-running displays.
let lastMorning=today();
if(clock.format(Date.now())<'09:20')lastMorning='';
setInterval(()=>{
  if(lastMorning!==today()&&clock.format(Date.now())>='09:20'){
    lastMorning=today();fetchSnow();
  }else if(state.snow&&(day.date!==today()||Date.now()-Date.parse(snapshot.updated)>=72*3600000))updateSnow();
},60000);

function fetchDay(date){
  if(!cache.has(date)){
    const url=date===today()?'/api/himmel':'/api/himmel/'+date;
    const req=fetch(url).then(r=>{if(!r.ok)throw Error('Fehlende Tagesdaten');return r.json()})
      .then(d=>{if(d.date!==date)throw Error('Datum stimmt nicht');return d})
      .catch(e=>{cache.delete(date);throw e});
    if(cache.size>=18)cache.delete(cache.keys().next().value);
    cache.set(date,req);
  }
  return cache.get(date);
}
function contact(body,rise){
  const list=body.events.filter(e=>e.kind==='edge'&&e.up===rise);
  return rise?list[0]:list.at(-1);
}
function visible(b,t){
  return b.events.filter(e=>e.kind==='edge'&&e.t<=t).at(-1)?.up??b.visibleAtStart;
}
function sample(b){
  const i=(stamp-day.start)/60;
  const a=b.samples[Math.floor(i)],next=b.samples[Math.floor(i)+1]||a;
  return a.map((v,j)=>v+(i%1)*(j?next[j]-v:((next[j]-v+540)%360-180)));
}
function stop(){
  playing=false;following=false;
  $('#play use').setAttribute('href','#go');$('#play').ariaLabel='Abspielen';
}
function move(t){
  stamp=clamp(t,day.start,day.end-1);
  if(track)aim();
  request();
}
function aim(){
  const body=day[state.focus];
  let [az,alt]=sample(body);
  // Keep the selected time when looking at a track below the horizon.
  if(state.view==='orbit' && alt<0){
    [az,alt]=body.samples[body.peak];
  }
  state.yaw=az;
  if(state.view==='home')state.pitch=clamp(alt,-5,82);
  else if(state.view==='tech'){
    state.yaw=az-(state.w<760?26:52);
    state.pitch=24;state.dist=clamp(world.ridge(az).d*1.85,480,14000);
  }else{
    // Frame the upper arc together with the mountain skyline.
    const portrait=state.w<760&&state.h>610;
    state.elevation=clamp(alt*(portrait?.68:.56),0,89);
    state.fov=Math.max(state.fov,Math.min(105,alt*1.65));
  }
}
function reset(){
  if(state.globe)globe(false);
  track=false;detail=true;
  const mobile=innerWidth<760&&innerHeight>610;
  Object.assign(state,{elevation:null,yaw:mobile?198:179,pitch:mobile?10:15,dist:1850,fov:mobile?88:68});
  if(state.view==='home')state.pitch=9;
  if(state.view==='tech'){track=true;aim()}
  request();
}
function focus(key){
  if(state.globe)globe(false);
  state.focus=key;track=true;detail=true;
  aim();request();
}
function switchView(view){
  state.view=view;
  all('[data-view]').forEach(el=>el.classList.toggle('active',el.dataset.view===view));
  $('#analysis').hidden=view!=='tech';
  reset();
}
function band(){
  const canvas=$('#band'),width=canvas.clientWidth;
  canvas.width=width*2;canvas.height=80;
  const c=canvas.getContext('2d');c.scale(2,2);
  const duration=day.end-day.start;
  const grad=c.createLinearGradient(0,0,width,0);
  for(let i=0;i<day.sun.samples.length;i+=5){
    const alt=day.sun.samples[i][1];
    grad.addColorStop(i*60/duration,alt<-8?'#354468':alt<0?'#a97d87':alt<10?'#efad6e':'#ffe0a6');
  }
  c.fillStyle=grad;c.beginPath();c.roundRect(0,16,width,7,4);c.fill();
  for(const key of ['sun','moon']){
    const b=day[key];let start=b.visibleAtStart?day.start:null;
    c.fillStyle=palette[key];
    for(const e of [...b.events.filter(e=>e.kind==='edge'),{up:false,t:day.end}]){
      if(e.up)start=e.t;
      else if(start!==null){
        c.fillRect(width*(start-day.start)/duration,key==='sun'?9:27,width*(e.t-start)/duration,3);
        start=null;
      }
    }
  }
  const ticks=$('#ticks');ticks.replaceChildren();
  const step=width<530?6:3;
  for(let t=day.start;t<=day.end;t+=3600){
    const hour=t===day.end?24:Number(time(t).split(':')[0]);
    if(hour%step)continue;
    const span=document.createElement('span');span.style.left=100*(t-day.start)/duration+'%';
    span.textContent=String(hour).padStart(2,'0')+':00';ticks.append(span);
  }
}
async function load(date,how='keep'){
  if(!date||date<dateField.min||date>dateField.max){if(day)dateField.value=day.date;return}
  const token=++revision;stop();
  notice.hidden=false;notice.textContent='Tagesbahnen werden berechnet …';
  try{
    const next=await fetchDay(date);
    if(token!==revision)return;
    const previous=day?displayTime():'12:00';
    day=next;
    for(const body of [day.sun,day.moon]){
      body.peak=body.samples.reduce((best,p,i)=>p[1]>body.samples[best][1]?i:best,0);
    }
    state.month=Number(date.slice(5,7));
    updateSnow();
    if(how==='initial'||how==='now'){
      stamp=clamp(Date.now()/1000,day.start,day.end-1);
      following=true;
    }else{
      stamp=day.start+Math.max(0,day.sun.samples.findIndex((_,i)=>time(day.start+i*60)===previous))*60;
    }
    dateField.value=date;
    $('#dateLabel').textContent=title.format((day.start+3600*12)*1000);
    slider.max=day.end-day.start-1;
    for(const b of all('[data-contact]')){
      const [key,type]=b.dataset.contact.split('-'),e=contact(day[key],type==='rise');
      b.disabled=!e;b.querySelector('strong').textContent=e?time(e.t+30):'–';
      $('[data-time="'+b.dataset.contact+'"]').textContent=b.querySelector('strong').textContent;
      b.onclick=()=>{stop();move(e.t);focus(key)};
    }
    if(how==='initial')reset();
    if(state.view==='orbit'&&!state.globe&&!track&&sample(day.sun)[1]>31){
      state.yaw=sample(day.sun)[0]-12;state.elevation=29;state.fov=88;
    }
    if(track)aim();
    notice.hidden=true;band();request();
    for(const box of all('#compare input:checked'))compare(box);
  }catch{
    if(token!==revision)return;
    notice.textContent='Tagesdaten nicht verfügbar. Bitte erneut versuchen.';
    if(day)dateField.value=day.date;
  }
}
async function compare(box){
  const key=box.value,year=day.date.slice(0,4);
  comparisons.delete(key);request();
  if(!box.checked){box.parentNode.style.opacity=1;return;}
  // Keep the high summer track in the frame alongside the winter arc.
  if(!comparisons.size&&!state.globe){
    if(state.view==='tech')switchView('home');
    track=false;state.yaw=180;state.elevation=34;state.pitch=state.view==='home'?34:15;state.fov=101;request();
  }
  box.parentNode.style.opacity=.5;
  box.parentNode.setAttribute('aria-busy','true');
  try{
    const data=await fetchDay(year+'-'+key);
    if(box.checked&&day.date.startsWith(year))comparisons.set(key,data.sun);
  }catch{box.checked=false;$('#hint').textContent='Vergleichstag nicht verfügbar.'}
  finally{box.parentNode.style.opacity=1;box.parentNode.removeAttribute('aria-busy');request()}
}
function globe(enable){
  if(enable&&state.view!=='orbit')switchView('orbit');
  track=false;
  if(enable&&!state.globe){
    state.globe={tilt:27,yaw:state.yaw,scale:1,dx:0,dy:0};
    state.yaw=155;
    fitGlobe();
  }else if(!enable&&state.globe){
    state.yaw=state.globe.yaw;
    state.globe=null;
  }
  $('#atlas').classList.toggle('wide',enable);
  $('#whole').classList.toggle('active',enable);
  all('[data-view]').forEach(b=>b.classList.toggle('active',!enable&&b.dataset.view===state.view));
  $('#whole').setAttribute('aria-pressed',String(enable));
  $('#hint').textContent=enable?'24 Stunden · Freie Sicht durchgezogen · Verdeckt gestrichelt · Links ziehen zum Drehen · Rechts ziehen zum Verschieben':'Nach unten ziehen für den Blick in den Himmel · Scrollen zum Zoomen';
  request();
}
function fitGlobe(){
  if(!state.globe)return;
  const panel=$('#panel').getBoundingClientRect(),tools=$('#tools').getBoundingClientRect();
  const portrait=innerWidth<=760&&(innerHeight>610||innerWidth<610);
  const left=portrait?5:panel.right+8,right=tools.width>100?state.w-8:tools.left-5;
  const top=Math.max($('nav').getBoundingClientRect().bottom,tools.width>100?tools.bottom:0)+8;
  const bottom=(portrait?panel.top:$('#bottom').getBoundingClientRect().top)-6;
  const g=state.globe,base=Math.max(42,Math.min(right-left,bottom-top)/2-16);
  g.r=base*g.scale;
  g.cx=(left+right)/2+g.dx*base;
  g.cy=(top+bottom)/2+g.dy*base;
}
function sphere(){
  const {cx,cy,r}=state.globe;
  ctx.save();
  const glass=ctx.createRadialGradient(cx,cy,r*.5,cx,cy,r);
  glass.addColorStop(0,'#4a91c408');glass.addColorStop(1,'#86c3f333');
  dot([cx,cy],r,glass);
  ctx.strokeStyle='#aad9ff99';ctx.lineWidth=1;ctx.stroke();
  function grid(start,end,coord,color){
    ctx.beginPath();
    for(let i=start;i<=end;i+=3)ctx.lineTo(...world.projectSky(...coord(i)));
    ctx.strokeStyle=color;ctx.stroke();
  }
  for(let az=0;az<360;az+=30)grid(-90,90,alt=>[az,alt],'#a5d5ff28');
  for(let alt=-60;alt<=60;alt+=30)grid(0,360,az=>[az,alt],alt?'#addaff27':'#e4f2ffbd');
  ctx.font='600 12px system-ui';ctx.fillStyle='#f4f9ff';ctx.textAlign='center';
  for(const [i,label] of ['N','O','S','W'].entries()){
    const [x,y]=world.projectSky(i*90,0);
    ctx.fillText(label,cx+(x-cx)*(1+10/r),cy+(y-cy)*(1+10/r)+4);
  }
  ctx.restore();
}
function fullTrack(body,key){
  const primary=!!names[key];
  ctx.save();ctx.strokeStyle=palette[key];ctx.lineWidth=primary?2.6:1.5;
  ctx.shadowBlur=3;ctx.shadowColor='#061120';
  let lastPoint,solid=null,edge=0,lit=body.visibleAtStart;
  const events=body.events.filter(e=>e.kind==='edge');
  for(let i=0;i<body.samples.length;i++){
    const [az,alt]=body.samples[i],p=world.projectSky(az,alt);
    while(edge<events.length&&events[edge].t<=day.start+60*i)lit=events[edge++].up;
    if(lit!==solid){
      if(lastPoint)ctx.stroke();
      solid=lit;ctx.beginPath();ctx.setLineDash(lit?[]:[5,5]);
      ctx.globalAlpha=lit?1:.7;
      ctx.moveTo(...(lastPoint||p));
    }
    ctx.lineTo(...p);lastPoint=p;
  }
  ctx.stroke();ctx.restore();
  if(primary){
    const start=world.projectSky(...body.samples[0]),end=world.projectSky(...body.samples.at(-1));
    if(Math.hypot(start[0]-end[0],start[1]-end[1])>9){
      for(const p of [start,end]){dot(p,4,'#102032');dot(p,2.6,palette[key])}
    }
  }
}
function resize(){
  state.w=screen.clientWidth;state.h=screen.clientHeight;
  const r=Math.min(devicePixelRatio,1.7);
  screen.width=state.w*r;screen.height=state.h*r;ctx.setTransform(r,0,0,r,0,0);
  fitGlobe();world.resize(state.w,state.h,r);if(day){band();request()}
}
const point=(az,alt,r)=>world.project(direction(az,alt).multiplyScalar(r));
function path(body,key){
  if(state.globe)return fullTrack(body,key);
  let prev=null;
  const dashed=!names[key];
  ctx.save();ctx.lineWidth=dashed?1.6:2;ctx.strokeStyle=palette[key];
  ctx.shadowColor='#112033';ctx.shadowBlur=3;
  for(let i=0;i<body.samples.length;i+=2){
    const [az,alt,ridge]=body.samples[i],p=alt>=0?world.projectSky(az,alt):null;
    if(p&&prev&&Math.abs(p[0]-prev[0])<state.w/2){
      ctx.globalAlpha=dashed?.87:alt>ridge?.96:.48;
      if(!dashed&&alt>ridge||i%4===0){
        ctx.beginPath();ctx.moveTo(...prev);ctx.lineTo(...p);ctx.stroke();
      }
    }
    prev=p;
  }
  ctx.restore();
}
function tag(text,x,y,col='#fff'){
  ctx.save();ctx.font='600 12px system-ui';ctx.textAlign='center';
  const w=ctx.measureText(text).width+22;
  ctx.fillStyle='#0b1b2ce0';ctx.strokeStyle='#ffffff42';ctx.lineWidth=1;
  ctx.beginPath();ctx.roundRect(x-w/2,y-14,w,27,9);ctx.fill();ctx.stroke();
  ctx.fillStyle=col;ctx.fillText(text,x,y+4);ctx.restore();
}
function dot(p,r,c){
  ctx.beginPath();ctx.arc(...p,r,0,Math.PI*2);ctx.fillStyle=c;ctx.fill();
}
function orb(key,p,lit,illumination){
  if(!p)return;
  const [x,y]=p;
  if(x < -100||x>state.w+100||y< -100||y>state.h+100)return;
  const sun=key==='sun',r=sun?13:12;
  ctx.save();
  if(lit){
    const glow=ctx.createRadialGradient(x,y,0,x,y,sun?105:45);
    glow.addColorStop(0,sun?'#fff6ba':'#eefaff');
    glow.addColorStop(.2,sun?'#ffde8380':'#a2dcff77');glow.addColorStop(1,sun?'#ffde8300':'#a2dcff00');
    dot(p,sun?105:45,glow);
  }else ctx.globalAlpha=.52;
  dot(p,r,sun?'#fffce1':'#a9c4db');
  if(!sun){
    const side=day.moon.phase.startsWith('Abnehm')?-1:1;
    ctx.fillStyle='#192e4b';
    for(let j=-r;j<r;j++){
      const w=Math.sqrt(r*r-j*j);
      ctx.fillRect(x-side*w,y+j,side*w*2*(1-illumination/100),1.2);
    }
  }
  ctx.restore();
  if(state.view!=='tech')tag(names[key]+'  '+displayTime(),x,y-34,palette[key]);
}
function technique(key,vec){
  const [az,alt]=vec, ridge=world.ridge(az);
  const clear=alt>ridge.alt,trees=!clear&&alt>ridge.ground;
  const color=clear?'#60f0a0':trees?'#ffaf56':'#ff786e';
  const partial=!clear&&visible(day[key],stamp);
  const title=partial?'Rand sichtbar':clear?'Freie Sicht':trees?'Bewuchs / Bauten':'Gelände verdeckt';
  const origin=point(0,0,0),edge=point(az,ridge.alt,ridge.d/Math.cos(ridge.alt*Math.PI/180));
  const end=point(az,alt,Math.min(state.dist*1.1,21000));
  ctx.save();ctx.lineWidth=2.5;ctx.strokeStyle=color;
  if(origin&&end){
    ctx.beginPath();ctx.moveTo(...origin);ctx.lineTo(...end);ctx.stroke();
  }
  if(origin&&edge){
    ctx.setLineDash([5,4]);ctx.strokeStyle='#fff';ctx.lineWidth=1.6;ctx.beginPath();ctx.moveTo(...origin);ctx.lineTo(...edge);ctx.stroke();
    dot(edge,6,'#fff');dot(edge,4,color);tag('Sichtkante',edge[0],edge[1]-23);
    hit=edge;
  }
  ctx.restore();
  const info=$('#analysis');
  info.innerHTML='<b style="color:'+color+'">'+names[key]+' · '+title+'</b>'+
    [['Azimut',deg(az)],['Mittelpunkt',deg(alt)],['Sichtkante',deg(ridge.alt)],...(detail?[['Entfernung',Math.round(ridge.d).toLocaleString('de-CH')+' m'],['Höhe ü. M.',Math.round(ridge.z).toLocaleString('de-CH')+' m']]:[])].map(([a,b])=>'<div>'+a+'<span>'+b+'</span></div>').join('');
}
function displayTime(){return time(Math.min(day.end-1,stamp+(following?0:30)))}
function request(){if(!frame)frame=requestAnimationFrame(render)}
function render(now){
  frame=null;
  if(!world||!day)return;
  if(playing){
    const dt=clamp((now-last)/1000,0,1);
    stamp+=dt*3600;
    last=now;if(stamp>=day.end){stamp=day.end-1;stop()}
    if(track)aim();
  }
  const bodies={sun:sample(day.sun),moon:sample(day.moon)};
  updateLayers(stamp);
  world.draw(state,bodies.sun,stamp);
  ctx.clearRect(0,0,state.w,state.h);
  $('#time').textContent=displayTime();slider.value=Math.floor(stamp-day.start);slider.setAttribute('aria-valuetext',displayTime());
  $('#north svg').style.transform='rotate('+(-state.yaw)+'deg)';
  if(state.globe)sphere();
  for(const [key,body] of comparisons)path(body,key);
  for(const key of ['sun','moon']){
    const b=day[key],a=bodies[key],lit=visible(b,stamp);
    const card=$('#'+key+'Card');
    card.querySelector('.degrees').textContent=deg(a[1]);
    card.querySelector('.status').textContent=(lit?'Sichtbar':'Verdeckt')+(key==='moon'?' · '+Math.round(a[3])+' % beleuchtet':' · '+deg(a[0])+' Azimut');
    path(b,key);
    if(state.globe){
      const p=world.projectSky(a[0],a[1]);
      dot(p,10,"#101c34");dot(p,8,palette[key]);dot(p,4,lit?"#fff":"#233345");
    }else if(a[1]>=0)orb(key,world.projectSky(a[0],a[1]),lit,a[3]);
    else if(state.view==='orbit'&&track&&state.focus===key){
      const [az,alt]=b.samples[b.peak],p=world.projectSky(az,alt);
      if(p&&alt>=0)tag((key==='moon'?'Mondbahn':'Sonnenbahn')+' · '+time(day.start+b.peak*60),p[0],p[1]-24,palette[key]);
    }
  }
  if(state.layers.peaks)drawPeaks(world,state,bodies);
  hit=null;
  if(state.view==='tech')technique(state.focus,bodies[state.focus]);
  if(state.view!=='home'){
    const orig=point(0,0,0);
    if(orig){
      dot(orig,10,'#ffce7955');dot(orig,5,'#fff');dot(orig,3,'#e58a27');
      if(!state.globe&&!state.buildings)tag('Haus · 1’342 m',orig[0],orig[1]+28);
    }
  }
  if(playing)request();
}
function controls(){
  all('[data-view]').forEach(b=>b.onclick=()=>switchView(b.dataset.view));
  all('[data-focus]').forEach(b=>b.onclick=()=>focus(b.dataset.focus));
  all('#compare input').forEach(box=>box.onchange=()=>compare(box));
  $('#day').onchange=()=>load(dateField.value);
  for(const [k,offset] of [['prev',-1],['next',1]])$('#'+k).onclick=()=>load(new Date(Date.parse(day.date)+offset*86400000).toISOString().slice(0,10));
  $('#now').onclick=()=>load(today(),'now');
  $('#play').onclick=()=>{
    if(playing)stop();
    else{
      if(stamp>=day.end-1)stamp=day.start;
      following=false;playing=true;last=performance.now();
      $('#play use').setAttribute('href','#pause');$('#play').ariaLabel='Pausieren';request();
    }
  };
  slider.oninput=()=>{stop();move(day.start+Number(slider.value))};
  $('#whole').onclick=()=>globe(true);
  const expand=$('#expandTimes');
  expand.onclick=()=>expand.setAttribute('aria-expanded',String(expand.getAttribute('aria-expanded')!=='true'));
  world.loadBuildings().then(()=>{state.buildings=true;request()})
    .catch(error=>console.warn('Gebäudemodelle nicht verfügbar',error));
  const bottom=$('#bottom');
  new ResizeObserver(()=>{
    $('#panel').style.setProperty('--timeline-height',bottom.offsetHeight+'px');
  }).observe(bottom);
  new ResizeObserver(()=>{if(state.globe){fitGlobe();request()}}).observe($('#panel'));
  $('#north').onclick=()=>{track=false;state.yaw=0;request()};
  $('#help').onclick=()=>$('#info').showModal();
  $('#close').onclick=()=>$('#info').close();
  function transformGlobe(start,scale,x,y,moveX=0,moveY=0){
    const g=state.globe;
    g.scale=clamp(scale,.5,5);
    // Keep the point under the initial gesture centre under the moving fingers.
    const delta=start.scale-g.scale,limit=Math.max(0,g.scale-1);
    g.dx=clamp(start.dx+(delta*(x-start.cx)+moveX*start.scale)/start.r,-limit,limit);
    g.dy=clamp(start.dy+(delta*(y-start.cy)+moveY*start.scale)/start.r,-limit,limit);
    fitGlobe();request();
  }
  function zoom(f,x,y){
    track=false;
    const g=state.globe;
    if(g){
      transformGlobe({...g},g.scale/f,x??g.cx,y??g.cy);
      return;
    }
    if(state.view==='home')state.fov=clamp(state.fov*f,18,100);
    else state.dist=clamp(state.dist*f,60,12500);
    request();
  }
  $('#plus').onclick=()=>zoom(.75);$('#minus').onclick=()=>zoom(1.33);
  screen.onwheel=e=>{e.preventDefault();zoom(Math.exp(e.deltaY*.001),e.clientX,e.clientY)};
  const fingers=new Map();
  const separation=()=>{const [a,b]=fingers.values();return Math.max(2,Math.hypot(a[0]-b[0],a[1]-b[1]))};
  let pinch;
  const midpoint=()=>{
    const [a,b]=fingers.values();
    return [(a[0]+b[0])/2,(a[1]+b[1])/2];
  };
  screen.oncontextmenu=e=>{if(state.globe)e.preventDefault()};
  screen.onpointerdown=e=>{
    screen.setPointerCapture(e.pointerId);fingers.set(e.pointerId,[e.clientX,e.clientY]);
    if(state.globe&&fingers.size===2){
      const [x,y]=midpoint();
      pinch={start:{...state.globe},distance:separation(),x,y};
    }
    if(hit&&Math.abs(e.clientX-hit[0])<44&&Math.abs(e.clientY-hit[1]+12)<32){detail=!detail;request()}
  };
  screen.onpointermove=e=>{
    const p=fingers.get(e.pointerId);if(!p)return;
    const old=fingers.size===2?separation():0;
    fingers.set(e.pointerId,[e.clientX,e.clientY]);track=false;
    if(old){
      const [x,y]=midpoint();
      if(state.globe&&pinch){
        const {start,distance,x:x0,y:y0}=pinch;
        transformGlobe(start,start.scale*separation()/distance,x0,y0,x-x0,y-y0);
      }else zoom(old/separation(),x,y);
    }else if(state.globe&&e.pointerType==='mouse'&&((e.buttons&2)||e.shiftKey)){
      const g=state.globe;
      transformGlobe({...g},g.scale,g.cx,g.cy,e.clientX-p[0],e.clientY-p[1]);
    }else{
      const home=state.view==='home';
      state.yaw=(state.yaw-(e.clientX-p[0])*(home?.13:.24)+360)%360;
      const dy=e.clientY-p[1];
      if(state.globe)state.globe.tilt=clamp(state.globe.tilt+dy*.23,4,87);
      else if(state.view==='orbit'){
        const angle=(state.elevation??world.lookAngle())+dy*clamp(state.fov/state.h*1.5,.10,.24);
        state.elevation=clamp(angle,-82,89);
        // Raise the viewpoint again when looking down into the valley.
        if(dy)state.pitch=clamp(13-state.elevation,10,82);
      }else state.pitch=clamp(state.pitch+dy*.17,home?-48:5,82);
      request();
    }
  };
  screen.onlostpointercapture=screen.onpointercancel=screen.onpointerup=e=>{
    fingers.delete(e.pointerId);
    if(fingers.size<2)pinch=null;
  };
  addEventListener('resize',resize);
  document.addEventListener('visibilitychange',()=>{last=performance.now()});
  setInterval(()=>{if(following){if(day.date!==today())load(today(),'now');else move(Date.now()/1000)}},5000);
}
const updateLayers=setup(state,request),drawPeaks=summits(ctx,request);
try{
  const response=await fetch('/himmel/relief.bin');
  if(!response.ok)throw Error('Geländedaten fehlen');
  world=terrain(await response.arrayBuffer(),$('#scene'),request);
  resize();await load(today(),'initial');if(day)controls();
}catch(e){
  notice.hidden=false;notice.textContent='3D-Ansicht konnte nicht starten. Bitte WebGL 2 aktivieren und die Seite neu laden.';
  console.error(e);
}
