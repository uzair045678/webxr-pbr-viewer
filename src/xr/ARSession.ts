import * as THREE from 'three';
import type { WebGPURenderer } from 'three/webgpu';

export interface ARSessionOptions {
  renderer: WebGPURenderer;
  reticle: THREE.Object3D;
  onPlace: (position: THREE.Vector3, quaternion: THREE.Quaternion) => void;
  onEnd: () => void;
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

  constructor(options: ARSessionOptions) {
    this.options = options;
  }

  get active(): boolean {
    return this.session !== null;
  }

  async start(): Promise<void> {
    const xr = navigator.xr;
    if (!xr) throw new Error('WebXR is not available');

    const session = await xr.requestSession('immersive-ar', {
      requiredFeatures: ['hit-test'],
      optionalFeatures: ['dom-overlay', 'anchors', 'local-floor'],
      domOverlay: { root: document.body },
    });

    const requestHitTest = session.requestHitTestSource;
    if (!requestHitTest) throw new Error('hit-test is not supported');

    const viewerSpace = await session.requestReferenceSpace('viewer');
    this.hitTestSource = (await requestHitTest.call(session, { space: viewerSpace })) ?? null;
    if (!this.hitTestSource) throw new Error('hit-test source was not created');
    this.session = session;

    await this.options.renderer.xr.setSession(session);

    session.addEventListener('select', this.handleSelect);
    session.addEventListener('end', this.handleEnd);
  }

  update(frame: XRFrame | undefined): void {
    if (!frame || !this.hitTestSource) return;

    // The reference space three renders with, so the reticle lands in scene coordinates.
    const referenceSpace = this.options.renderer.xr.getReferenceSpace();
    if (!referenceSpace) return;

    const hits = frame.getHitTestResults(this.hitTestSource);
    const hit = hits[0];
    if (!hit) {
      this.pose = null;
      this.options.reticle.visible = false;
      return;
    }

    const pose = hit.getPose(referenceSpace);
    if (!pose) return;

    this.pose = pose;
    this.options.reticle.visible = true;
    this.options.reticle.matrix.fromArray(pose.transform.matrix);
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

    this.options.reticle.visible = false;
    this.options.onPlace(position, quaternion);
  };

  private handleEnd = (): void => {
    this.hitTestSource?.cancel();
    this.session = null;
    this.hitTestSource = null;
    this.pose = null;
    this.options.reticle.visible = false;
    this.options.onEnd();
  };
}
