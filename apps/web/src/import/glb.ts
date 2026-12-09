/**
 * Reading a .glb file for use as a model in a plan: checks it, parses it with three.js and measures it.
 * Only binary glTF (.glb) is accepted: a .gltf that points at other files cannot be stored inside a plan.
 * Meshopt-compressed files work; Draco-compressed ones are refused with a clear message.
 */
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MAX_MODEL_BYTES, MODEL_DATA_PREFIX } from '@holoforge/plan-kernel';

export type GlbErrorCode = 'tooBig' | 'notGlb' | 'draco' | 'empty' | 'parse';
export class GlbImportError extends Error {
  constructor(public code: GlbErrorCode, message: string) { super(message); this.name = 'GlbImportError'; }
}

export interface LoadedGlb { name: string; data: string; bytes: number; /** Bounding box (x, y, z) in metres at scale 1. */ size: [number, number, number] }

const MAGIC = 0x46546c67; // "glTF", little endian

export function toDataUrl(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return MODEL_DATA_PREFIX + btoa(bin);
}

export function fromDataUrl(data: string): ArrayBuffer {
  const bin = atob(data.slice(data.indexOf(',') + 1));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

let draco: DRACOLoader | null = null;

/** Parses a .glb into a three.js scene. Throws GlbImportError. */
export async function parseGlb(buffer: ArrayBuffer): Promise<THREE.Group> {
  if (buffer.byteLength < 20 || new DataView(buffer).getUint32(0, true) !== MAGIC) throw new GlbImportError('notGlb', 'This is not a binary glTF (.glb) file.');
  try {
    draco ??= new DRACOLoader().setDecoderPath('draco/'); // decoder files are in apps/web/public/draco
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setDRACOLoader(draco);
    const gltf = await loader.parseAsync(buffer, '');
    return gltf.scene;
  } catch (e) {
    const text = e instanceof Error ? e.message : String(e);
    if (/draco/i.test(text)) throw new GlbImportError('draco', `Draco decoding failed: ${text}`);
    throw new GlbImportError('parse', `The model could not be read: ${text}`);
  }
}

/** The model measured as it will be placed: its lowest point on y = 0 and its middle on x = z = 0. Returns the size too. */
export function normalize(scene: THREE.Object3D): { root: THREE.Group; size: [number, number, number] } {
  const box = new THREE.Box3().setFromObject(scene);
  if (box.isEmpty()) throw new GlbImportError('empty', 'The model has no geometry.');
  const c = box.getCenter(new THREE.Vector3());
  const root = new THREE.Group();
  scene.position.set(-c.x, -box.min.y, -c.z);
  root.add(scene);
  const s = box.getSize(new THREE.Vector3());
  return { root, size: [s.x, s.y, s.z].map((v) => Math.round(v * 1000) / 1000) as [number, number, number] };
}

export async function readGlbBuffer(name: string, buffer: ArrayBuffer): Promise<LoadedGlb> {
  if (buffer.byteLength > MAX_MODEL_BYTES) throw new GlbImportError('tooBig', `The file is ${(buffer.byteLength / 1048576).toFixed(1)} MB; the limit is ${MAX_MODEL_BYTES / 1048576} MB.`);
  const scene = await parseGlb(buffer);
  const { size } = normalize(scene);
  return { name: name.replace(/\.glb$/i, ''), data: toDataUrl(new Uint8Array(buffer)), bytes: buffer.byteLength, size };
}

export async function readGlbFile(file: File): Promise<LoadedGlb> {
  return readGlbBuffer(file.name, await file.arrayBuffer());
}
