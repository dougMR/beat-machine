// Which samples are active (bound to pad keys and track rows).
import { state, emit } from "../store.js";
import { notesForSamples, removeNotes } from "./song.js";
import { samplesInLibrary } from "../data/libraries.js";

export const MAX_ACTIVE = 11;

// Replace the active set. If samples in use would be dropped, `confirmDrop`
// is asked first (receives the affected notes); returning false aborts.
export const setActiveSamples = (ids, confirmDrop = () => true) => {
    const next = [...new Set(ids)].sort((a, b) => a - b).slice(0, MAX_ACTIVE);
    const dropped = state.activeSampleIds.filter((id) => !next.includes(id));
    const affected = notesForSamples(dropped);
    if (affected.length && !confirmDrop(affected)) return false;
    if (affected.length) removeNotes(affected.map((n) => n.id));
    state.activeSampleIds = next;
    emit("samples");
    return true;
};

export const activateSample = (id) => {
    if (state.activeSampleIds.includes(id)) return true;
    if (state.activeSampleIds.length >= MAX_ACTIVE) return false;
    return setActiveSamples([...state.activeSampleIds, id]);
};

export const deactivateSample = (id, confirmDrop) =>
    setActiveSamples(state.activeSampleIds.filter((x) => x !== id), confirmDrop);

export const loadLibrary = (libId, confirmDrop) =>
    setActiveSamples(samplesInLibrary(libId).map((s) => s.id), confirmDrop);
