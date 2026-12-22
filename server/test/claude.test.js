import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import * as ai from '../src/services/claude.js';
import { fakeClaude, ok } from './helpers/fakeClaude.js';

afterEach(() => ai.setClientForTests(undefined));

const corpus = { text: '<document id="D1" filename="a.pdf">x</document>', mode: 'full', refs: [{ ref: 'D1', documentId: 'id1', filename: 'a.pdf' }] };
const caseInfo = { title: 'State v. Rao', description: '', jurisdiction: 'India', charges: 'Murder' };

test('sends a structured-output request with effort, fallbacks and a cached corpus block', async () => {
  const fake = fakeClaude(() => ok({ summary: 's', contradictions: [] }));
  ai.setClientForTests(fake);
  await ai.findContradictions({ caseInfo, corpus });

  const p = fake.calls[0];
  assert.equal(p.model, 'claude-opus-5-6');
  assert.equal(p.output_config.effort, 'high');
  assert.equal(p.output_config.format.type, 'json_schema');
  assert.deepEqual(p.betas, ['server-side-fallback-2026-07-01']);
  assert.equal(p.fallbacks, 'default');
  assert.equal(p.thinking, undefined, 'adaptive thinking is the default; no thinking param');
  const [corpusBlock, task] = p.messages[0].content;
  assert.deepEqual(corpusBlock.cache_control, { type: 'ephemeral' });
  assert.match(corpusBlock.text, /Jurisdiction: India/);
  assert.match(task.text, /contradiction/i);
});

test('citations in the result are linked back to documents', async () => {
  ai.setClientForTests(fakeClaude(() => ok({ summary: 's', contradictions: [{ title: 't', statements: [{ doc: 'D1', page: 2, speaker: 'A', quote: 'q' }] }] })));
  const r = await ai.findContradictions({ caseInfo, corpus });
  assert.equal(r.contradictions[0].statements[0].filename, 'a.pdf');
  assert.equal(r.contradictions[0].statements[0].documentId, 'id1');
});

test('a refusal becomes a 422 with a readable message', async () => {
  ai.setClientForTests(fakeClaude(() => ({ stop_reason: 'refusal', parsed_output: null, content: [] })));
  await assert.rejects(ai.generateBrief({ caseInfo, corpus }), (e) => e.status === 422 && /declined/.test(e.message));
});

test('schema enforcement failure is retried once', async () => {
  const fake = fakeClaude((_p, n) => (n === 1 ? { stop_reason: 'schema_enforcement_failed', parsed_output: null } : ok({ answer: 'Yes [1].', usedExcerpts: [1] })));
  ai.setClientForTests(fake);
  const r = await ai.answerQuestion({ question: 'q', excerpts: [{ filename: 'a', page: 1, text: 't' }] });
  assert.equal(r.answer, 'Yes [1].');
  assert.equal(fake.calls.length, 2);
});

test('output that fails to parse twice gives a 502', async () => {
  const fake = fakeClaude(() => {
    throw new SyntaxError('Unexpected end of JSON');
  });
  ai.setClientForTests(fake);
  await assert.rejects(ai.extractDocument({ filename: 'a', pagedText: '[Page 1]\nx' }), (e) => e.status === 502);
  assert.equal(fake.calls.length, 2);
});

test('truncated output is reported, not retried', async () => {
  const fake = fakeClaude(() => ({ stop_reason: 'max_tokens', parsed_output: null }));
  ai.setClientForTests(fake);
  await assert.rejects(ai.mapLegalElements({ caseInfo, corpus }), (e) => e.status === 502 && /cut off/.test(e.message));
  assert.equal(fake.calls.length, 1);
});

test('API rate limits map to 503 and bad credentials to a configuration error', async () => {
  const headers = new Headers();
  ai.setClientForTests(fakeClaude(() => {
    throw new Anthropic.RateLimitError(429, { error: { message: 'slow down' } }, 'slow down', headers);
  }));
  await assert.rejects(ai.generateBrief({ caseInfo, corpus }), (e) => e.status === 503);

  ai.setClientForTests(fakeClaude(() => {
    throw new Anthropic.AuthenticationError(401, { error: { message: 'bad key' } }, 'bad key', headers);
  }));
  await assert.rejects(ai.generateBrief({ caseInfo, corpus }), (e) => e.status === 500 && /ANTHROPIC_API_KEY/.test(e.message));
});

test('missing credentials say so instead of retrying', async () => {
  const fake = fakeClaude(() => {
    throw new Anthropic.CredentialsError('Could not resolve authentication method.');
  });
  ai.setClientForTests(fake);
  await assert.rejects(ai.extractDocument({ filename: 'a', pagedText: 'x' }), (e) => e.status === 500 && /ANTHROPIC_API_KEY/.test(e.message));
  assert.equal(fake.calls.length, 1);
});

test('chat includes numbered excerpts and prior turns', async () => {
  const fake = fakeClaude(() => ok({ answer: 'a', usedExcerpts: [] }));
  ai.setClientForTests(fake);
  await ai.answerQuestion({
    question: 'Who found the knife?',
    excerpts: [{ filename: 'r.pdf', page: 3, text: 'Constable Singh found the knife.' }],
    history: [{ role: 'user', content: 'Earlier question' }],
  });
  const content = fake.calls[0].messages[0].content;
  assert.match(content, /<excerpt n="1" file="r.pdf" page="3">/);
  assert.match(content, /User: Earlier question/);
  assert.match(content, /Question: Who found the knife\?/);
});
