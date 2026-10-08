// Carte de fin de soirée, à partager : le nom de l'équipe, le butin, les casses réussis, les moments forts, les
// distinctions et les complices. Une image (PNG) à télécharger ou à copier.
import { GAME_NAME, PLAYER_COLORS } from "../../shared/constants";
import type { RoomState } from "../../shared/protocol";
import { fmtMoney, fmtTime } from "../../shared/scoring";
import { computeAwards } from "../screens/results";
import { avatar } from "./common";

const W = 1200,
  H = 630;

/** Les moments forts de la soirée, en une ligne chacun. */
export function highlights(room: RoomState): string[] {
  const out: string[] = [];
  const wins = room.history.filter((r) => r.heist.success);
  const fast = wins.reduce<(typeof wins)[number] | null>(
    (a, r) => (!a || r.heist.time < a.heist.time ? r : a),
    null,
  );
  if (fast)
    out.push(
      `⏱ Le plus rapide : ${fast.levelName} en ${fmtTime(fast.heist.time)}`,
    );
  const best = room.history.reduce<(typeof room.history)[number] | null>(
    (a, r) => (!a || r.total > a.total ? r : a),
    null,
  );
  if (best && best.total > 0)
    out.push(
      `💰 Le plus gros coup : ${fmtMoney(best.total)} (${best.levelName})`,
    );
  const arrests = room.history.reduce((a, r) => a + r.heist.arrests, 0);
  out.push(
    arrests
      ? `🚔 ${arrests} arrestation${arrests > 1 ? "s" : ""} dans la soirée`
      : "😇 Pas une seule arrestation de la soirée",
  );
  return out;
}

/** Dessine la carte de la soirée. */
export async function renderShareCard(
  room: RoomState,
): Promise<HTMLCanvasElement> {
  await document.fonts?.ready;
  const cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext("2d")!;
  // Fond : nuit bleu marine, trame de plan d'architecte, liseré doré
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#0b1426");
  bg.addColorStop(1, "#060a14");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "rgba(120, 180, 255, 0.06)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= W; x += 30) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
  }
  for (let y = 0; y <= H; y += 30) {
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
  }
  ctx.stroke();
  ctx.strokeStyle = "rgba(255, 204, 77, 0.6)";
  ctx.lineWidth = 3;
  ctx.strokeRect(18, 18, W - 36, H - 36);
  const text = (
    s: string,
    x: number,
    y: number,
    font: string,
    color: string,
    align: CanvasTextAlign = "left",
  ) => {
    ctx.font = font;
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.fillText(s, x, y);
  };
  const display = (px: number) => `${px}px "Bebas Neue", sans-serif`;
  const body = (px: number, w = 600) =>
    `${w} ${px}px "Space Grotesk Variable", sans-serif`;
  const date = new Date().toLocaleDateString("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  text(GAME_NAME.toUpperCase(), 56, 92, display(44), "#ffcc4d");
  text(`Soirée du ${date}`, 56, 128, body(20), "#9aa6bd");
  text(
    (room.crew || "L’équipe").toUpperCase(),
    56,
    226,
    display(92),
    "#ffffff",
  );
  const won = room.history.filter((r) => r.heist.success).length;
  text(fmtMoney(room.score), 56, 330, display(88), "#ffcc4d");
  text(
    `${won} casse${won > 1 ? "s" : ""} réussi${won > 1 ? "s" : ""} sur ${room.history.length}`,
    56,
    372,
    body(24, 700),
    "#e8eefb",
  );
  // Moments forts
  highlights(room).forEach((l, i) =>
    text(l, 56, 432 + i * 34, body(21), "#c7d2e6"),
  );
  // Distinctions (colonne de droite)
  text("DISTINCTIONS", 760, 92, display(30), "#9aa6bd");
  const awards = computeAwards(room.history).slice(0, 4);
  if (!awards.length)
    text("Rien à signaler… cette fois.", 760, 140, body(20), "#6b7690");
  awards.forEach((a, i) => {
    const y = 140 + i * 74;
    text(a.icon, 760, y + 8, body(34), "#ffcc4d");
    text(a.title, 812, y - 6, body(22, 800), "#ffffff");
    text(`${a.who} · ${a.desc}`, 812, y + 22, body(17), "#9aa6bd");
  });
  // Les complices
  const crew = room.players;
  crew.forEach((p, i) => {
    const x = 56 + i * 150,
      y = 580;
    ctx.drawImage(avatar(p.look, p.color, 56), x, y - 40, 56, 56);
    text(
      p.name,
      x + 64,
      y - 6,
      body(19, 700),
      PLAYER_COLORS[p.color]?.color ?? "#ffffff",
    );
  });
  text(
    "Jeu de braquage coopératif · en vocal",
    W - 56,
    H - 44,
    body(16),
    "#6b7690",
    "right",
  );
  return cv;
}
