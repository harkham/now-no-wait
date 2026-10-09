// Phase de casse : vue du casse de l'équipe.
import type { HeistInfo } from '../../shared/protocol';
import { sound } from '../audio/sound';
import { HeistView } from '../game/heistview';
import { quitGame, type Screen } from '../main';
import { net } from '../net';
import { store } from '../store';
import { h, modal } from '../ui/dom';
import { isTyping } from '../game/input';
import { icon, showDevPanel, showOptions, showWiki } from '../ui/common';
import { POST_INFO } from '../../shared/roles';
import { TUTO_STAGES } from '../../shared/tutorial';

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
    this.el = h('div', { class: 'screen heist' }, this.waiting, h('div', { class: 'corner-tools', style: { top: 'auto', bottom: '14px' } }, h('button', { class: 'btn small icon ghost', 'data-tip': 'Pause (Échap)', onclick: () => (sound.click(), showPause()) }, icon('pause'))));
    this.offs.push(store.on('heist', () => this.pick()));
    // Échap : menu pause. Écouteur posé avant la vue : au cadran, Échap sert d'abord à se relever.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.repeat || isTyping(e) || this.view?.isDialing || document.querySelector('.modal-back')) return;
      showPause();
    };
    window.addEventListener('keydown', onKey);
    this.offs.push(() => window.removeEventListener('keydown', onKey));
    this.pick();
    sound.music('heist');
  }

  private pick() {
    const infos = [...store.heists.values()].filter((i) => i.mode === 'real');
    const mine = infos.find((i) => (i.role === 'robber' && i.players.some((p) => p.id === store.me)) || (i.role === 'operator' && i.operators.some((p) => p.id === store.me)));
    const spec = infos.filter((i) => i.role === 'spectator').pop();
    // Le serveur n'envoie la vue spectateur qu'une fois notre propre casse terminé.
    const target = spec ?? mine;
    if (!target) return;
    if (this.view?.info.id === target.id) {
      // Même casse : nouvelle composition. Si l'on change soi-même de place (van ↔ terrain) ou de corps sur le
      // terrain (un autre personnage, ailleurs), nouvelle vue.
      const post = (i: HeistInfo) => i.players.find((p) => p.id === store.me)?.post;
      if (this.view.info.role === target.role && (target.role !== 'robber' || post(this.view.info) === post(target))) {
        if (target !== this.view.info) this.view.setInfo(target);
        return;
      }
      clearTimeout(this.switchTimer);
      return this.show(target);
    }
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

  destroy() {
    clearTimeout(this.switchTimer);
    this.offs.forEach((o) => o());
    this.view?.destroy();
  }
}

// Menu pause : le casse continue (partie en réseau), il donne accès aux options, au wiki, à la relance (hôte) et à la sortie.
// À l'entraînement, joué seul, le casse se fige vraiment.
function showPause() {
  const tuto = !!store.room?.tutorial;
  const stage = [...store.heists.values()].find((i) => i.tuto !== undefined)?.tuto;
  if (tuto) net.send({ t: 'tpause', on: true });
  const close = modal(
    h(
      'div',
      { class: 'col' },
      h('h2', null, 'Pause'),
      h('p', { class: 'muted' }, tuto ? 'L’entraînement attend votre retour.' : 'Le casse continue pendant ce temps.'),
      h('button', { class: 'btn primary', onclick: () => close() }, 'Reprendre'),
      h('button', { class: 'btn', onclick: () => (close(), showOptions()) }, icon('gear'), 'Options'),
      h('button', { class: 'btn', onclick: () => showWiki() }, icon('map'), 'Wiki'),
      store.isHost && h('button', { class: 'btn', onclick: () => (close(), sound.click(), net.send({ t: 'restart' })) }, icon('rotate'), 'Recommencer la mission'),
      // Mode développeur : aller directement à un rôle de l'entraînement, pour tester.
      tuto &&
        store.dev &&
        h(
          'div',
          { class: 'col', style: { gap: '6px' } },
          h('div', { class: 'kicker' }, 'Mode dev · aller au rôle'),
          h(
            'div',
            { class: 'row', style: { gap: '6px' } },
            ...TUTO_STAGES.map((st, i) =>
              h(
                'button',
                { class: 'btn small' + (i === stage ? ' primary' : ''), 'data-tip': POST_INFO[st.post].name, onclick: () => (close(), sound.click(), net.send({ t: 'tstage', stage: i })) },
                `${POST_INFO[st.post].emoji} ${i + 1}`,
              ),
            ),
          ),
        ),
      store.dev && h('button', { class: 'btn', onclick: () => (sound.click(), showDevPanel()) }, icon('bolt'), 'Panneau dev'),
      h('button', { class: 'btn danger', onclick: () => (close(), quitGame()) }, icon('exit'), 'Quitter la partie'),
    ),
    { width: '360px', onClose: () => tuto && net.send({ t: 'tpause', on: false }) },
  );
}
