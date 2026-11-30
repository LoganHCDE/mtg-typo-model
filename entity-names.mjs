import { normalize } from './corrector.mjs';

const name = "[\\p{Lu}][\\p{L}\\p{M}’'-]*";
const characterPrefix = new RegExp(`^(${name})(?:,| the )`, 'u');
const placePrefix = new RegExp(`^(?:Invasion of|Battle for|Siege of|Return to|Journey to) (${name})(?:$|[,:])`, 'u');
const possessive = new RegExp(`^(${name}?)['’]s\\b`, 'u');
const generic = new Set(['the', 'a', 'an', 'one', 'lord', 'lady', 'king', 'queen', 'knight', 'master', 'captain', 'general']);

export function editsEntityToken(query, cardName, names) {
  const input = normalize(query).split(' ');
  const title = normalize(cardName).split(' ');
  return input.length === title.length && title.some((token, index) => names.has(token) && token !== input[index]);
}

export function collectEntityNames(cards) {
  const candidates = new Map();
  for (const card of cards) {
    for (const face of [card, ...(card.card_faces ?? [])]) {
      if (!face.name) continue;
      const title = face.name.split(' // ')[0];
      const legendary = /\bLegendary\b.*\b(?:Creature|Planeswalker|Land)\b/u.test(face.type_line ?? '');
      const prefix = legendary ? title.match(characterPrefix)?.[1] : undefined;
      const place = title.match(placePrefix)?.[1];
      const owner = title.match(possessive)?.[1];
      for (const [value, kind, strong] of [
        [prefix, /\bLand\b/u.test(face.type_line ?? '') ? 'place' : 'character', true],
        [place, 'place', true],
        [owner, 'named subject', false],
      ]) {
        if (!value) continue;
        const key = normalize(value);
        if (!/^\p{L}{4,24}$/u.test(key) || generic.has(key)) continue;
        if (!candidates.has(key)) candidates.set(key, { name: value, kind, strong, titles: new Set() });
        const entry = candidates.get(key);
        entry.titles.add(normalize(title));
        if (strong) Object.assign(entry, { strong, kind });
      }
    }
  }
  return new Map([...candidates].filter(([, entry]) => entry.strong || entry.titles.size >= 2));
}
