// App-level commands. UI modules call these; these coordinate core + audio.
import { state, set, emit } from "./store.js";
import * as engine from "./audio/engine.js";
import * as transport from "./audio/transport.js";
import * as song from "./core/song.js";
import * as samples from "./core/samples.js";
import * as clipboard from "./core/clipboard.js";
import { mod1 } from "./core/timing.js";
import { sampleById } from "./data/libraries.js";
import { PRESETS } from "./data/presets.js";

// Any change to what notes play must reach the scheduler immediately.
const notesChanged = () => transport.refresh();

// ---------- transport ----------

export const togglePlay = () => (state.playing ? transport.stop() : transport.play());

export const rewind = () => transport.seek(0);

export const seek = (fraction) => transport.seek(fraction);

export const toggleRecording = () => {
    if (state.recording) {
        set({ recording: false }, "modes");
    } else {
        set({ recording: true }, "modes");
        transport.play();
    }
};

export const toggleEditing = () => {
    set({ editing: !state.editing }, "modes");
    if (!state.editing) song.clearSelection();
};

// ---------- tempo / length ----------

export const setTempo = (bpm) => {
    bpm = Number(bpm);
    if (!(bpm > 0) || bpm === state.bpm) return;
    transport.retime(() => set({ bpm }, "timing"));
};

export const setMeasures = (measures) => {
    measures = Number(measures);
    const old = state.measures;
    if (!(measures > 0) || measures === old) return;
    transport.retime(
        () => {
            song.rescaleNotes(old / measures);
            set({ measures }, "timing");
            emit("notes");
        },
        (p) => (mod1(p) * old) / measures
    );
};

// ---------- quantize / lightshow ----------

export const toggleQuantize = () => {
    set({ quantizeOn: !state.quantizeOn }, "modes");
    emit("notes");
    notesChanged();
};

export const setQuantizePrecision = (precision) => {
    precision = Number(precision);
    if (![4, 8, 16].includes(precision)) return;
    state.quantizePrecision = precision;
    emit("notes");
    notesChanged();
};

export const lockQuantized = () => {
    song.lockQuantized();
    notesChanged();
};

export const setLightshow = (value) => set({ lightshow: Number(value) }, "modes");

// ---------- playing samples ----------

// Pad key / click: sound it now; record it if recording or editing.
export const triggerSample = (sampleId) => {
    engine.resume();
    engine.play(sampleId);
    emit("hit", { sampleId });
    if (state.recording || state.editing) {
        song.addNote(sampleId, transport.getPosition());
        notesChanged();
    }
};

export const previewSample = (sampleId) => {
    engine.resume();
    engine.play(sampleId);
};

// ---------- selection / editing ----------

// Select a note (plays it when stopped, like clicking a key).
export const selectNote = (id) => {
    if (song.addToSelection(id) && !state.playing) {
        const [note] = song.getNotes([id]);
        if (note) previewSample(note.sampleId);
    }
};

// Replace selection, previewing newly selected notes when stopped.
export const setSelection = (ids) => {
    const before = state.selected;
    song.setSelection(ids);
    if (state.playing) return;
    for (const note of song.getNotes(ids)) {
        if (!before.has(note.id)) previewSample(note.sampleId);
    }
};

export const moveSelected = (delta) => {
    const ids = [...state.selected];
    song.moveNotes(ids, delta);
    song.clearSelection();
    notesChanged();
};

const selectedOrAll = () =>
    state.selected.size ? song.getNotes(state.selected) : [...state.notes];

export const copy = () => clipboard.copyNotes(selectedOrAll());

export const paste = () => {
    if (!clipboard.hasClip()) return;
    clipboard.pasteAt(transport.getPosition());
    song.clearSelection();
    notesChanged();
};

// Cut selected notes; with nothing selected, offer to clear the whole track.
export const cut = () => {
    if (state.notes.length === 0) return;
    if (state.selected.size === 0 && !window.confirm("Clear the whole track?")) return;
    const notes = selectedOrAll();
    clipboard.copyNotes(notes);
    song.removeNotes(notes.map((n) => n.id));
    emit("cleared");
    notesChanged();
};

// ---------- samples ----------

const confirmDropMany = () =>
    window.confirm("This will deactivate any in-use samples, and remove them from the track.");

export const loadLibrary = (libId) => {
    samples.loadLibrary(libId, confirmDropMany);
    notesChanged();
};

// Returns whether the sample ended up active.
export const setSampleActive = (sampleId, active) => {
    if (active) return samples.activateSample(sampleId);
    const name = sampleById(sampleId).name;
    const ok = samples.deactivateSample(sampleId, () =>
        window.confirm(`Do you want to remove all occurrences of ${name} from the track?`)
    );
    notesChanged();
    return !ok;
};

// ---------- song code ----------

export const getSongCode = () => song.serializeSong();

export const loadSong = (code) => {
    const parsed = song.parseSong(code); // throws on bad input
    transport.retime(() => {
        song.clearNotes();
        song.clearSelection();
        set({ bpm: parsed.bpm, measures: parsed.measures }, "timing");
        samples.setActiveSamples(parsed.notes.map((n) => n.sampleId));
        song.addNotes(parsed.notes);
    }, () => 0);
};

export const loadPreset = (name) => {
    if (PRESETS[name]) loadSong(PRESETS[name]);
};
