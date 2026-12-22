# CaseLens

An AI research assistant for criminal case files. Upload witness statements, police reports, forensic reports and charge sheets, and CaseLens builds:

- **Timeline**: one chronology merged from every document, with each event linked to its source page
- **Contradiction finder**: conflicts between statements (times, places, identities, sequence), quoted side by side
- **Legal mapping**: each offence broken into the elements the prosecution must prove, with the evidence for and against each one
- **Case brief**: parties, key facts, chronology, and the strongest points for prosecution and defence
- **People**: everyone named across the documents, with their role, the files that mention them, and a link to their events on the timeline
- **Cited Q&A**: ask questions in plain language; every answer cites the file and page it came from

Every quote Claude cites is checked against the documents' text, and each citation shows what was found: **✓** the quote is there word for word, **≈** only part of it matches, **⇄** it's in a different document from the one cited, **!** it wasn't found. A wrong page number is corrected automatically. Each analysis says how many quotes were found, and can be filtered to the items with quote problems.

Every citation opens the original PDF page (rendered with pdf.js) with the quoted passage highlighted on it; a text view of the same page is one click away. On screens 1,100 px and wider the page opens in a resizable pane beside the case, so you can click from citation to citation and check each one; on smaller screens it opens over the case. Each contradiction, legal element, defence and brief point can be marked **verified**, **disputed** or **dismissed**, with a note. Each analysis shows how much of it has been reviewed and can be filtered to what's left. Printouts show the marks and notes and leave dismissed items out. A fictional sample case, already processed and analysed, can be opened from the cases page to try everything without uploading files or using API credits.

Built with React, Express, MongoDB and the Claude API.

## How it works

```
Upload PDF/TXT ──► text per page (unpdf) ──► chunks for search
                        │
                        ▼  background job, one document at a time
                Claude: structured extraction
                (people, events, statements, evidence, each with a page number)
                        │
      ┌─────────────────┼──────────────────────────┐
      ▼                 ▼                          ▼
  Timeline         Case-wide analyses          Q&A chat
  (merged from     (contradictions, legal      (BM25 search over chunks,
  extractions,     mapping, brief: Claude      top 8 excerpts to Claude,
  no AI call)      reads the full case file)   [n] markers become citations)
```

- Every Claude response is validated against a schema (structured outputs), so a malformed reply never reaches the database.
- Uploaded PDFs are kept in MongoDB GridFS (`originals` bucket), so no separate file storage is needed. They're deleted with their document or case. Documents uploaded before originals were kept, and TXT files, open in the text view.
- Analyses are cached on the case. When documents are added or reprocessed they're kept but marked out of date (the tabs show ✓ or ●, and **Update analyses** re-runs the stale ones); when a document they cite is deleted they're dropped.
- Quotes are checked word by word, ignoring case, accents, spacing and punctuation, with "…" and [brackets] standing for left-out or replaced words. The same matcher (`shared/quoteMatch.js`) highlights quotes in the viewer, so a quote the check found is one the viewer can mark. A quote found elsewhere, on another page or in another document, gets its citation pointed there and keeps what Claude cited in `cited`. A close match counts only in the cited document. Analyses and document extractions are checked when they're made; analyses saved before checking existed are checked the first time they're opened. The sample case has two deliberate slips (a wrong page and a reworded quote) to show what the marks look like.
- Reviews are stored separately from analyses and keyed by a stable id on each item. When an analysis is re-run, each new item is matched against the old ones and against the reviews' own copies (same section, plus the same headline or the same quoted evidence), so a reworded or reordered finding keeps its review. A review whose finding is no longer there is kept and listed under the analysis, and it comes back if a later run finds the same item again.
- If the full text of a case is too large for one request, the analyses fall back to the per-document extractions.
- Refused requests fall back to another model on the server side (`CLAUDE_FALLBACKS`). Case files describe violent crime, which can trip safety classifiers.

## Running it locally

You need **Node.js 22.9+**, **MongoDB** (local, Docker, or a free [MongoDB Atlas](https://www.mongodb.com/atlas) cluster), and access to the Claude API.

```bash
npm install
cp server/.env.example server/.env
```

Edit `server/.env`:

- `MONGODB_URI`: your MongoDB connection string
- `JWT_SECRET`: a long random string (`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`)
- Claude credentials: `ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart`

No local MongoDB? `docker run -d -p 27017:27017 --name caselens-db mongo:7`.

```bash
npm run dev
```

This starts the API on http://localhost:4000 and the web app on http://localhost:5173.

## Tests

```bash
npm test
```

- Unit tests cover PDF parsing and chunking, quote matching and citation checks, search ranking, timeline and corpus building, and how Claude responses and errors are handled.
- End-to-end API tests run against an in-memory MongoDB with a fake Claude client, so they need no API key and cost nothing. The first run downloads a MongoDB test binary (about 100 MB).

## Deploying

The server serves the built client in production, so you deploy a single web service:

```bash
npm install && npm run build      # build command
NODE_ENV=production npm start     # start command
```

Set `MONGODB_URI`, `JWT_SECRET`, `ANTHROPIC_API_KEY` and `NODE_ENV=production` in the host's environment. `CLIENT_ORIGIN` only matters if the client is served from a different domain.

> Document processing runs in an in-process queue. That's fine for one server instance; for several, move it to a real job queue (see `server/src/services/jobs.js`).

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `CLAUDE_MODEL` | `claude-opus-5-6` | Model for all Claude calls |
| `CLAUDE_EFFORT_EXTRACT` / `_ANALYSIS` / `_CHAT` | `medium` / `high` / `medium` | How hard Claude thinks per task (`low` to `max`): higher is more thorough and more expensive |
| `CLAUDE_FALLBACKS` | `on` | Server-side refusal fallback. Set `off` on Bedrock, Vertex AI or Foundry |
| `MAX_DOC_CHARS` | `1200000` | Largest single document, in characters of text |
| `MAX_CORPUS_CHARS` | `1600000` | Above this, analyses use extractions instead of full text |

## API

All routes except `/api/auth/register`, `/api/auth/login` and `/api/health` need `Authorization: Bearer <token>`.

| Method | Path | |
|---|---|---|
| POST | `/api/auth/register`, `/api/auth/login` | Returns `{ token, user }` |
| GET | `/api/auth/me` | Current user |
| GET/POST | `/api/cases` | List / create cases |
| POST | `/api/cases/sample` | Add the fictional sample case (returns the existing copy if there is one) |
| GET/PATCH/DELETE | `/api/cases/:id` | One case, with cached analyses and `analysisStatus` (`none` / `current` / `outdated`, and `runningSince`) |
| GET/POST | `/api/cases/:id/documents` | List / upload (`multipart/form-data`, field `files`, PDF or TXT, max 10 × 15 MB) |
| GET/DELETE | `/api/documents/:docId` | One document with its page text / remove |
| GET | `/api/documents/:docId/file` | The original PDF (404 for TXT files and older uploads) |
| POST | `/api/documents/:docId/reprocess` | Run extraction again |
| GET | `/api/cases/:id/timeline` | Merged chronology |
| GET | `/api/cases/:id/people` | People named across the documents |
| POST | `/api/cases/:id/analysis/:kind` | `contradictions`, `legal` or `brief`. Every citation with a quote has `check`: `exact`, `partial` (with `match`, the share of words found) or `missing`, and `cited` if it was pointed at a different page or document |
| GET | `/api/cases/:id/reviews` | Reviews of analysis items; `current: false` if the item isn't in the latest run |
| PUT/DELETE | `/api/cases/:id/reviews/:kind/:itemId` | Set `{ status, note }` (`status`: `verified`, `disputed`, `dismissed` or `null`; either field can be sent alone; clearing both removes the review) / remove |
| GET/POST/DELETE | `/api/cases/:id/chat` | Q&A history / ask / clear |

## Privacy and limits

- **Case files are sensitive.** Document text is sent to the Claude API for analysis. Claude Opus 5.6 requires 30-day data retention; organizations on zero data retention should set `CLAUDE_MODEL=claude-opus-5-5`.
- Scanned PDFs without a text layer are rejected; run OCR first.
- Analyses are research aids, not legal advice. Check every point against the source documents.
