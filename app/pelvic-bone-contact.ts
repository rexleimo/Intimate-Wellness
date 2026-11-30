import type { PelvicElasticSystem } from './pelvic-elastic-system.ts';
import type { PelvicBoneQuery } from './pelvic-bone-query.ts';
import type { PelvicWallContactSample } from './pelvic-wall-contact.ts';
import type { V3 } from './contact-types.ts';

type Constraint = { nodes: number[]; gradients: V3[]; gap: number; lambda: number; relaxation: number; maximumCorrection: number; commit: (lambda: number) => void };
type Group = { source: number; samples: number[]; padding: number };
type WallSample = Pick<PelvicWallContactSample, 'broadphaseSource' | 'thicknessBound' | 'broadphasePoint' | 'point' | 'projectGradient' | 'tissueNodes' | 'gradients'>;

/** Sampled wall/bone contact; fixed bone absorbs the opposite force and bending moment. */
export class PelvicBoneContact {
  lambda: Float64Array;
  private readonly groups: Group[];
  constructor(private readonly geometry: PelvicBoneQuery, private readonly samples: WallSample[]) {
    this.lambda = new Float64Array(geometry.bones.length * samples.length);
    const grouped = new Map<number, Group>();
    samples.forEach((sample, index) => {
      const source = sample.broadphaseSource ?? index, group = grouped.get(source) ?? { source, samples: [], padding: 0 };
      group.samples.push(index); group.padding = Math.max(group.padding, 0.002 + sample.thicknessBound + 1e-12);
      grouped.set(source, group);
    });
    this.groups = [...grouped.values()];
  }

  /** Cheap per-frame gate: does any displayed sample currently share a bone halo? */
  near(system: PelvicElasticSystem) {
    const broadphase: V3 = [0, 0, 0];
    for (const group of this.groups) {
      if (group.samples.some(index => this.geometry.bones.some((_bone, boneIndex) => this.lambda[boneIndex * this.samples.length + index] !== 0))) return true;
      if (this.geometry.near(this.samples[group.source].broadphasePoint(system.positions, broadphase), group.padding)) return true;
    }
    return false;
  }

  get active() {
    for (let index = 0; index < this.lambda.length; index++) if (this.lambda[index] !== 0) return true;
    return false;
  }

  /** Readout over all samples; a broadphase miss is not an infinite physical separation. */
  minimumClearance(system: PelvicElasticSystem) {
    let minimum = Infinity;
    for (const sample of this.samples) {
      const point = sample.point(system.positions), padding = Math.max(0, minimum);
      if (!this.geometry.near(point, padding)) continue;
      for (const hit of this.geometry.query(point, padding)) minimum = Math.min(minimum, hit.gap);
    }
    return minimum;
  }

  query(system: PelvicElasticSystem, project?: (constraint: Constraint) => number, collectOnly = false) {
    const reactions = this.geometry.bones.map(bone => ({ bone: bone.id, multiplier: [0, 0, 0] as V3 }));
    const broadphase: V3 = [0, 0, 0];
    let residual = 0, worst = -1, clearance = Infinity;
    for (const group of this.groups) {
      const representative = this.samples[group.source];
      const loaded = group.samples.some(sampleIndex => this.geometry.bones.some((_bone, boneIndex) => this.lambda[boneIndex * this.samples.length + sampleIndex] !== 0));
      if (!loaded && !this.geometry.near(representative.broadphasePoint(system.positions, broadphase), group.padding)) continue;
      for (const sampleIndex of group.samples) {
        const sample = this.samples[sampleIndex], point = sample.point(system.positions);
        for (let boneIndex = 0; boneIndex < this.geometry.bones.length; boneIndex++) {
          const index = boneIndex * this.samples.length + sampleIndex, bone = this.geometry.bones[boneIndex];
          const padding = this.lambda[index] > 0 ? Infinity : group.padding;
          const hit = this.geometry.query(point, padding, bone.id)[0];
          if (!hit) { if (project && !collectOnly) this.lambda[index] = 0; continue; }
          if (hit.gap < clearance) clearance = hit.gap;
          if (project) {
            if (hit.gap >= (collectOnly ? 0.002 : 0) && this.lambda[index] === 0) continue;
            sample.projectGradient(hit.normal, true);
            const next = project({ nodes: sample.tissueNodes, gradients: sample.gradients.slice(0, sample.tissueNodes.length), gap: hit.gap,
               lambda: this.lambda[index], relaxation: 0.65, maximumCorrection: 0.0005, commit: value => this.lambda[index] = value });
            if (!collectOnly) this.lambda[index] = next;
          } else {
            if (-hit.gap > residual) { residual = -hit.gap; worst = index; }
            for (let axis = 0; axis < 3; axis++) reactions[boneIndex].multiplier[axis] -= hit.normal[axis] * this.lambda[index];
          }
        }
      }
    }
    return { residual, worst, reactions, clearance };
  }
}
