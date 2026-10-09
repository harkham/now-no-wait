// Atelier : éditeur collaboratif + palette + inspecteur + tests et sauvegarde du plan.
import { CAMERA_SWEEPS, CHANNELS, COSTS, DECOR_TYPES, KEY_COLORS, PAINTS, PLAYER_COLORS, SCORE, VALUABLE_TYPES } from '../../shared/constants';
import { levelCost, levelIssues } from '../../shared/level';
import { PRESETS } from '../../shared/presets';
import type { HeistInfo } from '../../shared/protocol';
import { fmtMoney } from '../../shared/scoring';
import { levelSeason, SEASON_IDS, SEASONS } from '../../shared/season';
import { levelWeather, WEATHER_IDS, WEATHERS } from '../../shared/weather';
import { EVENING_PICKS, eveningLabel, levelEvening } from '../../shared/evenings';
import type { LObj } from '../../shared/types';
import { sound } from '../audio/sound';
import { Editor, KIND_LABEL, TOOLS, type ToolId } from '../game/editor';
import { HeistView } from '../game/heistview';
import { isTyping } from '../game/input';
import { leaveRoom, type Screen } from '../main';
import { net } from '../net';
import { Stage } from '../render/stage';
import { store } from '../store';
import { clear, h, modal, seg, toast } from '../ui/dom';
import { emblem, icon, soundButton } from '../ui/common';

const DIR_ARROWS = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'];
const COMPASS_ORDER = [5, 6, 7, 4, -1, 0, 3, 2, 1];

export class DesignScreen implements Screen {
  el: HTMLElement;
  private editor: Editor;
  private stage: Stage;
  private raf = 0;
  private t0 = performance.now();
  private last = performance.now();
  private offs: (() => void)[] = [];
  private titleEl: HTMLElement;
  private budgetEl: HTMLElement;
  private validEl: HTMLElement;
  private saveEl: HTMLElement;
  private palette: HTMLElement;
  private inspector: HTMLElement;
  private hint: HTMLElement;
  private floatR: HTMLElement;
  private body: HTMLElement;
  private testView: HeistView | null = null;
  private testCloseTimer = 0;
  private destroyed = false;
  private watchTest: string | null = null;
  private inspectorKey = '';

  constructor() {
    this.titleEl = h('div', { class: 't1', style: { color: PLAYER_COLORS[store.myColor].color } });
    this.budgetEl = h('div', { class: 'budget' });
    this.validEl = h('div', { class: 'validate-box' });
    this.saveEl = h('div');
    this.palette = h('div', { class: 'd-palette panel scroll' });
    this.inspector = h('div', { class: 'd-inspector panel scroll' });
    this.hint = h('div', { class: 'd-hint' });
    this.floatR = h('div', { class: 'd-float right' });
    const canvasBox = h('div', { class: 'd-canvas' }, this.hint, this.floatR);
    this.body = h('div', { class: 'd-body', style: { position: 'relative' } }, this.palette, canvasBox, this.inspector);
    const room = store.room!;
    this.el = h(
      'div',
      { class: 'screen design' },
      h(
        'div',
        { class: 'd-top' },
        h(
          'div',
          { class: 'd-title' },
          emblem(40),
          h(
            'div',
            null,
            this.titleEl,
            h('div', { class: 't2' }, 'Atelier · dessinez, testez, sauvegardez'),
          ),
        ),
        h('div', { class: 'grow' }),
        this.budgetEl,
        this.validEl,
        this.saveEl,
        soundButton(),
        h('button', { class: 'btn small ghost', 'data-tip': 'Quitter l’Atelier', onclick: () => leaveRoom() }, icon('exit')),
      ),
      this.body,
    );
    this.stage = new Stage(canvasBox, { l: 14, r: 14, t: 14, b: 50 });
    this.editor = new Editor(this.stage, store.level!);
    this.stage.onResize = () => this.editor.onResize();
    this.editor.onChange = () => this.refresh();
    (window as unknown as { __editor: Editor }).__editor = this.editor;
    this.offs.push(
      store.on('level', () => {
        if (store.level && store.level !== this.editor.level) this.editor.setLevel(store.level);
        else this.editor.rebuildWorld();
        this.refresh();
      }),
      store.on('room', () => {
        this.refreshTop();
        this.renderInspector();
        this.checkOrphanTest();
      }),
      store.on('heist', () => this.onHeistInfo()),
      net.on('snap', (m) => {
        if (m.h !== this.watchTest) return;
        const seen = new Set<string>();
        for (const p of m.s.p) {
          seen.add(p.id);
          const rp = store.room?.players.find((q) => q.id === p.id);
          const prev = this.editor.testers.get(p.id);
          this.editor.testers.set(p.id, { x: p.x, y: p.y, a: p.a, m: p.m, look: rp?.look ?? 0, color: rp?.color ?? store.myColor, name: rp?.name ?? '', walk: prev?.walk ?? 0 });
        }
        for (const id of [...this.editor.testers.keys()]) if (!seen.has(id)) this.editor.testers.delete(id);
      }),
      net.on('hend', (m) => {
        if (m.h === this.watchTest) {
          this.watchTest = null;
          this.editor.testers.clear();
        }
      }),
    );
    const onKey = (e: KeyboardEvent) => this.onKey(e);
    window.addEventListener('keydown', onKey);
    this.offs.push(() => window.removeEventListener('keydown', onKey));
    this.buildPalette();
    this.refresh();
    this.onHeistInfo();
    this.raf = requestAnimationFrame(() => this.loop());
    sound.music('design');
    this.intro();
  }

  /** Bandeau d'ouverture de l'Atelier. */
  private intro() {
    const el = h(
      'div',
      { class: 'phase-intro' },
      h('div', { class: 'kicker' }, 'Sans chrono'),
      h('div', { class: 'pi-title' }, 'Atelier'),
      h('div', { class: 'pi-sub' }, 'Dessinez un bâtiment, réussissez-le une fois, sauvegardez-le : il rejoint la liste des niveaux.'),
    );
    this.body.append(el);
    setTimeout(() => el.classList.add('out'), 2600);
    setTimeout(() => el.remove(), 3300);
  }

  private loop() {
    this.raf = requestAnimationFrame(() => this.loop());
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (this.testView) return;
    this.editor.render((now - this.t0) / 1000, dt);
  }

  /** Suppression d'un plan sauvegardé, après confirmation. */
  private askDelete(key: string, name: string) {
    const close = modal(
      h(
        'div',
        null,
        h('h2', null, 'Supprimer le plan ?'),
        h('p', null, `« ${name} » ne sera plus jouable dans les parties. C’est définitif.`),
        h(
          'div',
          { class: 'row', style: { justifyContent: 'flex-end', marginTop: '18px' } },
          h('button', { class: 'btn', onclick: () => close() }, 'Annuler'),
          h(
            'button',
            {
              class: 'btn danger',
              onclick: () => {
                net.send({ t: 'delplan', key });
                close();
              },
            },
            icon('trash'),
            'Supprimer',
          ),
        ),
      ),
      { width: 'min(480px, 92vw)' },
    );
  }

  /** Nom sous lequel sauvegarder le plan (remplace un plan du même nom). */
  private askSave() {
    const input = h('input', { class: 'input', maxlength: 32, value: store.room?.plan.name ?? '', placeholder: 'Nom du plan', spellcheck: 'false' }) as HTMLInputElement;
    const close = modal(
      h(
        'div',
        null,
        h('h2', null, 'Sauvegarder le plan'),
        h('p', null, 'Il sera jouable dans toutes les parties lancées sur ce serveur. Un plan du même nom sera remplacé.'),
        input,
        h(
          'div',
          { class: 'row', style: { justifyContent: 'flex-end', marginTop: '18px' } },
          h('button', { class: 'btn', onclick: () => close() }, 'Annuler'),
          h(
            'button',
            {
              class: 'btn primary',
              onclick: () => {
                net.send({ t: 'save', name: input.value });
                close();
              },
            },
            icon('save'),
            'Sauvegarder',
          ),
        ),
      ),
      { width: 'min(480px, 92vw)' },
    );
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        net.send({ t: 'save', name: input.value });
        close();
      }
    });
    setTimeout(() => input.focus(), 30);
  }

  // ── Palette ────────────────────────────────────────────
  private buildPalette() {
    clear(this.palette);
    let group = '';
    let box: HTMLElement | null = null;
    for (const t of TOOLS) {
      if (t.group !== group) {
        group = t.group;
        box = h('div', { class: 'tgroup' }, h('div', { class: 'tgroup-title' }, group));
        this.palette.append(box);
      }
      const b = h(
        'button',
        { class: 'tool' + (this.editor.tool === t.id ? ' on' : ''), dataset: { tool: t.id }, style: t.color ? { '--tool-c': t.color } : undefined },
        h('span', { class: 'ti' }, icon(t.icon)),
        h('span', null, t.label),
        h('span', { class: 'tc' }, t.cost ? `${t.cost}` : '', h('span', { class: 'tk' }, t.key)),
      );
      b.setAttribute('data-tip', `<b>${t.label}</b>${t.cost ? ` — ${t.cost} crédits` : ''}<br>${t.desc}`);
      b.addEventListener('click', () => {
        this.editor.setTool(t.id);
        sound.click();
      });
      box!.append(b);
    }
    this.palette.append(
      h(
        'div',
        { class: 'insp-desc', style: { marginTop: 'auto', fontSize: '11.5px', color: 'var(--dim)' } },
        'L’entrée, le coffre et les 3 objets de valeur se déplacent avec l’outil Sélection.',
      ),
    );
  }

  private refreshPalette() {
    for (const el of this.palette.querySelectorAll<HTMLElement>('.tool')) {
      const id = el.dataset.tool as ToolId;
      el.classList.toggle('on', id === this.editor.tool);
      const cost = COSTS[id] ?? 0;
      const left = (store.room?.settings.budget ?? 100) - levelCost(this.editor.level);
      el.classList.toggle('dis', cost > left);
    }
  }

  // ── Barre du haut ──────────────────────────────────────
  private refreshTop() {
    const room = store.room;
    if (!room) return;
    const budget = room.settings.budget;
    const used = levelCost(this.editor.level);
    clear(this.budgetEl);
    this.budgetEl.append(
      h('div', { class: 'bl' }, h('span', null, 'Budget sécurité'), h('b', null, `${used} / ${budget}`)),
      h('div', { class: 'bar' + (used >= budget ? ' full' : '') }, h('i', { style: { width: `${Math.min(100, (used / budget) * 100)}%` } })),
    );
    this.titleEl.textContent = room.plan.name || 'Nouveau plan';
    // Validation
    const tp = room.plan;
    clear(this.validEl);
    const validated = tp.validated === tp.version;
    const chip = validated
      ? h('span', { class: 'chip good', 'data-tip': 'Un casse réussi a validé cette version exacte du plan.' }, icon('check'), 'Plan réussi')
      : tp.validated >= 0
        ? h('span', { class: 'chip warn', 'data-tip': 'Le plan a changé depuis le dernier test réussi : relancez un test.' }, 'Modifié depuis le test')
        : h('span', { class: 'chip bad', 'data-tip': 'Réussissez un casse de ce plan pour pouvoir le sauvegarder.' }, 'Plan non testé');
    const testers = tp.testers;
    let btn: HTMLElement;
    if (testers.length && !testers.includes(store.me)) {
      const names = testers.map((id) => room.players.find((p) => p.id === id)?.name ?? '?').join(', ');
      btn = h('button', { class: 'btn small', 'data-tip': 'Rejoindre le test en cours', onclick: () => net.send({ t: 'test', action: 'join' }) }, icon('play'), `${names} teste…`);
    } else
      btn = h(
        'button',
        {
          class: 'btn small good',
          'data-tip': 'Lancez un casse de votre plan. S’il réussit, vous pourrez le sauvegarder.',
          onclick: () => {
            sound.click();
            net.send({ t: 'test', action: 'start' });
          },
        },
        icon('play'),
        'Tester le plan',
      );
    this.validEl.append(chip, btn);
    // Sauvegarde
    clear(this.saveEl);
    this.saveEl.append(
      h(
        'button',
        {
          class: 'btn small' + (validated ? ' primary' : ''),
          disabled: !validated,
          'data-tip': validated ? 'Ajouter ce plan à la liste des niveaux' : 'Réussissez d’abord un test de cette version',
          onclick: () => {
            sound.click();
            this.askSave();
          },
        },
        icon('save'),
        'Sauvegarder',
      ),
    );
    this.refreshPalette();
  }

  // ── Inspecteur ─────────────────────────────────────────
  private refresh() {
    this.refreshTop();
    this.renderInspector();
    this.renderHint();
    this.renderFloat();
  }

  private renderFloat() {
    clear(this.floatR);
    const ed = this.editor;
    const weather = levelWeather(ed.level);
    const season = levelSeason(ed.level);
    const evening = levelEvening(ed.level);
    const nextEvening = EVENING_PICKS[(EVENING_PICKS.indexOf(evening) + 1) % EVENING_PICKS.length];
    this.floatR.append(
      h(
        'button',
        {
          class: 'btn small' + (ed.sim ? ' primary' : ''),
          'data-tip': 'Animer les rondes, caméras et lasers',
          onclick: () => {
            ed.sim = !ed.sim;
            sound.click();
            this.renderFloat();
          },
        },
        icon(ed.sim ? 'pause' : 'play'),
        'Simulation',
      ),
      h(
        'button',
        {
          class: 'btn small' + (ed.preview ? ' primary' : ''),
          'data-tip': 'Aperçu tel que les cambrioleurs le verront <kbd>Espace</kbd>',
          onclick: () => {
            ed.preview = !ed.preview;
            sound.click();
            this.renderFloat();
            this.renderHint();
          },
        },
        icon('moon'),
        'Aperçu',
      ),
      // Météo du plan : de nuit ou en plein jour (de jour, la lampe torche est sans objet)
      h(
        'button',
        {
          class: 'btn small',
          'data-tip': `Météo du bâtiment · ${WEATHERS[weather].desc} Clic : ${WEATHERS[WEATHER_IDS[(WEATHER_IDS.indexOf(weather) + 1) % WEATHER_IDS.length]].name.toLowerCase()}.`,
          onclick: () => {
            const next = WEATHER_IDS[(WEATHER_IDS.indexOf(weather) + 1) % WEATHER_IDS.length];
            ed.send({ t: 'weather', weather: next }, [{ t: 'weather', weather }]);
            sound.click();
          },
        },
        `${WEATHERS[weather].icon} ${WEATHERS[weather].name}`,
      ),
      // Saison du plan : le décor (arbres, sols, toits, ce qui tombe du ciel), sans effet sur les règles
      h(
        'button',
        {
          class: 'btn small',
          'data-tip': `Saison du bâtiment · ${SEASONS[season].desc} Clic : ${SEASONS[SEASON_IDS[(SEASON_IDS.indexOf(season) + 1) % SEASON_IDS.length]].name.toLowerCase()}.`,
          onclick: () => {
            const next = SEASON_IDS[(SEASON_IDS.indexOf(season) + 1) % SEASON_IDS.length];
            ed.send({ t: 'season', season: next }, [{ t: 'season', season }]);
            sound.click();
          },
        },
        `${SEASONS[season].icon} ${SEASONS[season].name}`,
      ),
      // Soirée du plan : rien, ou un imprévu (panne de courant, garde zélé, relève de la garde) à chaque casse
      h(
        'button',
        {
          class: 'btn small',
          'data-tip': `Soirée du bâtiment · ${eveningLabel(evening).desc} Clic : ${eveningLabel(nextEvening).name.toLowerCase()}.`,
          onclick: () => {
            ed.send({ t: 'evening', evening: nextEvening }, [{ t: 'evening', evening }]);
            sound.click();
          },
        },
        `${eveningLabel(evening).icon} ${evening === 'normal' ? 'Soirée' : eveningLabel(evening).name}`,
      ),
      h('button', { class: 'btn small icon', 'data-tip': 'Annuler <kbd>Ctrl</kbd>+<kbd>Z</kbd>', onclick: () => ed.undo() }, icon('undo')),
    );
  }

  private renderHint() {
    const ed = this.editor;
    clear(this.hint);
    const k = (s: string) => h('kbd', null, s);
    if (ed.preview) {
      this.hint.append(h('span', null, h('b', null, `Aperçu de ${WEATHERS[levelWeather(ed.level)].name.toLowerCase()}`), ' — sans le brouillard'), h('span', null, k('Espace'), ' revenir au plan'));
      return;
    }
    if (ed.routeEdit) {
      this.hint.append(
        h('span', null, h('b', { style: { color: '#ffd166' } }, 'Ronde du garde')),
        h('span', null, 'Clic : ajouter une étape'),
        h('span', null, 'Clic droit : retirer la dernière'),
        h('span', null, k('Entrée'), ' terminer'),
      );
      return;
    }
    const t = TOOLS.find((x) => x.id === ed.tool)!;
    const bits: (HTMLElement | string)[] = [h('span', null, h('b', null, t.label))];
    if (['wall', 'glass', 'door', 'paint', 'erase'].includes(t.id)) bits.push(h('span', null, 'Glisser : tracer'), h('span', null, k('Maj'), ' ligne droite'));
    else if (t.id === 'select') bits.push(h('span', null, 'Clic : régler'), h('span', null, 'Glisser : déplacer'));
    else bits.push(h('span', null, 'Clic : poser'));
    if (['camera', 'laser', 'decor'].includes(t.id)) bits.push(h('span', null, k('R'), ' pivoter'));
    bits.push(h('span', null, 'Clic droit : effacer'), h('span', null, k('Espace'), ' aperçu'));
    this.hint.append(...bits);
  }

  private renderInspector() {
    const ed = this.editor;
    const o = ed.selectedObj;
    const key = JSON.stringify([o ?? null, ed.tool, ed.opts, ed.routeEdit, store.levelVersion, store.room?.catalog.length]);
    if (key === this.inspectorKey) return;
    this.inspectorKey = key;
    const box = this.inspector;
    const scroll = box.scrollTop;
    clear(box);
    if (o) box.append(...this.objectPanel(o));
    else box.append(...this.toolPanel(ed.tool));
    // Problèmes
    const issues = levelIssues(ed.level, (id) => ed.world.guards.find((g) => g.o.id === id)?.patrol.ok ?? true);
    if (issues.length) {
      box.append(
        h('div', { class: 'divider' }),
        h('div', { class: 'kicker' }, 'À vérifier'),
        h('div', { class: 'issues' }, ...issues.map((i) => h('div', { class: 'issue ' + i.severity }, i.severity === 'error' ? '⛔' : '⚠️', i.msg))),
      );
    }
    // Modèles
    box.append(
      h('div', { class: 'divider' }),
      h('div', { class: 'kicker' }, 'Partir d’un modèle'),
      h(
        'div',
        { class: 'presets' },
        ...[...PRESETS, ...(store.room?.catalog ?? []).filter((c) => c.key.startsWith('plan:')).map((c) => ({ key: c.key, name: c.name, mine: c.mine }))].map((p) => {
          const load = h(
            'button',
            {
              class: 'btn small',
              onclick: () => {
                const close = modal(
                  h(
                    'div',
                    null,
                    h('h2', null, 'Remplacer le plan ?'),
                    h('p', null, `Le plan actuel sera remplacé par « ${p.name} » pour tout le monde. Vous pourrez ensuite le modifier.`),
                    h(
                      'div',
                      { class: 'row', style: { justifyContent: 'flex-end', marginTop: '18px' } },
                      h('button', { class: 'btn', onclick: () => close() }, 'Annuler'),
                      h(
                        'button',
                        {
                          class: 'btn primary',
                          onclick: () => {
                            net.send({ t: 'preset', key: p.key });
                            close();
                          },
                        },
                        'Remplacer',
                      ),
                    ),
                  ),
                  { width: 'min(480px, 92vw)' },
                );
              },
            },
            icon(p.key === 'vide' ? 'template' : p.key.startsWith('plan:') ? 'save' : 'map'),
            p.name,
          );
          if (!('mine' in p) || !p.mine) return load;
          return h('div', { class: 'preset-row' }, load, h('button', { class: 'btn small icon danger', 'data-tip': 'Supprimer ce plan', onclick: () => this.askDelete(p.key, p.name) }, icon('trash')));
        }),
      ),
    );
    box.scrollTop = scroll;
  }

  private tipsCard(): HTMLElement | null {
    try {
      if (localStorage.getItem('ct.tips') === '1') return null;
    } catch {}
    const step = (n: string, text: string) => h('div', { class: 'mini-step' }, h('div', { class: 'n' }, n), h('div', null, text));
    return h(
      'div',
      { class: 'tips-card' },
      h('div', { class: 'kicker', style: { color: 'var(--gold)' } }, 'Premiers pas'),
      step('1', 'Tracez des murs et des portes pour créer des pièces (outils 1 à 3).'),
      step('2', 'Protégez le coffre : gardes (cliquez pour tracer leur ronde), caméras, lasers.'),
      step('3', 'Ajoutez des mécanismes : un terminal ou un levier qui ouvre une grille…'),
      step('4', 'Testez votre plan : une fois réussi, sauvegardez-le pour y jouer en partie.'),
      h(
        'button',
        {
          class: 'btn small',
          onclick: () => {
            try {
              localStorage.setItem('ct.tips', '1');
            } catch {}
            this.inspectorKey = '';
            this.renderInspector();
          },
        },
        icon('check'),
        'Compris',
      ),
    );
  }

  private toolPanel(tool: ToolId): HTMLElement[] {
    const ed = this.editor;
    const t = TOOLS.find((x) => x.id === tool)!;
    const tips = this.tipsCard();
    const out: HTMLElement[] = [
      ...(tips ? [tips] : []),
      h(
        'div',
        { class: 'insp-title' },
        h('div', { class: 'ti' }, icon(t.icon)),
        h('div', null, h('div', { class: 'nm' }, t.label), h('div', { class: 'ds' }, t.cost ? `${t.cost} crédits` : 'Gratuit')),
      ),
      h('div', { class: 'insp-desc' }, t.desc),
    ];
    const o = ed.opts;
    const upd = (k: keyof typeof o, v: never) => {
      (o as unknown as Record<string, unknown>)[k] = v;
      sound.click();
      this.refresh();
    };
    switch (tool) {
      case 'paint':
        out.push(prop('Revêtement', seg(PAINTS.map((p, i) => ({ v: i, label: p })), o.paint, (v) => upd('paint', v as never))));
        break;
      case 'guard':
        out.push(
          prop('Vitesse', speedSeg(o.guardSpeed, (v) => upd('guardSpeed', v as never))),
          prop('Pause aux étapes', waitSeg(o.guardWait, (v) => upd('guardWait', v as never))),
          h('div', { class: 'insp-desc' }, 'Après l’avoir posé, cliquez sur la carte pour tracer sa ronde, étape par étape.'),
        );
        break;
      case 'camera':
        out.push(
          prop('Direction (au sol)', compass(o.camDir, (v) => upd('camDir', v as never))),
          prop('Balayage', sweepSeg(o.camSweep, (v) => upd('camSweep', v as never))),
          prop('Vitesse', seg([{ v: 0, label: 'Lente' }, { v: 1, label: 'Rapide' }], o.camSpeed, (v) => upd('camSpeed', v as never))),
          h('div', { class: 'insp-desc' }, 'Posée sur un mur, elle regarde automatiquement vers la pièce.'),
        );
        break;
      case 'laser':
        out.push(
          prop('Orientation', seg([{ v: false, label: '— Horizontal' }, { v: true, label: '| Vertical' }], o.laserVertical, (v) => upd('laserVertical', v as never))),
          prop('Mode', laserModeSeg(o.laserMode, (v) => upd('laserMode', v as never))),
          prop('Décalage', phaseSeg(o.laserPhase, (v) => upd('laserPhase', v as never))),
        );
        break;
      case 'gate':
      case 'plate':
      case 'lever':
      case 'terminal':
        out.push(prop('Circuit', chanSeg(o.channel, false, (v) => upd('channel', v as never))));
        break;
      case 'lockdoor':
      case 'keycard':
        out.push(prop('Couleur', colorSeg(o.keyColor, (v) => upd('keyColor', v as never))));
        break;
      case 'decor':
        out.push(
          prop('Meuble', seg(DECOR_TYPES.map((d, i) => ({ v: i, label: d })), o.decorType, (v) => upd('decorType', v as never))),
          prop('Rotation', seg([0, 1, 2, 3].map((r) => ({ v: r, label: `${r * 90}°` })), o.decorRot, (v) => upd('decorRot', v as never))),
        );
        break;
    }
    return out;
  }

  private objectPanel(o: LObj): HTMLElement[] {
    const ed = this.editor;
    const t = TOOLS.find((x) => x.id === o.kind);
    const cost = COSTS[o.kind] ?? 0;
    const set = (props: Record<string, unknown>) => ed.setProps(props);
    const out: HTMLElement[] = [
      h(
        'div',
        { class: 'insp-title' },
        h('div', { class: 'ti' }, icon(t?.icon ?? (o.kind === 'vault' ? 'vault' : o.kind === 'entry' ? 'entry' : 'diamond'))),
        h('div', null, h('div', { class: 'nm' }, KIND_LABEL[o.kind]), h('div', { class: 'ds' }, cost ? `${cost} crédits` : 'Gratuit')),
      ),
    ];
    switch (o.kind) {
      case 'entry':
        out.push(h('div', { class: 'insp-desc' }, 'Les cambrioleurs arrivent en van devant cette porte et doivent y ramener le butin. Glissez-la le long du mur d’enceinte.'));
        break;
      case 'vault':
        out.push(h('div', { class: 'insp-desc' }, 'Contient le diamant. En partie, il s’ouvre au cadran : 3 nombres à trouver, guidé par le Technicien. Pendant le test du plan, on le perce (7 s seul, presque deux fois moins à plusieurs). Il doit rester accessible.'));
        break;
      case 'valuable':
        out.push(
          h('div', { class: 'insp-desc' }, `Bonus de ${fmtMoney(SCORE.valuable)} pour les cambrioleurs. Placez-le en appât… là où ça fait mal.`),
          prop('Type', seg(VALUABLE_TYPES.map((v, i) => ({ v: i, label: v })), o.type, (v) => set({ type: v }))),
        );
        break;
      case 'guard': {
        const g = ed.world.guards.find((x) => x.o.id === o.id);
        out.push(
          prop('Vitesse', speedSeg(o.speed, (v) => set({ speed: v }))),
          prop('Pause aux étapes', waitSeg(o.wait, (v) => set({ wait: v }))),
          prop('Ronde', seg([{ v: true, label: '↻ Boucle' }, { v: false, label: '⇄ Aller-retour' }], o.loop, (v) => set({ loop: v }))),
          h(
            'div',
            { class: 'row' },
            h(
              'button',
              {
                class: 'btn small' + (ed.routeEdit === o.id ? ' primary' : ''),
                onclick: () => {
                  ed.routeEdit = ed.routeEdit === o.id ? null : o.id;
                  sound.click();
                  this.refresh();
                },
              },
              icon('route'),
              ed.routeEdit === o.id ? 'Terminer la ronde' : 'Tracer la ronde',
            ),
            o.route.length ? h('button', { class: 'btn small', onclick: () => ed.clearRoute() }, icon('x'), 'Effacer') : null,
          ),
          h(
            'div',
            { class: 'insp-desc' },
            o.route.length
              ? `${o.route.length} étape${o.route.length > 1 ? 's' : ''}${g && !g.patrol.ok ? ' — ⚠️ une étape est inaccessible, le garde reste immobile' : g ? ` · un tour en ${Math.round(g.patrol.total)} s` : ''}`
              : 'Sans ronde, le garde reste en faction et balaie du regard autour de sa direction.',
          ),
        );
        if (!o.route.length) out.push(prop('Regard', compass(o.dir, (v) => set({ dir: v }))));
        break;
      }
      case 'camera':
        out.push(
          prop('Direction', compass(o.dir, (v) => set({ dir: v }))),
          prop('Balayage', sweepSeg(o.sweep, (v) => set({ sweep: v }))),
          prop('Vitesse', seg([{ v: 0, label: 'Lente' }, { v: 1, label: 'Rapide' }], o.speed, (v) => set({ speed: v }))),
          prop('Circuit (coupure)', chanSeg(o.channel, true, (v) => set({ channel: v }))),
        );
        if (o.channel >= 0) out.push(prop('Logique', invertSeg(o.invert, 'Le circuit la coupe', 'Le circuit l’allume', (v) => set({ invert: v }))));
        break;
      case 'laser':
        out.push(
          prop('Orientation', seg([{ v: false, label: '— Horizontal' }, { v: true, label: '| Vertical' }], o.vertical, (v) => set({ vertical: v }))),
          prop('Mode', laserModeSeg(o.mode, (v) => set({ mode: v }))),
          prop('Décalage', phaseSeg(o.phase, (v) => set({ phase: v }))),
          prop('Circuit (coupure)', chanSeg(o.channel, true, (v) => set({ channel: v }))),
        );
        if (o.channel >= 0) out.push(prop('Logique', invertSeg(o.invert, 'Le circuit le coupe', 'Le circuit l’allume', (v) => set({ invert: v }))));
        break;
      case 'gate':
        out.push(prop('Circuit', chanSeg(o.channel, false, (v) => set({ channel: v }))), prop('Logique', invertSeg(o.invert, 'S’ouvre si actif', 'Se ferme si actif', (v) => set({ invert: v }))));
        break;
      case 'plate':
      case 'lever':
      case 'terminal':
        out.push(prop('Circuit', chanSeg(o.channel, false, (v) => set({ channel: v }))));
        break;
      case 'lockdoor':
      case 'keycard':
        out.push(prop('Couleur', colorSeg(o.color, (v) => set({ color: v }))));
        break;
      case 'decor':
        out.push(
          prop('Meuble', seg(DECOR_TYPES.map((d, i) => ({ v: i, label: d })), o.type, (v) => set({ type: v }))),
          prop('Rotation', seg([0, 1, 2, 3].map((r) => ({ v: r, label: `${r * 90}°` })), o.rot, (v) => set({ rot: v }))),
        );
        break;
    }
    if (!['entry', 'vault', 'valuable'].includes(o.kind))
      out.push(h('button', { class: 'btn small danger', onclick: () => ed.removeSelected() }, icon('trash'), 'Supprimer'));
    else out.push(h('div', { class: 'insp-desc', style: { color: 'var(--gold)' } }, 'Objectif obligatoire : glissez-le avec l’outil Sélection pour le déplacer.'));
    return out;
  }

  // ── Tests ──────────────────────────────────────────────
  private onHeistInfo() {
    for (const info of store.heists.values()) {
      if (info.mode !== 'test') continue;
      if (info.role === 'robber' && info.players.some((p) => p.id === store.me)) {
        if (this.testView?.info.id === info.id) continue;
        this.openTest(info);
      } else if (info.role === 'spectator') {
        this.watchTest = info.id;
      }
      store.heists.delete(info.id);
    }
  }

  private openTest(info: HeistInfo) {
    this.closeTest();
    this.watchTest = null;
    this.editor.testers.clear();
    const view = new HeistView(this.body, info, {
      onLeave: () => {
        net.send({ t: 'test', action: 'leave' });
        this.closeTest();
      },
      onEnded: () => {
        clearTimeout(this.testCloseTimer);
        this.testCloseTimer = window.setTimeout(() => {
          if (this.testView === view) this.closeTest();
        }, 3500);
      },
    });
    view.el.style.zIndex = '20';
    view.el.style.background = '#03060c';
    this.testView = view;
    sound.music('heist');
  }

  private closeTest() {
    clearTimeout(this.testCloseTimer);
    if (!this.testView || this.destroyed) return;
    this.testView.destroy();
    this.testView = null;
    this.stage.resize();
    this.editor.onResize();
    sound.music('design');
  }

  /** Après une coupure, le serveur a pu nous retirer du test : on ferme la vue devenue orpheline. */
  private checkOrphanTest() {
    const v = this.testView;
    const room = store.room;
    if (!v || !room || v.isEnded) return;
    if (!room.plan.testers.includes(store.me)) this.closeTest();
  }

  // ── Clavier ────────────────────────────────────────────
  private onKey(e: KeyboardEvent) {
    if (isTyping(e) || this.testView || document.querySelector('.modal-back')) return;
    const ed = this.editor;
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
      e.preventDefault();
      ed.undo();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Space') {
      e.preventDefault();
      ed.preview = !ed.preview;
      this.renderFloat();
      this.renderHint();
      return;
    }
    if (e.code === 'Escape' || e.code === 'Enter') {
      if (ed.routeEdit) ed.routeEdit = null;
      else if (e.code === 'Escape') {
        if (ed.selected) ed.selected = null;
        else ed.setTool('select');
      }
      this.refresh();
      return;
    }
    if (e.code === 'Delete' || e.code === 'Backspace') {
      ed.removeSelected();
      return;
    }
    if (e.code === 'KeyR') {
      ed.rotate();
      this.refresh();
      return;
    }
    const t = TOOLS.find((x) => x.code === e.code);
    if (t) {
      ed.setTool(t.id);
      sound.tick();
    }
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.testCloseTimer);
    this.offs.forEach((o) => o());
    this.testView?.destroy();
    this.testView = null;
    this.editor.destroy();
    this.stage.destroy();
    void toast;
  }
}

// ── Petits contrôles ─────────────────────────────────────
function prop(label: string, control: HTMLElement) {
  return h('div', { class: 'prop' }, h('div', { class: 'pl' }, label), control);
}

function compass(value: number, pick: (v: number) => void) {
  const el = h('div', { class: 'compass' });
  for (const d of COMPASS_ORDER) {
    if (d < 0) {
      el.append(h('button', { class: 'mid' }));
      continue;
    }
    const b = h('button', { class: d === value ? 'on' : '' }, DIR_ARROWS[d]);
    b.addEventListener('click', () => pick(d));
    el.append(b);
  }
  return el;
}

function speedSeg(v: number, pick: (v: number) => void) {
  return seg(
    [
      { v: 0, label: 'Lent' },
      { v: 1, label: 'Normal' },
      { v: 2, label: 'Rapide' },
    ],
    v,
    pick,
  );
}

function waitSeg(v: number, pick: (v: number) => void) {
  return seg([0, 1, 2, 3].map((x) => ({ v: x, label: `${x} s` })), v, pick);
}

function sweepSeg(v: number, pick: (v: number) => void) {
  return seg(CAMERA_SWEEPS.map((d, i) => ({ v: i, label: d ? `±${d}°` : 'Fixe' })), v, pick);
}

function laserModeSeg(v: number, pick: (v: number) => void) {
  return seg(
    [
      { v: 0, label: 'Fixe', tip: 'Toujours allumé (sauf circuit ou brouilleur)' },
      { v: 1, label: 'Lent', tip: 'Allumé 1,5 s, éteint 2 s' },
      { v: 2, label: 'Rapide', tip: 'Allumé 0,8 s, éteint 1,4 s' },
    ],
    v,
    pick,
  );
}

function phaseSeg(v: number, pick: (v: number) => void) {
  return seg(['0', '¼', '½', '¾'].map((l, i) => ({ v: i, label: l, tip: 'Décale le clignotement pour créer des rythmes' })), v, pick);
}

function chanSeg(v: number, allowNone: boolean, pick: (v: number) => void) {
  const opts: { v: number; label: string | Node; tip?: string }[] = [];
  if (allowNone) opts.push({ v: -1, label: 'Aucun' });
  CHANNELS.forEach((c, i) => opts.push({ v: i, label: h('span', { style: { color: v === i ? '#0b1020' : c.color } }, c.short), tip: `Circuit ${c.name}` }));
  return seg(opts, v, pick);
}

function colorSeg(v: number, pick: (v: number) => void) {
  return seg(
    KEY_COLORS.map((k, i) => ({ v: i, label: h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '5px' } }, h('span', { style: { width: '10px', height: '10px', borderRadius: '3px', background: k.color, display: 'inline-block' } }), k.name) })),
    v,
    pick,
  );
}

function invertSeg(v: boolean, a: string, b: string, pick: (v: boolean) => void) {
  return seg(
    [
      { v: false, label: a },
      { v: true, label: b },
    ],
    v,
    pick,
  );
}
