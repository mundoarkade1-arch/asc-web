import test from 'node:test';
import assert from 'node:assert/strict';
import { parseM3U, parseM3UStream } from '../assets/js/m3u.js';

const sample = '#EXTM3U\n#EXTINF:-1 tvg-logo="https://x/y.png" group-title="Filmes",Filme A\nhttp://s/movie/1.mp4\n#EXTINF:-1,Canal B\r\nhttps://s/live/2.m3u8\nlixo\n';
const toStream = (txt, n) => new ReadableStream({ start(c) { const b = new TextEncoder().encode(txt); for (let i = 0; i < b.length; i += n) c.enqueue(b.slice(i, i + n)); c.close(); } });

test('stream dá o mesmo resultado do parser de texto, mesmo cortando no meio de linhas e de acentos', async () => {
  const txt = sample.replace('Filme A', 'Filme Ação');
  const { items } = await parseM3UStream(toStream(txt, 7));
  assert.deepEqual(items, parseM3U(txt));
  assert.equal(items.length, 2);
  assert.equal(items[0].name, 'Filme Ação');
});

test('lista com 300 mil itens (~50 MB) é lida inteira', async () => {
  const parts = ['#EXTM3U\n'];
  for (let i = 0; i < 300000; i++) parts.push(`#EXTINF:-1 tvg-logo="https://img.example.com/logos/${i}.png" group-title="Grupo ${i % 50}",Canal número ${i}\nhttp://servidor.example.com:8080/live/usuario/senha/${i}.m3u8\n`);
  const { items, truncated } = await parseM3UStream(toStream(parts.join(''), 65536));
  assert.equal(items.length, 300000);
  assert.equal(truncated, false);
});
