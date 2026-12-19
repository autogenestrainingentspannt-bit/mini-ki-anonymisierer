// Kernlogik des Mini-KI-Anonymisierers (ohne Oberfläche, im Browser und in Node testbar)

export const TYPES = {
  PERSON: { label: 'Person', num: true },
  FIRMA: { label: 'Firma', num: true },
  ORT: { label: 'Ort', num: true },
  ADRESSE: { label: 'Adresse', num: true },
  TELEFON: { label: 'Telefon', num: false },
  EMAIL: { label: 'E-Mail', num: false },
  LINK: { label: 'Link', num: false },
  GEBURTSDATUM: { label: 'Geburtsdatum', num: false },
  IBAN: { label: 'IBAN', num: false },
  SONSTIGES: { label: 'Sonstiges', num: true },
};

const MODEL_MAP = { PER: 'PERSON', ORG: 'FIRMA', LOC: 'ORT' };
const LEGAL = /\b(gmbh\s*&\s*co\.?\s*kg|ggmbh|gmbh|mbh|ag|kg|ohg|ug(\s*\(haftungsbeschränkt\))?|se|e\.\s?k\.|e\.\s?v\.|inc\.?|ltd\.?)$/i;

// Schlüssel, damit "Hansen Logistik GmbH" und "Hansen Logistik" gleich behandelt werden
export function normalize(s) {
  let t = s.toLowerCase().replace(/\s+/g, ' ').trim();
  t = t.replace(/^\d{5}\s+/, '');
  t = t.replace(/[\s,.;:()„“"'-]+$/g, '').replace(/^[\s,.;:()„“"'-]+/g, '');
  let prev;
  do { prev = t; t = t.replace(LEGAL, '').replace(/[\s,&-]+$/, '').trim(); } while (t !== prev && t);
  return t || s.toLowerCase().trim();
}

// ---------- 1. Feste Regeln ----------
const W = '[A-ZÄÖÜ][\\wäöüßÄÖÜ.\\-]*';
const RULES = [
  { type: 'EMAIL', why: 'Muster E-Mail', re: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g },
  { type: 'LINK', why: 'Muster Link', re: /\b(?:https?:\/\/|www\.)\S+|\b(?:linkedin|xing|github)\.com\/\S+/gi },
  { type: 'IBAN', why: 'Muster IBAN', re: /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,4})?\b/g },
  { type: 'TELEFON', why: 'Muster Telefon', re: /(?:\+|00)\d{2}[\s\/-]?(?:\(0\))?[\d\s\/-]{6,}\d|\b0\d{2,5}[\s\/-]*\d[\d\s\/-]{4,}\d/g,
    ok: m => m.replace(/\D/g, '').length >= 7 },
  { type: 'GEBURTSDATUM', why: 'Muster Geburtsdatum', group: 1,
    re: /(?:\bgeb(?:oren)?\.?(?:\s*am)?|Geburtsdatum:?)\s*(\d{1,2}\.\s?\d{1,2}\.\s?\d{2,4})/gid },
  { type: 'ADRESSE', why: 'Muster Straße + Hausnummer',
    re: new RegExp(`\\b${W}(?:straße|strasse|str\\.|weg|allee|platz|gasse|ring|damm|ufer)\\s*\\d+\\s?[a-z]?\\b`, 'g') },
  { type: 'ORT', why: 'Muster Postleitzahl + Ort',
    re: /\b\d{5}\s+[A-ZÄÖÜ][\wäöüß]+(?:-[A-ZÄÖÜ][\wäöüß]+)?/g },
  { type: 'PERSON', why: 'Anrede + Name', group: 1,
    re: /\b(?:Herr|Herrn|Frau|Hr\.|Fr\.|Familie)\s+(?:Dr\.\s+|Prof\.\s+)?([A-ZÄÖÜ][\wäöüß-]+(?:\s+[A-ZÄÖÜ][\wäöüß-]+)?)/gd },
  { type: 'FIRMA', why: 'Rechtsform (GmbH, AG …)',
    re: new RegExp(`(?:(?:${W}|&|\\d+)\\s+){1,4}(?:GmbH\\s*&\\s*Co\\.?\\s*KG|gGmbH|GmbH|mbH|AG|KG|OHG|UG(?:\\s*\\(haftungsbeschränkt\\))?|SE|e\\.\\s?K\\.|e\\.\\s?V\\.|Inc\\.|Ltd\\.?)(?=[\\s,.;)]|$)`, 'g') },
];

export function findByRules(text) {
  const out = [];
  for (const r of RULES) {
    r.re.lastIndex = 0;
    let m;
    while ((m = r.re.exec(text))) {
      let start = m.index, end = m.index + m[0].length;
      if (r.group) [start, end] = m.indices[r.group];
      let s = text.slice(start, end);
      const trimmed = s.replace(/[.,;:)]+$/, '');
      end -= s.length - trimmed.length; s = trimmed;
      if (r.ok && !r.ok(s)) continue;
      out.push({ start, end, type: r.type, why: 'Regel: ' + r.why, score: 1, src: 'regel' });
    }
  }
  return out;
}

// ---------- 2. Modell-Ausgabe (Token) auf den Text legen ----------
// tokens: [{word, entity, score}] aus transformers.js (token-classification, ignore_labels: [])
export function alignTokens(text, tokens) {
  const words = [];
  let cur = 0;
  for (const t of tokens) {
    if (!t.word || /^\[(CLS|SEP|PAD|UNK)\]$/.test(t.word)) continue;
    const piece = t.word.replace(/^##/, '');
    if (!piece) continue;
    const idx = text.indexOf(piece, cur);
    if (idx < 0 || idx - cur > 30) continue;
    const last = words[words.length - 1];
    const glued = last && idx === last.end && /[\wäöüßÄÖÜ]/.test(text[idx - 1] || '') && /^[\wäöüßÄÖÜ]/.test(piece);
    if (glued) { last.end = idx + piece.length; last.scores.push(t.score); last.pieces.push(t.word); }
    else words.push({ start: idx, end: idx + piece.length, label: t.entity, scores: [t.score], pieces: [t.word] });
    cur = idx + piece.length;
  }
  for (const w of words) {
    w.text = text.slice(w.start, w.end);
    w.score = w.scores.reduce((a, b) => a + b, 0) / w.scores.length;
  }
  return words;
}

// Wörter zu Funden zusammenfassen (B- beginnt, I- setzt fort)
export function groupEntities(text, words, minScore = 0.4) {
  const ents = [];
  let cur = null;
  for (const w of words) {
    const m = /^([BI])-(\w+)$/.exec(w.label || '');
    const type = m && MODEL_MAP[m[2]];
    if (!type) { cur = null; continue; }
    const gap = cur ? text.slice(cur.end, w.start) : '';
    if (cur && cur.type === type && (m[1] === 'I' || gap === '') && /^[\s&.\-]*$/.test(gap) && !gap.includes('\n')) {
      cur.end = w.end; cur.scores.push(w.score);
    } else {
      cur = { start: w.start, end: w.end, type, scores: [w.score], src: 'modell' };
      ents.push(cur);
    }
  }
  return ents.map(e => {
    const score = Math.min(...e.scores);
    return { start: e.start, end: e.end, type: e.type, score, src: 'modell',
      why: `Modell: ${TYPES[e.type].label}, ${Math.round(score * 100)} % sicher` };
  }).filter(e => e.score >= minScore);
}

// ---------- 3. Schon bekannte Begriffe dieses Lebenslaufs ----------
export function findKnown(text, session) {
  const out = [];
  const low = text.toLowerCase();
  for (const [, e] of session.terms) {
    for (const v of e.variants) {
      const needle = v.toLowerCase();
      if (needle.length < 2) continue;
      let i = 0;
      while ((i = low.indexOf(needle, i)) >= 0) {
        const before = low[i - 1] || ' ', after = low[i + needle.length] || ' ';
        if (!/[\wäöüß]/.test(before) && !/[\wäöüß]/.test(after))
          out.push({ start: i, end: i + needle.length, type: e.type, score: 1, src: 'bekannt', why: 'Schon bekannt aus diesem Lebenslauf' });
        i += needle.length;
      }
    }
  }
  return out;
}

// ---------- 4. Zusammenführen ----------
const PRIO = { hand: 4, regel: 3, bekannt: 2, modell: 1 };
export function mergeSpans(text, spans, session) {
  const list = spans
    .filter(s => s.end > s.start)
    .filter(s => !session || !session.ignore.has(normalize(text.slice(s.start, s.end))))
    .sort((a, b) => a.start - b.start || b.end - a.end);
  const out = [];
  for (const s of list) {
    const last = out[out.length - 1];
    if (last && s.start < last.end) {
      const winner = PRIO[s.src] > PRIO[last.src] ? s : last;
      const why = [...new Set([winner.why, (winner === s ? last : s).why].flatMap(w => w.split(' · ')))].join(' · ');
      out[out.length - 1] = { ...winner, start: last.start, end: Math.max(last.end, s.end), why, score: Math.max(last.score, s.score) };
    } else out.push({ ...s });
  }
  for (const s of out) s.text = text.slice(s.start, s.end);
  return out;
}

// ---------- 5. Ersetzen ----------
export function newSession() {
  return { terms: new Map(), counters: {}, ignore: new Set() };
}

export function placeholderFor(session, type, original) {
  const key = type + '|' + normalize(original);
  let e = session.terms.get(key);
  if (!e) {
    session.counters[type] = (session.counters[type] || 0) + 1;
    e = { type, n: session.counters[type], variants: new Set() };
    session.terms.set(key, e);
  }
  e.variants.add(original.trim());
  const core = normalize(original);
  if (core.length >= 3) e.variants.add(core);
  const name = TYPES[type].label.toUpperCase();
  return TYPES[type].num ? `[${name} ${e.n}]` : `[${name}]`;
}

export function anonymize(text, spans, session) {
  let out = text;
  const sorted = [...spans].sort((a, b) => b.start - a.start);
  const reps = sorted.map(s => ({ s, ph: placeholderFor(session, s.type, text.slice(s.start, s.end)) }));
  for (const { s, ph } of reps) out = out.slice(0, s.start) + ph + out.slice(s.end);
  return out;
}
