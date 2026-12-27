// Folia-RhineLab adaptation: keep album artwork in its native colors (Rhine Lab Music, Apache-2.0).
import * as THREE from "three";
import { glassRevealGLSL, frostedTransmissionGLSL, FROSTED_ROUGHNESS } from "./glass-reveal";
import { internalOpticsFragment } from "./internal-optics";
import { themeMaterial } from "./theme-material";
import type {ResinLight} from "./resin";

type Surface = THREE.MeshPhysicalMaterial;
// transmission, roughness, thickness, IOR, clearcoat, attenuation distance
const glassProfiles = {
  classic: [[.78,.28,.12,1.46,.30,2], [.93,.285,.255,1.46,.32,1.65], [.985,.025,.018,1.46,.000001,8]],
  clear:   [[.91,.15,.08,1.42,.43,4], [.96,.20,.08,1.42,.43,4], [.995,.018,.012,1.42,.32,10]],
  frost:   [[.69,.44,.24,1.40,.16,1.4], [.81,.56,.22,1.40,.18,1.6], [.94,.085,.045,1.40,.20,5]],
  crystal: [[.86,.18,.29,1.68,.66,1.6], [.94,.29,.25,1.68,.68,2], [.99,.035,.075,1.68,.6,7]],
} as const;
export type GlassStyle = keyof typeof glassProfiles;
function glassValues(mat: Surface, values: readonly number[]) {
  [mat.transmission,mat.roughness,mat.thickness,mat.ior,mat.clearcoat,mat.attenuationDistance] = values;
}
type Palette = { high: Surface; low?: Surface };

// The array and selected file share geometry. Morph their surface properties
// on one mesh so transparent shells never overlap during a quality change.
export class CardAppearance {
  private palettes = new Map<string, Palette>();
  private glass: (typeof glassProfiles)[GlassStyle] = glassProfiles.classic;
  private glassRoughness = {value:new THREE.Vector3(.28,FROSTED_ROUGHNESS,.025)};
  setGlass(style: GlassStyle, soft: boolean, refined: boolean) {
    const palette = this.palettes.get("Frosted_Polymer");
    if (!palette?.low) return;
    this.glass = glassProfiles[style] ?? glassProfiles.classic;
    const [array, focus, clear] = this.glass;
    glassValues(palette.low, array);
    glassValues(palette.high, focus);
    if (refined && style === "classic") {
      palette.low.thickness = .28;
      palette.low.attenuationDistance = 1.2;
    }
    if (soft) {
      palette.low.roughness += .06;
      palette.low.clearcoat *= .8;
    }
    palette.low.clearcoatRoughness = soft ? .38 : .25;
    // The shelf insert fills a hole in the same polymer sheet. Use the
    // chosen glass finish there as well, including half-resolution refraction.
    const index=this.palettes.get("Index_Inlay")?.low;
    if(index){
      glassValues(index,array);
      index.roughness=palette.low.roughness;
      index.clearcoat=palette.low.clearcoat;
      index.clearcoatRoughness=palette.low.clearcoatRoughness;
      index.attenuationColor.copy(palette.low.attenuationColor);
      index.color.copy(palette.low.color);
      index.metalness=palette.low.metalness;
    }
    this.glassRoughness.value.set(palette.low.roughness, focus[1], clear[1]);
  }
  disposeSources(alreadyDisposed: ReadonlySet<THREE.Material> = new Set()) {
    const sources = new Set<THREE.Material>();
    for (const palette of this.palettes.values()) {
      sources.add(palette.high);
      if (palette.low) sources.add(palette.low);
    }
    for (const material of sources) if (!alreadyDisposed.has(material)) material.dispose();
    this.palettes.clear();
  }

  register(name: string, high: Surface, low?: Surface) {
    this.palettes.set(name, { high, low });
  }

  prepare(group: THREE.Group,resin?:ResinLight) {
    // The flush insert follows the same profile transition as its shell.
    const profile={value:0};
    for (const child of group.children) {
      if (!(child instanceof THREE.Mesh) || !child.material) continue;
      const mesh = child;
      const name = mesh.userData.surface as string;
      const palette = this.palettes.get(name);
      if (!palette) {
        if (mesh.userData.keepColor) continue;
        mesh.userData.themeAmount = themeMaterial(mesh.material as THREE.Material, "Printed_Canvas");
        continue;
      }
      const mat = palette.high.clone();
      const amount = { value: 0 };
      const clarity = { value: 0 };
      mesh.material = mat;
      if (mat.userData.opticalOrder)
        mesh.renderOrder = mat.userData.opticalOrder;
      mesh.userData.appearance = amount;
      mesh.userData.glassClarity = clarity;
      mesh.userData.profile=profile;
      const inspectionFrost=mesh.userData.inspectionFrost={value:0};
      mat.onBeforeCompile = (shader) => {
        if (mat.userData.opticalOrder)
          shader.fragmentShader = internalOpticsFragment(shader.fragmentShader);
        shader.uniforms.archiveQuality = amount;
        shader.uniforms.archiveClarity = clarity;
        shader.fragmentShader =
          "uniform float archiveQuality;\nuniform float archiveClarity;\n" +
          shader.fragmentShader;
        if (name === "Index_Inlay") {
          shader.uniforms.archiveProfile=profile;
          shader.fragmentShader="uniform float archiveProfile;\n"+shader.fragmentShader;
        } else if (name === "Frosted_Polymer") {
          shader.uniforms.archiveProfile=profile;
          shader.uniforms.inspectionFrost=inspectionFrost;
          shader.uniforms.archiveGlass = this.glassRoughness;
          shader.fragmentShader = "uniform float archiveProfile,inspectionFrost; uniform vec3 archiveGlass;\n" + shader.fragmentShader;
          shader.vertexShader =
            "varying float vArchiveHeight;\nvarying vec2 vArchiveProjectedAxis;\n" + shader.vertexShader;
          shader.vertexShader = shader.vertexShader.replace(
            "#include <begin_vertex>",
            "#include <begin_vertex>\nvArchiveHeight = position.y / 3.7;",
          );
          shader.fragmentShader =
            "varying float vArchiveHeight;\nvarying vec2 vArchiveProjectedAxis;\n" +
            glassRevealGLSL +
            shader.fragmentShader;
          shader.vertexShader = shader.vertexShader.replace(
            "#include <project_vertex>",
            "#include <project_vertex>\nvArchiveProjectedAxis = 1.85 * vec2(projectionMatrix[0][0] * modelViewMatrix[1][0], projectionMatrix[1][1] * modelViewMatrix[1][1]) / max(0.0001, abs(mvPosition.z));",
          );
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <transmission_pars_fragment>",
            frostedTransmissionGLSL + "\n" + THREE.ShaderChunk.transmission_pars_fragment.replace(
              "float lod = log2( transmissionSamplerSize.x ) * applyIorToRoughness( roughness, ior );",
              "float lod = archiveTransmissionLod(roughness, ior, transmissionSamplerSize) + inspectionFrost * 1.06 * (1. - glassRevealAtHeight(archiveClarity, vArchiveHeight));",
            ),
          );
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <color_fragment>",
            "#include <color_fragment>\ndiffuseColor.rgb *= mix(mix(vec3(0.40, 0.30, 0.20), vec3(1.0, 0.98, 0.94), smoothstep(0.1, 1.0, vArchiveHeight)), vec3(1.0), archiveQuality);",
          );
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <roughnessmap_fragment>",
            `#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(archiveGlass.x, archiveGlass.y, archiveQuality), archiveGlass.z, glassRevealAtHeight(archiveClarity, vArchiveHeight));`,
          );
        } else if (!palette.low) {
          // Stable screen-space coverage adds internal geometry without an
          // abrupt visibility toggle or a second transparent body.
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <color_fragment>",
            "#include <color_fragment>\nfloat coverage = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));\nif (archiveQuality <= coverage) discard;",
          );
        }
      };
      mat.customProgramCacheKey = () =>
        `archive-surface-clarity-${name}-${Boolean(palette.low)}`;
      mesh.userData.subduedIndex = { value: 0 };
      mesh.userData.themeAmount = themeMaterial(mat, name, false, mesh.userData.subduedIndex,resin);
    }
  }

  setClarity(group: THREE.Group, value: number) {
    const clarity = THREE.MathUtils.clamp(value, 0, 1);
    // Traversal still works after the viewer reparents meshes into part groups.
    group.traverse((child) => {
      if (!(child instanceof THREE.Mesh) || !child.userData.glassClarity)
        return;
      child.userData.glassClarity.value = clarity;
      if (child.userData.surface !== "Frosted_Polymer") return;
      const mat = child.material as Surface;
      const palette = this.palettes.get("Frosted_Polymer")!;
      const quality = child.userData.appearance.value as number;
      const baseline = (
        key: "thickness" | "transmission" | "attenuationDistance",
      ) =>
        THREE.MathUtils.lerp(
          palette.low?.[key] ?? palette.high[key],
          palette.high[key],
          quality,
        );
      const clear = this.glass[2];
      mat.ior = clear[3];
      mat.clearcoat = THREE.MathUtils.lerp(THREE.MathUtils.lerp(palette.low?.clearcoat ?? 0, palette.high.clearcoat, quality), clear[4], clarity);
      mat.thickness = THREE.MathUtils.lerp(
        baseline("thickness"),
        clear[2],
        clarity,
      );
      mat.transmission = THREE.MathUtils.lerp(
        baseline("transmission"),
        clear[0],
        clarity,
      );
      mat.attenuationDistance = THREE.MathUtils.lerp(
        baseline("attenuationDistance"),
        clear[5],
        clarity,
      );
    });
  }

  setTheme(group: THREE.Group, value: number, subduedIndex: boolean | number = false) {
    group.traverse(child => {
      if (child.userData.themeAmount) child.userData.themeAmount.value = value;
      if (child.userData.subduedIndex) child.userData.subduedIndex.value = THREE.MathUtils.clamp(Number(subduedIndex), 0, 1);
    });
  }

  apply(group: THREE.Group, value: number, detail=1) {
    for (const child of group.children) {
      if (!(child instanceof THREE.Mesh) || !child.material) continue;
      const mesh = child;
      const palette = this.palettes.get(mesh.userData.surface);
      if (!palette) {
        if (mesh.userData.keepColor) continue;
        // The printed canvas belongs to this file, including returning copies.
        (mesh.material as THREE.MeshBasicMaterial).opacity = value;
        continue;
      }
      mesh.userData.appearance.value = value;
      const { high, low } = palette;
      if (!low) continue;
      const mat = mesh.material as Surface;
      // Match the instanced film during the handover. Tint the backing
      // progressively only once the open case has its own optical layer.
      const tint=mesh.userData.surface==="Optical_Diffuser"
        ? value*THREE.MathUtils.smoothstep(detail,.32,.8) : value;
      mat.color.copy(low.color).lerp(high.color, tint);
      if (
        mat.attenuationColor &&
        low.attenuationColor &&
        high.attenuationColor
      ) {
        mat.attenuationColor
          .copy(low.attenuationColor)
          .lerp(high.attenuationColor, value);
        mat.attenuationDistance =
          Number.isFinite(low.attenuationDistance) &&
          Number.isFinite(high.attenuationDistance)
            ? THREE.MathUtils.lerp(
                low.attenuationDistance,
                high.attenuationDistance,
                value,
              )
            : high.attenuationDistance;
      }
      for (const key of [
        "roughness",
        "metalness",
        "transmission",
        "thickness",
        "clearcoat",
        "clearcoatRoughness",
      ] as const) {
        mat[key] = THREE.MathUtils.lerp(low[key] ?? 0, high[key] ?? 0, value);
      }
      // Keep the same transmission and clearcoat shader/pass throughout the transition
      // so Three.js never recompiles Frosted_Polymer shaders mid-interaction (which stalls D3D11 ~560ms).
      if (high.transmission > 0)
        mat.transmission = Math.max(0.000001, mat.transmission);
      if ((low.clearcoat ?? 0) > 0 || (high.clearcoat ?? 0) > 0)
        mat.clearcoat = Math.max(0.000001, mat.clearcoat);
    }
  }

  dispose(group: THREE.Group) {
    for (const child of group.children) {
      if (!(child instanceof THREE.Mesh) || !child.material) continue;
      const mesh = child;
      const mat = mesh.material as THREE.MeshBasicMaterial;
      if (!mesh.userData.surface && !mesh.userData.sharedAtlas) mat.map?.dispose();
      if (mesh.userData.clonedGeometry) mesh.geometry.dispose();
      mat.dispose();
    }
  }
}
