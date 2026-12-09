// Provedor IPTV de mentira (Xtream): MPEG-TS ao vivo em tempo real, com "soluços" de rede configuráveis.
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
const PORT = +process.env.PROVIDER_PORT || 18081;
const EVERY = +process.env.JITTER_EVERY_MS || 4000;   // de quanto em quanto tempo a rede "engasga"
const HOLD = +process.env.JITTER_HOLD_MS || 800;
const FILE = process.env.FILE || '';   // serve este .ts em loop (sem recodificar)
const PROFILE = process.env.PROFILE || '720p';   // 720p | 1080p50 | 1080i50 (entrelaçado, como canal de satélite)
const RATE = process.env.RATE || '';                 // ex.: 0.92 = o provedor entrega a 92% do tempo real
const RANDOM = process.env.JITTER_RANDOM === '1';     // soluços de duração e intervalo aleatórios      // quanto tempo o servidor segura os dados (depois solta tudo de uma vez)
const LIVE = [{ num: 1, name: 'Canal Teste', stream_id: 1, stream_icon: '', category_id: '1' }, { num: 2, name: 'Canal Dois', stream_id: 2, stream_icon: '', category_id: '1' }];
let open = 0;
const handler = (q, r) => {
  const u = new URL(q.url, 'http://x');
  if (process.env.HTTPS_PORT && u.pathname === '/player_api.php') r.setHeader('access-control-allow-origin', '*');   // simula provedor que libera CORS só na API, não no stream
  if (u.pathname === '/player_api.php') {
    r.setHeader('content-type', 'application/json');
    const a = u.searchParams.get('action');
    if (!a) return r.end(JSON.stringify({ user_info: { auth: 1, status: 'Active', exp_date: String(Math.floor(Date.now() / 1000) + 9e6), max_connections: '2', active_cons: String(open), allowed_output_formats: ['ts'] }, server_info: {} }));
    if (a === 'get_live_streams') return r.end(JSON.stringify(LIVE));
    if (a === 'get_live_categories') return r.end(JSON.stringify([{ category_id: '1', category_name: 'Canais Abertos' }]));
    return r.end('[]');
  }
  if (/^\/live\/[^/]+\/[^/]+\/\d+\.ts$/.test(u.pathname)) {
    open++;
    r.setHeader('content-type', 'video/mp2t');
    const ff = FILE ? spawn('ffmpeg', ['-loglevel', 'error', '-stream_loop', '-1', '-re', '-i', FILE, '-c', 'copy', '-f', 'mpegts', 'pipe:1']) : spawn('ffmpeg', ['-loglevel', 'error', ...(RATE ? ['-readrate', RATE] : ['-re']), ...(PROFILE === '1080i50' ? ['-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=50', '-vf', 'interlace=scan=tff', '-r', '25'] : PROFILE === '1080p50' ? ['-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=50'] : ['-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30']), '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '50', '-pix_fmt', 'yuv420p', ...(PROFILE === '720p' ? ['-tune', 'zerolatency', '-b:v', '2500k', '-maxrate', '2500k', '-bufsize', '2500k'] : ['-b:v', '9000k', '-maxrate', '9000k', '-bufsize', '9000k']), ...(PROFILE === '1080i50' ? ['-flags', '+ilme+ildct', '-x264opts', 'tff=1'] : []),
      '-c:a', 'aac', '-b:a', '96k', '-f', 'mpegts', '-muxdelay', '0', '-flush_packets', '1', 'pipe:1']);
    let holding = false; const queue = [];
    ff.stdout.on('data', (c) => { if (holding) queue.push(c); else r.write(c); });
    let t = 0, dead = false;
    const gap = () => { if (dead) return; holding = true; const h = RANDOM ? 200 + Math.random() * 2300 : HOLD; setTimeout(() => { holding = false; for (const c of queue.splice(0)) r.write(c); next(); }, h); };
    const next = () => { if (dead || EVERY <= 0) return; t = setTimeout(gap, RANDOM ? 1000 + Math.random() * 5000 : EVERY); };
    next();
    const end = () => { dead = true; clearTimeout(t); try { ff.kill('SIGKILL'); } catch {} };
    r.on('close', () => { open--; end(); }); ff.on('exit', () => r.end());
    return;
  }
  r.statusCode = 404; r.end('x');
};
if (process.env.HTTPS_PORT) https.createServer({ key: fs.readFileSync('/tmp/k.pem'), cert: fs.readFileSync('/tmp/c.pem') }, handler).listen(+process.env.HTTPS_PORT, '127.0.0.1');
http.createServer(handler).listen(PORT, '127.0.0.1', () => console.log('provider', PORT, { EVERY, HOLD }));
