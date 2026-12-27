const $=s=>document.querySelector(s);
export function setup(state,request){
  const box=$('#layers'),button=$('#layerButton');
  const prefs=state.layers={};
  let saved={},data,pending,retry=0,last='';
  try{saved=JSON.parse(localStorage.getItem('atlas.layers.1'))||{}}catch{}
  for(const el of box.querySelectorAll('input')){
    if(el.name!=='preview'&&typeof saved[el.name]==='boolean')el.checked=saved[el.name];
    prefs[el.name]=el.checked;
    el.onchange=()=>{
      prefs[el.name]=el.checked;
      try{localStorage.setItem('atlas.layers.1',JSON.stringify(prefs))}catch{}
      last='';request();
    };
  }
  button.onclick=()=>box.showModal();
  box.addEventListener('click',e=>{
    if(e.target===box&&!box.matches(':hover'))box.close();
  });
  function weather(){
    if(pending||Date.now()<retry)return;
    retry=Date.now()+3600000;
    pending=fetch('/api/atmosphaere',{signal:AbortSignal.timeout(10000)})
      .then(r=>{if(!r.ok)throw Error();return r.json()})
      .then(d=>{data=d.hourly})
      .catch(()=>{data=null;retry=Date.now()+300000})
      .finally(()=>{pending=null;last='';request()});
  }
  return stamp=>{
    const {clouds,fog,preview}=prefs;
    const hour=Math.floor(stamp/3600)*3600;
    if((clouds||fog)&&!preview&&!state.globe)weather();
    const key=hour+' '+!!state.globe;
    if(key===last)return;
    last=key;
    const i=data?.time.indexOf(hour)??-1,info=$('#airStatus');
    state.air=null;
    $('#layerButton span').textContent=preview&&(clouds||fog)&&!state.globe?'Demo':'Ebenen';
    if(!clouds&&!fog){info.textContent='Wolken und Nebel sind ausgeschaltet.';return}
    if(state.globe){info.textContent='Wolken und Nebel sind nur in der Landschaft sichtbar.';return}
    if(!preview&&i<0){
      info.textContent=pending?'Wetterdaten werden geladen …':'Keine Wetterdaten für diese Stunde. Nutze die Vorschau für eine Beispielszene.';
      return;
    }
    const val=k=>data?.[k]?.[i],pct=k=>(val('cloud_cover_'+k)??0)/100;
    const t=val('temperature_2m'),dew=val('dew_point_2m'),v=val('visibility');
    const base=preview?900:Number.isFinite(t)&&Number.isFinite(dew)?Math.min(2200,Math.max(60,125*(t-dew))):700;
    const mist=preview ? .9:[45,48].includes(val('weather_code'))?1:Number.isFinite(v)?Math.max(0,1-v/1500):0;
    state.air={base,low:clouds?(preview ? .58:pct('low')):0,mid:clouds?(preview ? .23:pct('mid')):0,
      high:clouds?(preview ? .1:pct('high')):0,fog:fog?mist:0};
    const time=new Date(hour*1000).toLocaleString('de-CH',{timeZone:'Europe/Zurich',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
    info.textContent=preview?'Vorschau mit beispielhafter Bewölkung und Talnebel.':
      time+' · '+[clouds?'Bewölkung tief / mittel / hoch '+['low','mid','high'].map(k=>val('cloud_cover_'+k)??'–').join(' / ')+' %':'',
        fog?(mist?'Talnebel geschätzt':'Kein Nebel dargestellt'):''].filter(Boolean).join(' · ');
  };
}
