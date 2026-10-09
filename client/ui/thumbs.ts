// Vignettes des bâtiments (salon) : le plan d'architecte en petit, rendu une fois par bâtiment. Les plans tout
// prêts se dessinent sur place ; ceux de l'Atelier sont demandés au serveur, et la vignette se remplit à l'arrivée.
import { GRID_H, GRID_W } from '../../shared/constants';
import { presetLevel, PRESET_SPECS } from '../../shared/presets';
import type { Level } from '../../shared/types';
import { renderBlueprint } from '../render/textures';

/** Pixels par case de la vignette. */
const S = 3;
const cache = new Map<string, HTMLCanvasElement>();
const pending = new Map<string, Promise<Level | null>>();

function draw(cv: HTMLCanvasElement, level: Level) {
  const bp = renderBlueprint(level, S, 1);
  cv.getContext('2d')!.drawImage(bp, 0, 0);
}

/** Vignette d'un niveau (« preset:<clé> » ou « plan:<id> »), la même instance à chaque fois. */
export function levelThumb(key: string): HTMLCanvasElement {
  const hit = cache.get(key);
  if (hit) return hit;
  const cv = document.createElement('canvas');
  cv.width = GRID_W * S;
  cv.height = GRID_H * S;
  cv.className = 'lc-thumb';
  cache.set(key, cv);
  if (key.startsWith('preset:')) {
    const k = key.slice(7);
    if (PRESET_SPECS[k]) draw(cv, presetLevel(k));
  } else if (key.startsWith('plan:')) {
    const id = key.slice(5);
    const p = pending.get(id) ?? fetch(`/api/plan?id=${encodeURIComponent(id)}`).then((r) => (r.ok ? (r.json() as Promise<Level>) : null)).catch(() => null);
    pending.set(id, p);
    void p.then((level) => level && draw(cv, level));
  }
  return cv;
}
