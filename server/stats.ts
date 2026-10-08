// Statistiques des casses, par bâtiment (pour équilibrer avec des données) : parties, réussites, temps, causes des
// échecs, et où l'on se fait arrêter, par quoi, à quel moment. Un fichier JSON à côté de la progression.
import fs from 'node:fs';
import path from 'node:path';
import type { HeistResult } from '../shared/protocol';
import type { Level } from '../shared/types';

/** Arrestations gardées par bâtiment (les plus récentes). */
const MAX_ARRESTS = 500;

export interface LevelStats {
  plays: number;
  wins: number;
  /** temps cumulé des casses réussis (s) */
  winTime: number;
  /** pourquoi les casses ont raté : police, corps vu, arrestation ou Guetteur démasqué (Expert), temps écoulé */
  fails: Record<string, number>;
  /** arrestations : x, y (cases), par quoi (garde, caméra, laser, autre), instant du casse (s) */
  arrests: [number, number, string, number][];
}

function file(): string {
  return path.join(process.env.CT_DATA || path.join(process.cwd(), 'data'), 'stats.json');
}

let cache: Record<string, LevelStats> | null = null;

function all(): Record<string, LevelStats> {
  if (cache) return cache;
  cache = {};
  try {
    cache = JSON.parse(fs.readFileSync(file(), 'utf8')) ?? {};
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.error('Statistiques illisibles', e);
  }
  return cache!;
}

function empty(): LevelStats {
  return { plays: 0, wins: 0, winTime: 0, fails: {}, arrests: [] };
}

export function getStats(key: string): LevelStats {
  return all()[key] ?? empty();
}

/** Un casse de plus sur ce bâtiment (`level` : pour savoir ce qui a arrêté chaque joueur). */
export function recordHeist(key: string, level: Level, r: HeistResult) {
  const data = all();
  const s = (data[key] ??= empty());
  s.plays++;
  if (r.success) {
    s.wins++;
    s.winTime += r.time;
  } else {
    const why = r.cause ?? (r.body ? 'body' : r.police ? 'police' : 'time');
    s.fails[why] = (s.fails[why] ?? 0) + 1;
  }
  const kind = (id: string) => level.objects.find((o) => o.id === id)?.kind ?? 'other';
  for (const [t, ev] of r.replay.events) if (ev.k === 'arrest') s.arrests.push([Math.round(ev.x * 10) / 10, Math.round(ev.y * 10) / 10, kind(ev.by), Math.round(t)]);
  if (s.arrests.length > MAX_ARRESTS) s.arrests.splice(0, s.arrests.length - MAX_ARRESTS);
  write(data);
}

function write(data: Record<string, LevelStats>) {
  const f = file();
  try {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f + '.tmp', JSON.stringify(data));
    fs.renameSync(f + '.tmp', f);
  } catch (e) {
    console.error('Statistiques non enregistrées', e);
  }
}

/** Pour les tests : oublie le cache (changement de CT_DATA). */
export function resetStatsCache() {
  cache = null;
}
