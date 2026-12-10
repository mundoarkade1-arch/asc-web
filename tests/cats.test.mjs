// Rodar: node --test tests/cats.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catParts, buildCats, sectionOf, is24h, group24h } from '../assets/js/cats.js';

test('separa prefixo e nome da categoria', () => {
  assert.deepEqual(catParts('BR | FILMES'), { prefix: 'BR', label: 'FILMES' });
  assert.deepEqual(catParts('pt » Séries'), { prefix: 'PT', label: 'Séries' });
  assert.deepEqual(catParts('Ação'), { prefix: '', label: 'Ação' });
  assert.deepEqual(catParts(''), { prefix: '', label: 'Geral' });
});
test('TV ao vivo: ordem Jogos do dia, Abertos, Esportes, Filmes e séries, Novelas, Documentários... Rádio e Adultos por último', () => {
  const mk = (cat, n = 1) => Array.from({ length: n }, () => ({ cat }));
  const cats = ['ADULTOS | XXX', 'BR | RÁDIOS FM', 'BR | ESPORTES', 'BR | FILMES E SÉRIES', 'BR | NOVELAS', 'BR | DOCUMENTÁRIOS', 'BR | CANAIS ABERTOS', 'BR | JOGOS DO DIA', 'BR | INFANTIL', 'US | Variedades'];
  const g = buildCats(cats.flatMap((c) => mk(c)), 'live');
  assert.deepEqual(g.map((x) => x.name), ['Jogos do dia', 'Canais abertos', 'Esportes', 'Filmes e séries', 'Novelas', 'Documentários', 'Infantil', 'Outros canais', 'Rádio', 'Adultos']);
});
test('Filmes/Séries: lançamentos primeiro, adulto por último; BR vem antes dentro da seção', () => {
  const g = buildCats([{ cat: 'Ação' }, { cat: 'LANÇAMENTOS 2026' }, { cat: 'XXX Adulto' }, { cat: 'US | Drama' }, { cat: 'BR | Drama' }, { cat: 'Cursos' }], 'movie');
  assert.deepEqual(g.map((x) => x.name), ['Lançamentos', 'Ação e aventura', 'Drama', 'Outras categorias', 'Adultos']);
  assert.deepEqual(g[2].cats.map((x) => x.cat), ['BR | Drama', 'US | Drama']);
  assert.equal(sectionOf('Rádio Jovem', 'movie').name, 'Outras categorias');
});
test('Filmes/Séries: agrupa por gênero e streaming; "animação" não vira "ação"', () => {
  const nome = (c, k = 'movie') => sectionOf(c, k).name;
  assert.equal(nome('ANIMAÇÃO'), 'Animação e infantil');
  assert.equal(nome('BR | AÇÃO'), 'Ação e aventura');
  assert.equal(nome('NETFLIX'), 'Streamings');
  assert.equal(nome('Terror / Suspense'), 'Terror e suspense');
  assert.equal(nome('Documentários'), 'Documentários');
  assert.equal(nome('Doramas', 'series'), 'Novelas e doramas');
  assert.equal(nome('Animes', 'series'), 'Animes');
  assert.equal(nome('Doramas', 'movie'), 'Outras categorias');
});
test('Canais 24 horas: tudo que diz 24 horas / 24h / 24/7 fica numa zona só, mesmo se disser filmes, séries ou desenhos', () => {
  for (const c of ['24H FILMES', 'BR | 24 HORAS SÉRIES', '24h | Desenhos', 'FILMES 24HS', 'Esportes 24/7', '24horas Variedades']) assert.equal(sectionOf(c, 'live').name, 'Canais 24 horas', c);
  for (const c of ['Filmes', 'BR | Séries', 'Canais 2024 Abertos', 'Rádio 24h', 'Adultos 24h']) assert.notEqual(sectionOf(c, 'live').name, 'Canais 24 horas', c);
  assert.equal(sectionOf('Adultos 24h', 'live').name, 'Adultos');
  assert.equal(sectionOf('Rádio 24h', 'live').name, 'Rádio');
  assert.equal(sectionOf('24H FILMES', 'movie').name, 'Outras categorias');   // só vale para TV ao vivo
  assert.ok(is24h('24 HORAS FILMES') && is24h('Telecine 24h') && !is24h('Canal 124 hits') && !is24h('Filmes'));
});
test('Canais 24 horas: subcategorias com o nome da própria lista, sem repetir "24 horas"; fica depois dos assuntos de TV', () => {
  const cats = ['BR | FILMES E SÉRIES', 'CANAIS ABERTOS', 'BR | 24H FILMES', '24 HORAS SÉRIES', '24H | DESENHOS', 'ESPORTES 24/7'];
  const g = buildCats(cats.map((cat) => ({ cat })), 'live');
  assert.deepEqual(g.map((x) => x.name), ['Canais abertos', 'Filmes e séries', 'Canais 24 horas']);
  const z = g[2];
  assert.deepEqual(z.cats.map((x) => x.label), ['FILMES', 'DESENHOS', 'ESPORTES', 'SÉRIES']);   // BR primeiro, depois ordem alfabética
  assert.equal(z.cats.find((x) => x.label === 'DESENHOS').prefix, '');                          // "24H" não é país
  assert.equal(z.count, 4);
  assert.equal(g[1].count, 1);                                                                   // "24H FILMES" não entra mais em Filmes e séries
});
test('canal com "24 horas" no nome, numa categoria comum, vai para a zona 24 horas (sem mexer em adulto, rádio ou o que já está lá)', () => {
  const l = group24h([
    { name: 'Cine Clássicos 24h', cat: 'BR | FILMES' }, { name: 'Globo', cat: 'CANAIS ABERTOS' }, { name: 'Adulto 24 horas', cat: 'ADULTOS' },
    { name: 'Rádio Alfa 24h', cat: 'RÁDIOS' }, { name: 'Cartoon 24 horas', cat: '24H | DESENHOS' },
  ]);
  assert.deepEqual(l.map((c) => c.cat), ['24 HORAS | FILMES', 'CANAIS ABERTOS', 'ADULTOS', 'RÁDIOS', '24H | DESENHOS']);
  assert.equal(l[0].cat0, 'BR | FILMES');
  group24h(l); assert.equal(l[0].cat, '24 HORAS | FILMES');                                      // rodar de novo não muda nada
  assert.equal(buildCats(l, 'live').find((x) => x.name === 'Canais 24 horas').cats.length, 2);
});
test('canal movido por nome entra na subcategoria 24 h de mesmo nome, sem criar uma segunda "FILMES"', () => {
  const l = group24h([{ name: 'Cine A 24h', cat: 'BR | 24H FILMES' }, { name: 'Sessão 24 horas', cat: 'FILMES' }, { name: 'Zoo 24h', cat: 'Animais' }]);
  assert.deepEqual(l.map((c) => c.cat), ['BR | 24H FILMES', 'BR | 24H FILMES', '24 HORAS | Animais']);
  const z = buildCats(l, 'live').find((x) => x.name === 'Canais 24 horas');
  assert.deepEqual(z.cats.map((x) => [x.label, x.count]), [['FILMES', 2], ['Animais', 1]]);
});

test('featured: lançamentos primeiro, mais novo primeiro, sem adulto e sem capa faltando', async () => {
  const { featured } = await import('../assets/js/cats.js');
  const img = (c) => !!c.logo, mk = (name, cat, added, logo = 'x') => ({ name, cat, added, logo });
  const l = [mk('Velho', 'Drama', 100), mk('Novo', 'Drama', 900), mk('Lanç A', 'FILMES | Lançamentos', 300), mk('Lanç B', 'Lançamentos', 500), mk('Adulto', 'Lançamentos Adultos +18', 999), mk('Xxx', 'Lançamentos', 950, ''), mk('Sem capa', 'Lançamentos', 990, '')];
  assert.deepEqual(featured(l, 10, img).map((c) => c.name), ['Lanç B', 'Lanç A', 'Novo', 'Velho']);
  assert.deepEqual(featured(l, 2, img).map((c) => c.name), ['Lanç B', 'Lanç A']);
  const sem = [mk('A', 'Drama', 0), mk('B', 'Drama', 0)]; assert.deepEqual(featured(sem, 5, img).map((c) => c.name), ['A', 'B']);   // sem data: ordem da lista
  assert.equal(featured([mk('Hentai X', 'Animes', 5)], 5, img).length, 0);
});

test('TV ao vivo: ordem Jogos do dia, Lutas, Reality, Canais abertos, Esportes; 24 horas só depois dos assuntos de TV', () => {
  const cats = ['24H FILMES', 'Filmes', 'Esportes', 'GLOBO SUDESTE', 'Record Regional', 'A FAZENDA', 'BBB 26', 'UFC Combate', 'Jogos do Dia', 'Rádio Jovem', 'Adultos'];
  const g = buildCats(cats.map((cat) => ({ cat })), 'live');
  assert.deepEqual(g.map((x) => x.name), ['Jogos do dia', 'Lutas', 'Reality shows', 'Canais abertos', 'Esportes', 'Filmes e séries', 'Canais 24 horas', 'Rádio', 'Adultos']);
  assert.equal(sectionOf('Record News', 'live').name, 'Notícias');
});
