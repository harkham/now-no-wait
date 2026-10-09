// Salon : l'équipe, les réglages et le choix du niveau par l'hôte, lien d'invitation.
import { CREW_NAME_MAX, MAX_PLAYERS, MIN_PLAYERS, PLAYER_COLORS, SETTING_CHOICES } from '../../shared/constants';
import type { Settings } from '../../shared/protocol';
import { INITIATION, PRESET_SPECS } from '../../shared/presets';
import { START_LOOKS } from '../../shared/progress';
import { EXPERT_BONUS } from '../../shared/scoring';
import { POST_INFO, POSTS, type Post } from '../../shared/roles';
import { defaultGadget, gadgetsOf, missing, reqText, TALENTS, type TalentId } from '../../shared/talents';
import { EVENING_PICKS, eveningLabel, EVENINGS, type EveningId, type EveningPick } from '../../shared/evenings';
import { DEFAULT_SEASON, levelSeason, SEASON_IDS, SEASONS, type SeasonId } from '../../shared/season';
import { DEFAULT_WEATHER, WEATHER_IDS, WEATHERS, type WeatherId } from '../../shared/weather';
import { sound } from '../audio/sound';
import { quitGame, type Screen } from '../main';
import { net } from '../net';
import { LOOKS } from '../render/theme';
import { DEV_DUO, store } from '../store';
import { clear, h, modal, seg, toast } from '../ui/dom';
import { avatar, emblem, icon, soundButton } from '../ui/common';
import { showTalents } from '../ui/talents';
import { showStats } from '../ui/stats';
import { levelThumb } from '../ui/thumbs';
import { savedPaint, savedVehicle, showShop } from '../ui/shop';
import { fmtMoney } from '../../shared/scoring';
import { FEAT_BONUS, FEATS, type FeatId } from '../../shared/rules';
import { logo } from './home';

/** Icône de chaque gadget (shared/talents.ts). */
export const GADGET_ICON: Partial<Record<TalentId, string>> = { sprint: '💨', glass: '🪟', crawl: '🐍', ghost: '👻', uniform: '👮', dispatch: '📻', sleep: '💤', tap: '🔌', clone: '🪪', blackout: '🌑', drill: '🔩', lockpick: '🗝', junction: '🔀', short: '⚡' };

/** « ☀️ Jour · 🌿 Été · 🔌 Panne de courant » : la météo, la saison et la soirée d'un bâtiment (la soirée seulement s'il en a une). */
function weatherChip(c: { weather?: keyof typeof WEATHERS; season?: SeasonId; evening?: EveningId }): string {
  const w = WEATHERS[c.weather ?? DEFAULT_WEATHER];
  const s = SEASONS[c.season ?? DEFAULT_SEASON];
  return [`${w.icon} ${w.name}`, `${s.icon} ${s.name}`, c.evening ? `${EVENINGS[c.evening].icon} ${EVENINGS[c.evening].name}` : ''].filter(Boolean).join(' · ');
}

/** « 🏃 3 · 👁 4 » : spécialistes exigés par un bâtiment. */
function reqChips(req: Partial<Record<Post, number>> | undefined): string {
  return POSTS.filter((p) => req?.[p])
    .map((p) => `${POST_INFO[p].emoji} ${req![p]}`)
    .join(' · ');
}

/**
 * Liste des niveaux jouables ; seul l'hôte peut choisir (même un bâtiment dont l'équipe ne remplit pas encore les
 * exigences). Un bâtiment de la campagne que l'hôte n'a pas encore débloqué reste fermé : réussir le précédent l'ouvre.
 */
export function levelList(): HTMLElement {
  const room = store.room!;
  const host = store.isHost;
  return h(
    'div',
    { class: 'level-list' },
    ...room.catalog.map((c, i) =>
      h(
        'button',
        {
          class: 'level-card' + (c.key === room.levelKey ? ' on' : '') + (c.locked ? ' locked' : '') + (c.closed ? ' closed' : ''),
          disabled: c.closed || (!host && c.key !== room.levelKey),
          'data-tip': c.closed ? `Pas encore débloqué : réussissez « ${room.catalog[i - 1]?.name ?? 'le précédent'} » d’abord${host ? '' : ' (les bâtiments de l’hôte comptent)'}` : undefined,
          onclick: () => {
            if (!host || c.closed) return;
            sound.click();
            net.send({ t: 'pick', key: c.key });
          },
        },
        // La vignette du plan ; un cadenas par-dessus si le bâtiment est fermé ou si l'équipe ne remplit pas les exigences
        h('span', { class: 'lc-ic' }, levelThumb(c.key), c.locked || c.closed ? h('span', { class: 'lc-lock' }, icon('lock')) : null),
        h('span', { class: 'lc-name' }, c.name),
        h('span', { class: 'lc-by', 'data-tip': c.feats?.length ? featsTip(c.feats as FeatId[], store.progress.feats?.[c.key] ?? []) : undefined }, [weatherChip(c), c.author ? `par ${c.author}` : c.n ? [c.intro, reqChips(c.req), c.stake ? `💰 mise ${fmtMoney(c.stake)}` : '', featsChip(c)].filter(Boolean).join(' · ') : [c.note ?? 'Hors campagne', featsChip(c)].filter(Boolean).join(' · ')].filter(Boolean).join(' · ')),
        // Mode développeur : les statistiques du bâtiment (carte des arrestations)
        store.dev && c.key.startsWith('preset:')
          ? h(
              'span',
              {
                class: 'lc-stats',
                'data-tip': 'Statistiques : où l’on se fait arrêter',
                onclick: (e: MouseEvent) => {
                  e.stopPropagation();
                  sound.click();
                  void showStats(c.key, c.name);
                },
              },
              '📊',
            )
          : null,
      ),
    ),
  );
}

/** « 🏅 1/2 défis » : les défis d'un bâtiment, et combien sont déjà réussis (vide : aucun défi). */
function featsChip(c: { key: string; feats?: string[] }): string {
  if (!c.feats?.length) return '';
  const won = (store.progress.feats?.[c.key] ?? []).filter((f) => c.feats!.includes(f)).length;
  return `🏅 ${won}/${c.feats.length} défis`;
}

/** Infobulle des défis d'un bâtiment : lesquels, et ceux déjà réussis. */
function featsTip(feats: FeatId[], won: string[]): string {
  const rows = feats.map((f) => `${won.includes(f) ? '✔' : '○'} ${FEATS[f].icon} <b>${FEATS[f].name}</b> : ${FEATS[f].desc}`);
  return `<div class="ft"><b>🏅 Défis</b> · +${fmtMoney(FEAT_BONUS)} chacun, à chaque casse où on le réussit<div class="ft-sec">${rows.join('<br>')}</div><div class="ft-sec">Pendant le casse, survolez un défi : il dit comment le réussir.</div></div>`;
}

/** Ce que fait chaque poste, au van et dans le bâtiment (casse en chaîne des bâtiments de la campagne). */
const ROLE_DETAILS: Record<Post, [string, string][]> = {
  runner: [
    ['Dedans :', 'entre en premier, ne voit que les gardes devant lui (ni caméras ni lasers).'],
    ['Mission :', 'tourne le cadran du coffre et ramène le diamant au van ; objets de valeur en bonus.'],
  ],
  guard: [
    ['Au van :', 'voit tous les gardes (clic : l’un se retourne 3 s) et guide le Coureur entre leurs rondes.'],
    ['Dedans :', 'déguisé, baratine les gardes et leur fait les poches ; lui seul peut les assommer (E) ou les neutraliser pour de bon (R). C’est lui qui prend la clé du coffre 🔑.'],
    ['Contrat :', 'faire les poches de 2 gardes.'],
  ],
  hacker: [
    ['Au van :', 'voit toutes les caméras.'],
    ['Dedans :', 'à la console du local technique, coupe l’alarme du coffre, coupe les caméras et en détruit une, brouille la police pendant la fuite.'],
  ],
  tech: [
    ['Au van :', 'voit les lasers (clic : laser coupé ou grille ouverte 5 s) et les vibrations du cadran : il guide le Coureur jusqu’aux bons nombres.'],
    ['Dedans :', 'crochète la porte de service pour que l’équipe entre, coupe un laser à la pince, pour de bon (une fois par casse).'],
    ['Contrat :', 'couper un laser à la pince.'],
  ],
};

export class LobbyScreen implements Screen {
  el: HTMLElement;
  private crew: HTMLElement;
  private crewInput: HTMLInputElement;
  private levels: HTMLElement;
  private center: HTMLElement;
  private unsub: (() => void)[] = [];
  private nameInput: HTMLInputElement;
  /** mode dev, « Lancer à deux » : le casse part dès que le second onglet a rejoint la salle */
  private duoPending = false;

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

    // Nom de l'équipe : l'hôte le choisit, il est retenu dans son navigateur d'une partie à l'autre.
    this.crewInput = h('input', { class: 'team-name team-input', maxlength: CREW_NAME_MAX, placeholder: 'L’équipe', spellcheck: 'false' }) as HTMLInputElement;
    const commitCrew = () => {
      const n = this.crewInput.value.replace(/\s+/g, ' ').trim().slice(0, CREW_NAME_MAX);
      try {
        localStorage.setItem('ct.crew', n);
      } catch {}
      if (n !== (store.room?.crew ?? '')) net.send({ t: 'crew', name: n });
    };
    this.crewInput.addEventListener('blur', commitCrew);
    this.crewInput.addEventListener('keydown', (e) => e.key === 'Enter' && this.crewInput.blur());
    try {
      const saved = localStorage.getItem('ct.crew');
      if (saved && store.isHost && !store.room?.crew) net.send({ t: 'crew', name: saved });
    } catch {}
    // La peinture du van que l'hôte a choisie au marché noir
    const paint = savedPaint();
    if (paint && store.isHost && store.room?.van !== paint) net.send({ t: 'van', id: paint });
    const vehicle = savedVehicle();
    if (vehicle && store.isHost && store.room?.vehicle !== vehicle) net.send({ t: 'vehicle', id: vehicle });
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
          h('button', { class: 'btn small ghost', 'data-tip': 'Arbre de talents', onclick: () => (sound.click(), showTalents()) }, icon('sparkle')),
          h('button', { class: 'btn small ghost', 'data-tip': 'Marché noir : matériel, peintures et véhicules', onclick: () => (sound.click(), showShop()) }, icon('coins')),
          soundButton(),
          h('button', { class: 'btn small ghost', 'data-tip': 'Quitter la partie (Échap)', onclick: () => quitGame() }, icon('exit')),
        ),
      ),
      h('div', { class: 'lobby-main' }, this.crew, this.center, this.levels),
    );
    this.unsub.push(store.on('room', () => this.render()));
    // Échap : sort du champ de saisie, sinon quitte le salon.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (document.activeElement === this.nameInput) return this.nameInput.blur();
      quitGame();
    };
    window.addEventListener('keydown', onKey);
    this.unsub.push(() => window.removeEventListener('keydown', onKey));
    this.render();
    sound.music('lobby');
  }

  private render() {
    if (!store.room) return;
    this.checkDuo();
    this.renderCrew();
    this.renderLevels();
    this.renderCenter();
  }

  private renderCrew() {
    const room = store.room!;
    if (document.activeElement !== this.crewInput) this.crewInput.value = room.crew;
    const col = this.crew;
    clear(col);
    const members = room.players;
    col.append(
      h(
        'div',
        { class: 'team-head' },
        emblem(58),
        h(
          'div',
          null,
          store.isHost ? this.crewInput : h('div', { class: 'team-name' }, room.crew || 'L’équipe'),
          h('div', { class: 'team-sub' }, `${members.length} cambrioleur${members.length > 1 ? 's' : ''}`),
        ),
      ),
    );
    const roster = h('div', { class: 'roster' });
    for (const p of members) {
      roster.append(
        h(
          'div',
          { class: 'pcard' + (p.id === store.me ? ' me' : '') + (p.online ? '' : ' off') },
          avatar(p.look, p.color, 46),
          h('div', null, h('div', { class: 'pname' }, p.name), h('div', { class: 'plook' }, `${POST_INFO[p.post].emoji} ${POST_INFO[p.post].name} · niv. ${p.talents[p.post]}`)),
          h(
            'div',
            { class: 'badges' },
            p.id === store.me ? h('span', { class: 'chip' }, 'Vous') : null,
            p.dev ? h('span', { class: 'chip warn', 'data-tip': 'Mode développeur : tout est débloqué' }, 'DEV') : null,
            p.host ? h('span', { class: 'crown', 'data-tip': 'Hôte de la partie' }, icon('crown')) : null,
            !p.online ? h('span', { class: 'chip warn' }, 'Hors ligne') : null,
          ),
        ),
      );
    }
    for (let i = members.length; i < MAX_PLAYERS; i++) roster.append(h('div', { class: 'empty-slot free' }, h('div', { class: 'ph' }, '?'), 'Place libre'));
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
    // Première partie : par où commencer
    if (store.isHost && Object.values(store.progress.xp).every((v) => !v))
      col.insertBefore(
        h('div', { class: 'first-heist' }, '🦊 Première partie ? Le ', h('b', null, 'Casse d’initiation'), ' (en fin de liste) apprend les quatre postes en douceur. Sinon, la ', h('b', null, 'Boutique Souvenirs'), ' est le premier casse de la campagne : trois chemins vers le coffre, un par poste.'),
        col.lastElementChild,
      );
  }

  private renderCenter() {
    const room = store.room!;
    const c = this.center;
    const focused = document.activeElement === this.nameInput;
    // On redessine tout : le défilement de la colonne reste où il était.
    const scroll = (c.querySelector('.lc-body') as HTMLElement | null)?.scrollTop ?? 0;
    clear(c);
    const host = store.isHost;
    const set = (k: keyof Settings) => (v: number) => {
      sound.click();
      net.send({ t: 'settings', settings: { [k]: v } });
    };
    const looks = h('div', { class: 'looks small' });
    const current = store.player?.look ?? store.look;
    LOOKS.forEach((lk, i) => {
      const b = lookButton(i, i === current, avatar(i, store.myColor, 36));
      if (i >= store.looks) return looks.append(b);
      b.addEventListener('click', () => {
        store.setProfile(store.name, i);
        net.send({ t: 'look', look: i });
        sound.click();
      });
      looks.append(b);
    });
    // Couleurs : une par joueur, celles des autres sont grisées.
    const colors = h('div', { class: 'colors' });
    PLAYER_COLORS.forEach((pc, i) => {
      const owner = room.players.find((p) => p.color === i && p.id !== store.me);
      colors.append(
        h('button', {
          class: 'swatch' + (i === store.myColor ? ' on' : ''),
          style: { background: pc.color },
          disabled: !!owner,
          'data-tip': owner ? `${pc.name} · prise par ${owner.name}` : pc.name,
          onclick: () => {
            store.setColor(i);
            net.send({ t: 'color', color: i });
            sound.click();
          },
        }),
      );
    });
    const s = room.settings;
    const n = room.players.length;
    const me = store.player;
    const full = n >= MAX_PLAYERS;
    const posts = full
      ? h(
          'div',
          { class: 'post-pick' },
          ...POSTS.map((v) =>
            h(
              'button',
              {
                class: 'post-tile' + (v === (me?.post ?? 'runner') ? ' on' : ''),
                onclick: () => {
                  sound.click();
                  net.send({ t: 'post', post: v });
                },
              },
              h('span', { class: 'pt-emoji' }, POST_INFO[v].emoji),
              h('span', { class: 'pt-name' }, POST_INFO[v].name),
              h('span', { class: 'pt-lvl' }, `niv. ${me?.talents[v] ?? 0}`),
            ),
          ),
        )
      : h(
          'div',
          { class: 'post-note' },
          `À moins de quatre, pas de poste à choisir : chacun change de personnage pendant le casse (Tab), au van comme sur le terrain. Vous partez ${POST_INFO[me?.post ?? 'runner'].emoji} ${POST_INFO[me?.post ?? 'runner'].name}.`,
        );
    // Le gadget emporté : un seul par casse, parmi ceux du poste débloqués à son niveau (le plus haut faute de choix).
    const post = me?.post ?? 'runner';
    const lvl = me?.talents[post] ?? 0;
    const chosen = me?.gadget ?? defaultGadget(post, lvl);
    const chosenDef = chosen ? TALENTS[chosen] : null;
    const gadgets = h(
      'div',
      { class: 'gadget-pick' },
      h(
        'div',
        { class: 'row lc-head' },
        h('div', { class: 'kicker' }, `🧰 Gadget emporté · ${POST_INFO[post].emoji} ${POST_INFO[post].name}`),
        h('span', { class: 'muted small' }, 'un seul par casse'),
      ),
      h(
        'div',
        { class: 'gp-grid' },
        ...gadgetsOf(post).map(([id, t]) => {
          const own = lvl >= t.level;
          const on = id === chosen;
          return h(
            'button',
            {
              class: 'gp-card' + (on ? ' on' : '') + (own ? '' : ' locked'),
              disabled: !own,
              onclick: () => {
                sound.click();
                net.send({ t: 'gadget', id: id as TalentId });
              },
            },
            h('span', { class: 'gp-icon' }, GADGET_ICON[id as TalentId] ?? '🧰'),
            h('span', { class: 'gp-name' }, t.name),
            h('span', { class: 'gp-lvl mono' }, own ? (on ? '✔ emporté' : `niv. ${t.level}`) : `🔒 niv. ${t.level}`),
          );
        }),
      ),
      h(
        'div',
        { class: 'gp-desc' },
        chosenDef ? chosenDef.desc.replace(/\*\*/g, '').replace(/\[(\w+)\]/g, '$1') : `Premier gadget au niveau ${gadgetsOf(post)[0]?.[1].level ?? 2} : il se gagne avec l’XP du poste.`,
      ),
    );
    const cur = room.catalog.find((e) => e.key === room.levelKey);
    const miss = cur?.locked ? missing(cur.req, room.players) : [];
    c.append(
      h(
        'div',
        { class: 'lc-body' },
        h('div', { class: 'kicker' }, 'Votre profil'),
        h('div', { class: 'profile-row' }, this.nameInput),
        looks,
        colors,
        h(
          'div',
          { class: 'row lc-head' },
          h('div', { class: 'kicker' }, 'Votre poste'),
          h('button', { class: 'btn small ghost', onclick: () => (sound.click(), showRoles(me?.post)) }, icon('help'), 'Détail des rôles'),
        ),
        posts,
        gadgets,
        h('div', { class: 'divider' }),
        h('div', { class: 'row' }, h('div', { class: 'kicker' }, 'Réglages'), host ? null : h('span', { class: 'muted', style: { fontSize: '12px' } }, '— choisis par l’hôte')),
        room.levelKey === `preset:${INITIATION}`
          ? setting('Difficulté', 'Toujours en Normal pour l’initiation', h('b', null, 'Normal'))
          : setting(
              'Difficulté',
              s.expert ? `Toute faute fait rater le casse · butin +${EXPERT_BONUS * 100} %` : 'Arrêté, on repart du van',
              seg(SETTING_CHOICES.expert.map((v) => ({ v, label: v ? 'Expert' : 'Normal' })), s.expert, host ? set('expert') : null),
            ),
        setting(
          'Tableau',
          s.board ? 'Tracés sur le plan pour toute l’équipe, pendant le casse' : 'Pas de tracés sur le plan',
          seg(SETTING_CHOICES.board.map((v) => ({ v, label: v ? 'Activé' : 'Désactivé' })), s.board, host ? set('board') : null),
        ),
        // Mode développeur : l'hôte force la météo, la saison et la soirée du plan, pour l'essayer autrement
        ...(host && store.dev
          ? [
              setting(
                'Météo (dev)',
                room.override?.weather ? `Forcée : ${WEATHERS[room.override.weather].desc}` : 'Celle du plan',
                seg<string>(
                  [{ v: '', label: 'Plan' }, ...WEATHER_IDS.map((id) => ({ v: id, label: `${WEATHERS[id].icon} ${WEATHERS[id].name}` }))],
                  room.override?.weather ?? '',
                  (v) => net.send({ t: 'override', weather: v ? (v as WeatherId) : null }),
                ),
              ),
              setting(
                'Saison (dev)',
                room.override?.season ? `Forcée : ${SEASONS[room.override.season].desc}` : 'Celle du plan',
                seg<string>(
                  [{ v: '', label: 'Plan' }, ...SEASON_IDS.map((id) => ({ v: id, label: `${SEASONS[id].icon} ${SEASONS[id].name}` }))],
                  room.override?.season ?? '',
                  (v) => net.send({ t: 'override', season: v ? (v as SeasonId) : null }),
                ),
              ),
              setting(
                'Soirée (dev)',
                room.override?.evening ? `Forcée : ${eveningLabel(room.override.evening).desc}` : 'Celle du plan',
                seg<string>(
                  [{ v: '', label: 'Plan' }, ...EVENING_PICKS.map((id) => ({ v: id, label: eveningLabel(id).icon, tip: eveningLabel(id).name }))],
                  room.override?.evening ?? '',
                  (v) => net.send({ t: 'override', evening: v ? (v as EveningPick) : null }),
                ),
              ),
            ]
          : []),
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
              'Lancer le casse',
            )
          : h('button', { class: 'btn big', disabled: true }, h('div', { class: 'spinner' }), 'En attente de l’hôte…'),
        // Mode dev, seul au salon : un second onglet rejoint la partie et le casse part tout seul.
        host && store.dev && n < MIN_PLAYERS
          ? h(
              'button',
              { class: 'btn small dev-duo', 'data-tip': 'Mode dev : un second onglet rejoint la partie au poste suivant, puis le casse se lance à deux', onclick: () => this.devDuo() },
              icon('bolt'),
              this.duoPending ? 'Ouverture du second onglet…' : 'Lancer à deux (dev)',
            )
          : null,
        h(
          'div',
          { class: 'hint' + (n < MIN_PLAYERS || miss.length ? ' warn' : '') },
          n < MIN_PLAYERS
            ? `${room.levelName} · il faut au moins ${MIN_PLAYERS} joueurs (${MAX_PLAYERS} au plus) : partagez le code de la salle`
            : miss.length
              ? `${room.levelName} · il manque : ${reqText(miss)}`
              : `${room.levelName} · 1 Coureur, ${n - 1} opérateur${n > 2 ? 's' : ''} · parlez-vous !`,
        ),
      ),
    );
    if (focused) this.nameInput.focus();
    const body = c.querySelector('.lc-body') as HTMLElement | null;
    if (body) body.scrollTop = scroll;
  }

  /** Mode dev : ouvrir le second onglet (il rejoint la salle tout seul) et lancer dès qu'il est là. */
  private devDuo() {
    sound.click();
    const room = store.room!;
    this.duoPending = true;
    window.open(`${location.origin}${location.pathname}?${DEV_DUO}#${room.code}`, '_blank');
    this.render();
  }

  private checkDuo() {
    const room = store.room;
    if (!this.duoPending || !room || room.phase !== 'lobby' || room.players.filter((p) => p.online).length < MIN_PLAYERS) return;
    this.duoPending = false;
    net.send({ t: 'start' });
  }

  destroy() {
    this.unsub.forEach((u) => u());
  }
}

/** Bouton de dégaine, verrouillé tant que le joueur n'a pas réussi assez de casses. */
export function lookButton(i: number, on: boolean, portrait: HTMLElement): HTMLButtonElement {
  const name = LOOKS[i].name;
  if (i < store.looks) return h('button', { class: 'look' + (on ? ' on' : ''), 'data-tip': name }, portrait);
  const n = i - START_LOOKS + 1;
  return h('button', { class: 'look locked', disabled: true, 'data-tip': `${name} · après ${n} casse${n > 1 ? 's' : ''} réussi${n > 1 ? 's' : ''}` }, portrait, h('span', { class: 'look-lock' }, icon('lock')));
}

/** Modale : ce que fait chaque poste, le sien mis en avant. */
function showRoles(mine: Post | undefined) {
  modal(
    h(
      'div',
      { class: 'rules' },
      h('div', { class: 'kicker' }, 'Les rôles'),
      h('h2', null, 'Le Coureur entre, les autres guident… ou le rejoignent'),
      h(
        'div',
        { class: 'mini-steps' },
        ...POSTS.map((v) =>
          h(
            'div',
            { class: 'mini-step' + (v === mine ? ' mine' : '') },
            h('div', { class: 'n' }, POST_INFO[v].emoji),
            h('div', null, h('b', { style: { color: POST_INFO[v].color } }, POST_INFO[v].name), ...ROLE_DETAILS[v].map(([k, t]) => h('div', null, h('span', { class: 'role-k' }, k), ` ${t}`))),
          ),
        ),
      ),
    ),
    { width: '560px' },
  );
}

function setting(label: string, desc: string, control: HTMLElement) {
  return h('div', { class: 'setting' }, h('div', null, h('div', { class: 'sl' }, label), h('div', { class: 'sd' }, desc)), control);
}
