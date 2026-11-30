// Double hashing keeps the spelling dictionary under the browser payload budget.
const hashCount = 5;

function hashes(word) {
  let first = 2166136261, second = 0x27d4eb2d;
  for (let i = 0; i < word.length; i++) {
    const code = word.charCodeAt(i);
    first = Math.imul(first ^ code, 16777619);
    second = Math.imul(second ^ code, 0x5bd1e995);
  }
  return [first >>> 0, (second | 1) >>> 0];
}

export function makeLexicon(words, size = 65536) {
  const bytes = new Uint8Array(size);
  for (const word of words) {
    const [start, step] = hashes(word);
    for (let i = 0; i < hashCount; i++) {
      const position = (start + i * step) % (size * 8);
      bytes[position >> 3] |= 1 << (position & 7);
    }
  }
  return bytes;
}

export function lexiconContains(bytes, word) {
  const [start, step] = hashes(word);
  for (let i = 0; i < hashCount; i++) {
    const position = (start + i * step) % (bytes.length * 8);
    if (!(bytes[position >> 3] & (1 << (position & 7)))) return false;
  }
  return true;
}
