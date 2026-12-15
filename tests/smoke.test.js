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
  // 16th grid events must match how far the playhead moved (2 measures = 32 sixteenths),
  // independent of how long audio took to start on this machine
  const expectedGrid = Math.floor(s.position * 32) + 1;
  assert(counts[0] > 0 && Math.abs(counts[1] - expectedGrid) <= 1, `hits ${counts[0]}, grid ${counts[1]} (expected ~${expectedGrid})`);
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
  await page.click('#quantize-light');
  assert(!(await S()).quantizeOn, 'Q light toggles quantize off');
  // choosing a precision turns quantize on and snaps to it
  await page.selectOption('#quantize-frequency', '8');
  s = await S();
  const snapped = await page.evaluate(async () => {
    const { state } = await import('/src/store.js');
    return state.notes.every(n => { const left = parseFloat(document.querySelector(`.beat-icon[data-id="${n.id}"]`).style.left) / 100;
      return n.fraction >= 1 || Math.abs(left * state.measures * 8 - Math.round(left * state.measures * 8)) < 1e-6; });
  });
  assert(s.quantizePrecision === 8 && s.quantizeOn && snapped && (await page.getAttribute('#quantize-light', 'class')).includes('on'),
    'choosing a precision turns quantize on (light on, icons on 8ths)');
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
  const padHighlight = () => page.evaluate(async () => {
    const { state } = await import('/src/store.js');
    const { getNotes } = await import('/src/core/song.js');
    const want = [...new Set(getNotes(state.selected).map(n => n.sampleId))].map(String).sort();
    const keys = [...document.querySelectorAll('#keys .key')];
    const got = state.activeSampleIds.filter((id, i) => keys[i].classList.contains('selected')).map(String).sort();
    return { want, got };
  });
  let hi = await padHighlight();
  assert(hi.want.length > 0 && hi.want.join() === hi.got.join(), `pads highlighted for selected notes' samples (${hi.got.length})`);
  await page.keyboard.press('KeyX');
  s = await S();
  assert(s.notes === before - sel, 'X cuts selection');
  hi = await padHighlight();
  assert(hi.got.length === 0, 'pad highlights clear when selection is gone');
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

  // undo / redo
  const undoKey = 'Control+KeyZ', redoKey = 'Control+Shift+KeyZ';
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.selectOption('#presets-select', 'beat-6');
  const base = await S();
  await page.keyboard.press('KeyE');
  await page.keyboard.press('KeyA');
  assert((await S()).notes === base.notes + 1, 'edit hit adds a note');
  await page.keyboard.press(undoKey);
  assert((await S()).notes === base.notes, 'undo removes the added note');
  await page.keyboard.press(redoKey);
  assert((await S()).notes === base.notes + 1, 'shift+undo redoes');
  await page.keyboard.press(undoKey);
  await page.keyboard.press('Control+KeyY');
  assert((await S()).notes === base.notes + 1, 'ctrl+Y redoes');
  await page.keyboard.press(undoKey);
  assert((await S()).notes === base.notes, 'back to preset');

  // record which tempo/measures readouts flash (the class only lasts ~50ms)
  await page.evaluate(() => {
    window.__flashed = [];
    for (const [name, sel] of [['tempo', '.info.tempo .value'], ['measures', '.info.measure .value']]) {
      new MutationObserver(() => {
        if (document.querySelector(sel).classList.contains('changed')) window.__flashed.push(name);
      }).observe(document.querySelector(sel), { attributes: true, attributeFilter: ['class'] });
    }
  });
  const flashed = async () => {
    await page.waitForTimeout(30);
    return [...new Set(await page.evaluate(() => window.__flashed.splice(0)))].sort().join();
  };

  // one slider drag = one step
  for (const v of ['100', '110', '130']) await page.locator('#tempo-slider').fill(v);
  assert((await S()).bpm === 130, 'tempo changed');
  assert(await flashed() === '', 'dragging the slider does not flash the readout');
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press(undoKey);
  s = await S();
  assert(s.bpm === base.bpm && await page.locator('#tempo-slider').inputValue() === String(base.bpm), 'one undo reverts a whole slider drag (slider synced)');
  assert(await flashed() === 'tempo', 'undo flashes only the tempo readout');

  // measures change and its undo keep notes exactly where they were
  const fractions = () => page.evaluate(async () => (await import('/src/store.js')).state.notes.map(n => n.fraction).join());
  const f0 = await fractions();
  await page.locator('#measures-slider').fill('3');
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press(undoKey);
  assert((await S()).measures === base.measures && await fractions() === f0, 'undo measures restores exact note positions');
  await page.keyboard.press(redoKey);
  assert((await S()).measures === 3 && await flashed() === 'measures', 'redo flashes only the measures readout');
  await page.keyboard.press(undoKey);
  await flashed();

  // destructive sample changes are undoable
  await page.selectOption('#library-select', 'beatbox');
  assert((await S()).notes === 0, 'library switch dropped notes');
  await page.keyboard.press(undoKey);
  s = await S();
  assert(s.notes === base.notes && s.activeSampleIds.join() === base.activeSampleIds.join(), 'undo library switch restores notes and samples');

  // cut + paste undo
  await page.keyboard.press('KeyX'); // nothing selected -> confirm clear all (auto-accepted)
  assert((await S()).notes === 0, 'clear all');
  await page.keyboard.press(undoKey);
  assert((await S()).notes === base.notes, 'undo clear all');
  // clipboard holds the whole track; pasting it at 0 replaces identical notes with new ones
  const noteIds = () => page.evaluate(async () => (await import('/src/store.js')).state.notes.map(n => n.id).join());
  const idsBefore = await noteIds();
  await page.keyboard.press('Digit0');
  await page.keyboard.press('KeyV');
  assert(await noteIds() !== idsBefore, 'paste replaced notes');
  await page.keyboard.press(undoKey);
  assert(await noteIds() === idsBefore, 'undo paste restores the original notes');
  await page.keyboard.press('KeyE');

  // a whole recording pass undoes as one step, while playing
  await page.keyboard.press('KeyR');
  for (const k of ['KeyA', 'KeyS', 'KeyD']) { await page.waitForTimeout(150); await page.keyboard.press(k); }
  await page.waitForTimeout(100);
  await page.keyboard.press('Space');
  assert((await S()).notes === base.notes + 3, 'recording pass added 3 notes');
  await page.keyboard.press(undoKey);
  assert((await S()).notes === base.notes, 'one undo removes the whole recording pass');
  // undo all the way back (fewer than 100 steps in this test), then past the start
  for (let i = 0; i < 120; i++) await page.keyboard.press(undoKey);
  s = await S();
  assert(s.notes === 0 && s.bpm === 120 && s.measures === 2 && s.activeSampleIds.length === 11, 'undo reaches the start-up state and stops there');

  // WAV export: offline mixdown
  const wav = (setup) => page.evaluate(async (setup) => {
    const { state } = await import('/src/store.js');
    const song = await import('/src/core/song.js');
    const engine = await import('/src/audio/engine.js');
    const { renderMix, encodeWav } = await import('/src/audio/exportWav.js');
    const { trackDurationMs } = await import('/src/core/timing.js');
    if (setup === 'single') { song.clearNotes(); song.addNote(state.activeSampleIds[0], 0.3); }
    const audio = await renderMix({ loops: 4 });
    const head = new Uint8Array(await encodeWav(audio).slice(0, 44).arrayBuffer());
    const data = audio.getChannelData(0);
    let first = -1, peak = 0;
    for (let i = 0; i < data.length; i++) { const v = Math.abs(data[i]); if (v > peak) peak = v; if (first < 0 && v > 1e-4) first = i; }
    const loopLen = trackDurationMs(state.bpm, state.measures) / 1000 * audio.sampleRate;
    return { riff: String.fromCharCode(...head.slice(0, 4)) + String.fromCharCode(...head.slice(8, 12)),
             length: audio.length, loopLen, rate: audio.sampleRate, first, peak, channels: audio.numberOfChannels,
             expectedFirst: Math.round(0.3 * loopLen), notes: state.notes.length };
  }, setup);
  let w = await wav('empty');
  assert(w.notes === 0 && w.peak === 0 && w.length >= 4 * w.loopLen - 1, 'empty song exports 4 loops of silence');
  w = await wav('single');
  assert(w.riff === 'RIFFWAVE' && w.channels === 2, 'WAV header and stereo');
  assert(Math.abs(w.first - w.expectedFirst) <= 2, `export onset sample-accurate (${w.first} vs ${w.expectedFirst})`);
  await page.selectOption('#presets-select', 'beat-6');

  // Save dialog (File System Access): stub the picker, since a real one would block the test
  await page.evaluate(() => {
    window.__renders = 0;
    const orig = OfflineAudioContext.prototype.startRendering;
    OfflineAudioContext.prototype.startRendering = function () { window.__renders++; return orig.call(this); };
    window.__realPicker = window.showSaveFilePicker;
    window.showSaveFilePicker = async (opts) => {
      window.__pickerOpts = opts;
      const chunks = [];
      return { createWritable: async () => ({ write: async (b) => chunks.push(b), close: async () => { window.__saved = new Uint8Array(await new Blob(chunks).arrayBuffer()); } }) };
    };
  });
  await page.click('#export-wav-button');
  await page.waitForFunction(() => window.__saved);
  const saved = await page.evaluate(() => ({ name: window.__pickerOpts.suggestedName, accept: Object.keys(window.__pickerOpts.types[0].accept)[0],
    riff: String.fromCharCode(...window.__saved.slice(0, 4)), size: window.__saved.length, renders: window.__renders }));
  assert(/^beatmachine-\d+bpm-\dm-x4\.wav$/.test(saved.name) && saved.accept === 'audio/wav' && saved.riff === 'RIFF' && saved.size > 44 + 4 * 2 * 44100 && saved.renders === 1,
    `save dialog: suggested name and WAV written to the chosen file (${saved.name}, ${saved.size} bytes)`);
  await page.evaluate(() => {
    window.__renders = 0;
    window.showSaveFilePicker = async () => { throw new DOMException('cancelled', 'AbortError'); };
  });
  await page.click('#export-wav-button');
  await page.waitForTimeout(300);
  assert(await page.evaluate(() => window.__renders) === 0 && !(await page.locator('#export-wav-button').isDisabled()), 'cancelling the save dialog renders nothing and re-enables the button');
  await page.evaluate(() => { window.showSaveFilePicker = undefined; }); // browsers without the API: plain download (delete would expose the native one)

  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#export-wav-button')]);
  const bytes = require('fs').statSync(await download.path()).size;
  assert(/^beatmachine-\d+bpm-\dm-x4\.wav$/.test(download.suggestedFilename()) && bytes > 44 + 4 * 2 * 44100,
    `export button downloads a WAV (${download.suggestedFilename()}, ${bytes} bytes)`);
  assert(!(await page.locator('#export-wav-button').isDisabled()), 'export button re-enabled after render');
  await page.selectOption('#export-loops', '1');
  const [dl1] = await Promise.all([page.waitForEvent('download'), page.click('#export-wav-button')]);
  const bytes1 = require('fs').statSync(await dl1.path()).size;
  // Both carry the same ring-out tail, so they differ by exactly 3 loops of 16-bit stereo.
  const loopBytes = await page.evaluate(async () => {
    const { state } = await import('/src/store.js');
    const { trackDurationMs } = await import('/src/core/timing.js');
    const engine = await import('/src/audio/engine.js');
    return trackDurationMs(state.bpm, state.measures) / 1000 * engine.sampleRate() * 4;
  });
  assert(/-x1\.wav$/.test(dl1.suggestedFilename()) && Math.abs(bytes - bytes1 - 3 * loopBytes) <= 8,
    `loop picker: 4× export is exactly 3 loops longer than 1× (${dl1.suggestedFilename()}, ${bytes1} vs ${bytes} bytes)`);

  // per-note volume slider
  const vol = (fn, arg) => page.evaluate(async ([fn, arg]) => {
    const actions = await import('/src/actions.js');
    const { state } = await import('/src/store.js');
    const song = await import('/src/core/song.js');
    return new Function('actions', 'state', 'song', 'arg', fn)(actions, state, song, arg);
  }, [fn, arg]);
  await page.selectOption('#presets-select', 'beat-3');
  await vol('actions.setSelection([])');
  const volBox = page.locator('#note-volume');
  assert(await volBox.evaluate(e => getComputedStyle(e).visibility) === 'hidden', 'volume slider hidden with no selection');
  const picked = await vol('const ids = state.notes.slice(0, 3).map(n => n.id); actions.setSelection(ids); return ids;');
  assert(await volBox.evaluate(e => getComputedStyle(e).visibility) === 'visible', 'volume slider shown with a selection');
  for (const v of ['120', '140', '150']) await page.locator('#note-volume-slider').fill(v);
  let v = await vol('return { sel: state.notes.filter(n => arg.includes(n.id)).map(n => n.volume), rest: state.notes.filter(n => !arg.includes(n.id) && n.volume !== undefined).length }', picked);
  assert(v.sel.every(x => x === 1.5) && v.rest === 0, 'slider sets only the selected notes (150%)');
  assert(await page.locator('#note-volume .value').textContent() === '150%', 'readout shows 150%');
  assert(await page.locator('.beat-icon[data-vol="150%"]').count() === 3, '150% label under each adjusted icon');
  const volCode = await vol('return actions.getSongCode()');
  assert(JSON.parse(volCode).notes.filter(n => n.volume === 1.5).length === 3, 'song code carries volume');
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press(undoKey);
  assert(await vol('return state.notes.every(n => n.volume === undefined)'), 'one undo reverts the whole volume drag');
  await vol('actions.loadSong(arg)', volCode);
  assert(await vol('return state.notes.filter(n => n.volume === 1.5).length') === 3, 'song code round-trips volume');
  await vol('song.setVolume(state.notes.slice(0, 1).map(n => n.id), 0.5); actions.setSelection([state.notes[0].id, state.notes[1].id])');
  assert(await page.locator('#note-volume .value').textContent() === 'mixed', 'readout shows mixed volumes');
  await vol('actions.setSelection([state.notes[0].id]); actions.copy(); actions.seek(0.37); actions.paste()');
  assert(await vol('return state.notes.filter(n => n.volume === 0.5).length') === 2, 'copy/paste keeps volume');
  await vol('actions.setSelection(state.notes.filter(n => n.volume === 0.5).map(n => n.id))');
  await page.dblclick('#note-volume .value');
  assert(await vol('return state.notes.filter(n => state.selected.has(n.id)).every(n => n.volume === undefined)'), 'double-click readout resets to 100%');
  const gainRatio = await page.evaluate(async () => {
    const { state } = await import('/src/store.js');
    const song = await import('/src/core/song.js');
    const { renderMix } = await import('/src/audio/exportWav.js');
    const peak = async () => { const d = (await renderMix({ loops: 1 })).getChannelData(0); let p = 0; for (const x of d) p = Math.max(p, Math.abs(x)); return p; };
    song.clearNotes(); const n = song.addNote(state.activeSampleIds[0], 0.25);
    const full = await peak(); song.setVolume([n.id], 0.5); const half = await peak();
    return half / full;
  });
  assert(Math.abs(gainRatio - 0.5) < 0.01, `50% volume halves the exported level (ratio ${gainRatio.toFixed(3)})`);
  await vol('actions.setSelection(state.notes.map(n => n.id))');
  const al = await page.evaluate(() => {
    const r = s => document.querySelector(s).getBoundingClientRect();
    return { top: r('#note-volume-slider').top - r('#measures-slider').top, bottom: r('#note-volume-slider').bottom - r('#counter').bottom,
             between: r('#note-volume-slider').left > r('#measures-slider').right && r('#note-volume-slider').right < r('#help-icon').left };
  });
  assert(Math.abs(al.top) <= 2 && Math.abs(al.bottom) <= 2 && al.between, `slider spans measures track to counter, between measures and ? (${al.top}, ${al.bottom})`);

  // song codes with samples this browser doesn't have
  const alerts = [];
  const onAlert = d => { if (d.type() === 'alert') alerts.push(d.message()); };
  page.on('dialog', onAlert);
  await page.evaluate(() => { document.querySelector('#code-input').value = JSON.stringify({ bpm: 100, measures: 1, notes: [
    { audioSrc: './sounds/kick.wav', fraction: 0 },
    { audioSrc: './sounds/nope.wav', fraction: 0.25 },
    { audioSrc: 'user:0123456789abcdef', name: 'My Kick', fraction: 0.5 } ] }); });
  await page.dispatchEvent('#enter-code-button', 'pointerdown');
  await page.waitForTimeout(100);
  page.off('dialog', onAlert);
  s = await S();
  assert(s.notes === 1 && s.bpm === 100, 'unknown samples are skipped, the rest of the song loads');
  assert(alerts.length === 1 && /2 samples you don't have/.test(alerts[0]) && /nope\.wav/.test(alerts[0]) && /My Kick/.test(alerts[0]),
    `missing samples are named in an alert (${JSON.stringify(alerts[0])})`);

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
