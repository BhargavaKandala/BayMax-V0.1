import test from 'node:test';
import assert from 'node:assert/strict';
import { languages, tr, type Key } from '../src/i18n';
import en from '../src/i18n/en-IN.json';
import { C, sizes } from '../src/theme/tokens';
import names from '../src/data/medicines.json';

test('all six languages provide every prompt and preserve its variables', () => {
  assert.equal(languages.length, 6);
  for (const { code } of languages) {
    const messages = require('../src/i18n/' + code + '.json');
    assert.deepEqual(Object.keys(messages).sort(), Object.keys(en).sort());
    const variables = (value: string) => (value.match(/\{\w+\}/g) ?? []).sort();
    for (const key of Object.keys(en) as Key[]) {
      assert.ok(messages[key].trim());
      assert.deepEqual(
        variables(messages[key]),
        variables(en[key]),
        code + ' ' + key,
      );
    }
    const prompt = tr(code, 'voiceReminder', {
      name: 'A',
      time: '08:00',
      medicine: 'M',
      dosage: 'D',
      food: 'F',
    });
    assert.equal(prompt.includes('{'), false);
    assert.ok(prompt.includes('08:00'));
  }
});

test('primary elder text and action labels meet the design contrast and size targets', () => {
  function luminance(hex: string) {
    return [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
      const v = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
      return (
        sum + weight * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
      );
    }, 0);
  }
  for (const [dark, light] of [
    [C.ink, C.bg],
    [C.muted, C.bg],
    [C.navy, C.mint],
    [C.teal, C.white],
    [C.teal, C.mint],
    [C.green, C.white],
    [C.green, C.mint],
    [C.brown, C.pale],
    [C.ink, '#FFCF65'],
    [C.red, C.rose],
  ]) {
    assert.ok(
      (luminance(light) + 0.05) / (luminance(dark) + 0.05) >= 7,
      dark + ' on ' + light,
    );
  }
  assert.ok(
    sizes.elder.target >= 64 && sizes.elder.body >= 20 && sizes.elder.gap >= 16,
  );
  assert.ok(sizes.family.target >= 48);
});

test('medicine names are local, distinct and include the four supplied examples', () => {
  assert.ok(names.length >= 200);
  assert.equal(new Set(names.map((n) => n.toLowerCase())).size, names.length);
  for (const name of [
    'Telma 40',
    'Metformin 500mg',
    'Ecosprin 75',
    'Thyronorm 50mcg',
  ])
    assert.ok(names.includes(name));
});
