// Serveur du jeu : fichiers statiques (dist/) + WebSocket /ws.
import { getPlan } from './plans';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import { GAME_NAME } from '../shared/constants';
import type { C2S } from '../shared/protocol';
import { POSTS, type Post } from '../shared/roles';
import { devLevelUp } from '../shared/talents';
import { deleteProgress, getProgress, setProgress } from './progress';
import { getStats } from './stats';
import { buyGear, GEAR_IDS, type GearId } from '../shared/gear';
import { buyPaint, buyVehicle, isVehicle, PAINT_IDS, type PaintId } from '../shared/cosmetics';
import { cleanName, Room, type SPlayer } from './room';

const PORT = Number(process.env.PORT) || 3000;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.webmanifest': 'application/manifest+json',
};

const rooms = new Map<string, Room>();

function newCode(): string {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += A[Math.floor(Math.random() * A.length)];
    if (!rooms.has(c)) return c;
  }
}

function parsePath(raw: string | undefined): string | null {
  try {
    return decodeURIComponent(new URL(raw ?? '/', 'http://x').pathname);
  } catch {
    return null;
  }
}

const server = http.createServer((req, res) => {
  const pathname = parsePath(req.url);
  if (pathname === null) {
    res.writeHead(400);
    res.end();
    return;
  }
  if (pathname === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }
  // Nombre de joueurs connectés dans une salle, affiché sur l'accueil.
  if (pathname === '/api/players') {
    let players = 0;
    for (const r of rooms.values()) for (const p of r.players.values()) if (p.ws) players++;
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ players }));
    return;
  }
  // Statistiques d'un bâtiment (mode développeur : carte des arrestations) : ?key=preset:…
  if (pathname === '/api/stats') {
    const key = new URL(req.url ?? '/', 'http://x').searchParams.get('key') ?? '';
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(getStats(key.slice(0, 80))));
    return;
  }
  // Plan d'un bâtiment de l'Atelier (vignette au salon) : ?id=…
  if (pathname === '/api/plan') {
    const id = new URL(req.url ?? '/', 'http://x').searchParams.get('id') ?? '';
    const plan = getPlan(id.slice(0, 40));
    res.writeHead(plan ? 200 : 404, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(plan ? plan.level : { error: 'Plan inconnu' }));
    return;
  }
  if (pathname === '/api/progress') {
    const profile = new URL(req.url ?? '/', 'http://x').searchParams.get('profile') ?? '';
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(getProgress(profile.slice(0, 64))));
    return;
  }
  // Mode développeur : niveau suivant d'un poste offert (son XP) : { profile, post, dev } → progression à jour, ou { error }.
  // Sinon, les niveaux se gagnent en mission.
  if (pathname === '/api/talent' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => {
      body += c;
      if (body.length > 1024) req.destroy();
    });
    req.on('end', () => {
      let msg: { profile?: unknown; post?: unknown; dev?: unknown } = {};
      try {
        msg = JSON.parse(body);
      } catch {}
      const profile = typeof msg.profile === 'string' ? msg.profile.slice(0, 64) : '';
      const post = msg.post as Post;
      const out = !profile || !POSTS.includes(post) ? 'Requête invalide' : msg.dev !== true ? 'L’XP se gagne en mission' : devLevelUp(getProgress(profile), post);
      res.writeHead(typeof out === 'string' ? 400 : 200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      if (typeof out === 'string') return res.end(JSON.stringify({ error: out }));
      setProgress(profile, out);
      for (const r of rooms.values()) r.refreshProgress(profile, out);
      res.end(JSON.stringify(out));
    });
    return;
  }
  // Marché noir, peintures et véhicules du van : { profile, kind: 'gear' | 'paint' | 'vehicle', id, dev } → progression à jour, ou { error }.
  if (pathname === '/api/buy' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => {
      body += c;
      if (body.length > 1024) req.destroy();
    });
    req.on('end', () => {
      let msg: { profile?: unknown; kind?: unknown; id?: unknown; dev?: unknown } = {};
      try {
        msg = JSON.parse(body);
      } catch {}
      const profile = typeof msg.profile === 'string' ? msg.profile.slice(0, 64) : '';
      const id = String(msg.id ?? '');
      const free = msg.dev === true;
      const out = !profile
        ? 'Requête invalide'
        : msg.kind === 'gear' && GEAR_IDS.includes(id as GearId)
          ? buyGear(getProgress(profile), id as GearId, free)
          : msg.kind === 'paint' && PAINT_IDS.includes(id as PaintId)
            ? buyPaint(getProgress(profile), id as PaintId, free)
            : msg.kind === 'vehicle' && isVehicle(id)
              ? buyVehicle(getProgress(profile), id, free)
              : 'Requête invalide';
      res.writeHead(typeof out === 'string' ? 400 : 200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      if (typeof out === 'string') return res.end(JSON.stringify({ error: out }));
      setProgress(profile, out);
      for (const r of rooms.values()) r.refreshProgress(profile, out);
      res.end(JSON.stringify(out));
    });
    return;
  }
  // Réinitialisation d'un joueur (mode développeur) : { profile } → sa progression est effacée.
  if (pathname === '/api/reset' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => {
      body += c;
      if (body.length > 1024) req.destroy();
    });
    req.on('end', () => {
      let msg: { profile?: unknown } = {};
      try {
        msg = JSON.parse(body);
      } catch {}
      const profile = typeof msg.profile === 'string' ? msg.profile.slice(0, 64) : '';
      if (profile) deleteProgress(profile);
      res.writeHead(profile ? 200 : 400, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(profile ? { ok: true } : { error: 'Requête invalide' }));
    });
    return;
  }
  if (!fs.existsSync(DIST)) {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(
      '<body style="font-family:sans-serif;background:#0b1020;color:#eee;padding:40px">' +
        `<h1>${GAME_NAME}</h1>` + '<p>Le client n’est pas compilé. Lancez <code>npm run play</code> (compile + serveur), ' +
        'ou <code>npm run dev</code> puis ouvrez <a style="color:#5cc8ff" href="http://localhost:5173">http://localhost:5173</a>.</p></body>',
    );
    return;
  }
  let file = path.normalize(path.join(DIST, pathname));
  if (!file.startsWith(DIST)) {
    res.writeHead(403);
    res.end();
    return;
  }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
  const ext = path.extname(file);
  const headers: Record<string, string> = { 'content-type': MIME[ext] ?? 'application/octet-stream' };
  if (file.includes(`${path.sep}assets${path.sep}`)) headers['cache-control'] = 'public, max-age=31536000, immutable';
  res.writeHead(200, headers);
  const stream = fs.createReadStream(file);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
});

server.on('clientError', (_err, socket) => {
  try {
    socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
  } catch {}
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });

server.on('upgrade', (req, socket, head) => {
  socket.on('error', () => {});
  if (parsePath(req.url) !== '/ws') {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

wss.on('connection', (ws: WebSocket & { alive?: boolean }) => {
  let room: Room | null = null;
  let player: SPlayer | null = null;
  ws.alive = true;
  ws.on('pong', () => (ws.alive = true));
  // Trame trop grosse, coupure brutale… : sans ce gestionnaire, le processus entier s'arrêterait.
  ws.on('error', () => {
    try {
      ws.terminate();
    } catch {}
  });
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
  ws.on('message', (data) => {
    try {
      let msg: C2S;
      try {
        msg = JSON.parse(String(data));
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return;
      if (msg.t === 'hello') {
        if (room) return; // une seule présentation par connexion
        const name = cleanName(str(msg.name, 64)) || 'Anonyme';
        const session = str(msg.session, 64) || Math.random().toString(36).slice(2);
        const profile = str(msg.profile, 64) || session;
        let r: Room | undefined;
        if (msg.create === true) {
          r = new Room(newCode(), msg.atelier === true ? 'atelier' : 'game', msg.tutorial === true);
          rooms.set(r.code, r);
          console.log(`[${r.kind === 'atelier' ? 'atelier' : 'salle'} ${r.code}] créé par ${name}`);
        } else {
          r = rooms.get(str(msg.room, 8).toUpperCase().trim());
          if (!r) {
            ws.send(JSON.stringify({ t: 'error', msg: 'Partie introuvable. Vérifiez le code.', fatal: true }));
            return;
          }
        }
        const look = Math.max(0, Math.min(7, Number(msg.look) | 0));
        const res = r.join(session, name, look, ws, msg.dev === true, profile, Number(msg.color) | 0);
        if (typeof res === 'string') {
          ws.send(JSON.stringify({ t: 'error', msg: res, fatal: true }));
          return;
        }
        room = r;
        player = res;
        if (r.tutorial) r.handle(res, { t: 'start' });
        return;
      }
      if (room?.closed) {
        room = null;
        player = null;
      }
      if (!room || !player) return;
      if (msg.t === 'leave') {
        const r = room,
          p = player;
        room = null;
        player = null;
        // Si la session a été reprise dans un autre onglet, ce n'est plus à nous de la supprimer.
        if (p.ws !== ws) return;
        if (r.leave(p, ws)) {
          rooms.delete(r.code);
          console.log(`[salle ${r.code}] dissoute (départ de l’hôte)`);
        }
        return;
      }
      room.handle(player, msg);
    } catch (e) {
      console.error('Erreur de traitement d’un message', e);
    }
  });
  ws.on('close', () => {
    try {
      if (room && player && !room.closed) room.disconnect(player, ws);
    } catch (e) {
      console.error('Erreur à la déconnexion', e);
    }
  });
});

// Filet de sécurité : une erreur inattendue est journalisée, les parties continuent.
process.on('uncaughtException', (e) => console.error('Erreur inattendue (le serveur continue) :', e));
process.on('unhandledRejection', (e) => console.error('Promesse rejetée :', e));

// Horloge de jeu (20 Hz) + ménage.
setInterval(() => {
  for (const r of rooms.values()) {
    try {
      r.tick();
    } catch (e) {
      console.error('Erreur tick', e);
    }
  }
}, 50);

setInterval(() => {
  const now = Date.now();
  for (const [code, r] of rooms) {
    const online = [...r.players.values()].some((p) => p.ws);
    if (!online && r.emptySince && now - r.emptySince > 10 * 60_000) {
      rooms.delete(code);
      console.log(`[salle ${code}] fermée (vide)`);
    }
    if (!r.players.size && !r.emptySince) r.emptySince = now;
  }
  for (const ws of wss.clients as Set<WebSocket & { alive?: boolean }>) {
    if (ws.alive === false) {
      ws.terminate();
      continue;
    }
    ws.alive = false;
    ws.ping();
  }
}, 20_000);

server.listen(PORT, () => {
  const ips = Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i!.address);
  console.log(`\n  🦊 ${GAME_NAME} — serveur prêt\n`);
  console.log(`  Local :   http://localhost:${PORT}`);
  for (const ip of ips) console.log(`  Réseau :  http://${ip}:${PORT}`);
  if (!fs.existsSync(DIST)) console.log('\n  (client non compilé : lancez « npm run build » ou utilisez « npm run dev »)');
  console.log('');
});
