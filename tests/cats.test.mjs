// Rodar: node --test tests/cats.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catParts, buildCats, sectionOf } from '../assets/js/cats.js';

test('separa prefixo e nome da categoria', () => {
  assert.deepEqual(catParts('BR | FILMES'), { prefix: 'BR', label: 'FILMES' });
  assert.deepEqual(catParts('pt » Séries'), { prefix: 'PT', label: 'Séries' });
  assert.deepEqual(catParts('Ação'), { prefix: '', label: 'Ação' });
  assert.deepEqual(catParts(''), { prefix: '', label: 'Geral' });
});
test('TV ao vivo: ordem Jogos do dia, Abertos, Documentários, Novelas, Filmes e séries, Esportes... Rádio e Adultos por último', () => {
  const mk = (cat, n = 1) => Array.from({ length: n }, () => ({ cat }));
  const cats = ['ADULTOS | XXX', 'BR | RÁDIOS FM', 'BR | ESPORTES', 'BR | FILMES E SÉRIES', 'BR | NOVELAS', 'BR | DOCUMENTÁRIOS', 'BR | CANAIS ABERTOS', 'BR | JOGOS DO DIA', 'BR | INFANTIL', 'US | Variedades'];
  const g = buildCats(cats.flatMap((c) => mk(c)), 'live');
  assert.deepEqual(g.map((x) => x.name), ['Jogos do dia', 'Canais abertos', 'Documentários', 'Novelas', 'Filmes e séries', 'Esportes', 'Infantil', 'Outros canais', 'Rádio', 'Adultos']);
});
test('Filmes/Séries: lançamentos primeiro, adulto por último; BR vem antes dentro da seção', () => {
  const g = buildCats([{ cat: 'Ação' }, { cat: 'LANÇAMENTOS 2026' }, { cat: 'XXX Adulto' }, { cat: 'US | Drama' }, { cat: 'BR | Drama' }], 'movie');
  assert.deepEqual(g.map((x) => x.name), ['Lançamentos', 'Categorias', 'Adultos']);
  assert.deepEqual(g[1].cats.map((x) => x.cat), ['BR | Drama', 'Ação', 'US | Drama']);
  assert.equal(sectionOf('Rádio Jovem', 'movie').name, 'Categorias');
});
