import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Color, type InstancedMesh, Object3D, SRGBColorSpace } from "three";
import { bandT, climateAt, heatRange, metricBand, rampRGB } from "@/sim/climate-field";
import { C, cropColor } from "@/lib/theme";
import { TOWER_ROWS, TOWER_SIZE, TOWER_TIERS, TOWER_TIER_HEIGHT, towerZ } from "@/sim/layout";
import { twin, useTwin } from "@/sim/store";
import { Pickable } from "./primitives";

const tmp = new Object3D();
const tmpColor = new Color();
const heatTmp = new Color();

/**
 * All 32 towers share a handful of instanced meshes (frames, shelves, LED
 * bars, plants, fruit, risers, status lights): ~10 draw calls instead of
 * ~640. Each tower keeps an invisible hit box so it stays clickable.
 */
const TOWERS = TOWER_ROWS.flatMap(({ row, x }) => Array.from({ length: 8 }, (_, i) => ({ id: `${row}-${String(i + 1).padStart(2, "0")}`, x, z: towerZ(i) })));
const PLANTS_X = 2;
const PLANTS_Z = 6;
const PER_TOWER = TOWER_TIERS * PLANTS_X * PLANTS_Z;
const FRUIT_PER_TOWER = TOWER_TIERS * 6;
const LED_ON = new Color(C.led);
const LED_OFF = new Color("#d9ccd5");
const PIPE_IDLE = new Color(C.water).lerp(new Color("#ffffff"), 0.62);
const PIPE_ON = new Color(C.water);
const PIPE_HI = new Color("#bfe3ff");

interface TowerLook {
  crop?: string;
  growth: number;
  irrigating: boolean;
  status: string;
  lit: boolean;
}

export function GrowTowers() {
  const [w, , d] = TOWER_SIZE;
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
        return { crop: crop || undefined, growth: Number(g), irrigating: irr === "1", status, lit: lit === "1" };
      }),
    [key],
  );
  const posts = useRef<InstancedMesh>(null);
  const shelves = useRef<InstancedMesh>(null);
  const leds = useRef<InstancedMesh>(null);
  const plants = useRef<InstancedMesh>(null);
  const fruit = useRef<InstancedMesh>(null);
  const pipes = useRef<InstancedMesh>(null);
  const lights = useRef<InstancedMesh>(null);

  // Frames and shelves never change.
  useLayoutEffect(() => {
    const p = posts.current;
    const sh = shelves.current;
    const pi = pipes.current;
    if (!p || !sh || !pi) return;
    let n = 0;
    let k = 0;
    TOWERS.forEach((t, ti) => {
      for (const [px, pz] of [
        [-w / 2, -d / 2],
        [w / 2, -d / 2],
        [-w / 2, d / 2],
        [w / 2, d / 2],
      ]) {
        tmp.position.set(t.x + px, TOWER_SIZE[1] / 2, t.z + pz);
        tmp.rotation.set(0, 0, 0);
        tmp.scale.set(1, 1, 1);
        tmp.updateMatrix();
        p.setMatrixAt(n++, tmp.matrix);
      }
      for (let tier = 0; tier < TOWER_TIERS; tier++) {
        tmp.position.set(t.x, tier * TOWER_TIER_HEIGHT + 0.1, t.z);
        tmp.updateMatrix();
        sh.setMatrixAt(k++, tmp.matrix);
      }
      tmp.position.set(t.x + w / 2 + 0.12, TOWER_SIZE[1] / 2, t.z - d / 2 + 0.15);
      tmp.updateMatrix();
      pi.setMatrixAt(ti, tmp.matrix);
    });
    p.instanceMatrix.needsUpdate = true;
    sh.instanceMatrix.needsUpdate = true;
    pi.instanceMatrix.needsUpdate = true;
  }, [w, d]);

  useLayoutEffect(() => {
    const m = plants.current;
    const f = fruit.current;
    const l = leds.current;
    const st = lights.current;
    const pi = pipes.current;
    if (!m || !f || !l || !st || !pi) return;
    let n = 0;
    let k = 0;
    let e = 0;
    looks.forEach((look, ti) => {
      const t = TOWERS[ti];
      const crop = look.crop as keyof typeof cropColor | undefined;
      const leaf = crop ? cropColor[crop].leaf : "#8fb98a";
      let local = 0;
      for (let tier = 0; tier < TOWER_TIERS; tier++) {
        for (let ix = 0; ix < PLANTS_X; ix++) {
          for (let iz = 0; iz < PLANTS_Z; iz++) {
            const s = crop ? (0.22 + look.growth * 0.2) * (0.9 + ((local * 7) % 5) * 0.04) : 0.0001;
            tmp.position.set(t.x + (ix - 0.5) * 0.52, 0.18 + tier * TOWER_TIER_HEIGHT + s * 0.35, t.z + (iz - 2.5) * 0.31);
            tmp.scale.set(s, s * (crop === "BASIL" || crop === "KALE" ? 1.15 : 0.7), s);
            tmp.rotation.set(0, local * 0.7, 0);
            tmp.updateMatrix();
            m.setMatrixAt(n, tmp.matrix);
            tmpColor.set(leaf).offsetHSL(0, 0, ((local * 13) % 7) * 0.012 - 0.03);
            m.setColorAt(n, tmpColor);
            n++;
            local++;
          }
        }
        for (let i = 0; i < 6; i++) {
          const show = crop === "STRAWBERRY";
          tmp.position.set(t.x + (i % 2 ? 0.34 : -0.34), 0.05 + tier * TOWER_TIER_HEIGHT, t.z - 0.8 + i * 0.32);
          tmp.rotation.set(0, 0, 0);
          tmp.scale.setScalar(show ? 0.075 : 0.0001);
          tmp.updateMatrix();
          f.setMatrixAt(k++, tmp.matrix);
        }
        tmp.position.set(t.x, tier * TOWER_TIER_HEIGHT + TOWER_TIER_HEIGHT - 0.06, t.z);
        tmp.scale.set(1, 1, 1);
        tmp.updateMatrix();
        l.setMatrixAt(e, tmp.matrix);
        l.setColorAt(e, look.lit ? LED_ON : LED_OFF);
        e++;
      }
      tmp.position.set(t.x, TOWER_SIZE[1] + 0.08, t.z);
      tmp.updateMatrix();
      st.setMatrixAt(ti, tmp.matrix);
      tmpColor.set(towerLight(look.status));
      st.setColorAt(ti, tmpColor);
      pi.setColorAt(ti, look.irrigating ? PIPE_ON : PIPE_IDLE);
    });
    for (const mesh of [m, f, l, st, pi]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }, [looks]);

  /**
   * Climate heat map on the towers: every plant takes the colour of the air at
   * its tier, blended from the room's aisle sensors (low and high), so the
   * warm top tiers and the cool air under the HVAC read in 3D. Light is per
   * tower (each has its own PAR sensor), with the tiers nearest the room's
   * cool corner a touch lower. Off again, the plants go back to their crop.
   */
  const heat = useTwin((s) => s.layers.heat);
  useEffect(() => {
    const m = plants.current;
    if (!m) return;
    const paint = () => {
      const st = twin();
      const sim = st.sim;
      let n = 0;
      looks.forEach((look, ti) => {
        const t = TOWERS[ti];
        const crop = look.crop as keyof typeof cropColor | undefined;
        const leaf = crop ? cropColor[crop].leaf : "#8fb98a";
        const room = t.x < -20 ? "V1" : "V2";
        const range = heat ? heatRange(sim, room, heat) : null;
        let local = 0;
        for (let tier = 0; tier < TOWER_TIERS; tier++) {
          const y = 0.4 + tier * TOWER_TIER_HEIGHT;
          let v: number | null = null;
          if (heat === "ppfd") {
            const ppfd = sim.assets[t.id]?.metrics.ppfd;
            v = ppfd ? ppfd.value * (1 + (tier === TOWER_TIERS - 1 ? 0.04 : tier === 0 ? -0.05 : 0)) : null;
          } else if (heat) v = climateAt(sim, room, heat, t.x, y, t.z);
          let c: Color | null = null;
          // Light is painted against the tower's own target (strawberries run brighter than greens).
          const tp = heat === "ppfd" ? sim.assets[t.id]?.metrics.ppfd : undefined;
          const band = tp ? metricBand(tp, "ppfd") : range;
          if (heat && v !== null && band) {
            const [r, g, b] = rampRGB(bandT(v, band));
            c = heatTmp.setRGB(r / 255, g / 255, b / 255, SRGBColorSpace);
          }
          for (let k = 0; k < PLANTS_X * PLANTS_Z; k++) {
            if (c) tmpColor.copy(c).offsetHSL(0, 0, ((local * 13) % 7) * 0.006 - 0.02);
            else tmpColor.set(leaf).offsetHSL(0, 0, ((local * 13) % 7) * 0.012 - 0.03);
            m.setColorAt(n++, tmpColor);
            local++;
          }
        }
      });
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    };
    paint();
    if (!heat) return;
    return useTwin.subscribe((st, prev) => {
      if (st.sim !== prev.sim) paint();
    });
  }, [heat, looks]);

  // Risers pulse while a tower irrigates.
  useFrame(({ clock }) => {
    const pi = pipes.current;
    if (!pi) return;
    let any = false;
    const pulse = 0.5 + Math.sin(clock.elapsedTime * 6) * 0.5;
    looks.forEach((look, ti) => {
      if (!look.irrigating) return;
      any = true;
      tmpColor.copy(PIPE_ON).lerp(PIPE_HI, pulse);
      pi.setColorAt(ti, tmpColor);
    });
    if (any && pi.instanceColor) pi.instanceColor.needsUpdate = true;
  });

  return (
    <group>
      <instancedMesh ref={posts} args={[undefined, undefined, TOWERS.length * 4]} castShadow>
        <boxGeometry args={[0.07, TOWER_SIZE[1], 0.07]} />
        <meshStandardMaterial color={C.steel} roughness={0.6} />
      </instancedMesh>
      <instancedMesh ref={shelves} args={[undefined, undefined, TOWERS.length * TOWER_TIERS]} castShadow receiveShadow>
        <boxGeometry args={[w - 0.08, 0.06, d - 0.08]} />
        <meshStandardMaterial color="#e9edf1" roughness={0.7} />
      </instancedMesh>
      <instancedMesh ref={leds} args={[undefined, undefined, TOWERS.length * TOWER_TIERS]}>
        <boxGeometry args={[w - 0.25, 0.035, d - 0.2]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={plants} args={[undefined, undefined, TOWERS.length * PER_TOWER]} castShadow>
        <icosahedronGeometry args={[1, 1]} />
        <meshStandardMaterial roughness={0.9} flatShading />
      </instancedMesh>
      <instancedMesh ref={fruit} args={[undefined, undefined, TOWERS.length * FRUIT_PER_TOWER]}>
        <sphereGeometry args={[1, 8, 6]} />
        <meshStandardMaterial color={C.red} roughness={0.5} />
      </instancedMesh>
      <instancedMesh ref={pipes} args={[undefined, undefined, TOWERS.length]}>
        <cylinderGeometry args={[0.06, 0.06, TOWER_SIZE[1], 8]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={lights} args={[undefined, undefined, TOWERS.length]}>
        <cylinderGeometry args={[0.14, 0.14, 0.12, 16]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      {TOWERS.map((t) => (
        <Pickable key={t.id} id={t.id} position={[t.x, 0, t.z]}>
          {/* invisible hit box so the whole tower is easy to click */}
          <mesh position={[0, TOWER_SIZE[1] / 2, 0]} visible={false}>
            <boxGeometry args={[w + 0.2, TOWER_SIZE[1], d + 0.2]} />
          </mesh>
        </Pickable>
      ))}
    </group>
  );
}

function towerLight(status: string) {
  return status === "ALERT" ? C.red : status === "WATCH" ? C.amber : status === "CHARGING" ? C.blue : status === "IDLE" ? "#a3afbc" : C.green;
}
