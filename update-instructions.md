# Product Leadership Radar: update & deployment guide

## Files
- `index.html`: renders everything; contains no weekly content.
- `data.json`: the current week (articles, pulse, book of the week, books, skills).
- `archive/YYYY-WW.json`: previous weeks. Each file has an `articles` array. List each file in `archiveIndex` inside `data.json`.

## Schema (data.json)
`lastUpdated`, `week`, `themeOfTheWeek`, `bookOfTheWeek` (a book `id`), `archiveIndex[]`, `themes{1..10}`,
`articles[]` {id, title, source, sourceType (Consulting|Research|Other), date (ISO or null), dateLabel, themes[], summary, readMins (number or null), url, access (Free|Registration|Paywalled)},
`pulse[]` {text, source, url}, `books[]` {id, title, author, themes[], takeaway, why}, `skills[]` {id, good, resources[], exercise}.

## Run locally
Opening the file directly blocks `fetch()`. From this folder run `python3 -m http.server 8000` and open http://localhost:8000.

## Weekly refresh prompt (paste into Claude with web search, or use in the automation)

```
You maintain my "Product Leadership Radar" (Product Manager to Head of Product/CPO, strong AI focus).
Today is <DATE>. Current data.json is attached.

1. SEARCH: for each source (McKinsey, BCG, Bain, Deloitte, Accenture, Strategy&, EY-Parthenon, KPMG, Oliver Wyman, Kearney, Roland Berger, Gartner, Forrester, IDC, TSIA, S&P Global Market Intelligence, Statista), find content published in the last 7-14 days. Use supplementary voices (Lenny's Newsletter, SVPG, Reforge, Mind the Product, HBR, a16z, Sequoia, First Round Review) only where the main sources lack coverage, and label sourceType "Other".
2. VERIFY: every URL must come from a real search result you opened. Use the firm's own site, not aggregators. Never invent titles, statistics, URLs or dates. If the page does not show an exact date, set date to null and say so in dateLabel. If readMins is unknown, use null. If fewer than 8 items qualify, return fewer.
3. SELECT 8-10 items. Test: "Would a CPO-track PM act on this?" Max 3 items per firm. Cover at least 4 of the 6 leadership themes (1-6). Tag each with themes 1-10. Add a one-sentence justification in a separate "selection_notes" list (not in data.json).
4. WRITE: summaries of 2-3 sentences in your own words ("why it matters for a future Head of Product"). Quotes under 15 words, at most one per source. Mark access as Free, Registration or Paywalled.
5. PULSE: 4-6 insights on AI and the product market, each with a source and link.
6. BOOK OF THE WEEK: pick a book from `books` that was not book of the week in the last 6 months (check archive files). Rotate the shelf only with real, well-known books.
7. OUTPUT: (a) the new data.json; (b) the previous data.json saved as archive/<year>-<week>.json (articles only is enough); (c) an updated archiveIndex. Return valid JSON only, plus selection_notes separately.
```

## Optional automation (GitHub Pages + GitHub Actions + Claude API)
1. Create a free GitHub account and a new public repository. Click "Add file > Upload files" and upload `index.html`, `data.json`, `update-instructions.md`.
2. Settings > Pages > Source "Deploy from a branch", branch `main`, folder `/ (root)`. Your site appears at `https://<user>.github.io/<repo>/`.
3. Get an API key at console.anthropic.com. In the repo: Settings > Secrets and variables > Actions > New repository secret, name `ANTHROPIC_API_KEY`.
4. The repo already needs these two files (included in this folder): `scripts/refresh.mjs` and `.github/workflows/refresh.yml`. Upload them with the same folder structure (GitHub's "Upload files" accepts dragged folders). Also create an empty `archive/` folder by adding a file `archive/.gitkeep`.
5. Optional: set a repository variable `MODEL` if you want a different Claude model (default `claude-sonnet-5-5`).
6. Test it: Actions tab > weekly-refresh > "Run workflow". Then open `last-run-report.md` in the repo: it lists what was kept, what was dropped and why, and any warnings. Spot-check a few links before trusting the feed.

### What the script enforces automatically
- Drops any article or pulse link that did not appear in the real search results of that run (anti-fabrication check).
- Drops duplicates of earlier weeks, future dates, items without a valid theme, and more than 3 items per firm.
- Aborts without touching `data.json` if fewer than 5 articles survive; warns if fewer than 4 leadership themes or 4 pulse items.
- Moves last week into `archive/YYYY-Www.json`, updates `archiveIndex`, and blocks a book of the week used in the last ~6 months.
- Cannot check that a summary is accurate, so a quick read of each new item stays your job.

Netlify alternative: drag the folder onto app.netlify.com/drop.

## Assumptions
- Exact publish dates were not visible for several McKinsey, BCG and Bain pages, so those items use `date: null`; read times are `null` unless the page stated one.
- The sample week is a seed: most items are from Jun-Sep 2026, not strictly the last 14 days. The first automated run will correct that.
- Books are well-known titles from my knowledge and carry no links. Self-assessment and tracker data live only in this browser's localStorage.
- Gartner abstract pages are public, but the full research is client-only.

## Next improvements
1. Add per-skill "evidence log" notes and a trend line of your self-scores over time.
2. Add a weekly email or RSS digest generated from `data.json`.
3. Add forum-style "decision exercises": a monthly real case with a rubric for scoring your own answer.
