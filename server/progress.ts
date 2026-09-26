// Progression des joueurs, par session anonyme (pas de compte) : un fichier JSON à côté des plans.
import fs from 'node:fs';
import path from 'node:path';
import { emptyProgress, type Progress } from '../shared/progress';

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
      const p = v as Progress;
      if (Number.isInteger(p?.cleared) && Number.isInteger(p?.wins)) cache[k] = { cleared: p.cleared, wins: p.wins };
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.error('Progression illisible', e);
  }
  return cache;
}

export function getProgress(session: string): Progress {
  return { ...(all()[session] ?? emptyProgress()) };
}

export function setProgress(session: string, p: Progress) {
  const data = all();
  data[session] = { cleared: p.cleared, wins: p.wins };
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
