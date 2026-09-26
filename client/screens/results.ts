// Résultats d'une manche : butin détaillé, rediffusions, distinctions, suite.
import { TEAMS } from '../../shared/constants';
import type { RoundResult, TeamRoundResult } from '../../shared/protocol';
import { fmtMoney, fmtTime } from '../../shared/scoring';
import { sound } from '../audio/sound';
import { ReplayPlayer } from '../game/replay';
import { leaveRoom, type Screen } from '../main';
import { net } from '../net';
import { store } from '../store';
import { clear, h } from '../ui/dom';
import { emblem, helpButton, icon, soundButton } from '../ui/common';

export interface Award {
  icon: string;
  title: string;
  who: string;
  desc: string;
}

type Agg = { arrests: number; frees: number; secured: number; emps: number; dist: number; hacks: number };

export function computeAwards(rounds: RoundResult[]): Award[] {
  const agg = new Map<string, Agg>();
  const names = new Map<string, string>();
  for (const r of rounds) {
    for (const [id, n] of Object.entries(r.names)) names.set(id, n.name);
    for (const t of r.teams)
      for (const [id, s] of Object.entries(t.heist?.stats ?? {})) {
        const a = agg.get(id) ?? { arrests: 0, frees: 0, secured: 0, emps: 0, dist: 0, hacks: 0 };
        a.arrests += s.arrests;
        a.frees += s.frees;
        a.secured += s.secured;
        a.emps += s.emps;
        a.dist += s.dist;
        a.hacks += s.hacks;
        agg.set(id, a);
      }
  }
  const list = [...agg.entries()];
  const top = (key: keyof Agg, min = 1) => {
    const s = list.filter(([, v]) => v[key] >= min).sort((a, b) => b[1][key] - a[1][key]);
    return s[0];
  };
  const out: Award[] = [];
  const mover = top('secured');
  if (mover) out.push({ icon: '💰', title: 'Le Déménageur', who: names.get(mover[0]) ?? '?', desc: `${mover[1].secured} objet${mover[1].secured > 1 ? 's' : ''} ramené${mover[1].secured > 1 ? 's' : ''} au van` });
  const angel = top('frees');
  if (angel) out.push({ icon: '😇', title: 'L’Ange gardien', who: names.get(angel[0]) ?? '?', desc: `${angel[1].frees} coéquipier${angel[1].frees > 1 ? 's' : ''} libéré${angel[1].frees > 1 ? 's' : ''}` });
  const clumsy = top('arrests');
  if (clumsy) out.push({ icon: '🚔', title: 'Le Client régulier', who: names.get(clumsy[0]) ?? '?', desc: `${clumsy[1].arrests} arrestation${clumsy[1].arrests > 1 ? 's' : ''}` });
  const ghosts = list.filter(([, v]) => v.arrests === 0 && v.dist > 15).sort((a, b) => b[1].dist - a[1].dist);
  if (ghosts[0]) out.push({ icon: '👻', title: 'Le Fantôme', who: names.get(ghosts[0][0]) ?? '?', desc: 'Jamais pris la main dans le sac' });
  const hacker = top('hacks');
  if (hacker) out.push({ icon: '💻', title: 'Le Hacker', who: names.get(hacker[0]) ?? '?', desc: `${hacker[1].hacks} terminal${hacker[1].hacks > 1 ? 'aux' : ''} piraté${hacker[1].hacks > 1 ? 's' : ''}` });
  const runner = top('dist', 30);
  if (runner && out.length < 5) out.push({ icon: '👟', title: 'Le Marathonien', who: names.get(runner[0]) ?? '?', desc: `${Math.round(runner[1].dist)} cases parcourues` });
  return out.slice(0, 5);
}

export class ResultsScreen implements Screen {
  el: HTMLElement;
  private body: HTMLElement;
  private offs: (() => void)[] = [];
  private replay: ReplayPlayer | null = null;
  private replayTeam = -1;
  private raf = 0;
  private actions: HTMLElement;
  private shown: RoundResult | null = null;

  constructor() {
    this.body = h('div', { class: 'results-wrap' });
    this.actions = h('div', { class: 'r-actions' });
    this.el = h('div', { class: 'screen results' }, h('div', { class: 'corner-tools' }, helpButton(), soundButton()), this.body);
    this.offs.push(
      store.on('round', () => this.render()),
      store.on('room', () => this.renderActions()),
    );
    this.render();
    sound.music('results');
  }

  private render() {
    const r = store.lastRound;
    const room = store.room;
    if (!r || !room || this.shown === r) return;
    this.shown = r;
    clear(this.body);
    this.replay?.destroy();
    this.replay = null;
    const played = r.teams.filter((t) => t.played);
    const winner = played.length === 2 ? (r.teams[0].total === r.teams[1].total ? -1 : r.teams[0].total > r.teams[1].total ? 0 : 1) : -1;
    const replayBox = h('div', { class: 'replay panel' });
    this.body.append(
      h(
        'div',
        { class: 'r-head' },
        h(
          'div',
          null,
          h('div', { class: 'kicker' }, `Manche ${r.round} / ${room.settings.rounds}`),
          h('div', { class: 'title' }, winner >= 0 ? `${TEAMS[winner].name} raflent la mise` : played.length === 2 ? 'Égalité parfaite !' : 'Le butin'),
        ),
      ),
      h('div', { class: 'r-grid' }, this.teamCard(r.teams[0], winner === 0), replayBox, this.teamCard(r.teams[1], winner === 1)),
    );
    // Rediffusion
    const tabs = h('div', { class: 'row' });
    const holder = h('div');
    const showReplay = (team: number) => {
      const tr = r.teams[team];
      if (!tr.heist) return;
      this.replay?.destroy();
      clear(holder);
      this.replayTeam = team;
      this.replay = new ReplayPlayer(r.levels[tr.target], tr.heist, r.names, team);
      holder.append(this.replay.el);
      clear(tabs);
      tabs.append(h('div', { class: 'kicker', style: { marginRight: 'auto' } }, 'Rediffusion'));
      for (const t of played)
        tabs.append(
          h(
            'button',
            {
              class: 'btn small' + (t.team === this.replayTeam ? ' primary' : ''),
              onclick: () => {
                sound.click();
                showReplay(t.team);
              },
            },
            `${TEAMS[t.team].emoji} Casse des ${TEAMS[t.team].short}`,
          ),
        );
    };
    replayBox.append(tabs, holder);
    const first = played.find((t) => t.team === store.team) ?? played[0];
    if (first) showReplay(first.team);
    else replayBox.append(h('div', { class: 'muted' }, 'Aucun casse joué.'));
    // Tableau des scores
    this.body.append(
      h(
        'div',
        { class: 'scoreboard panel' },
        ...[0, 1].flatMap((t) => {
          const side = h(
            'div',
            { class: 'sb-team' + (t === 1 ? ' right' : '') },
            emblem(t, 46),
            h('div', null, h('div', { class: 'kicker' }, `${TEAMS[t].name} · cumul`), h('div', { class: 'sb-score', style: { color: TEAMS[t].color } }, fmtMoney(room.teams[t].score))),
          );
          return t === 0 ? [side, h('div', { class: 'sb-vs' }, 'VS')] : [side];
        }),
      ),
    );
    const aw = computeAwards([r]);
    if (aw.length)
      this.body.append(
        h('div', { class: 'kicker' }, 'Distinctions de la manche'),
        h(
          'div',
          { class: 'awards' },
          ...aw.map((a) => h('div', { class: 'award panel' }, h('div', { class: 'aw-ic' }, a.icon), h('div', null, h('div', { class: 'aw-t' }, a.title), h('div', null, h('b', null, a.who)), h('div', { class: 'aw-d' }, a.desc)))),
        ),
      );
    this.body.append(this.actions);
    this.renderActions();
    // Comptage animé des totaux
    const totals = [...this.body.querySelectorAll<HTMLElement>('.r-total')];
    const t0 = performance.now();
    const anim = () => {
      const k = Math.min(1, (performance.now() - t0 - 600) / 1600);
      for (const el of totals) {
        const v = Number(el.dataset.v);
        el.textContent = fmtMoney(v * (k <= 0 ? 0 : 1 - Math.pow(1 - k, 3)));
      }
      if (k < 1) this.raf = requestAnimationFrame(anim);
      else sound.secure();
    };
    this.raf = requestAnimationFrame(anim);
  }

  private teamCard(tr: TeamRoundResult, win: boolean): HTMLElement {
    const t = tr.team;
    const card = h('div', { class: 'r-card panel' + (win ? ' win' : ''), style: { borderColor: win ? undefined : TEAMS[t].color + '44' } });
    card.append(
      h('div', { class: 'row' }, emblem(t, 44), h('div', null, h('div', { class: 'display', style: { fontSize: '30px', color: TEAMS[t].color } }, TEAMS[t].name), h('div', { class: 'muted', style: { fontSize: '12px' } }, tr.played ? `ont cambriolé ${store.room?.teams[tr.target].levelName ?? ''}` : 'n’ont rien cambriolé'))),
    );
    if (win) card.append(h('div', { class: 'win-badge' }, icon('trophy'), 'Manche gagnée'));
    if (!tr.played) {
      const lvl = store.room?.teams[t].levelName ?? '';
      card.append(
        h(
          'div',
          { class: 'muted' },
          store.room?.solo ? `Personne ne cambriolait : c’était un entraînement. Votre cible était « ${lvl} ».` : 'Aucun membre dans cette équipe : pas de casse.',
        ),
      );
      return card;
    }
    const hst = tr.heist!;
    card.append(
      h('div', { class: 'r-total', dataset: { v: String(tr.total) } }, fmtMoney(0)),
      h(
        'div',
        { class: 'row', style: { gap: '8px', flexWrap: 'wrap' } },
        h('span', { class: 'chip ' + (hst.success ? 'good' : 'bad') }, hst.success ? `Casse réussi en ${fmtTime(hst.time)}` : 'Casse raté'),
        h('span', { class: 'chip' }, `${hst.arrests} arrestation${hst.arrests > 1 ? 's' : ''}`),
        !tr.targetValidated ? h('span', { class: 'chip warn', 'data-tip': 'Les concepteurs n’avaient pas validé leur plan.' }, 'Plan adverse non validé') : null,
      ),
    );
    const lines = h('div', { class: 'r-lines' });
    tr.lines.forEach((l, i) =>
      lines.append(
        h(
          'div',
          { class: 'r-line ' + (l.amount < 0 ? 'neg' : 'pos'), style: { animationDelay: `${0.4 + i * 0.18}s` } },
          h('div', null, h('div', { class: 'rl' }, l.label), l.detail ? h('div', { class: 'rd' }, l.detail) : null),
          h('div', { class: 'ra' }, (l.amount > 0 ? '+' : '') + fmtMoney(l.amount)),
        ),
      ),
    );
    if (!tr.lines.length) lines.append(h('div', { class: 'muted' }, 'Rien du tout. Même pas un trombone.'));
    card.append(lines);
    return card;
  }

  private renderActions() {
    const room = store.room;
    if (!room) return;
    clear(this.actions);
    const last = room.round >= room.settings.rounds;
    const me = store.player;
    const online = room.players.filter((p) => p.online);
    const readyN = online.filter((p) => p.ready).length;
    if (store.isHost)
      this.actions.append(
        h(
          'button',
          {
            class: 'btn primary big',
            onclick: () => {
              sound.click();
              net.send({ t: 'next' });
            },
          },
          icon(last ? 'trophy' : 'play'),
          last ? 'Voir le classement final' : `Manche suivante (${room.round + 1}/${room.settings.rounds})`,
        ),
      );
    this.actions.append(
      h(
        'button',
        {
          class: 'btn big' + (me?.ready ? ' good' : ''),
          onclick: () => {
            sound.click();
            net.send({ t: 'ready', ready: !me?.ready });
          },
        },
        icon('check'),
        me?.ready ? `Prêt (${readyN}/${online.length})` : 'Je suis prêt',
      ),
      h('button', { class: 'btn big ghost', onclick: () => leaveRoom() }, icon('exit'), 'Quitter'),
    );
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.offs.forEach((o) => o());
    this.replay?.destroy();
  }
}
