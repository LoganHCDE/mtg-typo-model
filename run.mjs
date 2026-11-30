import { readFile } from 'node:fs/promises';
import { createMtgCorrector } from './index.mjs';

const [path, ...terms] = process.argv.slice(2);
if (!path || !terms.length) {
  console.error('Usage: node run.mjs <catalog.json> <query>');
  process.exitCode = 2;
} else {
  const catalog = JSON.parse(await readFile(path, 'utf8'));
  const cards = Array.isArray(catalog) ? catalog : catalog.cards;
  if (!Array.isArray(cards) || cards.some(card => typeof card?.name !== 'string')) {
    throw new Error('Supply a card array or an object with a cards array. Every card needs a name.');
  }
  console.log(JSON.stringify(createMtgCorrector(cards)(terms.join(' '))));
}
