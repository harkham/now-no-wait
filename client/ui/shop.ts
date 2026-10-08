// Marché noir : dépenser son butin. Du matériel pour le prochain casse (shared/gear.ts) et des peintures pour le van
// de l'équipe (shared/cosmetics.ts). Tout vient des registres : un objet ajouté là apparaît ici.
import { ownedPaints, PAINT_IDS, PAINTS_VAN, type PaintId } from '../../shared/cosmetics';
import { BAG_MAX, GEAR, GEAR_IDS } from '../../shared/gear';
import { fmtMoney } from '../../shared/scoring';
import { sound } from '../audio/sound';
import { rich } from '../game/tutocoach';
import { net } from '../net';
import { store } from '../store';
import { clear, h, modal, toast } from './dom';

/** Peinture que l'hôte veut pour son van (retenue dans le navigateur). */
export function savedPaint(): PaintId | null {
  try {
    const v = localStorage.getItem('ct.van');
    return v && PAINT_IDS.includes(v as PaintId) ? (v as PaintId) : null;
  } catch {
    return null;
  }
}

export function showShop() {
  const body = h('div', { class: 'shop' });
  let busy = false;
  const buy = async (kind: 'gear' | 'paint', id: string) => {
    busy = true;
    render();
    const err = await store.buy(kind, id);
    busy = false;
    if (err) {
      toast(err, 'warn');
      sound.error();
    } else sound.success();
    render();
  };
  const choose = (id: PaintId) => {
    try {
      localStorage.setItem('ct.van', id);
    } catch {}
    if (store.room && store.isHost) net.send({ t: 'van', id });
    sound.click();
    render();
  };
  const render = () => {
    const p = store.progress;
    const money = p.money;
    clear(body);
    const current = (store.room?.van as PaintId | undefined) ?? savedPaint() ?? 'orange';
    const owned = ownedPaints(p);
    body.append(
      h('div', { class: 'row talents-top' }, h('h2', null, 'Marché noir'), h('div', { class: 'talent-money display' }, store.dev ? '∞' : fmtMoney(money))),
      h('p', null, 'Le butin de vos casses se dépense ici. ', h('span', { class: 'muted' }, 'Le matériel part avec vous au prochain casse (un exemplaire de chaque) ; ce qui n’a pas servi revient dans votre sac.')),
      h('div', { class: 'kicker' }, 'Matériel'),
      h(
        'div',
        { class: 'shop-grid' },
        ...GEAR_IDS.map((id) => {
          const g = GEAR[id];
          const n = p.bag[id] ?? 0;
          const can = store.dev || money >= g.price;
          return h(
            'div',
            { class: 'shop-item panel' + (n ? ' owned' : '') },
            h('div', { class: 'shop-head' }, h('span', { class: 'shop-icon' }, g.icon), h('b', null, g.name), h('span', { class: 'mono muted' }, `${n} / ${BAG_MAX}`)),
            h('p', null, ...rich(g.desc)),
            h(
              'button',
              { class: 'btn small' + (can && n < BAG_MAX ? ' primary' : ''), disabled: busy || !can || n >= BAG_MAX, onclick: () => void buy('gear', id) },
              n >= BAG_MAX ? 'Sac plein' : store.dev ? 'Prendre · gratuit (dev)' : `Acheter · ${fmtMoney(g.price)}`,
            ),
          );
        }),
      ),
      h('div', { class: 'kicker' }, 'Peintures du van'),
      h('p', { class: 'muted small' }, 'L’hôte de la partie choisit la peinture du van de l’équipe parmi les siennes.'),
      h(
        'div',
        { class: 'paint-grid' },
        ...PAINT_IDS.map((id) => {
          const d = PAINTS_VAN[id];
          const mine = owned.includes(id);
          const can = store.dev || money >= d.price;
          return h(
            'div',
            { class: 'paint panel' + (current === id ? ' on' : '') },
            h('span', { class: 'paint-chip', style: { background: d.color } }),
            h('b', null, d.name),
            mine
              ? h('button', { class: 'btn small' + (current === id ? ' primary' : ''), disabled: current === id, onclick: () => choose(id) }, current === id ? 'Sur le van' : 'Choisir')
              : h('button', { class: 'btn small' + (can ? ' primary' : ''), disabled: busy || !can, onclick: () => void buy('paint', id) }, store.dev ? 'Gratuit (dev)' : fmtMoney(d.price)),
          );
        }),
      ),
    );
  };
  render();
  const offs = [store.on('profile', render), store.on('room', render)];
  void store.loadProgress();
  modal(body, { width: 'min(1100px, 96vw)', onClose: () => offs.forEach((o) => o()) });
}
