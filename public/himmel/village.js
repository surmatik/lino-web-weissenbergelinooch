import * as T from './three.module.min.js';

// Decimetre coordinates in the same east/up/south frame as the relief.
// Separate the house at the observer so the eye-level camera can see outside.
export async function village(scene,trees,conifers){
  const response=await fetch('/himmel/buildings.gz');
  if(!response.ok)throw Error('Gebäudedaten fehlen');
  let data=await response.arrayBuffer();
  if(new DataView(data).getUint16(0)===0x1f8b){
    const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
    data=await new Response(stream).arrayBuffer();
  }
  const a=new Int16Array(data),sets=[[],[],[],[]],occupied=new Set();
  if(!a.length||a.length%10)throw Error('Gebäudedaten ungültig');
  for(let i=0;i<a.length;i+=10){
    const kind=a[i];
    for(let j=1;j<=9;j++)sets[kind].push(a[i+j]/10);
    if(!(kind&1))continue;
    // The surface raster also contains roofs. Avoid growing conifers on them.
    const xs=[a[i+1],a[i+4],a[i+7]],zs=[a[i+3],a[i+6],a[i+9]];
    for(let x=Math.floor(Math.min(...xs)/30);x<=Math.floor(Math.max(...xs)/30);x++)
      for(let z=Math.floor(Math.min(...zs)/30);z<=Math.floor(Math.max(...zs)/30);z++)
        occupied.add(x*4096+z);
  }
  const hidden=new T.Matrix4().makeScale(0,0,0);
  trees.forEach(([x,,z],i)=>{
    if(occupied.has(Math.floor(x/3)*4096+Math.floor(z/3)))conifers.setMatrixAt(i,hidden);
  });
  conifers.instanceMatrix.needsUpdate=true;
  const meshes=sets.map((vertices,i)=>{
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    g.computeVertexNormals();
    const m=new T.Mesh(g,new T.MeshLambertMaterial({
      side:T.DoubleSide,color:i%2?(i===3?0xcd622f:0x994934):0xffe8c4
    }));
    m.castShadow=m.receiveShadow=true;
    scene.add(m);
    return m;
  });
  return (enabled,home)=>meshes.forEach((mesh,i)=>mesh.visible=enabled&&(!home||i<2));
}
