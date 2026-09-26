// Connexion WebSocket, reconnexion automatique et synchronisation d'horloge avec le serveur.
import type { C2S, S2C } from '../shared/protocol';

type Handler<T extends S2C['t']> = (msg: Extract<S2C, { t: T }>) => void;
type Hello = Extract<C2S, { t: 'hello' }>;

/** Code de fermeture envoyé par le serveur quand la même session s'ouvre ailleurs. */
const CLOSE_REPLACED = 4000;

class Net {
  private ws: WebSocket | null = null;
  private handlers = new Map<string, Set<(m: S2C) => void>>();
  private samples: { rtt: number; off: number }[] = [];
  private pingTimer = 0;
  private retryTimer = 0;
  private hello: Hello | null = null;
  private wantOpen = false;
  private retry = 0;
  offset = 0;
  rtt = 80;
  connected = false;
  onStatus: (s: 'open' | 'lost' | 'closed' | 'replaced') => void = () => {};

  /** Vrai si une connexion est déjà en cours ou établie. */
  get busy(): boolean {
    return this.wantOpen && !!this.ws && this.ws.readyState <= 1;
  }

  connect(hello: Hello) {
    if (this.busy) return; // double clic : on ignore
    this.hello = hello;
    this.wantOpen = true;
    this.open();
  }

  /** Après l'accueil : les reconnexions rejoignent la salle au lieu d'en créer une. */
  setRejoin(room: string) {
    if (this.hello) this.hello = { ...this.hello, create: false, room };
  }

  close() {
    this.wantOpen = false;
    this.hello = null;
    clearTimeout(this.retryTimer);
    clearInterval(this.pingTimer);
    try {
      this.send({ t: 'leave' });
    } catch {}
    this.detach();
    this.connected = false;
  }

  /** Abandonne la socket courante sans déclencher de reconnexion. */
  private detach() {
    const ws = this.ws;
    this.ws = null;
    if (!ws) return;
    ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
    try {
      ws.close();
    } catch {}
  }

  private open() {
    clearTimeout(this.retryTimer);
    this.detach();
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws = ws;
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.connected = true;
      this.retry = 0;
      if (this.hello) ws.send(JSON.stringify(this.hello));
      this.samples = [];
      this.ping();
      clearInterval(this.pingTimer);
      let n = 0;
      this.pingTimer = window.setInterval(() => {
        n++;
        if (n < 6 || n % 4 === 0) this.ping();
      }, 500);
      this.onStatus('open');
    };
    ws.onmessage = (e) => {
      if (this.ws !== ws) return;
      let msg: S2C;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      if (msg.t === 'pong') this.onPong(msg.c, msg.s);
      const set = this.handlers.get(msg.t);
      if (set) for (const h of [...set]) h(msg);
      const any = this.handlers.get('*');
      if (any) for (const h of [...any]) h(msg);
    };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.connected = false;
      clearInterval(this.pingTimer);
      if (ev.code === CLOSE_REPLACED) {
        // La partie a été ouverte dans un autre onglet : on ne se bat pas pour la place.
        this.wantOpen = false;
        this.ws = null;
        this.onStatus('replaced');
        return;
      }
      if (!this.wantOpen) {
        this.onStatus('closed');
        return;
      }
      this.onStatus('lost');
      const delay = Math.min(4000, 600 + this.retry++ * 700);
      this.retryTimer = window.setTimeout(() => this.wantOpen && this.open(), delay);
    };
  }

  private ping() {
    this.send({ t: 'ping', c: performance.now() });
  }

  private onPong(c: number, s: number) {
    const now = performance.now();
    const rtt = now - c;
    const off = s + rtt / 2 - (performance.timeOrigin + now);
    this.samples.push({ rtt, off });
    if (this.samples.length > 12) this.samples.shift();
    const best = [...this.samples].sort((a, b) => a.rtt - b.rtt).slice(0, 4);
    this.rtt = best.reduce((a, b) => a + b.rtt, 0) / best.length;
    this.offset = best.reduce((a, b) => a + b.off, 0) / best.length;
  }

  /** Heure serveur estimée (ms). */
  now(): number {
    return performance.timeOrigin + performance.now() + this.offset;
  }

  send(msg: C2S): boolean {
    if (this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify(msg));
      return true;
    }
    return false;
  }

  on<T extends S2C['t']>(type: T | '*', h: Handler<T>): () => void {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(h as (m: S2C) => void);
    return () => set!.delete(h as (m: S2C) => void);
  }
}

export const net = new Net();
