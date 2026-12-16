import * as THREE from "three";

// Measured directly from assets/archive-cassette.glb internal optical rings.
const MAIN_CENTER = { x: -0.425, y: 1.8 };
const SUB_CENTER = { x: 1.125, y: 2.455 };

// The two rotors are hollow. Each is a turned shell around a clear aperture,
// with two independent amber tracks and a belt riding on the polished shoulder.
const tau = 2*Math.PI;
function turned(inner:number, outer:number, z:number, depth:number, start=0, sweep=tau) {
  const d=Math.min((outer-inner)*.28,depth*.24);
  const profile=[
    [inner,z+d],[inner,z+depth-d],[inner+d,z+depth],
    [outer-d,z+depth],[outer,z+depth-d],[outer,z+d],[outer-d,z],[inner+d,z],[inner,z+d]
  ].map(([r,h])=>new THREE.Vector2(r,h));
  return new THREE.LatheGeometry(profile.reverse(),Math.max(12,Math.ceil(sweep*22)),start,sweep).rotateX(Math.PI/2);
}

// Thin smoke glass is blended into the opaque pass so the *outer* refractor
// sees it. WebGL transmission cannot recursively refract another transmission.
function opticalGlass(opacity:number, ribbon=false, travel={value:0}) {
  const mat=new THREE.MeshPhysicalMaterial({
    color:"#777076", roughness:.23, metalness:.16, clearcoat:.7, clearcoatRoughness:.18,
    blending:THREE.CustomBlending,blendSrc:THREE.SrcAlphaFactor,blendDst:THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha:THREE.OneFactor,blendDstAlpha:THREE.OneMinusSrcAlphaFactor,
    depthWrite:false,opacity,side:THREE.DoubleSide,
  });
  mat.onBeforeCompile=shader=>{
    if(ribbon){
      shader.uniforms.filmTravel=travel;
      shader.vertexShader="varying vec2 belt;\n"+shader.vertexShader.replace(
        "#include <begin_vertex>","#include <begin_vertex>\nbelt=uv;");
      shader.fragmentShader="varying vec2 belt; uniform float filmTravel;\n"+shader.fragmentShader.replace("#include <opaque_fragment>",`
        float beltDepth=belt.y;
        float catchLight=pow(.5+.5*cos(25.13274*belt.x-filmTravel),14.);
        float highlight = smoothstep(.54,.91,beltDepth);
        float edge = pow(abs(2.*beltDepth-1.),4.);
        vec3 tint = mix(vec3(.095,.074,.068),vec3(.57,.54,.51),highlight);
        tint += vec3(.49,.41,.29)*catchLight;
        gl_FragColor = vec4(mix(tint,outgoingLight,.18),opacity+.18*edge);
      `);
      return;
    }
    shader.vertexShader="varying vec2 rotorXY;\n"+shader.vertexShader.replace(
      "#include <begin_vertex>", "#include <begin_vertex>\nrotorXY=position.xy;");
    shader.fragmentShader="varying vec2 rotorXY;\n"+shader.fragmentShader.replace("#include <opaque_fragment>",`
      float rim = pow(1.0 - clamp(abs(dot(normal,normalize(vViewPosition))),0.0,1.0),2.0);
      float radius=length(rotorXY);
      vec2 edge=vec2(radius-.593,.927-radius);
      if(radius < .575)edge=vec2(radius-.305,.555-radius);
      float d=min(edge.x,edge.y);
      float shoulder=exp(-abs(d-.012)*41.);
      float polish=exp(-abs(d-.049)*67.);
      vec2 unitXY=rotorXY/max(.0001,radius);
      float band=dot(unitXY,vec2(.87,.49));
      float gloss=pow(max(0.,1.-abs(.26+band)),4.);
      float grain=.012*sin(175.*radius+band);
      float density=smoothstep(.095,.185,opacity);
      float line=exp(-abs(band-.49)*33.);
      float sheen=(.25+.36*gloss-.19*shoulder+grain);
      vec3 spec=vec3(.34,.32,.30)*line+vec3(.12)*pow(max(0.,1.-abs(band+.64)),8.);
      outgoingLight+=spec;
      outgoingLight = mix(outgoingLight, outgoingLight*sheen+vec3(.073*polish+.07*gloss+.011),density);
      gl_FragColor=vec4(outgoingLight,min(.84,opacity+rim*.26+density*(shoulder*.26-.075*gloss+.105*exp(-max(0.,d)*16.))));
    `);
  };
  mat.customProgramCacheKey=()=>ribbon?"rl-film-1":"rl-optical-laminate-2";
  return mat;
}

function rotor(x:number,y:number,geometry:THREE.BufferGeometry,material:THREE.Material,order=0) {
  const mesh=new THREE.Mesh(geometry,material);
  mesh.position.set(x,y,0);
  mesh.renderOrder=order;
  mesh.userData.assemblyPart="optical-core";
  mesh.userData.excludeFromAO=order>0;
  return mesh;
}

// A continuous ribbon follows both capstans at two different depths.
// The two free runs bow towards each other without intersecting either spindle.
function filmGuide(glass:THREE.Material, rim:THREE.Material) {
  const group=new THREE.Group();
  const a=MAIN_CENTER;
  const points=[
    [a.x-.14,a.y+.923,.05],[.29,2.857,.04],[.83,2.94,.038],
    [1.29,2.982,.039],[1.65,2.64,.036],[1.623,2.208,.036],
    [1.35,1.97,.04],[.81,1.61,.045],[.475,1.185,.056],
    [-.014,.934,.064],[-.57,.888,.054]
  ].map(p=>new THREE.Vector3(...p));
  const curve=new THREE.CatmullRomCurve3(points);
  const vertices:number[]=[],uv:number[]=[],indices:number[]=[];
  for(let i=0;i<=108;i++){
    const p=curve.getPointAt(i/108);
    vertices.push(p.x,p.y,p.z-.05,p.x,p.y,p.z+.05);
    uv.push(i/108,0,i/108,1);
    const k=i*2;
    if(i)indices.push(k-2,k-1,k,k-1,k+1,k);
  }
  const film=new THREE.BufferGeometry();
  film.setAttribute("position",new THREE.Float32BufferAttribute(vertices,3));
  film.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
  film.setIndex(indices);
  film.computeVertexNormals();
  group.add(rotor(0,0,film,glass,8));
  for(const offset of [-.05,.05]){
    const edge=rotor(0,0,new THREE.TubeGeometry(curve,108,.0038,5,false),rim,9);
    edge.position.z=offset;
    group.add(edge);
  }
  return group;
}

export interface MechanismState {
  active:boolean;
  playing:boolean;
  clarity:number;
  energy:number;
  bands?:{low:number;mid:number;high:number;activity:number};
  dark:number;
  reduced:boolean;
  accentHex?:string;
}

export class CassetteMechanism {
  readonly root=new THREE.Group();
  readonly lenses=new THREE.Group();
  private mainGear:THREE.Mesh;
  private innerGear:THREE.Mesh;
  private opticalRing:THREE.Mesh;
  private tickRing=new THREE.Group();
  private subGear:THREE.Mesh;
  private subRing:THREE.Mesh;
  private centerJewel:THREE.Mesh;
  private lightPrimary=new THREE.Color("#766d6a");
  private darkPrimary=new THREE.Color("#c9cacc");
  private lightSecondary=new THREE.Color("#9a9291");
  private darkSecondary=new THREE.Color("#d1dbdc");
  private matPrimary=new THREE.MeshStandardMaterial({metalness:.52,roughness:.3});
  private matSecondary=new THREE.MeshStandardMaterial({metalness:.36,roughness:.26});
  private matTick=new THREE.MeshBasicMaterial();
  private matAccent=new THREE.MeshStandardMaterial({color:"#bc571a",emissive:"#b65116",metalness:.3,roughness:.25});
  private matPinion=this.matPrimary.clone();
  private glass=opticalGlass(.19);
  private travel={value:0};
  private bridge=opticalGlass(.36,true,this.travel);
  private probes:THREE.Mesh[]=[];
  private glassOpacity=.17;
  private phaseAtLift=0;
  private scanAtLift=0;
  private awake=false;
  private mainPose=0;
  private innerPose=0;
  private speed=0;
  private bassFloor=0;
  private impact=0;
  private shimmer=0;
  private scanPhase=0;
  private lastAccent="";
  private phase=0;
  private accentColor=new THREE.Color("#c9621d");

  constructor(){
    this.root.name="cassette-mechanism";
    Object.assign(this.root.userData,{assemblyPart:"optical-core",mechanismRoot:true,keepColor:true});
    this.lenses.userData.assemblyPart="optical-lenses";
    const main=(g:THREE.BufferGeometry,m:THREE.Material,o=0)=>rotor(MAIN_CENTER.x,MAIN_CENTER.y,g,m,o);
    const sub=(g:THREE.BufferGeometry,m:THREE.Material,o=0)=>rotor(SUB_CENTER.x,SUB_CENTER.y,g,m,o);
    const silver=new THREE.MeshStandardMaterial({color:"#d6d2cf",roughness:.22,metalness:.58});
    const highlight=new THREE.MeshBasicMaterial({color:"#f2ede8"});
    this.mainGear=main(turned(.858,.961,-.018,.043,.78,2.13),this.matAccent);
    this.innerGear=main(turned(.535,.561,.018,.083,.04,4.86),this.matPrimary);
    this.opticalRing=main(turned(.516,.552,.019,.086,.16,2.37),this.matAccent);
    this.subGear=sub(turned(.448,.518,-.012,.052,1.23,5.16),this.matPinion);
    this.subRing=sub(turned(.215,.303,.028,.056),this.matAccent);
    // The jewel is seated on the auxiliary rim, leaving the optical bore open.
    this.centerJewel=rotor(.289,0,new THREE.SphereGeometry(.017,10,8),this.matAccent);
    this.centerJewel.position.z=.095;
    this.subRing.add(this.centerJewel);
    this.tickRing.position.set(MAIN_CENTER.x,MAIN_CENTER.y,.122);
    const ticks=new THREE.InstancedMesh(new THREE.BoxGeometry(.004,.036,.005),this.matTick,36);
    const mark=new THREE.Object3D();
    for(let i=0;i<36;i++){
      const a=i*.015+.38;
      mark.position.set(-.85*Math.sin(a),.85*Math.cos(a),0);
      mark.rotation.z=a;mark.scale.y=i%6===0?1:.48;mark.updateMatrix();
      ticks.setMatrixAt(i,mark.matrix);
    }
    this.tickRing.add(ticks);
    this.root.add(this.mainGear,this.innerGear,this.tickRing,this.opticalRing,
      main(turned(.918,.94,.016,.05,.24,5.94),this.matSecondary),
      main(turned(.539,.591,-.01,.062),silver),this.subGear,this.subRing,
      sub(turned(.309,.347,.01,.055),this.matPrimary),
      sub(turned(.47,.50,.038,.027),this.matSecondary),
      sub(turned(.199,.21,.023,.052),silver));
    // Multiple bevels, cut shoulders and two stepped lenses catch light at different angles.
    this.lenses.add(
      main(turned(.598,.927,.013,.119),this.glass,5),
      main(turned(.63,.897,.125,.024,.12,5.96),this.glass,6),
      main(turned(.6,.613,.116,.02),silver),
      main(turned(.903,.909,.13,.008,.32,4.93),highlight),
      main(turned(.685,.69,.139,.013,.33,5.73),silver),
      sub(turned(.307,.557,.01,.124),this.glass,5),
      sub(turned(.362,.507,.129,.021),this.glass,6),
      sub(turned(.526,.537,.116,.015),silver),
      sub(turned(.343,.35,.13,.018),highlight),
      filmGuide(this.bridge,silver));
    for(const [x,y] of [[-1.65,2.25],[-1.78,1.58],[-1.52,1.46]]){
      const post=rotor(x,y,new THREE.CylinderGeometry(.012,.018,.167,10).rotateX(Math.PI/2),this.matPrimary);
      post.userData.probe=true;
      post.position.z=.061;
      const guide=rotor(x,y,new THREE.ConeGeometry(.061,.178,4),this.matSecondary);
      guide.rotation.set(.23,0,1.91);
      guide.userData.probe=true;
      guide.position.z=.129;
      this.probes.push(post,guide);
      this.root.add(post,guide);
    }
    this.root.add(this.lenses);
  }

  private turnOffsets?:[number,number];
  resetShot(){
    this.awake=false;
    this.turnOffsets=undefined;
  }

  setExposure(close:number,tilt:number) {
    // Face-on light crosses a short optical path. At low angles the smoke
    // builds up and highlights separate the front and back shoulders.
    this.glass.opacity=this.glassOpacity + close*(.19-this.glassOpacity)+.208*tilt;
    this.mainGear.rotation.z=this.mainPose;
    this.opticalRing.rotation.z=this.innerPose;
    if(close>0){
      const p=(this.phase-this.phaseAtLift)*.118;
      const target=4.55-.19*Math.sin(p);
      const arc=3.55-.38*Math.sin(p+(this.scanPhase-this.scanAtLift)*.041);
      // Lock the winding for each blend. Re-evaluating the shortest arc
      // every frame makes a running rotor jump when it crosses half a turn.
      const tau=2*Math.PI;
      this.turnOffsets??=[Math.round((this.mainPose-target)/tau),Math.round((this.innerPose-arc)/tau)];
      this.mainGear.rotation.z+=close*(target+tau*this.turnOffsets[0]-this.mainPose);
      this.opticalRing.rotation.z+=close*(arc+tau*this.turnOffsets[1]-this.innerPose);
      if(close===1)this.turnOffsets=undefined;
    }
  }

  extendProbes(amount:number) {
    for(let i=0;i<this.probes.length;i+=2){
      const head=this.probes[i+1],shaft=this.probes[i];
      const stroke=THREE.MathUtils.smootherstep(amount,i*.051,.79+i*.051);
      shaft.scale.z=1+1.74*stroke;
      shaft.position.z=.061+.145*stroke;
      head.position.z=.129+.288*stroke;
      head.scale.setScalar(1-.52*stroke);
      head.rotation.set(.23+(Math.PI/2-.23)*stroke,0,1.91*(1-stroke));
    }
  }

  update(dt: number, state: MechanismState) {
    if (state.accentHex && state.accentHex !== this.lastAccent) {
      this.lastAccent = state.accentHex;
      this.accentColor.set(state.accentHex);
      this.matAccent.color.copy(this.accentColor);
      this.matAccent.emissive.copy(this.accentColor);
    }

    const dark = THREE.MathUtils.clamp(state.dark, 0, 1);
    this.matPrimary.color.lerpColors(this.lightPrimary, this.darkPrimary, dark);
    this.matSecondary.color.lerpColors(this.lightSecondary, this.darkSecondary, dark);
    this.matTick.color.set(dark > 0.5 ? "#c8cfc6" : "#6f6a5f");

    const energy = THREE.MathUtils.clamp(state.energy, 0, 1);
    const live = state.active && state.playing && !state.reduced;
    const bands = live ? state.bands : undefined;
    const bass = bands?.low ?? (live ? energy : 0);
    const mid = bands?.mid ?? (live ? energy : 0);
    const high = bands?.high ?? (live ? energy : 0);
    dt = THREE.MathUtils.clamp(dt, 0, .08);
    this.bassFloor += (bass - this.bassFloor) * (1 - Math.exp(-dt * 4));
    this.impact = live ? Math.max(this.impact * Math.exp(-dt * 8), Math.min(1, Math.max(0,bass-this.bassFloor)*2.6)) : 0;
    this.shimmer += (high - this.shimmer) * (1 - Math.exp(-dt * 14));
    if (state.reduced) this.speed = this.shimmer = 0;
    this.scanPhase += mid * dt * 1.25;
    const wake = THREE.MathUtils.clamp(0.35 + state.clarity * 0.65, 0, 1);
    const targetSpeed =
      state.reduced || !state.active
        ? 0
        : (state.playing ? 0.42 + bass * 0.68 + this.impact * 2.6 + this.shimmer * 0.18 : 0.14) * wake;

    // Flywheel-like inertia: smooth spin-up and gentle coast-down.
    const rate = targetSpeed > this.speed ? 9 : 3.4;
    this.speed += (targetSpeed - this.speed) * (1 - Math.exp(-Math.min(dt, 0.08) * rate));
    if (Math.abs(this.speed) < 0.0005 && targetSpeed === 0) this.speed = 0;

    if(state.active&&!this.awake){
      this.phaseAtLift=this.phase;
      this.scanAtLift=this.scanPhase;
    }
    this.awake=state.active;
    this.phase += this.speed * Math.min(dt, 0.08);
    this.travel.value = this.phase * 3.8;

    // Opposing direction and 2:1 angular speed keep both optical tracks legible.
    this.mainGear.rotation.z = this.phase ? -this.phase : 0;
    this.innerGear.rotation.z = this.phase * 1.5 + this.scanPhase;
    this.tickRing.rotation.z = this.phase * 0.22 + this.shimmer * 0.035;
    this.opticalRing.rotation.z = -this.phase * 1.18 - this.scanPhase * 1.6;
    this.mainPose=this.mainGear.rotation.z;
    this.innerPose=this.opticalRing.rotation.z;
    this.subGear.rotation.z = this.phase * 2.0;
    this.subRing.rotation.z = -this.phase * 1.65 - this.shimmer * 0.22;

    // Gentle luminous breathing on the optical arcs and jewel core
    const pulse = state.active ? 0.28 + state.clarity * 0.42 + (live ? mid * .38 + this.shimmer * .8 + this.impact * .42 : 0) : 0.12;
    this.matAccent.emissiveIntensity = pulse * .14;
    this.matTick.color.multiplyScalar(1 + this.shimmer * .5);
    this.matPinion.color.copy(this.accentColor);
    this.glassOpacity = .142 + .098*state.clarity + this.shimmer*.024;
    this.glass.opacity=this.glassOpacity;
    this.glass.color.copy(this.lightSecondary).lerp(this.darkSecondary,dark);
    this.bridge.opacity = .43 + mid*.08;
    this.matAccent.color.copy(this.accentColor).multiplyScalar(.54);
    this.matPinion.color.multiplyScalar(.74);
    this.matPinion.emissive.copy(this.accentColor);
    this.matPinion.emissiveIntensity = this.shimmer * .26;
    const jewelScale = 1 + this.shimmer * .2 + this.impact * .06;
    this.centerJewel.scale.set(jewelScale, jewelScale, 1);
  }
}
