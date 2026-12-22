import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { BackSide, type BufferGeometry, Color, type InstancedMesh, type Mesh, Object3D, type WebGLProgramParametersWithUniforms } from "three";
import { liquidColor } from "@/lib/theme";
import { TANKS } from "@/sim/layout";
import { twin } from "@/sim/store";
import { GlowPads } from "./glow";
import { Pickable, StatusLight } from "./primitives";
import { type Finish, surf } from "./surfaces";
import { buildAgitator, buildFloat, buildShadowCaster, buildYard, GAUGES, lampAt, YARD_SHADE } from "./yard-geometry";
import { turned } from "./yard-kit";

export { EdgeNode } from "./EdgeNode";

/**
 * The utilities yard. All fixed parts are merged per finish, every liquid is
 * one instanced draw (opaque, so nothing can sort wrongly behind the glass),
 * and all the glass is one front-facing skin over them.
 */
const tmp = new Object3D();
const tmpColor = new Color();
const FINISHES = ["plastic", "metal", "galvanised", "paint", "concrete"] as const satisfies readonly Finish[];
/** Out of doors on the shaded side, full metalness has only a dark sky to mirror: keep some body colour. */
const MATT: Partial<Record<Finish, { metalness: number; roughness?: number }>> = { metal: { metalness: 0.42, roughness: 0.3 }, galvanised: { metalness: 0.2 } };
const RAIN = TANKS.findIndex((t) => t.role === "water");
const MIX = TANKS.findIndex((t) => t.role === "mix");

const CALM = new Color("#a89c94");
const time = { value: 0 };

/** Liquid: lit from within, deeper toward the bottom, a bright meniscus at the wall and slow ripples on top. */
function liquidShader(sh: WebGLProgramParametersWithUniforms) {
  sh.uniforms.uLiqTime = time;
  sh.vertexShader =
    "varying vec4 vLiq;\n" +
    sh.vertexShader.replace(
      "#include <project_vertex>",
      `#include <project_vertex>
  // xz in world metres, metres below the surface, and the share of the depth.
  vLiq = vec4((modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xz, (1.0 - transformed.y) * length(instanceMatrix[1].xyz), transformed.y);`,
    );
  sh.fragmentShader =
    "#define SKY_LIQUID\nvarying vec4 vLiq;\nuniform float uLiqTime;\n" +
    sh.fragmentShader
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
  bool liqTop = vLiq.z < 0.0005;
  if (liqTop) {
    vec2 q = vLiq.xy;
    float t = uLiqTime;
    vec2 g = 0.5 * vec2(cos(q.x * 2.1 + q.y * 1.3 + t * 0.9), cos(q.y * 2.4 - q.x * 0.9 - t * 0.8))
      + 0.35 * vec2(cos(q.x * 5.3 - q.y * 3.1 - t * 1.5), cos(q.y * 4.7 + q.x * 3.7 + t * 1.3))
      + 0.2 * vec2(cos(q.x * 11.0 + q.y * 7.0 + t * 2.1), cos(q.y * 12.0 - q.x * 6.0 - t * 2.3));
    // Gone before a ripple is thinner than a few pixels, so the basin never sparkles from afar.
    float px = max(fwidth(q.x), fwidth(q.y));
    float near = 1.0 - smoothstep(0.05, 0.3, px);
    normal = normalize(normal + (viewMatrix * vec4(g.x, 0.0, g.y, 0.0)).xyz * 0.22 * near);
    // Troughs show the depth, crests catch the sky.
    float crest = 0.5 + 0.3 * (g.x + g.y);
    diffuseColor.rgb = diffuseColor.rgb * mix(0.8, mix(0.62, 0.92, crest), near) + 0.16 * smoothstep(0.8, 1.05, crest) * near;
  } else {
    float edge = max(0.022, fwidth(vLiq.z) * 1.1);
    diffuseColor.rgb = mix(diffuseColor.rgb * mix(0.68, 1.0, vLiq.w), diffuseColor.rgb * 1.2 + 0.08, 1.0 - smoothstep(edge * 0.6, edge, vLiq.z));
  }`,
      )
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n  totalEmissiveRadiance += vColor.rgb * (liqTop ? 0.06 : mix(0.1, 0.2, vLiq.w));");
}
const liquidKey = () => "yard-liquid";

/** The far wall is always in the tank's own shade: a little light of its own keeps an empty tank from looking like a gap. */
function linerShader(sh: WebGLProgramParametersWithUniforms) {
  sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n  totalEmissiveRadiance += vColor.rgb * 0.45;");
}
const linerKey = () => "yard-liner";

/** Glass: nearly nothing face on, a pale edge at grazing angles, and whatever it reflects stays visible. */
function glassShader(sh: WebGLProgramParametersWithUniforms) {
  sh.fragmentShader = sh.fragmentShader.replace(
    "#include <opaque_fragment>",
    `{
    float rim = pow(1.0 - clamp(abs(normal.z), 0.0, 1.0), 3.0);
    vec3 spec = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
    // The long softbox every studio puts beside a bottle.
    float streak = smoothstep(0.1, 0.0, abs(normal.x + 0.62)) * 0.2 + smoothstep(0.035, 0.0, abs(normal.x - 0.72)) * 0.12;
    diffuseColor.a = clamp(opacity + rim * 0.3 + streak + dot(spec, vec3(0.33)) * 0.7, 0.0, 0.8);
    outgoingLight = mix(outgoingLight, vec3(0.92, 0.96, 1.0), clamp(streak * 3.0, 0.0, 1.0));
  }
  #include <opaque_fragment>`,
  );
}
const glassKey = () => "yard-glass";

/** Side and top of a unit cylinder standing on y = 0. */
const liquidGeometry = turned([[1, 0], [1, 1], [0, 1]], 56);

function useYard() {
  const geo = useMemo(() => {
    const parts: Record<string, BufferGeometry> = buildYard();
    const mix = TANKS[MIX];
    return { ...parts, agitator: buildAgitator(mix.h), float: buildFloat(), shadow: buildShadowCaster() } as Record<string, BufferGeometry>;
  }, []);
  useEffect(() => () => Object.values(geo).forEach((g) => g.dispose()), [geo]);
  return geo;
}

export function TankFarm() {
  const geo = useYard();
  const liquid = useRef<InstancedMesh>(null);
  const agitator = useRef<Mesh>(null);
  const float = useRef<Mesh>(null);
  const levels = useRef(TANKS.map(() => 0.5));

  const place = (i: number, level: number) => {
    const g = GAUGES[i];
    tmp.position.set(g.x, g.y0, g.z);
    tmp.scale.set(g.r, Math.max(0.02, (g.y1 - g.y0) * level), g.r);
    tmp.updateMatrix();
    liquid.current!.setMatrixAt(i, tmp.matrix);
  };

  useLayoutEffect(() => {
    const m = liquid.current;
    if (!m) return;
    // Bounds are taken full, so a falling level never culls the tank.
    GAUGES.forEach((g, i) => {
      place(i, 1);
      m.setColorAt(i, tmpColor.set(liquidColor[g.role]));
      // The heat store is by far the biggest slab of colour here: a touch quieter, so it stays below the alerts.
      if (g.role === "heat") m.setColorAt(i, tmpColor.lerp(CALM, 0.28));
    });
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
  }, []);

  useFrame(({ clock }, dt) => {
    const m = liquid.current;
    if (!m) return;
    time.value = clock.elapsedTime;
    const { assets } = twin().sim;
    const lv = levels.current;
    for (let i = 0; i < TANKS.length; i++) {
      const target = (assets[TANKS[i].id]?.metrics.level?.value ?? 50) / 100;
      lv[i] += (target - lv[i]) * Math.min(1, dt * 2);
    }
    for (let i = 0; i < GAUGES.length; i++) place(i, lv[GAUGES[i].tank]);
    m.instanceMatrix.needsUpdate = true;
    if (agitator.current) agitator.current.rotation.y = clock.elapsedTime * 2.6;
    if (float.current) {
      const g = GAUGES[RAIN];
      float.current.position.y = g.y0 + (g.y1 - g.y0) * lv[RAIN] + Math.sin(clock.elapsedTime * 1.1) * 0.015;
      float.current.rotation.z = Math.sin(clock.elapsedTime * 0.8) * 0.05;
    }
  });

  const rain = TANKS[RAIN], mix = TANKS[MIX];
  return (
    <group userData={{ dynamic: true }}>
      {FINISHES.map((f) => (
        <mesh key={f} geometry={geo[f]} receiveShadow raycast={() => null}>
          <meshStandardMaterial {...surf(f)} {...MATT[f]} vertexColors />
        </mesh>
      ))}
      <mesh geometry={geo.shadow} castShadow raycast={() => null}>
        <meshBasicMaterial colorWrite={false} depthWrite={false} />
      </mesh>
      <mesh geometry={geo.lamp} raycast={() => null}>
        <meshBasicMaterial vertexColors toneMapped={false} />
      </mesh>
      {/* the far wall of each tank, seen through its glass above the liquid */}
      <mesh geometry={geo.liner} raycast={() => null}>
        <meshStandardMaterial {...surf("plastic")} vertexColors side={BackSide} onBeforeCompile={linerShader} customProgramCacheKey={linerKey} />
      </mesh>
      <instancedMesh ref={liquid} args={[liquidGeometry, undefined, GAUGES.length]} raycast={() => null}>
        <meshStandardMaterial roughness={0.12} envMapIntensity={1.2} onBeforeCompile={liquidShader} customProgramCacheKey={liquidKey} />
      </instancedMesh>
      <mesh geometry={geo.glass} raycast={() => null}>
        <meshStandardMaterial color="#dfeaf2" transparent opacity={0.05} depthWrite={false} roughness={0.08} envMapIntensity={1.4} onBeforeCompile={glassShader} customProgramCacheKey={glassKey} />
      </mesh>
      <mesh ref={agitator} geometry={geo.agitator} position={[mix.x, 0, mix.z]} raycast={() => null}>
        <meshStandardMaterial {...surf("metal")} {...MATT.metal} vertexColors />
      </mesh>
      <mesh ref={float} geometry={geo.float} position={[rain.x - 1.6, 1, rain.z + 0.6]} raycast={() => null}>
        <meshStandardMaterial {...surf("plastic")} vertexColors />
      </mesh>
      <GlowPads pads={YARD_SHADE} mode="shade" />
      {TANKS.map((t) => (
        <Pickable key={t.id} id={t.id} position={[t.x, 0, t.z]}>
          <mesh position={[0, t.h / 2, 0]} visible={false}>
            <cylinderGeometry args={[t.r + 0.05, t.r + 0.05, t.h, 24]} />
          </mesh>
          <StatusLight id={t.id} position={lampAt(t)} />
        </Pickable>
      ))}
    </group>
  );
}
