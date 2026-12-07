/** A small picture of a plan (top view of the first level) for the projects list. Drawn with the 2D canvas, saved as a PNG data URL. */
import { bbox, findLevel, roomRing, wallRegion, type Plan, type Vec2 } from '@holoforge/plan-kernel';

export function drawThumbnail(plan: Plan, w = 320, h = 200): string | undefined {
  const level = plan.levels[0] && findLevel(plan, plan.levels[0].id);
  const rings = (level?.rooms ?? []).map((r) => ({ r, ring: roomRing(plan, r) })).filter((x): x is { r: typeof x.r; ring: Vec2[] } => x.ring !== null);
  if (!level || rings.length === 0) return undefined;
  const box = bbox(rings.flatMap((x) => x.ring)), t = plan.wallThickness, pad = 14;
  const bw = box.maxX - box.minX + 2 * t, bd = box.maxZ - box.minZ + 2 * t;
  const k = Math.min((w - 2 * pad) / bw, (h - 2 * pad) / bd);
  const ox = (w - bw * k) / 2 + t * k - box.minX * k, oz = (h - bd * k) / 2 + t * k - box.minZ * k;
  const P = ([x, z]: Vec2): [number, number] => [ox + x * k, oz + z * k];
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  if (!g) return undefined;
  const path = (ring: readonly Vec2[]) => { ring.forEach((p, i) => { const [x, y] = P(p); if (i === 0) g.moveTo(x, y); else g.lineTo(x, y); }); g.closePath(); };
  g.fillStyle = '#8c8c8c';
  for (const poly of wallRegion(plan, level)) { g.beginPath(); path(poly.outer); for (const hole of poly.holes) path(hole); g.fill('evenodd'); }
  for (const { r, ring } of rings) {
    const mat = plan.materials?.[r.finish?.floor ?? ''];
    g.beginPath(); path(ring);
    g.fillStyle = mat ? mat.color : 'rgba(235,27,38,0.20)'; g.fill();
    g.strokeStyle = '#eb1b26'; g.lineWidth = 1; g.stroke();
  }
  return c.toDataURL('image/png');
}
