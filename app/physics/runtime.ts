import * as T from "three";
import type { Atlas, Part } from "../anatomy";
import { assessAnalRisk } from "../risk/anal";
import { assessUterineRisk as assessUterus } from "../risk/uterine";
import { AnatomyPhysicsWorld } from "./anatomy-world";
import { SoftBody } from "./soft-body";
import type { LabModule, PhysicsFrame, PhysicsLabState } from "./types";

const ANAL_PARTS = new Set([
  "Rectum",
  "Sigmoid colon",
  "External anal sphincter",
  "Prostate",
  "Urinary bladder",
]);

const UTERINE_PARTS = new Set([
  "Vagina",
  "Cervicovaginal junction",
  "Body of uterus",
  "Fundus of uterus",
  "Posterior wall of uterus",
  "Anterior wall of uterus",
  "Cervix",
  "Rectum",
  "Sigmoid colon",
  "Fundus of urinary bladder dome",
  "Fundus of urinary bladder base",
  "Trigone of urinary bladder",
]);

export const ANAL_KEY_PARTS = new Set([
  ...ANAL_PARTS,
  "Right hip bone",
  "Left hip bone",
  "Sacrum",
  "Superior rectal artery",
  "Superior rectal vein",
  "Sigmoid artery",
  "Sigmoid vein",
  "Left internal pudendal vein",
  "Right internal pudendal vein",
]);

export const UTERINE_KEY_PARTS = new Set([
  ...UTERINE_PARTS,
  "Left ovary",
  "Right ovary",
  "Ampulla of uterine tube (right)",
  "Ampulla of uterine tube (left)",
  "Isthmus of fallopian tube (right)",
  "Isthmus of fallopian tube (left)",
  "Fimbriae of uterine tube (right)",
  "Fimbriae of uterine tube (left)",
  "Right uterine vein",
  "Left uterine vein",
  "Sigmoid artery a",
  "Sigmoid artery b",
  "Sigmoid artery c",
  "Sigmoid vein a",
  "Sigmoid vein b",
  "Sigmoid vein c",
  "Sacrum",
  "Ilium compact bone (right)",
  "Ilium compact bone (left)",
  "Ilium spongy bone (right)",
  "Ilium spongy bone (left)",
  "Pubis compact bone (right)",
  "Pubis compact bone (left)",
  "Ischium compact bone (right)",
  "Ischium compact bone (left)",
]);

export function keyPartsFor(module: LabModule): Set<string> {
  return module === "anal" ? ANAL_KEY_PARTS : UTERINE_KEY_PARTS;
}

export function isDynamicPart(name: string): boolean {
  return ANAL_PARTS.has(name) || UTERINE_PARTS.has(name);
}

export class PhysicsRuntime {
  private readonly world = new AnatomyPhysicsWorld();
  private readonly bodies = new Map<string, SoftBody>();
  private readonly meshes: Map<string, T.Mesh>;
  private readonly proxy: T.Mesh;
  private time = 0;
  private lastReset = -1;
  private lastModule: LabModule | null = null;
  private initialized = false;

  constructor(
    private readonly scene: T.Scene,
    private readonly atlas: Atlas,
    meshes: Map<string, T.Mesh>,
  ) {
    this.meshes = meshes;
    this.proxy = new T.Mesh(
      new T.CapsuleGeometry(0.01, 0.08, 8, 16),
      new T.MeshStandardMaterial({
        color: 0x5e6ad2,
        metalness: 0.35,
        roughness: 0.3,
        emissive: 0x5e6ad2,
        emissiveIntensity: 0.18,
      }),
    );
    this.proxy.visible = false;
    this.proxy.renderOrder = 5;
    this.scene.add(this.proxy);
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    await this.world.init();
    for (const part of this.atlas.parts) {
      if (!isDynamicPart(part.name)) continue;
      const mesh = this.meshes.get(part.id);
      if (!mesh) continue;
      this.bodies.set(part.id, new SoftBody(mesh.geometry, 5));
      this.world.addStaticBounds(
        new T.Box3(
          new T.Vector3().fromArray(part.bounds[0]),
          new T.Vector3().fromArray(part.bounds[1]),
        ),
      );
    }
    this.world.createProxy(0.01, 0.045);
    this.initialized = true;
  }

  update(dt: number, state: PhysicsLabState): PhysicsFrame {
    if (!state.active) {
      this.proxy.visible = false;
      return { progress: 0, phase: "idle", stress: 0, contacts: 0 };
    }

    if (state.reset !== this.lastReset || state.module !== this.lastModule) {
      this.resetRuntime();
      this.lastReset = state.reset;
      this.lastModule = state.module;
    }

    if (state.playing) this.time += Math.min(Math.max(dt, 0), 0.05) * state.speed;
    const cycle = (this.time % 1 + 1) % 1;
    const timeline = cycleTimeline(cycle);
    const targetProgress =
      state.module === "anal"
        ? timeline.progress * (state.anal.depthCm / 16)
        : timeline.progress * state.uterine.progress;
    const path = this.pathFor(state.module);
    const position = path.start.clone().lerp(path.end, targetProgress);
    const diameterMm = state.module === "anal" ? state.anal.diameterMm : state.uterine.diameterMm;
    const radius = diameterMm / 2000;
    const angle = state.module === "uterine" ? T.MathUtils.degToRad(state.uterine.angleDeg) : 0;
    const rotation = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, 1), angle * targetProgress);

    this.proxy.visible = true;
    this.proxy.position.copy(position);
    this.proxy.quaternion.copy(rotation);
    this.proxy.scale.set(radius / 0.01, 1, radius / 0.01);
    this.world.setProxy(position, rotation, radius, 0.045);
    const contacts = this.world.step(dt);

    const capsule = {
      start: position.clone().add(new T.Vector3(0, -0.045, 0).applyQuaternion(rotation)),
      end: position.clone().add(new T.Vector3(0, 0.045, 0).applyQuaternion(rotation)),
      radius,
    };

    let pbdContacts = 0;
    for (const [id, body] of this.bodies) {
      const part = this.atlas.parts.find((item) => item.id === id);
      if (!part || !this.partBelongsToModule(part, state.module)) continue;
      pbdContacts += body.step(dt, [capsule], this.time);
      const mesh = this.meshes.get(id);
      if (mesh instanceof T.Mesh && mesh.material instanceof T.MeshStandardMaterial) {
        mesh.material.emissive = new T.Color(0x5e6ad2);
        mesh.material.emissiveIntensity = 0.02 + Math.min(0.28, contacts.length * 0.012);
      }
    }

    const risk =
      state.module === "anal" ? assessAnalRisk(state.anal).score : assessUterus(state.uterine).score;
    const contactStress = Math.min(
      1,
      contacts.reduce((sum, contact) => sum + contact.depth, 0) * 45 + pbdContacts * 0.004,
    );
    const stress = Math.min(1, risk * 0.7 + contactStress * 0.3);

    return {
      progress: targetProgress,
      phase: timeline.phase,
      stress,
      contacts: contacts.length + Math.round(pbdContacts / 4),
    };
  }

  resetRuntime(): void {
    this.time = 0;
    for (const body of this.bodies.values()) body.reset();
  }

  dispose(): void {
    this.world.dispose();
    this.proxy.geometry.dispose();
    if (this.proxy.material instanceof T.Material) this.proxy.material.dispose();
    this.scene.remove(this.proxy);
  }

  private pathFor(module: LabModule): { start: T.Vector3; end: T.Vector3 } {
    const names = module === "anal" ? ["Rectum"] : ["Vagina", "Cervix", "Body of uterus"];
    const parts = names
      .map((name) => this.atlas.parts.find((part) => part.name === name))
      .filter((part): part is Part => !!part);
    if (parts.length === 0) {
      return { start: new T.Vector3(0, 0.7, -0.07), end: new T.Vector3(0, 0.9, -0.07) };
    }
    const first = new T.Box3(
      new T.Vector3().fromArray(parts[0].bounds[0]),
      new T.Vector3().fromArray(parts[0].bounds[1]),
    );
    const last = new T.Box3(
      new T.Vector3().fromArray(parts[parts.length - 1].bounds[0]),
      new T.Vector3().fromArray(parts[parts.length - 1].bounds[1]),
    );
    const start = first.getCenter(new T.Vector3());
    const end = last.getCenter(new T.Vector3());
    start.y = first.min.y - 0.12;
    start.z = (first.min.z + first.max.z) / 2;
    end.x = (last.min.x + last.max.x) / 2;
    end.z = (last.min.z + last.max.z) / 2;
    return { start, end };
  }

  private partBelongsToModule(part: Part, module: LabModule): boolean {
    return module === "anal" ? ANAL_PARTS.has(part.name) : UTERINE_PARTS.has(part.name);
  }
}

function cycleTimeline(cycle: number): { progress: number; phase: PhysicsFrame["phase"] } {
  if (cycle < 0.4) return { progress: smoothstep(cycle / 0.4), phase: "enter" };
  if (cycle < 0.58) return { progress: 1, phase: "hold" };
  return { progress: 1 - smoothstep((cycle - 0.58) / 0.42), phase: "exit" };
}

function smoothstep(value: number): number {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}
