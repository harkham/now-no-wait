// Écran-titre à l'arrivée sur le site : le plan d'un bâtiment se trace, une caméra le balaie, puis
// le titre sort de l'ombre sous le faisceau d'une lampe torche. Un geste du joueur lance le jeu
// (et débloque le son, que les navigateurs refusent avant toute interaction).
import { GAME_NAME, GRID_H, GRID_W, TILE } from '../../shared/constants';
import { presetLevel } from '../../shared/presets';
import { sound } from '../audio/sound';
import { logo } from '../screens/home';
import { h } from './dom';

const SEEN = 'ct.intro';

/** L'intro n'est jouée qu'une fois par onglet, et jamais pour les navigateurs pilotés (tests). */
export function shouldShowIntro(): boolean {
  if (navigator.webdriver) return false;
  try {
    return !sessionStorage.getItem(SEEN);
  } catch {
    return true;
  }
}

// Chronologie (ms)
const T_PLAN = 150; // le plan commence à se tracer
const T_PLAN_END = 1500;
const T_CAM = 700; // la caméra s'allume
const T_TORCH = 1500; // la lampe torche cherche le titre
const T_LIGHTS = 3100; // la lumière se fait
const T_TAG = 3200;
const T_PROMPT = 3500;

export function showIntro(): Promise<void> {
  return new Promise((done) => {
    try {
      sessionStorage.setItem(SEEN, '1');
    } catch {
      /* navigation privée stricte : l'intro repassera, tant pis */
    }
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const touch = matchMedia('(pointer: coarse)').matches && !matchMedia('(pointer: fine)').matches;
    const canvas = h('canvas', { class: 'intro-canvas' }) as HTMLCanvasElement;
    const title = logo();
    title.className = 'intro-title logo';
    title.style.fontSize = '';
    const tag = h('p', { class: 'intro-tag' }, 'Dedans, on voit mal. Au van, on voit tout.');
    const prompt = h('p', { class: 'intro-prompt' }, touch ? 'Touchez l’écran pour commencer' : 'Appuyez sur une touche pour commencer');
    const el = h('div', { class: 'intro', role: 'dialog', 'aria-label': GAME_NAME }, canvas, h('div', { class: 'intro-center' }, title, tag, prompt), h('div', { class: 'intro-grain' }));
    document.body.appendChild(el);

    const ctx = canvas.getContext('2d')!;
    const plan = planSegments();
    const t0 = performance.now() - (reduced ? T_PROMPT : 0);
    let raf = 0;
    let leaving = false;
    let flashed = false;

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = innerWidth * dpr;
      canvas.height = innerHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    addEventListener('resize', resize);

    const frame = () => {
      raf = requestAnimationFrame(frame);
      const t = performance.now() - t0;
      drawScene(ctx, innerWidth, innerHeight, plan, t);
      // Titre : dans le noir, sauf sous le faisceau de la lampe ; puis pleine lumière.
      if (t < T_LIGHTS) {
        const k = Math.max(0, (t - T_TORCH) / (T_LIGHTS - T_TORCH));
        const x = -4 + 108 * easeInOut(k);
        const y = 50 + Math.sin(k * Math.PI * 3) * 16;
        const box = title.getBoundingClientRect();
        const r = t < T_TORCH ? 0 : box.height * (0.55 + 0.15 * Math.sin(k * Math.PI));
        title.style.setProperty('--mx', `${x}%`);
        title.style.setProperty('--my', `${y}%`);
        title.style.setProperty('--mr', `${r}px`);
        // Halo chaud de la lampe sur le plan, derrière les lettres.
        if (r > 0) {
          const lx = box.left + (box.width * x) / 100,
            ly = box.top + (box.height * y) / 100;
          const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, r * 2.2);
          g.addColorStop(0, 'rgba(255, 226, 150, 0.22)');
          g.addColorStop(1, 'rgba(255, 226, 150, 0)');
          ctx.fillStyle = g;
          ctx.fillRect(lx - r * 2.2, ly - r * 2.2, r * 4.4, r * 4.4);
          // Poussières qui dansent dans le faisceau
          for (let i = 0; i < 18; i++) {
            const a = i * 2.4 + t / (900 + i * 37);
            const d = r * (0.3 + ((i * 0.37) % 1) * 1.3);
            const px = lx + Math.cos(a) * d,
              py = ly + Math.sin(a * 1.3) * d * 0.7;
            ctx.fillStyle = `rgba(255, 238, 190, ${0.25 + 0.35 * Math.abs(Math.sin(t / 300 + i))})`;
            ctx.beginPath();
            ctx.arc(px, py, 0.8 + (i % 3) * 0.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else {
        if (!flashed) {
          flashed = true;
          el.classList.add('lit');
        }
        if (t < T_LIGHTS + 1100) {
          const box = title.getBoundingClientRect();
          flare(ctx, innerWidth, box.top + box.height * 0.52, (t - T_LIGHTS) / 1100);
        }
      }
      el.classList.toggle('tag-on', t >= T_TAG);
      el.classList.toggle('prompt-on', t >= T_PROMPT);
    };
    raf = requestAnimationFrame(frame);

    const go = (e: Event) => {
      if (leaving) return;
      e.preventDefault();
      // Par-dessus l'entraînement : les touches ne vont pas jusqu'au casse.
      e.stopPropagation();
      // L'animation ne se passe pas : on attend l'invitation à continuer.
      if (performance.now() - t0 < T_PROMPT) return;
      leaving = true;
      sound.unlock();
      sound.intro();
      el.classList.add('leaving');
      setTimeout(() => {
        cancelAnimationFrame(raf);
        removeEventListener('resize', resize);
        removeEventListener('keydown', go, true);
        el.remove();
        done();
      }, 900);
    };
    addEventListener('keydown', go, true);
    el.addEventListener('pointerdown', go);
  });
}

// ── Dessin ──────────────────────────────────────────────────

interface Plan {
  /** segments de mur [x1, y1, x2, y2] en cases, du centre vers l'extérieur */
  segs: number[][];
  vault: { x: number; y: number };
}

/** Contours des murs de la Forteresse, triés pour être tracés du cœur du bâtiment vers ses bastions. */
function planSegments(): Plan {
  const level = presetLevel('forteresse');
  const wall = (x: number, y: number) => x >= 0 && y >= 0 && x < GRID_W && y < GRID_H && level.tiles[y * GRID_W + x] === TILE.WALL;
  const segs: number[][] = [];
  for (let y = 0; y < GRID_H; y++)
    for (let x = 0; x < GRID_W; x++) {
      if (!wall(x, y)) continue;
      if (!wall(x, y - 1)) segs.push([x, y, x + 1, y]);
      if (!wall(x, y + 1)) segs.push([x, y + 1, x + 1, y + 1]);
      if (!wall(x - 1, y)) segs.push([x, y, x, y + 1]);
      if (!wall(x + 1, y)) segs.push([x + 1, y, x + 1, y + 1]);
    }
  const cx = GRID_W / 2,
    cy = GRID_H / 2;
  segs.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cy) - Math.hypot(b[0] - cx, b[1] - cy));
  const v = level.objects.find((o) => o.kind === 'vault')!;
  return { segs, vault: { x: v.x + 1, y: v.y + 1 } };
}

function drawScene(ctx: CanvasRenderingContext2D, W: number, H: number, plan: Plan, t: number) {
  // Fond : nuit bleutée, plus claire au centre.
  const bg = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) * 0.7);
  bg.addColorStop(0, '#0b1a33');
  bg.addColorStop(1, '#03060c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Lent travelling arrière sur le plan.
  const zoom = 1.1 - 0.1 * easeOut(Math.min(1, t / 4500));
  const s = Math.min(W / (GRID_W + 2), H / (GRID_H + 2)) * zoom;
  const ox = (W - GRID_W * s) / 2,
    oy = (H - GRID_H * s) / 2;
  const X = (x: number) => ox + x * s,
    Y = (y: number) => oy + y * s;
  // Une fois la lumière faite, le plan s'efface derrière le titre.
  const dim = t < T_LIGHTS ? 1 : Math.max(0.3, 1 - (t - T_LIGHTS) / 700);

  // Trame du papier
  const grid = Math.min(1, Math.max(0, (t - T_PLAN) / 600)) * 0.07 * dim;
  if (grid > 0) {
    ctx.strokeStyle = `rgba(111, 178, 255, ${grid})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= GRID_W; x++) {
      ctx.moveTo(X(x), Y(0));
      ctx.lineTo(X(x), Y(GRID_H));
    }
    for (let y = 0; y <= GRID_H; y++) {
      ctx.moveTo(X(0), Y(y));
      ctx.lineTo(X(GRID_W), Y(y));
    }
    ctx.stroke();
  }

  // Murs tracés au stylo, du cœur vers les bastions ; le dernier trait brille.
  const k = Math.min(1, Math.max(0, (t - T_PLAN) / (T_PLAN_END - T_PLAN)));
  const n = Math.floor(plan.segs.length * easeOut(k));
  ctx.lineCap = 'round';
  const walls = new Path2D();
  for (let i = 0; i < n; i++) {
    const [x1, y1, x2, y2] = plan.segs[i];
    walls.moveTo(X(x1), Y(y1));
    walls.lineTo(X(x2), Y(y2));
  }
  // Néon : halo large et doux, puis trait fin et vif.
  ctx.strokeStyle = `rgba(70, 150, 255, ${0.16 * dim})`;
  ctx.lineWidth = Math.max(4, s * 0.28);
  ctx.stroke(walls);
  ctx.shadowColor = 'rgba(111, 178, 255, 0.9)';
  ctx.shadowBlur = 10;
  ctx.strokeStyle = `rgba(150, 205, 255, ${0.9 * dim})`;
  ctx.lineWidth = Math.max(1.1, s * 0.05);
  ctx.stroke(walls);
  ctx.shadowBlur = 0;
  // Pointe du stylo qui trace
  if (k > 0 && k < 1) {
    const [x1, y1, x2, y2] = plan.segs[Math.max(0, n - 1)];
    const px = X((x1 + x2) / 2),
      py = Y((y1 + y2) / 2);
    const pg = ctx.createRadialGradient(px, py, 0, px, py, s * 0.9);
    pg.addColorStop(0, 'rgba(230, 245, 255, 0.95)');
    pg.addColorStop(0.2, 'rgba(140, 200, 255, 0.5)');
    pg.addColorStop(1, 'rgba(111, 178, 255, 0)');
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.arc(px, py, s * 0.9, 0, Math.PI * 2);
    ctx.fill();
  }

  // Le coffre, la cible, s'allume en or une fois le plan tracé.
  if (t > T_PLAN_END) {
    const a = Math.min(1, (t - T_PLAN_END) / 400) * (t < T_LIGHTS ? 1 : 0.15);
    const p = 0.6 + 0.4 * Math.sin(t / 260);
    ctx.strokeStyle = `rgba(255, 204, 77, ${a * p})`;
    ctx.lineWidth = Math.max(1.5, s * 0.08);
    ctx.shadowColor = 'rgba(255, 204, 77, 0.9)';
    ctx.shadowBlur = 14;
    ctx.strokeRect(X(plan.vault.x - 1), Y(plan.vault.y - 1), 2 * s, 2 * s);
    ctx.shadowBlur = 0;
  }

  // Caméra de surveillance qui balaie le plan, jusqu'à ce que la lumière se fasse.
  if (t > T_CAM && t < T_LIGHTS + 400) {
    const on = Math.min(1, (t - T_CAM) / 300) * (t > T_LIGHTS ? Math.max(0, 1 - (t - T_LIGHTS) / 400) : 1);
    // Caméra murale du hall ouest de la Forteresse, tournée vers le donjon.
    const cx = X(5.6),
      cy = Y(9.5);
    const ang = Math.sin((t - T_CAM) / 600) * 0.6;
    const R = s * 9;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
    g.addColorStop(0, `rgba(255, 48, 72, ${0.34 * on})`);
    g.addColorStop(1, 'rgba(255, 48, 72, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, R, ang - 0.45, ang + 0.45);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = `rgba(255, 80, 100, ${on})`;
    ctx.beginPath();
    ctx.arc(cx, cy, s * 0.18, 0, Math.PI * 2);
    ctx.fill();
  }

  // Laser qui clignote en travers du sanctuaire.
  if (t > T_CAM + 300 && t < T_LIGHTS) {
    const blink = Math.floor((t - T_CAM) / 320) % 3 !== 2;
    if (blink) {
      const ly = Y(8.5);
      ctx.strokeStyle = 'rgba(255, 60, 90, 0.9)';
      ctx.shadowColor = 'rgba(255, 40, 70, 1)';
      ctx.shadowBlur = 12;
      ctx.lineWidth = Math.max(1.5, s * 0.07);
      ctx.beginPath();
      ctx.moveTo(X(12), ly);
      ctx.lineTo(X(20), ly);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
  }

  // Obscurité autour du titre tant que la lumière n'est pas faite.
  if (t >= T_TORCH - 300 && t < T_LIGHTS + 600) {
    const a = t < T_LIGHTS ? Math.min(0.55, (t - T_TORCH + 300) / 600) : 0.55 * Math.max(0, 1 - (t - T_LIGHTS) / 500);
    ctx.fillStyle = `rgba(2, 4, 9, ${a})`;
    ctx.fillRect(0, 0, W, H);
  }
}

/** Reflet d'objectif : un trait de lumière horizontal qui traverse l'écran au moment de l'éclair. */
function flare(ctx: CanvasRenderingContext2D, W: number, y: number, k: number) {
  const a = Math.max(0, 1 - k);
  const half = (W / 2) * easeOut(Math.min(1, k * 2.5));
  const g = ctx.createLinearGradient(W / 2 - half, 0, W / 2 + half, 0);
  g.addColorStop(0, 'rgba(255, 210, 120, 0)');
  g.addColorStop(0.5, `rgba(255, 248, 225, ${a})`);
  g.addColorStop(1, 'rgba(255, 210, 120, 0)');
  ctx.fillStyle = g;
  ctx.shadowColor = 'rgba(255, 210, 120, 1)';
  ctx.shadowBlur = 18;
  ctx.fillRect(W / 2 - half, y - 2.5, half * 2, 5);
  ctx.shadowBlur = 0;
  const glow = ctx.createRadialGradient(W / 2, y, 0, W / 2, y, W * 0.45);
  glow.addColorStop(0, `rgba(255, 200, 90, ${0.5 * a})`);
  glow.addColorStop(1, 'rgba(255, 200, 90, 0)');
  ctx.save();
  ctx.translate(W / 2, y);
  ctx.scale(1, 0.16);
  ctx.translate(-W / 2, -y);
  ctx.fillStyle = glow;
  ctx.fillRect(0, y - W * 0.45, W, W * 0.9);
  ctx.restore();
}

function easeOut(k: number) {
  return 1 - Math.pow(1 - k, 3);
}

function easeInOut(k: number) {
  return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
}
