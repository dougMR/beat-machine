// Sample registry. Built-in libraries first; user samples (see
// src/userSamples.js) are appended at runtime. A sample's index is its id, and
// active samples are laid out on the pad / track in id order. Entries are never
// removed within a session, only hidden, so undo snapshots stay valid.
import { emit } from "../store.js";

const BUILTIN_LIBRARIES = [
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

const libraries = BUILTIN_LIBRARIES.map(({ id, name }) => ({ id, name }));
const samples = BUILTIN_LIBRARIES.flatMap((lib) =>
    lib.samples.map(([name, src]) => ({ name, src, lib: lib.id }))
).map((s, id) => ({ id, ...s }));
const bySrc = new Map(samples.map((s) => [s.src, s]));

export const allLibraries = () => libraries;
export const allSamples = () => samples;
export const sampleById = (id) => samples[id];
export const sampleBySrc = (src) => bySrc.get(src);
export const samplesInLibrary = (libId) => samples.filter((s) => s.lib === libId && !s.hidden);
export const sampleByKey = (key) => samples.find((s) => s.key === key); // user samples' storage key

// ---------- runtime additions (user samples) ----------
// "libraries" is emitted whenever the set of libraries or samples changes.

export const addLibrary = ({ id, name }) => {
    let lib = libraries.find((l) => l.id === id);
    if (lib) lib.name = name;
    else libraries.push((lib = { id, name }));
    emit("libraries");
    return lib;
};

export const removeLibrary = (id) => {
    const i = libraries.findIndex((l) => l.id === id);
    if (i === -1) return;
    libraries.splice(i, 1);
    for (const s of samples) if (s.lib === id) s.hidden = true;
    emit("libraries");
};

export const addSample = (fields) => {
    const sample = { id: samples.length, ...fields };
    samples.push(sample);
    if (!bySrc.get(sample.src) || bySrc.get(sample.src).hidden) bySrc.set(sample.src, sample);
    emit("libraries");
    return sample;
};

export const updateSample = (id, fields) => {
    const sample = samples[id];
    if (fields.src && fields.src !== sample.src) {
        if (bySrc.get(sample.src) === sample) bySrc.delete(sample.src); // identical files can share a src
        bySrc.set(fields.src, sample);
    }
    Object.assign(sample, fields);
    emit("libraries");
    return sample;
};

// A user sample referenced by a song code: exact content match first, then by name.
export const findUserSample = (src, name) =>
    bySrc.get(src) ?? samples.find((s) => s.hash && !s.hidden && s.name === name);

// Metronome click while recording. Not a pad sample.
export const TICK = { id: "tick", src: "./sounds/metronone-tick.wav" };
