import * as THREE from 'three';
import type { WebGPURenderer } from 'three/webgpu';

export interface ARSessionOptions {
  renderer: WebGPURenderer;
  /** Resolved every frame: the reticle is rebuilt whenever a new model is loaded. */
  reticle: () => THREE.Object3D | null;
  onPlace: (position: THREE.Vector3, quaternion: THREE.Quaternion) => void;
  onEnd: () => void;
  /** Preferred XR frame rate; read at session start, closest supported rate is requested. */
  targetFrameRate?: () => number | undefined;
}

/**
 * Owns the raw WebXR session: reference spaces, hit-test, select, teardown.
 * three's XRManager only handles the layer and the per-eye cameras.
 */
export class ARSession {
  private readonly options: ARSessionOptions;
  private session: XRSession | null = null;
  private hitTestSource: XRHitTestSource | null = null;
  private pose: XRPose | null = null;
  private placed = false;

  constructor(options: ARSessionOptions) {
    this.options = options;
  }

  get active(): boolean {
    return this.session !== null;
  }

  async start(): Promise<void> {
    const xr = navigator.xr;
    if (!xr) throw new Error('WebXR is not available');

    const optionalFeatures = ['dom-overlay', 'anchors', 'local-floor'];
    // three's XRManager refuses a WebGPU backend unless the session granted this feature.
    if (this.options.renderer.backend.isWebGPUBackend === true) optionalFeatures.push('webgpu');

    const session = await xr.requestSession('immersive-ar', {
      requiredFeatures: ['hit-test'],
      optionalFeatures,
      domOverlay: { root: document.body },
    });

    try {
      const requestHitTest = session.requestHitTestSource;
      if (!requestHitTest) throw new Error('hit-test is not supported');

      const viewerSpace = await session.requestReferenceSpace('viewer');
      this.hitTestSource = (await requestHitTest.call(session, { space: viewerSpace })) ?? null;
      if (!this.hitTestSource) throw new Error('hit-test source was not created');

      await this.options.renderer.xr.setSession(session);
    } catch (error) {
      // Never leave a half-started session open: the next request would fail with
      // "There is already an active Immersive XRSession".
      this.hitTestSource?.cancel();
      this.hitTestSource = null;
      await session.end().catch(() => undefined);
      throw error;
    }

    this.session = session;
    this.placed = false;
    this.requestFrameRate(session);

    session.addEventListener('select', this.handleSelect);
    session.addEventListener('end', this.handleEnd);
  }

  /** Puts the reticle back so the product can be placed somewhere else. */
  resumePlacement(): void {
    this.placed = false;
    // Drop the stale pose: otherwise the same tap that pressed "Move" could re-place instantly.
    this.pose = null;
    const reticle = this.options.reticle();
    // Hidden until the next frame finds real geometry, so the ring never shows a stale spot.
    if (reticle) reticle.visible = false;
  }

  update(frame: XRFrame | undefined): void {
    if (!frame || !this.hitTestSource || this.placed) return;
    const reticle = this.options.reticle();
    if (!reticle) return;

    // The reference space three renders with, so the reticle lands in scene coordinates.
    const referenceSpace = this.options.renderer.xr.getReferenceSpace();
    if (!referenceSpace) return;

    const hits = frame.getHitTestResults(this.hitTestSource);
    const hit = hits[0];
    if (!hit) {
      this.pose = null;
      reticle.visible = false;
      return;
    }

    const pose = hit.getPose(referenceSpace);
    if (!pose) return;

    this.pose = pose;
    reticle.visible = true;
    reticle.matrix.fromArray(pose.transform.matrix);
  }

  async end(): Promise<void> {
    await this.session?.end();
  }

  private handleSelect = (): void => {
    const pose = this.pose;
    if (!pose) return;

    const matrix = new THREE.Matrix4().fromArray(pose.transform.matrix);
    const position = new THREE.Vector3().setFromMatrixPosition(matrix);
    const quaternion = new THREE.Quaternion().setFromRotationMatrix(matrix);

    const reticle = this.options.reticle();
    if (reticle) reticle.visible = false;
    this.placed = true;
    this.options.onPlace(position, quaternion);
  };

  private requestFrameRate(session: XRSession): void {
    const preferred = this.options.targetFrameRate?.();
    const supported = session.supportedFrameRates;
    if (!preferred || !supported || supported.length === 0) return;

    // Devices advertise their rates; asking for one they don't list rejects.
    const closest = Array.from(supported).reduce((best, value) =>
      Math.abs(value - preferred) < Math.abs(best - preferred) ? value : best,
    );
    void session.updateTargetFrameRate(closest).catch(() => {
      // Not fatal: the device keeps its default rate.
    });
  }

  private handleEnd = (): void => {
    this.hitTestSource?.cancel();
    this.session = null;
    this.hitTestSource = null;
    this.pose = null;
    this.placed = false;
    const reticle = this.options.reticle();
    if (reticle) reticle.visible = false;
    this.options.onEnd();
  };
}
