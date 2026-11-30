import { createBeadMolds } from './pelvic-bead-mold.ts';
import { createClearMolds, createRedRibbedMolds, createSilverMolds, createStraightMolds } from './pelvic-extended-molds.ts';
import { createGradientMolds } from './pelvic-gradient-mold.ts';
import type { Mold, MoldSize } from './pelvic-mold.ts';
import { createTexturedMolds } from './pelvic-textured-mold.ts';

export const moldFamilies = {
  original: '红黑纹理款', textured: '黑色凸点款', beads: '橙色拉珠款', gradient: '蓝粉渐变款',
  silver: '银灰长杆款', clear: '透明锚形款', straight: '一米直杆款', red: '红色纹理款',
} as const;

export type MoldFamily = keyof typeof moldFamilies;
export type MoldSelection = { family: MoldFamily; size: MoldSize };
export const DEFAULT_MOLD_SELECTION: MoldSelection = { family: 'original', size: 'M' };
type Family = Map<MoldSize, Mold>;
export type MoldCatalog = Record<MoldFamily, () => Family>;

function loadOnce(create: () => Family) {
  let models: Family | undefined;
  return () => models ??= create();
}

export function createMoldCatalog(original: Family): MoldCatalog {
  return {
    original: () => original,
    textured: loadOnce(createTexturedMolds),
    beads: loadOnce(createBeadMolds),
    gradient: loadOnce(createGradientMolds),
    silver: loadOnce(createSilverMolds),
    clear: loadOnce(createClearMolds),
    straight: loadOnce(createStraightMolds),
    red: loadOnce(createRedRibbedMolds),
  };
}
