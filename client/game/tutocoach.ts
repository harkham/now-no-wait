// Entraînement : fiches d'explication à valider une à une (le casse est en pause pendant la lecture),
// rappel de la mission en cours, et carnet pour relire toutes les fiches déjà vues.
// Rôle joué en scène (complices joués par le serveur) : pas de fiche de mission, seulement l'objectif du moment.
import type { SceneSnap } from '../../shared/protocol';
import { POST_INFO } from '../../shared/roles';
import { TUTO_STAGES, TUTO_WELCOME, WIKI_CARDS, type TutoCard, type TutoText } from '../../shared/tutorial';
import { sound } from '../audio/sound';
import { quitGame } from '../main';
import { net } from '../net';
import { clear, h } from '../ui/dom';
import { isTyping } from './input';

interface Entry {
  /** rôle (indice dans TUTO_STAGES), -1 pour l'accueil et les fiches du wiki */
  stage: number;
  /** groupe du sommaire, s'il n'est pas celui du rôle */
  group?: string;
  kicker: string;
  card: TutoCard;
  /** mission tout juste accomplie, félicitée en tête de fiche */
  done?: string;
  /** fiche complète (wiki) ; sinon, l'essentiel seulement (entraînement) */
  full?: boolean;
}

/** Ce que le joueur a déjà vu (survit au changement de vue van ↔ terrain, pas au rechargement de la page). */
const seen = { stage: -1, heist: '', mission: -1 };

/** Texte des fiches : [E] devient une touche, **texte** est mis en gras. */
export function rich(text: string): (string | HTMLElement)[] {
  return text
    .split(/(\[[^\]]+\]|\*\*[^*]+\*\*)/)
    .filter(Boolean)
    .map((s) => (s.startsWith('[') ? h('kbd', null, s.slice(1, -1)) : s.startsWith('**') ? h('strong', null, ...rich(s.slice(2, -2))) : s));
}

function stageKicker(i: number): string {
  const info = POST_INFO[TUTO_STAGES[i].post];
  return `Entraînement ${i + 1}/${TUTO_STAGES.length} · ${info.emoji} ${info.name}`;
}

function welcomeEntries(full = false): Entry[] {
  const cards = TUTO_WELCOME.filter((c) => full || !c.wiki);
  return cards.map((card, i) => ({ stage: -1, kicker: `Bienvenue · ${i + 1}/${cards.length}`, card }));
}

/** Textes à afficher : tout dans le wiki, sans le détail réservé au wiki à l'entraînement. */
function texts(items: TutoText[], full?: boolean): string[] {
  return items.flatMap((t) => (typeof t === 'string' ? [t] : full ? [t.wiki] : []));
}

function introEntry(i: number): Entry {
  return { stage: i, kicker: `${stageKicker(i)} · Le rôle`, card: TUTO_STAGES[i].intro };
}

function missionEntry(i: number, m: number, done?: string): Entry {
  const st = TUTO_STAGES[i];
  const ms = st.missions[m];
  const sections: NonNullable<TutoCard['sections']> = [{ title: '🎯 Comment faire', items: ms.steps }];
  if (ms.why.length) sections.push({ title: '💡 En vrai casse', items: ms.why });
  if (ms.risk.length) sections.push({ title: '⚠ Attention', items: ms.risk, risk: true });
  return { stage: i, kicker: `${stageKicker(i)} · Mission ${m + 1}/${st.missions.length}`, card: { title: ms.text, body: [], sections }, done };
}

function outroEntry(i: number): Entry {
  return { stage: i, kicker: `${stageKicker(i)} · Bilan`, card: TUTO_STAGES[i].outro };
}

function renderCard(e: Entry): HTMLElement {
  const color = e.stage < 0 ? 'var(--gold)' : POST_INFO[TUTO_STAGES[e.stage].post].color;
  const emoji = e.stage < 0 ? '🦊' : POST_INFO[TUTO_STAGES[e.stage].post].emoji;
  return h(
    'div',
    { class: 'tc-card', style: { '--role': color } },
    h('div', { class: 'tc-head' }, h('div', { class: 'tc-emoji' }, emoji), h('div', null, h('div', { class: 'tc-kicker' }, e.kicker), h('h2', { class: 'tc-title' }, e.card.title))),
    e.done ? h('div', { class: 'tc-done' }, '✓ Mission accomplie : ', h('strong', null, e.done)) : null,
    h(
      'div',
      { class: 'tc-body' },
      ...texts(e.card.body, e.full).map((p) => h('p', null, ...rich(p))),
      ...(e.card.sections ?? [])
        .filter((s) => e.full || !s.wiki)
        .map((s) => ({ ...s, items: texts(s.items, e.full) }))
        .filter((s) => s.items.length)
        .map((s) => h('div', { class: 'tc-sec' + (s.risk ? ' risk' : '') }, h('div', { class: 'tc-sec-title' }, s.title), h('ul', null, ...s.items.map((it) => h('li', null, ...rich(it)))))),
    ),
  );
}

export class TutoCoach {
  private back: HTMLElement | null = null;
  private queue: Entry[] = [];
  private at = 0;
  /** dernier bouton de la file : action et libellé (fin de rôle) */
  private final: { label: string; act: () => void } | null = null;
  private ended = false;
  private forceShow: boolean;
  private offs: (() => void)[] = [];

  constructor(
    heistId: string,
    private stage: number,
    paused: boolean,
    /** rappel de la mission en cours, dans le HUD */
    private strip: HTMLElement,
  ) {
    strip.classList.add('coach');
    const intro: Entry[] = [];
    if (seen.heist !== heistId) {
      // Nouveau rôle : l'accueil (au tout premier), la présentation du rôle ; sinon on recommence le même.
      // En scène, le rôle se découvre en jouant : pas de fiche de présentation.
      if (seen.stage !== stage) intro.push(...(stage === 0 ? welcomeEntries() : []), ...(TUTO_STAGES[stage].scene ? [] : [introEntry(stage)]));
      seen.heist = heistId;
      seen.stage = stage;
      seen.mission = -1;
    }
    // Rechargé pendant une pause : on rouvre la fiche en cours pour pouvoir reprendre.
    this.forceShow = paused;
    if (intro.length) this.show(intro);
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyH' || e.repeat || isTyping(e) || document.querySelector('.modal-back')) return;
      this.openJournal();
    };
    window.addEventListener('keydown', onKey);
    this.offs.push(() => window.removeEventListener('keydown', onKey));
  }

  /** Missions accomplies (snapshot) : la suivante s'ouvre en fiche, et le rappel suit. */
  update(tm: boolean[]) {
    const cur = tm.indexOf(false);
    this.renderStrip(cur);
    if (this.ended || (cur === seen.mission && !this.forceShow)) return;
    const prev = seen.mission;
    seen.mission = cur;
    this.forceShow = false;
    if (cur < 0) return;
    const done = prev >= 0 && prev < cur ? TUTO_STAGES[this.stage].missions[prev].text : undefined;
    if (done) sound.secure();
    this.show([missionEntry(this.stage, cur, done)]);
  }

  /** Rôle en scène : l'objectif du moment, et le coup de pouce du complice s'il a fallu le donner. */
  updateScene(sc: SceneSnap | undefined) {
    const scene = TUTO_STAGES[this.stage].scene!;
    const key = sc ? [sc.ch, sc.goal, sc.hint].join('|') : '';
    if (this.stripKey === key) return;
    // Objectif atteint : petit signal, sans interrompre la partie.
    if (this.stripKey && sc && !sc.hint) sound.good();
    this.stripKey = key;
    clear(this.strip);
    this.strip.classList.toggle('hidden', !sc);
    if (!sc) return;
    const info = POST_INFO[TUTO_STAGES[this.stage].post];
    this.strip.style.setProperty('--role', info.color);
    this.strip.append(
      h('div', { class: 'tuto-hint-kicker' }, `${info.emoji} ${scene.title} · ${sc.ch + 1}/${scene.chapters.length}`),
      h('div', { class: 'tuto-hint-title' }, sc.goal),
      h('div', { class: 'tuto-hint-how' }, ...rich(sc.how)),
      ...(sc.hint ? [h('div', { class: 'tuto-hint-tip' }, '💬 ', sc.hint)] : []),
      h('div', { class: 'tuto-hint-actions' }, h('button', { class: 'btn small ghost', onclick: () => (sound.click(), this.openJournal()) }, 'Carnet ', h('kbd', null, 'H'))),
    );
  }

  /** Rôle maîtrisé : fiche de bilan, puis le rôle suivant (ou le bilan de la partie) sur « J'ai compris ». */
  finish() {
    this.ended = true;
    seen.mission = -1;
    this.renderStrip(-1);
    const next = TUTO_STAGES[this.stage + 1];
    const label = next ? `Rôle suivant : ${POST_INFO[next.post].emoji} ${POST_INFO[next.post].name}` : 'Terminer l’entraînement';
    this.close();
    this.queue = [];
    // Dernier rôle : l'entraînement ne rapporte rien, pas de bilan de butin, on revient à l'accueil.
    this.show([outroEntry(this.stage)], { label, act: () => (next ? net.send({ t: 'next' }) : quitGame()) });
  }

  destroy() {
    this.offs.forEach((o) => o());
    this.back?.remove();
    this.back = null;
  }

  // ── Rappel de la mission en cours ─────────────────────────
  private stripKey = '';
  private renderStrip(cur: number) {
    const st = TUTO_STAGES[this.stage];
    const key = String(cur);
    if (this.stripKey === key) return;
    this.stripKey = key;
    clear(this.strip);
    this.strip.classList.toggle('hidden', cur < 0);
    if (cur < 0) return;
    const m = st.missions[cur];
    const info = POST_INFO[st.post];
    this.strip.style.setProperty('--role', info.color);
    this.strip.append(
      h('div', { class: 'tuto-hint-kicker' }, `${info.emoji} Mission ${cur + 1}/${st.missions.length}`),
      h('div', { class: 'tuto-hint-title' }, m.text),
      h('div', { class: 'tuto-hint-how' }, ...rich(m.how)),
      h(
        'div',
        { class: 'tuto-hint-actions' },
        h('button', { class: 'btn small', onclick: () => (sound.click(), this.show([missionEntry(this.stage, cur)])) }, 'Revoir la fiche'),
        h('button', { class: 'btn small ghost', onclick: () => (sound.click(), this.openJournal()) }, 'Carnet ', h('kbd', null, 'H')),
      ),
    );
  }

  // ── Fiches à valider ──────────────────────────────────────
  /** Ajoute des fiches à la file (la fenêtre s'ouvre si besoin) ; le casse est en pause tant qu'elle est ouverte. */
  private show(entries: Entry[], final: { label: string; act: () => void } | null = null) {
    this.queue.push(...entries);
    if (final) this.final = final;
    if (!this.back) {
      this.at = this.queue.length - entries.length;
      this.back = h('div', { class: 'modal-back tc-back' });
      document.body.append(this.back);
      this.pause(true);
      const onKey = (e: KeyboardEvent) => {
        if (!this.back || this.back.dataset.mode === 'journal') return;
        e.stopPropagation();
        if (e.repeat) return;
        if (e.code === 'Enter' || e.code === 'Space' || e.code === 'NumpadEnter') {
          e.preventDefault();
          this.step(1);
        } else if (e.code === 'ArrowLeft' || e.code === 'Backspace') this.step(-1);
        else if (e.code === 'ArrowRight') this.step(1);
      };
      window.addEventListener('keydown', onKey, true);
      this.offs.push(() => window.removeEventListener('keydown', onKey, true));
      this.closeKey = () => window.removeEventListener('keydown', onKey, true);
    }
    this.render();
  }

  private closeKey = () => {};

  private step(d: number) {
    const to = this.at + d;
    if (to < 0) return;
    sound.click();
    if (to >= this.queue.length) {
      const f = this.final;
      this.close();
      f?.act();
      return;
    }
    this.at = to;
    this.render();
  }

  private render() {
    const back = this.back!;
    back.dataset.mode = 'card';
    clear(back);
    const e = this.queue[this.at];
    const last = this.at === this.queue.length - 1;
    const color = e.stage < 0 ? 'var(--gold)' : POST_INFO[TUTO_STAGES[e.stage].post].color;
    back.append(
      h(
        'div',
        { class: 'tc-wrap', style: { '--role': color } },
        renderCard(e),
        h(
          'div',
          { class: 'tc-foot' },
          this.queue.length > 1 ? h('div', { class: 'tc-dots' }, ...this.queue.map((_, i) => h('span', { class: i === this.at ? 'on' : i < this.at ? 'past' : '' }))) : h('div'),
          h(
            'div',
            { class: 'row', style: { gap: '8px' } },
            this.at > 0 ? h('button', { class: 'btn ghost', onclick: () => this.step(-1) }, '← Précédent') : null,
            h('button', { class: 'btn primary', onclick: () => this.step(1) }, last ? (this.final?.label ?? 'J’ai compris') : 'Suivant →', h('kbd', null, 'Entrée')),
          ),
        ),
      ),
    );
    back.querySelector<HTMLElement>('.tc-body')?.scrollTo(0, 0);
  }

  private close() {
    this.closeKey();
    this.back?.remove();
    this.back = null;
    this.queue = [];
    this.final = null;
    this.pause(false);
  }

  private pause(on: boolean) {
    if (!this.ended) net.send({ t: 'tpause', on });
  }

  // ── Carnet : toutes les fiches déjà vues ──────────────────
  private journal(): Entry[] {
    const out = welcomeEntries();
    for (let i = 0; i <= this.stage; i++) {
      out.push(introEntry(i));
      // En scène, pas de missions : la fiche du rôle sert de référence.
      if (TUTO_STAGES[i].scene) {
        if (i < this.stage || this.ended) out.push(outroEntry(i));
        continue;
      }
      const upto = i < this.stage ? TUTO_STAGES[i].missions.length - 1 : this.ended ? TUTO_STAGES[i].missions.length - 1 : Math.max(0, seen.mission);
      for (let m = 0; m <= upto; m++) out.push(missionEntry(i, m));
      if (i < this.stage || this.ended) out.push(outroEntry(i));
    }
    return out;
  }

  openJournal() {
    if (this.back) return;
    sound.click();
    const back = h('div', { class: 'modal-back tc-back' });
    back.dataset.mode = 'journal';
    this.back = back;
    document.body.append(back);
    this.pause(true);
    const entries = this.journal();
    const close = () => {
      window.removeEventListener('keydown', onKey, true);
      back.remove();
      this.back = null;
      this.pause(false);
    };
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.code === 'Escape' || (e.code === 'KeyH' && !e.repeat)) close();
    };
    window.addEventListener('keydown', onKey, true);
    this.offs.push(() => window.removeEventListener('keydown', onKey, true));
    back.addEventListener('pointerdown', (e) => e.target === back && close());
    // On ouvre sur la fiche la plus récente.
    fillBrowser(back, 'Carnet de l’entraînement', 'H', entries, entries.length - 1, close);
  }
}

/** Fiches entières de l'entraînement, dans l'ordre, pour le wiki. */
export function allEntries(): Entry[] {
  const out = welcomeEntries(true);
  TUTO_STAGES.forEach((st, i) => out.push(introEntry(i), ...st.missions.map((_, m) => missionEntry(i, m)), outroEntry(i)));
  const group = '🛠 Pour aller plus loin';
  out.push(...WIKI_CARDS.map((card, i) => ({ stage: -1, group, kicker: `Pour aller plus loin · ${i + 1}/${WIKI_CARDS.length}`, card })));
  return out.map((e) => ({ ...e, full: true }));
}

/** Fenêtre de lecture (carnet, wiki) : titres des fiches par rôle à gauche, fiche choisie à droite. */
export function fillBrowser(back: HTMLElement, title: string, key: string, entries: Entry[], start: number, close: () => void) {
  const list = h('div', { class: 'tcj-list' });
  const view = h('div', { class: 'tcj-view' });
  const open = (i: number) => {
    clear(view);
    view.append(renderCard(entries[i]));
    view.scrollTo(0, 0);
    list.querySelectorAll('button').forEach((b, j) => b.classList.toggle('on', j === i));
  };
  let group = '';
  entries.forEach((e, i) => {
    const info = e.stage < 0 ? null : POST_INFO[TUTO_STAGES[e.stage].post];
    const label = e.group ?? (info ? `${info.emoji} ${info.name}` : '🦊 Bienvenue');
    if (label !== group) {
      group = label;
      list.append(h('div', { class: 'tcj-group', style: { color: info?.color ?? 'var(--gold)' } }, label));
    }
    list.append(h('button', { class: 'tcj-item', onclick: () => (sound.click(), open(i)) }, e.card.title));
  });
  back.append(
    h(
      'div',
      { class: 'tcj panel' },
      h('div', { class: 'tcj-head' }, h('h2', null, title), h('button', { class: 'btn small ghost', onclick: () => close() }, 'Fermer ', h('kbd', null, key))),
      h('div', { class: 'tcj-main' }, list, view),
    ),
  );
  open(start);
  list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
}
