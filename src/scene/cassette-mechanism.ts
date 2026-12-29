import * as THREE from "three";

// Realtime adaptation of RhineLabFilm's acetate and leader studies.
// © 2026 LBEILC, MIT. Drafting coordinates, Y down.
// The cassette compresses the stack in Z. The exposed table opens it to 1:1.
const pitch=.0025, depth=pitch/2, tau=Math.PI*2;
const point=(x:number,y:number,h:number)=>new THREE.Vector3(
  -.425+(x+6.64)*pitch,1.8-(y-22.96)*pitch,(h-70)*depth);
type Rail=[number,number,number][];
type Section=[number,number][];
function section(profile:Section,start=0,end=360){
  const sweep=(end-start)*Math.PI/180;
  const pts=profile.map(([r,h])=>new THREE.Vector2(r*pitch,(h-70)*depth));
  return new THREE.LatheGeometry(pts,Math.max(12,Math.ceil(sweep*36)),Math.PI/2+start*Math.PI/180,sweep)
    .rotateX(Math.PI/2);
}

function mesh(parent:THREE.Group,geometry:THREE.BufferGeometry,material:THREE.Material,order=0){
  const item=new THREE.Mesh(geometry,material);
  item.renderOrder=order;
  item.userData.excludeFromAO=order>0;
  parent.add(item);
  return item;
}

function bearing(parent:THREE.Group,small=false){
  const seat=new THREE.Group();
  seat.position.copy(small ? point(615,-196.4,70) : point(-6.64,22.96,70));
  if(small)seat.rotation.set(-.035,.005,0);
  parent.add(seat);
  return seat;
}

// The opaque capture also feeds the outer case's transmission pass. Blend
// these individual optical surfaces in draw order without writing depth.
function laminate(dark:{value:number},density:number,kind:"roof"|"liner"|"leader"|"throat"){
  return new THREE.ShaderMaterial({
    uniforms:{night:dark,density:{value:density},roof:{value:Number(kind==="roof")},
      throat:{value:Number(kind==="throat")},leader:{value:Number(kind==="leader")}},
    blending:THREE.CustomBlending,blendSrc:THREE.SrcAlphaFactor,blendDst:THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha:THREE.OneFactor,blendDstAlpha:THREE.OneMinusSrcAlphaFactor,
    depthWrite:false,side:THREE.DoubleSide,
    vertexShader:`
      varying vec3 eye,n,local;
      varying vec2 st;
      void main(){
        local=position; st=uv;
        vec3 axis=normal;
        #ifdef USE_INSTANCING
          local=(instanceMatrix*vec4(local,1.)).xyz;
          axis=mat3(instanceMatrix)*axis;
        #endif
        n=normalMatrix*axis;
        vec4 p=modelViewMatrix*vec4(local,1.);
        eye=-p.xyz;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      varying vec3 eye,n,local;
      varying vec2 st;
      uniform float night,density,roof,leader,throat;
      void main(){
        vec3 N=normalize(n),V=normalize(eye);
        float incidence=abs(dot(N,V));
        float grazing=1.-smoothstep(.44,.98,incidence);
        float path=1./max(.23,incidence);
        float densityAtAngle=density*(1.+roof*grazing*.85);
        float coverage=1.-exp(-densityAtAngle*path);
        vec3 r=reflect(-V,N);
        float sky=pow(max(0.,1.-abs(r.x*.77+r.y*.64+.15)),6.);
        float lamp=pow(max(0.,1.-abs(r.x-.29*r.y-.38)),15.);
        float a=atan(local.y,local.x);
        float radius=length(local.xy);
        float radial=radius>.58?(radius-.59)/.32:(radius-.34)/.23;
        float edge=1.-smoothstep(.01,.21,min(radial,1.-radial));
        float feather=roof*edge;
        float stock=.5+.5*sin(4.*a+.7)*cos(7.*a-.36);
        float glint=(.09*sky+.15*lamp)*(1.-.4*roof);
        vec3 ink=mix(vec3(.081,.078,.085),vec3(.028,.059,.089),night);
        vec3 silver=mix(vec3(.61,.58,.55),vec3(.25,.42,.55),night);
        vec3 color=mix(ink,silver,glint+.07*stock+.025*feather);
        if(throat>.5){
          float z=clamp((local.z+.131)/.124,0.,1.);
          float lip=exp(-abs(z-.36)*12.);
          color=mix(ink,silver,.03+.49*lip+.16*sky);
          coverage*=.21+.79*smoothstep(.15,.45,density);
        }
        color*=1.-.17*grazing;
        if(roof>.5){
          // Compression seams and the narrow diffusion zone under the bevel.
          float lap=smoothstep(.08,.33,radial)*(1.-smoothstep(.67,.96,radial));
          float tooling=min(min(abs(a-1.64),abs(a-1.91)),min(abs(a+1.96),abs(a+.86)));
          float seam=1.-smoothstep(.003,.009+fwidth(a),tooling);
          color+=silver*(.043*lap+.054*sky+.026*stock+.035*pow(.5+.5*cos(6.*a+.53),5.));
          if(radius<.58)color*=mix(vec3(1.05,.95,.91),vec3(1.),night);
          // Resolve a narrow bevel over its projected pixel footprint.
          vec2 shoulders=radius>.58?vec2(.616,.868):vec2(.369,.563);
          float dist=min(abs(radius-shoulders.x),abs(radius-shoulders.y));
          float footprint=max(.0015,fwidth(radius));
          float lip=exp(-dist/(.002+.43*footprint))*.004/(.003+footprint);
          color+=silver*(lip*.36+.055*exp(-dist*44.));
          coverage+=seam*step(.58,radius)*.13+.06*(1.-lap);
        }
        coverage+=feather*.13;
        #ifdef USE_INSTANCING
          color*=.52;
        #endif
        if(leader>.5){
          float margin=abs(2.*st.y-1.);
          coverage+=.18*pow(margin,5.);
          color+=silver*.023*(1.-margin);
          coverage*=smoothstep(0.,.12,st.x)*(1.-smoothstep(.76,1.,st.x));
        }
        gl_FragColor=vec4(color,min(.91,coverage));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
}

const rail=(points:Rail)=>new THREE.CatmullRomCurve3(points.map(([x,y,h])=>point(x,y,h)));
// A closed cable with two common external tangents. The two arcs are in
// their own bearing planes, so even the low run meets the tilted follower.
function cable(main:THREE.Group,sub:THREE.Group){
  const r=359*pitch,s=224*pitch;
  const seat=(o:THREE.Group,radius:number,h:number,a:number)=>
    new THREE.Vector3(radius*Math.cos(a),radius*Math.sin(a),(h-70)*depth)
      .applyQuaternion(o.quaternion).add(o.position);
  const gap=sub.position.clone().sub(main.position);
  const heading=Math.atan2(gap.y,gap.x);
  const offset=Math.acos((r-s)/gap.length());
  const lower=heading-offset,upper=heading+offset;
  const path:THREE.Vector3[]=[];
  const arc=(o:THREE.Group,radius:number,start:number,end:number,from:number,to:number)=>{
    for(let j=0;j<=80;j++){
      const f=j/80;
      const p=seat(o,radius,THREE.MathUtils.lerp(from,to,THREE.MathUtils.smoothstep(f,0,1)),
        THREE.MathUtils.lerp(start,end,f));
      path.push(p);
    }
  };
  arc(main,r,upper,lower+tau,128,48);
  arc(sub,s,lower,upper,59,59);
  // Piecewise linear spans do not bow past a tangent between distant points.
  const curve=new THREE.CurvePath<THREE.Vector3>();
  path.forEach((p,i)=>curve.add(new THREE.LineCurve3(p,path[(i+1)%path.length])));
  return new THREE.TubeGeometry(curve,384,.00245,6,true);
}

// Two separate in-plane rails form a crowned S, not a strip standing on edge.
function leader(parent:THREE.Group,outside:Rail,inside:Rail,stock:THREE.Material,edge:THREE.Material|null,order:number){
  const a=rail(outside),b=rail(inside),steps=96;
  const vertices:number[]=[],uv:number[]=[],indices:number[]=[];
  for(let i=0;i<=steps;i++){
    const t=i/steps;
    const p=a.getPointAt(t),q=b.getPointAt(t);
    vertices.push(...p.toArray(),...q.toArray(),q.x,q.y,q.z-.008,p.x,p.y,p.z-.008);
    uv.push(t,0,t,1,t,1,t,0);
    if(i)for(const j of [0,1,3]){
      const k=4*(i-1),u=k+j,v=k+(j+1)%4;
      indices.push(u,v,u+4,v,v+4,u+4);
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute("position",new THREE.Float32BufferAttribute(vertices,3));
  g.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(indices);
  g.computeVertexNormals();
  mesh(parent,g,stock,order);
  if(edge)for(const curve of [a,b]){
    const rail=new THREE.TubeGeometry(curve,steps,.002,6,false);
    // The polished lip feathers into the bobbin instead of ending in a hard cut.
    const pos=rail.attributes.position;
    for(let i=0;i<=steps;i++){
      const t=i/steps,c=curve.getPointAt(t);
      const width=THREE.MathUtils.smoothstep(t,0,.08)*(1-THREE.MathUtils.smoothstep(t,.85,1));
      for(let k=i*7;k<i*7+7;k++)pos.setXYZ(k,c.x+(pos.getX(k)-c.x)*width,
        c.y+(pos.getY(k)-c.y)*width,c.z+(pos.getZ(k)-c.z)*width);
    }
    mesh(parent,rail,edge,order+1);
  }
}

// Both arcs meet with a horizontal tangent at the shoulder. Ease the height
// change across the whole bend so the highlight follows the silhouette.
function supply(){
  const bend=new THREE.CurvePath<THREE.Vector3>();
  const join=point(3,406,72);
  bend.add(new THREE.CubicBezierCurve3(point(-219,313,136),point(-158,371,112),point(-86,406,72),join));
  bend.add(new THREE.CubicBezierCurve3(join,point(207,406,72),point(398,238,68),point(347,3,73)));
  const path=bend.getSpacedPoints(112);
  const vertices:number[]=[],indices:number[]=[];
  const center=point(-6.64,22.96,70);
  for(const [i,p] of path.entries()){
    const inner=p.clone().addScaledVector(p.clone().sub(center).setZ(0).normalize(),-.042);
    vertices.push(...p.toArray(),...inner.toArray(),inner.x,inner.y,p.z-.02,p.x,p.y,p.z-.02);
    if(i)for(let j=0;j<4;j++){
      const u=4*i+j,v=4*i+(j+1)%4;
      indices.push(u-4,v-4,u,v-4,v,u);
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute("position",new THREE.Float32BufferAttribute(vertices,3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}


// Only the cut sectors have flutes. The plain shoulder continues over them.
function flutes(material:THREE.Material){
  const angles=Array.from({length:214},(_,i)=>i*tau/214)
    .filter((_,i)=>i<=16||(i>=66&&i<=81)||(i>=138&&i<=153)||i>=176);
  const g=new THREE.BoxGeometry(6*pitch,6*pitch,58*depth);
  const teeth=new THREE.InstancedMesh(g,material,angles.length);
  const mark=new THREE.Object3D();
  angles.forEach((a,i)=>{
    mark.position.set(360*pitch*Math.cos(a),360*pitch*Math.sin(a),26*depth);
    mark.rotation.z=a;
    mark.updateMatrix();
    teeth.setMatrixAt(i,mark.matrix);
  });
  return teeth;
}

function routing(parent:THREE.Group,film:THREE.Material,matte:THREE.Material,rail:THREE.Material){
  leader(parent,[[329,163,101],[392,143,103],[444,99,103],[480,45,102],[495,-13,101],[489,-82,99],[466,-150,97]],
    [[345,105,104],[390,76,104],[422,35,101],[436,-16,94],[427,-84,88],[411,-148,92]],matte,null,3);
  leader(parent,[[84,356,149],[145,362,139],[211,354,134],[278,332,130],[347,295,126],[414,242,123],
    [466,175,119],[497,93,116],[501,16,114],[489,-55,112],[473,-124,109],[468,-196,104],[471,-224,101]],
    [[200,297,149],[249,283,140],[312,252,131],[370,208,124],[416,149,120],[441,84,117],[444,15,116],
    [432,-53,113],[416,-119,110],[403,-194,103],[404,-224,99]],film,rail,10);

}

export interface MechanismState {
  optics?:boolean;
  idle?:boolean;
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
  private dark={value:0};
  private drive=new THREE.Group();
  private idler=new THREE.Group();
  private track:THREE.Mesh;
  private matAccent=new THREE.MeshStandardMaterial({
    color:"#bd5c1a",emissive:"#b65116",metalness:.18,roughness:.56,side:THREE.DoubleSide
  });
  private matPinion=this.matAccent.clone();
  private rim=new THREE.MeshBasicMaterial({
    side:THREE.DoubleSide,depthWrite:false,blending:THREE.CustomBlending,
    blendSrc:THREE.SrcAlphaFactor,blendDst:THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha:THREE.OneFactor,blendDstAlpha:THREE.OneMinusSrcAlphaFactor
  });
  private wire=this.rim.clone();
  private roof=laminate(this.dark,.12,"roof");
  private throat=laminate(this.dark,.32,"throat");
  private body=laminate(this.dark,.16,"liner");
  private film=laminate(this.dark,.18,"leader");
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
    const liner=this.body,smoke=laminate(this.dark,.26,"liner");
    const main=bearing(this.root),sub=bearing(this.root,true);
    const crown=bearing(this.lenses),cap=bearing(this.lenses,true);
    main.add(this.drive);
    sub.add(this.idler);
    // Drive shoe, stepped flange and cut rim. The annular bore stays open.
    mesh(main,section([[209,36],[223,10],[235,3],[338,3],[361,16],[361,55],[355,67]]),liner,1);
    for(const [a,b] of [[5,98],[111,179],[185,232],[237,283],[305,357]]){
      mesh(main,section([[351,16],[370,18],[370,44],[365,68],[357,76]],a,b),smoke,2);
    }
    mesh(this.drive,section([[207,10],[207,117],[221,128],[228,118],[228,21],[218,8]]),smoke,2);
    const slots=flutes(smoke);
    slots.userData.excludeFromAO=true;
    slots.renderOrder=2;
    this.drive.add(slots);
    mesh(main,section([[222,70],[234,51],[333,50],[353,58],[353,102],[346,117],[331,120]]),liner,3);
    mesh(main,section([[355,64],[364,69],[364,130],[359,136]]),liner,3);
    mesh(crown,section([[222,94],[221,128],[246,141],[334,136],[355,126],[356,104],[351,98],[239,92]]),liner,4);
    mesh(crown,section([[364,131],[357,139],[344,149],[246,157],[241,153],[234,131],[228,118]]),this.roof,5);
    this.track=mesh(main,section([[207,109],[204,112],[204,127],[206,130],[209,132],[217,131],[220,128],[220,111],[207,109]],109,222),this.matAccent);
    mesh(main,section([[203,41],[203,105],[206,110],[219,110],[223,104]]),liner,3);
    mesh(main,section([[214,40],[215,41],[216,40]]),this.wire,2);
    mesh(main,section([[208,110],[208,123],[219,130],[221,127]]),liner,4);
    mesh(this.root,supply(),this.matAccent);
    // Low follower with two windings under a clear collar and an offset hub.
    mesh(sub,section([[134,63],[141,62],[168,58],[183,53],[190,38],[197,32],[206,35],[213,54],[218,66]]),smoke,2);
    mesh(sub,section([[96,4],[132,5],[210,6],[218,16],[218,66],[212,73]]),smoke,2);
    mesh(sub,section([[221,9],[224,17],[225,32],[224,62],[226,81],[228,93]]),liner,4);
    mesh(sub,section([[196,8],[212,13],[215,17],[216,25],[208,37],[211,41],[212,57],[217,66]]),smoke,3);
    mesh(sub,section([[73,-35],[80,-21],[92,-7],[97,8],[101,25],[106,46],[112,63]]),this.throat,3);
    mesh(sub,section([[74,-35],[76,-33],[78,-32]]),this.wire,4);
    for(const h of [20,39]){
      mesh(sub,section([[214,h],[215,h+1],[215,h+10],[214,h+11]]),this.matAccent);
    }
    this.idler.position.set(10*pitch,5*pitch,-3.5*depth);
    this.idler.scale.x=.962;
    mesh(this.idler,section([[100,65],[98,67],[98,71],[100,73],[103,74],[125,74],[129,73],[131,71],[131,67],[129,65],[100,65]]),this.matPinion);
    mesh(this.idler,section([[134,20],[136,71],[157,87],[184,83],[199,69],[201,15]]),smoke,3);
    mesh(cap,section([[227,66],[229,93],[208,95],[147,101],[136,90],[137,71]]),this.roof,5);
    routing(this.lenses,this.film,liner,this.rim);
    mesh(this.root,cable(main,sub),this.wire,2);

    this.root.add(this.lenses);
    this.resetShot();
  }

  syncDrive(other:CassetteMechanism){
    this.phase=other.phase;
    this.scanPhase=other.scanPhase;
    this.speed=other.speed;
    this.bassFloor=other.bassFloor;
    this.impact=other.impact;
    this.shimmer=other.shimmer;
  }

  resetShot(){
    this.setExposure(0,0);
  }

  setExposure(close:number,tilt:number){
    this.body.uniforms.density.value=.13-.049*close+.166*tilt;
    this.throat.uniforms.density.value=.23-.08*close+1.21*tilt;
    this.roof.uniforms.density.value=.225-.064*close+.24*tilt;
    this.film.uniforms.density.value=.22-.12*close+1.01*tilt;
    this.rim.opacity=.25+.08*tilt;
    this.wire.opacity=.24+.045*tilt;
  }

  update(dt: number, state: MechanismState) {
    if (state.accentHex && state.accentHex !== this.lastAccent) {
      this.lastAccent = state.accentHex;
      this.accentColor.set(state.accentHex);
      this.matAccent.color.copy(this.accentColor);
      this.matAccent.emissive.copy(this.accentColor);
    }

    const dark = THREE.MathUtils.clamp(state.dark, 0, 1);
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
    const idleSpeed=state.optics ? (state.idle ? .26 : 0) : .14;
    const drive=.42+bass*.68+this.impact*2.6+this.shimmer*.18;
    const targetSpeed =
      state.reduced || !state.active
        ? 0
        : (state.playing ? drive : idleSpeed) * wake;

    // Flywheel-like inertia: smooth spin-up and gentle coast-down.
    const rate = state.optics ? (targetSpeed>this.speed?22:6) : (targetSpeed > this.speed ? 9 : 3.4);
    this.speed += (targetSpeed - this.speed) * (1 - Math.exp(-Math.min(dt, 0.08) * rate));
    if (Math.abs(this.speed) < 0.0005 && targetSpeed === 0) this.speed = 0;

    this.phase += this.speed * dt;
    // The stock is anchored at both guides. Only the internal drive runs.
    this.drive.rotation.z=this.phase ? -this.phase : 0;
    this.track.rotation.z=.105*Math.sin(this.phase*.67+this.scanPhase);
    this.idler.rotation.z=this.phase*2;
    const pulse = state.active ? .28+state.clarity*.42+(live ? mid*.38+this.shimmer*.8+this.impact*.42 : 0) : .12;
    this.matAccent.emissiveIntensity=pulse*.11;
    this.matAccent.color.copy(this.accentColor).multiplyScalar(.45);
    this.matPinion.color.copy(this.matAccent.color);
    this.matPinion.emissive.copy(this.matAccent.emissive);
    this.matPinion.emissiveIntensity=this.matAccent.emissiveIntensity+(live ? this.shimmer*.14 : 0);
    this.dark.value=dark;
    this.rim.color.set("#fffaf5").lerp(this.cool,dark);
    this.wire.color.set("#81797a").lerp(this.cool,dark);
  }
  private cool=new THREE.Color("#799dad");
}
