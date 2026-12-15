// Single source of app state + a minimal event bus.
// Core modules mutate `state` and emit; UI modules subscribe and render.
//
// Events:
//   notes      note list changed (add/remove/move/quantize view)
//   selection  selected note ids changed
//   samples    active samples changed
//   timing     bpm or measures changed
//   modes      playing / recording / editing / quantizeOn / lightshow changed
//   clipboard  note clipboard changed
//   position   playhead position changed (fraction 0..1)
//   grid       a 16th-note boundary was reached during playback ({ sixteenth })
//   hit        a sample sounded ({ sampleId, noteId? })
//   cleared    notes were cut/cleared (for the X light)
//   libraries  sample libraries or their samples changed (user samples)

export const state = {
    bpm: 120,
    measures: 2,
    notes: [], // { id, sampleId, fraction }   fraction = 0..1 position in the track
    selected: new Set(), // note ids
    activeSampleIds: [], // sorted sample ids bound to pad keys / track rows
    position: 0, // playhead, fraction of track
    playing: false,
    recording: false,
    editing: false,
    quantizeOn: false,
    quantizePrecision: 4, // 4 = 1/4, 8 = 1/8, 16 = 1/16
    lightshow: -1, // -1 off, 0 on every note, 4/8/16 every subdivision
};

const subscribers = new Map();

export const on = (type, fn) => {
    if (!subscribers.has(type)) subscribers.set(type, new Set());
    subscribers.get(type).add(fn);
    return () => subscribers.get(type).delete(fn);
};

export const emit = (type, detail) => {
    subscribers.get(type)?.forEach((fn) => fn(detail));
};

export const set = (patch, type) => {
    Object.assign(state, patch);
    emit(type, patch);
};
