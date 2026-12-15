// Browser smoke test: serves the repo, drives the app in headless Chrome,
// and checks the main flows end to end. Run with `npm test`.
// Uses the installed Google Chrome (set BROWSER_CHANNEL="" to use Playwright's Chromium).
const http = require("http");
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wav": "audio/wav", ".m4a": "audio/mp4", ".jpg": "image/jpeg" };

const serve = () =>
  new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent(new URL(req.url, "http://x").pathname);
      const file = path.join(ROOT, urlPath === "/" ? "index.html" : urlPath);
      if (!file.startsWith(ROOT)) return res.writeHead(403).end();
      fs.readFile(file, (err, data) => {
        if (err) return res.writeHead(404).end();
        res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
        res.end(data);
      });
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });

const assert = (c, m) => { if (!c) throw new Error('ASSERT: ' + m); console.log('ok -', m); };
(async () => {
  const server = await serve();
  const BASE = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ channel: (process.env.BROWSER_CHANNEL ?? 'chrome') || undefined, args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('response', r => { if (r.status() >= 400 && !r.url().endsWith('/favicon.ico')) errors.push(`HTTP ${r.status()} ${r.url()}`); });
  page.on('requestfailed', r => errors.push('request failed: ' + r.url()));
  page.on('dialog', d => d.accept());
  await page.goto(BASE + '/');
  await page.waitForTimeout(1500);
  const S = () => page.evaluate(async () => { const { state } = await import('/src/store.js'); return { ...state, selected: [...state.selected], notes: state.notes.length }; });

  assert(await page.locator('#keys .key').count() === 11, '11 pad keys rendered');
  assert(await page.locator('#presets-select option').count() === 7, 'presets populated');
  assert(await page.locator('#library-select option').count() === 4, 'libraries populated');

  // record a hit while editing
  await page.keyboard.press('KeyE');
  assert((await S()).editing, 'E toggles edit');
  await page.keyboard.press('KeyA');
  assert((await S()).notes === 1, 'pad key in edit mode adds a note');
  assert(await page.locator('.beat-icon').count() === 1, 'icon rendered');

  // preset
  await page.selectOption('#presets-select', 'beat-3');
  let s = await S();
  assert(s.notes > 30 && s.bpm === 120 && s.measures === 2, `preset loaded (${s.notes} notes)`);
  assert(await page.locator('.beat-icon:not([hidden])').count() === s.notes, 'all preset icons visible');

  // play
  const hits = await page.evaluate(async () => { const { on } = await import('/src/store.js'); window.__hits = 0; window.__grid = 0; on('hit', () => window.__hits++); on('grid', () => window.__grid++); });
  await page.keyboard.press('Space');
  await page.waitForTimeout(1200);
  s = await S();
  const counts = await page.evaluate(() => [window.__hits, window.__grid]);
  assert(s.playing && s.position > 0.1, `playing, position ${s.position.toFixed(3)}`);
  assert(counts[0] > 5 && counts[1] >= 6, `hits ${counts[0]}, grid ${counts[1]}`);
  console.log('   counter:', await page.locator('#counter').textContent());
  // tempo + measures while playing
  await page.locator('#tempo-slider').fill('150');
  await page.locator('#measures-slider').fill('4');
  s = await S();
  assert(s.bpm === 150 && s.measures === 4, 'tempo/measures sliders apply');
  await page.waitForTimeout(300);
  await page.keyboard.press('Space');
  s = await S();
  assert(!s.playing, 'space stops');
  await page.locator('#measures-slider').fill('2');

  // no audio after stop (a late worker tick must not schedule anything)
  const hitsAfterStop = await page.evaluate(async () => { const n = window.__hits; await new Promise(r => setTimeout(r, 300)); return window.__hits - n; });
  assert(hitsAfterStop === 0, 'no hits after stop');

  // frame pacing while playing with the busiest lightshow. Guards against
  // per-frame layout/paint regressions (moving the playhead with `left`
  // repainted the blended background and dropped ~1 in 7 frames).
  const frames = await page.evaluate(async () => {
    const a = await import('/src/actions.js');
    a.setLightshow(16);
    await a.togglePlay();
    const times = []; let last = performance.now(), run = true;
    const tick = () => { const now = performance.now(); times.push(now - last); last = now; if (run) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    await new Promise(r => setTimeout(r, 2000));
    run = false; a.togglePlay(); a.setLightshow(-1);
    const x = times.slice(5).sort((p, q) => p - q);
    return { p95: x[Math.floor(x.length * 0.95)], slow: x.filter(v => v > 25).length, n: x.length };
  });
  assert(frames.p95 < 20 && frames.slow <= frames.n * 0.03, `frame pacing p95 ${frames.p95.toFixed(1)}ms, ${frames.slow}/${frames.n} frames > 25ms`);

  // quantize via light click (was a ReferenceError)
  await page.click('#quantize-light');
  assert((await S()).quantizeOn, 'Q light toggles quantize');
  await page.selectOption('#quantize-frequency', '8');
  assert((await S()).quantizePrecision === 8, 'quantize precision set');
  await page.click('#quantize-light');

  // marquee select left half of track, copy, cut, paste
  const box = await page.locator('#track').boundingBox();
  await page.mouse.move(box.x + 2, box.y + 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height - 2, { steps: 5 });
  await page.mouse.up();
  s = await S();
  const before = s.notes, sel = s.selected.length;
  assert(sel > 0 && sel < before, `marquee selected ${sel}/${before}`);
  await page.keyboard.press('KeyX');
  s = await S();
  assert(s.notes === before - sel, 'X cuts selection');
  await page.keyboard.press('Digit0');
  await page.keyboard.press('KeyV');
  assert((await S()).notes === before, 'V pastes cut notes back at playhead');

  // drag selected icons
  await page.mouse.move(box.x + 12, box.y + 2); await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height - 2, { steps: 3 }); await page.mouse.up();
  const ids = (await S()).selected;
  const firstSel = page.locator(`.beat-icon[data-id="${ids[0]}"]`);
  const ib = await firstSel.boundingBox();
  const fracBefore = await page.evaluate(async (id) => { const { state } = await import('/src/store.js'); return state.notes.find(n => n.id === id).fraction; }, ids[0]);
  await page.mouse.move(ib.x + ib.width / 2, ib.y + ib.height / 2); await page.mouse.down();
  await page.mouse.move(ib.x + ib.width / 2 + box.width * 0.1, ib.y + ib.height / 2, { steps: 5 }); await page.mouse.up();
  const fracAfter = await page.evaluate(async (id) => { const { state } = await import('/src/store.js'); return state.notes.find(n => n.id === id)?.fraction; }, ids[0]);
  assert(fracAfter !== undefined && Math.abs(fracAfter - fracBefore - 0.1) < 0.01, `drag moved note ${fracBefore.toFixed(3)} -> ${fracAfter.toFixed(3)}`);
  assert((await S()).selected.length === 0, 'drag release deselects');

  // playhead scrub via gutter
  const g = await page.locator('#playhead-gutter').boundingBox();
  await page.mouse.click(box.x + box.width * 0.5, g.y + g.height / 2);
  s = await S();
  assert(Math.abs(s.position - 0.5) < 0.01, `gutter click seeks (${s.position.toFixed(3)})`);
  console.log('   counter:', await page.locator('#counter').textContent());

  // song code round trip
  const code = await page.evaluate(async () => (await import('/src/actions.js')).getSongCode());
  const n0 = (await S()).notes;
  await page.fill('#code-input', code);
  await page.click('#enter-code-button');
  assert((await S()).notes === n0, 'song code round-trips');

  // sample panel: uncheck a used sample (was a TypeError), close (was a ReferenceError)
  await page.click('#sample-selector-button');
  assert(!(await page.locator('#sample-selector-panel').getAttribute('class')).includes('hidden'), 'panel opens');
  const used = await page.evaluate(async () => { const { state } = await import('/src/store.js'); return state.notes[0].sampleId; });
  await page.click(`#sample-${used}`);
  s = await S();
  assert(!s.activeSampleIds.includes(used) && s.notes < n0, 'unchecking used sample removes it + its notes');
  await page.mouse.click(5, 5);
  assert((await page.locator('#sample-selector-panel').getAttribute('class')).includes('hidden'), 'outside click closes panel');

  // library switch
  await page.selectOption('#library-select', 'beatbox');
  s = await S();
  assert(s.activeSampleIds.length === 9 && s.notes === 0, 'library switch (confirmed) swaps samples, drops notes');

  // edit off clears selection (was a TypeError)
  await page.keyboard.press('KeyE');
  assert(!(await S()).editing, 'edit off');

  // recording: R starts playing, key adds note
  await page.keyboard.press('KeyR');
  await page.waitForTimeout(200);
  await page.keyboard.press('KeyA');
  s = await S();
  assert(s.recording && s.playing && s.notes === 1, 'recording adds note while playing');
  await page.keyboard.press('Space');
  s = await S();
  assert(!s.playing && !s.recording, 'stop ends recording');

  // typing in code input doesn't trigger shortcuts
  await page.click('#code-input');
  await page.keyboard.type('xr ');
  s = await S();
  assert(!s.recording && !s.playing && s.notes === 1, 'shortcuts ignored while typing');

  // walkthrough
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Slash');
  assert(await page.locator('.mega-placard:not(.hidden)').count() === 1, '? opens walkthrough');

  // Network failures are caught via 'response' above; drop their duplicate console lines
  const real = errors.filter(e => !e.startsWith('console: Failed to load resource'));
  await browser.close();
  server.close();
  assert(real.length === 0, 'no page, console or network errors' + (real.length ? ':\n  ' + real.join('\n  ') : ''));
})().catch(e => { console.error(e.message); process.exit(1); });
