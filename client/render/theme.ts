// Palette et apparences.
import { CHANNELS, KEY_COLORS } from '../../shared/constants';

export const C = {
  // Plan (éditeur)
  bpBg0: '#0e2d52',
  bpBg1: '#0a2140',
  bpGrid: 'rgba(120, 180, 255, 0.07)',
  bpGrid2: 'rgba(120, 180, 255, 0.14)',
  bpInk: '#e3f0ff',
  bpInkDim: 'rgba(227, 240, 255, 0.55)',
  bpWall: 'rgba(214, 233, 255, 0.92)',
  bpHatch: 'rgba(40, 90, 150, 0.55)',
  bpGlass: '#8fe3ff',
  bpOut: '#08182f',
  // Brouillard (plan sombre pendant le casse)
  fogBg: '#060d1b',
  fogIn: '#0a1628',
  fogGrid: 'rgba(90, 140, 220, 0.06)',
  fogWall: '#10243f',
  fogWallLine: '#3a6aa3',
  fogGlass: '#2f7fa3',
  // Scène éclairée
  wallTop: '#262b37',
  wallEdge: '#5d6883',
  wallDark: '#171a22',
  asphalt: '#1b1e24',
  sidewalk: '#3a3e47',
  // Sécurité
  laser: '#ff2e4d',
  laserCore: '#ffd6dc',
  camCone: 'rgba(255, 60, 90, 0.20)',
  flash: 'rgba(255, 236, 170, 0.34)',
  alarm: '#ff2e4d',
  gold: '#ffcc4d',
  diamond: '#8ff0ff',
};

export const CH_COLORS = CHANNELS.map((c) => c.color);
export const KEY_COLS = KEY_COLORS.map((k) => k.color);

export interface Look {
  name: string;
  hat: 'beanie' | 'cap' | 'beret' | 'balaclava' | 'fedora' | 'bandana' | 'headphones' | 'tophat';
  c1: string;
  c2: string;
  skin: string;
}

export const LOOKS: Look[] = [
  { name: 'Le Chat', hat: 'beanie', c1: '#23262f', c2: '#ff5a5f', skin: '#f0c4a0' },
  { name: 'La Fouine', hat: 'cap', c1: '#2f3e52', c2: '#e8e1cf', skin: '#d9a47c' },
  { name: 'Le Béret', hat: 'beret', c1: '#8a1f3a', c2: '#3a0b18', skin: '#f3cfb0' },
  { name: 'L’Ombre', hat: 'balaclava', c1: '#121318', c2: '#f0c8a0', skin: '#121318' },
  { name: 'Le Parrain', hat: 'fedora', c1: '#4f3827', c2: '#1b120c', skin: '#e0b28c' },
  { name: 'La Rouge', hat: 'bandana', c1: '#d8333f', c2: '#fff4f4', skin: '#8f5b3c' },
  { name: 'Le Hacker', hat: 'headphones', c1: '#6ef0c8', c2: '#1b2230', skin: '#c79471' },
  { name: 'Lupin', hat: 'tophat', c1: '#15161c', c2: '#c8a24a', skin: '#f5d6bb' },
];

/**
 * Couleurs de la sécurité, en « r, g, b » : caméras et lasers rouges d'ordinaire ; avec les couleurs adaptées au
 * daltonisme (options), caméras bleues et lasers ambre, pour ne plus les confondre.
 */
export const SEC = { camera: '255, 30, 60', cameraEdge: '255, 90, 120', laser: '255, 50, 80', laserGlow: '255, 60, 90', laserCore: '255, 220, 228' };
const SEC_RED = { ...SEC };
const SEC_CB = { camera: '60, 140, 255', cameraEdge: '120, 180, 255', laser: '255, 170, 0', laserGlow: '255, 190, 40', laserCore: '255, 244, 210' };
/** rgba d'une couleur de la sécurité. */
export const sec = (k: keyof typeof SEC, a: number) => `rgba(${SEC[k]}, ${a})`;
export function setColorblind(on: boolean) {
  Object.assign(SEC, on ? SEC_CB : SEC_RED);
}

/** Couleur du van de l'équipe. */
export const VAN_COLOR = '#ff7847';

export function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

export function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255,
    g = (n >> 8) & 255,
    b = n & 255;
  if (k >= 0) {
    r += (255 - r) * k;
    g += (255 - g) * k;
    b += (255 - b) * k;
  } else {
    r *= 1 + k;
    g *= 1 + k;
    b *= 1 + k;
  }
  return `rgb(${r | 0}, ${g | 0}, ${b | 0})`;
}
