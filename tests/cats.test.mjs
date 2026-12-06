// Rodar: node --test tests/cats.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catParts, buildCats } from '../assets/js/cats.js';

test('separa prefixo e nome da categoria', () => {
  assert.deepEqual(catParts('BR | FILMES'), { prefix: 'BR', label: 'FILMES' });
  assert.deepEqual(catParts('pt » Séries'), { prefix: 'PT', label: 'Séries' });
  assert.deepEqual(catParts('Ação'), { prefix: '', label: 'Ação' });
  assert.deepEqual(catParts(''), { prefix: '', label: 'Geral' });
});
test('agrupa por prefixo: BR primeiro, adulto por último, mesma categoria de países diferentes não se mistura', () => {
  const mk = (cat, n = 1) => Array.from({ length: n }, () => ({ cat }));
  const g = buildCats([...mk('US | Filmes', 3), ...mk('BR | Filmes', 2), ...mk('BR | Ação'), ...mk('ADULTOS | XXX'), ...mk('Outros')]);
  assert.deepEqual(g.map((x) => x.prefix), ['BR', 'US', '', '+18']);
  assert.deepEqual(g[0].cats.map((x) => [x.label, x.count]), [['Ação', 1], ['Filmes', 2]]);
  assert.equal(g[1].count, 3);
});
