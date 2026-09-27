// Progression des joueurs, par profil anonyme (pas de compte) : un fichier JSON à côté des plans.
import fs from 'node:fs';
import path from 'node:path';
import { emptyProgress, type Progress } from '../shared/progress';
import { POSTS } from '../shared/roles';
import { MAX_TALENT } from '../shared/talents';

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
      // Anciennes entrées (bâtiments débloqués) : on garde les casses réussis, sans argent ni talent.
      const out = emptyProgress();
      out.wins = p.wins!;
      if (Number.isInteger(p.money) && p.money! > 0) out.money = p.money!;
      for (const post of POSTS) {
        const lvl = p.talents?.[post];
        if (Number.isInteger(lvl)) out.talents[post] = Math.max(0, Math.min(MAX_TALENT, lvl!));
      }
      cache[k] = out;
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.error('Progression illisible', e);
  }
  return cache;
}

export function getProgress(profile: string): Progress {
  const p = all()[profile] ?? emptyProgress();
  return { ...p, talents: { ...p.talents } };
}

export function setProgress(profile: string, p: Progress) {
  const data = all();
  data[profile] = { money: p.money, wins: p.wins, talents: { ...p.talents } };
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
