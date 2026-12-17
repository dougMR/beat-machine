// Web Audio playback: decoded buffers, sample-accurate scheduling, overlapping hits.
const AudioCtx = window.AudioContext || window.webkitAudioContext;
const ctx = new AudioCtx({ latencyHint: "interactive" });

const master = ctx.createGain();
master.connect(ctx.destination);

const buffers = new Map(); // id -> AudioBuffer
const pending = new Map(); // source -> start time, for sources scheduled in the future

export const now = () => ctx.currentTime;
export const sampleRate = () => ctx.sampleRate;
export const buffer = (id) => buffers.get(id); // decoded AudioBuffer, for offline rendering

// User samples: decode bytes (detaches the ArrayBuffer passed in) and bind a buffer to an id.
export const decode = (arrayBuffer) => ctx.decodeAudioData(arrayBuffer);
export const setBuffer = (id, audioBuffer) => buffers.set(id, audioBuffer);

// Seconds between "scheduled at t" and "heard at t".
export const outputLatency = () => (ctx.outputLatency || 0) + (ctx.baseLatency || 0);

// Browsers start the context suspended until a user gesture.
export const resume = () => (ctx.state === "suspended" ? ctx.resume() : Promise.resolve());
export const isRunning = () => ctx.state === "running";

export const setVolume = (value) => {
    master.gain.value = value;
};

export const load = (entries) =>
    Promise.all(
        entries.map(async ({ id, src }) => {
            try {
                const res = await fetch(src);
                if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
                buffers.set(id, await ctx.decodeAudioData(await res.arrayBuffer()));
            } catch (err) {
                console.error(`Failed to load sample ${src}:`, err);
            }
        })
    );

export const play = (id, when = 0, gain = 1) => {
    const buffer = buffers.get(id);
    if (!buffer) return;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    if (gain === 1) source.connect(master);
    else {
        const g = ctx.createGain(); // only for notes with a non-default volume
        g.gain.value = gain;
        source.connect(g).connect(master);
    }
    const start = Math.max(when, ctx.currentTime);
    source.start(start);
    if (start > ctx.currentTime) {
        pending.set(source, start);
        source.onended = () => pending.delete(source);
    }
};

// Drop anything scheduled that hasn't started yet (on seek, stop, retime).
// Sounds already ringing are left to finish.
export const cancelScheduled = () => {
    const t = ctx.currentTime;
    for (const [source, start] of pending) {
        if (start > t) source.stop();
        pending.delete(source);
    }
};
