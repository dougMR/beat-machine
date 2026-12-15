// Pure timing math. Positions are fractions of the whole track (0..1).

export const BEATS_PER_MEASURE = 4;

export const msPerBeat = (bpm) => 60000 / bpm;

export const trackDurationMs = (bpm, measures) =>
    msPerBeat(bpm) * BEATS_PER_MEASURE * measures;

// Wrap any number into [0, 1)
export const mod1 = (x) => ((x % 1) + 1) % 1;

export const clamp = (x, min, max) => Math.min(Math.max(x, min), max);

// Snap a position to the nearest 1/precision note (precision 4 = quarter notes).
// Snapping past the end wraps to 0. Positions >= 1 (notes beyond a shortened
// track) are left alone.
export const quantizeFraction = (fraction, precision, measures) => {
    if (!(precision > 0) || fraction >= 1) return fraction;
    const steps = measures * precision;
    return (Math.round(fraction * steps) % steps) / steps;
};

// Parts for the "measure M beat B ms MMMM" readout, zero-based like the original.
export const counterParts = (fraction, bpm, measures) => {
    const elapsed = fraction * trackDurationMs(bpm, measures);
    const beatMs = msPerBeat(bpm);
    const beat = Math.floor(elapsed / beatMs);
    return {
        measure: Math.floor(beat / BEATS_PER_MEASURE),
        beat: beat % BEATS_PER_MEASURE,
        ms: Math.round(elapsed % beatMs),
    };
};
