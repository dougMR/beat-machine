// AudioBuffer edits applied to user samples on import (not to the stored file).
const SILENCE = 0.001; // -60 dB
const PREROLL_S = 0.001; // keep 1ms before the first sound so the attack isn't clipped
const FADE_S = 0.01; // fade at a length cut, to avoid a click

const copy = (buf, start, end) => {
    const out = new AudioBuffer({
        length: Math.max(1, end - start),
        numberOfChannels: buf.numberOfChannels,
        sampleRate: buf.sampleRate,
    });
    for (let c = 0; c < buf.numberOfChannels; c++) out.copyToChannel(buf.getChannelData(c).subarray(start, end), c);
    return out;
};

// Drop silence before the first sound (MP3 encoder padding makes hits late).
export const trimLeadingSilence = (buf) => {
    let first = buf.length;
    for (let c = 0; c < buf.numberOfChannels; c++) {
        const data = buf.getChannelData(c);
        for (let i = 0; i < first; i++) {
            if (Math.abs(data[i]) > SILENCE) {
                first = i;
                break;
            }
        }
    }
    if (first >= buf.length) return buf; // all silent: leave it alone
    const start = Math.max(0, first - Math.round(PREROLL_S * buf.sampleRate));
    return start === 0 ? buf : copy(buf, start, buf.length);
};

// Cut to at most `seconds`, fading out the last few ms. Returns the same buffer if short enough.
export const capLength = (buf, seconds) => {
    const max = Math.floor(seconds * buf.sampleRate);
    if (buf.length <= max) return buf;
    const out = copy(buf, 0, max);
    const fade = Math.min(max, Math.round(FADE_S * buf.sampleRate));
    for (let c = 0; c < out.numberOfChannels; c++) {
        const data = out.getChannelData(c);
        for (let i = 0; i < fade; i++) data[max - fade + i] *= 1 - (i + 1) / fade;
    }
    return out;
};
