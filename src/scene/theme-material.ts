import * as THREE from "three";
import type {ResinLight} from "./resin";

const surfaces: Record<string, string> = {
  Frosted_Polymer: "#626b70", Ivory_Edges: "#687277", Optical_Diffuser: "#192226",
  Titanium_Fasteners: "#b1b9bb", Index_Inlay: "#c6a36b", Printed_Label: "#303a3e",
  Subsurface_Optics: "#939e9f", Optical_Edges: "#bbc3bc", Carbon_Ink: "#b6bdb8",
};
/** Extend existing optical shaders; one float per instance avoids new meshes or passes. */
export function themeMaterial(material: THREE.Material, name: string, instanced = false, subduedIndex = { value: 0 }, resin?: ResinLight) {
  const amount = { value: 0 };
  if(name==="Optical_Diffuser" && resin){
    material.depthWrite=false;
    material.blending=THREE.CustomBlending;
    material.blendSrc=THREE.OneFactor;
    material.blendDst=THREE.OneMinusSrcAlphaFactor;
    material.side=THREE.FrontSide;
  }
  const before = material.onBeforeCompile;
  const cache = material.customProgramCacheKey.bind(material)();
  const color = new THREE.Color(surfaces[name] ?? (name.includes("Orange") ? "#bb8850" : "#969f9f"));
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    if (name === "Frosted_Polymer" || (resin && (name === "Index_Inlay" || name === "Ivory_Edges"))) {
      // A non-finite edge normal can poison the transmission mip chain across many cards.
      // Keep both view-space normals finite before Three computes lighting and refraction.
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <normal_fragment_begin>", `#include <normal_fragment_begin>
        if (any(isnan(normal)) || any(isinf(normal))) {
          normal = nonPerturbedNormal = vec3(0.0, 0.0, 1.0);
        }`,
      );
    }
    shader.uniforms.rhineTheme = amount;
    shader.uniforms.rhineDarkSurface = { value: color };
    shader.uniforms.rhineSubduedIndex = subduedIndex;
    if (instanced) {
      shader.vertexShader = "attribute float archiveTheme; varying float vRhineTheme;\n" + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvRhineTheme = archiveTheme;");
      shader.fragmentShader = "varying float vRhineTheme;\n" + shader.fragmentShader;
    }
    shader.fragmentShader = "uniform float rhineTheme; uniform vec3 rhineDarkSurface; uniform float rhineSubduedIndex;\n" + shader.fragmentShader;
    const mix = instanced ? "vRhineTheme" : "rhineTheme";
    const printed = name === "Printed_Canvas";
    const anchor = printed ? "#include <opaque_fragment>" : "#include <roughnessmap_fragment>";
    const dark = printed
      ? "mix(vec3(0.023, 0.032, 0.037), vec3(0.78, 0.78, 0.71), 1.0 - smoothstep(0.12, 0.65, dot(diffuseColor.rgb, vec3(.2126,.7152,.0722))))"
      : name === "Frosted_Polymer" && !instanced
        ? "mix(rhineDarkSurface, vec3(0.92, 0.96, 0.97), glassRevealAtHeight(archiveClarity, vArchiveHeight))"
        : name === "Index_Inlay" ? "mix(rhineDarkSurface, vec3(0.030, 0.042, 0.048), rhineSubduedIndex)" : "rhineDarkSurface";
    // Both upstream GLBs share the same index cutout. Soften contact at its
    // inner edges in model space, keeping the original silhouette and depth.
    if (name === "Index_Inlay") {
      if(resin)resin.glass(shader,instanced,mix,name);
      shader.vertexShader = "varying vec2 vIndexLocal;\n" + shader.vertexShader.replace(
        "#include <begin_vertex>", "#include <begin_vertex>\nvIndexLocal = position.xy - vec2(-2.159, 3.58805);",
      );
      shader.fragmentShader = "varying vec2 vIndexLocal;\n" + shader.fragmentShader.replace(
        anchor, `${anchor}
        vec2 seam = vec2(0.125, 0.11195) - abs(vIndexLocal);
        float edge = min(seam.x, seam.y);
        diffuseColor.rgb *= mix(0.58, 1.0, smoothstep(0.0, 0.021 + fwidth(edge), edge));
        ${instanced ? "diffuseColor.rgb*=mix(vec3(.88,.82,.77),vec3(1.),vRhineTheme);" : "diffuseColor.rgb*=mix(vec3(.5,.425,.372),vec3(1.),rhineTheme);"}`,
      );
    }
    if(name==="Optical_Diffuser" && resin)resin.film(shader,instanced,mix);
    if(name === "Titanium_Fasteners" && resin){
      shader.uniforms.railMetal=instanced?resin.arrayRack:resin.rack;
      shader.vertexShader="varying vec2 capXY;\n"+shader.vertexShader.replace(
        "#include <begin_vertex>",`#include <begin_vertex>
        vec2 centre=position.x>0.?vec2(2.38967,3.52647):vec2(-2.3345,.13994);
        capXY=(position.xy-centre)/.06;`);
      shader.fragmentShader="uniform float railMetal; varying vec2 capXY;\n"+shader.fragmentShader.replace("#include <opaque_fragment>",`
        // Keep the existing screw geometry. Bound the reflected window on
        // the crown, leaving a narrow catch on the milled outer shoulder.
        float r=length(capXY);
        float lip=smoothstep(.54,.89,r)*smoothstep(-.36,.64,capXY.y);
        vec3 metal=outgoingLight/(1.+outgoingLight*5.4);
        metal=metal*vec3(.78,.62,.47)+vec3(.114,.08,.051)+lip*vec3(.46,.385,.305);
        outgoingLight=mix(outgoingLight,metal,railMetal*(1.-${mix}));
        #include <opaque_fragment>`);
    }
    if(name === "Optical_Diffuser" && !instanced) {
      // The opaque backing sits behind the optical tracks. Its two penumbras
      // and the thin focused rim are refracted by the cover in the same pass.
      shader.vertexShader="varying vec2 plateXY;\n"+shader.vertexShader.replace(
        "#include <begin_vertex>","#include <begin_vertex>\nplateXY=position.xy;");
      shader.fragmentShader="varying vec2 plateXY;\n"+shader.fragmentShader.replace(
        "#include <opaque_fragment>",`
          vec2 bore=vec2(length(plateXY-vec2(-.398,1.763))-.773,
                         length(plateXY-vec2(1.152,2.419))-.428);
          vec2 edge=abs(bore)-vec2(.157,.125);
          float dist=min(edge.x,edge.y);
          float contact=1.-smoothstep(-.11,.14,dist);
          float focus=exp(-47.*abs(dist-.043));
          float mask=archiveQuality*(.24+.76*archiveClarity);
          outgoingLight*=1.-mask*(.41*contact+.11*exp(-7.*abs(dist)));
          outgoingLight+=vec3(.26,.158,.086)*focus*mask*(1.-rhineTheme*.75);
          #include <opaque_fragment>`);
    }
    if (name === "Ivory_Edges" || name === "Frosted_Polymer") {
      resin?.glass(shader,instanced,mix,name);
      // Sample the mould in object space. The bevel should catch a softbox
      // reflection as the camera moves, while the lower wall absorbs amber.
      shader.vertexShader = "varying vec3 vMould;\n" + shader.vertexShader.replace(
        "#include <begin_vertex>","#include <begin_vertex>\nvMould = position;");
      shader.fragmentShader = "varying vec3 vMould;\n" + shader.fragmentShader.replace(
        "#include <opaque_fragment>", `
        vec3 physicalGlass=outgoingLight;
        float h = clamp(vMould.y / 3.7, 0., 1.);
        float mouldEdge = min(2.5-abs(vMould.x),min(3.7-vMould.y,vMould.y));
        float bevel = 1.0-smoothstep(.002, .042+fwidth(mouldEdge), mouldEdge);
        vec3 viewRay = normalize(vViewPosition);
        float rimLight = pow(1.-clamp(abs(dot(normal,viewRay)),0.,1.),3.);
        float strip = pow(max(0.,1.-abs(vMould.x*.19+h*.52+viewRay.x*.47-.34)),7.);
        float day = 1.0-${mix};
        vec3 amber = mix(vec3(.038,.053,.066),vec3(.74,.486,.29),day);
        ${name === "Ivory_Edges" ? `
          float upper = smoothstep(.92,.997,h);
          float front = smoothstep(.09,.196,vMould.z);
          float back = 1.-smoothstep(-.13,-.045,vMould.z);
          float lip = max(back,front);
          float rim = max(upper,1.-smoothstep(0.,.055,2.5-abs(vMould.x)));
          float depth = clamp((vMould.z+.13)/.327,0.,1.);
          float valley = 4.*depth*(1.-depth);
          // Two polished edges flank a thicker amber, light-absorbing wall.
          vec3 absorb=mix(vec3(.38,.58,.72),vec3(.64,.48,.34),day);
          outgoingLight *= mix(vec3(1.),absorb,(.43+.55*valley)*(.55+.45*rim));
          outgoingLight *= .47+.37*h;
          ${!instanced && resin ? "outgoingLight+=vec3(.32,.26,.22)*day*(1.-rackGlass);" : ""}
          outgoingLight += (.08*strip+.074*lip+.065*rimLight)*mix(.12,1.,day);
          outgoingLight += vec3(1.,.92,.79)*pow(lip,6.)*.09*day;
          outgoingLight = mix(outgoingLight,amber,.16*(1.-upper));
          ${instanced ? "" : "outgoingLight=mix(outgoingLight,vec3(1.04,.97,.924),.24*day);"}
        ` : `
          outgoingLight += (strip*.047+bevel*.125+rimLight*.064)*mix(.28,1.,day);
          outgoingLight = mix(outgoingLight,amber, .094*pow(1.-h,3.));
          ${instanced ? `
          // Warm the broad top plane but keep a narrow white reflection on the lip.
          float topWall=smoothstep(.94,1.,h);
          float shoulder=smoothstep(.04,.21,abs(vMould.z));
          outgoingLight *= mix(vec3(1.),vec3(.73,.596,.49),day*topWall*(1.-shoulder*.85));
          ` : `
          float reveal=glassRevealAtHeight(archiveClarity,vArchiveHeight);
          float seal=1.-smoothstep(.001,.009+fwidth(mouldEdge),abs(mouldEdge-.034));
          float lip=1.-smoothstep(0.,.009+fwidth(mouldEdge),abs(mouldEdge-.064));
          // A pair of off-axis studio windows traverses the face on rotation.
          vec3 reflected=reflect(-viewRay,normal);
          float u=reflected.x-.24*reflected.y-.129*vMould.x-.041*vMould.y;
          float softbox=smoothstep(-.58,-.34,u)*(1.-smoothstep(-.34,-.29,u));
          float line=exp(-68.*abs(u+.262));
          float scan=4.*reveal*(1.-reveal);
          float outerShadow=smoothstep(.012,.045,mouldEdge)*(1.-smoothstep(.046,.125,mouldEdge));
          outgoingLight *= 1.-reveal*day*(.38*bevel+.053+.28*seal+.14*outerShadow);
          outgoingLight += vec3(.99,.96,.93)*(.2*lip+.11*line+.056*softbox)*(.45+.55*reveal)*mix(.22,1.,day);
          outgoingLight += vec3(.16,.106,.061)*scan;
          // The translucent profile carries a second, recessed diffusion
          // plate. Keep its white border clear of the honeycomb etch.
          vec2 uv=vec2(vMould.x*.2+.5,h);
          vec2 cell=vec2(vMould.x,vMould.y)*4.4;
          vec2 pitch=vec2(1.73205,1.);
          vec2 a=mod(cell,pitch)-.5*pitch;
          vec2 b=mod(cell+.5*pitch,pitch)-.5*pitch;
          vec2 q=abs(dot(a,a)<dot(b,b)?a:b);
          float hex=max(q.y,dot(q,vec2(.866025,.5)));
          float lattice=smoothstep(.476,.5,hex)*smoothstep(.5,.94,uv.x);
          float inset=smoothstep(.21,.222,uv.x)*smoothstep(.051,.061,mouldEdge);
          vec3 pearl=mix(vec3(.025,.038,.042),vec3(.955,.925,.885),day);
          pearl*=1.-inset*(.045+.32*(1.-h)+.037*uv.x);
          pearl+=day*vec3(1.,.95,.90)*(.43*(1.-inset)+.29*exp(-abs(uv.x-.2)*8.));
          pearl*=1.-.31*exp(-abs(mouldEdge-.037)*75.)-.115*exp(-abs(mouldEdge-.1)*40.);
          pearl+=mix(.18,1.,day)*(.13*line+.09*softbox+.18*lattice+.19*seal-.12*outerShadow);
          outgoingLight=mix(outgoingLight,pearl,archiveProfile*(.68+.16*day));
          `}
        `}
        ${resin ? `
          // Preserve the extraction and night treatments outside the rack.
          #ifdef USE_TRANSMISSION
            outgoingLight=mix(outgoingLight,physicalGlass,rackGlass*day);
          #endif
        ` : ""}
        #include <opaque_fragment>`);
    }
    const output = printed ? "outgoingLight" : "diffuseColor.rgb";
    shader.fragmentShader = shader.fragmentShader.replace(anchor, `${output} = mix(${output}, ${dark}, ${mix});\n${anchor}`);
  };
  material.customProgramCacheKey = () => `${cache}-rhine-theme-${name}-${instanced}-${!!resin}`;
  return amount;
}

type Baseline = { background: THREE.Color; fog?: THREE.Color; intensity: number; exposure: number; lights: { light: THREE.Light; intensity: number }[]; floor?: { material: THREE.MeshStandardMaterial; color: THREE.Color } };
const scenes = new WeakMap<THREE.Scene, Baseline>();
const background = new THREE.Color("#11181b"), floorColor = new THREE.Color("#192125"), mistColor = new THREE.Color("#263136");
export function themeEnvironment(scene: THREE.Scene, renderer: THREE.WebGLRenderer, amount: number) {
  let baseline = scenes.get(scene);
  if (!baseline) {
    const lights: Baseline["lights"] = [];
    scene.traverse(object => { if (object instanceof THREE.Light) lights.push({ light: object, intensity: object.intensity }); });
    const floor = scene.getObjectByName("archive-floor") as THREE.Mesh | undefined;
    const material = floor?.material as THREE.MeshStandardMaterial | undefined;
    baseline = { background: (scene.background as THREE.Color).clone(), fog: scene.fog?.color.clone(), intensity: scene.environmentIntensity,
      exposure: renderer.toneMappingExposure, lights, floor: material ? { material, color: material.color.clone() } : undefined };
    scenes.set(scene, baseline);
  }
  (scene.background as THREE.Color).copy(baseline.background).lerp(background, amount);
  if (scene.fog && baseline.fog) scene.fog.color.copy(baseline.fog).lerp(mistColor, amount);
  if (baseline.floor) baseline.floor.material.color.copy(baseline.floor.color).lerp(floorColor, amount);
  scene.environmentIntensity = THREE.MathUtils.lerp(baseline.intensity, .32, amount);
  renderer.toneMappingExposure = THREE.MathUtils.lerp(baseline.exposure, .98, amount);
  for (const { light, intensity } of baseline.lights) light.intensity = intensity * (1 - .35 * amount);
}
