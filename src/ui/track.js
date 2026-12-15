// Track view: beat grid, note icons, playhead, position counter.
// Everything is positioned in percentages, so resizing needs no redraw.
import { state, on } from "../store.js";
import { effectiveFraction } from "../core/song.js";
import { counterParts, mod1 } from "../core/timing.js";
import { $, el, flash } from "./dom.js";

export const trackEl = $("#track");
export const playheadEl = $("#playhead");
const beatsEl = $("#beats");
export const iconsEl = $("#beat-icons");
const counterEl = $("#counter");

const icons = new Map(); // noteId -> icon element

// Vertical placement of a sample's row, as a fraction of track height.
export const rowY = (sampleId) => {
    const row = state.activeSampleIds.indexOf(sampleId);
    return row === -1 ? -1 : (row + 1) / (state.activeSampleIds.length + 1);
};

const drawGrid = () => {
    const total8ths = state.measures * 8;
    const lines = [];
    for (let i = 0; i <= total8ths; i++) {
        const line = el("div", { className: "beat-line" });
        if (i % 2 === 1) line.classList.add("up-beat");
        if (i !== 0 && i % 8 === 0) line.classList.add("measure");
        line.style.left = `${(i / total8ths) * 100}%`;
        lines.push(line);
    }
    beatsEl.replaceChildren(...lines);
};

const placeIcon = (icon, fraction, y) => {
    icon.hidden = fraction >= 1 || y < 0; // past a shortened track, or sample not on a row
    icon.style.left = `${fraction * 100}%`;
    icon.style.top = `${y * 100}%`;
};

const renderIcons = () => {
    const live = new Set();
    for (const note of state.notes) {
        let icon = icons.get(note.id);
        if (!icon) {
            icon = el("div", { className: "beat-icon" });
            icon.dataset.id = note.id;
            icons.set(note.id, icon);
            iconsEl.append(icon);
        }
        placeIcon(icon, effectiveFraction(note), rowY(note.sampleId));
        icon.classList.toggle("selected", state.selected.has(note.id));
        live.add(note.id);
    }
    for (const [id, icon] of icons) {
        if (!live.has(id)) {
            icon.remove();
            icons.delete(id);
        }
    }
};

const renderSelection = () => {
    for (const [id, icon] of icons) icon.classList.toggle("selected", state.selected.has(id));
};

// Show selected icons offset by `delta` while dragging (not committed).
export const previewDrag = (delta) => {
    for (const note of state.notes) {
        if (!state.selected.has(note.id)) continue;
        placeIcon(icons.get(note.id), mod1(effectiveFraction(note) + delta), rowY(note.sampleId));
    }
};

const renderPosition = () => {
    playheadEl.style.left = `${state.position * 100}%`;
    const { measure, beat, ms } = counterParts(state.position, state.bpm, state.measures);
    counterEl.textContent = `measure ${measure} beat ${beat} ms ${String(ms).padStart(4, "0")}`;
};

export const initTrack = () => {
    on("timing", () => {
        drawGrid();
        renderPosition();
    });
    on("notes", renderIcons);
    on("samples", renderIcons);
    on("selection", renderSelection);
    on("position", renderPosition);
    on("grid", ({ sixteenth }) => {
        if (sixteenth % 4 === 0) flash(playheadEl);
    });
    on("hit", ({ noteId }) => {
        if (noteId === undefined || state.recording || state.selected.has(noteId)) return;
        flash(icons.get(noteId));
    });
    drawGrid();
    renderPosition();
};
