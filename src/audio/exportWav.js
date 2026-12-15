// Offline mixdown of the current song to a 16-bit stereo WAV Blob.
// Renders what you hear (quantize view applies), without the metronome or
// master volume; scaled down only if the summed hits would clip.
import { state } from "../store.js";
import { trackDurationMs } from "../core/timing.js";
import { hitsBetween } from "../core/song.js";
import * as engine from "./engine.js";

const CHANNELS = 2;

export const renderMix = async ({ loops = 4 } = {}) => {
    const dur = trackDurationMs(state.bpm, state.measures) / 1000;
    const hits = hitsBetween(0, loops);
    // Tail: let the last hits ring out fully.
    let end = loops * dur;
    for (const h of hits) end = Math.max(end, h.u * dur + (engine.buffer(h.sampleId)?.duration ?? 0));
    const rate = engine.sampleRate(); // buffers were decoded at this rate: no resampling
    const ctx = new OfflineAudioContext(CHANNELS, Math.ceil(end * rate), rate);
    for (const h of hits) {
        const buf = engine.buffer(h.sampleId);
        if (!buf) continue;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        if (h.volume === 1) src.connect(ctx.destination);
        else {
            const g = ctx.createGain();
            g.gain.value = h.volume;
            src.connect(g).connect(ctx.destination);
        }
        src.start(h.u * dur);
    }
    return ctx.startRendering();
};

const peakScale = (channels) => {
    let peak = 0;
    for (const data of channels) for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
    return peak > 1 ? 1 / peak : 1;
};

export const encodeWav = (audio) => {
    const ch = audio.numberOfChannels;
    const n = audio.length;
    const rate = audio.sampleRate;
    const bytes = n * ch * 2;
    const view = new DataView(new ArrayBuffer(44 + bytes));
    const str = (o, s) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
    str(0, "RIFF");
    view.setUint32(4, 36 + bytes, true);
    str(8, "WAVE");
    str(12, "fmt ");
    view.setUint32(16, 16, true); // fmt chunk size
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, ch, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * ch * 2, true); // byte rate
    view.setUint16(32, ch * 2, true); // block align
    view.setUint16(34, 16, true); // bits per sample
    str(36, "data");
    view.setUint32(40, bytes, true);

    const channels = Array.from({ length: ch }, (_, c) => audio.getChannelData(c));
    const k = peakScale(channels);
    let o = 44;
    for (let i = 0; i < n; i++) {
        for (let c = 0; c < ch; c++, o += 2) {
            const s = Math.max(-1, Math.min(1, channels[c][i] * k));
            view.setInt16(o, Math.round(s * 0x7fff), true);
        }
    }
    return new Blob([view], { type: "audio/wav" });
};
