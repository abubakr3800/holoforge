/**
 * Textures for surface finishes. The built-in patterns are drawn on a canvas (no files to download, same result everywhere)
 * as light greys, so the material's colour tints them. A picture the person chooses is stored in the plan as a small data URL.
 * `size` in the material is how many metres one picture repeat covers.
 */
import * as THREE from 'three';
import type { SurfaceMaterial } from '@holoforge/plan-kernel';

const N = 256;
const cache = new Map<string, THREE.Texture>();
const images = new Map<string, THREE.Texture>();
const loading = new Map<string, Promise<THREE.Texture>>();

/** A small deterministic random generator, so a pattern looks the same every time. */
function rng(seed: number): () => number { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

function paint(name: string): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d')!, r = rng(name.length * 7919 + name.charCodeAt(0));
  const grey = (v: number) => `rgb(${v | 0},${v | 0},${v | 0})`;
  g.fillStyle = grey(235); g.fillRect(0, 0, N, N);
  const speckle = (count: number, lo: number, hi: number, size: number) => { for (let i = 0; i < count; i++) { g.fillStyle = grey(lo + r() * (hi - lo)); g.fillRect(r() * N, r() * N, size, size); } };
  if (name === 'wood') {
    for (let p = 0; p < 4; p++) { g.fillStyle = grey(225 + r() * 25); g.fillRect(p * 64, 0, 64, N); g.fillStyle = grey(150); g.fillRect(p * 64, 0, 2, N); }
    for (let i = 0; i < 260; i++) { g.strokeStyle = `rgba(90,60,30,${0.05 + r() * 0.12})`; g.lineWidth = 1; const x = r() * N; g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + r() * 6 - 3, N / 3, x + r() * 6 - 3, (2 * N) / 3, x + r() * 4 - 2, N); g.stroke(); }
  } else if (name === 'tiles') {
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { g.fillStyle = grey(232 + r() * 20); g.fillRect(i * 128 + 3, j * 128 + 3, 122, 122); }
    g.strokeStyle = grey(140); g.lineWidth = 4; for (let k = 0; k <= 2; k++) { g.beginPath(); g.moveTo(k * 128, 0); g.lineTo(k * 128, N); g.moveTo(0, k * 128); g.lineTo(N, k * 128); g.stroke(); }
  } else if (name === 'brick') {
    g.fillStyle = grey(170); g.fillRect(0, 0, N, N);
    for (let row = 0; row < 8; row++) for (let col = -1; col < 4; col++) { g.fillStyle = grey(215 + r() * 40); g.fillRect(col * 64 + (row % 2) * 32 + 2, row * 32 + 2, 60, 28); }
  } else if (name === 'concrete') { speckle(3500, 190, 250, 2); speckle(300, 150, 200, 3); }
  else if (name === 'plaster') { speckle(2500, 225, 255, 2); }
  else if (name === 'carpet') { speckle(9000, 170, 255, 2); }
  else if (name === 'marble') {
    for (let i = 0; i < 9; i++) { g.strokeStyle = `rgba(110,110,120,${0.15 + r() * 0.3})`; g.lineWidth = 0.6 + r() * 1.6; g.beginPath(); let x = r() * N, y = 0; g.moveTo(x, y); while (y < N) { x += r() * 26 - 13; y += 14 + r() * 14; g.lineTo(x, y); } g.stroke(); }
  }
  return c;
}

export function presetTexture(name: string): THREE.Texture {
  let t = cache.get(name);
  if (!t) { t = new THREE.CanvasTexture(paint(name)); t.colorSpace = THREE.SRGBColorSpace; cache.set(name, t); }
  return t;
}

/** Loads a picture (data URL). Resolves when it is ready; `cachedImage` then returns it immediately. */
export function loadImage(dataUrl: string): Promise<THREE.Texture> {
  const done = images.get(dataUrl);
  if (done) return Promise.resolve(done);
  let p = loading.get(dataUrl);
  if (!p) { p = new THREE.TextureLoader().loadAsync(dataUrl).then((t) => { t.colorSpace = THREE.SRGBColorSpace; images.set(dataUrl, t); return t; }); loading.set(dataUrl, p); }
  return p;
}
export const cachedImage = (dataUrl: string): THREE.Texture | undefined => images.get(dataUrl);

/** The three.js material for a finish. The texture is cloned so each material has its own repeat (1 / pattern size). */
export function makeMaterial(m: SurfaceMaterial, onImageReady: () => void): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: m.color, roughness: m.roughness, metalness: 0, name: m.id });
  let base: THREE.Texture | undefined;
  if (m.texture === 'image' && m.image) { base = cachedImage(m.image); if (!base) void loadImage(m.image).then(onImageReady); }
  else if (m.texture !== 'none') base = presetTexture(m.texture);
  if (base) {
    const t = base.clone();
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / m.size, 1 / m.size); t.anisotropy = 4; t.needsUpdate = true;
    mat.map = t;
  }
  return mat;
}

/** Shrinks a chosen picture to at most 512 px on the long side and returns it as a JPEG data URL (a few tens of KB). */
export async function shrinkPicture(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 512 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}
