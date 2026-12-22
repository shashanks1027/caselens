// End-to-end API tests: real Express app + in-memory MongoDB + fake Claude client.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import * as ai from '../src/services/claude.js';
import { whenIdle } from '../src/services/jobs.js';
import { fakeClaude, ok, taskText } from './helpers/fakeClaude.js';
import { makePdf } from './helpers/pdf.js';

let mongo, app, fake;
let delayAnalysis = 0;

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
    return ok({ documentType: 'Witness statement', title: filename, documentDate: null, author: null, summary: `Summary of ${filename}`, people: [], events, statements: [], evidence: [] });
  }
  const cite = { doc: 'D2', page: 1, quote: 'q' };
  if (/genuine contradiction/.test(t)) {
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

// ---------------------------------------------------------------- analyses

test('analyses run on ready documents, link citations, cache, and clear when documents change', async () => {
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
  let saved = (await request(app).get(`/api/cases/${c._id}`).set(auth)).body.case.analysis;
  assert.equal(saved.contradictions.documentCount, 2);
  assert.equal(saved.legalMapping.offences[0].elements[0].evidence[0].filename, 'b.txt');
  assert.ok(saved.brief.generatedAt);

  await request(app).delete(`/api/documents/${docB._id}`).set(auth);
  saved = (await request(app).get(`/api/cases/${c._id}`).set(auth)).body.case.analysis;
  assert.deepEqual(saved, { contradictions: null, legalMapping: null, brief: null });
});

test('analysis guards: unknown type, too few documents, duplicate runs', async () => {
  const { auth } = await signUp();
  const c = await newCase(auth);
  assert.equal((await request(app).post(`/api/cases/${c._id}/analysis/astrology`).set(auth)).status, 404);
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
