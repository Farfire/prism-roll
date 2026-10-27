import type { LevelDef } from '../level/types';
import { dawnAtelier } from './l1-dawn-atelier';
import { goldenCauseway } from './l2-golden-causeway';
import { redCanyon } from './l3-red-canyon';
import { floatingGardens } from './l4-floating-gardens';
import { clockworkCathedral } from './l5-clockwork-cathedral';

/** All levels in play order. */
export const LEVELS: LevelDef[] = [dawnAtelier, goldenCauseway, redCanyon, floatingGardens, clockworkCathedral];

export function levelById(id: string): LevelDef | undefined {
  return LEVELS.find((l) => l.id === id);
}
