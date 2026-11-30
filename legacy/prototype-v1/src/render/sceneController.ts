import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { AnalRenderState, ModuleId, UterineRenderState } from "../domain/types";
import { logger } from "../lib/logger";

export type SceneStatus =
  | { kind: "idle" }
  | { kind: "loading"; moduleId: ModuleId }
  | { kind: "ready"; moduleId: ModuleId }
  | { kind: "error"; message: string };

interface AnimatedObjects {
  wall?: THREE.Mesh;
  sphincter?: THREE.Mesh;
  cervix?: THREE.Mesh;
  uterus?: THREE.Mesh;
  proxy?: THREE.Object3D;
}

const MODEL_FILE: Record<ModuleId, string> = {
  anal: "anal.glb",
  uterine: "uterus.glb",
};

const CAMERA_POSITION: Record<ModuleId, THREE.Vector3> = {
  anal: new THREE.Vector3(2.4, 1.05, 2.75),
  uterine: new THREE.Vector3(2.5, 0.45, 2.9),
};

const CAMERA_TARGET: Record<ModuleId, THREE.Vector3> = {
  anal: new THREE.Vector3(0, 0.9, 0),
  uterine: new THREE.Vector3(0, 0.15, 0),
};

export class AnatomySceneController {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
  private readonly renderer: THREE.WebGLRenderer;
  private readonly controls: OrbitControls;
  private readonly modelRoot = new THREE.Group();
  private readonly loader = new GLTFLoader();
  private readonly clock = new THREE.Clock();
  private readonly objects: AnimatedObjects = {};
  private frameId = 0;
  private disposed = false;
  private currentModule: ModuleId | null = null;
  private resizeObserver?: ResizeObserver;

  constructor(
    private readonly container: HTMLElement,
    private readonly onStatus: (status: SceneStatus) => void,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(0x010102, 0);
    this.container.appendChild(this.renderer.domElement);

    this.scene.add(this.modelRoot);
    this.scene.add(new THREE.HemisphereLight(0xdfe4ff, 0x11131c, 2.1));
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(2.5, 3.5, 4);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x5e6ad2, 1.2);
    rim.position.set(-3, 1, -2);
    this.scene.add(rim);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 1.4;
    this.controls.maxDistance = 7;
    this.controls.target.copy(CAMERA_TARGET.anal);
    this.camera.position.copy(CAMERA_POSITION.anal);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
    this.resize();
  }

  async load(moduleId: ModuleId): Promise<void> {
    if (this.disposed) return;
    this.currentModule = moduleId;
    this.onStatus({ kind: "loading", moduleId });
    this.clearObjects();

    try {
      const url = `/models/${MODEL_FILE[moduleId]}?v=20261125`;
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error(`Model request failed: ${response.status} ${response.url}`);
      const buffer = await response.arrayBuffer();
      const magic = new TextDecoder().decode(new Uint8Array(buffer, 0, 4));
      if (magic !== "glTF") {
        throw new Error(
          `Expected GLB, received ${response.headers.get("content-type") ?? "unknown type"}`,
        );
      }
      const gltf = await new Promise<GLTF>((resolve, reject) =>
        this.loader.parse(buffer, "", resolve, reject),
      );
      if (this.disposed || this.currentModule !== moduleId) return;

      gltf.scene.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          this.registerMesh(child);
        } else if (child.name === "ObjectProxy") {
          this.objects.proxy = child;
        }
      });

      this.modelRoot.add(gltf.scene);
      this.resetCamera();
      this.onStatus({ kind: "ready", moduleId });
      logger.info("scene", "model loaded", { moduleId, objects: Object.keys(this.objects) });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const detail = error instanceof Error && error.stack ? error.stack : message;
      this.onStatus({ kind: "error", message });
      logger.error("scene", "model load failed", { moduleId, message, detail });
    }
  }

  start(onFrame: (dt: number) => void): void {
    if (this.frameId) return;
    this.clock.start();
    const loop = () => {
      if (this.disposed) return;
      const dt = this.clock.getDelta();
      onFrame(dt);
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
      this.frameId = requestAnimationFrame(loop);
    };
    this.frameId = requestAnimationFrame(loop);
  }

  updateAnal(state: AnalRenderState): void {
    const proxy = this.objects.proxy;
    if (proxy) {
      proxy.position.set(state.lateralOffset * 0.45, 0.12 + state.insertion * 1.55, 0);
      const diameterScale = 0.75 + state.dilation * 1.25;
      proxy.scale.set(diameterScale, 0.85 + state.dilation * 0.35, diameterScale);
      proxy.rotation.z = state.lateralOffset * 0.35;
    }
    this.setMorph(this.objects.wall, "Dilation", state.dilation);
    this.setMorph(this.objects.sphincter, "SphincterDilation", state.dilation * 0.9);
    this.applyStress(this.objects.wall, state.stress);
    this.modelRoot.position.y = state.rectalShift * 0.18;
  }

  updateUterine(state: UterineRenderState): void {
    const proxy = this.objects.proxy;
    if (proxy) {
      proxy.position.set(state.wallDisplacement * 0.55, -0.62 + state.progress * 1.45, 0);
      const diameterScale = 0.7 + state.cervicalDilation * 0.9 + state.cavityExpansion * 0.4;
      proxy.scale.set(diameterScale, 0.8 + state.progress * 0.3, diameterScale);
      proxy.rotation.z = state.tilt * 0.45;
    }
    this.setMorph(this.objects.cervix, "CervicalDilation", state.cervicalDilation);
    this.setMorph(this.objects.uterus, "CavityExpansion", state.cavityExpansion);
    this.setMorph(this.objects.uterus, "WallShift", state.wallDisplacement);
    this.applyStress(this.objects.uterus, state.stress);
  }

  resetCamera(): void {
    const moduleId = this.currentModule ?? "anal";
    this.camera.position.copy(CAMERA_POSITION[moduleId]);
    this.controls.target.copy(CAMERA_TARGET[moduleId]);
    this.controls.update();
  }

  resetModelTransform(): void {
    this.modelRoot.position.set(0, 0, 0);
  }

  dispose(): void {
    this.disposed = true;
    if (this.frameId) cancelAnimationFrame(this.frameId);
    this.resizeObserver?.disconnect();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private registerMesh(mesh: THREE.Mesh): void {
    const material = mesh.material;
    if (material instanceof THREE.MeshStandardMaterial) {
      mesh.material = material.clone();
    }
    const name = mesh.name || mesh.parent?.name || "";
    switch (name) {
      case "AnalWall":
        this.objects.wall = mesh;
        break;
      case "SphincterRing":
        this.objects.sphincter = mesh;
        break;
      case "CervicalCanal":
        this.objects.cervix = mesh;
        break;
      case "UterineWall":
        this.objects.uterus = mesh;
        break;
      default:
        break;
    }
  }

  private setMorph(mesh: THREE.Mesh | undefined, name: string, value: number): void {
    if (!mesh?.morphTargetInfluences || !mesh.morphTargetDictionary) return;
    const index = mesh.morphTargetDictionary[name];
    if (index === undefined) return;
    mesh.morphTargetInfluences[index] = THREE.MathUtils.clamp(value, 0, 1);
  }

  private applyStress(mesh: THREE.Mesh | undefined, stress: number): void {
    if (!(mesh?.material instanceof THREE.MeshStandardMaterial)) return;
    mesh.material.emissive = new THREE.Color(0x5e6ad2);
    mesh.material.emissiveIntensity = 0.04 + stress * 0.3;
  }

  private clearObjects(): void {
    for (const key of Object.keys(this.objects) as (keyof AnimatedObjects)[]) {
      delete this.objects[key];
    }
    this.modelRoot.clear();
    this.resetModelTransform();
  }

  private resize(): void {
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }
}
