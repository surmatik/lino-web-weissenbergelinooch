import {lighting} from './relief-light.js?v=peaks1';
import {stars} from './stars.js';
import {atmosphere} from './air.js';
import * as T from './three.module.min.js';
import {village} from './village.js';
const globeRadius=8500;
const rad=Math.PI/180,clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
const size=641,n=size*size, height=1344;
export const direction=(az,alt)=>new T.Vector3(Math.sin(az*rad)*Math.cos(alt*rad),Math.sin(alt*rad),-Math.cos(az*rad)*Math.cos(alt*rad));
const vec=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
export function terrain(buffer,container,request){
  const axis=new Float32Array(buffer,0,size),elev=new Uint16Array(buffer,4*size,n),forest=new Uint8Array(buffer,4*size+2*n,n);
  const profile=new Uint16Array(buffer.slice(4*size+3*n));
  const scene=new T.Scene(), camera=new T.PerspectiveCamera(65,1,.25,62000);
  const wide=new T.OrthographicCamera(-1,1,1,-1,1,62000);
  let active=camera,showVillage,disc;
  function drawGlobe(state){
    const {cx,cy,r,tilt}=state.globe,unit=globeRadius/r;
    Object.assign(wide,{left:-cx*unit,right:(state.w-cx)*unit,top:cy*unit,bottom:(cy-state.h)*unit});
    wide.position.copy(direction(state.yaw,-tilt)).multiplyScalar(-30000);
    wide.lookAt(0,0,0);
    wide.updateProjectionMatrix();
    wide.updateMatrixWorld();
    if(!disc){
      const ids=[],src=geometry.index.array;
      for(let i=0;i<src.length;i+=3){
        const k=src[i];
        if(pos.getX(k)**2+pos.getZ(k)**2<6600**2)ids.push(src[i],src[i+1],src[i+2]);
      }
      disc=new T.BufferGeometry();
      for(const key of ['position','normal','color'])disc.setAttribute(key,geometry.getAttribute(key));
      disc.setIndex(ids);
    }
    land.geometry=disc;
    scene.fog.density=0;
    ambient.intensity=2;
    active=wide;
  }
  const renderer=new T.WebGLRenderer({antialias:true,powerPreference:'high-performance',alpha:true});
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);
  const geometry=new T.PlaneGeometry(1,1,size-1,size-1);
  const pos=geometry.getAttribute('position');
  const colors=new Float32Array(n*3),colorAttr=new T.BufferAttribute(colors,3);
  let rand=39187;
  const random=()=>((rand=Math.imul(1664525,rand)+1013904223|0)>>>0)/4294967296;
  const trees=[];
  for(let i=0;i<n;i++){
    const x=axis[i%size],z=axis[Math.floor(i/size)],h=elev[i]/10-height-(x*x+z*z)/14646000;
    pos.setXYZ(i,x,h,z);
    if(forest[i]>4 && x*x+z*z<3200**2 && random()>.22){
      trees.push([x,h,z,Math.min(35,forest[i])]);
    }
  }
  geometry.computeVertexNormals();
  const normal=geometry.getAttribute('normal');
  geometry.setAttribute('color',colorAttr);
  const land=new T.Mesh(geometry,new T.MeshLambertMaterial({vertexColors:true}));
  land.receiveShadow=land.castShadow=true;
  scene.add(land);
  // Crown locations and heights are sampled from surface minus bare terrain.
  const conifers=new T.InstancedMesh(new T.ConeGeometry(1,1,5),new T.MeshLambertMaterial({color:0xffffff}),trees.length);
  const tree=new T.Object3D(),color=new T.Color();
  trees.forEach(([x,y,z,h],i)=>{
    tree.position.set(x,y+h*.38,z);tree.scale.set(h*.22,h*1.25,h*.22);
    tree.rotation.y=random()*6;tree.updateMatrix();conifers.setMatrixAt(i,tree.matrix);
    conifers.setColorAt(i,color.setHex(0x20473b).multiplyScalar(.6+random()*.65));
  });
  conifers.receiveShadow=true;
  scene.add(conifers);
  // Small symbolic chalet at the measured origin. Hidden for the eye-level camera.
  const house=new T.Group();
  function box(w,h,d,y,c,angle=0,x=0){
    const m=new T.Mesh(new T.BoxGeometry(w,h,d),new T.MeshLambertMaterial({color:c}));
    m.position.set(x,y,0);m.rotation.z=angle;house.add(m);
  }
  box(9,6,11,1,0xead6ad);box(6,.45,12,5.2,0x884831,-.48,2.55);box(6,.45,12,5.2,0x884831,.48,-2.55);
  scene.add(house);
  const ambient=new T.HemisphereLight(0xc5dcff,0x83939b,1.8);
  const light=new T.DirectionalLight(0xffedc9,2);
  light.castShadow=true;
  scene.add(ambient,light,light.target);
  scene.fog=new T.FogExp2(0xb6d0e3,.000102);
  const sky=new T.Mesh(new T.SphereGeometry(45000,40,22),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,uniforms:{sun:{value:vec()},high:{value:new T.Color()},low:{value:new T.Color()},day:{value:1}},
    vertexShader:`varying vec3 dir;
      void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 dir;uniform vec3 sun,high,low;uniform float day;
      void main(){
        vec3 ray=normalize(dir);
        vec3 c=mix(low,high,smoothstep(-.09,.7,ray.y));
        float facing=max(0.,dot(ray,sun));
        c+=day*vec3(1.,.66,.31)*(.26*pow(facing,9.)+.42*pow(facing,80.));
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`
  }));
  sky.renderOrder=-10;scene.add(sky);
  const shadows=lighting(scene,renderer,light,land,request),air=atmosphere();
  let starField;
  stars(scene).then(update=>{starField=update;request()}).catch(()=>{
    document.querySelector('#starStatus').textContent='Sternkatalog nicht verfügbar.';
  });
  let season;
  function paint(month,curve){
    const key=curve||month;
    if(season===key)return;
    season=key;
    function cover(h){
      if(h<=curve[0][0])return curve[0][1];
      for(let j=1;j<curve.length;j++){
        const [b,v]=curve[j];
        if(h<=b){
          const [a,u]=curve[j-1];
          return u+(v-u)*(h-a)/(b-a);
        }
      }
      return curve[curve.length-1][1];
    }
    const line=[0,1150,1150,1460,1830,2270,2530,2810,2870,2620,2250,1800,1250][month];
    const snow=new T.Color('#ecf4fc'),grass=new T.Color('#84955e'),rock=new T.Color('#827d79'),woods=new T.Color('#294e40');
    rand=48354;
    for(let i=0;i<n;i++){
      const y=elev[i]/10,s=normal.getY(i),r=random();
      color.copy(rock).lerp(grass,clamp((s-.57)*3)*clamp((2450-y)/410));
      // Local +Z is south. South-facing slopes retain less snow.
      const fraction=curve?cover(y-125*normal.getZ(i)+60*(r-.5)):clamp((y-line+90*r)/290);
      color.lerp(snow,fraction*clamp((s-.34)*2.4));
      if(forest[i]>3)color.lerp(woods,clamp(forest[i]/11,.48,.9));
      color.multiplyScalar(.82+.30*r).toArray(colors,3*i);
    }
    colorAttr.needsUpdate=true;
  }
  function minPitch(yaw,dist){
    // Keep the camera and its line of sight above steep valley walls.
    let floor=4;
    const v=direction(yaw+180,0);
    function index(x){
      let lo=0,hi=size-1;
      while(hi-lo>1){const mid=(lo+hi)>>1;if(axis[mid]<x)lo=mid;else hi=mid}
      return x-axis[lo]<axis[hi]-x?lo:hi;
    }
    for(let d=Math.min(55,dist*.5);d<=dist+1;d+=Math.max(1,d*.012)){
      const i=index(v.z*d)*size+index(v.x*d);
      const h=pos.getY(i)+forest[i]+Math.min(150,d*.065);
      floor=Math.max(floor,Math.atan2(h,d)/rad);
    }
    return Math.min(floor,75);
  }
  function draw(state,sun,stamp){
    const {view,yaw,pitch,dist,fov,w,h,month}=state;
    paint(month,state.snow);
    const home=view==='home';
    camera.fov=fov;camera.aspect=w/h;
    camera.near=home?.15:Math.max(.4,dist/3000);
    camera.updateProjectionMatrix();
    const tilt=home?pitch:Math.max(pitch,minPitch(yaw,dist));
    const gaze=direction(yaw,home?pitch:-tilt);
    if(home)camera.position.set(0,0,0);
    else camera.position.copy(gaze).multiplyScalar(-dist);
    const offset=home?0:state.buildings&&view==='orbit'&&dist<600?(w<760&&h>610?-6:3):(w<760&&h>610?10:view==='tech'?9:13);
    // Only the camera position must clear the terrain. Looking up is independent.
    const elevation=view==='orbit' && state.elevation!=null ? state.elevation : home?pitch:-tilt+offset;
    camera.lookAt(camera.position.clone().add(direction(yaw,elevation)));
    camera.updateMatrixWorld();
    house.visible=!home&&!state.buildings;
    showVillage?.(state.buildings,home);
    conifers.visible=!state.globe&&(dist<7500||home);
    const sd=direction(...sun),day=clamp((sun[1]+10)/15),warm=clamp(1-Math.abs(sun[1])/23);
    light.position.copy(sd).multiplyScalar(26500);
    light.intensity=clamp(sun[1]/5)*3.3;
    light.color.set('#fff4d8').lerp(color.set('#ffb784'),warm);
    ambient.intensity=.45+day*1.02;
    ambient.color.set('#7499d3').lerp(color.set('#c1d9ff'),day);
    const u=sky.material.uniforms;
    u.day.value=day;u.sun.value.copy(sd);
    u.high.value.set('#070d25').lerp(color.set('#27629b'),day);
    u.low.value.set('#354e74').lerp(color.set('#d1ebfa'),day).lerp(color.set('#ffaf7a'),warm*.85);
    scene.fog.color.copy(u.low.value).lerp(color.set('#95b6dc'),day*.42);
    scene.fog.density=.000107*clamp(3100/dist,.38,1);
    sky.position.copy(camera.position);
    sky.visible=!state.globe;
    if(state.globe)drawGlobe(state);
    else{active=camera;land.geometry=geometry}
    shadows(state,sd,sun[1],stamp);
    starField?.(camera,stamp,sun[1],!state.globe,renderer.getPixelRatio());
    air(renderer,scene,active,state,day,sd);
  }
  // Interpolate on the same two triangles as the drawn PlaneGeometry.
  function cell(x){
    let a=0,b=size-1;
    while(b-a>1){const m=(a+b)>>1;if(axis[m]<=x)a=m;else b=m}
    return a;
  }
  function surface(x,z){
    const i=cell(x),j=cell(z),k=j*size+i;
    const u=(x-axis[i])/(axis[i+1]-axis[i]),v=(z-axis[j])/(axis[j+1]-axis[j]);
    return u+v<=1?pos.getY(k)*(1-u-v)+pos.getY(k+1)*u+pos.getY(k+size)*v:
      pos.getY(k+size+1)*(u+v-1)+pos.getY(k+1)*(1-v)+pos.getY(k+size)*(1-u);
  }
  function peakPoint(x,z){
    if(active===wide&&Math.hypot(x,z)>6500)return null;
    const y=surface(x,z)+2,point=vec(x,y,z),q=point.clone().project(active);
    if(Math.abs(q.z)>1||Math.abs(q.x)>1||Math.abs(q.y)>1)return null;
    const eye=active===wide?active.position.clone().add(point):active.position;
    const dist=Math.hypot(eye.x-x,eye.z-z);
    for(let m=6;m<dist-2;){
      const t=m/dist,px=x+t*(eye.x-x),pz=z+t*(eye.z-z);
      if(active===wide&&Math.hypot(px,pz)>6600)break;
      if(surface(px,pz)>y+t*(eye.y-y)+1)return null;
      m+=Math.min(34,4+.004*Math.hypot(px,pz));
    }
    return [(q.x+1)*container.clientWidth/2,(1-q.y)*container.clientHeight/2];
  }
  return {
    peakPoint,
    async loadBuildings(){
      if(!showVillage){
        showVillage=await village(scene,trees,conifers);
        shadows.prepareVillage();
      }
    },
    draw,resize(w,h,ratio){renderer.setPixelRatio(ratio);renderer.setSize(w,h)},
    ridge(az){
      const k=(Math.round((az+360)*20)%7200)*4;
      return {alt:profile[k]/100,d:profile[k+1],z:profile[k+2]/10,ground:profile[k+3]/100};
    },
    lookAngle(){return Math.asin(camera.getWorldDirection(vec()).y)/rad},
    projectSky(az,alt){
      if(active===wide)return this.project(direction(az,alt).multiplyScalar(globeRadius));
      // Stars and celestial tracks have a direction but no orbital-camera parallax.
      return this.project(direction(az,alt).multiplyScalar(40000).add(camera.position));
    },
    project(point){
      const q=point.clone().project(active);
      return q.z<-1||q.z>1?null:[(q.x+1)*container.clientWidth/2,(1-q.y)*container.clientHeight/2];
    }
  };
}
