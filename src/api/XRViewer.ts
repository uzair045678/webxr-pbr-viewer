import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { WebGPURenderer } from 'three/webgpu';
import { createPbrMaterial, type PbrMaterial } from '../core/PBR.js';
import { createRenderer, type BackendName } from '../core/Renderer.js';
import type { ProductSpec } from '../product/ProductSpec.js';
import { createSpecPanel, type SpecPanel } from '../product/SpecPanel.js';
import type { Variant } from '../product/Variants.js';
import { frameSphere } from '../scene/Framing.js';
import { localBounds, replaceMaterials } from '../scene/SceneGraph.js';
import { createHud, type Hud } from '../ui/Hud.js';
import { createStats, type Stats } from '../ui/Stats.js';
import { ARSession } from '../xr/ARSession.js';
import { isARSupported } from '../xr/ARSupport.js';

export interface ProductManifest {
  modelUrl: string;
  spec: ProductSpec;
  variants: readonly Variant[];
}

export interface ViewerOptions {
  canvas: HTMLCanvasElement;
  /** Element that receives the overlay UI (HUD, spec panel, stats). Defaults to document.body. */
  host?: HTMLElement;
  forceWebGL?: boolean;
}

function findSourceMaterial(root: THREE.Object3D): THREE.MeshStandardMaterial | null {
  let found: THREE.MeshStandardMaterial | null = null;
  root.traverse((child) => {
    if (found !== null || !(child instanceof THREE.Mesh)) return;
    const material = Array.isArray(child.material) ? child.material[0] : child.material;
    if (material instanceof THREE.MeshStandardMaterial) found = material;
  });
  return found;
}

/**
 * The public surface of the viewer: one object that owns the renderer, the product,
 * the UI and the XR session. `main.ts` is just a bootstrap; a host app calls these methods.
 */
export class XRViewer {
  readonly backend: BackendName;

  private readonly canvas: HTMLCanvasElement;
  private readonly host: HTMLElement;
  private readonly renderer: WebGPURenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  private readonly controls: OrbitControls;
  private readonly product = new THREE.Group();
  private readonly stats: Stats;
  private readonly background = new THREE.Color(0x15171a);
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();

  private pbr: PbrMaterial | null = null;
  private specPanel: SpecPanel | null = null;
  private hud: Hud | null = null;
  private ar: ARSession | null = null;
  private reticle: THREE.Mesh | null = null;
  private variants: readonly Variant[] = [];
  private arScale = 1;
  private productHeight = 0;
  private disposed = false;

  private constructor(
    canvas: HTMLCanvasElement,
    host: HTMLElement,
    renderer: WebGPURenderer,
    backend: BackendName,
  ) {
    this.canvas = canvas;
    this.host = host;
    this.renderer = renderer;
    this.backend = backend;

    this.scene.background = this.background;
    this.scene.add(this.product);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;

    this.stats = createStats(host);
  }

  static async create(options: ViewerOptions): Promise<XRViewer> {
    const host = options.host ?? document.body;
    const { renderer, backend } = await createRenderer(options.canvas, {
      forceWebGL: options.forceWebGL,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.xr.enabled = true;

    const viewer = new XRViewer(options.canvas, host, renderer, backend);
    viewer.start();
    return viewer;
  }

  /** Load the product. One product per viewer; create another viewer to swap models. */
  async load(manifest: ProductManifest): Promise<void> {
    if (this.pbr) throw new Error('This viewer already has a product loaded');
    if (manifest.variants.length === 0) throw new Error('A product needs at least one variant');

    const gltf = await new GLTFLoader().loadAsync(manifest.modelUrl);
    if (this.disposed) return;

    const model = gltf.scene;
    const source = findSourceMaterial(model);

    // Reuse the asset's own albedo and normal maps; variants only change the BRDF params.
    this.pbr = createPbrMaterial(manifest.variants[0]!, {
      baseColor: source?.map ?? null,
      normal: source?.normalMap ?? null,
    });
    replaceMaterials(model, this.pbr.material);
    this.product.add(model);

    // Centre the model on its own bounding box, in model space.
    const box = localBounds(model);
    const center = box.getCenter(new THREE.Vector3());
    const radius = box.getBoundingSphere(new THREE.Sphere()).radius;
    this.productHeight = box.max.y - box.min.y;
    model.position.sub(center);

    frameSphere(this.camera, new THREE.Vector3(), radius);
    this.controls.target.set(0, 0, 0);
    this.controls.update();

    // glTF units are metres; assets are often not authored to life size.
    this.arScale = manifest.spec.heightM / this.productHeight;

    this.buildReticle(radius * this.arScale);
    this.buildUi(manifest);
    this.wireInput();
    await this.detectAR();
  }

  setVariant(id: string): void {
    const variant = this.variants.find((candidate) => candidate.id === id);
    if (!variant) throw new Error(`Unknown variant "${id}"`);
    if (!this.pbr) throw new Error('Call load() before setVariant()');

    this.pbr.apply(variant);
    this.hud?.setVariant(variant.id);
    this.specPanel?.setVariant(variant.label);
  }

  toggleSpecs(): void {
    this.specPanel?.toggle();
  }

  showSpecs(visible: boolean): void {
    if (visible) this.specPanel?.show();
    else this.specPanel?.hide();
  }

  async startAR(): Promise<void> {
    if (!this.ar) throw new Error('AR is not available on this device');

    this.scene.background = null;
    this.controls.enabled = false;
    this.product.scale.setScalar(this.arScale);
    this.hud?.setARActive(true);

    try {
      await this.ar.start();
    } catch (error) {
      this.resetAfterAR();
      throw error;
    }
  }

  async endAR(): Promise<void> {
    await this.ar?.end();
  }

  dispose(): void {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    window.removeEventListener('resize', this.onResize);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.controls.dispose();
    this.stats.dispose();
    this.hud?.dispose();
    this.specPanel?.dispose();
    this.product.traverse((child) => {
      if (child instanceof THREE.Mesh) child.geometry.dispose();
    });
    this.product.clear();
    this.renderer.dispose();
  }

  private buildReticle(radius: number): void {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(radius * 0.6, radius * 0.75, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x6aa9ff, transparent: true, opacity: 0.9 }),
    );
    // The pose matrix is written straight from the hit test; three must not recompose it.
    ring.matrixAutoUpdate = false;
    ring.visible = false;
    this.reticle = ring;
    this.scene.add(ring);
  }

  private buildUi(manifest: ProductManifest): void {
    this.variants = manifest.variants;

    this.specPanel = createSpecPanel(this.host, manifest.spec);
    this.specPanel.setVariant(manifest.variants[0]!.label);

    this.hud = createHud(this.host, manifest.variants, {
      onVariant: (variant) => this.setVariant(variant.id),
      onToggleSpecs: () => this.toggleSpecs(),
    });
    this.hud.setBackend(this.backend);
  }

  private async detectAR(): Promise<void> {
    const supported = await isARSupported();
    if (!supported || this.disposed) return;

    const reticle = this.reticle;
    if (!reticle) return;

    const ar = new ARSession({
      renderer: this.renderer,
      reticle,
      onPlace: (position, quaternion) => {
        this.product.scale.setScalar(this.arScale);
        this.product.position.copy(position);
        // Sit on the detected plane instead of sinking half of it into the floor.
        this.product.position.y += this.productHeight * this.arScale * 0.5;
        this.product.quaternion.copy(quaternion);
        reticle.visible = false;
        this.specPanel?.show();
      },
      onEnd: () => this.resetAfterAR(),
    });
    this.ar = ar;

    this.hud?.setARAction(() => {
      if (ar.active) void this.endAR();
      else void this.startAR().catch((error: unknown) => console.error('Failed to start AR', error));
    });
  }

  private resetAfterAR(): void {
    this.scene.background = this.background;
    this.product.position.set(0, 0, 0);
    this.product.quaternion.identity();
    this.product.scale.setScalar(1);
    if (this.reticle) this.reticle.visible = false;
    this.controls.enabled = true;
    this.hud?.setARActive(false);
  }

  private wireInput(): void {
    window.addEventListener('resize', this.onResize);
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.onResize();
  }

  private start(): void {
    this.renderer.setAnimationLoop((_time, frame) => {
      this.ar?.update(frame);
      if (!this.ar?.active) this.controls.update();
      this.renderer.render(this.scene, this.camera);

      // @types/three describes the WebGL Info shape (`calls`); the node renderer fills `drawCalls`.
      const info = this.renderer.info.render as {
        drawCalls?: number;
        calls?: number;
        triangles: number;
      };
      this.stats.update({
        drawCalls: info.drawCalls ?? info.calls ?? 0,
        triangles: info.triangles,
      });
    });
  }

  private readonly onResize = (): void => {
    // three's XR manager owns the framebuffer while a session is running.
    if (this.renderer.xr.isPresenting) return;
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  };

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (this.ar?.active) return;

    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointer, this.camera);
    if (this.raycaster.intersectObject(this.product, true).length > 0) this.specPanel?.show();
  };
}
