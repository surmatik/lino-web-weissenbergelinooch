import * as T from './three.module.min.js';
const rad=Math.PI/180, lat=46.965808*rad,lon=9.183470;
const sin=Math.sin,cos=Math.cos;

// Hipparcos ICRS at epoch J1991.25. Proper motion (mas/yr), then precession
// from J2000 to the mean equator and equinox of the selected day.
export function equatorial(ra,dec,pmRA,pmDE,d){
  const t=d/36525,k=rad/3600,years=8.75+d/365.25;
  const zeta=(2306.2181+.30188*t+.017998*t*t)*t*k;
  const z=(2306.2181+1.09468*t+.018203*t*t)*t*k;
  const theta=(2004.3109-.42665*t-.041833*t*t)*t*k;
  const a=ra*rad+pmRA*years*k/1000/cos(dec*rad)+zeta;
  const b=dec*rad+pmDE*years*k/1000;
  const x=cos(theta)*cos(b)*cos(a)-sin(theta)*sin(b),y=cos(b)*sin(a);
  return [x*cos(z)-y*sin(z),x*sin(z)+y*cos(z),sin(theta)*cos(b)*cos(a)+cos(theta)*sin(b)];
}
export function horizontal(d){
  const t=d/36525;
  const angle=(280.46061837+360.98564736629*d+.000387933*t*t-t*t*t/38710000+lon)%360*rad;
  const c=cos(angle),s=sin(angle),u=sin(lat),v=cos(lat);
  return new T.Matrix4().set(-s,c,0,0,v*c,v*s,u,0,u*c,u*s,-v,0,0,0,0,1);
}

export async function stars(scene){
  const response=await fetch('/himmel/hip.bin');
  if(!response.ok)throw Error('Sternkatalog fehlt');
  const data=new Float32Array(await response.arrayBuffer()),n=data.length/6;
  if(n!==8785)throw Error('Ungültiger Sternkatalog');
  const geo=new T.BufferGeometry(),pos=new T.BufferAttribute(new Float32Array(n*3),3);
  const colors=new Float32Array(n*3),mags=new Float32Array(n);
  for(let i=0;i<n;i++){
    mags[i]=data[6*i+2];
    const bv=data[6*i+3];
    new T.Color(0xf6faff).lerp(new T.Color(bv<.35?0x86baff:0xffac6a),Math.min(1,Math.abs(bv-.35)/(bv<.35?.8:1.6))).toArray(colors,i*3);
  }
  geo.setAttribute('position',pos);
  geo.setAttribute('tint',new T.BufferAttribute(colors,3));
  geo.setAttribute('mag',new T.BufferAttribute(mags,1));
  const uniforms={brightness:{value:0},ratio:{value:1}};
  const mat=new T.ShaderMaterial({
    uniforms,transparent:true,blending:T.AdditiveBlending,depthWrite:false,
    vertexShader:`attribute vec3 tint;attribute float mag;uniform float ratio,brightness;
      varying vec3 rgb;
      void main(){
        vec3 ray=mat3(modelMatrix)*position;
        float flux=pow(2.,-.68*(mag-1.));
        rgb=tint*brightness*min(1.4,.11+flux)*smoothstep(-.01,.18,ray.y);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position*39000.,1.);
        gl_PointSize=ratio*(2.5+max(0.,5.-mag)*.85);
      }`,
    fragmentShader:`varying vec3 rgb;
      void main(){
        float d=length(gl_PointCoord-.5);
        gl_FragColor=vec4(rgb*(exp(-48.*d*d)+.12*exp(-12.*d*d)),1.);
        #include <colorspace_fragment>
      }`
  });
  const points=new T.Points(geo,mat);
  points.frustumCulled=false;points.renderOrder=1;points.visible=false;scene.add(points);
  let epoch;
  return (camera,stamp,alt,enabled,ratio)=>{
    points.visible=enabled&&alt<-3;
    if(!points.visible)return;
    const days=stamp/86400-10957.5;
    if(epoch!==Math.floor(days)){
      epoch=Math.floor(days);
      for(let i=0;i<n;i++){
        const j=6*i;
        pos.setXYZ(i,...equatorial(data[j],data[j+1],data[j+4],data[j+5],epoch));
      }
      pos.needsUpdate=true;
    }
    points.position.copy(camera.position);
    points.setRotationFromMatrix(horizontal(days));
    uniforms.brightness.value=Math.pow(Math.min(1,(-alt-3)/11),3);
    uniforms.ratio.value=ratio;
  };
}
