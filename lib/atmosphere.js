const axios=require('axios');
let data, expiry=0, pending;
async function atmosphere(){
  if(Date.now()<expiry)return data;
  if(!pending)pending=axios.get('https://api.open-meteo.com/v1/forecast',{
    timeout:7500,params:{latitude:46.966,longitude:9.183,elevation:1342,
      timeformat:'unixtime',timezone:'Europe/Zurich',forecast_days:5,
      hourly:'cloud_cover_low,cloud_cover_mid,cloud_cover_high,temperature_2m,dew_point_2m,visibility,weather_code'}
  }).then(r=>{
    const h=r.data.hourly;
    if(!h?.time?.length||!h.cloud_cover_low.some(Number.isFinite))throw Error('Missing forecast');
    data={hourly:h,updated:Date.now()};
    expiry=Date.now()+3600000;
    return data;
  }).catch(()=>{
    expiry=Date.now()+300000;
    if(!data||Date.now()-data.updated>6*3600000)data=null;
    return data;
  }).finally(()=>{pending=null});
  return pending;
}
module.exports=atmosphere;
