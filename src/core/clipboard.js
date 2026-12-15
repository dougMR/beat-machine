// Note clipboard: a snapshot of notes as offsets from the leftmost one.
import { emit } from "../store.js";
import { addNotes } from "./song.js";
import { mod1 } from "./timing.js";

let clip = [];

export const hasClip = () => clip.length > 0;

export const copyNotes = (notes) => {
    if (notes.length === 0) return;
    const start = Math.min(...notes.map((n) => n.fraction));
    clip = notes.map((n) => ({ sampleId: n.sampleId, offset: n.fraction - start, volume: n.volume }));
    emit("clipboard");
};

export const pasteAt = (position) =>
    addNotes(clip.map((c) => ({ sampleId: c.sampleId, fraction: mod1(position + c.offset), volume: c.volume })));
