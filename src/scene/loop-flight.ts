// Endless records. Real-time adaptation of LBEILC's helical, rail, dolly,
// serials and extraction algorithms (MIT, see THIRD_PARTY_NOTICES.md).
import * as THREE from 'three'
import type {SpindleShot} from './study-passage'

export const LOOP_FILES=142, START=5286, STOP=5416
const tau=2*Math.PI, rad=tau/360, {sin,cos,sqrt,min,max}=Math
const V=THREE.Vector3, lerp=THREE.MathUtils.lerp
const ease=(x:number,a:number,b:number)=>THREE.MathUtils.smoothstep(x,a,b)
const wave=(a:number,base:number,...terms:number[])=>{
  for(let k=0;k<terms.length;k+=2){
    const w=a*(1+k/2)
    base+=cos(w)*terms[k]+sin(w)*terms[k+1]
  }
  return base
}

// Low-order periodic fits in 1920-wide gate units. Fit the two lobes,
// tangent direction, rake and spin separately. The contour isn't symmetric.
function station(t:number){
  const a=t*tau, z=-107*sin(a), k=1-z/6470
  const x=wave(a,-.81,365.07,-11.18,.18,-.09,48.19,-4.12,-1.07,2.16,3.11,-2.3,-.13,-.53,-.77,.89,-1.25,.4,-1,-.46,.64,.39,.18,-.39)
  const y=wave(a,-11.89,-1.64,-1.91,10.24,159.59,1.9,.71,3.58,17.75,.03,.6,-1.71,-3.86,.08,-.78,-.33,-1.64,.04,-.53,.24,.56,.05,.57,.28,.78)
  const theta=rad*wave(a,-90,.61,-139.35,-.92,.33,.75,-.57,1.03,-.8,1.59,4.99,.8,.42,-2.54,-.15,.16,-.42,-.94,-2.11)
  const spin=a+rad*wave(a,-79.09,8.66,-.25,-.56,2.1,1.69,-1.59,.78,-.86,.16,.11,.72,.15,-1.34,-.03)
  const rake=wave(a,.759,-.043,-.001,.042,.072,.074,.029,0,-.002,-.05,.003,-.004,-.016,.019,.022,.003,-.028,.004,.005,.005,-.005,.013,-.01,-.004,.009)
  const w=wave(a,48.7,-.37,-.75,-.47,-.16,-.12,.28,.37,.12,-.08,-.31)
  const h=wave(a,32.45,-.78,-.06,-.42,-.71,.13,.26,.23,-.15)
  const d=1.45*sqrt(1-rake*rake)
  const p=new V((x-d*cos(theta))*k,(y+d*sin(theta))*k,z)
  const ray=new V(0,0,6470).sub(p).normalize()
  const n=new V(sin(theta),cos(theta),0).projectOnPlane(ray).normalize()
  // Angular harmonics of the broad key and transverse softbox gradient.
  const lamp=wave(a,187.5,14.4,2.1,-12.5,-11.2,5.3,-6.1,0,2.3,3.7,15.5,.8,-1.3,-2.5,-4.2,-5.1,.4,2.2,0)
  const gradient=wave(a,-1.6,17.2,-4.5,7.5,12.3,5.8,-8.5,2,12.7,1.9,-.4,.9,2.2,-.8,-9.7,-1,-1.3,.8,-5.3)
  return {p,n,ray,spin,rake,lamp,gradient,scale:new V(w/48.4,h/34.55,.925).multiplyScalar(k)}
}
const stocks=Array.from({length:LOOP_FILES},(_,i)=>station(i/LOOP_FILES))
// The two lobes wind in opposite directions. The signed normal vanishes
// at both crossings, keeping the front and rear stacks in registration.
const outward=stocks.map((_,i)=>{
  const tangent=stocks[(i+1)%LOOP_FILES].p.clone().sub(stocks[(i+LOOP_FILES-1)%LOOP_FILES].p)
  return new V(tangent.y,-tangent.x,0).normalize().multiplyScalar(cos(tau*i/LOOP_FILES))
})
const matrix=new THREE.Matrix4(),u=new V(),v=new V(),w=new V(),axis=new V(),ray=new V()
const q=new THREE.Quaternion()

function orient(o:THREE.Object3D,n:THREE.Vector3,d:THREE.Vector3,pitch:number){
  axis.crossVectors(n,d).multiplyScalar(sqrt(1-pitch*pitch)).addScaledVector(d,pitch)
  o.quaternion.setFromRotationMatrix(matrix.makeBasis(n,v.crossVectors(axis,n),axis))
}

// Camera yaw, elevation, roll, field width, lens, principal point,
// winding correction, axial rake, toe-in, size and banking. Resampled
// and smoothed controls, not playback of per-frame transform tables.
const crane=[
 [5342,-34,-1,-121,339,46,1295,401,-26,.33,-5.5,.907,.23],
 [5348,-37,-4,-111,379,48,1454,306,-22,.25,-2.7,.895,.15],
 [5354,-34,-11,-93,401,47,1746,196,-18,.23,-3,.885,.1],
 [5360,-33,-14,-82,421,49,1790,147,-7,.09,-.6,.909,.10],
 [5366,-29,-14,-72,464,53,1701,97,1,.005,.8,.927,.17],
 [5372,-22,-11,-61,504,55,1717,60,4,.196,4,.912,.18],
 [5378,-16,-7,-47,576,57,1643,153,10,.47,6,.905,.24],
 [5384,-10,-4,-35,702,61,1445,338,16,.615,3,.903,.2],
 [5390,-2,-2.4,-23,970,69,1196,460,16,.72,1,.908,.07],
 [5396,1.9,-2.4,-12,1398,82,1014,513,15,.84,.6,.956,0],
 [5402,2.47,-1.5,-4,1718,91,965,521,11,.93,.1,.989,0],
 [5408,1.24,-.25,-.54,1853,100,963,532,5,1.04,0,1,0],
 [5414,.14,-.04,0,1914,117,960,539,1,1,0,1,0],
 [5416,0,0,0,1920,121.3125,960,540,0,1,0,1,0]
]
function curve(rows:number[][],f:number,out:number[]){
  let i=1
  while(i<rows.length-1&&rows[i][0]<f)i++
  const a=rows[max(0,i-2)],b=rows[i-1],c=rows[i],d=rows[min(i+1,rows.length-1)]
  const dt=c[0]-b[0],t=max(0,min(1,(f-b[0])/dt))
  for(let j=1;j<c.length;j++){
    const m=(c[j]-a[j])*dt/(c[0]-a[0]),n=(d[j]-b[j])*dt/(d[0]-b[0])
    out[j-1]=lerp(b[j],c[j],t*t*(3-2*t))+t*(1-t)*(m*(1-t)-n*t)
  }
  return out
}
const gates=[
 [5342,.3,.37,.51,.43,.46],[5351,.15,.23,.32,.31,.38],[5358,.08,.15,.306,.32,.33],
 [5365,.035,.057,.27,.30,.36],[5372,.14,.28,.38,.36,.33],[5378,.29,.41,.53,.24,.25],
 [5385,.56,.61,.56,.012,.15],[5390,.51,.67,.64,.022,.14],[5395,.61,.73,.75,.1,.17],[5402,.7,.78,.79,.49,.52]
]
const pivot=new V(),right=new V(),up=new V(),view=new V(),inv=new THREE.Quaternion()
const values:number[]=[],band:number[]=[]
function cameraRig(f:number){
  const [yaw,tilt,bank,width,lens]=curve(crane,f,values)
  curve(gates,f,band)
  view.set(sin(yaw*rad)*cos(tilt*rad),sin(tilt*rad),cos(yaw*rad)*cos(tilt*rad))
  right.set(view.z,0,-view.x).normalize().applyAxisAngle(view,bank*rad)
  up.crossVectors(view,right)
  inv.setFromRotationMatrix(matrix.makeBasis(right,up,view)).invert()
  pivot.copy(view).multiplyScalar(width*lens/36)
}
function bearing(j:number,f:number,o:THREE.Object3D,s=stocks[j]){
  const [,,,,,,,correction,rake,toe,size,bank]=values
  const gate=ease(j,100,112)*(1-ease(j,138,145))*ease(f,5378,5392)*(1-ease(f,5399,5415))
  const pitch=min(.994,s.rake*rake)*(1-.662*gate)
  orient(o,s.n,s.ray,pitch)
  if(f<5406){
    q.copy(o.quaternion)
    ray.copy(pivot).sub(s.p).normalize()
    w.copy(stocks[(j+1)%LOOP_FILES].p).sub(stocks[(j+LOOP_FILES-1)%LOOP_FILES].p)
    u.crossVectors(ray,w).normalize().applyAxisAngle(ray,-toe*rad)
    let r=min(.967,s.rake*rake+bank*(.1+.5*Math.tanh((j-92)/7.55)))
    let near=lerp(band[0],band[1],ease(j,76,91))
    near=lerp(near,band[2],ease(j,91,100))
    near=lerp(near,band[3],ease(j,100,111))
    near=lerp(near,band[4],ease(j,111,125))
    r=lerp(r,near,ease(j,56,75)*(1-ease(j,125,138))*(1-ease(f,5393,5403)))
    orient(o,u,ray,r)
    o.quaternion.slerp(q,ease(f,5386,5406))
  }
  const lean=-59+29*ease(f,5349,5363)-8*ease(f,5364,5374)+40*ease(f,5375,5384)-2*ease(f,5384,5399)
  o.position.copy(s.p).sub(pivot).applyQuaternion(inv)
  o.quaternion.premultiply(inv)
  o.rotateZ(s.spin-(f-5410)*tau/250+rad*(correction+lean*ease(j,54,73)*(1-ease(j,105,123))))
  o.scale.copy(s.scale)
  o.scale.x*=size;o.scale.y*=size
}

// Work in the lens frame while the camera passes between the jackets.
// The printed sleeves slide past the lens before the rising bank takes over.
const serial=[
 [5286,-3,340,280,290,89,96,-72,42,68],
 [5289,0,432,35,327,94,88,-62,51,55],
 [5292,2,312,211,324,118,87,-61,24,45],
 [5295,5,529,517,302,107,97,-70,1,58],
 [5298,8,744,767,278,88,106,-74,-25,66],
 [5301,10,719,887,271,83,110,-79,-27,67],
 [5304,13,1030,1240,275,87,98,-87,-26,73],
 [5306,15,1252,1479,316,75,78,-91,-11,78],
 [5308,17,1290,1516,487,68,54,-81,6,83],
 [5310,18,1136,1540,598,43,50,-61,7,74],
 [5314,20,1293,1519,677,53,57,-58,1,64],
 [5317,21,1393,1652,549,41,63,-68,7,62],
 [5322,22,1000,2680,540,145,91,-85,-5,73]
]
// Rising bank, projected knots at indices 94,101,108,115,122.
const lift=[
 [5314,5366,5961,288,-5,27,-25,2464,3258,176,0,27,-12,1683,2111,118,21,14,1,612,1430,97,49,13,19,-629,960,168,46,13,24],
 [5318,4350,5020,195,27,19,-18,2650,2360,137,25,16,-5,1320,1090,115,17,17,10,375,480,170,32,12,13,-240,150,335,47,10,27],
 [5323,3372,3245,158,7,21,-19,1983,1548,112,2,19,-4,798,807,142,2,20,15,456,429,249,21,7,21,241,166,471,39,2,12],
 [5327,2032,2693,131,-2,11,-23,1249,1408,124,-7,14,2,671,790,159,-6,10,13,567,423,262,17,8,23,433,217,453,36,3,15],
 [5332,1684,2501,127,-7,8,-23,925,1391,141,-14,11,-1,713,737,188,-8,9,13,716,386,294,1,3,15,697,227,469,25,-5,13],
 [5336,1166,2215,133,-16,9,-18,717,1218,156,-20,13,1,760,668,207,-13,11,9,893,353,316,-3,4,11,863,199,481,15,4,16],
 [5340,709,2084,162,-18,11,-18,671,1041,184,-23,19,2,838,522,219,-19,11,8,1096,258,310,-13,9,13,1059,142,471,9,8,13],
 [5344,609,1697,194,-21,16,-9,688,883,217,-17,20,5,1086,319,246,-14,14,11,1287,87,313,-12,6,17,1294,-38,414,10,4,21],
 [5349,570,1260,233,-7,28,9,882,610,240,3,20,7,1300,108,266,20,12,13,1590,-145,328,23,10,19,1750,-400,385,24,1,25]
]
const lensKeys=[
 [5286,34,840,-260],[5290,33,600,-290],[5299,33,412,-156],[5310,33,655,455],
 [5318,34,790,963],[5323,35,759,904],[5330,39,850,750],[5336,43,1065,540],[5342,46,1295,401]
]
const focus:number[]=[],pan:number[]=[],lifted:number[]=[],sample:number[]=[]
const knots=Array.from({length:5},(_,j)=>[j,0,0,0,0,0,0])
const guide=new THREE.Object3D()
function through(x:number,y:number,d:number,angle:number,rise:number,twist:number,near:boolean){
  const [lens,cx,cy]=focus
  guide.position.set(x-cx,cy-y,-lens*1920/36).multiplyScalar(d/1920)
  ray.copy(guide.position).normalize()
  u.set(cos(angle),-sin(angle),0).projectOnPlane(ray).normalize()
  v.copy(u).multiplyScalar(cos(rise)).addScaledVector(ray,sin(rise))
  w.crossVectors(u,ray).multiplyScalar(near?-cos(twist):sin(twist))
  const b=near?-sin(twist):-cos(twist)
  w.addScaledVector(ray,b*cos(rise)).addScaledVector(u,-b*sin(rise))
  axis.crossVectors(w,v)
  if(near){
    guide.position.addScaledVector(w,13.43).addScaledVector(v,32.8).addScaledVector(axis,-1.917)
    w.negate();v.negate()
  }
  guide.quaternion.setFromRotationMatrix(matrix.makeBasis(w,v,axis))
}
function closeUp(o:THREE.Object3D,j:number,f:number){
  const [idx,x,y,dx,dy,d,angle,rise,bank]=pan
  const i=j-10-idx
  const depth=d*(1+.023*i+.004*i*i)*(1-.143*ease(f,5302,5307)*(1-ease(f,5314,5319)))*
    (1-.19*ease(f,5298,5307)*(1-ease(f,5312,5318)))
  const tilt=angle-23*ease(f,5305,5309)*(1-ease(f,5316,5320))*ease(i,-.7,1.05)
  // The near and far sleeves fan apart in the macro pass. Open a sight
  // line through the stack instead of painting a bright stripe on a face.
  const open=ease(f,5291,5304)*(1-ease(f,5306,5315))
  const spacing=open*(244*ease(j,24,25)-270)
  through(x+dx*i+30*ease(i,2,3)+47*ease(i,.5,2.1)+spacing,y+dy*i,depth,
    (tilt-2.1*max(-4,min(5,i))+10*open)*rad,(rise-1.08*i)*rad,
    -(bank+min(49,max(-19,i*17.7))+ease(f,5298,5309)*(-12+8*sin(i)))*rad,true)
  o.position.copy(guide.position)
  o.quaternion.copy(guide.quaternion)
  o.scale.set(.534,1.298,1)
}
function rising(o:THREE.Object3D,j:number,f:number){
  const [x,y,d,angle,rise,bank]=curve(knots,(j-94)/7,sample)
  const grab=ease(f,5314,5323)*(1-ease(f,5334,5346))
  through(x-grab*169*(1-ease(j,110,122)),y+max(0,94-j)*132+grab*29+ease(f,5317,5321)*(1-ease(f,5321,5325))*73,d*(1-.107*grab),
    rad*(angle-19*ease(f,5316,5320)*(1-ease(f,5322,5326))-5.4*ease(f,5322,5327)*(1-ease(f,5327,5331))),
    rad*(rise-16*ease(f,5319,5325)*(1-ease(f,5337,5344))),
    rad*(bank+13*grab-26*ease(f,5328,5338)*(1-ease(f,5343,5349))),false)
  const t=1-ease(f,5339,5350)
  o.position.lerp(guide.position,t)
  // One bearing crosses pi several times during the hand-off. Keep the
  // original signed spindle axis instead of switching to the shorter arc.
  if(j===118){
    q.copy(guide.quaternion).invert().multiply(o.quaternion)
    const sign=q.z>0?-1:1
    const len=Math.hypot(q.x,q.y,q.z)
    if(len>1e-8){
      axis.set(q.x/len,q.y/len,q.z/len).multiplyScalar(sign)
      const angle=2*Math.acos(THREE.MathUtils.clamp(sign*q.w,-1,1))
      o.quaternion.copy(guide.quaternion).multiply(q.setFromAxisAngle(axis,angle*(1-t)))
    }else o.quaternion.copy(guide.quaternion)
  }else o.quaternion.slerp(guide.quaternion,t)
}

// The return leg is already seen behind the macro rack. Use the idle
// bearings for this camera-relative pass before the rear arc opens.
function returnLeg(o:THREE.Object3D,j:number,f:number){
  const i=(j-38)/48
  const move=ease(f,5320,5344),exit=ease(f,5342,5354)
  const x=lerp(-460,2180,i)+move*810+exit*1530
  const y=665+move*(-220+340*i)-340*exit+63*sin(i*7+move)
  through(x,y,456+52*move,-rad*(109-15*i),-rad*(32-12*i),-rad*(89+9*sin(i*8)),true)
  o.position.copy(guide.position).addScaledVector(w,13.43).addScaledVector(v,32.8).addScaledVector(axis,1.917)
  o.quaternion.copy(guide.quaternion)
  o.scale.setScalar(1)
}

export function studioAttributes(){
  const coeffs=new THREE.InstancedBufferAttribute(new Float32Array(LOOP_FILES*4),4)
  stocks.forEach(({lamp,gradient,n},i)=>coeffs.setXYZW(i,lamp,gradient,n.x,n.y))
  return coeffs
}

// Convert the film gate to an orbitable rig. All coordinates are relative
// to one camera at z=16. The host orbit and its projection are untouched.
export class LoopFlight {
  camera=new THREE.PerspectiveCamera()
  private pose=new THREE.Object3D()
  private lens=0
  private sx=0
  private sy=0
  private neutral=new THREE.Quaternion()
  private face=new THREE.Quaternion(1,0,0,0)
  private eye=new V(0,0,16)

  // Only the projected camera returns from a user's orbit. Leave navigation
  // and the live entrance lens intact. The rack reaches the lens at 5321.
  extract(loop:THREE.InstancedMesh,t:number,shot?:SpindleShot){
    if(!shot||t<=0)return
    const camera=this.camera
    const home=THREE.MathUtils.smootherstep(t,0,.38)
    camera.position.lerp(this.eye,home)
    camera.quaternion.slerp(this.neutral,home)
    if(t<=.515)return

    // Leaf 110 is on the near rail of the original rising bank. Slip this
    // one file out along its short axis before turning towards the lens.
    const index=110,pose=this.pose
    loop.getMatrixAt(index,matrix)
    matrix.decompose(pose.position,pose.quaternion,pose.scale)
    const slide=THREE.MathUtils.smootherstep(t,.535,.91)
    const turn=THREE.MathUtils.smootherstep(t,.615,.925)
    const follow=THREE.MathUtils.smootherstep(t,.515,.91)
    const m=camera.projectionMatrix.elements
    const d0=this.eye.z-pose.position.z
    const x=m[0]*pose.position.x/d0-m[8],y=m[5]*pose.position.y/d0-m[9]
    pose.position.x+=6.8*slide
    pose.position.y+=1.7*slide+.42*sin(Math.PI*slide)
    pose.position.z+=.72*slide
    q.setFromAxisAngle(axis.set(0,0,1),shot.bank).multiply(this.face)
    pose.quaternion.slerp(q,turn)
    pose.scale.lerp(u.set(5/96.8,3.7/69.1,.33/3.59),THREE.MathUtils.smootherstep(t,.73,.925))
    pose.updateMatrix()
    loop.setMatrixAt(index,pose.matrix)

    // Follow the moving centre continuously. By the overlap both cameras
    // see the same cassette, at the same distance, angle and image scale.
    const ox=m[8]*(1-follow),oy=m[9]*(1-follow)
    const distance=lerp(d0,shot.distance,follow)
    const span=lerp(2*d0/m[5],shot.span,follow)
      +.30*sin(Math.PI*THREE.MathUtils.smootherstep(t,.68,.925))
    // Track the centre in film coordinates. Interpolating world positions
    // alone throws the top corner out of frame during the banking turn.
    const arc=sin(Math.PI*follow)
    const cx=(x+m[8])*(1-follow)+.20*arc
    const cy=(y+m[9])*(1-follow)+.065*arc
    camera.position.set(pose.position.x-cx*span*camera.aspect/2,
      pose.position.y-cy*span/2+shot.aimY*follow,pose.position.z+distance)
    camera.fov=2*Math.atan(span/(2*distance))/rad
    camera.updateProjectionMatrix()
    m[8]=ox;m[9]=oy
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
    const levels=loop.geometry.getAttribute('reveal') as THREE.InstancedBufferAttribute
    const release=THREE.MathUtils.smootherstep(t,.69,.89)
    const rearRelease=THREE.MathUtils.smootherstep(t,.57,.75)
    for(let j=0;j<loop.count;j++){
      if(j===index)continue
      const rear=j>=38&&j<=86
      levels.setX(j,levels.getX(j)*(1-(rear?rearRelease:release)))
    }
    levels.needsUpdate=true
    loop.instanceMatrix.needsUpdate=true
  }
  update(loop:THREE.InstancedMesh,f:number,spin:number,music?:{low:number,mid:number,high:number}){
    cameraRig(f)
    if(f<5342)curve(lensKeys,f,focus)
    else {focus[0]=values[4];focus[1]=values[5];focus[2]=values[6]}
    if(f<5323)curve(serial,f,pan)
    if(f<5350){
      curve(lift,f,lifted)
      for(let i=0;i<5;i++)for(let j=0;j<6;j++)knots[i][j+1]=lifted[i*6+j]
    }
    this.lens=focus[0]
    this.sx=focus[1];this.sy=focus[2]
    const o=this.pose,scale=16/pivot.length()
    const visible=loop.geometry.getAttribute('reveal') as THREE.InstancedBufferAttribute
    const moving=music && music.low+music.mid+music.high>.0001
    for(let j=0;j<LOOP_FILES;j++){
      let opacity=1
      if(j>=38&&j<=86&&f<5349){
        returnLeg(o,j,f)
        opacity=.67*ease(f,5289,5319)*(1-ease(f,5339,5349))
      }else if(j<38&&f<5323){
        closeUp(o,j,f)
        opacity=1-ease(f,5317,5322)
      }else{
        bearing(j,f,o)
        if(j>=88&&j<=122){
          if(f<5350)rising(o,j,f)
          opacity=ease(f,5314,5318)
        }else if(j>=17&&j<=86)opacity=ease(f,5349,5358)
        else opacity=ease(f,5334,5344)
        o.rotateZ(spin)
        if(moving){
          // Move each sleeve along the fitted rail normal in film pixels.
          // Long waves wrap at the seam. Leave the lens and spin clock alone.
          const a=tau*j/LOOP_FILES
          const swell=music.low*(17+5*cos(2*a+3*spin))
          const ripple=music.mid*sin(3*a+4*spin)
          o.position.addScaledVector(outward[j],swell+8*ripple)
          o.rotateZ(rad*(4*ripple+6*music.high*sin(5*a+6*spin)))
        }
      }
      o.position.multiplyScalar(scale);o.position.z+=16
      o.scale.multiplyScalar(scale)
      o.updateMatrix()
      loop.setMatrixAt(j,o.matrix)
      visible.setX(j,opacity)
    }
    visible.needsUpdate=true
    loop.instanceMatrix.needsUpdate=true
  }
  project(src:THREE.PerspectiveCamera){
    const c=this.camera.copy(src),aspect=c.aspect
    const fit=min(1,(16/9)/aspect)
    c.fov=2*Math.atan(18/(this.lens*aspect*fit))/rad
    c.near=.035
    c.updateProjectionMatrix()
    c.projectionMatrix.elements[8]=(960-this.sx)/960*fit
    c.projectionMatrix.elements[9]=(this.sy-540)/960*fit*aspect
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert()
    return c
  }
}
