import { TYPES, findByRules, alignTokens, groupEntities, findKnown, mergeSpans, newSession, anonymize, normalize } from './anon.js';

const TF = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1/dist/transformers.min.js';
const MODEL = 'Xenova/bert-base-multilingual-cased-ner-hrl';
const FLAG = 'mka-model-geladen';

// Erfundene Beispiel-Stationen zum Testen
const DEMOS = [
  '03/2019 – 08/2022 Lagerist, Hansen Logistik GmbH, Neuss\nKommissionierung, Staplerfahren, Inventur. Vorgesetzter: Herr Peter Brandt',
  '09/2022 – heute Produktionshelfer bei Kröger & Söhne KG, Industriestraße 12, 41460 Neuss\nMaschinenbedienung im Schichtbetrieb, Qualitätskontrolle',
  '08/2015 – 07/2018 Ausbildung zur Kauffrau für Büromanagement, Stadtwerke Velbert\nRechnungsprüfung, Ablage, Telefonzentrale',
  '01/2020 – 12/2021 Sachbearbeiterin Einkauf, Nordlicht Medien AG, Düsseldorf\nLieferantengespräche, Bestellungen in SAP. Wichtigster Kunde: Bergmann Bau',
  'Anna Kowalski, Tel. 0211 / 123 45 67, anna.kowalski@beispiel.de, linkedin.com/in/anna-kowalski',
  'Persönliche Daten: geb. am 12.04.1985 in Krefeld, verheiratet',
  '04/2021 – 03/2022 Projektassistenz im Projekt „Lagerumzug Ost“ für den Kunden Weber Möbelhaus, Leitung: Frau Dr. Sabine Ohm',
  '06/2017 – 02/2019 Berufskraftfahrer (C/CE), Spedition Yilmaz, Mönchengladbach\nNah- und Fernverkehr, Ladungssicherung',
  '10/2023 – 09/2025 Umschulung Fachinformatiker Systemintegration, Bildungszentrum Rhein-Ruhr gGmbH, Essen (Abschluss IHK)',
  '2012 – 2014 Reinigungskraft bei Familie Schneider (Privathaushalt), Meerbusch. Danach Aushilfe bei Bäckerei Lindner in Kaarst.',
];

const $ = id => document.getElementById(id);
const esc = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const color = t => `var(--${['PERSON', 'FIRMA', 'ORT', 'ADRESSE'].includes(t) ? t : 'KONTAKT'})`;
const typeOptions = sel => Object.entries(TYPES).map(([k, v]) => `<option value="${k}"${k === sel ? ' selected' : ''}>${v.label}</option>`).join('');

let ner = null, loading = false, session = newSession(), text = '', spans = [], demoIx = 0;
$('addType').innerHTML = typeOptions('PERSON');

// ---------- KI laden ----------
function setKi(title, sub, btn) {
  $('kiText').innerHTML = `<b>${esc(title)}</b><span class="mute">${esc(sub)}</span>`;
  $('kiLoad').hidden = !btn;
}
async function loadModel() {
  if (ner || loading) return;
  loading = true;
  $('kiLoad').disabled = true;
  $('kiBar').hidden = false;
  setKi('KI wird geladen …', 'Programm wird geholt.', true);
  try {
    const { pipeline, env } = await import(TF);
    env.allowLocalModels = false;
    env.backends.onnx.wasm.numThreads = 1;
    const files = {};
    ner = await pipeline('token-classification', MODEL, {
      dtype: 'q8', device: 'wasm',
      progress_callback: p => {
        if (p.status !== 'progress' || !p.total) return;
        files[p.file] = p;
        let l = 0, t = 0;
        for (const f of Object.values(files)) { l += f.loaded; t += f.total; }
        $('kiBar').firstElementChild.style.width = (100 * l / t).toFixed(1) + '%';
        setKi('KI wird geladen …', `${(l / 1048576).toFixed(0)} von ${(t / 1048576).toFixed(0)} MB`, true);
      },
    });
    try { localStorage.setItem(FLAG, '1'); } catch {}
    $('kiBar').hidden = true;
    setKi('KI bereit', 'Modell liegt auf diesem Gerät. Funktioniert jetzt auch offline.', false);
  } catch (e) {
    ner = null;
    $('kiBar').hidden = true;
    setKi('KI konnte nicht laden', 'Internet prüfen und neu versuchen. Bis dahin arbeiten nur die Regeln. (' + (e.message || e) + ')', true);
    $('kiLoad').textContent = 'Neu versuchen';
  }
  $('kiLoad').disabled = false;
  loading = false;
}
$('kiLoad').onclick = loadModel;
try { if (localStorage.getItem(FLAG) === '1') loadModel(); } catch {}

// ---------- Prüfen ----------
async function runModel(full) {
  const ents = [], words = [];
  let off = 0;
  for (const line of full.split('\n')) {
    if (line.trim()) {
      const toks = await ner(line, { ignore_labels: [] });
      const w = alignTokens(line, toks);
      for (const e of groupEntities(line, w)) ents.push({ ...e, start: e.start + off, end: e.end + off });
      words.push(...w, { br: true });
    }
    off += line.length + 1;
  }
  return { ents, words };
}

function showTokens(words) {
  if (!words) { $('tokens').innerHTML = '<span class="mute">KI nicht geladen. Nur Regeln verwendet.</span>'; return; }
  $('tokens').innerHTML = words.map(w => {
    if (w.br) return '<span style="flex-basis:100%"></span>';
    const m = /^[BI]-(PER|ORG|LOC)$/.exec(w.label);
    const t = m && { PER: 'PERSON', ORG: 'FIRMA', LOC: 'ORT' }[m[1]];
    const lab = t ? `${w.label} · ${Math.round(w.score * 100)} %` : (w.label === 'O' ? 'nichts' : w.label);
    return `<span class="tok${t ? ' e' : ''}" ${t ? `style="--c:${color(t)}"` : ''}>${esc(w.pieces.join(' '))}<small>${esc(lab)}</small></span>`;
  }).join('');
}

$('check').onclick = async () => {
  text = $('inp').value.replace(/\r/g, '');
  if (!text.trim()) { $('inp').focus(); return; }
  $('check').disabled = true; $('check').textContent = 'Prüfe …';
  let found = [...findByRules(text), ...findKnown(text, session)];
  let words = null;
  try {
    if (ner) { const r = await runModel(text); found.push(...r.ents); words = r.words; }
  } catch (e) { $('s2note').textContent = 'KI-Fehler: ' + (e.message || e); }
  spans = mergeSpans(text, found, session);
  showTokens(words);
  $('s2note').textContent = (ner ? '' : 'Ohne KI: nur feste Regeln. ') + 'Tippe auf eine Markierung. Typ ändern oder entfernen. Fehlt etwas? Unten hinzufügen.';
  $('check').disabled = false; $('check').textContent = 'Prüfen';
  $('s2').hidden = false; $('s3').hidden = true;
  render();
  $('s2').scrollIntoView({ behavior: 'smooth', block: 'start' });
};

function render() {
  let html = '', pos = 0;
  spans.forEach((s, i) => {
    html += esc(text.slice(pos, s.start));
    html += `<mark data-i="${i}" class="${s.score < 0.7 ? 'low' : ''}" style="--c:${color(s.type)}">${esc(text.slice(s.start, s.end))}</mark>`;
    pos = s.end;
  });
  $('preview').innerHTML = html + esc(text.slice(pos));
  $('finds').innerHTML = spans.length ? spans.map((s, i) => `
    <li id="f${i}" style="--c:${color(s.type)}">
      <span class="t">${esc(s.text)}</span>
      <span class="ctl"><select data-i="${i}" aria-label="Typ">${typeOptions(s.type)}</select><button data-del="${i}" aria-label="Entfernen">✕</button></span>
      <span class="w">${esc(s.why)}${s.score < 0.7 ? ' – unsicher, bitte prüfen' : ''}</span>
    </li>`).join('') : '<li style="--c:var(--line)"><span class="t">Nichts gefunden.</span><span class="w">Übersehenes unten hinzufügen.</span></li>';
}

$('preview').onclick = e => {
  const m = e.target.closest('mark'); if (!m) return;
  const li = $('f' + m.dataset.i);
  li.scrollIntoView({ behavior: 'smooth', block: 'center' });
  li.classList.add('flash'); setTimeout(() => li.classList.remove('flash'), 1200);
};
$('finds').onchange = e => {
  const i = e.target.dataset.i; if (i == null) return;
  spans[i] = { ...spans[i], type: e.target.value, src: 'hand', score: 1, why: 'Von Hand geändert' };
  render();
};
$('finds').onclick = e => {
  const i = e.target.dataset.del; if (i == null) return;
  session.ignore.add(normalize(spans[i].text));
  spans.splice(i, 1);
  render();
};
$('addBtn').onclick = () => {
  const w = $('addTxt').value.trim();
  if (!w) return;
  const low = text.toLowerCase(), needle = w.toLowerCase();
  const add = [];
  let i = 0;
  while ((i = low.indexOf(needle, i)) >= 0) { add.push({ start: i, end: i + needle.length, type: $('addType').value, src: 'hand', score: 1, why: 'Von Hand hinzugefügt' }); i += needle.length; }
  if (!add.length) { $('addMsg').textContent = `„${w}“ steht nicht im Text.`; return; }
  session.ignore.delete(normalize(w));
  spans = mergeSpans(text, [...spans, ...add], session);
  $('addMsg').textContent = `${add.length}× hinzugefügt.`;
  $('addTxt').value = '';
  render();
};

// ---------- Ergebnis ----------
function showMap() {
  const rows = [...session.terms.values()].map(e => {
    const n = TYPES[e.type].label.toUpperCase();
    const vs = [...e.variants], nice = vs.filter(v => v !== normalize(v));
    return `<tr><td>[${n}${TYPES[e.type].num ? ' ' + e.n : ''}]</td><td>${esc((nice.length ? nice : vs).join(' / '))}</td></tr>`;
  });
  $('map').innerHTML = rows.join('') || '<tr><td colspan="2" class="mute">Leer</td></tr>';
}
$('go').onclick = () => {
  $('out').textContent = anonymize(text, spans, session);
  showMap();
  $('copyMsg').textContent = '';
  $('s3').hidden = false;
  $('s3').scrollIntoView({ behavior: 'smooth', block: 'start' });
};
$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText($('out').textContent); $('copyMsg').textContent = 'Kopiert.'; }
  catch {
    const r = document.createRange(); r.selectNodeContents($('out'));
    getSelection().removeAllRanges(); getSelection().addRange(r);
    $('copyMsg').textContent = 'Text markiert – jetzt lange drücken und kopieren.';
  }
};
function clearStation() {
  $('inp').value = ''; text = ''; spans = [];
  $('s2').hidden = true; $('s3').hidden = true; $('addMsg').textContent = '';
  window.scrollTo({ top: 0, behavior: 'smooth' });
  $('inp').focus();
}
$('next').onclick = clearStation;
$('reset').onclick = () => {
  if (!confirm('Neuer Lebenslauf? Alle Zuordnungen werden gelöscht.')) return;
  session = newSession(); showMap(); clearStation();
  $('tokens').innerHTML = '<span class="mute">Noch nichts geprüft.</span>';
};
$('demo').onclick = () => {
  $('inp').value = DEMOS[demoIx];
  $('demoNote').textContent = `Beispiel ${demoIx + 1} von ${DEMOS.length} (erfunden)`;
  demoIx = (demoIx + 1) % DEMOS.length;
};
