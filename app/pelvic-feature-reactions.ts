/** Contact reactions retain separate normals at a concave material-profile crease. */
export class PelvicFeatureReactions {
  readonly totals: Float64Array;
  private readonly entries = new Map<number, Map<number, number>>();
  constructor(count: number) { this.totals = new Float64Array(count); }
  get(sample: number, feature: number) { return this.entries.get(sample)?.get(feature) ?? 0; }
  set(sample: number, feature: number, value: number) {
    const entries = this.entries.get(sample) ?? new Map<number, number>();
    if (value > 0) entries.set(feature, value); else entries.delete(feature);
    if (entries.size) this.entries.set(sample, entries); else this.entries.delete(sample);
    this.totals[sample] = [...entries.values()].reduce((sum, reaction) => sum + reaction, 0);
  }
  retain(sample: number, features: number[]) {
    for (const feature of this.entries.get(sample)?.keys() ?? []) if (!features.includes(feature)) this.set(sample, feature, 0);
  }
  scale(factor: number) {
    for (const [sample, entries] of this.entries) {
      for (const [feature, value] of entries) entries.set(feature, value * factor);
      this.totals[sample] *= factor;
    }
  }
  snapshot(): [number, number, number][] {
    return [...this.entries].flatMap(([sample, entries]) => [...entries].map(([feature, value]) => [sample, feature, value] as [number, number, number]));
  }
  restore(state: [number, number, number][]) {
    this.entries.clear(); this.totals.fill(0);
    for (const [sample, feature, value] of state) this.set(sample, feature, value);
  }
}
