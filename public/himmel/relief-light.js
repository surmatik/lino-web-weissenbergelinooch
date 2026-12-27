import * as T from './three.module.min.js';

// Both maps see the full relief along the same solar direction. The near
// cascade resolves roofs, the broad one covers the surrounding mountains.
export function lighting(scene,renderer,sun,land,request){
  const mobile=innerWidth<760;
  sun.shadow.mapSize.setScalar(mobile?1536:2048);
  Object.assign(sun.shadow.camera,{left:-11000,right:11000,top:11000,bottom:-11000,near:1,far:53000});
  sun.shadow.normalBias=4;sun.shadow.bias=-.00007;
  const local=new T.DirectionalLight(0xffffff,0);
  local.castShadow=true;
  local.shadow.mapSize.setScalar(mobile?1024:2048);
  Object.assign(local.shadow.camera,{near:1,far:53000});
  scene.add(local,local.target);
  renderer.shadowMap.autoUpdate=false;
  const mask={value:new T.Vector3()},map={value:null};
  new T.TextureLoader().load('/himmel/swiss.png',tex=>{
    tex.flipY=false;tex.anisotropy=Math.min(renderer.capabilities.getMaxAnisotropy(),4);
    map.value=tex;request();
  },undefined,()=>{document.querySelector('#mapStatus').textContent='Karte konnte nicht geladen werden.'});
  const cascade=T.ShaderChunk.lights_fragment_begin.replace(/directLight.color \*= .*getShadow\( directionalShadowMap.*;/,
    `#if UNROLLED_LOOP_INDEX == 0 && NUM_DIR_LIGHT_SHADOWS == 2
      if(receiveShadow && directLight.visible){
        DirectionalLightShadow a=directionalLightShadows[0],b=directionalLightShadows[1];
        vec2 edge=abs(vDirectionalShadowCoord[1].xy-.5);
        float w=smoothstep(.39,.49,max(edge.x,edge.y));
        float wide=w>0.?getShadow(directionalShadowMap[0],a.shadowMapSize,a.shadowIntensity,a.shadowBias,a.shadowRadius,vDirectionalShadowCoord[0]):1.;
        float fine=w<1.?getShadow(directionalShadowMap[1],b.shadowMapSize,b.shadowIntensity,b.shadowBias,b.shadowRadius,vDirectionalShadowCoord[1]):1.;
        directLight.color*=mix(fine,wide,w);
      }
    #endif`);
  function prepare(material,ground){
    material.customProgramCacheKey=()=>ground?'terrain-map':'cascade';
    material.onBeforeCompile=s=>{
      s.fragmentShader=s.fragmentShader.replace('#include <lights_fragment_begin>',cascade);
      if(!ground)return;
      Object.assign(s.uniforms,{ways:map,mask});
      s.vertexShader='varying vec2 groundXZ;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\ngroundXZ=position.xz;');
      s.fragmentShader='uniform sampler2D ways;uniform vec3 mask;varying vec2 groundXZ;\n'+s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
        vec2 m=groundXZ/1350.;
        vec2 uvMap=.5+.5*sign(m)*log(abs(m)+sqrt(1.+m*m))/asinh(16500./1350.);
        vec3 routes=texture2D(ways,uvMap).rgb*mask;
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.095,.29,.43),.58*smoothstep(.13,.94,routes.b));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.175,.14,.12),smoothstep(.09,.76,routes.r));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.61,.32,.085),.56*smoothstep(.14,.94,routes.g));`);
    };
  }
  scene.traverse(o=>{if(o.material?.isMeshLambertMaterial)prepare(o.material,o===land)});
  let last='';
  const update=(state,sd,alt,stamp)=>{
    const l=state.layers;
    mask.value.set(+l.roads,+l.trails,+l.water);
    const extent=state.globe?2300:state.view==='home'?420:Math.round(Math.min(2350,Math.max(150,state.dist*.68))/25)*25;
    const live=alt>0;
    sun.shadow.intensity=local.shadow.intensity=live?1:0;
    const key=[live,Math.floor(stamp/30),extent,state.view,!!state.globe,!!state.buildings].join('/');
    if(key!==last){
      const cam=local.shadow.camera;
      Object.assign(cam,{left:-extent,right:extent,top:extent,bottom:-extent});
      cam.updateProjectionMatrix();
      local.shadow.normalBias=extent/local.shadow.mapSize.x*1.1;
      local.shadow.bias=-Math.max(.000002,extent/local.shadow.mapSize.x/53000);
      local.position.copy(sun.position);
      if(live||!last)renderer.shadowMap.needsUpdate=true;
      last=key;
    }
  };
  update.prepareVillage=()=>scene.traverse(o=>{
    if(o.castShadow&&o!==land&&o.material?.isMeshLambertMaterial)prepare(o.material,false);
  });
  return update;
}
