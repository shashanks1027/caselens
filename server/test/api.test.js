// End-to-end API tests: real Express app + in-memory MongoDB + fake Claude client.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import * as ai from '../src/services/claude.js';
import { whenIdle } from '../src/services/jobs.js';
import { fileInfo } from '../src/services/files.js';
import { reviewItems } from '../src/services/reviews.js';
import Case from '../src/models/Case.js';
import Review from '../src/models/Review.js';
import { fakeClaude, ok, taskText } from './helpers/fakeClaude.js';
import { makePdf } from './helpers/pdf.js';

let mongo, app, fake;
let delayAnalysis = 0;
// When set, the fake returns this as the contradictions result
let nextContradictions = null;

// Fake Claude: derives an extraction from "YYYY-MM-DD at HH:MM description" lines in the document
function respond(params) {
  const t = taskText(params);
  if (/Extract the structured facts/.test(t)) {
    const doc = params.messages[0].content[0].text;
    const filename = /filename="([^"]+)"/.exec(doc)[1];
    const pageAt = (i) => (doc.slice(0, i).match(/\[Page (\d+)\]/g) || ['[Page 1]']).length;
    const events = [...doc.matchAll(/(\d{4}-\d{2}-\d{2})(?: at (\d{2}:\d{2}))? ([^\n]+)/g)].map((m) => ({
      date: m[1],
      time: m[2] ?? null,
      approximate: false,
      description: m[3],
      location: null,
      people: [],
      source: filename,
      page: pageAt(m.index),
    }));
    // One statement quoting the document's first line, cited on the wrong page
    const statements = [{ speaker: 'S', claim: 'c', quote: /\[Page 1\]\n([^\n]+)/.exec(doc)?.[1] ?? 'x', page: 2 }];
    return ok({ documentType: 'Witness statement', title: filename, documentDate: null, author: null, summary: `Summary of ${filename}`, people: [], events, statements, evidence: [] });
  }
  const cite = { doc: 'D2', page: 1, quote: 'q' };
  if (/genuine contradiction/.test(t)) {
    if (nextContradictions) return ok(nextContradictions);
    return new Promise((resolve) =>
      setTimeout(
        () =>
          resolve(
            ok({
              summary: 'One conflict',
              contradictions: [
                {
                  title: 'Time of the incident',
                  category: 'timeline',
                  severity: 'high',
                  explanation: '9 pm vs 11 pm',
                  statements: [
                    { doc: 'D1', page: 1, speaker: 'A', quote: 'nine' },
                    { doc: 'D2', page: 1, speaker: 'B', quote: 'eleven' },
                  ],
                  possibleReconciliation: null,
                  followUp: 'Check CCTV',
                },
              ],
            })
          ),
        delayAnalysis
      )
    );
  }
  if (/legal elements/.test(t)) {
    return ok({ jurisdictionAssumed: 'India', offences: [{ offence: 'Murder', basis: 'Charged', elements: [{ element: 'Death caused', status: 'supported', analysis: 'a', evidence: [cite] }], assessment: 'Strong' }], defences: [], evidentiaryGaps: [] });
  }
  if (/case brief/.test(t)) {
    return ok({ caption: 'c', overview: 'o', parties: [], keyFacts: [{ point: 'p', citations: [cite] }], chronology: [], prosecutionPoints: [], defencePoints: [], openQuestions: [], nextSteps: [] });
  }
  if (/Question:/.test(t)) return ok({ answer: 'It was recovered from the drain [1]. Nothing else is known [7].', usedExcerpts: [1] });
  throw new Error(`Unexpected Claude request: ${t.slice(0, 80)}`);
}

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await mongoose.connection.syncIndexes();
  app = createApp();
  fake = fakeClaude(respond);
  ai.setClientForTests(fake);
});

after(async () => {
  await whenIdle();
  await mongoose.disconnect();
  await mongo?.stop();
});

beforeEach(async () => {
  await whenIdle();
  for (const c of Object.values(mongoose.connection.collections)) await c.deleteMany({});
  fake.calls.length = 0;
  delayAnalysis = 0;
});

async function signUp(email = 'ana@example.com') {
  const res = await request(app).post('/api/auth/register').send({ name: 'Ana Lawyer', email, password: 'correct horse' });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { token: res.body.token, user: res.body.user, auth: { Authorization: `Bearer ${res.body.token}` } };
}

async function newCase(auth, body = { title: 'State v. Rao', description: 'Stabbing outside the station' }) {
  const res = await request(app).post('/api/cases').set(auth).send(body);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.case;
}

const WITNESS_A = 'Statement of A.\n2024-03-05 at 21:00 I saw the accused at the station.';
const WITNESS_B = 'Statement of B.\n2024-03-05 at 23:00 I heard shouting.\n2024-03-04 The accused bought a knife.';

async function uploadAndProcess(auth, caseId, files) {
  let req = request(app).post(`/api/cases/${caseId}/documents`).set(auth);
  for (const [name, content] of files) req = req.attach('files', Buffer.from(content), name);
  const res = await req;
  assert.equal(res.status, 201, JSON.stringify(res.body));
  await whenIdle();
  return res.body.documents;
}

// ---------------------------------------------------------------- auth

test('register returns a token and never exposes the password hash', async () => {
  const { user, token } = await signUp('Ana@Example.com');
  assert.ok(token);
  assert.equal(user.email, 'ana@example.com');
  assert.equal(user.passwordHash, undefined);
});

test('emails are case-insensitive for duplicates and login', async () => {
  await signUp('ana@example.com');
  const dup = await request(app).post('/api/auth/register').send({ name: 'Ana', email: 'ANA@example.com', password: 'another pass' });
  assert.equal(dup.status, 409);

  const login = await request(app).post('/api/auth/login').send({ email: 'ANA@EXAMPLE.COM', password: 'correct horse' });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.passwordHash, undefined);
});

test('wrong password and unknown email get the same 401', async () => {
  await signUp();
  const wrong = await request(app).post('/api/auth/login').send({ email: 'ana@example.com', password: 'nope' });
  const unknown = await request(app).post('/api/auth/login').send({ email: 'who@example.com', password: 'nope' });
  assert.equal(wrong.status, 401);
  assert.deepEqual(wrong.body, unknown.body);
});

test('/me needs a valid token', async () => {
  const { auth } = await signUp();
  assert.equal((await request(app).get('/api/auth/me').set(auth)).body.user.name, 'Ana Lawyer');
  assert.equal((await request(app).get('/api/auth/me').set({ Authorization: 'Bearer forged' })).status, 401);
});

// ---------------------------------------------------------------- cases

test('editing only the title keeps the other fields', async () => {
  const { auth } = await signUp();
  const c = await newCase(auth, { title: 'State v. Rao', description: 'Keep me', jurisdiction: 'India' });
  const res = await request(app).patch(`/api/cases/${c._id}`).set(auth).send({ title: 'State v. K. Rao' });
  assert.equal(res.status, 200);
  assert.equal(res.body.case.title, 'State v. K. Rao');
  assert.equal(res.body.case.description, 'Keep me');
  assert.equal(res.body.case.jurisdiction, 'India');

  assert.equal((await request(app).patch(`/api/cases/${c._id}`).set(auth).send({})).status, 400);
});

test("users can't see or touch each other's cases or documents", async () => {
  const ana = await signUp('ana@example.com');
  const ben = await signUp('ben@example.com');
  const c = await newCase(ana.auth);
  const [doc] = await uploadAndProcess(ana.auth, c._id, [['a.txt', WITNESS_A]]);

  assert.equal((await request(app).get(`/api/cases/${c._id}`).set(ben.auth)).status, 404);
  assert.equal((await request(app).delete(`/api/cases/${c._id}`).set(ben.auth)).status, 404);
  assert.equal((await request(app).get(`/api/documents/${doc._id}`).set(ben.auth)).status, 404);
  assert.equal((await request(app).post(`/api/cases/${c._id}/chat`).set(ben.auth).send({ question: 'hello there' })).status, 404);
  assert.deepEqual((await request(app).get('/api/cases').set(ben.auth)).body.cases, []);
});

test('a malformed id is a 404, not a 500', async () => {
  const { auth } = await signUp();
  assert.equal((await request(app).get('/api/cases/not-an-id').set(auth)).status, 404);
  assert.equal((await request(app).get('/api/documents/123').set(auth)).status, 404);
});

test('deleting a case removes its documents and chat', async () => {
  const { auth } = await signUp();
  const c = await newCase(auth);
  await uploadAndProcess(auth, c._id, [['a.txt', WITNESS_A]]);
  await request(app).post(`/api/cases/${c._id}/chat`).set(auth).send({ question: 'Where was the accused?' });

  assert.equal((await request(app).delete(`/api/cases/${c._id}`).set(auth)).status, 204);
  assert.equal(await mongoose.model('Document').countDocuments(), 0);
  assert.equal(await mongoose.model('ChatMessage').countDocuments(), 0);
});

// ---------------------------------------------------------------- documents

test('uploads are processed in the background into a merged timeline', async () => {
  const { auth } = await signUp();
  const c = await newCase(auth);
  const pdf = makePdf(['Statement of B.', '2024-03-05 at 23:00 I heard shouting.']).toString('latin1');

  let req = request(app).post(`/api/cases/${c._id}/documents`).set(auth);
  req = req.attach('files', Buffer.from(WITNESS_A), 'witness-a.txt').attach('files', Buffer.from(pdf, 'latin1'), 'witness-b.pdf');
  const up = await req;
  assert.equal(up.status, 201);
  assert.deepEqual(up.body.documents.map((d) => d.status), ['processing', 'processing']);
  assert.equal(up.body.documents[0].pages, undefined, 'list responses omit the full text');

  await whenIdle();
  const list = await request(app).get(`/api/cases/${c._id}/documents`).set(auth);
  assert.deepEqual(list.body.documents.map((d) => d.status), ['ready', 'ready']);

  const timeline = await request(app).get(`/api/cases/${c._id}/timeline`).set(auth);
  assert.deepEqual(
    timeline.body.events.map((e) => [e.time, e.filename, e.page]),
    [
      ['21:00', 'witness-a.txt', 1],
      ['23:00', 'witness-b.pdf', 2],
    ]
  );

  const one = await request(app).get(`/api/documents/${list.body.documents[1]._id}`).set(auth);
  assert.equal(one.body.document.pages.length, 2);
  assert.equal(one.body.document.chunks, undefined);

  const cases = await request(app).get('/api/cases').set(auth);
  assert.equal(cases.body.cases[0].documentCount, 2);
});

test('one unreadable file rejects the whole upload and saves nothing', async () => {
  const { auth } = await signUp();
  const c = await newCase(auth);
  const res = await request(app)
    .post(`/api/cases/${c._id}/documents`)
    .set(auth)
    .attach('files', Buffer.from(WITNESS_A), 'good.txt')
    .attach('files', Buffer.from('definitely not a pdf'), 'broken.pdf');
  assert.equal(res.status, 400);
  assert.match(res.body.error.message, /broken\.pdf/);
  assert.equal(await mongoose.model('Document').countDocuments(), 0);
});

test('unsupported file types are refused', async () => {
  const { auth } = await signUp();
  const c = await newCase(auth);
  const res = await request(app).post(`/api/cases/${c._id}/documents`).set(auth).attach('files', Buffer.from('x'), 'photo.jpg');
  assert.equal(res.status, 400);
  assert.match(res.body.error.message, /PDF or TXT/);
});

test('a scanned PDF with no text fails with an OCR hint and costs no Claude call', async () => {
  const { auth } = await signUp();
  const c = await newCase(auth);
  const [doc] = await uploadAndProcess(auth, c._id, [['scan.pdf', makePdf(['']).toString('latin1')]]);
  const res = await request(app).get(`/api/documents/${doc._id}`).set(auth);
  assert.equal(res.body.document.status, 'failed');
  assert.match(res.body.document.error, /OCR/);
  assert.equal(fake.calls.length, 0);
});

test('reprocessing a document runs extraction again', async () => {
  const { auth } = await signUp();
  const c = await newCase(auth);
  const [doc] = await uploadAndProcess(auth, c._id, [['a.txt', WITNESS_A]]);
  const res = await request(app).post(`/api/documents/${doc._id}/reprocess`).set(auth);
  assert.equal(res.body.document.status, 'processing');
  await whenIdle();
  assert.equal((await request(app).get(`/api/documents/${doc._id}`).set(auth)).body.document.status, 'ready');
  assert.equal(fake.calls.length, 2);
});

// ---------------------------------------------------------------- original files

const binary = (res, cb) => {
  const chunks = [];
  res.on('data', (c) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

test('uploaded PDFs are kept and can be downloaded by their owner only', async () => {
  const { auth } = await signUp();
  const c = await newCase(auth);
  const pdf = makePdf(['Statement of A.\n2024-03-05 at 21:00 I saw the accused.']);
  const res = await request(app).post(`/api/cases/${c._id}/documents`).set(auth).attach('files', pdf, 'statement.pdf').attach('files', Buffer.from(WITNESS_B), 'b.txt');
  assert.equal(res.status, 201, JSON.stringify(res.body));
  await whenIdle();
  const [pdfDoc, txtDoc] = res.body.documents;
  assert.ok(pdfDoc.fileId);
  assert.equal(txtDoc.fileId, null);

  const file = await request(app).get(`/api/documents/${pdfDoc._id}/file`).set(auth).buffer(true).parse(binary);
  assert.equal(file.status, 200);
  assert.equal(file.headers['content-type'], 'application/pdf');
  assert.match(file.headers['content-disposition'], /^attachment; filename="statement.pdf"/);
  assert.match(file.headers['content-security-policy'], /sandbox/);
  assert.ok(file.body.equals(pdf), 'bytes come back unchanged');

  assert.equal((await request(app).get(`/api/documents/${txtDoc._id}/file`).set(auth)).status, 404);
  const other = await signUp('bo@example.com');
  assert.equal((await request(app).get(`/api/documents/${pdfDoc._id}/file`).set(other.auth)).status, 404);
});

test('non-ASCII filenames download with a safe header', async () => {
  const { auth } = await signUp();
  const c = await newCase(auth);
  const res = await request(app).post(`/api/cases/${c._id}/documents`).set(auth).attach('files', makePdf(['x']), 'बयान "1".pdf');
  await whenIdle();
  const file = await request(app).get(`/api/documents/${res.body.documents[0]._id}/file`).set(auth);
  assert.equal(file.status, 200);
  assert.match(file.headers['content-disposition'], /filename="____ _1_\.pdf"; filename\*=UTF-8''%E0%A4%AC/);
});

test('deleting a document or its case deletes the stored file', async () => {
  const { auth } = await signUp();
  const c = await newCase(auth);
  const up = await request(app).post(`/api/cases/${c._id}/documents`).set(auth).attach('files', makePdf(['one']), 'one.pdf').attach('files', makePdf(['two']), 'two.pdf');
  await whenIdle();
  const [one, two] = up.body.documents;
  assert.ok(await fileInfo(new mongoose.Types.ObjectId(one.fileId)));

  await request(app).delete(`/api/documents/${one._id}`).set(auth);
  assert.equal(await fileInfo(new mongoose.Types.ObjectId(one.fileId)), null);
  assert.ok(await fileInfo(new mongoose.Types.ObjectId(two.fileId)));

  await request(app).delete(`/api/cases/${c._id}`).set(auth);
  assert.equal(await fileInfo(new mongoose.Types.ObjectId(two.fileId)), null);
});

// ---------------------------------------------------------------- analyses

test('analyses run on ready documents, link citations, and cache', async () => {
  const { auth } = await signUp();
  const c = await newCase(auth);
  const [, docB] = await uploadAndProcess(auth, c._id, [['a.txt', WITNESS_A], ['b.txt', WITNESS_B]]);

  const contra = await request(app).post(`/api/cases/${c._id}/analysis/contradictions`).set(auth);
  assert.equal(contra.status, 200, JSON.stringify(contra.body));
  const stmts = contra.body.result.contradictions[0].statements;
  assert.deepEqual(stmts.map((s) => s.filename), ['a.txt', 'b.txt']);
  assert.equal(stmts[1].documentId, String(docB._id));
  assert.equal(contra.body.result.stale, false);

  for (const kind of ['legal', 'brief']) {
    assert.equal((await request(app).post(`/api/cases/${c._id}/analysis/${kind}`).set(auth)).status, 200);
  }
  const res = await request(app).get(`/api/cases/${c._id}`).set(auth);
  const saved = res.body.case.analysis;
  assert.equal(saved.contradictions.documentCount, 2);
  assert.equal(saved.legalMapping.offences[0].elements[0].evidence[0].filename, 'b.txt');
  assert.ok(saved.brief.generatedAt);
  for (const kind of ['contradictions', 'legal', 'brief']) {
    assert.deepEqual(res.body.analysisStatus[kind], { state: 'current', runningSince: null });
  }
});

test('analyses go out of date when documents change, and are dropped when a document they used is deleted', async () => {
  const { auth } = await signUp();
  const c = await newCase(auth);
  const [docA] = await uploadAndProcess(auth, c._id, [['a.txt', WITNESS_A], ['b.txt', WITNESS_B]]);
  await request(app).post(`/api/cases/${c._id}/analysis/contradictions`).set(auth);
  await request(app).post(`/api/cases/${c._id}/analysis/brief`).set(auth);
  const status = async () => (await request(app).get(`/api/cases/${c._id}`).set(auth)).body;

  // A new document: results are kept but reported as out of date
  await uploadAndProcess(auth, c._id, [['c.txt', 'Statement of C.\n2024-03-06 Police arrive.']]);
  let s = await status();
  assert.equal(s.analysisStatus.contradictions.state, 'outdated');
  assert.equal(s.analysisStatus.legal.state, 'none');
  assert.ok(s.case.analysis.contradictions);

  // Re-running brings it up to date; so does reprocessing make it out of date again
  await request(app).post(`/api/cases/${c._id}/analysis/contradictions`).set(auth);
  assert.equal((await status()).analysisStatus.contradictions.state, 'current');
  await request(app).post(`/api/documents/${docA._id}/reprocess`).set(auth);
  await whenIdle();
  assert.equal((await status()).analysisStatus.contradictions.state, 'outdated');

  // Deleting a document that never got processed keeps the results
  const [scan] = await uploadAndProcess(auth, c._id, [['scan.pdf', makePdf(['']).toString('latin1')]]);
  await request(app).delete(`/api/documents/${scan._id}`).set(auth);
  assert.ok((await status()).case.analysis.brief);

  // Deleting one they cite drops them
  await request(app).delete(`/api/documents/${docA._id}`).set(auth);
  s = await status();
  assert.deepEqual(s.case.analysis, { contradictions: null, legalMapping: null, brief: null });
  assert.equal(s.analysisStatus.brief.state, 'none');
});

test('the case list reports document and analysis status', async () => {
  const { auth } = await signUp();
  const c = await newCase(auth);
  await newCase(auth, { title: 'Empty case' });
  await uploadAndProcess(auth, c._id, [['a.txt', WITNESS_A], ['scan.pdf', makePdf(['']).toString('latin1')]]);
  await request(app).post(`/api/cases/${c._id}/analysis/brief`).set(auth);

  const { cases } = (await request(app).get('/api/cases').set(auth)).body;
  const full = cases.find((x) => x._id === c._id);
  assert.equal(full.documentCount, 2);
  assert.deepEqual(full.documents, { ready: 1, processing: 0, failed: 1 });
  assert.deepEqual(full.analyses, { contradictions: 'none', legal: 'none', brief: 'current' });
  assert.equal(full.analysis, undefined, 'analysis bodies are not sent in the list');
  const empty = cases.find((x) => x.title === 'Empty case');
  assert.deepEqual(empty.documents, { ready: 0, processing: 0, failed: 0 });
});

test('analysis guards: unknown type, too few documents, duplicate runs', async () => {
  const { auth } = await signUp();
  const c = await newCase(auth);
  assert.equal((await request(app).post(`/api/cases/${c._id}/analysis/astrology`).set(auth)).status, 404);
  assert.equal((await request(app).post(`/api/cases/${c._id}/analysis/constructor`).set(auth)).status, 404);
  assert.equal((await request(app).post(`/api/cases/${c._id}/analysis/brief`).set(auth)).status, 400);

  await uploadAndProcess(auth, c._id, [['a.txt', WITNESS_A]]);
  const one = await request(app).post(`/api/cases/${c._id}/analysis/contradictions`).set(auth);
  assert.equal(one.status, 400);
  assert.match(one.body.error.message, /two documents/);

  await uploadAndProcess(auth, c._id, [['b.txt', WITNESS_B]]);
  delayAnalysis = 100;
  const [first, second] = await Promise.all([
    request(app).post(`/api/cases/${c._id}/analysis/contradictions`).set(auth),
    new Promise((r) => setTimeout(r, 20)).then(() => request(app).post(`/api/cases/${c._id}/analysis/contradictions`).set(auth)),
  ]);
  assert.equal(first.status, 200);
  assert.equal(second.status, 409);
});

// ---------------------------------------------------------------- chat

test('chat answers carry citations to the right file and page, and history persists', async () => {
  const { auth } = await signUp();
  const c = await newCase(auth);
  assert.equal((await request(app).post(`/api/cases/${c._id}/chat`).set(auth).send({ question: 'Anything?' })).status, 400);

  await uploadAndProcess(auth, c._id, [['a.txt', WITNESS_A], ['b.txt', WITNESS_B]]);
  const res = await request(app).post(`/api/cases/${c._id}/chat`).set(auth).send({ question: 'When was the knife bought?' });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const [q, a] = res.body.messages;
  assert.equal(q.role, 'user');
  assert.equal(a.role, 'assistant');
  // [7] doesn't exist (only the excerpts sent can be cited), so only [1] survives
  assert.deepEqual(a.citations.map((x) => [x.n, x.filename, x.page]), [[1, 'b.txt', 1]]);
  assert.match(a.citations[0].excerpt, /knife/);

  const history = await request(app).get(`/api/cases/${c._id}/chat`).set(auth);
  assert.equal(history.body.messages.length, 2);
  assert.equal((await request(app).delete(`/api/cases/${c._id}/chat`).set(auth)).status, 204);
  assert.equal((await request(app).get(`/api/cases/${c._id}/chat`).set(auth)).body.messages.length, 0);
});

// ---------------------------------------------------------------- people

test('people are merged across documents with their roles and event counts', async () => {
  const { auth } = await signUp();
  const c = await newCase(auth);
  const { body } = await request(app).post('/api/cases/sample').set(auth);
  const { people } = (await request(app).get(`/api/cases/${body.case._id}/people`).set(auth)).body;
  const deepak = people.find((p) => p.name === 'Deepak Arora');
  assert.deepEqual(deepak.roles, ['victim']);
  // Sunita Joshi's statement never names him, so 3 of the 4 documents
  assert.deepEqual(deepak.documents.map((d) => d.filename), ['fir-0012-2025.pdf', 'statement-ramesh-yadav.pdf', 'postmortem-deepak-arora.pdf']);
  assert.ok(deepak.eventCount >= 4);
  // "SI Kavita Rane" appears once, with the title kept
  assert.equal(people.filter((p) => /Kavita Rane/.test(p.name)).length, 1);
  assert.equal((await request(app).get(`/api/cases/${c._id}/people`).set(auth)).body.people.length, 0);
});

// ---------------------------------------------------------------- sample case

test('the sample case is created once per user, fully analysed, with working citations', async () => {
  const { auth } = await signUp();
  const first = await request(app).post('/api/cases/sample').set(auth);
  assert.equal(first.status, 201, JSON.stringify(first.body));
  const id = first.body.case._id;
  assert.equal(first.body.case.sample, true);

  const again = await request(app).post('/api/cases/sample').set(auth);
  assert.equal(again.status, 200);
  assert.equal(again.body.case._id, id);

  const res = await request(app).get(`/api/cases/${id}`).set(auth);
  for (const kind of ['contradictions', 'legal', 'brief']) assert.equal(res.body.analysisStatus[kind].state, 'current');

  const { documents } = (await request(app).get(`/api/cases/${id}/documents`).set(auth)).body;
  assert.equal(documents.length, 4);
  assert.ok(documents.every((d) => d.status === 'ready' && d.fileId));
  const file = await request(app).get(`/api/documents/${documents[0]._id}/file`).set(auth).buffer(true).parse(binary);
  assert.equal(file.status, 200);
  assert.equal(file.body.subarray(0, 5).toString(), '%PDF-');
  const ids = new Set(documents.map((d) => d._id));
  const statement = res.body.case.analysis.contradictions.contradictions[0].statements[0];
  assert.ok(ids.has(statement.documentId));
  assert.equal(statement.filename, 'statement-ramesh-yadav.pdf');

  const timeline = (await request(app).get(`/api/cases/${id}/timeline`).set(auth)).body.events;
  assert.ok(timeline.length >= 10);

  const chat = (await request(app).get(`/api/cases/${id}/chat`).set(auth)).body.messages;
  assert.equal(chat.length, 2);
  assert.ok(chat[1].citations.every((x) => ids.has(x.documentId)));
  assert.equal(fake.calls.length, 0, 'no Claude calls');

  // Other users can't see it, and get their own copy
  const other = await signUp('bo@example.com');
  assert.equal((await request(app).get(`/api/cases/${id}`).set(other.auth)).status, 404);
  const theirs = await request(app).post('/api/cases/sample').set(other.auth);
  assert.equal(theirs.status, 201);
  assert.notEqual(theirs.body.case._id, id);
});

// ---------------------------------------------------------------- reviews

const FIELDS = { contradictions: 'contradictions', legal: 'legalMapping', brief: 'brief' };
const itemsOf = (caseDoc, kind) => reviewItems(kind, caseDoc.analysis[FIELDS[kind]]);

test('every analysis item has an id; reviews save, update, list and clear', async () => {
  const { auth } = await signUp();
  const { case: c } = (await request(app).post('/api/cases/sample').set(auth)).body;
  const caseDoc = (await request(app).get(`/api/cases/${c._id}`).set(auth)).body.case;
  for (const kind of Object.keys(FIELDS)) {
    const ids = itemsOf(caseDoc, kind).map((x) => x.item.id);
    assert.ok(ids.length > 0 && ids.every(Boolean), `${kind} items all have ids`);
    assert.equal(new Set(ids).size, ids.length, `${kind} ids are unique`);
  }
  const item = itemsOf(caseDoc, 'contradictions')[0];
  const url = `/api/cases/${c._id}/reviews/contradictions/${item.item.id}`;

  let res = await request(app).put(url).set(auth).send({ status: 'verified', note: '  Checked against p.1  ' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.review.status, 'verified');
  assert.equal(res.body.review.note, 'Checked against p.1');
  assert.equal(res.body.review.label, item.label);
  assert.equal(res.body.review.current, true);

  // Changing only the note keeps the status, and the reverse
  res = await request(app).put(url).set(auth).send({ note: 'Second look: agree' });
  assert.equal(res.body.review.status, 'verified');
  res = await request(app).put(url).set(auth).send({ status: 'disputed' });
  assert.equal(res.body.review.note, 'Second look: agree');

  const list = (await request(app).get(`/api/cases/${c._id}/reviews`).set(auth)).body.reviews;
  assert.equal(list.length, 1);
  assert.deepEqual([list[0].kind, list[0].itemId, list[0].status, list[0].current], ['contradictions', item.item.id, 'disputed', true]);

  // Clearing both removes it
  res = await request(app).put(url).set(auth).send({ status: null, note: '' });
  assert.equal(res.body.review, null);
  assert.equal((await request(app).get(`/api/cases/${c._id}/reviews`).set(auth)).body.reviews.length, 0);

  // Bad input and other people's cases
  assert.equal((await request(app).put(url).set(auth).send({ status: 'maybe' })).status, 400);
  assert.equal((await request(app).put(url).set(auth).send({})).status, 400);
  assert.equal((await request(app).put(url).set(auth).send({ note: 'x'.repeat(2001) })).status, 400);
  assert.equal((await request(app).put(`/api/cases/${c._id}/reviews/contradictions/nope`).set(auth).send({ status: 'verified' })).status, 404);
  assert.equal((await request(app).put(`/api/cases/${c._id}/reviews/constructor/${item.item.id}`).set(auth).send({ status: 'verified' })).status, 404);
  const other = await signUp('rev-other@example.com');
  assert.equal((await request(app).put(url).set(other.auth).send({ status: 'verified' })).status, 404);
  assert.equal((await request(app).get(`/api/cases/${c._id}/reviews`).set(other.auth)).status, 404);
});

test('reviews follow their item when the analysis is re-run, and come back if it returns', async () => {
  const { auth } = await signUp();
  const c = await newCase(auth);
  await uploadAndProcess(auth, c._id, [['a.txt', WITNESS_A], ['b.txt', WITNESS_B]]);
  const run = async () => (await request(app).post(`/api/cases/${c._id}/analysis/contradictions`).set(auth)).body.result;
  const reviews = async () => (await request(app).get(`/api/cases/${c._id}/reviews`).set(auth)).body.reviews;
  const contradiction = (title, quotes) => ({
    title,
    category: 'timeline',
    severity: 'high',
    explanation: 'e',
    statements: quotes.map((quote, i) => ({ doc: `D${i + 1}`, page: 1, speaker: 'S', quote })),
    possibleReconciliation: null,
    followUp: 'f',
  });

  try {
    const first = await run();
    const timeId = first.contradictions[0].id;
    await request(app).put(`/api/cases/${c._id}/reviews/contradictions/${timeId}`).set(auth).send({ status: 'disputed', note: 'CCTV says 10 pm' });

    // Re-run: the same conflict, worded differently and listed second, plus a new one
    nextContradictions = {
      summary: 's',
      contradictions: [contradiction('Colour of the jacket', ['red jacket', 'dark blue jacket']), contradiction('Timing of the incident: 9 pm vs 11 pm', ['nine', 'eleven'])],
    };
    const second = await run();
    assert.equal(second.contradictions[1].id, timeId, 'the reworded item keeps its id');
    assert.notEqual(second.contradictions[0].id, timeId);
    let list = await reviews();
    assert.deepEqual([list[0].itemId, list[0].current, list[0].note], [timeId, true, 'CCTV says 10 pm']);

    // Re-run without it: the review is kept but no longer current
    nextContradictions = { summary: 's', contradictions: [contradiction('Colour of the jacket', ['red jacket', 'dark blue jacket'])] };
    const third = await run();
    assert.equal(third.contradictions[0].id, second.contradictions[0].id);
    list = await reviews();
    assert.equal(list[0].current, false);
    assert.equal(list[0].label, 'Time of the incident');
    assert.equal((await request(app).put(`/api/cases/${c._id}/reviews/contradictions/${timeId}`).set(auth).send({ status: 'verified' })).status, 404);

    // It comes back in a later run: matched through the review's own copy of the item
    nextContradictions = { summary: 's', contradictions: [contradiction('Time of the incident (9 pm or 11 pm)', ['nine', 'eleven'])] };
    const fourth = await run();
    assert.equal(fourth.contradictions[0].id, timeId);
    assert.equal((await reviews())[0].current, true);

    // An item is never given the id of a different one it doesn't match
    nextContradictions = { summary: 's', contradictions: [contradiction('Weapon recovered', ['a knife was found'])] };
    const fifth = await run();
    assert.notEqual(fifth.contradictions[0].id, timeId);
    await request(app).delete(`/api/cases/${c._id}/reviews/contradictions/${timeId}`).set(auth).expect(204);
    assert.equal((await reviews()).length, 0);
  } finally {
    nextContradictions = null;
  }
});

test('analyses saved before reviews existed get stable ids on first load', async () => {
  const { auth } = await signUp();
  const c = await newCase(auth);
  const legacy = { summary: 's', contradictions: [{ title: 'Old item', category: 'other', severity: 'low', explanation: 'e', statements: [], possibleReconciliation: null, followUp: 'f' }], generatedAt: new Date(), documentCount: 2 };
  await Case.updateOne({ _id: c._id }, { $set: { 'analysis.contradictions': legacy } });

  const [a, b] = await Promise.all([request(app).get(`/api/cases/${c._id}`).set(auth), request(app).get(`/api/cases/${c._id}/reviews`).set(auth)]);
  assert.equal(b.status, 200);
  const id = a.body.case.analysis.contradictions.contradictions[0].id;
  assert.ok(id);
  const stored = await Case.findById(c._id).lean();
  assert.equal(stored.analysis.contradictions.contradictions[0].id, id, 'saved, and the parallel request agreed');
  assert.equal((await request(app).put(`/api/cases/${c._id}/reviews/contradictions/${id}`).set(auth).send({ status: 'dismissed' })).status, 200);
});

test('deleting a case deletes its reviews', async () => {
  const { auth } = await signUp();
  const { case: c } = (await request(app).post('/api/cases/sample').set(auth)).body;
  const caseDoc = (await request(app).get(`/api/cases/${c._id}`).set(auth)).body.case;
  const id = itemsOf(caseDoc, 'brief')[0].item.id;
  await request(app).put(`/api/cases/${c._id}/reviews/brief/${id}`).set(auth).send({ status: 'verified' }).expect(200);
  assert.equal(await Review.countDocuments({ case: c._id }), 1);
  await request(app).delete(`/api/cases/${c._id}`).set(auth).expect(204);
  assert.equal(await Review.countDocuments({ case: c._id }), 0);
});

// ---------------------------------------------------------------- quote checks

test('quotes in an analysis are checked against the documents, and misplaced ones pointed at the right place', async () => {
  const { auth } = await signUp();
  const c = await newCase(auth);
  const [a, b] = await uploadAndProcess(auth, c._id, [['a.txt', WITNESS_A], ['b.txt', WITNESS_B]]);
  const statement = (doc, quote) => ({ doc, page: 1, speaker: 'S', quote });
  nextContradictions = {
    summary: 's',
    contradictions: [
      {
        title: 'Checks',
        category: 'other',
        severity: 'low',
        explanation: 'e',
        statements: [
          statement('D1', 'I saw the accused at the station'),
          statement('D1', 'The accused bought a knife'),
          statement('D2', 'Statement of B. I heard loud shouting'),
          statement('D1', 'the knife was never found'),
        ],
        possibleReconciliation: null,
        followUp: 'f',
      },
    ],
  };
  try {
    const res = await request(app).post(`/api/cases/${c._id}/analysis/contradictions`).set(auth);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const [found, elsewhere, close, missing] = res.body.result.contradictions[0].statements;
    assert.deepEqual([found.check, found.cited], ['exact', undefined]);
    assert.deepEqual([elsewhere.check, elsewhere.documentId, elsewhere.filename, elsewhere.cited.documentId], ['exact', b._id, 'b.txt', a._id]);
    assert.equal(close.check, 'partial');
    assert.equal(missing.check, 'missing');
    assert.equal(res.body.result.quotesChecked, true);
    const saved = (await request(app).get(`/api/cases/${c._id}`).set(auth)).body.case.analysis.contradictions;
    assert.deepEqual(saved.contradictions[0].statements, res.body.result.contradictions[0].statements);
  } finally {
    nextContradictions = null;
  }
});

test('quotes in an extraction are checked when the document is processed', async () => {
  const { auth } = await signUp();
  const c = await newCase(auth);
  await uploadAndProcess(auth, c._id, [['a.txt', WITNESS_A]]);
  const [doc] = (await request(app).get(`/api/cases/${c._id}/documents`).set(auth)).body.documents;
  assert.deepEqual(doc.extraction.statements[0], { speaker: 'S', claim: 'c', quote: 'Statement of A.', page: 1, cited: { page: 2 }, check: 'exact' });
});

test('analyses saved before quote checking get checked once, on first load', async () => {
  const { auth } = await signUp();
  const c = await newCase(auth);
  const [a] = await uploadAndProcess(auth, c._id, [['a.txt', WITNESS_A], ['b.txt', WITNESS_B]]);
  const legacy = {
    jurisdictionAssumed: 'India',
    offences: [{ offence: 'Murder', basis: 'b', assessment: 'a', elements: [{ element: 'e', status: 'supported', analysis: 'a', evidence: [{ doc: 'D1', documentId: a._id, filename: 'a.txt', page: 3, quote: 'I saw the accused at the station' }] }] }],
    defences: [],
    evidentiaryGaps: [],
    generatedAt: new Date(),
  };
  await Case.updateOne({ _id: c._id }, { $set: { 'analysis.legalMapping': legacy } });
  const evidence = (await request(app).get(`/api/cases/${c._id}`).set(auth)).body.case.analysis.legalMapping.offences[0].elements[0].evidence[0];
  assert.deepEqual([evidence.check, evidence.page, evidence.cited.page], ['exact', 1, 3]);
  const stored = (await Case.findById(c._id).lean()).analysis.legalMapping;
  assert.equal(stored.quotesChecked, true);
  assert.ok(stored.offences[0].elements[0].id);
});

test('the sample case shows its two deliberate citation slips', async () => {
  const { auth } = await signUp();
  const { case: c } = (await request(app).post('/api/cases/sample').set(auth)).body;
  const caseDoc = (await request(app).get(`/api/cases/${c._id}`).set(auth)).body.case;
  const [light, knife] = caseDoc.analysis.brief.defencePoints[2].citations;
  assert.deepEqual([light.check, light.page, light.cited.page], ['exact', 2, 1]);
  assert.equal(knife.check, 'partial');
  const docs = (await request(app).get(`/api/cases/${c._id}/documents`).set(auth)).body.documents;
  assert.ok(docs.every((d) => d.extraction.statements.every((s) => s.check === 'exact')));
});
