import * as THREE from 'three'
import {InstanceUpdates} from './instance-updates'
import {COLUMN_SPACING,ROW_SPACING} from './archive-loop'

// At half resolution a coarse transmission texel spans several narrow
// light/dark bands beside the inlay. As the rack scrolls, their coverage
// changes with the mip grid. Integrate the same frost footprint on a finer
// level instead. A fixed oblique grid avoids repeating the rows of the rack.
// A coarser bilinear footprint integrates the same area in nine reads.
const rackTransmission = THREE.ShaderChunk.transmission_pars_fragment.replace(
  'return textureBicubic( transmissionSamplerMap, fragCoord.xy, lod );',
  `
    const float weights[3] = float[3](.6, 1., .6);
    const mat2 axes = mat2(.894427, .447214, -.447214, .894427);
    const float norm = weights[0] + weights[1] + weights[2];
    vec2 pitch = .62 * exp2(lod) / vec2(textureSize(transmissionSamplerMap, 0));
    float sampleLod = max(0., lod - .85);
    vec4 light = vec4(0.);
    for (int y = 0; y < 3; ++y) {
      for (int x = 0; x < 3; ++x) {
        vec2 uv = fragCoord + pitch * (axes * (vec2(x, y) - 1.));
        light += weights[x] * weights[y] *
          textureLod(transmissionSamplerMap, uv, sampleLod);
      }
    }
    return light / (norm * norm);
  `,
)

// Bounds measured from the front (.174..206) and carrier (-.13..197) in
// archive-cassette.glb. Integrate both as a continuous scattering medium.
// Distances are in object space. Keep parallel and grazing rays finite.
export const resinGLSL=`
float travelToWall(vec3 x,vec3 w,vec3 halfSize){
  vec3 wall=(halfSize-sign(w)*x)/max(abs(w),vec3(.0001));
  return max(0.,min(min(wall.x,wall.y),wall.z));
}
vec3 scatterSlab(vec3 x,vec3 w,vec3 halfSize,vec3 lamp,vec3 extinction,float lengthIn){
  vec3 total=vec3(0.);
  for(int i=0;i<4;i++){
    float s=(float(i)+.5)*lengthIn*.25;
    vec3 p=x+w*s;
    float depth=s+travelToWall(p,lamp,halfSize);
    total+=exp(-depth*extinction);
  }
  return total*(.25*lengthIn)*extinction;
}
`

// The outer shell and decals share an instance buffer with holes for
// lifted files. The internal films need those files in depth order too.
export class FilmStack {
  private poses:InstanceUpdates
  private themes:InstanceUpdates
  private count=0
  private readonly staged:{pose:THREE.Matrix4,theme:number}[]=[]
  private readonly sheets=new WeakMap<THREE.Group,THREE.Material>()
  constructor(readonly mesh:THREE.InstancedMesh){
    this.poses=new InstanceUpdates(mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage))
    this.themes=this.createThemes()
  }
  private createThemes(){
    const attr=new THREE.InstancedBufferAttribute(new Float32Array(this.mesh.instanceMatrix.count),1)
    this.mesh.geometry.setAttribute('archiveTheme',attr.setUsage(THREE.DynamicDrawUsage))
    return new InstanceUpdates(attr)
  }
  begin(required:number){
    this.count=0
    if(required<=this.mesh.instanceMatrix.count)return
    const capacity=Math.max(required,this.mesh.instanceMatrix.count*2)
    // Release the old GL attributes before replacing them. The GLB geometry
    // object stays shared by the shelf, its shadow caster and the open file.
    this.mesh.dispose()
    this.mesh.geometry.dispose()
    this.mesh.instanceMatrix=new THREE.InstancedBufferAttribute(new Float32Array(capacity*16),16)
    this.poses=new InstanceUpdates(this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage))
    this.themes=this.createThemes()
  }
  setStacked(group:THREE.Group,stacked:boolean,open:boolean){
    let mat=this.sheets.get(group)
    if(!mat){
      const sheet=group.children.find(c=>c.userData.surface==='Optical_Diffuser') as THREE.Mesh|undefined
      if(!sheet)return
      mat=sheet.material as THREE.Material
      this.sheets.set(group,mat)
    }
    mat.colorWrite=!stacked
    mat.depthWrite=!stacked && open
  }
  add(matrix:THREE.Matrix4,theme:number){
    const entry=this.staged[this.count++]??={pose:new THREE.Matrix4(),theme:0}
    entry.pose.copy(matrix)
    entry.theme=theme
  }
  commit(){
    // Only diffusion films blend back to front. Keep the shared shell,
    // picking and label buffers in early-depth order, even on rapid returns.
    for(let i=0;i<this.count;i++){
      const entry=this.staged[this.count-1-i]
      this.poses.set(i*16,entry.pose.elements)
      this.themes.scalar(i,entry.theme)
    }
    const changed=this.count!==this.mesh.count
    this.mesh.count=this.count
    const poses=this.poses.commit()
    const themes=this.themes.commit()
    return changed||poses||themes
  }
}

// A floating-point height field follows the actual visible, lifted and
// returning files. Vertex texture fetches avoid per-fragment scene searches.
export class ResinLight {
  readonly heights=new Float32Array(32*128)
  private previous = new Float32Array(32*128)
  readonly texture=new THREE.DataTexture(this.heights,32,128,THREE.RedFormat,THREE.FloatType)
  readonly key=new THREE.Vector4()
  readonly keyColor=new THREE.Color()
  readonly slot=new THREE.Vector4()
  // A real lamp at the opening illuminates both the hardware and the film.
  readonly lamp=new THREE.PointLight(0xffcf9f,0,6,2)
  readonly reference=new THREE.Vector2()
  readonly rack={value:1}
  readonly arrayRack={value:1}
  constructor(){
    this.texture.needsUpdate=true
    this.texture.name='RhineLab.resinHeights'
  }
  put(x:number,y:number,z:number){
    const i=Math.round((x-this.reference.x)/COLUMN_SPACING)+16
    const j=Math.round((z-this.reference.y)/ROW_SPACING)+64
    if(i>=0 && i<32 && j>=0 && j<128)this.heights[32*j+i]=y+3.7
  }
  update(light:THREE.DirectionalLight,selected:THREE.Vector3,instances:THREE.InstancedMesh,
         outgoing:{group:THREE.Group}[],strength:number,detail:number,arrayDetail=detail,source=selected,withdrawal=detail){
    const p=light.position,q=light.target.position
    this.key.set(p.x-q.x,p.y-q.y,p.z-q.z,0).normalize()
    this.key.w=light.intensity
    this.keyColor.copy(light.color)
    this.reference.set(selected.x,selected.z)
    this.rack.value=1-THREE.MathUtils.smoothstep(detail,.01,.85)
    this.arrayRack.value=1-THREE.MathUtils.smoothstep(arrayDetail,.01,.85)
    // Finite warm source under the open slot. Its distance and the
    // intervening sheets determine how much flux reaches each sample.
    this.slot.set(source.x-2.31,source.y+2.12,source.z-.18,1.04*strength*(1-withdrawal))
    this.lamp.position.set(source.x-2.41,source.y+1.56,source.z-.23)
    this.lamp.intensity=.43*this.slot.w
    this.heights.fill(-100)
    const m=instances.instanceMatrix.array
    for(let i=0;i<instances.count*16;i+=16)this.put(m[i+12],m[i+13],m[i+14])
    for(const {group:{position:v}} of outgoing)this.put(v.x,v.y,v.z)
    this.put(selected.x,selected.y,selected.z)
    for(let i=0;i<this.heights.length;i++){
      if(this.previous[i]===this.heights[i])continue
      this.previous.set(this.heights)
      this.texture.needsUpdate=true
      break
    }
  }
  attach(shader:Parameters<THREE.Material['onBeforeCompile']>[0],instanced:boolean){
    Object.assign(shader.uniforms,{
      resinField:{value:this.texture},resinRef:{value:this.reference},resinKey:{value:this.key},
      resinSlot:{value:this.slot},resinColor:{value:this.keyColor},rackGlass:instanced?this.arrayRack:this.rack
    })
    const shared=`varying vec3 slabEye,slabSun,slabSlot,slabNormal,slabPosition;
      varying float sheetScale;
      uniform float rackGlass;
      varying vec4 blockers;
      uniform vec4 resinKey,resinSlot;`
    shader.vertexShader=shared+`
      uniform sampler2D resinField;
      uniform vec2 resinRef;
      float heightAt(ivec2 p){
        return texelFetch(resinField,clamp(p,ivec2(0),ivec2(31,127)),0).r;
      }
    `+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
      mat4 sheet=modelMatrix${instanced?'*instanceMatrix':''};
      vec3 origin=sheet[3].xyz;
      // Instance and focus transforms have a non-uniform Z scale.
      // Do refraction in an orthonormal frame with world-length units.
      sheetScale=max(length(sheet[2].xyz),.0001);
      mat3 basis=mat3(sheet);
      basis[2]/=sheetScale;
      slabPosition=position*vec3(1.,1.,sheetScale);
      slabEye=(cameraPosition-origin)*basis-slabPosition;
      slabNormal=normal/vec3(1.,1.,sheetScale);
      if(any(isnan(slabNormal))||any(isinf(slabNormal)))slabNormal=vec3(0.,0.,1.);
      slabSun=resinKey.xyz*basis;
      slabSlot=(resinSlot.xyz-origin)*basis-slabPosition;
      ivec2 cell=ivec2(round((origin.xz-resinRef)/vec2(${COLUMN_SPACING},${ROW_SPACING})))+ivec2(16,64);
      blockers=vec4(heightAt(cell-ivec2(0,1)),heightAt(cell-ivec2(0,2)),
                    heightAt(cell+ivec2(0,1)),heightAt(cell+ivec2(0,2)))-origin.y;`)
    shader.fragmentShader=shared+resinGLSL+`
      uniform vec3 resinColor;
      // Beer attenuation of a finite-width light through the two nearest
      // neighbours. The open side of a layer never casts a rectangular mask.
      float sheetVisibility(vec3 p,vec3 l,float range){
        vec2 roofs=l.z<0.?blockers.xy:blockers.zw;
        float dz=max(.001,abs(l.z));
        vec2 t=(vec2(${ROW_SPACING},${ROW_SPACING*2})-sign(l.z)*(p.z-.038*sheetScale))/dz;
        vec2 y=p.y+t*l.y;
        vec2 soft=.116+.32*t;
        vec2 overlap=smoothstep(-soft,soft,roofs-y)*smoothstep(-soft,soft,y+3.7-roofs);
        overlap*=1.-smoothstep(vec2(2.46),vec2(2.57),abs(p.x+t*l.x));
        overlap*=1.-smoothstep(range-.18,range+.18,t);
        return exp(-.68*(overlap.x+overlap.y)/max(.32,dz));
      }
      // Unprinted stock tapers smoothly into the central diffusion layer.
      float clearMargin(){
        return 1.-smoothstep(.02,.88,slabPosition.x+2.5);
      }
      float glassPath(float ior,out vec3 ray){
        vec3 radius=vec3(2.5,1.85,.168*sheetScale);
        vec3 x=clamp(slabPosition-vec3(0.,1.85,.038*sheetScale),-radius,radius);
        vec3 v=slabEye/max(length(slabEye),.0001);
        vec3 n=length(slabNormal)>.0001 ? normalize(slabNormal) : vec3(0.,0.,1.);
        if(dot(n,v)<0.)n=-n;
        ray=refract(-v,n,1./max(ior,1.01));
        return travelToWall(x,ray,radius);
      }
      // The three control values in the film's Laminate vary along the
      // stock. Interpolate incident light, not the final reflected colour.
      // The origin is continuous even between cells and across lane changes.
      vec3 railExposure(){
        vec2 file=slabSlot.xz+slabPosition.xz+vec2(2.31,.18);
        float row=-file.y/${ROW_SPACING};
        float u=clamp(slabPosition.x*.2+.5,0.,1.);
        float bank=smoothstep(1.1,4.8,file.x);
        float shade=smoothstep(-3.,5.,row);
        float shadeEnd=smoothstep(-1.,11.,row);
        vec3 nearBank=mix(vec3(1.02,.89,.86),vec3(1.,.91,.768),shadeEnd);
        vec3 inner=mix(vec3(1.11,1.12,1.08),vec3(.80,.83,.885),shade);
        vec3 control=mix(inner,nearBank,bank);
        float gain=mix(mix(control.x,control.y,u),mix(control.y,control.z,u),u);
        return vec3(gain)*mix(vec3(1.),vec3(1.076,1.018,.964),shade);
      }
      // Irradiance inside the diffuser from the rear key and the finite
      // slot beneath the lifted panel. It is refracted by the outer glass.
      vec3 incidentFlux(float bounceGain){
        vec3 p=slabPosition;
        float r=max(.03,length(slabSlot));
        vec3 l=slabSlot/r;
        float reach=sheetVisibility(p,l,r);
        float radial=max(.07,length(slabSlot.yz));
        float angle=atan((slabSlot.x+4.38)/radial)-atan((slabSlot.x-5.2)/radial);
        float slot=angle*sheetVisibility(p,vec3(0.,slabSlot.yz)/radial,radial)/(.55+radial);
        float key=sheetVisibility(p,slabSun,32.);
        // Softbox with a flag to the far side of the open slot.
        float opening=smoothstep(-5.4,1.1,dot(slabSlot.xz+1.35*slabSun.xz,vec2(.42,1.)));
        key*=mix(.28,.936,opening);
        // Light entering the short polished end is attenuated across
        // the glass, with the upper corner exposed to the softbox.
        float throwX=max(p.x+2.5,0.)/max(.21,-slabSun.x);
        float endLight=exp(-throwX*2.15)*max(0.,-slabSun.x);
        float shade=sheetVisibility(p,slabSun,throwX);
        float rowGap=(slabSlot.z+slabPosition.z+.18)/${ROW_SPACING*.485};
        float slotMask=exp(-.5*rowGap*rowGap);
        // Integrate the luminous opening below the feet of the plates.
        // Its solid angle falls off across the panel and towards the top.
        vec2 rail=vec2(p.x+2.302,slabSlot.y-1.57);
        float foot=max(.14,length(rail));
        float extent=atan((slabSlot.z+5.9)/foot)-atan((slabSlot.z-4.9)/foot);
        float d2=foot*foot;
        // The polished end catches less diffuse return than the ground face.
        float coupling=mix(1.,.83,min(1.,abs(slabNormal.x)));
        float h=clamp(p.y/3.7,0.,1.);
        float v=clamp((p.z/sheetScale+.13)/.336,0.,1.);
        float fold=1.+.13*sin(v*12.);
        float jacket=(1.-h*h*h*h)*fold;
        float bounce=coupling*jacket*extent*max(.0,-rail.y+.018)/(.17+d2*(.32+.33*d2))
          *exp(-abs(rail.x)*3.24-.52*abs(slabSlot.z+.75))
          *mix(.14,1.,smoothstep(.04,.74,abs(slabSlot.z)))*exp(-.73*abs(slabSlot.x));
        // The end sees the slot and its reflection from the opposite wall.
        // Integrate the return over height, including inter-sheet occlusion.
        float returnLight=extent*reach*exp(-throwX*2.36)/(.93+foot);
        // Return from the far end of the rail. The softbox is flagged
        // over the near column, and follows the same moving slot as the key.
        float farEnd=exp(-max(0.,2.5-p.x)*.69)*(.01+1.56*smoothstep(0.,3.7,-slabSlot.x));
        return resinKey.w*resinColor*(key*max(0.,-slabSun.z)
          +endLight*shade*(.025+.06*opening)
          +max(0.,slabSun.y)*farEnd)
          +resinSlot.w*(vec3(1.,.52,.172)*slot*(.006+.088*slotMask)
            +vec3(1.,.412,.148)*reach*(.25+1.28*jacket)/(.48+2.29*r*r)
            +vec3(1.,.855,.805)*(bounce*bounceGain+returnLight*.22));
      }
    `+shader.fragmentShader
  }

  // Insert before Three computes specular and clearcoat. Retain its native
  // framebuffer lookup, environment BRDF, refraction and Beer attenuation.
  glass(shader:Parameters<THREE.Material['onBeforeCompile']>[0],instanced:boolean,theme:string,surface:string){
    this.attach(shader,instanced)
    // The lifted model has its own projected LOD and decryption pass.
    if(instanced) shader.fragmentShader=shader.fragmentShader.replace(
      '#include <transmission_pars_fragment>',rackTransmission,
    )
    const inlay=surface==='Index_Inlay'
    const nominal=inlay&&!instanced?'mix(.12,.02,archiveQuality)':surface==='Ivory_Edges'
      ? (instanced?'.21':'mix(.21,.04,archiveQuality)')
      : (instanced?'.12':'mix(.12,.255,archiveQuality)')
    const transmission=THREE.ShaderChunk.transmission_fragment
      .replace('material.transmission = transmission;',`
        // One satin interface on the shelf. Keep the full clearcoat for inspection.
        #ifdef USE_CLEARCOAT
          material.clearcoat*=1.-.92*polish;
        #endif
        // A narrow environment lobe otherwise reflects the full studio
        // window across every clear sheet. Preserve direct and transmitted light.
        vec3 studio=mix(vec3(1.-.36*glossyStock),vec3(.18,.31,.47),${theme});
        totalSpecular-=reflectedLight.indirectSpecular*(1.-studio)*polish;
        totalSpecular*=1.-.63*polish;
        float margin=clearMargin();
        float thin=polish;
        material.transmission=mix(transmission,mix(.948+.15*(transmission-.78),.986,margin),thin);`)
      .replace('material.thickness = thickness;',`
        // The assembly includes air. The clear stock contains less of
        // the diffusing medium than the printed part of the panel.
        vec3 ray;
        float path=glassPath(material.ior,ray);
        // At the bevel the ray cone straddles both the lip and carrier.
        // Bound its mean path by the sheet gauge on all four edges.
        float ground=clamp(abs(slabNormal.y),0.,1.);
        float distanceToEdge=min(2.5-abs(slabPosition.x),min(3.7-slabPosition.y,slabPosition.y));
        float coneEdge=1.-smoothstep(0.,.28,distanceToEdge);
        path=mix(path,.385*sheetScale,.82*coneEdge);
        float density=clamp(sqrt(thickness/${nominal}),.7,1.24);
        float fill=mix(.71,.46,margin)*density;
        material.thickness=mix(thickness,path*fill,thin);
        // Angular spread grows with optical travel. Reference the mean
        // path in a flat .133-unit sheet, independent of viewport size.
        float spread=stockFrost*sqrt(max(.5,material.thickness/.103));
        float frost=mix(material.roughness,clamp(spread,mix(.35,.225,margin),.51),thin);`)
      // Geometry derivatives at a bevel can force a very coarse mip on one
      // half of the joint. Filter transmitted light using the stock finish.
      .replace('n, v, material.roughness,', 'n, v, frost,')
      .replace('pos, modelMatrix,','pos, mat4(1.0),')
      .replace('totalDiffuse = mix(',`
        vec3 extinction=mix(vec3(1.5,1.56,1.63),vec3(1.04,1.08,1.15),margin);
        vec3 unscattered=exp(-material.thickness*extinction*thin);
        vec3 absorption=mix(vec3(.25,1.43,3.62),vec3(.02,.59,1.63),margin);
        float exposure=smoothstep(-.34,.62,slabPosition.y-max(blockers.x,blockers.z));
        transmitted.rgb*=exp(-material.thickness*absorption*thin*(1.-.84*exposure));
        // Single scattering along the refracted path, including the
        // distance travelled by incoming light before it reaches that ray.
        vec3 radius=vec3(2.5,1.85,.168*sheetScale);
        vec3 sampleEntry=clamp(slabPosition-vec3(0.,1.85,.038*sheetScale),-radius,radius);
        vec3 scatter=scatterSlab(sampleEntry,ray,radius,slabSun,extinction,material.thickness);
        vec3 flux=incidentFlux(5.64);
        vec3 energy=transmitted.rgb*unscattered+scatter*flux*.74*thin;
        // Light admitted at the uncovered lip travels smoothly down the sheet
        // without creating a hard cutoff band along the upper edge.
        float below=clamp(3.7-slabPosition.y,0.,3.7);
        float clearance=slabPosition.y-max(blockers.x,blockers.z);
        float uncovered=smoothstep(-.36,.64,clearance);
        float lipFalloff=smoothstep(.02,.56,below);
        energy+=thin*uncovered*resinColor*(.11+.18*lipFalloff+.065*margin);
        float wallDepth=clamp((slabPosition.z/sheetScale+.13)/.336,0.,1.);
        float wallReturn=1.-.045*wallDepth;
        float side=clamp(abs(slabNormal.x),0.,1.);
        vec3 rail=railExposure()*mix(1.,wallReturn,side);
        // The lip receives light from above. Below it, the facing leaf
        // progressively screens the sky. The short wall collects rail light.
        float contact=smoothstep(.02,.46,below)*(1.-exposure);
        float wallGain=smoothstep(.06,1.35,below);
        energy+=vec3(.22,.205,.19)*side*wallGain*thin;
        rail*=1.+.042*ground-.105*contact*(1.-side);
        rail*=1.-.10*uncovered*(1.-lipFalloff)*(1.-ground);
        // Smoked glass retains the view through the film. Cool the overhead
        // source independently of the amber light reaching the open slot.
        vec3 nightBeam=transmitted.rgb*unscattered*vec3(.55,.72,.86);
        nightBeam+=scatter*flux*vec3(.067,.102,.142);
        nightBeam+=uncovered*vec3(.024,.045,.068)*(.56+.44*lipFalloff);
        nightBeam+=vec3(.011,.021,.034)*(side*wallGain+.38*ground);
        energy=mix(energy,nightBeam,thin*${theme});
        transmitted.rgb=energy*mix(vec3(1.),rail,thin);
        // Keep the same grazing reflection across the entire top edge.
        if(ground>.01 && thin>0.){
          vec3 V=slabEye/max(.0001,length(slabEye)),N=slabNormal/max(.0001,length(slabNormal));
          vec3 R=reflect(-V,N);
          float shadow=sheetVisibility(slabPosition,R,3.);
          totalSpecular*=mix(1.,.52+.27*shadow,thin*ground);
        }
        totalDiffuse = mix(`)
    shader.fragmentShader=shader.fragmentShader.replace('#include <transmission_fragment>',transmission)
      .replace('#include <metalnessmap_fragment>',`
        #include <metalnessmap_fragment>
        #ifdef USE_TRANSMISSION
        // The raised insert shares the smoked glass until extraction.
        float polish=rackGlass${inlay&&!instanced?'*(1.-archiveQuality*(1.-rhineTheme))':''};
        float skin=mix(1.5,1.18,clearMargin());
        float crest=smoothstep(3.41,3.69,slabPosition.y);
        float glossyStock=1.-smoothstep(.18,.28,roughnessFactor);
        float stockFrost=mix(roughnessFactor,mix(roughnessFactor*skin,.5,crest),polish);
        // Keep the selected refraction footprint. A sharp jump to .5
        // roughness below the lip painted a dark stripe on polished glass.
        float satin=mix(.31,.37,crest);
        roughnessFactor=mix(stockFrost,satin,glossyStock*polish);
        diffuseColor.rgb=mix(diffuseColor.rgb,mix(vec3(.99,.98,.966),vec3(.31,.45,.56),${theme}),polish*.85);
        #endif
      `)
  }

  // Three draws only the opaque queue into its refraction sampler. Keep
  // the thin film in that queue, but composite transmitted background and
  // the film's scattered radiance in linear space, with no depth occlusion.
  film(shader:Parameters<THREE.Material['onBeforeCompile']>[0],instanced:boolean,theme:string){
    this.attach(shader,instanced)
    shader.fragmentShader=shader.fragmentShader.replace('#include <fog_fragment>',`
      #include <fog_fragment>
      float film=rackGlass;
      float cosine=abs(slabEye.z)/max(length(slabEye),.0001);
      float thicknessOptical=mix(.259,.061,clearMargin())/max(.21,cosine);
      float transmittance=exp(-thicknessOptical)*film;
      // The shell already receives the slot reflection. Repeating its full
      // gain on every film projects orange columns through the front row.
      vec3 flux=incidentFlux(mix(5.64,.78,film*(1.-${theme})));
      vec3 source=outgoingLight*vec3(.12,.086,.032)+flux*vec3(.28,.207,.135);
      float sky=smoothstep(-.31,.41,slabPosition.y-max(blockers.x,blockers.z));
      source+=resinKey.w*mix(resinColor,vec3(1.),.8)*sky*1.61;
      vec3 smoke=vec3(.013,.025,.041)+flux*vec3(.047,.061,.076);
      smoke+=vec3(.038,.071,.105)*resinKey.w*sky;
      source=mix(source,smoke,${theme});
      source*=railExposure();
      // Feather the inner Optical_Diffuser rectangle softly near its outer edges so
      // frosted glass transmission never shows a hard rectangular cutoff band near the top lip.
      float edgeX=smoothstep(0.,.44,2.40-abs(slabPosition.x));
      float edgeTop=smoothstep(0.,.38,3.595-slabPosition.y);
      float edgeBot=smoothstep(0.,.26,slabPosition.y-.125);
      float edgeFeather=edgeX*edgeTop*edgeBot;
      float alpha=(1.-transmittance)*mix(1.,edgeFeather,film);
      gl_FragColor=vec4(mix(gl_FragColor.rgb,source,film)*alpha,alpha);
    `)
  }
}
