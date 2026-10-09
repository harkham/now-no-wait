// Préférences du joueur, gardées dans le navigateur : effets visuels allégés, couleurs adaptées au daltonisme,
// touches du casse. Les touches sont des positions physiques (event.code) ; leur nom à l'écran suit la disposition
// du clavier du joueur quand le navigateur la donne (AZERTY : Z Q S D).

export type Action = 'up' | 'down' | 'left' | 'right' | 'interact' | 'drop' | 'sprint' | 'ghost' | 'crawl' | 'whistle' | 'emp' | 'smoke' | 'decoy' | 'plan' | 'count' | 'fold';

/** Les actions réglables, dans l'ordre des options ; `letter` : touche par défaut d'après la lettre (selon le clavier). */
export const ACTIONS: { id: Action; label: string; def: string; letter?: string }[] = [
  { id: 'up', label: 'Avancer', def: 'KeyW' },
  { id: 'left', label: 'Aller à gauche', def: 'KeyA' },
  { id: 'down', label: 'Reculer', def: 'KeyS' },
  { id: 'right', label: 'Aller à droite', def: 'KeyD' },
  { id: 'interact', label: 'Interagir', def: 'KeyE', letter: 'e' },
  { id: 'drop', label: 'Lâcher', def: 'KeyG', letter: 'g' },
  { id: 'sprint', label: 'Sprint', def: 'ShiftLeft' },
  { id: 'ghost', label: 'Fantôme · neutraliser', def: 'KeyR', letter: 'r' },
  { id: 'crawl', label: 'Passe-muraille', def: 'KeyX', letter: 'x' },
  { id: 'whistle', label: 'Sifflet', def: 'KeyC', letter: 'c' },
  { id: 'emp', label: 'Brouilleur', def: 'KeyF', letter: 'f' },
  { id: 'smoke', label: 'Fumigène', def: 'KeyV', letter: 'v' },
  { id: 'decoy', label: 'Leurre sonore', def: 'KeyB', letter: 'b' },
  { id: 'plan', label: 'Plan du bâtiment', def: 'KeyM', letter: 'm' },
  { id: 'count', label: 'Compte à rebours', def: 'KeyT', letter: 't' },
  { id: 'fold', label: 'Replier la barre des pouvoirs', def: 'KeyH', letter: 'h' },
];

function load<T>(k: string, d: T): T {
  try {
    const v = localStorage.getItem(k);
    return v === null ? d : (JSON.parse(v) as T);
  } catch {
    return d;
  }
}

function save(k: string, v: unknown) {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {}
}

class Prefs {
  /** effets visuels allégés (petites machines) */
  lowFx = load<boolean>('ct.lowfx', false);
  /** couleurs adaptées au daltonisme : caméras bleues, lasers ambre */
  colorblind = load<boolean>('ct.colorblind', false);
  /** barre des pouvoirs repliée (icônes seules), pour dégager la vue */
  abFold = load<boolean>('ct.abfold', false);
  /** touches choisies par le joueur (les autres : par défaut) */
  private custom = load<Partial<Record<Action, string>>>('ct.keys', {});
  /** disposition du clavier : code → caractère (quand le navigateur la donne) */
  private layout = new Map<string, string>();
  private subs = new Set<() => void>();

  constructor() {
    // Disposition du clavier : les touches par défaut suivent les lettres (M est à la place de « ; » en AZERTY).
    const kb = (navigator as unknown as { keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> } }).keyboard;
    kb?.getLayoutMap?.()
      .then((m) => {
        this.layout = new Map(m);
        this.emit();
      })
      .catch(() => {});
  }

  on(fn: () => void): () => void {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  }

  private emit() {
    for (const f of [...this.subs]) f();
  }

  /** Touche de cette action (code physique). */
  key(a: Action): string {
    const c = this.custom[a];
    if (c) return c;
    const def = ACTIONS.find((x) => x.id === a)!;
    if (def.letter) for (const [code, ch] of this.layout) if (ch === def.letter) return code;
    return def.def;
  }

  /** Cette touche déclenche-t-elle cette action ? (Maj : les deux ; flèches et Espace toujours en plus pour bouger et agir) */
  is(code: string, a: Action): boolean {
    const k = this.key(a);
    if (code === k) return true;
    if (k.startsWith('Shift') && code.startsWith('Shift')) return true;
    return false;
  }

  /** Nom de la touche de cette action, tel qu'il est écrit sur le clavier. */
  label(a: Action): string {
    return keyName(this.key(a), this.layout);
  }

  setKey(a: Action, code: string | null) {
    if (code) this.custom[a] = code;
    else delete this.custom[a];
    save('ct.keys', this.custom);
    this.emit();
  }

  resetKeys() {
    this.custom = {};
    save('ct.keys', this.custom);
    this.emit();
  }

  setLowFx(on: boolean) {
    this.lowFx = on;
    save('ct.lowfx', on);
    this.emit();
  }

  setColorblind(on: boolean) {
    this.colorblind = on;
    save('ct.colorblind', on);
    this.emit();
  }

  setAbFold(on: boolean) {
    this.abFold = on;
    save('ct.abfold', on);
    this.emit();
  }
}

/** Nom lisible d'une touche (code physique). */
export function keyName(code: string, layout?: Map<string, string>): string {
  const ch = layout?.get(code);
  if (ch && ch.trim()) return ch.toUpperCase();
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  const names: Record<string, string> = { ShiftLeft: 'Maj', ShiftRight: 'Maj', Space: 'Espace', Enter: 'Entrée', ControlLeft: 'Ctrl', ControlRight: 'Ctrl', AltLeft: 'Alt', Tab: 'Tab', CapsLock: 'Verr. maj' };
  return names[code] ?? code;
}

export const prefs = new Prefs();
