/** Fixture bodies and a limited number of real lights for one level. */
import * as THREE from 'three';
import { PREVIEW_LIGHT_SCALE } from '../../export/lights';
import { F, fixtureY, levelElevation, lightSources, parseFixtureId, type Level, type Plan } from '@holoforge/plan-kernel';

/** The viewer has no camera exposure: raw candela clips to white, so scale it (100 lux adds about 1 unit, near the sun's 1.4). Same factor as the preview GLB. */
const EXPOSURE = PREVIEW_LIGHT_SCALE;

export function buildFixtures(plan: Plan, level: Level, selection: readonly string[], cam: THREE.Vector3): THREE.Group {
  const g = new THREE.Group(), li = plan.levels.indexOf(level), base = levelElevation(plan, level.id);
  const tab = plan.fixtures;
  if (!tab) return g;
  const picked = new Set(selection.map(parseFixtureId));
  const rows = tab.rows.filter((r) => r[F.lvl] === li);
  for (const r of rows) {
    const [w, ht, d] = tab.types[r[F.t]].size;
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, ht, d), new THREE.MeshBasicMaterial({ color: picked.has(r[F.id]) ? 0xff3b30 : 0xfff2cc }));
    body.position.set(r[F.x], fixtureY(plan, r) - base, r[F.z]);
    g.add(body);
  }
  for (const s of lightSources({ ...plan, fixtures: { ...tab, rows } }, cam, 24)) {
    const y = s.y - base - 0.05;
    const light = s.omni ? new THREE.PointLight(s.rgb, s.cd * EXPOSURE) : new THREE.SpotLight(s.rgb, s.cd * EXPOSURE, 0, (s.halfAngle * Math.PI) / 180, s.penumbra);
    light.position.set(s.x, y, s.z);
    if (light instanceof THREE.SpotLight) { light.target.position.set(s.x + s.dir[0], y + s.dir[1], s.z + s.dir[2]); g.add(light.target); }
    g.add(light);
  }
  return g;
}
