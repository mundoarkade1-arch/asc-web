// Abre o site no Chromium, entra na conta de mentira, abre o 1º canal e mede a fluidez de verdade (quadros apresentados).
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
const APP = process.env.APP_URL || 'http://127.0.0.1:18080', PROV = process.env.PROV_URL || 'http://127.0.0.1:18081';
const SECS = +process.env.SECS || 40, CFG = process.env.CFG || '', LABEL = process.env.LABEL || '';
const b = await chromium.launch({ args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
const p = await ctx.newPage();
const logs = []; p.on('console', (m) => { if (/error|fail/i.test(m.text())) logs.push(m.text().slice(0, 200)); }); p.on('pageerror', (e) => logs.push('PAGEERR ' + e.message));
if (CFG) await p.addInitScript((c) => { try { localStorage.setItem('asc_cfg', c); } catch {} }, CFG);
await p.goto(APP); await p.keyboard.press('Space'); await p.waitForSelector('#srv', { state: 'visible', timeout: 15000 });
await p.fill('#srv', PROV); await p.fill('#usr', 'u'); await p.fill('#pwd', 'p'); await p.click('#go');
await p.waitForSelector('#app:not([hidden]) .cardb.live', { timeout: 20000 });
const t0 = Date.now();
await p.evaluate(() => {
  const v = document.querySelector('#video'); const M = (window.__m = { waiting: 0, frames: [], playingAt: 0 });
  v.addEventListener('waiting', () => M.waiting++); v.addEventListener('playing', () => { if (!M.playingAt) M.playingAt = performance.now(); });
  const cb = (now, meta) => { M.frames.push([now, meta.mediaTime]); v.requestVideoFrameCallback(cb); }; v.requestVideoFrameCallback(cb);
  M.t0 = performance.now();
});
await p.click('.cardb.live');
await p.waitForTimeout(SECS * 1000);
const r = await p.evaluate(() => {
  const M = window.__m, v = document.querySelector('#video'), q = v.getVideoPlaybackQuality(), f = M.frames;
  let gaps = 0, gapMs = 0, worst = 0, slow = 0;
  for (let i = 1; i < f.length; i++) { const dt = f[i][0] - f[i - 1][0]; if (dt > 120) { gaps++; gapMs += dt; worst = Math.max(worst, dt); } }
  // "velocidade percebida": mediaTime andado / tempo real, em janelas de 2 s
  const rates = []; for (let i = 0, j = 0; i < f.length; i++) { while (j < i && f[i][0] - f[j][0] > 2000) j++; if (i - j > 5) rates.push((f[i][1] - f[j][1]) / ((f[i][0] - f[j][0]) / 1000)); }
  const bad = rates.filter((x) => x < 0.85).length;
  return { startMs: Math.round(M.playingAt - M.t0), waiting: M.waiting, frames: f.length, gaps, gapSec: +(gapMs / 1000).toFixed(2), worstMs: Math.round(worst), windows: rates.length, slowWindows: bad, minRate: +Math.min(...rates, 9).toFixed(2), dropped: q.droppedVideoFrames, total: q.totalVideoFrames, latencySec: +(v.buffered.length ? v.buffered.end(v.buffered.length - 1) - v.currentTime : 0).toFixed(2) };
});
console.log(JSON.stringify({ label: LABEL, secs: SECS, ...r, errors: logs.slice(0, 5) }));
await b.close();
