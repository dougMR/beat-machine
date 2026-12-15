// App-level commands. UI modules call these; these coordinate core + audio.
import { state, set, emit } from "./store.js";
import * as engine from "./audio/engine.js";
import * as transport from "./audio/transport.js";
import { renderMix, encodeWav } from "./audio/exportWav.js";
import * as song from "./core/song.js";
import * as samples from "./core/samples.js";
import * as clipboard from "./core/clipboard.js";
import * as history from "./core/history.js";
import { withHistory } from "./core/history.js";
import { mod1 } from "./core/timing.js";
import { sampleById } from "./data/libraries.js";
import { PRESETS } from "./data/presets.js";

// Any change to what notes play must reach the scheduler immediately.
const notesChanged = () => transport.refresh();

// ---------- transport ----------

export const togglePlay = () => (state.playing ? transport.stop() : transport.play());

export const rewind = () => transport.seek(0);

export const seek = (fraction) => transport.seek(fraction);

// Each recording pass is one undo step.
let recordingPass = 0;

export const toggleRecording = () => {
    if (state.recording) {
        set({ recording: false }, "modes");
    } else {
        recordingPass++;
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
    withHistory("tempo", () => transport.retime(() => set({ bpm }, "timing")));
};

export const setMeasures = (measures) => {
    measures = Number(measures);
    const old = state.measures;
    if (!(measures > 0) || measures === old) return;
    withHistory("measures", () =>
        transport.retime(
            () => {
                song.rescaleNotes(old / measures);
                set({ measures }, "timing");
                emit("notes");
            },
            (p) => (mod1(p) * old) / measures
        )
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
    // Choosing a precision means "quantize to this"
    if (!state.quantizeOn) set({ quantizeOn: true }, "modes");
    emit("notes");
    notesChanged();
};

export const lockQuantized = () => {
    withHistory(null, song.lockQuantized);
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
        const position = transport.getPosition();
        const add = () => song.addNote(sampleId, position);
        if (state.recording) withHistory(`record:${recordingPass}`, add, { window: Infinity });
        else withHistory(null, add);
        notesChanged();
    }
};

export const previewSample = (sampleId, volume = 1) => {
    engine.resume();
    engine.play(sampleId, 0, volume);
};

// ---------- selection / editing ----------

// Select a note (plays it when stopped, like clicking a key).
export const selectNote = (id) => {
    if (song.addToSelection(id) && !state.playing) {
        const [note] = song.getNotes([id]);
        if (note) previewSample(note.sampleId, song.noteVolume(note));
    }
};

// Replace selection, previewing newly selected notes when stopped.
export const setSelection = (ids) => {
    const before = state.selected;
    song.setSelection(ids);
    if (state.playing) return;
    for (const note of song.getNotes(ids)) {
        if (!before.has(note.id)) previewSample(note.sampleId, song.noteVolume(note));
    }
};

// Volume of the selected notes, in percent. One drag on one selection = one undo step.
export const setSelectedVolume = (percent) => {
    const ids = [...state.selected];
    const volume = Number(percent) / 100;
    if (ids.length === 0 || !Number.isFinite(volume)) return;
    withHistory(`volume:${ids.join()}`, () => song.setVolume(ids, volume));
    notesChanged(); // reschedule hits already queued at the old volume
};

// Hear the selected notes at their volume (once per sample).
export const previewSelected = () => {
    const seen = new Set();
    for (const note of song.getNotes([...state.selected])) {
        if (seen.has(note.sampleId)) continue;
        seen.add(note.sampleId);
        previewSample(note.sampleId, song.noteVolume(note));
    }
};

export const moveSelected = (delta) => {
    const ids = [...state.selected];
    withHistory(null, () => song.moveNotes(ids, delta));
    song.clearSelection();
    notesChanged();
};

const selectedOrAll = () =>
    state.selected.size ? song.getNotes(state.selected) : [...state.notes];

export const copy = () => clipboard.copyNotes(selectedOrAll());

export const paste = () => {
    if (!clipboard.hasClip()) return;
    withHistory(null, () => clipboard.pasteAt(transport.getPosition()));
    song.clearSelection();
    notesChanged();
};

// Cut selected notes; with nothing selected, offer to clear the whole track.
export const cut = () => {
    if (state.notes.length === 0) return;
    if (state.selected.size === 0 && !window.confirm("Clear the whole track?")) return;
    const notes = selectedOrAll();
    clipboard.copyNotes(notes);
    withHistory(null, () => song.removeNotes(notes.map((n) => n.id)));
    emit("cleared");
    notesChanged();
};

// ---------- samples ----------

const confirmDropMany = () =>
    window.confirm("This will deactivate any in-use samples, and remove them from the track.");

export const loadLibrary = (libId) => {
    withHistory(null, () => samples.loadLibrary(libId, confirmDropMany));
    notesChanged();
};

// Take samples off the pads (confirming if notes use them). Returns false if cancelled.
export const deactivateSamples = (ids) => {
    const drop = new Set(ids);
    const keep = state.activeSampleIds.filter((id) => !drop.has(id));
    if (keep.length === state.activeSampleIds.length) return true;
    const ok = withHistory(null, () => samples.setActiveSamples(keep, confirmDropMany));
    notesChanged();
    return ok;
};

// Returns whether the sample ended up active.
export const setSampleActive = (sampleId, active) => {
    if (active) return withHistory(null, () => samples.activateSample(sampleId));
    const name = sampleById(sampleId).name;
    const ok = withHistory(null, () =>
        samples.deactivateSample(sampleId, () =>
            window.confirm(`Do you want to remove all occurrences of ${name} from the track?`)
        )
    );
    notesChanged();
    return !ok;
};

// ---------- song code ----------

export const getSongCode = () => song.serializeSong();

// Mix the song offline and save it as a WAV. Where the browser supports it
// (Chrome/Edge on a secure origin) the user picks the folder and name;
// elsewhere it's an ordinary download.
const EXPORT_LOOPS = [1, 2, 4, 8];
export const exportWav = async ({ loops = 4 } = {}) => {
    if (!EXPORT_LOOPS.includes(loops)) loops = 4;
    const name = `beatmachine-${state.bpm}bpm-${state.measures}m-x${loops}.wav`;

    // Ask first: the picker needs the click's user activation, which a render could outlast.
    let handle = null;
    if (window.showSaveFilePicker) {
        try {
            handle = await window.showSaveFilePicker({
                suggestedName: name,
                id: "beatmachine-export", // reopens in the last folder used
                startIn: "downloads",
                types: [{ description: "WAV audio", accept: { "audio/wav": [".wav"] } }],
            });
        } catch (err) {
            if (err.name === "AbortError") return; // cancelled: nothing rendered or saved
            throw err;
        }
    }

    const blob = encodeWav(await renderMix({ loops }));
    if (handle) {
        const out = await handle.createWritable();
        await out.write(blob);
        await out.close();
        return;
    }
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 0);
};

export const loadSong = (code) => {
    const parsed = song.parseSong(code); // throws on bad input
    withHistory(null, () =>
        transport.retime(() => {
            song.clearNotes();
            song.clearSelection();
            set({ bpm: parsed.bpm, measures: parsed.measures }, "timing");
            samples.setActiveSamples(parsed.notes.map((n) => n.sampleId));
            song.addNotes(parsed.notes);
        }, () => 0)
    );
    return { missing: parsed.missing }; // samples skipped because this browser doesn't have them
};

export const loadPreset = (name) => {
    if (PRESETS[name]) loadSong(PRESETS[name]);
};

// ---------- undo / redo ----------

// Put a history snapshot back without interrupting playback.
const restoreSnapshot = (snap) => {
    const oldMeasures = state.measures;
    transport.retime(
        () => {
            state.notes = snap.notes.map((n) => ({ ...n }));
            state.selected = new Set();
            state.activeSampleIds = [...snap.activeSampleIds];
            set({ bpm: snap.bpm, measures: snap.measures }, "timing");
            emit("samples");
            emit("notes");
            emit("selection");
        },
        (p) => (mod1(p) * oldMeasures) / snap.measures
    );
};

export const undo = () => history.undo(restoreSnapshot);
export const redo = () => history.redo(restoreSnapshot);
