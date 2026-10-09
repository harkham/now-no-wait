// Plans sauvegardés depuis l'Atelier : un fichier JSON sur la machine qui héberge le jeu.
import fs from 'node:fs';
import path from 'node:path';
import { GRID_H, GRID_W } from '../shared/constants';
import { cloneLevel, criticalIssue } from '../shared/level';
import { isSeason } from '../shared/season';
import { isWeather } from '../shared/weather';
import { isEvening } from '../shared/evenings';
import type { Level } from '../shared/types';

export interface SavedPlan {
  id: string;
  name: string;
  author: string;
  /** profil de l'auteur : lui seul (ou le mode développeur) peut supprimer le plan */
  owner?: string;
  savedAt: number;
  level: Level;
}

const MAX_PLANS = 200;

function file(): string {
  return path.join(process.env.CT_DATA || path.join(process.cwd(), 'data'), 'plans.json');
}

function isLevel(l: unknown): l is Level {
  const v = l as Level;
  return !!v && Array.isArray(v.tiles) && v.tiles.length === GRID_W * GRID_H && Array.isArray(v.paint) && Array.isArray(v.objects) && typeof v.nextId === 'number' && (v.weather === undefined || isWeather(v.weather)) && (v.season === undefined || isSeason(v.season)) && (v.evening === undefined || isEvening(v.evening)) && (v.loot === undefined || (Array.isArray(v.loot) && v.loot.every((n) => typeof n === 'string' && n.length <= 40)));
}

let cache: SavedPlan[] | null = null;

export function listPlans(): SavedPlan[] {
  if (cache) return cache;
  try {
    const raw = JSON.parse(fs.readFileSync(file(), 'utf8'));
    cache = Array.isArray(raw) ? raw.filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string' && isLevel(p.level) && !criticalIssue(p.level)) : [];
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.error('Plans sauvegardés illisibles', e);
    cache = [];
  }
  return cache;
}

export function getPlan(id: string): SavedPlan | undefined {
  return listPlans().find((p) => p.id === id);
}

/** Enregistre un plan ; un plan du même nom est remplacé. */
export function savePlan(name: string, author: string, level: Level, owner?: string): SavedPlan {
  const plans = listPlans();
  const same = plans.findIndex((p) => p.name.toLowerCase() === name.toLowerCase());
  const plan: SavedPlan = { id: same >= 0 ? plans[same].id : Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, author, owner, savedAt: Date.now(), level: cloneLevel(level) };
  if (same >= 0) plans[same] = plan;
  else {
    if (plans.length >= MAX_PLANS) throw new Error('Trop de plans sauvegardés');
    plans.push(plan);
  }
  write(plans);
  return plan;
}

/** Supprime un plan ; false s'il n'existe pas. */
export function deletePlan(id: string): boolean {
  const plans = listPlans();
  const i = plans.findIndex((p) => p.id === id);
  if (i < 0) return false;
  plans.splice(i, 1);
  write(plans);
  return true;
}

function write(plans: SavedPlan[]) {
  const f = file();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f + '.tmp', JSON.stringify(plans));
  fs.renameSync(f + '.tmp', f);
}

/** Pour les tests : oublie le cache (changement de CT_DATA). */
export function resetPlansCache() {
  cache = null;
}
