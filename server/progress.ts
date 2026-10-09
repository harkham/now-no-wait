// Progression des joueurs, par profil anonyme (pas de compte) : un fichier JSON à côté des plans.
import fs from 'node:fs';
import path from 'node:path';
import { emptyProgress, type Progress } from '../shared/progress';
import { POSTS, type Post } from '../shared/roles';
import { MAX_TALENT, TALENT_XP } from '../shared/talents';
import { BAG_MAX, GEAR_IDS } from '../shared/gear';
import { PAINT_IDS, VEHICLE_IDS } from '../shared/cosmetics';
import { FEATS } from '../shared/rules';
import { CAMPAIGN } from '../shared/presets';

function file(): string {
  return path.join(process.env.CT_DATA || path.join(process.cwd(), 'data'), 'progress.json');
}

let cache: Record<string, Progress> | null = null;

function all(): Record<string, Progress> {
  if (cache) return cache;
  cache = {};
  try {
    const raw = JSON.parse(fs.readFileSync(file(), 'utf8'));
    for (const [k, v] of Object.entries(raw ?? {})) {
      const p = v as Partial<Progress>;
      if (!Number.isInteger(p?.wins)) continue;
      // Anciennes entrées : on garde les bâtiments débloqués et les casses réussis, sans argent ni talent.
      const out = emptyProgress();
      out.wins = p.wins!;
      if (Number.isInteger(p.cleared) && p.cleared! > 0) out.cleared = Math.min(CAMPAIGN.length, p.cleared!);
      if (Number.isInteger(p.money) && p.money! > 0) out.money = p.money!;
      // Talents achetés avec le butin (avant l'XP) : le poste garde son niveau, avec l'XP de ce niveau.
      const old = (v as { talents?: Partial<Record<Post, number>> }).talents;
      for (const post of POSTS) {
        const xp = p.xp?.[post];
        const lvl = old?.[post] ?? 0;
        if (Number.isInteger(xp)) out.xp[post] = Math.max(0, xp!);
        else if (Number.isInteger(lvl) && lvl > 0) out.xp[post] = TALENT_XP[Math.min(MAX_TALENT, lvl) - 1];
      }
      // Sac de matériel, peintures et véhicules du van
      const bag = (v as { bag?: Record<string, unknown> }).bag ?? {};
      for (const id of GEAR_IDS) {
        const n = bag[id];
        if (Number.isInteger(n) && (n as number) > 0) out.bag[id] = Math.min(BAG_MAX, n as number);
      }
      const paints = (v as { paints?: unknown[] }).paints;
      if (Array.isArray(paints)) out.paints = PAINT_IDS.filter((id) => paints.includes(id));
      const vehicles = (v as { vehicles?: unknown[] }).vehicles;
      if (Array.isArray(vehicles)) out.vehicles = VEHICLE_IDS.filter((id) => vehicles.includes(id));
      // Défis réussis, par bâtiment
      const feats = (v as { feats?: Record<string, unknown> }).feats ?? {};
      for (const [lv, ids] of Object.entries(feats)) if (Array.isArray(ids)) out.feats[lv] = ids.filter((f): f is string => typeof f === 'string' && f in FEATS);
      cache[k] = out;
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.error('Progression illisible', e);
  }
  return cache;
}

export function getProgress(profile: string): Progress {
  const p = all()[profile] ?? emptyProgress();
  return { ...p, xp: { ...p.xp }, bag: { ...p.bag }, paints: [...p.paints], vehicles: [...p.vehicles], feats: Object.fromEntries(Object.entries(p.feats).map(([k, v]) => [k, [...v]])) };
}

export function setProgress(profile: string, p: Progress) {
  const data = all();
  data[profile] = { cleared: p.cleared, money: p.money, wins: p.wins, xp: { ...p.xp }, bag: { ...p.bag }, paints: [...p.paints], vehicles: [...p.vehicles], feats: p.feats };
  write(data);
}

/** Oublie toute la progression d'un profil (réinitialisation du joueur). */
export function deleteProgress(profile: string) {
  const data = all();
  if (!(profile in data)) return;
  delete data[profile];
  write(data);
}

function write(data: Record<string, Progress>) {
  const f = file();
  try {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f + '.tmp', JSON.stringify(data));
    fs.renameSync(f + '.tmp', f);
  } catch (e) {
    console.error('Progression non enregistrée', e);
  }
}

/** Pour les tests : oublie le cache (changement de CT_DATA). */
export function resetProgressCache() {
  cache = null;
}
