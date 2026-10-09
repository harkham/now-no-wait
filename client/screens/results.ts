// Résultats d'une manche : butin détaillé, rediffusions, distinctions, suite.
import type { RoundResult } from '../../shared/protocol';
import { EVENINGS } from '../../shared/evenings';
import { DEFAULT_WEATHER, levelWeather, WEATHERS } from '../../shared/weather';
import { ALL_LAYERS, POST_INFO, roleInfo } from '../../shared/roles';
import { levelOf } from '../../shared/talents';
import { fmtMoney, fmtTime } from '../../shared/scoring';
import { sound } from '../audio/sound';
import { ReplayPlayer } from '../game/replay';
import { quitGame, type Screen } from '../main';
import { net } from '../net';
import { store } from '../store';
import { clear, h } from '../ui/dom';
import { icon, soundButton } from '../ui/common';
import { talentsBetween, xpBar, xpLabel } from '../ui/talents';
import { showShop } from '../ui/shop';
import { levelList } from './lobby';

export interface Award {
  icon: string;
  title: string;
  who: string;
  desc: string;
}

type Agg = { arrests: number; frees: number; secured: number; emps: number; dist: number; hacks: number; blind: number; powers: number };

export function computeAwards(rounds: RoundResult[]): Award[] {
  const agg = new Map<string, Agg>();
  const names = new Map<string, string>();
  for (const r of rounds) {
    for (const [id, n] of Object.entries(r.names)) names.set(id, n.name);
    for (const [id, s] of Object.entries(r.heist.stats)) {
      const a = agg.get(id) ?? { arrests: 0, frees: 0, secured: 0, emps: 0, dist: 0, hacks: 0, blind: 0, powers: 0 };
      a.arrests += s.arrests;
      a.frees += s.frees;
      a.secured += s.secured;
      a.emps += s.emps;
      a.dist += s.dist;
      a.hacks += s.hacks;
      a.blind += s.blind ?? 0;
      a.powers += s.powers ?? 0;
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
  const puppeteer = top('powers');
  if (puppeteer) out.push({ icon: '🎧', title: 'Le Marionnettiste', who: names.get(puppeteer[0]) ?? '?', desc: `${puppeteer[1].powers} dispositif${puppeteer[1].powers > 1 ? 's' : ''} neutralisé${puppeteer[1].powers > 1 ? 's' : ''} depuis le van` });
  const blind = top('blind');
  if (blind) out.push({ icon: '🙈', title: '« On m’a rien dit ! »', who: names.get(blind[0]) ?? '?', desc: `${blind[1].blind} arrestation${blind[1].blind > 1 ? 's' : ''} par une menace invisible à ses yeux` });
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
  private next: HTMLElement | null = null;
  private raf = 0;
  private actions: HTMLElement;
  private shown: RoundResult | null = null;

  constructor() {
    this.body = h('div', { class: 'results-wrap' });
    this.actions = h('div', { class: 'r-actions' });
    this.el = h('div', { class: 'screen results' }, h('div', { class: 'corner-tools' }, soundButton()), this.body);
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
    const hst = r.heist;
    const replayBox = h('div', { class: 'replay panel' });
    this.next = h('div', { class: 'r-card panel' });
    this.body.append(
      h(
        'div',
        { class: 'r-head' },
        h(
          'div',
          null,
          h('div', { class: 'kicker' }, `${room.crew ? `${room.crew} · ` : ''}Manche ${r.round} · ${r.levelName}`),
          h('div', { class: 'title' }, hst.success ? 'Casse réussi !' : hst.vaultOpened ? 'Si près du but…' : 'Casse raté'),
        ),
      ),
      h('div', { class: 'r-grid' }, this.lootCard(r), replayBox, this.next),
    );
    // Rediffusion
    if (r.level) {
      this.replay = new ReplayPlayer(r.level, hst, r.names);
      // La rediffusion est un plan d'architecte : la météo et la soirée du casse se lisent dans son titre.
      const wt = levelWeather(r.level);
      const ctx = [wt !== DEFAULT_WEATHER ? `${WEATHERS[wt].icon} ${WEATHERS[wt].name}` : '', hst.evening ? `${EVENINGS[hst.evening].icon} ${EVENINGS[hst.evening].name}` : ''].filter(Boolean);
      replayBox.append(h('div', { class: 'kicker' }, ['Rediffusion', ...ctx].join(' · ')), this.replay.el);
    }
    // Butin cumulé
    this.body.append(
      h(
        'div',
        { class: 'scoreboard panel' },
        h('div', { class: 'sb-team' }, h('div', null, h('div', { class: 'kicker' }, 'Butin de l’équipe · cumul'), h('div', { class: 'sb-score', style: { color: 'var(--gold)' } }, fmtMoney(room.score)))),
      ),
    );
    const xp = this.xpPanel(r);
    if (xp) this.body.append(h('div', { class: 'kicker' }, 'Expérience de la manche'), xp);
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
    // Comptage animé du total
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

  private lootCard(r: RoundResult): HTMLElement {
    const hst = r.heist;
    const card = h('div', { class: 'r-card panel' + (hst.success ? ' win' : '') });
    card.append(
      h('div', { class: 'r-total' + (r.total < 0 ? ' neg' : ''), dataset: { v: String(r.total) } }, fmtMoney(0)),
      h(
        'div',
        { class: 'row', style: { gap: '8px', flexWrap: 'wrap' } },
        h('span', { class: 'chip ' + (hst.success ? 'good' : 'bad') }, hst.success ? `Réussi en ${fmtTime(hst.time)}` : 'Diamant perdu'),
        h('span', { class: 'chip' }, `${hst.arrests} arrestation${hst.arrests > 1 ? 's' : ''}`),
      ),
    );
    const lines = h('div', { class: 'r-lines' });
    r.lines.forEach((l, i) =>
      lines.append(
        h(
          'div',
          { class: 'r-line ' + (l.amount < 0 ? 'neg' : 'pos'), style: { animationDelay: `${0.4 + i * 0.18}s` } },
          h('div', null, h('div', { class: 'rl' }, l.label), l.detail ? h('div', { class: 'rd' }, l.detail) : null),
          h('div', { class: 'ra' }, (l.amount > 0 ? '+' : '') + fmtMoney(l.amount)),
        ),
      ),
    );
    if (!r.lines.length) lines.append(h('div', { class: 'muted' }, 'Rien du tout. Même pas un trombone.'));
    card.append(lines);
    // Rôles de la manche
    const team = Object.keys(r.layers).length > 1;
    const roles = Object.entries(r.layers)
      .map(([id, m]) => ({ n: r.names[id]?.name ?? '?', ri: roleInfo(m ?? ALL_LAYERS, team, r.names[id]?.post) }))
      .filter((x) => x.ri);
    if (roles.length)
      card.append(
        h('div', { class: 'divider' }),
        h('div', { class: 'kicker' }, 'Les rôles'),
        ...roles.map((x) => h('div', { style: { fontSize: '13px', fontWeight: '700', color: x.ri!.color } }, `${x.ri!.emoji} ${x.n} — ${x.ri!.name}`)),
      );
    return card;
  }

  /** XP de la manche : chaque joueur, poste par poste, avec les niveaux gagnés. */
  private xpPanel(r: RoundResult): HTMLElement | null {
    const rows = Object.entries(r.xp ?? {}).filter(([, gains]) => gains.length);
    if (!rows.length) return null;
    return h(
      'div',
      { class: 'xp-panel' },
      ...rows.map(([id, gains]) =>
        h(
          'div',
          { class: 'xp-player panel' + (id === store.me ? ' me' : '') },
          h('b', null, r.names[id]?.name ?? '?'),
          ...gains.map((g) => {
            const after = g.before + g.xp;
            const [from, to] = [levelOf(g.before), levelOf(after)];
            const info = POST_INFO[g.post];
            const unlocked = talentsBetween(g.post, from, to);
            return h(
              'div',
              { class: 'xp-row', style: `--c: ${info.color}` },
              h('div', { class: 'xp-line' }, h('span', null, `${info.emoji} ${info.name}`), h('span', { class: 'mono' }, `+${g.xp} XP`)),
              xpBar(after, g.before),
              to > from
                ? h('div', { class: 'xp-up' }, `Niveau ${to} !`, unlocked.length ? ` ${unlocked.join(', ')} débloqué${unlocked.length > 1 ? 's' : ''}` : '')
                : h('div', { class: 'xp-sub mono' }, xpLabel(after)),
            );
          }),
        ),
      ),
    );
  }

  private renderActions() {
    const room = store.room;
    if (!room) return;
    clear(this.actions);
    // L'entraînement s'arrête là ; sinon on enchaîne tant que l'hôte ne termine pas.
    const last = room.tutorial;
    // Prochain casse : l'hôte choisit le niveau
    if (this.next) {
      clear(this.next);
      if (last) this.next.append(h('div', { class: 'kicker' }, 'Dernière manche'), h('div', { class: 'muted' }, 'Place au bilan de la soirée.'));
      else {
        const list = levelList();
        this.next.append(
          h('div', { class: 'kicker' }, `Manche ${room.round + 1} : le bâtiment`),
          h('div', { class: 'muted', style: { fontSize: '12.5px', marginBottom: '8px' } }, store.isHost ? 'Choisissez la prochaine cible. Les rôles vont tourner.' : `Choisi par l’hôte : ${room.levelName}. Les rôles vont tourner.`),
          list,
        );
        // La liste est reconstruite à chaque mise à jour : on y garde le bâtiment choisi en vue.
        requestAnimationFrame(() => {
          const on = list.querySelector<HTMLElement>('.on');
          if (on) list.scrollTop = on.offsetTop - (list.clientHeight - on.offsetHeight) / 2;
        });
      }
    }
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
          last ? 'Voir le bilan' : `Manche suivante (${room.round + 1})`,
        ),
        ...(last
          ? []
          : [
              h(
                'button',
                {
                  class: 'btn big',
                  onclick: () => {
                    sound.click();
                    net.send({ t: 'finish' });
                  },
                },
                icon('trophy'),
                'Terminer · voir le bilan',
              ),
            ]),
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
      h('button', { class: 'btn big', onclick: () => (sound.click(), showShop()) }, icon('coins'), 'Marché noir'),
      h('button', { class: 'btn big ghost', onclick: () => quitGame() }, icon('exit'), 'Quitter'),
    );
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.offs.forEach((o) => o());
    this.replay?.destroy();
  }
}
