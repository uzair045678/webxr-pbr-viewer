import { Color } from 'three';
import type { Texture } from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Fn,
  cameraPosition,
  cameraViewMatrix,
  dot,
  float,
  max,
  mix,
  normalize,
  normalMap,
  normalWorld,
  positionWorld,
  pow,
  reflect,
  smoothstep,
  texture,
  uniform,
  vec3,
} from 'three/tsl';

export interface PbrParams {
  color: number;
  metalness: number;
  roughness: number;
}

export interface PbrMaps {
  baseColor?: Texture | null;
  normal?: Texture | null;
  /** Initial albedo for materials with no base-colour texture (glTF baseColorFactor). */
  color?: number;
}

export interface PbrMaterialSet {
  /** One material per distinct source material, in the order the maps were given. */
  materials: readonly MeshBasicNodeMaterial[];
  apply(params: PbrParams): void;
}

const PI = Math.PI;

/**
 * Metal-roughness PBR, written by hand in TSL:
 * Cook-Torrance specular (GGX distribution, Smith-Schlick geometry, Schlick Fresnel)
 * + Lambert diffuse + a procedural sky standing in for a prefiltered env map.
 *
 * One material per authored material, so a multi-part model keeps its own maps instead of
 * being flattened into one. The BRDF uniforms are still plain uniforms: switching a variant
 * writes floats, it never rebuilds or recompiles a shader. (They can't be shared between
 * materials — three binds a uniform buffer per material — so `apply` loops.)
 */
export function createPbrMaterials(
  initial: PbrParams,
  mapsList: readonly PbrMaps[],
): PbrMaterialSet {
  const entries = (mapsList.length > 0 ? mapsList : [{}]).map((maps) => {
    const baseColor = uniform(new Color(maps.color ?? initial.color));
    const metalness = uniform(initial.metalness);
    const roughness = uniform(initial.roughness);

    // TextureNode converts the sRGB albedo to linear on its own, and with no explicit uv it
    // applies the texture's uv transform (KHR_texture_transform) and channels (KHR_texture_*/texCoord).
    const albedoTex = maps.baseColor ? texture(maps.baseColor).rgb : null;
    const normalTex = maps.normal ? normalMap(texture(maps.normal)) : null;

    const material = new MeshBasicNodeMaterial();
    material.colorNode = Fn(() => {
      // normalMap() returns a view-space normal; bring it back to world space.
      const N = normalTex
        ? normalize(normalTex.transformNormalByInverseViewMatrix(cameraViewMatrix))
        : normalize(normalWorld);
      const albedo = albedoTex ? albedoTex.mul(baseColor) : baseColor;
      const V = normalize(cameraPosition.sub(positionWorld));
      const L = normalize(vec3(0.45, 0.8, 0.35));
      const H = normalize(L.add(V));

      const NdotL = max(dot(N, L), 0.0);
      const NdotV = max(dot(N, V), 0.001);
      const NdotH = max(dot(N, H), 0.0);
      const VdotH = max(dot(V, H), 0.0);

      // GGX / Trowbridge-Reitz: how much the microfacets point at the half vector.
      const a = roughness.mul(roughness);
      const a2 = a.mul(a);
      const denom = NdotH.mul(NdotH).mul(a2.oneMinus()).add(1.0);
      const D = a2.div(denom.mul(denom).mul(PI));

      // Smith-Schlick: how much of the microsurface shadows/masks itself.
      const k = roughness.add(1.0).mul(roughness.add(1.0)).div(8.0);
      const G = NdotL
        .div(NdotL.mul(k.oneMinus()).add(k))
        .mul(NdotV.div(NdotV.mul(k.oneMinus()).add(k)));

      // Schlick: dielectrics reflect ~4% head-on, metals reflect their base colour.
      const F0 = mix(vec3(0.04), albedo, metalness);
      const F = F0.add(vec3(1.0).sub(F0).mul(pow(VdotH.oneMinus(), 5.0)));

      const specular = D.mul(G).mul(F).div(NdotL.mul(4.0).mul(NdotV).add(0.0001));
      const diffuse = albedo.mul(metalness.oneMinus()).div(PI);

      const keyLight = vec3(1.0, 0.97, 0.92).mul(3.0);
      const direct = specular.add(diffuse).mul(NdotL).mul(keyLight);

      // IBL stand-in: a sky gradient sampled along the reflection vector, plus a sun blob.
      const R = reflect(V.negate(), N);
      const skyTop = vec3(0.7, 0.82, 1.0);
      const horizon = vec3(0.95, 0.88, 0.78);
      const ground = vec3(0.07, 0.06, 0.05);
      const sky = mix(horizon, skyTop, smoothstep(-0.25, 0.35, R.y));
      const sun = pow(max(dot(R, L), 0.0), 300.0).mul(12.0);
      const env = mix(ground, sky, smoothstep(-0.4, 0.05, R.y)).add(sun);

      // Crude prefiltering: rough surfaces fade toward the average environment colour.
      const average = mix(ground, horizon, 0.7);
      const reflection = mix(env, average, roughness.mul(0.85));

      const Fibl = F0.add(vec3(1.0).sub(F0).mul(pow(NdotV.oneMinus(), 5.0)));
      const specularIbl = reflection.mul(Fibl).mul(mix(float(1.0), float(0.35), roughness));

      const irradiance = mix(ground, mix(horizon, skyTop, 0.6), N.y.mul(0.5).add(0.5));
      const diffuseIbl = albedo.mul(metalness.oneMinus()).mul(irradiance);

      return direct.add(specularIbl).add(diffuseIbl);
    })();

    return { baseColor, metalness, roughness, material };
  });

  return {
    materials: entries.map((entry) => entry.material),
    apply(params) {
      for (const entry of entries) {
        entry.baseColor.value.setHex(params.color);
        entry.metalness.value = params.metalness;
        entry.roughness.value = params.roughness;
      }
    },
  };
}
