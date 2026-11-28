import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  collectMeshes,
  groupOpaqueMeshesByMaterial,
  isOpaqueMesh,
  localBounds,
} from './SceneGraph.js';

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

describe('groupOpaqueMeshesByMaterial', () => {
  it('groups meshes that share a source material', () => {
    const root = new THREE.Group();
    const shared = new THREE.MeshBasicMaterial();
    const other = new THREE.MeshBasicMaterial();
    const first = boxMesh(1, new THREE.Vector3(), shared);
    const second = boxMesh(1, new THREE.Vector3(2, 0, 0), shared);
    const third = boxMesh(1, new THREE.Vector3(4, 0, 0), other);
    root.add(first, second, third);

    const groups = groupOpaqueMeshesByMaterial(root);

    expect(groups).toHaveLength(2);
    expect(groups[0]!.material).toBe(shared);
    expect(groups[0]!.meshes).toEqual([first, second]);
    expect(groups[1]!.meshes).toEqual([third]);
  });

  it('skips transparent and multi-material meshes', () => {
    const root = new THREE.Group();
    root.add(
      boxMesh(1, new THREE.Vector3(), new THREE.MeshBasicMaterial({ transparent: true })),
      boxMesh(1, new THREE.Vector3(), [
        new THREE.MeshBasicMaterial(),
        new THREE.MeshBasicMaterial(),
      ]),
    );

    expect(groupOpaqueMeshesByMaterial(root)).toEqual([]);
  });

  it('keeps the order the meshes appear in the graph', () => {
    const root = new THREE.Group();
    const a = new THREE.MeshBasicMaterial();
    const b = new THREE.MeshBasicMaterial();
    root.add(boxMesh(1, new THREE.Vector3(), a), boxMesh(1, new THREE.Vector3(), b));

    expect(groupOpaqueMeshesByMaterial(root).map((group) => group.material)).toEqual([a, b]);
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
