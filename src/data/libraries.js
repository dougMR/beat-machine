// Sample libraries. Order matters: a sample's global index is its id,
// and active samples are laid out on the pad / track in id order.

export const LIBRARIES = [
    {
        id: "standard",
        name: "standard",
        samples: [
            ["clap", "./sounds/clap.wav"],
            ["hihat", "./sounds/hihat.wav"],
            ["kick", "./sounds/kick.wav"],
            ["openhat", "./sounds/openhat.wav"],
            ["boom", "./sounds/boom.wav"],
            ["ride", "./sounds/ride.wav"],
            ["snare", "./sounds/snare.wav"],
            ["tom", "./sounds/tom.wav"],
            ["tink", "./sounds/tink.wav"],
            ["Cowbell", "./sounds/cowbell.wav"],
            ["CB Muted", "./sounds/cowbell_muted.wav"],
        ],
    },
    {
        id: "joes",
        name: "Joe’s",
        samples: [
            ["Snare Short", "./sounds/joe-drums/Snare_Short.m4a"],
            ["Snare Long", "./sounds/joe-drums/Snare_Long.m4a"],
            ["Hihat", "./sounds/joe-drums/HiHat_Closed.m4a"],
            ["OpenHat", "./sounds/joe-drums/HiHat_Open.m4a"],
            ["Ride Bell Short", "./sounds/joe-drums/Ride_Bell_Short.m4a"],
            ["Ride Bell Long", "./sounds/joe-drums/Ride_Bell_Long.m4a"],
        ],
    },
    {
        id: "beatbox",
        name: "beatbox",
        samples: [
            ["snare back", "./sounds/beatbox/beatbox_BackwardsSnare.wav"],
            ["kick explode", "./sounds/beatbox/beatbox_KickExplosive.wav"],
            ["tick", "./sounds/beatbox/beatbox_Tick.wav"],
            ["yo", "./sounds/beatbox/beatbox_Yo.wav"],
            ["bass haich", "./sounds/beatbox/beatboxBassHaitch.wav"],
            ["hic", "./sounds/beatbox/beatboxHic.wav"],
            ["kick", "./sounds/beatbox/beatboxKick.wav"],
            ["kick hic", "./sounds/beatbox/beatboxKickHic.wav"],
            ["rim", "./sounds/beatbox/beatboxRim.wav"],
        ],
    },
];

export const DEFAULT_LIBRARY = "standard";

let nextId = 0;
export const SAMPLES = LIBRARIES.flatMap((lib) =>
    lib.samples.map(([name, src]) => ({ id: nextId++, name, src, lib: lib.id }))
);

const bySrc = new Map(SAMPLES.map((s) => [s.src, s]));
export const sampleById = (id) => SAMPLES[id];
export const sampleBySrc = (src) => bySrc.get(src);
export const samplesInLibrary = (libId) => SAMPLES.filter((s) => s.lib === libId);

// Metronome click while recording. Not a pad sample.
export const TICK = { id: "tick", src: "./sounds/metronone-tick.wav" };
