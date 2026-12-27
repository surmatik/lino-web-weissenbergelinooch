import * as T from './three.module.min.js';

function noise(){
  const n=512,values=new Float32Array(n*n);
  let seed=7892;
  for(let m=8;m<=256;m*=2){
    const a=Float32Array.from({length:m*m},()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296);
    for(let i=0;i<n*n;i++){
      const x=(i%n)*m/n,y=Math.floor(i/n)*m/n;
      const xx=Math.floor(x),yy=Math.floor(y);
      const f=t=>t*t*(3-2*t),u=f(x-xx),v=f(y-yy);
      const get=(dx,dy)=>a[((yy+dy)%m)*m+(xx+dx)%m];
      values[i]+=((get(0,0)*(1-u)+get(1,0)*u)*(1-v)+(get(0,1)*(1-u)+get(1,1)*u)*v)*.427*(8/m)**.72;
    }
  }
  const texture=new T.DataTexture(Uint8Array.from(values,v=>Math.min(255,v*255)),n,n,T.RedFormat);
  texture.wrapS=texture.wrapT=T.RepeatWrapping;
  texture.magFilter=T.LinearFilter;texture.minFilter=T.LinearMipmapLinearFilter;
  texture.generateMipmaps=true;texture.needsUpdate=true;
  return texture;
}
// Integrate the density along each camera ray only up to the nearest opaque
// surface. In particular the fog cannot show through the front of a ridge.
export function atmosphere(){
  const screen=new T.Scene(),ortho=new T.OrthographicCamera(-1,1,1,-1,0,1);
  const size=new T.Vector2();
  let target,u;
  function init(){
    target=new T.WebGLRenderTarget(1,1,{depthTexture:new T.DepthTexture(1,1),samples:2});
    u={field:{value:noise()},picture:{value:target.texture},depthMap:{value:target.depthTexture},
       inverseProjection:{value:null},world:{value:null},base:{value:0},day:{value:0},
       amounts:{value:new T.Vector4()},sunDir:{value:null}};
    const material=new T.ShaderMaterial({depthTest:false,depthWrite:false,uniforms:u,
      vertexShader:`varying vec2 st;
        void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}`,
      fragmentShader:`varying vec2 st;
        uniform sampler2D field,picture,depthMap;
        uniform mat4 inverseProjection,world;
        uniform vec4 amounts;
        uniform float day,base;
        uniform vec3 sunDir;
        vec3 origin,ray;
        float finish,jitter;
        vec3 integrate(vec3 bg,float bottom,float height,float cover,float seed,int count){
          if(cover<.01)return bg;
          float slope=abs(ray.y)<.0001?.0001:ray.y;
          vec2 cuts=(vec2(bottom,bottom+height)-origin.y)/slope;
          float start=max(0.,min(cuts.x,cuts.y)),end=min(finish,max(cuts.x,cuts.y));
          if(end<=start)return bg;
          float stride=(end-start)/float(count);
          float optical=0.,light=0.;
          bool fog=seed==0.;
          for(int i=0;i<14;i++){
            if(i>=count)break;
            float distanceAlong=start+(float(i)+jitter)*stride;
            vec3 p=origin+ray*distanceAlong;
            float h=(p.y-bottom)/height;
            vec2 uv=p.xz/14200.+seed+vec2(.039,.026)*h;
            float n=.69*textureLod(field,uv,0.).r+.22*textureLod(field,uv*3.3-h*.06,0.).r+.09*textureLod(field,uv*9.+h*.15,0.).r;
            float edge=mix(.74,.24,cover)+(fog?.08:0.)+pow(abs(h-.5)*2.,2.)*.24;
            float density=smoothstep(edge-.075,edge+.1,n)*smoothstep(0.,.13,min(h,1.-h));
            density*=1.-smoothstep(14000.,30000.,distanceAlong);
            float weight=density*stride/height*(fog?2.55:2.1);
            light+=weight*clamp(.24+.77*h+.6*(.5-n)+(fog?.10:0.),.08,1.);
            optical+=weight;
          }
          float glow=pow(max(0.,dot(sunDir,ray)),6.);
          vec3 color=mix(vec3(.26,.34,.46),vec3(.995,.99,.97),light/max(optical,.0001));
          color=(color+vec3(.19,.13,.08)*glow*(fog?.22:1.))*(.021+.97*day);
          return mix(bg,color,1.-exp(-optical));
        }
        void main(){
          vec4 p=inverseProjection*vec4(st*2.-1.,texture2D(depthMap,st).r*2.-1.,1.);
          vec3 delta=mat3(world)*(p.xyz/p.w);
          finish=min(length(delta),30000.);
          origin=world[3].xyz;ray=normalize(delta);
          jitter=.25+.5*fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))));
          vec3 rgb=texture2D(picture,st).rgb;
          if(ray.y>0.){
            rgb=integrate(rgb,6900.,1150.,amounts.z,.73,5);
            rgb=integrate(rgb,3000.,1200.,amounts.y,.52,8);
            rgb=integrate(rgb,base,800.,amounts.x,.17,14);
            rgb=integrate(rgb,-665.,695.,amounts.w,0.,12);
          }else{
            rgb=integrate(rgb,-665.,695.,amounts.w,0.,12);
            rgb=integrate(rgb,base,800.,amounts.x,.17,14);
            rgb=integrate(rgb,3000.,1200.,amounts.y,.52,8);
            rgb=integrate(rgb,6900.,1150.,amounts.z,.73,5);
          }
          gl_FragColor=vec4(rgb,1.);
          #include <colorspace_fragment>
        }`
    });
    screen.add(new T.Mesh(new T.PlaneGeometry(2,2),material));
  }
  return (renderer,scene,camera,state,day,sd)=>{
    const a=state.air;
    if(state.globe||!a||!(a.low||a.mid||a.high||a.fog)){
      renderer.render(scene,camera);
      return;
    }
    if(!target)init();
    renderer.getDrawingBufferSize(size);
    const ratio=Math.min(1,1500/Math.max(size.x,size.y));
    target.setSize(Math.round(size.x*ratio),Math.round(size.y*ratio));
    u.world.value=camera.matrixWorld;u.inverseProjection.value=camera.projectionMatrixInverse;
    u.amounts.value.set(a.low,a.mid,a.high,a.fog);
    u.day.value=day;u.base.value=a.base;u.sunDir.value=sd;
    renderer.setRenderTarget(target);
    renderer.render(scene,camera);
    renderer.setRenderTarget(null);
    renderer.render(screen,ortho);
  };
}
