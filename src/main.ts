import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createPbrMaterial } from './core/PBR.js';
import { createRenderer } from './core/Renderer.js';
import { PRODUCT } from './product/ProductSpec.js';
import { createSpecPanel } from './product/SpecPanel.js';
import { VARIANTS } from './product/Variants.js';
import { createHud } from './ui/Hud.js';
import { ARSession } from './xr/ARSession.js';
import { isARSupported } from './xr/ARSupport.js';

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
  renderer.xr.enabled = true;

  const scene = new THREE.Scene();
  const spaceColor = new THREE.Color(0x15171a);
  scene.background = spaceColor;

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

  model.traverse((child) => {
    // Keep transparent parts (glass, decals) as authored.
    if (child instanceof THREE.Mesh && !isTransparent(child.material)) {
      child.material = pbr.material;
    }
  });

  // Recenter the model, then pull the camera back until its bounding sphere fits the FOV.
  const box = new THREE.Box3().setFromObject(model);
  const center = box.getCenter(new THREE.Vector3());
  const radius = box.getBoundingSphere(new THREE.Sphere()).radius;
  const height = box.max.y - box.min.y;
  model.position.sub(center);

  // A product wrapper so AR placement moves the whole thing without touching the recentring.
  const product = new THREE.Group();
  product.add(model);
  scene.add(product);

  const distance = radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2));
  camera.position.set(0.5, 0.3, 1).setLength(distance * 0.9);
  camera.near = distance / 100;
  camera.far = distance * 100;
  camera.updateProjectionMatrix();
  controls.target.set(0, 0, 0);
  controls.update();

  // Reticle: a flat ring three moves onto the hit pose. matrixAutoUpdate off because we
  // write the pose matrix straight from the hit test.
  const reticle = new THREE.Mesh(
    new THREE.RingGeometry(radius * 0.18, radius * 0.22, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x6aa9ff, transparent: true, opacity: 0.9 }),
  );
  reticle.matrixAutoUpdate = false;
  reticle.visible = false;
  scene.add(reticle);

  const specPanel = createSpecPanel(document.body, PRODUCT);
  specPanel.setVariant(VARIANTS[0].label);

  // glTF units are metres; this asset is 2 m tall, so AR needs rescaling to the spec height.
  const arScale = PRODUCT.heightM / height;

  const ar = new ARSession({
    renderer,
    reticle,
    onPlace: (position, quaternion) => {
      product.scale.setScalar(arScale);
      product.position.copy(position);
      // Sit on the plane instead of sinking half of it into the floor.
      product.position.y += PRODUCT.heightM / 2;
      product.quaternion.copy(quaternion);
      reticle.visible = false;
      specPanel.show();
    },
    onEnd: () => {
      scene.background = spaceColor;
      product.position.set(0, 0, 0);
      product.quaternion.identity();
      product.scale.setScalar(1);
      controls.enabled = true;
      hud.setARActive(false);
    },
  });

  // Only offer AR where the browser actually reports support.
  const arSupported = await isARSupported();

  const hud = createHud(document.body, VARIANTS, {
    onVariant: (variant) => {
      pbr.apply(variant);
      specPanel.setVariant(variant.label);
    },
    onToggleSpecs: () => specPanel.toggle(),
    onToggleAR: arSupported
      ? () => {
          if (ar.active) {
            void ar.end();
            return;
          }
          // Entering AR needs a user gesture, which is why this lives on the button.
          scene.background = null;
          controls.enabled = false;
          product.scale.setScalar(arScale);
          hud.setARActive(true);
          void ar.start().catch((error: unknown) => {
            console.error('Failed to start AR', error);
            scene.background = spaceColor;
            controls.enabled = true;
            hud.setARActive(false);
          });
        }
      : null,
  });
  hud.setBackend(backend);

  // Without a headset the panel is still reachable: click the model.
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  canvas!.addEventListener('pointerdown', (event) => {
    if (ar.active) return;
    const rect = canvas!.getBoundingClientRect();
    pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(pointer, camera);
    if (raycaster.intersectObject(product, true).length > 0) specPanel.show();
  });

  function resize(): void {
    // three's XR manager owns the framebuffer while a session is running.
    if (renderer.xr.isPresenting) return;
    const width = canvas!.clientWidth;
    const height_ = canvas!.clientHeight;
    renderer.setSize(width, height_, false);
    camera.aspect = width / height_;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  renderer.setAnimationLoop((_time, frame) => {
    ar.update(frame);
    if (!ar.active) controls.update();
    renderer.render(scene, camera);
  });
}

void main();
