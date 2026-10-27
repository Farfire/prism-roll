import type { LevelDef } from '../level/types';
import { dawnAtelier } from './l1-dawn-atelier';
import { goldenCauseway } from './l2-golden-causeway';
import { redCanyon } from './l3-red-canyon';
import { floatingGardens } from './l4-floating-gardens';
import { clockworkCathedral } from './l5-clockwork-cathedral';
import { crystalDepths } from './l6-crystal-depths';
import { rainCity } from './l7-rain-city';
import { starfall } from './l8-starfall';

/** All levels in play order. */
export const LEVELS: LevelDef[] = [dawnAtelier, goldenCauseway, redCanyon, floatingGardens, clockworkCathedral, crystalDepths, rainCity, starfall];

export function levelById(id: string): LevelDef | undefined {
  return LEVELS.find((l) => l.id === id);
}
