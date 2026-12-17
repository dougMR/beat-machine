// Volume slider for the selected notes, shown only while notes are selected.
// Desktop: vertical, from the top of the measures track to the bottom of the
// counter. Phone layout: a horizontal slider beside Tempo and Measures.
import { state, on } from "../store.js";
import { noteVolume } from "../core/song.js";
import * as actions from "../actions.js";
import { $, blurActive, COMPACT_QUERY } from "./dom.js";

const box = $("#note-volume");
const slider = $("#note-volume-slider");
const readout = $("#note-volume .value");

const percent = (note) => Math.round(noteVolume(note) * 100);

const render = () => {
    const notes = state.notes.filter((n) => state.selected.has(n.id));
    box.classList.toggle("on", notes.length > 0);
    if (notes.length === 0) return;
    const values = notes.map(percent);
    const same = values.every((v) => v === values[0]);
    slider.value = values[0];
    readout.textContent = same ? `${values[0]}%` : "mixed";
};

// Align with elements in other containers, so measure rather than lay out in CSS.
const compact = window.matchMedia(COMPACT_QUERY);
const home = { parent: box.parentElement, next: box.nextElementSibling };

const layout = () => {
    if (compact.matches) {
        if (box.parentElement !== $("#sliders")) $("#sliders").append(box);
        box.style.left = box.style.top = box.style.height = "";
        return;
    }
    if (box.parentElement !== home.parent) home.parent.insertBefore(box, home.next);
    const parent = box.offsetParent?.getBoundingClientRect();
    if (!parent) return;
    const measures = $("#measures-slider").getBoundingClientRect();
    const counter = $("#counter").getBoundingClientRect();
    const help = $("#help-icon").getBoundingClientRect();
    box.style.left = `${(measures.right + help.left) / 2 - parent.left}px`;
    box.style.top = `${measures.top - parent.top}px`;
    box.style.height = `${counter.bottom - measures.top}px`;
};

export const initNoteVolume = () => {
    slider.addEventListener("input", () => actions.setSelectedVolume(slider.value));
    slider.addEventListener("change", () => {
        actions.previewSelected(); // released: hear the new volume
        blurActive();
    });
    readout.addEventListener("dblclick", () => {
        actions.setSelectedVolume(100);
        actions.previewSelected();
    });
    on("selection", render);
    on("notes", render);
    const ro = new ResizeObserver(layout);
    ro.observe(document.body);
    ro.observe($("#drumpad")); // pads appearing move the counter
    window.addEventListener("resize", layout);
    compact.addEventListener("change", layout);
    layout();
    render();
};
