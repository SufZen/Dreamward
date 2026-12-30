// node --experimental-strip-types --test apps/web/test/journey.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCourse, maxPackBytes } from '../src/features/journey/content.ts';
import { initial, parseProgress, toggleDay } from '../src/features/journey/progress.ts';

const ids = Array.from({ length: 21 }, (_, i) => i + 1);

function sample() {
  const days = ids.map(day => ({ day, title: 'Test', question: '?', principle: 'Test', exercise: 'Exercise',
    artifact: 'Note', script: 'Script', example: 'Example', prompt: 'Prompt', practiceHint: 'Hint' }));
  const captions = 'WEBVTT\n\n00:00:00.000 --> 00:00:24.000\nCaption';
  const film = { video: 'GkXfo59C', poster: '/9j/AA==', he: captions, en: captions };
  return { course: 'journey-21', version: '0.1', he: days, en: structuredClone(days), openings: [film, film, film] };
}

test('local participant file has complete translations and a versioned, ordered set of IDs', () => {
  assert.deepEqual(parseCourse(JSON.stringify(sample())), sample());
  const withDialogue = sample();
  withDialogue.he[0].dialogue = ['A', 'B'];
  assert.deepEqual(parseCourse(JSON.stringify(withDialogue)), withDialogue);
  for (const mutate of [
    p => p.he.pop(), p => p.en[1].day = 1, p => p.he[9].question = '', p => p.version = '0.2',
    p => p.en[4].prompt = {}, p => p.openings.pop(), p => p.openings[0].he = 'missing',
  ]) {
    const pack = sample();
    mutate(pack);
    assert.throws(() => parseCourse(JSON.stringify(pack)));
  }
});

test('unknown fields, coach material, external media and oversized files fail closed', () => {
  for (const mutate of [
    p => p.he[5].facilitatorNote = 'internal', p => p.notes = [], p => p.openings[1].video = 'https://example.org/',
    p => p.en[0].dialogue = [{ note: 'internal' }], p => p.he[0].dialogue = [], p => p.he[2].dialogue = [''],
    p => p.openings[0].poster = 'data:text/html,untrusted', p => p.en[3].prompt = 'x'.repeat(5001),
  ]) {
    const pack = sample();
    mutate(pack);
    assert.throws(() => parseCourse(JSON.stringify(pack)));
  }
  assert.throws(() => parseCourse(' '.repeat(maxPackBytes + 1)));
});

test('a browser record only restores known markers and preferences', () => {
  assert.deepEqual(parseProgress(null), initial);
  assert.deepEqual(parseProgress('{'), initial);
  assert.deepEqual(parseProgress('null'), initial);
  assert.deepEqual(parseProgress(JSON.stringify({
    current: -1, done: [7, 0, 7, '3', {}, 14, 21, 22], pace: 'fast', mode: 'hidden',
    started: false, summary: true, text: 'not part of progress',
  })), { ...initial, done: [7, 14, 21], mode: 'hidden' });
});

test('any day can be marked, revisited, unmarked or skipped independently', () => {
  const progress = { ...initial, started: true, current: 14, pace: 'flexible' };
  const review = toggleDay(progress, 14);
  assert.deepEqual(review.done, [14]);
  assert.deepEqual(toggleDay(review, 14), progress);
  const summary = { ...ids.reduce(toggleDay, progress), current: 21, summary: true };
  assert.deepEqual(parseProgress(JSON.stringify(summary)), summary);
  assert.deepEqual(initial.done, []);
});
