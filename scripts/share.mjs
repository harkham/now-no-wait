// Lance le jeu ET ouvre un lien public pour jouer à distance avec des amis.
// Utilise cloudflared (sans compte) s'il est installé, sinon ngrok.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';

const PORT = process.env.PORT || '3000';
const win = process.platform === 'win32';
const children = [];

function has(cmd) {
  return spawnSync(win ? 'where' : 'which', [cmd], { stdio: 'ignore' }).status === 0;
}

function banner(url) {
  const line = '─'.repeat(Math.max(46, url.length + 8));
  console.log(`\n  ┌${line}┐`);
  console.log(`  │  🔗 Lien à envoyer à vos amis :${' '.repeat(line.length - 32)}│`);
  console.log(`  │     ${url}${' '.repeat(line.length - url.length - 5)}│`);
  console.log(`  └${line}┘\n`);
  console.log('  Créez une partie, puis « Copier le lien d’invitation » : il contiendra déjà cette adresse');
  console.log('  si vous ouvrez vous-même le jeu via le lien ci-dessus.\n');
}

if (!fs.existsSync('dist/index.html')) {
  console.log('Compilation du client…');
  const r = spawnSync('npx', ['vite', 'build'], { stdio: 'inherit', shell: win });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

children.push(spawn('npx', ['tsx', 'server/index.ts'], { stdio: 'inherit', env: { ...process.env, PORT }, shell: win }));

let shown = false;
if (has('cloudflared')) {
  console.log('Ouverture d’un tunnel Cloudflare…');
  const cf = spawn('cloudflared', ['tunnel', '--no-autoupdate', '--url', `http://localhost:${PORT}`]);
  children.push(cf);
  const onData = (d) => {
    const m = String(d).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
    if (m && !shown) {
      shown = true;
      banner(m[0]);
    }
  };
  cf.stdout.on('data', onData);
  cf.stderr.on('data', onData);
} else if (has('ngrok')) {
  console.log('Ouverture d’un tunnel ngrok…');
  const ng = spawn('ngrok', ['http', PORT, '--log=stdout'], { stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(ng);
  let err = '';
  ng.stdout.on('data', (d) => (err += String(d)));
  ng.stderr.on('data', (d) => (err += String(d)));
  const t0 = Date.now();
  const poll = async () => {
    try {
      const r = await fetch('http://127.0.0.1:4040/api/tunnels');
      const j = await r.json();
      const url = j.tunnels?.find((t) => t.public_url?.startsWith('https'))?.public_url;
      if (url) return banner(url);
    } catch {}
    if (Date.now() - t0 > 15000) {
      console.log('\n⚠️  ngrok n’a pas pu ouvrir de tunnel.');
      if (/authtoken|authentication/i.test(err)) console.log('   Créez un compte gratuit sur https://ngrok.com puis : ngrok config add-authtoken <votre-jeton>');
      console.log('   Le jeu reste accessible en local : http://localhost:' + PORT + '\n');
      return;
    }
    setTimeout(poll, 600);
  };
  setTimeout(poll, 1200);
} else {
  console.log('\nℹ️  Pour un lien public, installez cloudflared (gratuit, sans compte) :');
  console.log('   macOS : brew install cloudflared   ·   autres : https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/');
  console.log('   puis relancez « npm run share ». En attendant, le jeu tourne sur http://localhost:' + PORT + '\n');
}

const stop = () => {
  for (const c of children) c.kill();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
