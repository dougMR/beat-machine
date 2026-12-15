// Play/stop/seek with a look-ahead scheduler ("A Tale of Two Clocks"):
// a worker timer schedules audio slightly ahead on the AudioContext clock, so
// timing doesn't depend on frame rate or main-thread load. Visual events are queued with the same
// timestamps and released by requestAnimationFrame when they become audible.
import { state, set, emit } from "../store.js";
import * as engine from "./engine.js";
import { trackDurationMs, mod1 } from "../core/timing.js";
import { effectiveFraction } from "../core/song.js";
import { TICK } from "../data/libraries.js";

const LOOKAHEAD_S = 0.1;
const TIMER_MS = 25;
const START_DELAY_S = 0.03;
const STALE_VISUAL_S = 0.1; // skip visual events this late (e.g. after a hidden tab)
const SIXTEENTHS_PER_MEASURE = 16;

// Position is "unwrapped": loop n spans [n, n+1). anchorTime (context clock)
// corresponds to anchorPos.
let anchorTime = 0;
let anchorPos = 0;
let scheduledUntil = 0;
let playStartTime = 0; // context time playback began (nothing is audible before it)
let raf = null;

const clock = new Worker(new URL("./clock.worker.js", import.meta.url));
clock.onmessage = () => schedule();
const startClock = () => clock.postMessage({ intervalMs: TIMER_MS });
const stopClock = () => clock.postMessage({ intervalMs: 0 });
let visualQueue = []; // { time, type, detail }, sorted by time

const durationS = () => trackDurationMs(state.bpm, state.measures) / 1000;
const posAt = (t) => anchorPos + (t - anchorTime) / durationS();
const timeAt = (u) => anchorTime + (u - anchorPos) * durationS();

// Position the listener is hearing right now.
export const getPosition = () => {
    if (!state.playing) return state.position;
    const t = Math.max(engine.now() - engine.outputLatency(), playStartTime);
    return mod1(posAt(t));
};

// While the tab is hidden rAF doesn't run, so don't queue visuals at all.
const queueVisual = (time, type, detail) => {
    if (!document.hidden) visualQueue.push({ time, type, detail });
};

const schedule = () => {
    if (!state.playing) return; // a worker tick can arrive just after stop()
    const end = engine.now() + LOOKAHEAD_S;
    if (end <= scheduledUntil) return;
    const u0 = posAt(scheduledUntil);
    const u1 = posAt(end);

    // Notes in [u0, u1), across loop boundaries
    for (let loop = Math.floor(u0); loop <= Math.floor(u1); loop++) {
        for (const note of state.notes) {
            const f = effectiveFraction(note);
            if (f >= 1) continue; // beyond a shortened track
            const u = loop + f;
            if (u < u0 || u >= u1) continue;
            const t = timeAt(u);
            engine.play(note.sampleId, t);
            queueVisual(t, "hit", { sampleId: note.sampleId, noteId: note.id });
        }
    }

    // 16th-note grid (beat light, lightshow, metronome)
    const steps = state.measures * SIXTEENTHS_PER_MEASURE;
    for (let g = Math.ceil(u0 * steps); g < u1 * steps; g++) {
        const t = timeAt(g / steps);
        const sixteenth = ((g % steps) + steps) % steps;
        if (state.recording && sixteenth % 4 === 0) engine.play(TICK.id, t);
        queueVisual(t, "grid", { sixteenth });
    }

    visualQueue.sort((a, b) => a.time - b.time);
    scheduledUntil = end;
};

const frame = () => {
    const heard = engine.now() - engine.outputLatency();
    let i = 0;
    while (i < visualQueue.length && visualQueue[i].time <= heard) {
        const { time, type, detail } = visualQueue[i++];
        if (heard - time < STALE_VISUAL_S) emit(type, detail);
    }
    if (i) visualQueue = visualQueue.slice(i);
    state.position = getPosition();
    emit("position", state.position);
    raf = requestAnimationFrame(frame);
};

// Restart scheduling from `position` at context time `time`. Audio not yet
// started is cancelled; visuals for sounds already started are kept.
const reanchor = (position, time) => {
    engine.cancelScheduled();
    visualQueue = visualQueue.filter((e) => e.time <= time);
    anchorTime = scheduledUntil = time;
    anchorPos = position;
};

export const play = async () => {
    if (state.playing) return;
    set({ playing: true }, "modes");
    await engine.resume();
    if (!state.playing) return; // stopped while resuming
    visualQueue = [];
    playStartTime = engine.now() + START_DELAY_S;
    reanchor(state.position, playStartTime);
    schedule();
    startClock();
    raf = requestAnimationFrame(frame);
};

export const stop = () => {
    if (!state.playing) return;
    const position = getPosition();
    stopClock();
    cancelAnimationFrame(raf);
    engine.cancelScheduled();
    visualQueue = [];
    state.position = position;
    set({ playing: false, recording: false }, "modes");
    emit("position", position);
};

// User moved the playhead.
export const seek = (fraction) => {
    const position = mod1(fraction);
    if (state.playing) reanchor(position, engine.now() + START_DELAY_S);
    state.position = position;
    emit("position", position);
};

// Change tempo/measures without a jump: apply `mutate`, then continue
// seamlessly from `mapPosition(currentPosition)`.
export const retime = (mutate, mapPosition = (p) => p) => {
    if (!state.playing) {
        mutate();
        seek(mapPosition(state.position));
        return;
    }
    const t = engine.now();
    const position = mapPosition(posAt(t));
    mutate();
    reanchor(position, t);
};

// Notes changed while playing: reschedule the look-ahead window so
// deleted/moved notes stop sounding and quantize changes apply immediately.
export const refresh = () => {
    if (!state.playing) return;
    const t = engine.now();
    reanchor(posAt(t), t);
};
