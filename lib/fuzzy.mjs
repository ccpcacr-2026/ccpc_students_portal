// Fuzzy word matching for search boxes. A query is split into words; every word is
// matched against the words of each field (exact, prefix, inside a word, or a small
// typing mistake); the score is the average of the best match per word, lifted toward the
// best single word so that finding just one of the words is enough. Fields can carry a weight.
const FUZZY_MIN = 0.4;

function fuzzyWords(text) {
  return String(text == null ? '' : text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').toLowerCase()
    .split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean);
}

// Edit distance (insert, delete, change, swap of two letters), giving up above `max`.
function fuzzyDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const A = Array.from(a), B = Array.from(b);
  let prev2 = null, prev = Array.from({ length: B.length + 1 }, (_, j) => j);
  for (let i = 1; i <= A.length; i++) {
    const row = [i];
    let low = i;
    for (let j = 1; j <= B.length; j++) {
      let v = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1));
      if (prev2 && i > 1 && j > 1 && A[i - 1] === B[j - 2] && A[i - 2] === B[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      row[j] = v;
      if (v < low) low = v;
    }
    if (low > max) return max + 1;
    prev2 = prev; prev = row;
  }
  return prev[B.length];
}

// 0 to 1: how well the typed word q matches the word w.
function fuzzyWord(q, w) {
  if (q === w) return 1;
  const ql = Array.from(q).length;
  if (ql >= 2 && w.startsWith(q)) return 0.85 + 0.1 * ql / Array.from(w).length;
  if (ql >= 3 && w.includes(q)) return 0.7;
  const k = ql <= 3 ? 0 : ql <= 6 ? 1 : 2;
  if (!k) return 0;
  const wl = Array.from(w).length;
  let d = fuzzyDistance(q, w, k);
  if (d <= k) return 0.62 - 0.1 * (d - 1);
  if (wl > ql) {                                 // a mistake inside the part typed so far
    d = fuzzyDistance(q, Array.from(w).slice(0, ql).join(''), k);
    if (d <= k) return 0.5 - 0.1 * (d - 1);
  }
  return 0;
}

const fuzzyQuery = text => [...new Set(fuzzyWords(text))].slice(0, 8);

// fields: [{ text, weight }]. Prepare once per item, score many times.
const fuzzyIndex = fields => fields.map(f => ({ weight: f.weight == null ? 1 : f.weight, words: [...new Set(fuzzyWords(f.text))] }));

// 0 when nothing is close enough, else 0 to 1 (best first).
function fuzzyScore(query, indexed) {
  if (!query.length) return 0;
  let total = 0, top = 0;
  for (const q of query) {
    let best = 0;
    for (const f of indexed) for (const w of f.words) {
      const s = f.weight * fuzzyWord(q, w);
      if (s > best) best = s;
    }
    total += best;
    if (best > top) top = best;
  }
  const mean = total / query.length;
  const score = query.length === 1 ? mean : 0.5 * mean + 0.5 * top;   // any one word finds it; more words found rank higher
  return score >= FUZZY_MIN ? score : 0;
}

export { fuzzyWords, fuzzyDistance, fuzzyWord, fuzzyQuery, fuzzyIndex, fuzzyScore };
