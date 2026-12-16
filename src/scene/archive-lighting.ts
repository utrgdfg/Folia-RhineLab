import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

export type LightingLook = "baseline" | "refined";

// The archive and its independent viewer use the same studio illumination.
// Each renderer needs its own PMREM render target / WebGL texture.
export function createArchiveLighting(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  look: LightingLook = "baseline",
) {
  const refined = look === "refined";
  renderer.toneMappingExposure = refined ? 1.0 : 1.05;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  // Long stripboxes, photographed once by the environment camera. A narrow
  // negative fill beside the key outlines the bevel when the case rotates.
  const box = new THREE.BoxGeometry(1,1,1);
  function softbox(x:number,y:number,z:number,w:number,h:number,d:number,power:number){
    const mat = new THREE.MeshBasicMaterial({toneMapped:false});
    mat.color.setRGB(power,power*.956,power*.89);
    const screen = new THREE.Mesh(box,mat);
    screen.position.set(x,y+3.5,z);
    screen.scale.set(w,h,d);
    room.add(screen);
  }
  softbox(-4.7,1.8,6.5,.44,10,.12,32);
  softbox(-3.8,1.8,6.5,1.3,10,.12,.018);
  softbox(4,3.4,-7,8,.32,.1,38);
  softbox(6.4,1,2,.1,8,.92,12);
  const envTarget = pmrem.fromScene(room, 0.022);
  scene.environment = envTarget.texture;
  scene.userData.environmentTarget = envTarget;
  room.dispose();
  pmrem.dispose();
  scene.environmentIntensity = refined ? 0.52 : 0.48;
  scene.add(
    new THREE.HemisphereLight(
      "#fffaf5",
      refined ? "#b49b80" : "#b4a18c",
      refined ? 0.45 : 0.39,
    ),
  );
  const key = new THREE.DirectionalLight(
    refined ? "#fff4e5" : "#fff7ed",
    refined ? 1.7 : 1.68,
  );
  key.position.set(
    ...((refined ? [-8, 14, 4] : [-9, 10, -8]) as [number, number, number]),
  );
  const fill = new THREE.DirectionalLight("#fff1df", refined ? 0.3 : 0.34);
  fill.position.set(4, 3, 10);
  scene.add(key, fill);
  return key;
}
