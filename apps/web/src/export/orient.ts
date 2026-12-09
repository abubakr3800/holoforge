import * as THREE from 'three';
import { F, type FixtureType } from '@holoforge/plan-kernel';

const rad = Math.PI / 180;

/** The turn that aims a fixture: tilt, then pan. It takes "down" (0, -1, 0) to `fixtureAim(row)`. The gizmo in the 3D view starts from this. */
export function aimQuat(row: readonly number[]): THREE.Quaternion {
  const pan = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -row[F.pan] * rad);
  const tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), row[F.tilt] * rad);
  return pan.multiply(tilt);
}

/** World rotation of a fixture's model: its own correction first, then tilt and pan (the same ones that aim the light). */
export function modelQuat(type: FixtureType, row: readonly number[]): THREE.Quaternion {
  const [x, y, z] = type.modelRot ?? [0, 0, 0];
  return aimQuat(row).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(x * rad, y * rad, z * rad)));
}
