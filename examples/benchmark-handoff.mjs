// Run with node examples/benchmark-handoff.mjs. Uses only the local booking fixture.
import assert from 'node:assert/strict';
import { createBrowserSandbox } from '../app/mac/browser-sandbox.mjs';
import { controlRequest } from '../app/mac/owner-control.mjs';
import { bookingFixture } from '../test/booking-fixture.mjs';

const site = await bookingFixture();
const browser = createBrowserSandbox({ sites: [{ url: site.url }], headless: true });
const owner = { lease: crypto.randomUUID(), approval: crypto.randomUUID() };
const command = (fields) => browser.control(controlRequest.parse({ ...owner, ...fields }));
try {
  await browser.open(site.url);
  browser.handoff();
  let frame = await command({ action: 'acquire' });
  assert.ok(frame.image);
  const firstBytes = Buffer.byteLength(JSON.stringify(frame));
  let idleBytes = 0, idleImages = 0;
  for (let i = 0; i < 10; i++) {
    frame = await command({ action: 'frame', knownStamp: frame.stamp });
    idleBytes += Buffer.byteLength(JSON.stringify(frame));
    if (frame.image) idleImages++;
  }
  const focused = await command({ action: 'key', key: 'Tab', stamp: frame.stamp });
  assert.ok(focused.image);
  await command({ action: 'release' });
  console.log(JSON.stringify({ firstBytes, idleReads: 10, idleImages, idleBytes }));
} finally {
  try { await browser.close(); } finally { await site.close(); }
}
