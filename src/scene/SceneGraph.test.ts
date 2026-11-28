import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { collectMeshes, isOpaqueMesh, localBounds, replaceMaterials } from './SceneGraph.js';

function boxMesh(
  size = 1,
  offset = new THREE.Vector3(),
  material: THREE.Material | THREE.Material[] = new THREE.MeshBasicMaterial(),
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), material);
  mesh.position.copy(offset);
  return mesh;
}

describe('collectMeshes', () => {
  it('walks nested children depth first', () => {
    const root = new THREE.Group();
    const middle = new THREE.Group();
    middle.add(boxMesh());
    root.add(boxMesh(), middle);

    expect(collectMeshes(root)).toHaveLength(2);
  });

  it('returns nothing for an empty group', () => {
    expect(collectMeshes(new THREE.Group())).toEqual([]);
  });
});

describe('replaceMaterials', () => {
  it('swaps the material on opaque single-material meshes only', () => {
    const root = new THREE.Group();
    const opaque = boxMesh();
    const glass = boxMesh(1, new THREE.Vector3(), new THREE.MeshBasicMaterial({ transparent: true }));
    const multi = boxMesh(1, new THREE.Vector3(), [
      new THREE.MeshBasicMaterial(),
      new THREE.MeshBasicMaterial(),
    ]);
    root.add(opaque, glass, multi);

    const replacement = new THREE.MeshBasicMaterial();
    expect(replaceMaterials(root, replacement)).toBe(1);
    expect(opaque.material).toBe(replacement);
    expect(glass.material).not.toBe(replacement);
    expect(Array.isArray(multi.material)).toBe(true);
  });

  it('skips meshes the predicate rejects', () => {
    const root = new THREE.Group();
    const first = boxMesh();
    const second = boxMesh(1, new THREE.Vector3(5, 0, 0));
    root.add(first, second);

    const replacement = new THREE.MeshBasicMaterial();
    const changed = replaceMaterials(root, replacement, (mesh) => mesh.position.x === 0);

    expect(changed).toBe(1);
    expect(first.material).toBe(replacement);
    expect(second.material).not.toBe(replacement);
  });
});

describe('isOpaqueMesh', () => {
  it('rejects transparent and multi-material meshes', () => {
    expect(isOpaqueMesh(boxMesh())).toBe(true);
    expect(isOpaqueMesh(boxMesh(1, new THREE.Vector3(), new THREE.MeshBasicMaterial({ opacity: 0.5, transparent: true })))).toBe(false);
  });
});

describe('localBounds', () => {
  it('matches three world-space bounds for a root at the origin', () => {
    const root = new THREE.Group();
    root.add(boxMesh(2, new THREE.Vector3(1, 0, 0)), boxMesh(1, new THREE.Vector3(-3, 2, 0)));

    const mine = localBounds(root);
    const theirs = new THREE.Box3().setFromObject(root);

    expect(mine.min.x).toBeCloseTo(theirs.min.x, 6);
    expect(mine.min.y).toBeCloseTo(theirs.min.y, 6);
    expect(mine.min.z).toBeCloseTo(theirs.min.z, 6);
    expect(mine.max.x).toBeCloseTo(theirs.max.x, 6);
    expect(mine.max.y).toBeCloseTo(theirs.max.y, 6);
    expect(mine.max.z).toBeCloseTo(theirs.max.z, 6);
  });

  it('is unaffected by the root transform, unlike setFromObject', () => {
    const root = new THREE.Group();
    root.add(boxMesh(1, new THREE.Vector3(4, 4, 4)));
    root.position.set(100, 50, -20);
    root.rotation.set(0.3, 0.7, 0.1);
    root.scale.setScalar(3);

    const local = localBounds(root);
    const center = local.getCenter(new THREE.Vector3());

    expect(center.x).toBeCloseTo(4, 6);
    expect(center.y).toBeCloseTo(4, 6);
    expect(center.z).toBeCloseTo(4, 6);
  });

  it('accounts for a rotated child', () => {
    const root = new THREE.Group();
    const child = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), new THREE.MeshBasicMaterial());
    // 90 degrees about Y swaps the X and Z extents.
    child.rotation.y = Math.PI / 2;
    root.add(child);

    const size = localBounds(root).getSize(new THREE.Vector3());
    expect(size.x).toBeCloseTo(1, 6);
    expect(size.y).toBeCloseTo(2, 6);
    expect(size.z).toBeCloseTo(1, 6);
  });

  it('returns an empty box when there are no meshes', () => {
    expect(localBounds(new THREE.Group()).isEmpty()).toBe(true);
  });
});
