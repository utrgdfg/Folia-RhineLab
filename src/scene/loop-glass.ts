// Thin frosted sleeves. The first pass identifies the nearest interface;
// the second integrates the other sleeves in optical-depth space. Only
// the visible interface resolves the refracted, rough transmission cone.
import * as THREE from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {LOOP_FILES,studioAttributes} from './loop-flight'

const vertexShader=`
  attribute float reveal;
  attribute vec4 studio;
  varying vec4 lighting;
  varying float index,level;
  varying vec3 pos,norm,eye;
  varying vec3 width;
  varying vec3 a,b,c;
  void main(){
    index=float(gl_InstanceID);
    level=reveal;lighting=studio;
    mat4 m=modelViewMatrix*instanceMatrix;
    width=vec3(length(m[0].xyz),length(m[1].xyz),length(m[2].xyz));
    a=m[0].xyz/width.x;b=m[1].xyz/width.y;c=m[2].xyz/width.z;
    norm=mat3(a,b,c)*(normal/width);
    pos=position;
    vec4 p=m*vec4(position,1.);
    eye=-p.xyz;
    gl_Position=level>0.?projectionMatrix*p:vec4(2.,2.,2.,1.);
  }`
const optics=`
  varying float index,level;
  varying vec3 pos,norm,eye,width,a,b,c;
  uniform sampler2D nearest;
  varying vec4 lighting;
  uniform vec3 room;
  uniform float dark,roomTheme,themeFrom,themeSweep,frame,spin,packing;
  uniform vec2 resolution;
  uniform mat4 projectionMatrix;
  #ifndef REAR
    uniform sampler2D behind,stamps;
    uniform float roomCoverage;
    vec3 readStack(vec2 uv){
      vec4 stack=texture2D(behind,uv);
      float tau=stack.a/packing;
      return mix(room,stack.rgb/max(stack.a,.0001),1.-exp(-tau));
    }
  #endif
  void main(){
    vec2 uv=gl_FragCoord.xy/resolution;
    float first=texture2D(nearest,uv).r*255.-1.;
    #ifdef REAR
      if(abs(first-index)<.5)discard;
    #endif
    float localDark=dark;
    float waveGlow=0.;
    if(themeSweep<.999){
      float pos01=index/141.;
      float ord=dark>.5?pos01:(1.-pos01);
      float waveT=smoothstep(ord-.22,ord+.22,themeSweep*1.44-.22);
      localDark=mix(themeFrom,dark,waveT);
      waveGlow=pow(4.*waveT*(1.-waveT),1.35);
    }
    vec3 n=normalize(norm),v=normalize(eye);
    float facing=clamp(dot(n,v),0.,1.);
    float fresnel=.035+.965*pow(1.-facing,5.);
    vec3 ray=refract(-v,n,1./1.46);
    vec3 local=(ray*mat3(a,b,c))*width.z/width;
    vec3 halfBox=vec3(48.4,34.55,1.795);
    vec3 dist=(halfBox-sign(local)*pos)/max(abs(local),vec3(.0001));
    float path=clamp(min(dist.x,min(dist.y,dist.z)),.001,20.);
    vec2 rim=halfBox.xy-abs(pos.xy);
    float edge=min(rim.x,rim.y);
    float bevel=1.-smoothstep(.15,1.3,edge);
    vec2 p=pos.xy/halfBox.xy;
    float side=1.-abs(dot(n,c));
    float cloud=smoothstep(.41,1.34,length(p));
    float macro=(1.-step(38.,index))*(1.-step(5323.,frame));
    float farGate=smoothstep(5367.,5409.,frame);
    float rear=step(16.5,index)*(1.-step(66.5,index));
    float lobe=index*.04424778;
    // The guide moves with the cartridge, the strip lights stay in the studio.
    vec3 reflected=reflect(-v,n);
    float key=dot(n,vec3(-.674,-.432,.31));
    float strip=exp(-8.*abs(dot(reflected,vec3(.65,.75,.1))-.22));
    float roll=-2.*spin+.30;
    float lamp=lighting.x+cos(roll)*(2.-3.*cos(lobe)-4.*sin(3.*lobe))
       +sin(roll)*(4.+4.*cos(3.*lobe)+5.*sin(4.*lobe)+4.*cos(lobe*5.))
       +5.*cos(2.*roll+3.*lobe);
    float gradient=lighting.y+sin(roll)*(9.-16.*cos(lobe)+8.*cos(2.*lobe))
       +cos(roll)*(9.*sin(lobe)-6.*cos(2.*lobe));
    vec3 rel=pos.x*a+pos.y*b+pos.z*c;
    float transverse=-dot(rel.xy,lighting.zw)/47.;
    float phase=(lamp+1.2*gradient*transverse-131.)/127.;
    // Shadow under the lip, with the softbox reflected on the opposite
    // shoulder. Its sign reverses as the sleeve turns over.
    phase-=.22*smoothstep(4.,32.,rel.z);
    phase+=.165*(1.-smoothstep(-24.,0.,rel.z));
    phase-=.14*exp(-.027*(index-105.)*(index-105.));
    float inside=exp(-.006*(index-45.)*(index-45.));
    phase+=inside*(.07-.43*smoothstep(.25,.95,transverse));
    float light=mix(.25+.18*key+.09*p.y+.07*p.x,phase,farGate);
    light+=.112*farGate*exp(-.011*(index-54.)*(index-54.));
    light+=.12*cloud+.04*bevel+.084*strip;
    float sweep=smoothstep(5361.,5395.,frame)*(1.-smoothstep(5395.,5416.,frame));
    light+=sweep*.34*exp(-12.*dot(uv-vec2(.72,.33),uv-vec2(.72,.33)));
    // Match both passes to the same light room. Warm illumination must
    // not be added on top of the smoked glass after the theme conversion.
    float keyLevel=smoothstep(-.12,1.16,light);
    vec3 pearl=mix(vec3(.264,.228,.201),vec3(.852,.798,.743),keyLevel);
    vec3 smoke=mix(vec3(.012,.026,.045),vec3(.103,.186,.265),keyLevel);
    vec3 window=mix(vec3(1.,.966,.895),vec3(.18,.30,.405),localDark);
    vec3 color=mix(mix(pearl,smoke,localDark),window,.15*cloud+.048*bevel);
    float density=mix(.245,.231,farGate)*(1.-.28*cloud);
    float cap=1.-smoothstep(.0,.235,1.-abs(p.x));
    float groove=exp(-2.7*abs(rim.x-1.24))+.48*exp(-1.7*abs(rim.x-2.1));
    density*=1.-macro*(.34+.35*cap+.11*groove);
    color=mix(color,window,macro*(.48*cap+.29*groove));
    // The cut side sees the next sleeve in the direction of the key.
    // The short face transmits the light bank, the shoulder absorbs it.
    float arch=exp(-.002*(index-129.)*(index-129.))+.55*exp(-.004*(index-19.)*(index-19.));
    float grazing=side*smoothstep(-.15,.6,dot(n,vec3(.48,-.81,.34)));
    float shade=(.35+.65*arch)*(.32+.68*smoothstep(-22.,8.,rel.z));
    float crease=smoothstep(12.,30.,rel.z)*smoothstep(.38,1.,abs(transverse));
    float contact=exp(-.22*max(0.,edge))*(.24+.76*smoothstep(-25.,14.,rel.z));
    color*=1.-farGate*(.18*shade*grazing+.22*crease+.18*contact*shade);
    color+=mix(vec3(.026,.013,.003),vec3(.004,.011,.019),localDark)*farGate*arch;
    float depth=min(2.15,density*path+farGate*.86*shade*side);
    float amount=level*(1.-rear*(1.-macro)*(.075+.54*(1.-farGate)));
    float optical=depth*amount;
    #ifdef REAR
      gl_FragColor=vec4(color,1.)*(packing*optical);
    #else
      // Offset by the exit point relative to an unrefracted ray. The
      // back layer remains in linear colour until the final sRGB resolve.
      vec2 scale=vec2(projectionMatrix[0][0],projectionMatrix[1][1])*.5;
      vec2 offset=(ray.xy-v.xy*ray.z/max(.12,v.z))*path*width.z*scale/eye.z;
      vec2 center=uv+offset;
      vec2 r=(.7+min(5.,.22*path*width.z*scale.x*resolution.x/eye.z))/resolution;
      vec3 back=.32*readStack(center);
      back+=.17*(readStack(center+r*vec2(.923,.384))+readStack(center-r*vec2(.923,.384))
        +readStack(center+r*vec2(-.384,.923))+readStack(center-r*vec2(-.384,.923)));
      vec3 T=exp(-optical*vec3(.95,1.,1.07));
      vec3 result=back*T+color*(1.-T);
      vec3 reflection=mix(window*.72,window,strip);
      float polished=mix(.26,.105,farGate);
      result=mix(result,reflection,amount*min(.75,polished*fresnel+.036*bevel+.066*strip));
      result*=1.-farGate*amount*shade*(.018*side+.185*contact);
      result+=vec3(.036,.029,.02)*farGate*amount*arch*strip*(1.-localDark);
      // Nickel seats, rolled rim and the three rows of the macro label.
      float pixel=max(.05,max(fwidth(pos.x),fwidth(pos.y)));
      float near=1.-smoothstep(.45,1.75,pixel);
      vec2 corner=pos.xy-sign(pos.x)*vec2(44.9,-31.2);
      float radius=length(corner);
      float seat=(1.-smoothstep(1.44,1.89,radius))*near;
      float lip=(1.-smoothstep(.05,.17+pixel,abs(edge-.98)))*near;
      float recess=exp(-5.*abs(radius-1.52))*near;
      result+=amount*mix(1.,.19,localDark)*(.054*lip+.115*seat*(.19+corner.y)-.096*recess);
      result+=amount*farGate*localDark*.024*(1.-smoothstep(.1,.95+min(1.7,pixel),edge));
      vec2 tag=mix(pos.xy-vec2(34.,27.6),pos.xy*vec2(.534,1.298)-vec2(13.43,32.8),macro);
      vec2 label=tag*vec2(.119,.315);
      label.x*=sign(pos.z);
      float plate=1.-smoothstep(.9,1.,max(abs(label.x),abs(label.y)));
      vec2 stampUV=clamp(.5-.5*label,0.,1.);
      stampUV.y=(stampUV.y+9.-mod(index,10.))*.1;
      vec3 ink=texture2D(stamps,stampUV).rgb;
      float print=(1.-smoothstep(5356.,5371.,frame))*smoothstep(1.2,1.75,mix(abs(pos.z),pos.z,macro));
      result=mix(result,mix(ink,ink*vec3(.08,.152,.229),localDark),plate*near*amount*print);
      if(waveGlow>.001){
        vec3 phaseTint=mix(vec3(1.,.64,.30),vec3(.38,.82,1.),dark);
        result+=phaseTint*waveGlow*amount*(.32*fresnel+.26*bevel+.16*strip+.065);
      }
      gl_FragColor=vec4(result,1.);
      #include <colorspace_fragment>
      float rlN=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
      float rlT=rlN*2.-1.;
      rlT=sign(rlT)*(1.-sqrt(1.-abs(rlT)));
      gl_FragColor.rgb=clamp(gl_FragColor.rgb+rlT*(.75/255.),0.,1.);
      // A barely visible rear sleeve must not paint a solid room-coloured
      // silhouette. Composite the stack over the last scene, premultiplied.
      if(roomCoverage<1.){
        float stackDepth=optical+texture2D(behind,uv).a/packing;
        float opacity=1.-(1.-roomCoverage)*exp(-2.6*stackDepth)*(1.-plate*near*amount*print);
        gl_FragColor*=opacity;
      }
    #endif
  }`

// Original registration artwork, rasterised once with the local sans font.
function serials(){
  const page=document.createElement('canvas')
  page.width=256;page.height=1080
  const ctx=page.getContext('2d')!
  ctx.fillStyle='#ede6d8';ctx.fillRect(0,0,page.width,page.height)
  ctx.fillStyle='#66554b'
  for(let i=0;i<10;i++){
    const y=108*i
    ctx.font='600 22px sans-serif';ctx.fillText('RHINE LAB',13,y+30)
    ctx.fillRect(13,y+37,230,2);ctx.fillRect(198,y+14,45,16)
    ctx.font='500 43px sans-serif';ctx.fillText('NO.'+String(i||10).padStart(3,'0'),11,y+84)
    ctx.fillRect(13,y+92,230,2)
    ctx.font='bold 18px sans-serif';ctx.fillText('ARCH',188,y+81)
  }
  const tex=new THREE.CanvasTexture(page)
  tex.colorSpace=THREE.SRGBColorSpace
  return tex
}

export function createLoop(){
  const geometry=new RoundedBoxGeometry(96.8,69.1,3.59,1,.754)
  geometry.setAttribute('studio',studioAttributes())
  geometry.setAttribute('reveal',new THREE.InstancedBufferAttribute(new Float32Array(LOOP_FILES),1))
  const glass=new THREE.ShaderMaterial({vertexShader,fragmentShader:optics,
    uniforms:{stamps:{value:null},nearest:{value:null},behind:{value:null},resolution:{value:new THREE.Vector2()},
      room:{value:new THREE.Color()},roomCoverage:{value:1},frame:{value:0},spin:{value:0},packing:{value:1},dark:{value:0},roomTheme:{value:0},themeFrom:{value:0},themeSweep:{value:1}}})
  const mesh=new THREE.InstancedMesh(geometry,glass,LOOP_FILES)
  mesh.frustumCulled=false
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  return mesh
}

export class LoopGlass {
  // One byte stores 0 for empty space and 1..142 for the nearest sleeve.
  private nearest=new THREE.WebGLRenderTarget(1,1,{format:THREE.RedFormat,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter})
  private behind:THREE.WebGLRenderTarget
  private front=new THREE.ShaderMaterial({vertexShader,fragmentShader:`
    varying float index;
    void main(){gl_FragColor=vec4((index+1.)/255.,0.,0.,1.);}`})
  private rear:THREE.ShaderMaterial
  private night=new THREE.Color(0x101c29)
  private saved=new THREE.Color()
  private labels=serials()
  constructor(renderer:THREE.WebGLRenderer,mesh:ReturnType<typeof createLoop>){
    const half=renderer.extensions.has('EXT_color_buffer_float')
    this.behind=new THREE.WebGLRenderTarget(1,1,{depthBuffer:false,type:half?THREE.HalfFloatType:THREE.UnsignedByteType})
    const {behind,stamps,...uniforms}=mesh.material.uniforms
    stamps.value=this.labels
    uniforms.nearest.value=this.nearest.texture
    uniforms.packing.value=half?1:1/16
    behind.value=this.behind.texture
    this.rear=new THREE.ShaderMaterial({uniforms,vertexShader,fragmentShader:optics,defines:{REAR:1},
      depthWrite:false,depthTest:false,transparent:true,blending:THREE.CustomBlending,
      blendSrc:THREE.OneFactor,blendDst:THREE.OneFactor,blendEquation:THREE.AddEquation})
  }
  // Queue all three links together. No synchronous program-status query or
  // readiness timer survives the viewer. Keep both targets 1×1 until entry.
  prepare(renderer:THREE.WebGLRenderer,scene:THREE.Scene,camera:THREE.Camera,mesh:ReturnType<typeof createLoop>){
    const previous=renderer.getRenderTarget(),surface=mesh.material
    try{
      renderer.setRenderTarget(this.nearest)
      mesh.material=this.front
      renderer.compile(mesh,camera,scene)
      mesh.material=this.rear
      renderer.compile(mesh,camera,scene)
      renderer.setRenderTarget(previous)
      mesh.material=surface
      renderer.compile(mesh,camera,scene)
    }finally{
      mesh.material=surface
      renderer.setRenderTarget(previous)
    }
  }
  shrink(){
    this.nearest.setSize(1,1)
    this.behind.setSize(1,1)
  }
  render(renderer:THREE.WebGLRenderer,scene:THREE.Scene,camera:THREE.Camera,mesh:ReturnType<typeof createLoop>,roomCoverage=1){
    const u=mesh.material.uniforms
    const {x,y}=renderer.getDrawingBufferSize(u.resolution.value)
    this.nearest.setSize(x,y)
    this.behind.setSize(x,y)
    const previous=renderer.getRenderTarget(),background=scene.background,override=scene.overrideMaterial
    const alpha=renderer.getClearAlpha()
    renderer.getClearColor(this.saved)
    u.room.value.setHex(0xede9e4).lerp(this.night,u.roomTheme.value)
    try{
      scene.background=null
      renderer.setClearColor(0,0)
      scene.overrideMaterial=this.front
      renderer.setRenderTarget(this.nearest)
      renderer.render(scene,camera)
      scene.overrideMaterial=this.rear
      renderer.setRenderTarget(this.behind)
      renderer.render(scene,camera)
      renderer.setRenderTarget(previous)
      scene.overrideMaterial=null
      // The gaps between sleeves show the outgoing view until the bank fills the lens.
      u.roomCoverage.value=roomCoverage
      if(roomCoverage<1)renderer.setClearColor(u.room.value,roomCoverage)
      else scene.background=u.room.value
      renderer.render(scene,camera)
    }finally{
      scene.overrideMaterial=override
      scene.background=background
      renderer.setRenderTarget(previous)
      renderer.setClearColor(this.saved,alpha)
    }
  }
  dispose(){
    this.nearest.dispose();this.behind.dispose();this.labels.dispose()
    this.front.dispose();this.rear.dispose()
  }
}
