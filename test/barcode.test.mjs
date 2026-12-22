import test from 'node:test';
import assert from 'node:assert/strict';
import { validBarcode, scanRegion } from '../src/barcode.ts';

test('accepts EAN-8, UPC-A and EAN-13 without losing leading zeroes', () => {
  for (const code of ['96385074', '036000291452', '0036000291452', '3017620422003']) {
    assert.ok(validBarcode(code));
    assert.equal(validBarcode(code.slice(0, -1) + '9'), false);
  }
  for (const code of ['00000000', '123', 'abc85074', '30176204220030']) assert.equal(validBarcode(code), false);
});

test('scanner crops the visible center of portrait and landscape video at both zoom levels', () => {
  for (const [width, height] of [[1080, 1920], [1920, 1080]]) {
    for (const zoom of [1, 2]) {
      const { x, y, w, h } = scanRegion(width, height, 1.5, zoom);
      assert.equal(2*x+w, width);
      assert.equal(2*y+h, height);
      assert.equal(w*zoom, Math.min(width, height*1.5));
      assert.ok(x >= 0 && y >= 0);
    }
  }
});
