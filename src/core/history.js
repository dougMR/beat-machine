// Undo/redo by snapshot. The editable song (tempo, measures, active samples,
// notes incl. volume) is small, so each step stores a copy instead of an inverse operation.
// View/session state (quantize view, lightshow, selection, playhead, modes,
// clipboard) is not part of history.
import { state, emit } from "../store.js";

const LIMIT = 100;
const COALESCE_MS = 1000;

const undoStack = [];
const redoStack = [];
let group = null; // last recorded step: { key, time, window }

const snapshot = () => ({
    bpm: state.bpm,
    measures: state.measures,
    activeSampleIds: [...state.activeSampleIds],
    notes: state.notes.map((n) => ({ ...n })),
});

const sameSong = (a, b) =>
    a.bpm === b.bpm &&
    a.measures === b.measures &&
    a.activeSampleIds.join() === b.activeSampleIds.join() &&
    a.notes.length === b.notes.length &&
    a.notes.every((n, i) => {
        const m = b.notes[i];
        return n.id === m.id && n.sampleId === m.sampleId && n.fraction === m.fraction && n.volume === m.volume;
    });

// Run `fn` as one undoable edit. Nothing is recorded if the song didn't change
// (cancelled confirm, empty cut...). Consecutive edits with the same `key`
// within `window` ms merge into one step (one slider drag, one recording pass).
export const withHistory = (key, fn, { window = COALESCE_MS } = {}) => {
    const before = snapshot();
    const result = fn();
    if (sameSong(before, snapshot())) return result;

    const now = performance.now();
    const merge = key != null && group?.key === key && now - group.time < group.window;
    if (!merge) {
        undoStack.push(before);
        if (undoStack.length > LIMIT) undoStack.shift();
    }
    group = { key, time: now, window };
    redoStack.length = 0;
    emit("history");
    return result;
};

const step = (from, to, restore) => {
    const target = from.pop();
    if (!target) return false;
    const before = snapshot();
    to.push(before);
    group = null; // the next edit always starts a new step
    restore(target);
    emit("history", { before, after: target }); // detail only for undo/redo
    return true;
};

// `restore(snapshot)` applies a snapshot; supplied by the caller (actions),
// which knows how to do it without disturbing playback.
export const undo = (restore) => step(undoStack, redoStack, restore);
export const redo = (restore) => step(redoStack, undoStack, restore);

export const canUndo = () => undoStack.length > 0;
export const canRedo = () => redoStack.length > 0;
