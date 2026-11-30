import type { Vec } from './pelvic-solver';

export const ORGANS = [
  { id: 'rectum', label: '肛管与直肠', color: '#e37581', ids: ['0524'] },
  { id: 'sigmoid', label: '乙状结肠', color: '#e19a62', ids: ['0525'] },
  { id: 'descending', label: '降结肠', color: '#5fc0ae', ids: ['0521','0526'] },
  { id: 'transverse', label: '横结肠', color: '#68a9e1', ids: ['0518'] },
  { id: 'ascending', label: '升结肠', color: '#a2ca77', ids: ['0517','0519'] },
  { id: 'caecum', label: '盲肠与回盲部', color: '#e4bf65', ids: ['0523'] },
  { id: 'terminal', label: '回肠末端', color: '#b592e3', ids: ['0514'] },
  { id: 'small', label: '小肠其余各段', color: '#ac99ae', ids: ['0512','0513'] },
  { id: 'uterus', label: '子宫与宫颈', color: '#d587bf', ids: ['0435','0436','0441'] },
  { id: 'bone', label: '骶骨与尾骨', color: '#bbcbdc', ids: ['0825','0826'] },
] as const;

export type Organ = typeof ORGANS[number];
export type AbdominalSurface = { columns: number; points: Vec[] };
export type Reference = {
  outline: Vec[];
  abdominalWall?: AbdominalSurface;
  parts: { id: string; name: string; points: Vec[]; faces: Vec[] }[];
  perineum: { landmark: Vec; points: Vec[]; faces: Vec[]; profile: Vec[] };
};
export const partOrgan = (id: string) => ORGANS.find(organ => organ.ids.some(part => `HRAF${part}` === id));
export const segmentColor = (id: string) => partOrgan(`HRAF${id === 'anal' ? '0524' : id}`)?.color;
