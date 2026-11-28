import * as THREE from 'three';

export interface Framing {
  distance: number;
  near: number;
  far: number;
}

/**
 * Push the camera back along `direction` until a bounding sphere fits both the vertical
 * and horizontal field of view, then set a near/far range that suits the model's size.
 *
 * The horizontal FOV has to be derived from the aspect ratio: a portrait phone is narrower
 * than it is tall, so the vertical FOV alone would crop the model's sides.
 */
export function frameSphere(
  camera: THREE.PerspectiveCamera,
  center: THREE.Vector3,
  radius: number,
  direction: THREE.Vector3 = new THREE.Vector3(0.5, 0.3, 1),
  margin = 1.02,
): Framing {
  const verticalFov = THREE.MathUtils.degToRad(camera.fov);
  const horizontalFov = 2 * Math.atan(Math.tan(verticalFov / 2) * camera.aspect);
  const fittingFov = Math.min(verticalFov, horizontalFov);

  const distance = (radius / Math.sin(fittingFov / 2)) * margin;

  camera.position.copy(center).addScaledVector(direction.clone().normalize(), distance);
  camera.near = Math.max(radius / 100, 1e-4);
  camera.far = distance + radius * 4;
  camera.lookAt(center);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();

  return { distance, near: camera.near, far: camera.far };
}
