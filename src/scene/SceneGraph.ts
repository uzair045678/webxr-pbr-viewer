import * as THREE from 'three';

/** Every mesh under `root`, depth first. SkinnedMesh and InstancedMesh are Meshes too. */
export function collectMeshes(root: THREE.Object3D): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  root.traverse((child) => {
    if (child instanceof THREE.Mesh) meshes.push(child);
  });
  return meshes;
}

export function isTransparentMaterial(material: THREE.Material | THREE.Material[]): boolean {
  return Array.isArray(material)
    ? material.some((entry) => entry.transparent)
    : material.transparent;
}

/**
 * A mesh we can safely re-material: multi-material meshes need their groups preserved,
 * and transparent parts (glass, decals) have to keep their authored blending.
 */
export function isOpaqueMesh(mesh: THREE.Mesh): boolean {
  return !Array.isArray(mesh.material) && !mesh.material.transparent;
}

export interface MaterialGroup {
  /** The material the asset shipped with. */
  material: THREE.Material;
  meshes: THREE.Mesh[];
}

/**
 * Meshes that can be re-materialed, grouped by the source material they share.
 *
 * A model is not one material: assigning a single PBR material to every mesh flattens
 * per-part colours and textures. One custom material per source material keeps the
 * asset's structure and keeps the draw calls the same.
 */
export function groupOpaqueMeshesByMaterial(root: THREE.Object3D): MaterialGroup[] {
  const groups = new Map<string, MaterialGroup>();

  for (const mesh of collectMeshes(root)) {
    if (!isOpaqueMesh(mesh)) continue;
    const material = mesh.material as THREE.Material;

    const existing = groups.get(material.uuid);
    if (existing) {
      existing.meshes.push(mesh);
    } else {
      groups.set(material.uuid, { material, meshes: [mesh] });
    }
  }

  return [...groups.values()];
}

/**
 * Bounding box of everything under `root`, expressed in root-local space.
 *
 * three's `Box3.setFromObject` gives world space, which is wrong when the parent has a
 * transform of its own. Here each mesh's geometry box is transformed by the mesh's
 * matrix relative to the root, so the result is stable regardless of where the root sits.
 */
export function localBounds(root: THREE.Object3D): THREE.Box3 {
  root.updateMatrixWorld(true);

  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const relative = new THREE.Matrix4();
  const meshBox = new THREE.Box3();
  const bounds = new THREE.Box3();

  for (const mesh of collectMeshes(root)) {
    if (!mesh.geometry) continue;
    mesh.geometry.computeBoundingBox();
    const geometryBox = mesh.geometry.boundingBox;
    if (!geometryBox) continue;

    relative.multiplyMatrices(toRoot, mesh.matrixWorld);
    meshBox.copy(geometryBox).applyMatrix4(relative);
    bounds.union(meshBox);
  }

  return bounds;
}
