// Phase de casse : vue du casse de mon équipe, puis spectateur du casse adverse (dans notre bâtiment).
import { TEAMS } from '../../shared/constants';
import type { HeistEvent, HeistInfo } from '../../shared/protocol';
import { sound } from '../audio/sound';
import { HeistView } from '../game/heistview';
import type { Screen } from '../main';
import { net } from '../net';
import { store } from '../store';
import { h } from '../ui/dom';
import { helpButton, soundButton } from '../ui/common';

export class HeistScreen implements Screen {
  el: HTMLElement;
  private view: HeistView | null = null;
  private offs: (() => void)[] = [];
  private switchTimer = 0;
  private waiting: HTMLElement;

  constructor() {
    this.waiting = h(
      'div',
      { class: 'overlay-center' },
      h('div', { class: 'panel', style: { padding: '26px 30px', textAlign: 'center' } }, h('div', { class: 'spinner', style: { margin: '0 auto 12px' } }), 'Préparation du casse…'),
    );
    this.el = h('div', { class: 'screen heist' }, this.waiting, h('div', { class: 'corner-tools', style: { top: 'auto', bottom: '14px' } }, helpButton(), soundButton()));
    this.offs.push(
      store.on('heist', () => this.pick()),
      net.on('hev', (m) => {
        if (this.view && m.h !== this.view.info.id) this.otherEvent(m.ev);
      }),
    );
    this.pick();
    sound.music('heist');
  }

  private pick() {
    const infos = [...store.heists.values()].filter((i) => i.mode === 'real');
    const mine = infos.find((i) => i.role === 'robber' && i.players.some((p) => p.id === store.me));
    const spec = infos.filter((i) => i.role === 'spectator').pop();
    // Le serveur n'envoie la vue spectateur qu'une fois notre propre casse terminé.
    const target = spec ?? mine;
    if (!target) return;
    if (this.view?.info.id === target.id) return;
    clearTimeout(this.switchTimer);
    if (this.view && this.view.info.role === 'robber' && target.role === 'spectator') {
      this.switchTimer = window.setTimeout(() => this.show(target), 4200);
    } else this.show(target);
  }

  private show(info: HeistInfo) {
    this.view?.destroy();
    this.waiting.remove();
    this.view = new HeistView(this.el, info);
    this.el.prepend(this.view.el);
    if (info.role === 'spectator') sound.whoosh();
  }

  private otherEvent(ev: HeistEvent) {
    const room = store.room;
    if (!room || !this.view) return;
    const other = TEAMS[1 - store.team];
    const name = (id: string) => room.players.find((p) => p.id === id)?.name ?? '?';
    let text = '';
    let kind: 'good' | 'bad' | 'other' = 'other';
    switch (ev.k) {
      case 'arrest':
        text = `👮 Chez vous : vos défenses ont arrêté ${name(ev.id)} !`;
        kind = 'good';
        break;
      case 'vault':
        text = `⚠️ ${other.name} ont percé VOTRE coffre !`;
        kind = 'bad';
        break;
      case 'pick':
        text = `💎 ${name(ev.id)} tient VOTRE diamant !`;
        kind = 'bad';
        break;
      case 'secure':
        text = ev.kind === 'diamond' ? `💸 ${other.name} ont emporté votre diamant…` : `${other.name} ont volé un de vos objets de valeur`;
        kind = 'bad';
        break;
      case 'end':
        text = ev.success ? `${other.name} ont réussi leur casse chez vous` : `🛡️ ${other.name} ont échoué chez vous !`;
        kind = ev.success ? 'bad' : 'good';
        break;
    }
    if (text) this.view.pushFeed(text, kind);
  }

  destroy() {
    clearTimeout(this.switchTimer);
    this.offs.forEach((o) => o());
    this.view?.destroy();
  }
}
