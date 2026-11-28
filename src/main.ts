import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createPbrMaterial } from './core/PBR.js';
import { createRenderer } from './core/Renderer.js';
import { VARIANTS } from './product/Variants.js';
import { createHud } from './ui/Hud.js';

const canvas = document.querySelector<HTMLCanvasElement>('#app');
if (!canvas) throw new Error('canvas #app not found');

const isTransparent = (material: THREE.Material | THREE.Material[]): boolean =>
  Array.isArray(material) ? material.some((m) => m.transparent) : material.transparent;

function findSourceMaterial(root: THREE.Object3D): THREE.MeshStandardMaterial | null {
  let found: THREE.MeshStandardMaterial | null = null;
  root.traverse((child) => {
    if (found !== null || !(child instanceof THREE.Mesh)) return;
    const material = Array.isArray(child.material) ? child.material[0] : child.material;
    if (material instanceof THREE.MeshStandardMaterial) found = material;
  });
  return found;
}

async function main(): Promise<void> {
  const forceWebGL = new URLSearchParams(location.search).get('backend') === 'webgl';
  const { renderer, backend } = await createRenderer(canvas!, { forceWebGL });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x15171a);

  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  const controls = new OrbitControls(camera, canvas!);
  controls.enableDamping = true;

  const gltf = await new GLTFLoader().loadAsync('/models/DamagedHelmet.glb');
  const model = gltf.scene;
  const source = findSourceMaterial(model);

  // Reuse the asset's own albedo and normal maps; variants only change the BRDF params.
  const pbr = createPbrMaterial(VARIANTS[0], {
    baseColor: source?.map ?? null,
    normal: source?.normalMap ?? null,
  });

  const hud = createHud(document.body, VARIANTS, (variant) => pbr.apply(variant));
  hud.setBackend(backend);

  model.traverse((child) => {
    // Keep transparent parts (glass, decals) as authored.
    if (child instanceof THREE.Mesh && !isTransparent(child.material)) {
      child.material = pbr.material;
    }
  });
  scene.add(model);

  // Recenter the model, then pull the camera back until its bounding sphere fits the FOV.
  const box = new THREE.Box3().setFromObject(model);
  const center = box.getCenter(new THREE.Vector3());
  const radius = box.getBoundingSphere(new THREE.Sphere()).radius;
  model.position.sub(center);

  const distance = radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2));
  camera.position.set(0.5, 0.3, 1).setLength(distance * 0.9);
  camera.near = distance / 100;
  camera.far = distance * 100;
  camera.updateProjectionMatrix();
  controls.target.set(0, 0, 0);
  controls.update();

  function resize(): void {
    const width = canvas!.clientWidth;
    const height = canvas!.clientHeight;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  renderer.setAnimationLoop(() => {
    controls.update();
    renderer.render(scene, camera);
  });
}

void main();
