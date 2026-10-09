// État global du client + petit bus d'événements.
import { emptyProgress, looksUnlocked, type Progress } from '../shared/progress';
import type { HeistInfo, PlayerInfo, RoomState, RoundResult } from '../shared/protocol';
import type { Post } from '../shared/roles';
import type { Level } from '../shared/types';

type Ev = 'room' | 'level' | 'heist' | 'round' | 'profile';

function load<T>(k: string, d: T): T {
  try {
    const v = localStorage.getItem(k);
    return v === null ? d : (JSON.parse(v) as T);
  } catch {
    return d;
  }
}

export function save(k: string, v: unknown) {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {}
}

function newId(): string {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

/** Paramètre d'adresse du second onglet ouvert par « Lancer à deux » (mode dev, salon). */
export const DEV_DUO = 'duo';

/** Second onglet du mode dev : il rejoint la partie tout seul, sous un autre nom (retenu le temps de l'onglet). */
function duoTab(): boolean {
  try {
    if (new URLSearchParams(location.search).has(DEV_DUO)) sessionStorage.setItem('ct.duo', '1');
    return sessionStorage.getItem('ct.duo') === '1';
  } catch {
    return false;
  }
}

/** Un joueur par onglet : il garde sa place en rechargeant la page, un second onglet est un autre joueur. */
function sessionId(): string {
  try {
    // Ouvert par un autre onglet, le navigateur lui a copié sa session : le second onglet du mode dev en prend une neuve.
    if (new URLSearchParams(location.search).has(DEV_DUO)) sessionStorage.removeItem('ct.session');
    let s = sessionStorage.getItem('ct.session');
    if (!s) {
      s = newId();
      sessionStorage.setItem('ct.session', s);
    }
    return s;
  } catch {
    return newId();
  }
}

/** Profil du navigateur, qui porte la progression de tous ses onglets. */
function profileId(): string {
  // Reprend l'ancienne session partagée par les onglets : la progression déjà enregistrée est conservée.
  let s = load<string>('ct.profile', '') || load<string>('ct.session', '');
  if (!s) s = newId();
  save('ct.profile', s);
  return s;
}

class Store {
  session = sessionId();
  profile = profileId();
  /** second onglet ouvert par « Lancer à deux » (mode dev) */
  duo = duoTab();
  name = this.duo ? 'Complice' : load<string>('ct.name', '');
  look = load<number>('ct.look', 0);
  /** couleur préférée (indice dans PLAYER_COLORS) : le serveur en donne une autre si elle est prise */
  color = load<number>('ct.color', 0);
  /** mode développeur : tous les bâtiments et toutes les dégaines */
  dev = load<boolean>('ct.dev', false);
  /** mode développeur : pluie coupée en casse (décor, son et effet sur les pas, pour ce joueur) */
  noRain = load<boolean>('ct.noRain', false);
  /** progression enregistrée sur le serveur (lue à l'accueil) */
  progress: Progress = emptyProgress();
  me = '';
  room: RoomState | null = null;
  /** Plan de mon équipe (phase de conception). */
  level: Level | null = null;
  levelVersion = 0;
  /** Instances de casse connues (réel, test, spectateur). */
  heists = new Map<string, HeistInfo>();
  lastRound: RoundResult | null = null;
  private subs = new Map<Ev, Set<() => void>>();

  on(ev: Ev, fn: () => void): () => void {
    let s = this.subs.get(ev);
    if (!s) this.subs.set(ev, (s = new Set()));
    s.add(fn);
    return () => s!.delete(fn);
  }

  emit(ev: Ev) {
    const s = this.subs.get(ev);
    if (s) for (const f of [...s]) f();
  }

  get player(): PlayerInfo | undefined {
    return this.room?.players.find((p) => p.id === this.me);
  }

  /** Couleur du joueur : celle attribuée par le serveur, sinon la préférée. */
  get myColor(): number {
    return this.player?.color ?? this.color;
  }

  get isHost(): boolean {
    return !!this.player?.host;
  }

  /** Dégaines débloquées : celles annoncées par le serveur en partie, sinon d'après la progression. */
  get looks(): number {
    return this.player?.looks ?? looksUnlocked(this.progress, this.dev);
  }

  setDev(on: boolean) {
    this.dev = on;
    save('ct.dev', on);
    this.emit('profile');
  }

  setNoRain(on: boolean) {
    this.noRain = on;
    save('ct.noRain', on);
  }

  async loadProgress() {
    try {
      const r = await fetch(`/api/progress?profile=${encodeURIComponent(this.profile)}`);
      if (r.ok) this.progress = await r.json();
    } catch {}
    this.emit('profile');
  }

  /** Mode développeur : le niveau suivant d'un poste offert (son XP) ; renvoie la raison d'un refus. */
  async devLevelUp(post: Post): Promise<string | null> {
    try {
      const r = await fetch('/api/talent', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ profile: this.profile, post, dev: this.dev }) });
      const data = await r.json();
      if (!r.ok) return data.error ?? 'Niveau refusé';
      this.progress = data;
      this.emit('profile');
      return null;
    } catch {
      return 'Serveur injoignable';
    }
  }

  /** Achat au marché noir, d'une peinture ou d'un véhicule ; renvoie la raison d'un refus. */
  async buy(kind: 'gear' | 'paint' | 'vehicle', id: string): Promise<string | null> {
    try {
      const r = await fetch('/api/buy', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ profile: this.profile, kind, id, dev: this.dev }) });
      const data = await r.json();
      if (!r.ok) return data.error ?? 'Achat impossible';
      this.progress = data;
      this.emit('profile');
      return null;
    } catch {
      return 'Serveur injoignable';
    }
  }

  /** Repart de zéro : progression effacée sur le serveur, mémoire du navigateur vidée, puis rechargement. */
  async reset() {
    try {
      await fetch('/api/reset', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ profile: this.profile }) });
    } catch {}
    try {
      for (const k of Object.keys(localStorage)) if (k.startsWith('ct.')) localStorage.removeItem(k);
      sessionStorage.clear();
    } catch {}
    location.reload();
  }

  setProfile(name: string, look: number) {
    this.name = name;
    this.look = look;
    save('ct.name', name);
    save('ct.look', look);
    this.emit('profile');
  }

  setColor(color: number) {
    this.color = color;
    save('ct.color', color);
  }
}

export const store = new Store();
