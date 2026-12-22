import { DoubleSide, MeshStandardMaterial, Vector2, Vector3 } from "three";

/**
 * How leaves and fruit take light. A plain MeshStandardMaterial with three
 * additions to its shader: light wraps softly round the bush instead of
 * stopping at a hard edge, leaves glow warm where the sun is behind them, and
 * they carry a faint velvet sheen at grazing angles. The rest (shadows, lens
 * colours, the focus field) is three's and Focus.tsx's own code.
 *
 * Vertex data is `aLeaf`, described in plant-geometry.ts.
 */

/** Shared by every crop material: one write a frame moves and recolours the whole house. */
export const cropUniforms = {
  /** Air: x time in seconds, y strength (0 when still, far away, or with reduced motion). */
  uAir: { value: new Vector2() },
  /** 0 natural colour, 1 a lens is painting: leaf tints flatten so the lens colour reads true. */
  uLens: { value: 0 },
  /** Leaf colour per mode: on a dark page the same green reads as neon, so it is held deeper there. */
  uTone: { value: new Vector3(1, 1, 1) },
  /** Fruit from far away: x how much larger than life, y metres pushed out of the foliage. */
  uFruit: { value: new Vector2(1, 0) },
};

const VERT = {
  leaf: `
  #ifdef USE_INSTANCING
  {
    vec3 at = instanceMatrix[3].xyz;
    float ph = aLeaf.w * 6.2831 + at.x * 1.7 + at.z * 2.3;
    // Every plant holds its leaves a little differently, so no two bushes match.
    transformed += aLeaf.y * 0.075 * vec3(sin(ph * 3.1), 0.7 * sin(ph * 2.3 + 1.0), cos(ph * 2.7));
    // A slow breath of air crossing the rows, and a smaller stir in each leaf.
    float gust = sin(uAir.x * 0.8 + at.x * 0.35 + at.z * 0.5);
    transformed.xz += uAir.y * (0.009 * gust * smoothstep(0.9, 2.6, transformed.y) + 0.011 * aLeaf.y * sin(uAir.x * vec2(1.7, 1.3) + ph * vec2(5.0, 7.0))) * (1.0 - aLeaf.x);
    // Flowers: as many as the camera counted, and none under a lens.
    if (aLeaf.w > 9.0 && (aLeaf.w - 10.0 > iFlowers - 0.5 || uLens > 0.5)) transformed = vec3(0.0, 2.0, 0.0);
  }
  #endif`,
  fruit: `
  #ifdef USE_INSTANCING
  transformed *= uFruit.x;
  // The fruit's own x axis points out along its truss.
  transformed.x += uFruit.y / length(instanceMatrix[0].xyz);
  #endif`,
};

const LIGHT = `
varying vec3 vLeaf;
varying vec3 vFace;
uniform float uLens;
vec3 leafFace = vec3(0.0, 0.0, 1.0);
void RE_Direct_Leaf(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
  float wrapped = saturate((dot(geometryNormal, directLight.direction) + WRAP) / (1.0 + WRAP));
  // Lit from behind: the light and the eye are on opposite sides of this leaf.
  float gl = dot(leafFace, directLight.direction);
  float behind = saturate(-gl * sign(dot(leafFace, geometryViewDir)) * 1.6);
  vec3 body = directLight.color * BRDF_Lambert(material.diffuseColor);
  reflectedLight.directDiffuse += body * wrapped * mix(1.0, 0.72, behind * vLeaf.z);
  reflectedLight.directDiffuse += body * vLeaf.z * behind * GLOW * mix(vec3(1.12, 1.15, 0.38), vec3(1.0), uLens);
  // Kept soft: a low sun behind the crop would otherwise flare white off every edge.
  vec3 gloss = saturate(dot(geometryNormal, directLight.direction)) * BRDF_GGX(directLight.direction, geometryViewDir, geometryNormal, material);
  reflectedLight.directSpecular += directLight.color * GLOSS * min(gloss, vec3(GLOSS_MAX));
}
#undef RE_Direct
#define RE_Direct RE_Direct_Leaf
`;

function make(kind: "leaf" | "fruit") {
  const leaf = kind === "leaf";
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: leaf ? 0.6 : 0.24, side: DoubleSide, envMapIntensity: leaf ? 0.55 : 1.9 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, cropUniforms);
    sh.vertexShader =
      `attribute vec4 aLeaf;\nattribute vec3 aFace;\nvarying vec3 vFace;\n${leaf ? "attribute float iFlowers;\n" : ""}varying vec3 vLeaf;\nuniform vec2 uAir;\nuniform float uLens;\nuniform vec3 uTone;\nuniform vec2 uFruit;\n` +
      sh.vertexShader
        .replace("#include <begin_vertex>", `#include <begin_vertex>
vLeaf = aLeaf.xyz;
vFace = aFace;
#ifdef USE_INSTANCING
vFace = mat3(instanceMatrix) * vFace;
#endif
vFace = normalMatrix * vFace;${VERT[kind]}`)
        // Stem, calyx and flowers keep their own colour; the rest takes the plant's.
        .replace(
          "#include <color_vertex>",
          `vColor = color;
  vColor = mix(vColor, vec3(0.3 + 0.8 * dot(vColor, vec3(0.2126, 0.7152, 0.0722))), uLens * 0.85 * (1.0 - aLeaf.x));
  #ifdef USE_INSTANCING_COLOR
  vColor *= mix(instanceColor, vec3(1.0), aLeaf.x);
  #endif${leaf ? "\n  vColor *= mix(uTone, vec3(1.0), uLens);" : ""}`,
        );
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <lights_physical_pars_fragment>", `#include <lights_physical_pars_fragment>\n#define WRAP ${leaf ? "0.5" : "0.3"}\n#define GLOW ${leaf ? "0.55" : "0.35"}\n#define GLOSS ${leaf ? "0.6" : "1.0"}\n#define GLOSS_MAX ${leaf ? "0.05" : "0.6"}\n${LIGHT}`)
      // The baked normals already face out of the bush: both sides of a leaf use them as they are.
      .replace("#include <normal_fragment_begin>", `#include <normal_fragment_begin>\nnormal = normalize(vNormal);\nnonPerturbedNormal = normal;\nleafFace = normalize(vFace);`)
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>\nreflectedLight.indirectDiffuse += reflectedLight.indirectDiffuse * (${leaf ? "0.5" : "0.4 + 0.25"} * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 3.0));${
      // Fruit: the soft window of light a waxy skin always shows, from up and to the left of whoever is looking.
      leaf ? "" : "\nreflectedLight.directSpecular += 0.4 * (1.0 - vLeaf.x) * pow(saturate(dot(normal, vec3(-0.33, 0.74, 0.586))), 38.0);"
    }`);
    if (!leaf)
      sh.fragmentShader = sh.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>
  // Green shoulders while a tomato colours: strongest at turning and pink, gone when it is red.
  float unripe = smoothstep(0.06, 0.25, diffuseColor.g / max(diffuseColor.r, 0.001)) * vLeaf.y * (1.0 - vLeaf.x) * (1.0 - uLens);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.34, 0.06), unripe * 0.6);`,
      );
  };
  m.customProgramCacheKey = () => `crop-${kind}`;
  return m;
}

export const leafMaterial = make("leaf");
export const fruitMaterial = make("fruit");
