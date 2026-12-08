// Weekly refresh: searches the web via the Claude API, validates results, archives last week, writes data.json.
// Env: ANTHROPIC_API_KEY (required), MODEL (default claude-sonnet-5-5), MOCK_RESPONSE=path.json (offline test).
import fs from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const P = (...a) => path.join(ROOT, ...a);
const MODEL = process.env.MODEL || 'claude-sonnet-5-5';
const MIN_ITEMS = 5, MAX_PER_FIRM = 3, BOOK_COOLDOWN_DAYS = 183;
const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const norm = u => { try { const x = new URL(u); x.hash = ''; return (x.origin + x.pathname).replace(/\/$/, '').toLowerCase(); } catch { return ''; } };
const isoWeek = d => { const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); const n = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - n); const y = t.getUTCFullYear(); return `${y}-W${String(Math.ceil(((t - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7)).padStart(2, '0')}`; };
const today = new Date(), todayStr = today.toISOString().slice(0, 10), week = isoWeek(today);

const old = read(P('data.json'));
fs.mkdirSync(P('archive'), { recursive: true });
const archFiles = () => fs.readdirSync(P('archive')).filter(f => /^\d{4}-W?\d{2}\.json$/.test(f)).sort();
const archived = archFiles().map(f => read(P('archive', f)));
const seenUrls = new Set([...archived, old].flatMap(d => (d.articles || []).map(a => norm(a.url))));
const recentBooks = new Map(); // bookId -> last date used
for (const d of [...archived, old]) if (d.bookOfTheWeek && d.lastUpdated) recentBooks.set(d.bookOfTheWeek, d.lastUpdated);
const bookBlocked = id => recentBooks.has(id) && (today - new Date(recentBooks.get(id))) / 864e5 < BOOK_COOLDOWN_DAYS;

const prompt = `Today is ${todayStr} (ISO week ${week}). You maintain a weekly "Product Leadership Radar" for a Product Manager growing toward Head of Product/CPO, with a strong AI focus.

THEMES (every item must map to at least one):
${Object.entries(old.themes).map(([k, v]) => `${k}. ${v}`).join('\n')}

SEARCH these sources for content published in the last 7-14 days (widen to 30 days only if too few results): McKinsey, BCG, Bain, Deloitte, Accenture, Strategy& (PwC), EY-Parthenon, KPMG, Oliver Wyman, Kearney, Roland Berger, Gartner, Forrester, IDC, TSIA, S&P Global Market Intelligence, Statista. Use supplementary voices (Lenny's Newsletter, SVPG, Reforge, Mind the Product, HBR, a16z, Sequoia, First Round Review) only where the main sources lack coverage, with sourceType "Other". Run separate searches per firm or topic. Prefer the firm's own site over aggregators.

RULES: Never invent articles, URLs, statistics or dates. Every url must come from a search result you actually retrieved. If the page shows no exact publish date use "date": null and describe it in "dateLabel". If read time is unknown use null. Return fewer items rather than fabricate. Max ${MAX_PER_FIRM} items per firm. Cover at least 4 of themes 1-6. Each item must pass: "Would a CPO-track PM act on this?" Summaries: 2-3 sentences in your own words, framed as why it matters for a future Head of Product; no copied text; any quote under 15 words. Mark access as Free, Registration or Paywalled. Skip these already-used URLs: ${[...seenUrls].slice(0, 60).join(', ') || 'none'}.

Choose bookOfTheWeek from this list of ids, avoiding: ${[...recentBooks.keys()].filter(bookBlocked).join(', ') || 'none'}. Ids: ${old.books.map(b => b.id).join(', ')}.

Final answer: ONLY a JSON object, no markdown fences:
{"themeOfTheWeek":"one line","bookOfTheWeek":"id","articles":[{"id":"${week}-short-slug","title":"","source":"","sourceType":"Consulting|Research|Other","date":"YYYY-MM-DD|null","dateLabel":"","themes":[1],"summary":"","readMins":null,"url":"","access":"Free|Registration|Paywalled"}],"pulse":[{"text":"","source":"","url":""}],"selection_notes":["one-line justification per item"]}
Articles: 8-10 if quality allows. Pulse: 4-6 data-backed insights on how AI and the product market/PM role are evolving, each with a source link.`;

async function callApi() {
  if (process.env.MOCK_RESPONSE) return read(process.env.MOCK_RESPONSE);
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY missing');
  let messages = [{ role: 'user', content: prompt }], blocks = [];
  for (let turn = 0; turn < 8; turn++) {
    const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: MODEL, max_tokens: 8000, messages, tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 25 }] }) });
    if (!r.ok) throw new Error(`API ${r.status}: ${await r.text()}`);
    const j = await r.json(); blocks.push(...j.content);
    if (j.stop_reason !== 'pause_turn') return { content: blocks };
    messages = [{ role: 'user', content: prompt }, { role: 'assistant', content: blocks }];
  }
  throw new Error('Too many continuation turns');
}

const resp = await callApi();
const found = new Set(); // URLs that really appeared in search results
for (const b of resp.content) if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) for (const x of b.content) if (x.url) found.add(norm(x.url));
const text = resp.content.filter(b => b.type === 'text').map(b => b.text).join('');
const m = text.match(/\{[\s\S]*\}/); if (!m) throw new Error('No JSON in model answer');
const out = JSON.parse(m[0]);

const notes = [], dropped = [];
const okDate = d => d === null || (/^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(new Date(d)) && new Date(d) <= today);
const perFirm = {};
const articles = (out.articles || []).filter(a => {
  const why = !a.title || !a.url ? 'missing field' : !found.has(norm(a.url)) ? 'URL not in search results' : seenUrls.has(norm(a.url)) ? 'already used'
    : !okDate(a.date ?? null) ? 'bad date' : !Array.isArray(a.themes) || !a.themes.some(t => old.themes[t]) ? 'no valid theme'
    : (perFirm[a.source] = (perFirm[a.source] || 0) + 1) > MAX_PER_FIRM ? 'firm cap' : '';
  if (why) dropped.push(`${a.title || '?'} (${why})`); return !why;
}).map(a => ({ ...a, date: a.date ?? null, readMins: a.readMins ?? null, themes: a.themes.filter(t => old.themes[t]) }));
const pulse = (out.pulse || []).filter(p => p.text && p.url && found.has(norm(p.url))).slice(0, 6);

const leadership = new Set(articles.flatMap(a => a.themes).filter(t => t <= 6));
if (articles.length < MIN_ITEMS) throw new Error(`Only ${articles.length} valid articles (min ${MIN_ITEMS}); data.json left untouched. Dropped: ${dropped.join('; ')}`);
if (leadership.size < 4) notes.push(`WARNING: only ${leadership.size}/6 leadership themes covered`);
if (pulse.length < 4) notes.push(`WARNING: only ${pulse.length} verified pulse items`);

let book = out.bookOfTheWeek;
if (!old.books.some(b => b.id === book) || bookBlocked(book)) { const alt = old.books.find(b => !bookBlocked(b.id) && b.id !== old.bookOfTheWeek); notes.push(`Book "${book}" invalid/recent; used "${alt?.id}"`); book = alt?.id || old.bookOfTheWeek; }

// archive last week (only if it is a different week), then write the new data
const prevKey = (old.week || '').replace(/^(\d{4})-W?(\d{2})$/, '$1-W$2');
if (prevKey && prevKey !== week) fs.writeFileSync(P('archive', `${prevKey}.json`), JSON.stringify({ week: old.week, lastUpdated: old.lastUpdated, themeOfTheWeek: old.themeOfTheWeek, bookOfTheWeek: old.bookOfTheWeek, articles: old.articles, pulse: old.pulse }, null, 1));
const next = { ...old, lastUpdated: todayStr, week, themeOfTheWeek: out.themeOfTheWeek || old.themeOfTheWeek, bookOfTheWeek: book, articles, pulse,
  archiveIndex: archFiles().map(f => `archive/${f}`).reverse() };
fs.writeFileSync(P('data.json'), JSON.stringify(next, null, 1));
fs.writeFileSync(P('last-run-report.md'), `# Refresh ${todayStr} (${week})\nModel: ${MODEL}\nKept ${articles.length}, dropped ${dropped.length}\n\n## Selection notes\n${(out.selection_notes || []).map(n => '- ' + n).join('\n')}\n\n## Dropped\n${dropped.map(d => '- ' + d).join('\n') || '- none'}\n\n## Warnings\n${notes.map(n => '- ' + n).join('\n') || '- none'}\n`);
console.log(`OK: ${articles.length} articles, ${pulse.length} pulse items, dropped ${dropped.length}. See last-run-report.md`);
