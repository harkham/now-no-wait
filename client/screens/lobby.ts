// Salon : composition des équipes, réglages de l'hôte, lien d'invitation.
import { SETTING_CHOICES, TEAMS } from '../../shared/constants';
import type { Settings } from '../../shared/protocol';
import { sound } from '../audio/sound';
import { leaveRoom, type Screen } from '../main';
import { net } from '../net';
import { LOOKS } from '../render/theme';
import { store } from '../store';
import { clear, h, seg, toast } from '../ui/dom';
import { avatar, emblem, helpButton, icon, soundButton } from '../ui/common';
import { logo } from './home';

const fmtMin = (s: number) => (s % 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s / 60} min`);

export class LobbyScreen implements Screen {
  el: HTMLElement;
  private cols: HTMLElement[] = [];
  private center: HTMLElement;
  private unsub: (() => void)[] = [];
  private nameInput: HTMLInputElement;

  constructor() {
    const code = store.room!.code;
    const copy = async () => {
      const url = `${location.origin}${location.pathname}#${code}`;
      try {
        await navigator.clipboard.writeText(url);
        toast('Lien d’invitation copié ! Envoyez-le à vos complices.', 'good');
      } catch {
        toast(url, 'info', 8000);
      }
      sound.click();
    };
    this.nameInput = h('input', { class: 'input', maxlength: 16, value: store.name }) as HTMLInputElement;
    const commitName = () => {
      const n = this.nameInput.value.trim().slice(0, 16);
      if (!n || n === store.name) return;
      store.setProfile(n, store.look);
      net.send({ t: 'name', name: n });
    };
    this.nameInput.addEventListener('blur', commitName);
    this.nameInput.addEventListener('keydown', (e) => e.key === 'Enter' && (this.nameInput.blur(), commitName()));

    this.cols = [0, 1].map((t) => h('div', { class: `team-col panel t${t}` }));
    this.center = h('div', { class: 'lobby-center panel' });
    this.el = h(
      'div',
      { class: 'screen lobby' },
      h('div', { class: 'grid-bg' }),
      h('div', { class: 'searchlight' }),
      h(
        'div',
        { class: 'lobby-top' },
        logo(46),
        h(
          'div',
          { class: 'room-code panel' },
          h('div', null, h('div', { class: 'kicker' }, 'Code de la partie'), h('div', { class: 'code' }, code)),
          h('button', { class: 'btn primary', onclick: copy }, icon('link'), 'Copier le lien d’invitation'),
        ),
        h(
          'div',
          { class: 'row' },
          helpButton(),
          soundButton(),
          h('button', { class: 'btn small ghost', 'data-tip': 'Quitter la partie', onclick: () => leaveRoom() }, icon('exit')),
        ),
      ),
      h('div', { class: 'lobby-main' }, this.cols[0], this.center, this.cols[1]),
    );
    this.unsub.push(store.on('room', () => this.render()));
    this.render();
    sound.music('lobby');
  }

  private render() {
    const room = store.room;
    if (!room) return;
    for (const t of [0, 1]) this.renderTeam(t);
    this.renderCenter();
  }

  private renderTeam(t: number) {
    const room = store.room!;
    const col = this.cols[t];
    clear(col);
    const members = room.players.filter((p) => p.team === t);
    const mine = store.team === t;
    col.append(
      h(
        'div',
        { class: 'team-head' },
        emblem(t, 58),
        h(
          'div',
          null,
          h('div', { class: 'team-name' }, TEAMS[t].name),
          h('div', { class: 'team-sub' }, members.length ? `${members.length} cambrioleur${members.length > 1 ? 's' : ''}` : 'Aucun membre'),
        ),
      ),
    );
    const roster = h('div', { class: 'roster' });
    for (const p of members) {
      roster.append(
        h(
          'div',
          { class: 'pcard' + (p.id === store.me ? ' me' : '') + (p.online ? '' : ' off') },
          avatar(p.look, p.team, 46),
          h('div', null, h('div', { class: 'pname' }, p.name), h('div', { class: 'plook' }, LOOKS[p.look % 8].name)),
          h(
            'div',
            { class: 'badges' },
            p.id === store.me ? h('span', { class: 'chip' }, 'Vous') : null,
            p.host ? h('span', { class: 'crown', 'data-tip': 'Hôte de la partie' }, icon('crown')) : null,
            !p.online ? h('span', { class: 'chip warn' }, 'Hors ligne') : null,
          ),
        ),
      );
    }
    if (!members.length) roster.append(h('div', { class: 'empty-slot' }, 'En attente de cambrioleurs…', h('br'), h('span', { style: { fontWeight: 500 } }, 'Sans adversaires, vous jouerez en solo contre un plan tout prêt.')));
    for (let i = members.length; i < 4; i++) roster.append(h('div', { class: 'empty-slot free' }, h('div', { class: 'ph' }, '?'), 'Place libre'));
    col.append(roster);
    if (!mine)
      col.append(
        h(
          'button',
          {
            class: 'btn big',
            style: { borderColor: TEAMS[t].color },
            onclick: () => {
              sound.click();
              net.send({ t: 'team', team: t });
            },
          },
          icon('users'),
          `Rejoindre ${TEAMS[t].name}`,
        ),
      );
  }

  private renderCenter() {
    const room = store.room!;
    const c = this.center;
    const focused = document.activeElement === this.nameInput;
    clear(c);
    const host = store.isHost;
    const set = (k: keyof Settings) => (v: number) => {
      sound.click();
      net.send({ t: 'settings', settings: { [k]: v } });
    };
    const looks = h('div', { class: 'looks small' });
    LOOKS.forEach((lk, i) => {
      const b = h('button', { class: 'look' + (i === store.look ? ' on' : ''), 'data-tip': lk.name }, avatar(i, store.team, 36));
      b.addEventListener('click', () => {
        store.setProfile(store.name, i);
        net.send({ t: 'look', look: i });
        sound.click();
      });
      looks.append(b);
    });
    const counts = [0, 1].map((t) => room.players.filter((p) => p.team === t).length);
    const solo = counts[0] === 0 || counts[1] === 0;
    const s = room.settings;
    c.append(
      h('div', { class: 'kicker' }, 'Votre profil'),
      h('div', { class: 'profile-row' }, this.nameInput),
      looks,
      h('div', { class: 'divider' }),
      h('div', { class: 'row' }, h('div', { class: 'kicker' }, 'Réglages'), host ? null : h('span', { class: 'muted', style: { fontSize: '12px' } }, '— choisis par l’hôte')),
      setting('Conception', 'Temps pour dessiner le plan', seg(SETTING_CHOICES.designTime.map((v) => ({ v, label: fmtMin(v) })), s.designTime, host ? set('designTime') : null)),
      setting('Casse', 'Temps pour cambrioler', seg(SETTING_CHOICES.heistTime.map((v) => ({ v, label: fmtMin(v) })), s.heistTime, host ? set('heistTime') : null)),
      setting('Manches', 'Chaque manche : concevoir puis braquer', seg(SETTING_CHOICES.rounds.map((v) => ({ v, label: String(v) })), s.rounds, host ? set('rounds') : null)),
      setting('Budget', 'Crédits de sécurité par plan', seg(SETTING_CHOICES.budget.map((v) => ({ v, label: String(v) })), s.budget, host ? set('budget') : null)),
      h('div', { class: 'divider' }),
      h(
        'div',
        { class: 'mini-steps' },
        miniStep('1', 'Concevez', 'votre bâtiment en secret, en équipe : murs, gardes, caméras, lasers, pièges.'),
        miniStep('2', 'Testez', 'votre plan : un casse réussi le valide. Sinon, l’adversaire touche 1 M€ d’office.'),
        miniStep('3', 'Braquez', 'le bâtiment adverse pendant qu’ils braquent le vôtre. Le plus gros butin gagne.'),
      ),
      h(
        'div',
        { class: 'start-zone' },
        host
          ? h(
              'button',
              {
                class: 'btn primary big',
                onclick: () => {
                  sound.click();
                  net.send({ t: 'start' });
                },
              },
              icon('play'),
              solo ? 'Lancer en solo (entraînement)' : 'Lancer la partie',
            )
          : h('button', { class: 'btn big', disabled: true }, h('div', { class: 'spinner' }), 'En attente de l’hôte…'),
        h(
          'div',
          { class: 'hint' },
          solo
            ? 'Une seule équipe : vous concevrez votre plan puis braquerez un bâtiment préparé par nos soins.'
            : `${counts[0]} contre ${counts[1]} · ${s.rounds} manche${s.rounds > 1 ? 's' : ''}`,
        ),
      ),
    );
    if (focused) this.nameInput.focus();
  }

  destroy() {
    this.unsub.forEach((u) => u());
  }
}

function setting(label: string, desc: string, control: HTMLElement) {
  return h('div', { class: 'setting' }, h('div', null, h('div', { class: 'sl' }, label), h('div', { class: 'sd' }, desc)), control);
}

function miniStep(n: string, title: string, text: string) {
  return h('div', { class: 'mini-step' }, h('div', { class: 'n' }, n), h('div', null, h('b', null, title), ' ', text));
}
