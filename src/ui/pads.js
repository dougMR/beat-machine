// Drum pad: one key per active sample, mapped to the home keyboard row.
import { state, on } from "../store.js";
import { sampleById } from "../data/libraries.js";
import { getNotes } from "../core/song.js";
import { triggerSample } from "../actions.js";
import { $, el, flash } from "./dom.js";
import { registerTip } from "./tooltip.js";

const TRIGGER_KEYS = [
    ["KeyA", "A"],
    ["KeyS", "S"],
    ["KeyD", "D"],
    ["KeyF", "F"],
    ["KeyG", "G"],
    ["KeyH", "H"],
    ["KeyJ", "J"],
    ["KeyK", "K"],
    ["KeyL", "L"],
    ["Semicolon", ";"],
    ["Quote", "'"],
];

const keysEl = $("#keys");
const keyEls = new Map(); // sampleId -> key element

// Sample bound to a keyboard code, or undefined.
export const sampleForKeyCode = (code) => {
    const index = TRIGGER_KEYS.findIndex(([c]) => c === code);
    return index === -1 ? undefined : state.activeSampleIds[index];
};

const render = () => {
    keyEls.clear();
    const keys = state.activeSampleIds.map((sampleId, i) => {
        const key = el("div", { className: "key", attrs: { "data-key": TRIGGER_KEYS[i][0], "data-sample": sampleId } });
        key.append(el("kbd", { text: TRIGGER_KEYS[i][1] }), el("span", { className: "sound", text: sampleById(sampleId).name }));
        key.addEventListener("pointerdown", () => triggerSample(sampleId));
        keyEls.set(sampleId, key);
        return key;
    });
    keysEl.replaceChildren(...keys);
};

// Highlight the pads of samples that have a selected note in the track.
const renderSelection = () => {
    const selectedSamples = new Set(getNotes(state.selected).map((n) => n.sampleId));
    for (const [sampleId, key] of keyEls) key.classList.toggle("selected", selectedSamples.has(sampleId));
};

const padTip = (key) => {
    const sample = sampleById(Number(key.dataset.sample));
    const letter = key.querySelector("kbd")?.textContent;
    return `${sample?.name} · key ${letter}\nClick or press ${letter} to play; in Edit or Record it adds a note`;
};

export const initPads = () => {
    registerTip("#keys .key", padTip);
    on("samples", () => {
        render();
        renderSelection();
    });
    on("libraries", render); // a sample was renamed
    on("selection", renderSelection);
    on("hit", ({ sampleId }) => flash(keyEls.get(sampleId), "playing"));
};
