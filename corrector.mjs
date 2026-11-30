import { lexiconContains } from './lexicon.mjs';

const keyboard = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
const keys = new Map(keyboard.flatMap((row, y) => [...row].map((letter, x) => [letter, [x + y * 0.25, y]])));
const asciiName = /^[a-z0-9]+(?: [a-z0-9]+)*$/u;
const hyphenInWord = /(?<=\p{L}{2})[-‐‑](?=\p{L}{2})/gu;

export function normalize(value) {
  const lower = value.toLowerCase();
  if (asciiName.test(lower)) return lower;
  return lower.normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/['’]/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function maskFor(name) {
  let mask = 0;
  for (let i = 0; i < name.length; i++) mask |= 1 << (name.charCodeAt(i) & 31);
  return mask;
}

function exceedsLimit(bits, limit) {
  bits &= bits - 1;
  bits &= bits - 1;
  if (limit === 3) bits &= bits - 1;
  return bits !== 0;
}

function nearby(a, b) {
  const left = keys.get(a), right = keys.get(b);
  return left && right && Math.abs(left[0] - right[0]) <= 1.3 && Math.abs(left[1] - right[1]) <= 1;
}

function distance(a, b, rows, weighted) {
  const unit = weighted ? 4 : 1;
  let [previousPrevious, previous, current] = rows;
  for (let j = 0; j <= b.length; j++) previous[j] = j * unit;
  for (let i = 1; i <= a.length; i++) {
    current[0] = i * unit;
    const left = a[i - 1];
    for (let j = 1; j <= b.length; j++) {
      const right = b[j - 1];
      const substitution = left === right ? 0 : weighted && nearby(left, right) ? 3 : unit;
      let value = Math.min(previous[j] + unit, current[j - 1] + unit, previous[j - 1] + substitution);
      if (i > 1 && j > 1 && left === b[j - 2] && a[i - 2] === right) {
        value = Math.min(value, previousPrevious[j - 2] + (weighted ? 3 : 1));
      }
      current[j] = value;
    }
    [previousPrevious, previous, current] = [previous, current, previousPrevious];
  }
  return previous[b.length];
}

function boundedDistance(a, b, rows, limit) {
  let [twoBack, last, current] = rows;
  const sentinel = limit + 1;
  last.fill(sentinel, 0, b.length + 1);
  for (let j = 0; j <= Math.min(limit, b.length); j++) last[j] = j;
  for (let i = 1; i <= a.length; i++) {
    const start = Math.max(1, i - limit), end = Math.min(b.length, i + limit);
    current[start - 1] = start === 1 ? i : sentinel;
    current[end + 1] = sentinel;
    let best = current[start - 1];
    for (let j = start; j <= end; j++) {
      let value = Math.min(last[j] + 1, current[j - 1] + 1, last[j - 1] + (a[i - 1] !== b[j - 1]));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        value = Math.min(value, twoBack[j - 2] + 1);
      }
      current[j] = value;
      best = Math.min(best, value);
    }
    if (best > limit) return sentinel;
    [twoBack, last, current] = [last, current, twoBack];
  }
  return last[b.length];
}

export function createCorrector(names, commonWords = [], dictionary = null, maxEdits = 2) {
  const lengths = [], punctuationAliases = new Map();
  const words = new Set(commonWords);
  for (const card of names) {
    const key = normalize(card.name);
    if (!key) continue;
    if (/[-‐‑]/u.test(card.name)) {
      const expanded = normalize(card.name.replace(hyphenInWord, ''));
      if (expanded !== key) {
        if (!punctuationAliases.has(expanded)) punctuationAliases.set(expanded, card);
        else if (punctuationAliases.get(expanded)?.id !== card.id) punctuationAliases.set(expanded, null);
      }
    }
    let start = 0, end = key.indexOf(' ');
    while (end !== -1) {
      words.add(key.slice(start, end));
      start = end + 1;
      end = key.indexOf(' ', start);
    }
    words.add(start ? key.slice(start) : key);
    const bucket = lengths[key.length] ?? (lengths[key.length] = []);
    bucket.push({ id: card.id, name: card.name, key, mask: maskFor(key) });
  }
  const rows = Array.from({ length: 3 }, () => new Int16Array(128));
  const knownWord = word => words.has(word) || (dictionary && /^[a-z]+$/u.test(word) && lexiconContains(dictionary, word));
  function compoundWord(word) {
    for (let i = 3; i <= word.length - 3; i++) {
      if (knownWord(word.slice(0, i)) && knownWord(word.slice(i))) return true;
    }
    return false;
  }
  return {
    rank(query) {
      const key = normalize(query);
      if (key.length < 4 || key.length > 120
          || /[:<>=()!"?\[\]{}“”]|(?:^|\s)-|\bor\b/iu.test(query)) return null;
      let exact;
      for (const candidate of lengths[key.length] ?? []) {
        if (candidate.key !== key) continue;
        if (exact && exact.id !== candidate.id) return null;
        exact = candidate;
      }
      if (exact) {
        if (exact.name.trim().toLowerCase() === query.trim().toLowerCase()) return null;
        return { id: exact.id, name: exact.name, normalizationOnly: true };
      }
      const spellingVariant = punctuationAliases.get(key);
      if (spellingVariant) {
        return { id: spellingVariant.id, name: spellingVariant.name, normalizationOnly: true };
      }
      if (punctuationAliases.has(key)) return null;
      const limit = key.length >= 10 ? maxEdits : 2;
      const mask = maskFor(key), top = [];
      for (let length = key.length - limit; length <= key.length + limit; length++) {
        for (const candidate of lengths[length] ?? []) {
          if (exceedsLimit(mask & ~candidate.mask, limit) || exceedsLimit(candidate.mask & ~mask, limit)) continue;
          const edits = boundedDistance(key, candidate.key, rows, limit);
          if (edits > limit) continue;
          const cost = distance(key, candidate.key, rows, true) / 4;
          const same = top.findIndex(entry => entry.id === candidate.id);
          if (same !== -1) {
            if (top[same].cost <= cost) continue;
            top.splice(same, 1);
          }
          if (top.length < 2 || cost < top[1].cost) {
            top.push({ id: candidate.id, name: candidate.name, edits, cost });
            top.sort((a, b) => a.cost - b.cost);
            if (top.length > 2) top.pop();
          }
        }
      }
      if (!top.length) return null;
      const best = top[0], margin = top[1] ? top[1].cost - best.cost : 1.5;
      const title = normalize(best.name);
      const titleWords = new Set(title.split(' '));
      const tokens = key.split(' ');
      const changed = tokens.filter(token => !titleWords.has(token));
      const targetChanged = title.split(' ').filter(token => !tokens.includes(token));
      const anchorLetters = tokens.reduce((count, token) => count + (token.length >= 4 && titleWords.has(token) ? token.length : 0), 0);
      const overlap = 1 - changed.length / tokens.length;
      const knownReplacement = changed.some(token => token.length >= 3 && knownWord(token));
      const plausibleCompound = changed.some(compoundWord);
      const lengthGap = Math.abs(key.length - title.length);
      const twoEditRisk = best.edits > 1 && (lengthGap !== 1 || changed.length !== 1
        || targetChanged.length !== 1 || changed[0][0] !== targetChanged[0][0]);
      return { ...best, length: key.length, margin, anchorLetters, knownReplacement, plausibleCompound, features: [
        1, best.cost, best.cost / key.length, margin, Math.min(key.length, 35) / 20,
        overlap, best.edits, lengthGap, Number(knownReplacement), Number(plausibleCompound), Number(twoEditRisk),
      ], twoEditRisk };
    },
  };
}

export function score(ranking, model) {
  if (ranking?.normalizationOnly) return model.allowNormalization ? 1 : 0;
  if (!ranking || ranking.margin <= 0) return 0;
  if ((model.rejectKnownReplacement && ranking.knownReplacement)
      || (model.rejectCompound && ranking.plausibleCompound)
      || (model.rejectTwoEditRisk && ranking.twoEditRisk)) return 0;
  if (model.anchorLetters && ranking.edits === 1 && ranking.margin >= 1
      && ranking.anchorLetters >= model.anchorLetters && ranking.cost / ranking.length <= 0.12
      && !ranking.knownReplacement && (!ranking.plausibleCompound || model.allowAnchoredCompound)) return model.threshold;
  if (model.kind === 'rule') {
    if (ranking.cost > model.maxCost || ranking.cost / ranking.length > model.maxRatio) return 0;
    return ranking.margin;
  }
  if (model.kind === 'tree') {
    let node = model.tree;
    while (Array.isArray(node)) node = node[ranking.features[node[0]] <= node[1] ? 2 : 3];
    return node;
  }
  const value = ranking.features.reduce((sum, feature, i) => sum + feature * model.weights[i], 0);
  return 1 / (1 + Math.exp(-value));
}

export function suggest(corrector, query, model) {
  const ranking = corrector.rank(query);
  const confidence = score(ranking, model);
  return ranking && confidence > 0 && confidence >= model.threshold
    ? { id: ranking.id, name: ranking.name }
    : null;
}
