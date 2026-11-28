import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { frameSphere } from './Framing.js';

/** Corners of the axis-aligned cube whose bounding sphere is exactly `radius`. */
function cubeCorners(radius: number): THREE.Vector3[] {
  const half = radius / Math.sqrt(3);
  const corners: THREE.Vector3[] = [];
  for (const x of [-half, half]) {
    for (const y of [-half, half]) {
      for (const z of [-half, half]) corners.push(new THREE.Vector3(x, y, z));
    }
  }
  return corners;
}

function cornersVisible(camera: THREE.PerspectiveCamera, radius: number): boolean {
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  );
  return cubeCorners(radius).every((corner) => frustum.containsPoint(corner));
}

describe('frameSphere', () => {
  it('places the camera so the bounding sphere fits the frame', () => {
    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 100);
    const framing = frameSphere(camera, new THREE.Vector3(), 1);

    expect(camera.position.length()).toBeCloseTo(framing.distance, 6);
    expect(cornersVisible(camera, 1)).toBe(true);
  });

  it('backs off further on a portrait viewport, where the horizontal FOV is the limit', () => {
    const landscape = new THREE.PerspectiveCamera(50, 16 / 9);
    const portrait = new THREE.PerspectiveCamera(50, 9 / 16);

    const landscapeFraming = frameSphere(landscape, new THREE.Vector3(), 1);
    const portraitFraming = frameSphere(portrait, new THREE.Vector3(), 1);

    expect(portraitFraming.distance).toBeGreaterThan(landscapeFraming.distance);
    expect(cornersVisible(portrait, 1)).toBe(true);
  });

  it('scales near and far to the model instead of using fixed values', () => {
    const small = new THREE.PerspectiveCamera(50, 1);
    const large = new THREE.PerspectiveCamera(50, 1);

    const smallFraming = frameSphere(small, new THREE.Vector3(), 0.01);
    const largeFraming = frameSphere(large, new THREE.Vector3(), 1000);

    expect(smallFraming.near).toBeLessThan(largeFraming.near);
    expect(smallFraming.near).toBeGreaterThan(0);
    expect(smallFraming.far).toBeGreaterThan(smallFraming.distance);
    expect(cornersVisible(small, 0.01)).toBe(true);
  });

  it('aims the camera at the centre it was given', () => {
    const camera = new THREE.PerspectiveCamera(50, 1);
    const center = new THREE.Vector3(3, -2, 1);
    frameSphere(camera, center, 1);

    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const toCenter = center.clone().sub(camera.position).normalize();
    expect(forward.dot(toCenter)).toBeCloseTo(1, 5);
  });
});
