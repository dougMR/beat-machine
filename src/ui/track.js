// Track view: beat grid, note icons, playhead, position counter.
// Grid and icons are positioned in percentages, so resizing needs no redraw.
// The playhead moves every frame, so it uses a pixel transform (compositor only).
import { state, on } from "../store.js";
import { outputLatency } from "../audio/engine.js";
import { effectiveFraction, noteVolume } from "../core/song.js";
import { counterParts, mod1 } from "../core/timing.js";
import { $, el, flash } from "./dom.js";
import { registerTip } from "./tooltip.js";
import { sampleById } from "../data/libraries.js";

export const trackEl = $("#track");
export const playheadEl = $("#playhead");
const beatsEl = $("#beats");
export const iconsEl = $("#beat-icons");
const counterEl = $("#counter");

const icons = new Map(); // noteId -> icon element
let trackWidth = trackEl.clientWidth;
let counterText = "";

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
        const percent = Math.round(noteVolume(note) * 100); // shown only when not 100%
        if (percent !== 100) icon.dataset.vol = `${percent}%`;
        else delete icon.dataset.vol;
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
    playheadEl.style.setProperty("--x", `${state.position * trackWidth}px`);
    const { measure, beat, ms } = counterParts(state.position, state.bpm, state.measures);
    const latencyMs = Math.round(outputLatency() * 1000);
    const text = `measure ${measure} beat ${beat} ms ${String(ms).padStart(4, "0")} · out ${latencyMs}ms`;
    if (text !== counterText) counterEl.textContent = counterText = text;
};

const noteTip = (icon) => {
    const note = state.notes.find((n) => n.id === Number(icon.dataset.id));
    if (!note) return "";
    const { measure, beat } = counterParts(effectiveFraction(note), state.bpm, state.measures);
    const percent = Math.round(noteVolume(note) * 100);
    const hint = state.selected.has(note.id)
        ? "Selected: drag to move · X deletes"
        : state.editing || state.recording
          ? "Click to select · drag selected notes to move"
          : "Turn on Edit (E) to select notes";
    return `${sampleById(note.sampleId)?.name} · measure ${measure} beat ${beat} · ${percent}%\n${hint}`;
};

export const initTrack = () => {
    registerTip(".beat-icon", noteTip);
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
    new ResizeObserver(() => {
        trackWidth = trackEl.clientWidth;
        renderPosition();
    }).observe(trackEl);
    drawGrid();
    renderPosition();
};
