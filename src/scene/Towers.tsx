import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import {
  type BufferGeometry, Color, DoubleSide, Frustum, InstancedBufferAttribute, type InstancedMesh, Matrix4, Object3D, Sphere, SRGBColorSpace, Vector3,
  type OrthographicCamera, type WebGLProgramParametersWithUniforms,
} from "three";
import { bandT, climateAt, heatRange, metricBand, rampRGB } from "@/sim/climate-field";
import { C, cropColor, isDark } from "@/lib/theme";
import { TOWER_ROWS, TOWER_SIZE, TOWER_TIERS, TOWER_TIER_HEIGHT, towerZ } from "@/sim/layout";
import { twin, useTwin } from "@/sim/store";
import { useStructures } from "@/sim/structures";
import type { CropType } from "@/sim/types";
import { GlowPads, type Pad } from "./glow";
import { Pickable } from "./primitives";
import { surf } from "./surfaces";
import { berryGeometry, canopyGeometry, CROP_SIZE, cropGeometry, TOWER_CROPS, towerCrop } from "./tower-crops";
import { beaconGeometry, BED, BED_D, BED_W, BED_X, BED_Z, fittingsGeometry, lampGeometry, rackGeometry, riserGeometry, signGeometry, towerPalette, trayGeometry, trayY } from "./tower-geometry";

/**
 * All 32 towers share a handful of instanced meshes: racks, trays, lamps,
 * canopies, one mesh per crop, plumbing, beacons. Each tower keeps an invisible
 * hit box so it stays clickable.
 *
 * Three levels of detail by zoom (px per metre). Site view: no single plants,
 * the lumpy canopy slab is the crop and the hardware is plain bars. Room view:
 * real plants of about a hundred triangles. Close up: finer leaves. Plants are
 * only drawn for towers inside the view.
 */
const TOWERS = TOWER_ROWS.flatMap(({ row, x }) => Array.from({ length: 8 }, (_, i) => ({ id: `${row}-${String(i + 1).padStart(2, "0")}`, x, z: towerZ(i) })));
const PER_TOWER = TOWER_TIERS * BED_X.length * BED_Z.length;
const BERRIES = 6;
const TIERS = TOWERS.length * TOWER_TIERS;
const noRaycast = () => null;

const FAR = 0, MID = 1, NEAR = 2;
/** Zoom at which each step up happens; stepping down waits a little longer so it never flickers. */
const STEP = [14, 50];
function levelFor(zoom: number, now: number) {
  let l = FAR;
  if (zoom > STEP[0] * (now > FAR ? 0.92 : 1)) l = MID;
  if (zoom > STEP[1] * (now > MID ? 0.92 : 1)) l = NEAR;
  return l;
}

const tmp = new Object3D();
const tmpColor = new Color();
const heatTmp = new Color();
const frustum = new Frustum();
const viewProj = new Matrix4();
const ball = new Sphere(new Vector3(), 2.7);
const PIPE_HI = new Color("#bfe3ff");

/**
 * Grow light on what stands under it, without real lights: brightest on faces
 * that look up at the lamp, a floor of bounce from the white tray for the rest.
 * Goes in before the shared focus hook, so built-in materials stay built in.
 */
const grow = { value: new Color() };
const growShader = (perTier: boolean) => (sh: WebGLProgramParametersWithUniforms) => {
  sh.uniforms.uGrow = grow;
  sh.vertexShader = (perTier ? "attribute float aLit;\n" : "") + "varying float vGrow;\n" + sh.vertexShader.replace(
    "#include <project_vertex>",
    `#include <project_vertex>
  vGrow = (0.45 + 0.55 * max(0.0, normalize(mat3(instanceMatrix) * objectNormal).y))${perTier ? " * aLit" : ""};`,
  );
  sh.fragmentShader = "varying float vGrow;\nuniform vec3 uGrow;\n" + sh.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * uGrow * vGrow;");
};
/** Grow light for plants (always under a lit lamp), and for trays and canopies (lit or dark per tier). */
const GROW = { onBeforeCompile: growShader(false), customProgramCacheKey: () => "tower-grow" };
const GROW_TIER = { onBeforeCompile: growShader(true), customProgramCacheKey: () => "tower-grow-tier" };

interface TowerLook {
  crop?: CropType;
  growth: number;
  irrigating: boolean;
  status: string;
  lit: boolean;
}

export function GrowTowers() {
  const [w, h, d] = TOWER_SIZE;
  // One string per tick: the component re-renders only when a tower's look changes.
  const key = useTwin((s) =>
    TOWERS.map(({ id }) => {
      const a = s.sim.assets[id];
      const b = a?.batchId ? s.sim.batches[a.batchId] : undefined;
      const g = b ? Math.round(Math.min(1, Math.max(0.15, b.cycleDay / b.cycleDays)) * 20) / 20 : 0;
      const irr = a?.activity === "Irrigating" || a?.activity === "Flushing";
      return `${b?.cropType ?? ""}:${g}:${irr ? 1 : 0}:${a?.status ?? "IDLE"}:${a?.batchId ? 1 : 0}`;
    }).join("|"),
  );
  const looks = useMemo<TowerLook[]>(
    () =>
      key.split("|").map((p) => {
        const [crop, g, irr, status, lit] = p.split(":");
        return { crop: (crop || undefined) as CropType | undefined, growth: Number(g), irrigating: irr === "1", status, lit: lit === "1" };
      }),
    [key],
  );
  const heat = useTwin((s) => s.layers.heat);
  const dark = isDark();
  // Taken out to see the crop: racks, light bars, plumbing and signs go; the plants stay on their trays.
  const hidden = useStructures((st) => st.hidden.towers);

  const racks = useRef<InstancedMesh>(null);
  const trays = useRef<InstancedMesh>(null);
  const lamps = useRef<InstancedMesh>(null);
  const canopy = useRef<InstancedMesh>(null);
  const plants = useRef<(InstancedMesh | null)[]>([]);
  const berries = useRef<InstancedMesh>(null);
  const pipes = useRef<InstancedMesh>(null);
  const fittings = useRef<InstancedMesh>(null);
  const beacons = useRef<InstancedMesh>(null);

  // The hardware in both levels of detail. Trays and canopies carry a lit-or-not value per tier for the grow light.
  const geo = useMemo(() => {
    const p = towerPalette();
    const lit = new InstancedBufferAttribute(new Float32Array(TIERS), 1);
    const perTier = (g: BufferGeometry) => g.setAttribute("aLit", lit);
    return {
      lit,
      rack: [rackGeometry(p, true), rackGeometry(p, false)],
      tray: [perTier(trayGeometry(p, true)), perTier(trayGeometry(p, false))],
      lamp: [lampGeometry(true), lampGeometry(false)],
      riser: [riserGeometry(true), riserGeometry(false)],
      beacon: [beaconGeometry(true), beaconGeometry(false)],
      fittings: fittingsGeometry(p),
      signs: signGeometry(TOWERS),
      canopy: perTier(canopyGeometry().clone()),
    };
  }, []);
  useEffect(
    () => () => {
      for (const g of [...geo.rack, ...geo.tray, ...geo.lamp, ...geo.riser, ...geo.beacon, geo.fittings, geo.signs, geo.canopy]) g.dispose();
    },
    [geo],
  );

  const ink = useMemo(
    () => ({
      led: new Color(C.led).lerp(new Color("#ffffff"), 0.25),
      ledOff: new Color(dark ? "#2a2d32" : "#c3c8ce"),
      // Trays are drawn white with the paint in their vertices; an empty tier only loses its light, and a little of its own brightness.
      trayOff: new Color(dark ? "#7d8186" : "#d8dbde"),
      white: new Color("#ffffff"),
      pipeIdle: new Color(dark ? "#5b7c98" : "#a9cdea"),
      pipeOn: new Color(C.water),
    }),
    [dark],
  );

  /** What is on screen: detail level, and which towers are in view (a bit each). */
  const view = useRef({ level: -1, mask: 0 });
  // The latest inputs, for the frame loop.
  const state = useRef({ looks, heat, ink });
  state.current = { looks, heat, ink };

  // Things that never move.
  useLayoutEffect(() => {
    tmp.rotation.set(0, 0, 0);
    tmp.scale.set(1, 1, 1);
    TOWERS.forEach((t, ti) => {
      tmp.position.set(t.x, 0, t.z);
      tmp.updateMatrix();
      for (const m of [racks, pipes, fittings, beacons]) m.current?.setMatrixAt(ti, tmp.matrix);
      for (let tier = 0; tier < TOWER_TIERS; tier++) {
        tmp.position.y = trayY(tier);
        tmp.updateMatrix();
        for (const m of [trays, lamps]) m.current?.setMatrixAt(ti * TOWER_TIERS + tier, tmp.matrix);
      }
    });
    for (const m of [racks, pipes, fittings, beacons, trays, lamps]) {
      if (!m.current) continue;
      m.current.instanceMatrix.needsUpdate = true;
      m.current.computeBoundingSphere();
    }
  }, []);

  /**
   * Climate heat map on the towers: every plant takes the colour of the air at
   * its tier, blended from the room's aisle sensors (low and high), so the
   * warm top tiers and the cool air under the HVAC read in 3D. Light is per
   * tower (each has its own PAR sensor), with the tiers nearest the room's
   * cool corner a touch lower. Off again, the plants go back to their crop.
   */
  const heatAt = (ti: number, tier: number): Color | null => {
    const layer = state.current.heat;
    if (!layer) return null;
    const sim = twin().sim;
    const t = TOWERS[ti];
    const room = t.x < -20 ? "V1" : "V2";
    let v: number | null = null;
    // Light is painted against the tower's own target (strawberries run brighter than greens).
    const tp = layer === "ppfd" ? sim.assets[t.id]?.metrics.ppfd : undefined;
    if (layer === "ppfd") v = tp ? tp.value * (1 + (tier === TOWER_TIERS - 1 ? 0.04 : tier === 0 ? -0.05 : 0)) : null;
    else v = climateAt(sim, room, layer, t.x, 0.4 + tier * TOWER_TIER_HEIGHT, t.z);
    if (v === null) return null;
    const [r, g, b] = rampRGB(bandT(v, tp ? metricBand(tp, "ppfd") : heatRange(sim, room, layer)));
    return heatTmp.setRGB(r / 255, g / 255, b / 255, SRGBColorSpace);
  };

  /** Lays out the canopies, plants and berries for the current view, and colours everything. */
  const fill = () => {
    const { looks, heat, ink } = state.current;
    const { level, mask } = view.current;
    const cn = canopy.current, tr = trays.current, lp = lamps.current, be = berries.current;
    if (level < 0 || !cn || !tr || !lp || !be) return;
    // The heat map is read by colour: white light then, so the ramp is not tinted, and no fruit in the way.
    if (heat) grow.value.setRGB(0.42, 0.42, 0.42);
    else if (dark) grow.value.setRGB(0.92, 0.74, 0.84);
    else grow.value.setRGB(0.3, 0.24, 0.27);
    const counts = TOWER_CROPS.map(() => 0);
    let fruit = 0;
    looks.forEach((look, ti) => {
      const t = TOWERS[ti];
      const crop = look.crop ? towerCrop(look.crop) : undefined;
      const size = crop ? CROP_SIZE[crop] : undefined;
      const r = size ? size.r[0] + (size.r[1] - size.r[0]) * look.growth : 0;
      const tall = size ? size.h * r * (crop === "MICROGREENS" ? 0.45 + look.growth * 0.7 : 1) : 0;
      const slot = crop ? TOWER_CROPS.indexOf(crop) : -1;
      const mesh = crop ? plants.current[slot] : null;
      const shown = level > FAR && (mask & (1 << ti)) !== 0;
      let local = 0;
      for (let tier = 0; tier < TOWER_TIERS; tier++) {
        const at = ti * TOWER_TIERS + tier;
        const y = trayY(tier);
        const c = heatAt(ti, tier);
        geo.lit.array[at] = look.lit ? 1 : 0;
        lp.setColorAt(at, look.lit ? ink.led : ink.ledOff);
        tmpColor.copy(look.lit ? ink.white : ink.trayOff);
        if (c && crop) tmpColor.lerp(c, 0.6);
        tr.setColorAt(at, tmpColor);
        // The canopy slab: all of the crop from far away, the shade under the leaves close up.
        const full = level === FAR;
        tmp.position.set(t.x, y + BED, t.z);
        tmp.rotation.set(0, 0, 0);
        if (crop) tmp.scale.set(BED_W * (full ? 1 : 0.9), Math.max(0.05, tall * (full ? 1.15 : 0.55)), BED_D * (full ? 1 : 0.92));
        else tmp.scale.setScalar(0.0001);
        tmp.updateMatrix();
        cn.setMatrixAt(at, tmp.matrix);
        if (c) tmpColor.copy(c);
        else tmpColor.set(look.crop ? cropColor[look.crop].leaf : "#8fb98a");
        if (!full) tmpColor.multiplyScalar(c ? 0.6 : 0.3);
        cn.setColorAt(at, tmpColor);
        if (!crop || !mesh || !shown) continue;
        for (let ix = 0; ix < BED_X.length; ix++) {
          for (let iz = 0; iz < BED_Z.length; iz++) {
            const j = (local * 7) % 5;
            const s = r * (0.92 + j * 0.04);
            tmp.position.set(t.x + BED_X[ix], y + BED, t.z + BED_Z[iz]);
            // Sown trays are one even mat; everything else is turned so neighbours never repeat.
            if (crop === "MICROGREENS") {
              tmp.rotation.set(0, local % 2 ? Math.PI : 0, 0);
              tmp.scale.set(s, tall / size!.h, r);
            } else {
              tmp.rotation.set(0, local * 2.4 + ti, 0);
              tmp.scale.set(s, s * (0.94 + ((local * 3) % 4) * 0.04), s);
            }
            tmp.updateMatrix();
            const n = counts[slot]++;
            mesh.setMatrixAt(n, tmp.matrix);
            if (c) tmpColor.copy(c).offsetHSL(0, 0, ((local * 13) % 7) * 0.006 - 0.02);
            else tmpColor.set(cropColor[look.crop!].leaf).offsetHSL(((local * 5) % 7) * 0.003 - 0.009, 0, ((local * 13) % 7) * 0.012 - 0.03);
            mesh.setColorAt(n, tmpColor);
            local++;
          }
        }
        if (crop !== "STRAWBERRY" || heat) continue;
        for (let i = 0; i < BERRIES; i++) {
          const side = i % 2 ? 1 : -1;
          tmp.position.set(t.x + side * (w / 2 + 0.01), y + 0.055 + ((i * 5 + tier) % 3) * 0.012, t.z - 0.78 + i * 0.3 + ((tier * 3 + i) % 4) * 0.03);
          tmp.rotation.set(0, side > 0 ? 0 : Math.PI, 0);
          tmp.scale.setScalar(0.85 + ((i + tier * 2) % 4) * 0.12);
          tmp.updateMatrix();
          be.setMatrixAt(fruit++, tmp.matrix);
        }
      }
      beacons.current?.setColorAt(ti, tmpColor.set(towerLight(look.status)));
      pipes.current?.setColorAt(ti, look.irrigating ? ink.pipeOn : ink.pipeIdle);
    });
    geo.lit.needsUpdate = true;
    be.count = fruit;
    be.visible = fruit > 0;
    plants.current.forEach((m, i) => {
      if (!m) return;
      m.count = counts[i];
      m.visible = counts[i] > 0;
    });
    cn.computeBoundingSphere();
    for (const m of [cn, tr, lp, be, beacons.current, pipes.current, ...plants.current]) {
      if (!m || !m.count) continue;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  };

  useLayoutEffect(fill, [looks, heat, ink]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!heat) return;
    return useTwin.subscribe((st, prev) => {
      if (st.sim !== prev.sim) fill();
    });
  }, [heat]); // eslint-disable-line react-hooks/exhaustive-deps

  useFrame(({ clock, camera }) => {
    // Detail follows zoom, and plants follow the towers in view; the buffers are only rewritten when either changes.
    const v = view.current;
    const level = levelFor((camera as OrthographicCamera).zoom, v.level);
    let mask = 0;
    if (level > FAR) {
      frustum.setFromProjectionMatrix(viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      for (let i = 0; i < TOWERS.length; i++) {
        ball.center.set(TOWERS[i].x, h / 2, TOWERS[i].z);
        if (frustum.intersectsSphere(ball)) mask |= 1 << i;
      }
    }
    if (level !== v.level || mask !== v.mask) {
      if (level !== v.level) {
        const g = level > FAR ? 1 : 0;
        const swap = (m: InstancedMesh | null, to: BufferGeometry) => {
          if (m) m.geometry = to;
        };
        swap(racks.current, geo.rack[g]);
        swap(trays.current, geo.tray[g]);
        swap(lamps.current, geo.lamp[g]);
        swap(pipes.current, geo.riser[g]);
        swap(beacons.current, geo.beacon[g]);
        if (fittings.current) fittings.current.visible = g === 1;
        if (level > FAR) plants.current.forEach((m, i) => swap(m, cropGeometry(TOWER_CROPS[i], level === NEAR)));
      }
      v.level = level;
      v.mask = mask;
      fill();
    }
    // Risers pulse while a tower irrigates.
    const pi = pipes.current;
    if (!pi) return;
    let any = false;
    const pulse = 0.5 + Math.sin(clock.elapsedTime * 6) * 0.5;
    const { looks: now, ink: k } = state.current;
    for (let ti = 0; ti < now.length; ti++) {
      if (!now[ti].irrigating) continue;
      any = true;
      tmpColor.copy(k.pipeOn).lerp(PIPE_HI, pulse);
      pi.setColorAt(ti, tmpColor);
    }
    if (any && pi.instanceColor) pi.instanceColor.needsUpdate = true;
  });

  // Light spilling onto the floor and into the aisle: one soft pool per run of lit towers, so neighbours never add up to stripes.
  const litKey = looks.map((l) => (l.lit ? 1 : 0)).join("");
  const pads = useMemo(() => {
    const out: Pad[] = [];
    for (let i = 0; i < TOWERS.length; i++) {
      if (litKey[i] !== "1") continue;
      const first = i;
      while (i % 8 < 7 && litKey[i + 1] === "1") i++;
      const { x, z } = TOWERS[first];
      out.push({ x, z: (z + TOWERS[i].z) / 2, w: w + 0.4, d: TOWERS[i].z - z + d, spread: 2.3, color: dark ? "#c09fb2" : C.led });
    }
    return out;
  }, [litKey, w, d, dark]);
  const contact = useMemo(() => TOWER_ROWS.map(({ x }) => ({ x, z: (towerZ(0) + towerZ(7)) / 2, y: 0.07, w: w - 0.2, d: towerZ(7) - towerZ(0) + d - 0.3, spread: 0.45 })), [w, d]);

  return (
    <group>
      <instancedMesh ref={trays} args={[geo.tray[1], undefined, TIERS]} castShadow receiveShadow raycast={noRaycast}>
        <meshStandardMaterial {...surf("plastic")} vertexColors {...GROW_TIER} />
      </instancedMesh>
      <instancedMesh ref={canopy} args={[geo.canopy, undefined, TIERS]} castShadow raycast={noRaycast}>
        <meshStandardMaterial roughness={0.9} vertexColors envMapIntensity={0.4} {...GROW_TIER} />
      </instancedMesh>
      {TOWER_CROPS.map((c, i) => (
        <instancedMesh
          key={c}
          ref={(m) => {
            plants.current[i] = m;
          }}
          args={[cropGeometry(c, false), undefined, TOWERS.length * PER_TOWER]}
          frustumCulled={false}
          visible={false}
          raycast={noRaycast}
        >
          <meshStandardMaterial roughness={0.62} vertexColors envMapIntensity={0.55} side={DoubleSide} {...GROW} />
        </instancedMesh>
      ))}
      <instancedMesh ref={berries} args={[berryGeometry(), undefined, TIERS * BERRIES]} frustumCulled={false} visible={false} raycast={noRaycast}>
        <meshStandardMaterial roughness={0.35} vertexColors side={DoubleSide} {...GROW} />
      </instancedMesh>
      <group visible={!hidden}>
        <instancedMesh ref={racks} args={[geo.rack[1], undefined, TOWERS.length]} receiveShadow raycast={noRaycast}>
          <meshStandardMaterial {...surf("metal")} metalness={0.35} roughness={0.42} vertexColors />
        </instancedMesh>
        <instancedMesh ref={lamps} args={[geo.lamp[1], undefined, TIERS]} raycast={noRaycast}>
          <meshBasicMaterial toneMapped={false} vertexColors />
        </instancedMesh>
        <instancedMesh ref={pipes} args={[geo.riser[1], undefined, TOWERS.length]} raycast={noRaycast}>
          <meshBasicMaterial toneMapped={false} vertexColors />
        </instancedMesh>
        <instancedMesh ref={fittings} args={[geo.fittings, undefined, TOWERS.length]} receiveShadow raycast={noRaycast}>
          <meshStandardMaterial {...surf("plastic")} vertexColors />
        </instancedMesh>
        <instancedMesh ref={beacons} args={[geo.beacon[1], undefined, TOWERS.length]} raycast={noRaycast}>
          <meshBasicMaterial toneMapped={false} vertexColors />
        </instancedMesh>
        <mesh geometry={geo.signs} raycast={noRaycast}>
          <meshBasicMaterial toneMapped={false} vertexColors />
        </mesh>
      </group>
      <GlowPads pads={contact} mode="shade" />
      {pads.length ? <GlowPads pads={pads} strength={dark ? 0.75 : 0.9} /> : null}
      {TOWERS.map((t) => (
        <Pickable key={t.id} id={t.id} position={[t.x, 0, t.z]}>
          {/* invisible hit box so the whole tower is easy to click */}
          <mesh position={[0, h / 2, 0]} visible={false}>
            <boxGeometry args={[w + 0.2, h, d + 0.2]} />
          </mesh>
        </Pickable>
      ))}
    </group>
  );
}

function towerLight(status: string) {
  return status === "ALERT" ? C.red : status === "WATCH" ? C.amber : status === "CHARGING" ? C.blue : status === "IDLE" ? "#a3afbc" : C.green;
}
