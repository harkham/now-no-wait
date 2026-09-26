// Salon : l'équipe, les réglages et le choix du niveau par l'hôte, lien d'invitation.
import { SETTING_CHOICES } from '../../shared/constants';
import type { Settings } from '../../shared/protocol';
import { ROLE_LIST, RUNNER_INFO } from '../../shared/roles';
import { sound } from '../audio/sound';
import { leaveRoom, type Screen } from '../main';
import { net } from '../net';
import { LOOKS } from '../render/theme';
import { store } from '../store';
import { clear, h, seg, toast } from '../ui/dom';
import { avatar, emblem, helpButton, icon, soundButton } from '../ui/common';
import { logo } from './home';

const fmtMin = (s: number) => (s % 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s / 60} min`);

/** Liste des niveaux jouables ; seul l'hôte peut choisir. */
export function levelList(): HTMLElement {
  const room = store.room!;
  const host = store.isHost;
  return h(
    'div',
    { class: 'level-list' },
    ...room.catalog.map((c) =>
      h(
        'button',
        {
          class: 'level-card' + (c.key === room.levelKey ? ' on' : ''),
          disabled: !host && c.key !== room.levelKey,
          onclick: () => {
            if (!host) return;
            sound.click();
            net.send({ t: 'pick', key: c.key });
          },
        },
        h('span', { class: 'lc-ic' }, icon(c.key.startsWith('plan:') ? 'save' : 'map')),
        h('span', { class: 'lc-name' }, c.name),
        h('span', { class: 'lc-by' }, c.author ? `par ${c.author}` : 'plan tout prêt'),
      ),
    ),
  );
}

export class LobbyScreen implements Screen {
  el: HTMLElement;
  private crew: HTMLElement;
  private levels: HTMLElement;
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

    this.crew = h('div', { class: 'team-col panel t0' });
    this.levels = h('div', { class: 'team-col panel t1' });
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
      h('div', { class: 'lobby-main' }, this.crew, this.center, this.levels),
    );
    this.unsub.push(store.on('room', () => this.render()));
    this.render();
    sound.music('lobby');
  }

  private render() {
    if (!store.room) return;
    this.renderCrew();
    this.renderLevels();
    this.renderCenter();
  }

  private renderCrew() {
    const room = store.room!;
    const col = this.crew;
    clear(col);
    const members = room.players;
    col.append(
      h(
        'div',
        { class: 'team-head' },
        emblem(0, 58),
        h('div', null, h('div', { class: 'team-name' }, 'L’équipe'), h('div', { class: 'team-sub' }, `${members.length} cambrioleur${members.length > 1 ? 's' : ''}`)),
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
    for (let i = members.length; i < 3; i++) roster.append(h('div', { class: 'empty-slot free' }, h('div', { class: 'ph' }, '?'), 'Place libre'));
    col.append(roster);
  }

  private renderLevels() {
    const room = store.room!;
    const col = this.levels;
    clear(col);
    col.append(
      h('div', { class: 'kicker' }, 'Le bâtiment'),
      h('div', { class: 'muted', style: { fontSize: '12.5px' } }, store.isHost ? 'Choisissez la cible. Les plans de l’Atelier apparaissent ici.' : `Choisi par l’hôte : ${room.levelName}`),
      levelList(),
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
    const s = room.settings;
    const n = room.players.length;
    c.append(
      h('div', { class: 'kicker' }, 'Votre profil'),
      h('div', { class: 'profile-row' }, this.nameInput),
      looks,
      h('div', { class: 'divider' }),
      h('div', { class: 'row' }, h('div', { class: 'kicker' }, 'Réglages'), host ? null : h('span', { class: 'muted', style: { fontSize: '12px' } }, '— choisis par l’hôte')),
      setting('Casse', 'Temps pour cambrioler', seg(SETTING_CHOICES.heistTime.map((v) => ({ v, label: fmtMin(v) })), s.heistTime, host ? set('heistTime') : null)),
      setting('Manches', 'Un Coureur différent à chaque manche', seg(SETTING_CHOICES.rounds.map((v) => ({ v, label: String(v) })), s.rounds, host ? set('rounds') : null)),
      h('div', { class: 'divider' }),
      h('div', { class: 'kicker' }, 'Un seul entre, les autres guident'),
      h(
        'div',
        { class: 'mini-steps' },
        h('div', { class: 'mini-step' }, h('div', { class: 'n' }, RUNNER_INFO.emoji), h('div', null, h('b', null, RUNNER_INFO.name), ' : seul dans le bâtiment, il ne voit aucune menace.')),
        ...ROLE_LIST.map((r) => h('div', { class: 'mini-step' }, h('div', { class: 'n', style: { color: r.color } }, r.emoji), h('div', null, h('b', null, r.name), ` (au van) voit ${r.sees} sur tout le plan. ${r.perk}`))),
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
              n > 1 ? 'Lancer le casse' : 'Lancer en solo',
            )
          : h('button', { class: 'btn big', disabled: true }, h('div', { class: 'spinner' }), 'En attente de l’hôte…'),
        h(
          'div',
          { class: 'hint' },
          n > 1 ? `${room.levelName} · 1 Coureur, ${n - 1} opérateur${n > 2 ? 's' : ''} · ${s.rounds} manche${s.rounds > 1 ? 's' : ''} · parlez-vous !` : `${room.levelName} · seul, vous voyez toute la sécurité`,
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
