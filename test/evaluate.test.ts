import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { BaselineRouter } from '../src/baseline.ts';
import { loadConfig } from '../src/config.ts';
import { evaluate, report } from '../src/evaluate.ts';
import { at, email, mailing, reply, telegram } from '../fixtures/helpers.ts';
import { COMPANIES, OUTBOUND } from '../fixtures/world.ts';

const config = loadConfig(fileURLToPath(new URL('../config/example.json', import.meta.url)));

test('the simple routing follows its seven rules', () => {
  const router = new BaselineRouter(config, COMPANIES, OUTBOUND);
  const recruiter = email('t1', at('2026-12-04', '10:00'), ['Ana Ruiz', 'ana.ruiz@brindle.example'], 'Poste', 'Bonjour');
  const first = router.route(recruiter);
  assert.equal(first.queue, 'act_today');
  assert.equal(first.company, 'brindle-labs.example', 'secondary domain of a listed company');
  assert.equal(first.contact, 'ana-ruiz');
  assert.equal(router.route({ ...recruiter, id: 't2' }).queue, 'none', 'same Message-ID');

  assert.equal(router.route(mailing('t3', at('2026-12-04', '11:00'), ['News', 'news@letter.example'], 'N°1', 'Texte')).crm_write, false);

  const answer = router.route(reply('t4', at('2026-12-04', '12:00'), ['Thomas Petit', 'thomas.petit@seraph.example'], 1, 'STOP'));
  assert.deepEqual([answer.queue, answer.flags, answer.contact], ['act_today', ['stop_sequence'], 'thomas-petit']);

  const note = router.route(telegram('t5', at('2026-12-04', '18:00'), '/contact Jo Lee @ Orvane'));
  assert.deepEqual([note.queue, note.due, note.company], ['follow_up', '2026-12-07', null]);
});

test('the evaluation reads each held-out set and reports both routings', () => {
  for (const [set, size] of [['holdout', 42], ['holdout-2', 41], ['holdout-3', 43]] as const) {
    const result = evaluate(config, set);
    assert.equal(result.labels.length, size);
    assert.equal(result.chain.decisions.length, size);
    assert.equal(result.baseline.decisions.length, size);
    const text = report(result);
    assert.match(text, new RegExp(`\\| Queue right \\| \\d+/${size} \\| \\d+/${size} \\|`));
    assert.match(text, new RegExp(`\\| Type right \\| \\d+/${size} \\| not attempted \\|`));
  }
});
