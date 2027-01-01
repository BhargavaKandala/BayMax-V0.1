import test from 'node:test';
import assert from 'node:assert/strict';
import data from '../src/data/interactions.json';
import { tr, languages, type Key } from '../src/i18n';
import type { Medication } from '../src/db/domain';
import {
  pairs,
  checkDraft,
  screen,
  ingredient,
  citation,
  syncedScreen,
} from '../src/services/interactions';

test('252 unique listed pairs work in either order. Ambiguous combinations stay unmatched', () => {
  assert.equal(pairs.length, 252);
  const keys = new Set<string>();
  for (const p of pairs) {
    assert.notEqual(p.drug, p.partner);
    keys.add([p.drug, p.partner].sort().join('/'));
    for (const [a, b] of [
      [p.drug, p.partner],
      [p.partner, p.drug],
    ]) {
      assert.deepEqual(screen([a], b), { warnings: [p], unmatched: 0 });
      assert.deepEqual(screen([b, a, a]), { warnings: [p], unmatched: 0 });
      assert.deepEqual(screen([a], b + ' + Sample'), { warnings: [], unmatched: 1 });
    }
    const source = citation(p);
    assert.match(
      source.url,
      /^https:\/\/dailymed\.nlm\.nih\.gov\/dailymed\/drugInfo\.cfm\?setid=[a-f0-9-]{36}$/,
    );
    const record = data.sources[p.drug as keyof typeof data.sources];
    assert.ok(Object.hasOwn(record.sections, p.section));
    for (const lang of languages) {
      const effect = tr(lang.code, p.effect as Key, { drug: p.drug, partner: p.partner });
      assert.ok(effect && !effect.includes('{'));
    }
  }
  assert.equal(keys.size, 252);
  assert.equal(Object.keys(data.sources).length, 14);
  assert.deepEqual(
    ['contra', 'avoid', 'review'].map((level) => pairs.filter((p) => p.level === level).length),
    [22, 33, 197],
  );
});

test('expanded pairs respect label exceptions and the direction of exposure changes', () => {
  assert.equal(screen(['Apixaban', 'Clarithromycin']).warnings.length, 0);
  assert.equal(screen(['Apixaban', 'Rifampicin']).warnings[0].level, 'avoid');
  assert.equal(screen(['Sertraline hydrochloride', 'Linezolid']).warnings[0].level, 'contra');
  assert.equal(screen(['Amiodarone', 'Warfarin']).warnings[0].effect, 'ddiBleed');
  assert.equal(screen(['Spironolactone', 'Trimethoprim']).warnings[0].effect, 'ddiPotassium');
  assert.equal(screen(['Sertraline', 'Cimetidine']).warnings.length, 0);
  assert.equal(screen(['Phenytoin', 'Digoxin']).warnings[0].effect, 'ddiLower');
  assert.equal(screen(['Phenytoin', 'Sertraline']).warnings[0].effect, 'ddiExposure');
});

test('whole ingredient aliases and simple strengths only', () => {
  for (const [key, value] of Object.entries(data.aliases)) assert.equal(ingredient(key), value);
  assert.equal(ingredient(' WARFARIN  sodium 2.5 mg Tablets '), 'Warfarin');
  assert.equal(ingredient('Levothyroxine50mcg'), 'Levothyroxine');
  assert.equal(ingredient('Aspirin Capsule'), 'Aspirin');
  for (const name of [
    '',
    'Aspirin-like',
    'Clopidogrel/Aspirin',
    'Telma 40',
    'Warfarin 5mg + Aspirin',
    'Diclofenac gel',
    'No Aspirin',
    'Aspirin XR',
  ]) {
    assert.equal(ingredient(name), undefined);
  }
  assert.deepEqual(screen(['Warfarin', 'Aspirin XR', 'Sample']), { warnings: [], unmatched: 2 });
});

test('triage follows labels, separates precautions and never infers drug classes', () => {
  const found = screen([
    'Aspirin',
    'Warfarin',
    'Clarithromycin',
    'Simvastatin',
    'Omeprazole',
    'Clopidogrel',
  ]);
  assert.deepEqual(
    found.warnings.map(({ level, effect }) => [level, effect]),
    [
      ['contra', 'ddiMuscle'],
      ['avoid', 'ddiPlatelet'],
      ['review', 'ddiBleed'],
      ['review', 'ddiBleed'],
      ['review', 'ddiWarfarin'],
    ],
  );
  assert.equal(screen(['Clarithromycin', 'Rivaroxaban']).warnings.length, 0);
  assert.equal(screen(['Tizanidine', 'Ciprofloxacin']).warnings[0].level, 'contra');
  assert.equal(screen(['Digoxin', 'Amiodarone']).warnings[0].effect, 'ddiDigoxin');
  assert.equal(screen(['Lithium carbonate', 'Ibuprofen']).warnings[0].effect, 'ddiLithium');
  assert.equal(screen(['Metformin', 'Topiramate']).warnings[0].effect, 'ddiAcid');
  assert.equal(screen(['Calcium carbonate', 'Levothyroxine']).warnings[0].effect, 'ddiThyroid');
});

test('draft ignores old version, other family, archived and unrelated pairs regardless of timing', () => {
  const med = (id: string, name: string, elder_id = 'me', is_active = true): Medication => ({
    id,
    elder_id,
    name,
    is_active,
    frequency_type: 'SPECIFIC_DAYS',
    days_of_week: [3],
    reminder_times: ['23:00'],
    dosage: 'sample',
    food_instruction: 'ANYTIME',
    created_at: '',
    client_updated_at: '',
  });
  const list = [
    med('a', 'Warfarin'),
    med('b', 'Warfarin', 'other'),
    med('c', 'Warfarin', 'me', false),
    med('d', 'Tizanidine'),
    med('e', 'Ciprofloxacin'),
  ];
  assert.deepEqual(checkDraft(med('a', 'Aspirin'), list).warnings, []);
  const add = { ...med('new', 'Aspirin'), days_of_week: [1], reminder_times: ['12:00'] };
  assert.equal(checkDraft(add, list).warnings.length, 1);
  assert.equal(checkDraft(add, [...list, med('f', 'Rivaroxaban')]).warnings.length, 2);
});

test('server pairs must match bundled edition and known citations', () => {
  const payload = {
    edition: data.edition,
    pairs: [['Warfarin', 'Aspirin'] as [string, string]],
    unmatched: 1,
  };
  assert.deepEqual(syncedScreen(payload), screen(['Aspirin', 'Warfarin', 'Unknown']));
  assert.throws(() => syncedScreen({ ...payload, edition: 'stale' }));
  assert.throws(() => syncedScreen({ ...payload, pairs: [['Unknown', 'Unknown']] }));
});
