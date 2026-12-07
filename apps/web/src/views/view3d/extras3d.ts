/**
 * Things the 3D and Walk views add on top of the level's own meshes: stairs (as solid steps), a marker for the selected floor of an
 * Aura scene, and door labels that say where each door leads. Everything here is positioned in world metres (floor heights included).
 */
import * as THREE from 'three';
import { findLevel, roomRing, type Plan } from '@holoforge/plan-kernel';
import { pickName } from '../../i18n';
import { tx } from '../../lab/labText';
import { dimOf, levelBands } from '../../lab/labDims';
import { isLabLevels } from '../../lab/labModel';
import { allStairs, doorLinks, levelBase, stairGeometry, stairsOnLevel } from '../../stairs/stairs';

/** Height at which the level's own group is drawn: the floor's height in an Aura scene, else 0 (levels are drawn one at a time). */
export const levelOffset = (plan: Plan, levelId: string): number => (isLabLevels(plan) ? levelBase(plan, levelId) : 0);

/** Solid steps for every stair that matters to this level (all stairs in an Aura scene, where floors are stacked). */
export function buildStairs3D(plan: Plan, levelId: string): THREE.Group {
  const group = new THREE.Group(); group.name = 'stairs';
  const lab = isLabLevels(plan), off = levelOffset(plan, levelId), here = levelBase(plan, levelId);
  const mat = new THREE.MeshStandardMaterial({ color: 0xc9c4bb, roughness: 0.8 });
  const list = lab ? allStairs(plan).map((x) => x.stair) : stairsOnLevel(plan, levelId);
  for (const s of list) {
    const g = stairGeometry(plan, s);
    if (!g) continue;
    const flight = new THREE.Group();
    flight.position.set(s.start[0], g.low - (here - off), s.start[1]);
    flight.rotation.y = -s.direction;
    for (let i = 0; i < g.steps; i++) {
      const h = (i + 1) * g.riser, step = new THREE.Mesh(new THREE.BoxGeometry(g.tread, h, s.width), mat);
      step.position.set((i + 0.5) * g.tread, h / 2, 0);
      flight.add(step);
    }
    group.add(flight);
  }
  return group;
}

/** A tinted floor plate and a top outline for the selected floor of an Aura scene (null for other plans). */
export function buildLevelMarker(plan: Plan, levelId: string): THREE.Group | null {
  const level = findLevel(plan, levelId);
  if (!level || !plan.lighting || !isLabLevels(plan)) return null;
  const band = levelBands(dimOf(plan.lighting.raw))[plan.levels.findIndex((l) => l.id === levelId)];
  const group = new THREE.Group(); group.name = 'level-marker';
  for (const room of level.rooms) {
    const ring = roomRing(plan, room);
    if (!ring) continue;
    const shape = new THREE.Shape(ring.map(([x, z]) => new THREE.Vector2(x, -z)));
    const plate = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xeb1b26, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }));
    plate.position.y = band.y0 + 0.04;
    const top = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(ring.map(([x, z]) => new THREE.Vector3(x, band.y1, z))), new THREE.LineBasicMaterial({ color: 0xeb1b26 }));
    group.add(plate, top);
  }
  return group;
}

function labelSprite(text: string): THREE.Sprite {
  const c = document.createElement('canvas'); c.width = 640; c.height = 112;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = 'rgba(0,0,0,0.72)'; g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = '#eb1b26'; g.lineWidth = 6; g.strokeRect(3, 3, c.width - 6, c.height - 6);
    g.fillStyle = '#fff'; g.font = '600 40px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, c.width / 2, c.height / 2 + 2, c.width - 24);
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sprite.scale.set(4.6, 0.8, 1); sprite.renderOrder = 10;
  return sprite;
}

/** One label above each door: its id and where it leads ("Room A → Room B", or "→ Outside"). */
export function buildDoorLabels(plan: Plan, levelId: string): THREE.Group {
  const group = new THREE.Group(); group.name = 'door-labels';
  const level = findLevel(plan, levelId), off = levelOffset(plan, levelId);
  if (!level) return group;
  for (const l of doorLinks(plan, level)) {
    if (l.type !== 'door') continue;
    const sprite = labelSprite(`${l.id}: ${pickName(l.from.name, l.from.id)} → ${l.to ? pickName(l.to.name, l.to.id) : tx('Outside', 'الخارج')}`);
    sprite.position.set(l.at[0], off + l.sill + l.height + 0.6, l.at[1]);
    group.add(sprite);
  }
  return group;
}
