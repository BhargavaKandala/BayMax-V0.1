import test from 'node:test';
import assert from 'node:assert/strict';
import { readPaise, rupees, unitPrice, sameProduct, type Quote } from '../src/services/prices';

test('rupees accept exact paise and Indian numerals without silently rounding', () => {
  for (const s of ['12.50', '12.5', '१२.५०', '১২.৫০', '౧౨.౫', '௧௨.௫௦']) assert.equal(readPaise(s), 1250);
  assert.equal(readPaise('0.01'), 1);
  assert.equal(readPaise('999999.99'), 99999999);
  for (const bad of ['', '0', '1.000', '-2', '1e2', '2,50', '3.', '1 5', '1000000'])
    assert.equal(readPaise(bad), 0);
});
test('unit prices show approximation and never round a positive quote to zero', () => {
  assert.equal(rupees(150), '₹1.50');
  assert.equal(unitPrice({ paise: 1500, quantity: 3 }), '₹5.00');
  assert.equal(unitPrice({ paise: 1000, quantity: 3 }), '≈ ₹3.33');
  assert.equal(unitPrice({ paise: 1, quantity: 3 }), '< ₹0.01');
});
test('only the same listing and product count as a replacement quote', () => {
  const sample = { pharmacy_id: 'n12', generic_name: 'Example A' } as Quote;
  assert.ok(sameProduct(sample, 'n12', ' example  a '));
  assert.ok(!sameProduct(sample, 'n12', ''));
  assert.ok(!sameProduct(sample, 'n1', 'Example A'));
});
