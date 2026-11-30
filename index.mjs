import { readFileSync } from 'node:fs';
import entityModel from './model.json' with { type: 'json' };
import generalModel from './general-model.json' with { type: 'json' };
import { createCorrector, normalize, score } from './corrector.mjs';
import { collectEntityNames, editsEntityToken } from './entity-names.mjs';

const dictionary = readFileSync(new URL('./dictionary.bin', import.meta.url));
const cardId = card => card.oracle_id ?? card.id ?? normalize(card.name);
const namesOf = card => [card.name, ...(card.card_faces ?? []).map(face => face.name)].filter(Boolean);

function anchoredOneEdit(query, candidate) {
  if (candidate.edits !== 1 || candidate.margin < 1.25) return false;
  const input = normalize(query).split(' ');
  const title = normalize(candidate.name).split(' ');
  if (input.length !== title.length) return false;
  const changes = input.flatMap((word, i) => word === title[i] ? [] : [i]);
  if (changes.length !== 1 || !input.some((word, i) => word.length >= 3 && word === title[i])) return false;
  const [index] = changes;
  if (Math.min(input[index].length, title[index].length) < 3) return false;
  return !candidate.knownReplacement || (
    !/['’]s\b/iu.test(query) && !/['’]s\b/iu.test(candidate.name) &&
    Math.abs(input[index].length - title[index].length) === 1
  );
}

function missingRepeatedLetter(query, name) {
  const letters = [...normalize(name)];
  return letters.some((letter, index) => index > 0 && letter === letters[index - 1] &&
    letters.toSpliced(index, 1).join('') === query);
}

export function createMtgCorrector(cards) {
  const fullNames = new Set(cards.map(card => normalize(card.name)));
  const names = new Map();
  const exactNames = new Set();
  for (const card of cards) {
    const id = cardId(card);
    for (const [index, name] of namesOf(card).entries()) {
      const key = normalize(name);
      exactNames.add(name.toLowerCase());
      if (!index || !fullNames.has(key)) names.set(id + '\0' + key, { id, name });
    }
  }
  const entityNames = collectEntityNames(cards);
  const titles = createCorrector(names.values(), [], dictionary, generalModel.maxEdits);
  const entities = createCorrector(
    [...entityNames].map(([id, entry]) => ({ id, name: entry.name })), [], dictionary, entityModel.maxEdits
  );
  return function suggest(input, { accepts = () => true } = {}) {
    const raw = input.trim();
    const quoted = raw.match(/^"([^"]+)"$/u);
    const query = quoted ? quoted[1].trim() : raw;
    if (!query || query.length > 120 || !/^[\p{L}\p{M}\p{N},.'’& /-]+$/u.test(query) ||
        (!quoted && /(?:^|\s)(?:and|or)(?:\s|$)|(?:^|\s)-/iu.test(query))) return null;

    const key = normalize(query);
    if (!key || exactNames.has(query.toLowerCase())) return null;
    const title = titles.rank(query);
    const model = title && editsEntityToken(query, title.name, entityNames) ? entityModel : generalModel;
    if (title && (score(title, model) >= model.threshold || anchoredOneEdit(query, title)) &&
        accepts(title.name, title.id)) {
      return { suggestion: title.name, kind: 'card', id: title.id };
    }
    if (!/^\p{L}{4,24}$/u.test(key)) return null;
    const entity = entities.rank(query);
    if (entity?.edits !== 1 || entity.knownReplacement) return null;
    const repeatedLetter = entity.margin >= 0.5 && entityNames.get(entity.id).titles.size >= 2 &&
      missingRepeatedLetter(key, entity.name);
    if ((entity.margin >= 1 || repeatedLetter) && accepts(entity.name)) {
      return { suggestion: entity.name, kind: 'entity' };
    }
    return null;
  };
}
