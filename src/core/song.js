// Notes and selection. Plain data only; no DOM.
import { state, emit } from "../store.js";
import { mod1, quantizeFraction, trackDurationMs } from "./timing.js";
import { sampleById, sampleBySrc } from "../data/libraries.js";

const DEDUPE_MS = 10; // same sample closer than this = one note

let nextNoteId = 1;

// Where a note sits for playback and display (quantized view or raw).
export const effectiveFraction = (note) =>
    state.quantizeOn
        ? quantizeFraction(note.fraction, state.quantizePrecision, state.measures)
        : note.fraction;

// Hits in unwrapped positions [u0, u1); loop n spans [n, n+1). Shared by the
// live scheduler and the offline mixdown so they can't disagree.
export const hitsBetween = (u0, u1) => {
    const hits = [];
    for (let loop = Math.floor(u0); loop <= Math.floor(u1); loop++) {
        for (const note of state.notes) {
            const f = effectiveFraction(note);
            if (f >= 1) continue; // beyond a shortened track
            const u = loop + f;
            if (u >= u0 && u < u1) hits.push({ u, sampleId: note.sampleId, noteId: note.id });
        }
    }
    return hits;
};

const isDuplicate = (a, b) => {
    if (a.sampleId !== b.sampleId) return false;
    let d = Math.abs(a.fraction - b.fraction);
    if (a.fraction < 1 && b.fraction < 1) d = Math.min(d, 1 - d); // loop wraps
    return d * trackDurationMs(state.bpm, state.measures) < DEDUPE_MS;
};

// Remove notes matching `predicate` in place; returns removed notes.
const removeWhere = (predicate) => {
    const removed = [];
    state.notes = state.notes.filter((n) => {
        if (!predicate(n)) return true;
        removed.push(n);
        return false;
    });
    let selectionChanged = false;
    for (const n of removed) selectionChanged = state.selected.delete(n.id) || selectionChanged;
    if (selectionChanged) emit("selection");
    return removed;
};

// ---------- notes ----------

export const addNotes = (specs) => {
    const added = [];
    for (const { sampleId, fraction } of specs) {
        const note = { id: nextNoteId++, sampleId, fraction };
        removeWhere((n) => isDuplicate(n, note));
        state.notes.push(note);
        added.push(note);
    }
    if (added.length) emit("notes");
    return added;
};

export const addNote = (sampleId, fraction) => addNotes([{ sampleId, fraction: mod1(fraction) }])[0];

export const removeNotes = (ids) => {
    const set = new Set(ids);
    const removed = removeWhere((n) => set.has(n.id));
    if (removed.length) emit("notes");
    return removed;
};

export const clearNotes = () => removeNotes(state.notes.map((n) => n.id));

export const getNotes = (ids) => {
    const set = new Set(ids);
    return state.notes.filter((n) => set.has(n.id));
};

export const notesForSamples = (sampleIds) => {
    const set = new Set(sampleIds);
    return state.notes.filter((n) => set.has(n.sampleId));
};

// Shift notes by `delta` (fraction of track), wrapping. Moved notes replace
// any unmoved note of the same sample they land on.
export const moveNotes = (ids, delta) => {
    const moved = getNotes(ids);
    const movedSet = new Set(moved);
    for (const note of moved) note.fraction = mod1(note.fraction + delta);
    for (const note of moved) removeWhere((n) => !movedSet.has(n) && isDuplicate(n, note));
    emit("notes");
};

// Measures changed: keep notes at the same absolute time. Notes that fall
// past the end (fraction >= 1) are kept but silent, so growing back restores them.
export const rescaleNotes = (factor) => {
    for (const note of state.notes) note.fraction *= factor;
};

// Write quantized positions into the notes, then drop resulting duplicates.
export const lockQuantized = () => {
    for (const note of state.notes) {
        note.fraction = quantizeFraction(note.fraction, state.quantizePrecision, state.measures);
    }
    const kept = [];
    removeWhere((n) => {
        if (kept.some((k) => isDuplicate(k, n))) return true;
        kept.push(n);
        return false;
    });
    emit("notes");
};

// ---------- selection ----------

export const setSelection = (ids) => {
    state.selected = new Set(ids);
    emit("selection");
};

export const addToSelection = (id) => {
    if (state.selected.has(id)) return false;
    state.selected.add(id);
    emit("selection");
    return true;
};

export const clearSelection = () => {
    if (state.selected.size === 0) return;
    state.selected.clear();
    emit("selection");
};

// ---------- song code (JSON import/export) ----------
// Format: { bpm, measures, notes: [{ audioSrc, fraction }] }
// Legacy notes may carry `ms` instead of `fraction`.

export const serializeSong = () =>
    JSON.stringify({
        bpm: state.bpm,
        measures: state.measures,
        notes: state.notes.map((n) => ({
            audioSrc: sampleById(n.sampleId).src,
            fraction: n.fraction,
        })),
    });

export const parseSong = (code) => {
    const obj = typeof code === "string" ? JSON.parse(code) : code;
    const bpm = Number(obj.bpm);
    const measures = Number(obj.measures);
    if (!(bpm > 0) || !(measures > 0) || !Array.isArray(obj.notes)) {
        throw new Error("Song code is missing bpm, measures or notes");
    }
    const duration = trackDurationMs(bpm, measures);
    const notes = [];
    for (const n of obj.notes) {
        const sample = sampleBySrc(n.audioSrc);
        if (!sample) {
            console.warn("Unknown sample in song code:", n.audioSrc);
            continue;
        }
        const fraction = typeof n.fraction === "number" ? n.fraction : Number(n.ms) / duration;
        if (Number.isFinite(fraction)) notes.push({ sampleId: sample.id, fraction });
    }
    return { bpm, measures, notes };
};
