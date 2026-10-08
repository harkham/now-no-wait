// Clavier : touches physiques (event.code) → fonctionne en AZERTY comme en QWERTY. Déplacement : les touches
// choisies dans les options (prefs), et les flèches.
import { prefs } from '../prefs';

export class Keys {
  down = new Set<string>();
  private handlers: [string, (e: KeyboardEvent) => void][] = [];
  onPress: (code: string, e: KeyboardEvent) => void = () => {};
  onRelease: (code: string, e: KeyboardEvent) => void = () => {};

  constructor() {
    const kd = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
      if (!this.down.has(e.code)) {
        this.down.add(e.code);
        if (!e.repeat) this.onPress(e.code, e);
      }
    };
    const ku = (e: KeyboardEvent) => {
      if (this.down.has(e.code)) {
        this.down.delete(e.code);
        this.onRelease(e.code, e);
      }
    };
    const blur = () => {
      for (const c of [...this.down]) this.onRelease(c, new KeyboardEvent('keyup', { code: c }));
      this.down.clear();
    };
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    window.addEventListener('blur', blur);
    this.handlers.push(['keydown', kd], ['keyup', ku], ['blur', blur as never]);
  }

  axis(): { x: number; y: number } {
    const d = this.down;
    let x = 0,
      y = 0;
    if (d.has(prefs.key('left')) || d.has('ArrowLeft')) x -= 1;
    if (d.has(prefs.key('right')) || d.has('ArrowRight')) x += 1;
    if (d.has(prefs.key('up')) || d.has('ArrowUp')) y -= 1;
    if (d.has(prefs.key('down')) || d.has('ArrowDown')) y += 1;
    const l = Math.hypot(x, y);
    return l > 0 ? { x: x / l, y: y / l } : { x: 0, y: 0 };
  }

  destroy() {
    for (const [ev, fn] of this.handlers) window.removeEventListener(ev, fn as EventListener);
  }
}

export function isTyping(e: Event): boolean {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
}
