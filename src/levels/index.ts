import type { LevelDef } from '../level/types';
import { dawnAtelier } from './l1-dawn-atelier';
import { goldenCauseway } from './l2-golden-causeway';

/** All levels in play order. */
export const LEVELS: LevelDef[] = [dawnAtelier, goldenCauseway];

export function levelById(id: string): LevelDef | undefined {
  return LEVELS.find((l) => l.id === id);
}
