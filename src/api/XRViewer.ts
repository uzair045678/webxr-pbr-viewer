import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { WebGPURenderer } from 'three/webgpu';
import { createPbrMaterials, type PbrMaps, type PbrMaterialSet } from '../core/PBR.js';
import { createRenderer, type BackendName } from '../core/Renderer.js';
import type { ProductSpec } from '../product/ProductSpec.js';
import { createSpecPanel, type SpecPanel } from '../product/SpecPanel.js';
import type { Variant } from '../product/Variants.js';
import { frameSphere } from '../scene/Framing.js';
import { collectMeshes, groupOpaqueMeshesByMaterial, localBounds } from '../scene/SceneGraph.js';
import { createGltfLoader } from '../model/createGltfLoader.js';
import { checkBudget } from '../model/ModelBudget.js';
import { capTexture } from '../model/TextureCap.js';
import { createHud, type Hud } from '../ui/Hud.js';
import { createStats, type Stats } from '../ui/Stats.js';
import { ARSession } from '../xr/ARSession.js';
import { isARSupported } from '../xr/ARSupport.js';
import {
  initialQuality,
  settingsFor,
  voteQuality,
  type QualityVote,
} from '../xr/Quality.js';

export interface ProductManifest {
  modelUrl: string;
  /** Optional: a dropped-in model usually has no product data. */
  spec?: ProductSpec | null;
  variants: readonly Variant[];
}

export interface LoadOptions {
  onProgress?: (fraction: number) => void;
  /** Real-world height for AR, overriding the spec. `null` keeps the model's own scale. */
  realHeightM?: number | null;
  /** Size of the source file, when the host knows it (a picked File does). */
  bytes?: number;
}

/** Where the product floats above the detected surface, in metres. */
const PLACEMENT_HEIGHT_M = 1;

export interface LoadResult {
  triangles: number;
  /** How many oversized textures were resampled before upload. */
  cappedTextures: number;
  warnings: string[];
}

export interface ViewerOptions {
  canvas: HTMLCanvasElement;
  /** Element that receives the overlay UI (HUD, spec panel, stats). Defaults to document.body. */
  host?: HTMLElement;
  forceWebGL?: boolean;
  /**
   * `full` is the desktop viewer. `ar` is the phone: no HUD, no stats, no spec panel — the
   * model renders behind a single Enter AR button (the host draws that card).
   */
  chrome?: 'full' | 'ar';
  /** Fired when a session starts or ends, so the host can show/hide its AR button. */
  onARStateChange?: (active: boolean) => void;
}

function mapsFrom(material: THREE.Material): PbrMaps {
  const source = material as THREE.Material & {
    map?: THREE.Texture | null;
    normalMap?: THREE.Texture | null;
    color?: THREE.Color;
  };

  return {
    baseColor: source.map ?? null,
    normal: source.normalMap ?? null,
    // glTF stores a base-colour factor next to the texture; white means "texture only".
    color: source.color && source.color.getHex() !== 0xffffff ? source.color.getHex() : undefined,
  };
}

function texturesOf(material: THREE.Material): THREE.Texture[] {
  const source = material as THREE.Material & {
    map?: THREE.Texture | null;
    normalMap?: THREE.Texture | null;
  };
  return [source.map, source.normalMap].filter((texture): texture is THREE.Texture =>
    Boolean(texture),
  );
}

function disposeObject(root: THREE.Object3D): void {
  root.traverse((child) => {
    if (child instanceof THREE.Mesh) child.geometry.dispose();
  });
}

function countTriangles(root: THREE.Object3D | null): number {
  if (!root) return 0;

  return collectMeshes(root).reduce((total, mesh) => {
    const position = mesh.geometry.getAttribute('position');
    if (!position) return total;
    const indices = mesh.geometry.index;
    return total + (indices ? indices.count : position.count) / 3;
  }, 0);
}

/**
 * The public surface of the viewer: one object that owns the renderer, the product,
 * the UI and the XR session. `main.ts` is just a bootstrap; a host app calls these methods.
 *
 * The model can be swapped at any time via `loadModel()`; the previous one is disposed
 * first, so nothing accumulates across loads.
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
  private readonly chrome: 'full' | 'ar';
  private readonly onARStateChange: ((active: boolean) => void) | undefined;

  private model: THREE.Object3D | null = null;
  private materialSet: PbrMaterialSet | null = null;
  private authoredMaterials: THREE.Material[] = [];
  private ownedTextures: THREE.Texture[] = [];

  private spec: ProductSpec | null = null;
  private specPanel: SpecPanel | null = null;
  private hud: Hud | null = null;
  private variants: readonly Variant[] = [];

  private ar: ARSession | null = null;
  private arChecked = false;
  private arHudAction: (() => void) | null = null;
  private reticle: THREE.Mesh | null = null;

  private modelHeight = 1;
  private nativeRadius = 1;
  private realHeightM: number | null = null;
  private arScale = 1;
  private textureCap = 2048;
  private arFrameScale = 1;
  private arFrameRate: number | undefined;
  private quality: QualityVote;

  private wired = false;
  private disposed = false;
  private starting = false;

  private constructor(
    canvas: HTMLCanvasElement,
    host: HTMLElement,
    renderer: WebGPURenderer,
    backend: BackendName,
    options: ViewerOptions,
  ) {
    this.canvas = canvas;
    this.host = host;
    this.renderer = renderer;
    this.backend = backend;
    this.chrome = options.chrome ?? 'full';
    this.onARStateChange = options.onARStateChange;

    this.scene.background = this.background;
    this.scene.add(this.product);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;

    const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    this.quality = { level: initialQuality(backend, deviceMemory), streak: 0 };
    this.applyQuality();

    // The phone gets a clean screen; `?stats` is the escape hatch for measuring it.
    const wantsStats = this.chrome === 'full' || new URLSearchParams(location.search).has('stats');
    this.stats = createStats(host, wantsStats);
  }

  static async create(options: ViewerOptions): Promise<XRViewer> {
    const host = options.host ?? document.body;
    const { renderer, backend } = await createRenderer(options.canvas, {
      forceWebGL: options.forceWebGL,
    });
    renderer.xr.enabled = true;

    const viewer = new XRViewer(options.canvas, host, renderer, backend, options);
    viewer.start();
    return viewer;
  }

  /** The model's own height in metres, i.e. what "1:1" means. */
  get nativeHeight(): number {
    return this.modelHeight;
  }

  /** Load a product, replacing any model already loaded. */
  async loadModel(manifest: ProductManifest, options: LoadOptions = {}): Promise<LoadResult> {
    if (manifest.variants.length === 0) throw new Error('A product needs at least one variant');

    // Fetch first: a failed download must leave the current model on screen, not a blank scene.
    const gltf = await this.loadGltf(manifest.modelUrl, options.onProgress);
    if (this.disposed) {
      disposeObject(gltf.scene);
      return { triangles: 0, cappedTextures: 0, warnings: [] };
    }

    if (this.ar?.active) await this.ar.end();
    this.clearProduct();

    const model = gltf.scene;
    const groups = groupOpaqueMeshesByMaterial(model);

    // One custom material per authored material, all sharing the same BRDF uniforms.
    this.materialSet = createPbrMaterials(
      manifest.variants[0]!,
      groups.map((group) => mapsFrom(group.material)),
    );
    groups.forEach((group, index) => {
      const material = this.materialSet!.materials[index]!;
      for (const mesh of group.meshes) mesh.material = material;
    });

    this.model = model;
    this.authoredMaterials = groups.map((group) => group.material);
    this.ownedTextures = groups.flatMap((group) => texturesOf(group.material));

    this.spec = manifest.spec ?? null;
    this.variants = manifest.variants;
    this.product.add(model);

    // Centre the model on its own bounding box, in model space.
    const box = localBounds(model);
    const center = box.getCenter(new THREE.Vector3());
    this.nativeRadius = Math.max(box.getBoundingSphere(new THREE.Sphere()).radius, 1e-4);
    this.modelHeight = Math.max(box.max.y - box.min.y, 1e-4);
    model.position.sub(center);

    this.realHeightM = options.realHeightM ?? null;
    this.updateArScale();

    frameSphere(this.camera, new THREE.Vector3(), this.nativeRadius);
    this.controls.target.set(0, 0, 0);
    this.controls.enabled = true;
    this.controls.update();

    this.buildUi(manifest);
    this.wireInput();
    await this.detectAR();

    // A load stalls frames for seconds; start the quality streak clean.
    this.quality = { level: this.quality.level, streak: 0 };

    return this.applyBudgets(options.bytes ?? 0);
  }

  setVariant(id: string): void {
    const variant = this.variants.find((candidate) => candidate.id === id);
    if (!variant) throw new Error(`Unknown variant "${id}"`);
    if (!this.materialSet) throw new Error('Call loadModel() before setVariant()');

    this.materialSet.apply(variant);
    this.hud?.setVariant(variant.id);
    this.specPanel?.setVariant(variant.label);
  }

  /** Real-world height in metres; `null` falls back to the spec, then to 1:1. */
  setRealHeight(metres: number | null): void {
    this.realHeightM = metres !== null && Number.isFinite(metres) && metres > 0 ? metres : null;
    this.updateArScale();
  }

  /** Texture edge budget for the next load; already-uploaded textures are untouched. */
  setTextureCap(edge: number): void {
    this.textureCap = Math.max(256, Math.floor(edge));
  }

  /** Current quality tier, which drops automatically when frames get slow. */
  get qualityLevel(): string {
    return this.quality.level;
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
    // A double tap must not open a second session: XRSystem throws
    // "There is already an active Immersive XRSession" and the UI would show it as a failure.
    if (this.starting || this.ar.active) return;

    this.starting = true;
    this.scene.background = null;
    this.controls.enabled = false;
    this.product.scale.setScalar(this.arScale);
    this.hud?.setARActive(true);

    // Must be set before the session binds its framebuffer.
    this.renderer.xr.setFramebufferScaleFactor(this.arFrameScale);

    try {
      await this.ar.start();
      this.onARStateChange?.(true);
    } catch (error) {
      this.resetAfterAR();
      throw error;
    } finally {
      this.starting = false;
    }
  }

  async endAR(): Promise<void> {
    await this.ar?.end();
  }

  /** Puts the reticle back so the product can be placed somewhere else. */
  reposition(): void {
    this.ar?.resumePlacement();
  }

  dispose(): void {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    window.removeEventListener('resize', this.onResize);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.clearProduct();
    if (this.reticle) {
      this.scene.remove(this.reticle);
      this.reticle.geometry.dispose();
      (this.reticle.material as THREE.Material).dispose();
      this.reticle = null;
    }
    this.controls.dispose();
    this.stats.dispose();
    this.hud?.dispose();
    this.specPanel?.dispose();
    this.renderer.dispose();
  }

  private loadGltf(url: string, onProgress?: (fraction: number) => void): Promise<GLTF> {
    return new Promise((resolve, reject) => {
      createGltfLoader(this.renderer).load(
        url,
        resolve,
        onProgress
          ? (event: ProgressEvent) => {
              if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total);
            }
          : undefined,
        (error) => reject(error instanceof Error ? error : new Error(String(error))),
      );
    });
  }

  private applyBudgets(bytes: number): LoadResult {
    let originalEdge = 0;
    let cappedTextures = 0;

    for (const texture of this.ownedTextures) {
      const image = texture.image as { width?: number; height?: number } | null | undefined;
      originalEdge = Math.max(originalEdge, image?.width ?? 0, image?.height ?? 0);
      if (capTexture(texture, this.textureCap)) cappedTextures++;
    }

    const triangles = countTriangles(this.model);
    const report = checkBudget({ bytes, triangles, maxTextureEdge: originalEdge });

    return { triangles, cappedTextures, warnings: report.issues };
  }

  private updateArScale(): void {    const target = this.realHeightM ?? this.spec?.heightM ?? null;
    this.arScale = target === null ? 1 : target / this.modelHeight;
    if (this.ar?.active) this.product.scale.setScalar(this.arScale);
    this.rebuildReticle();
  }

  private rebuildReticle(): void {
    if (this.reticle) {
      this.scene.remove(this.reticle);
      this.reticle.geometry.dispose();
      (this.reticle.material as THREE.Material).dispose();
    }

    // Sized in real-world metres so it matches the placed product, not the raw asset.
    const radius = Math.max(this.nativeRadius * this.arScale, 1e-4);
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
    this.hud?.dispose();
    this.specPanel?.dispose();
    this.hud = null;
    this.specPanel = null;

    // AR chrome: the phone shows only its Enter AR card, drawn by the host.
    if (this.chrome === 'ar') return;

    this.specPanel = manifest.spec ? createSpecPanel(this.host, manifest.spec) : null;
    this.specPanel?.setVariant(manifest.variants[0]!.label);

    this.hud = createHud(this.host, manifest.variants, {
      onVariant: (variant) => this.setVariant(variant.id),
      onToggleSpecs: this.specPanel ? () => this.toggleSpecs() : null,
      onReposition: () => this.reposition(),
    });
    this.hud.setBackend(this.backend);
    this.hud.setARAction(this.arHudAction);
  }

  private async detectAR(): Promise<void> {
    if (this.arChecked) return;
    this.arChecked = true;

    const supported = await isARSupported();
    if (!supported || this.disposed) return;

    this.ar = new ARSession({
      renderer: this.renderer,
      reticle: () => this.reticle,
      targetFrameRate: () => this.arFrameRate,
      onPlace: (position, quaternion) => {
        this.product.scale.setScalar(this.arScale);
        this.product.position.copy(position);
        // Float above the detected surface: half the model height to centre it, then the gap.
        this.product.position.y += (this.modelHeight * this.arScale) / 2 + PLACEMENT_HEIGHT_M;
        this.product.quaternion.copy(quaternion);
        if (this.reticle) this.reticle.visible = false;
        this.specPanel?.show();
      },
      onEnd: () => this.resetAfterAR(),
    });

    this.arHudAction = () => {
      if (this.ar?.active) void this.endAR();
      else void this.startAR().catch((error: unknown) => console.error('Failed to start AR', error));
    };
    this.hud?.setARAction(this.arHudAction);
  }

  private resetAfterAR(): void {
    this.scene.background = this.background;
    this.product.position.set(0, 0, 0);
    this.product.quaternion.identity();
    this.product.scale.setScalar(1);
    if (this.reticle) this.reticle.visible = false;
    this.controls.enabled = true;
    this.hud?.setARActive(false);
    this.onARStateChange?.(false);
  }

  private clearProduct(): void {
    if (this.model) {
      this.product.remove(this.model);
      disposeObject(this.model);
      this.model = null;
    }
    for (const texture of this.ownedTextures) texture.dispose();
    this.ownedTextures = [];
    for (const material of this.authoredMaterials) material.dispose();
    this.authoredMaterials = [];
    for (const material of this.materialSet?.materials ?? []) material.dispose();
    this.materialSet = null;
  }

  private wireInput(): void {
    if (this.wired) return;
    this.wired = true;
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
      const frameMs = this.stats.update({
        drawCalls: info.drawCalls ?? info.calls ?? 0,
        triangles: info.triangles,
      });

      // The XR compositor owns its own frame pacing, so quality only drifts in the flat viewer.
      if (!this.ar?.active) this.tickQuality(frameMs);
    });
  }

  private tickQuality(frameMs: number): void {
    const vote = voteQuality(this.quality, frameMs);
    if (vote.level === this.quality.level) {
      this.quality = vote;
      return;
    }

    this.quality = vote;
    this.applyQuality();
    console.info(
      `quality -> ${vote.level} (${frameMs.toFixed(1)} ms/frame, ${this.backend})`,
    );
  }

  private applyQuality(): void {
    const settings = settingsFor(this.quality.level, window.devicePixelRatio);
    this.renderer.setPixelRatio(settings.pixelRatio);
    this.textureCap = settings.textureEdge;
    this.arFrameScale = settings.arFrameScale;
    this.arFrameRate = settings.arFrameRate;
    this.onResize();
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
    if (this.ar?.active || !this.specPanel) return;

    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointer, this.camera);
    if (this.raycaster.intersectObject(this.product, true).length > 0) this.specPanel.show();
  };
}
