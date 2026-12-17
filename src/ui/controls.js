// Lights, sliders, pulldowns and tool buttons.
import { state, on } from "../store.js";
import { allLibraries } from "../data/libraries.js";
import { PRESETS } from "../data/presets.js";
import { hasClip } from "../core/clipboard.js";
import { canUndo, canRedo } from "../core/history.js";
import * as actions from "../actions.js";
import { $, flash, blurActive } from "./dom.js";
import { openUserSamples } from "./userSamplesPanel.js";

const MANAGE_USER_SAMPLES = "manage-user-samples";

const lights = {
    beat: $("#beat-light"),
    rec: $("#rec-light"),
    clear: $("#clear-light"),
    quantize: $("#quantize-light"),
    edit: $("#edit-light"),
};
const tempoSlider = $("#tempo-slider");
const tempoValue = $(".info.tempo .value");
const measuresSlider = $("#measures-slider");
const measuresValue = $(".info.measure .value");
const copyButton = $("#copy-notes");
const pasteButton = $("#paste-notes");

const fillSelect = (select, entries) => {
    for (const [value, label] of entries) select.add(new Option(label, value));
};

// A <select> that runs `handler(value)` and gives focus back to the keyboard.
const onSelect = (selector, handler) =>
    $(selector).addEventListener("change", (event) => {
        handler(event.currentTarget.value);
        blurActive();
    });

const loadSongSafely = (code) => {
    try {
        const { missing } = actions.loadSong(code);
        if (missing.length) {
            window.alert(`This song uses ${missing.length} sample${missing.length > 1 ? "s" : ""} you don't have, so their notes were skipped:\n${missing.join(", ")}`);
        }
    } catch (err) {
        console.error(err);
        window.alert("That song code couldn't be read.");
    }
};

const renderModes = () => {
    lights.rec.classList.toggle("on", state.recording);
    lights.edit.classList.toggle("on", state.editing);
    lights.quantize.classList.toggle("on", state.quantizeOn);
};

const renderTiming = () => {
    tempoSlider.value = tempoValue.textContent = state.bpm;
    measuresSlider.value = measuresValue.textContent = state.measures;
};

export const initControls = () => {
    // Lights double as buttons
    lights.beat.addEventListener("pointerdown", actions.togglePlay);

    // Rewind / undo / redo buttons (the keyboard-only commands, for touch screens)
    const historyButtons = { rewind: $("#rewind-button"), undo: $("#undo-button"), redo: $("#redo-button") };
    for (const [name, button] of Object.entries(historyButtons)) {
        button.addEventListener("click", () => {
            actions[name]();
            blurActive();
        });
    }
    const renderHistory = () => {
        historyButtons.undo.disabled = !canUndo();
        historyButtons.redo.disabled = !canRedo();
    };
    on("history", renderHistory);
    renderHistory();
    lights.rec.addEventListener("pointerdown", actions.toggleRecording);
    lights.clear.addEventListener("pointerdown", actions.cut);
    lights.quantize.addEventListener("pointerdown", actions.toggleQuantize);
    lights.edit.addEventListener("pointerdown", actions.toggleEditing);

    // Undo/redo: flash the readouts whose value changed
    on("history", (step) => {
        if (!step) return;
        if (step.before.bpm !== step.after.bpm) flash(tempoValue, "changed");
        if (step.before.measures !== step.after.measures) flash(measuresValue, "changed");
    });

    // Sliders apply live
    tempoSlider.addEventListener("input", (e) => actions.setTempo(e.target.value));
    measuresSlider.addEventListener("input", (e) => actions.setMeasures(e.target.value));

    // Pulldowns
    fillSelect($("#presets-select"), Object.keys(PRESETS).map((k) => [k, k]));
    const librarySelect = $("#library-select");
    const fillLibraries = () => {
        librarySelect.length = 1; // keep the "sample library" placeholder
        fillSelect(librarySelect, allLibraries().map((lib) => [lib.id, lib.name]));
        fillSelect(librarySelect, [[MANAGE_USER_SAMPLES, "Manage my samples…"]]);
    };
    fillLibraries();
    on("libraries", fillLibraries);
    onSelect("#presets-select", (name) => name && loadSongSafely(PRESETS[name]));
    onSelect("#library-select", (libId) => {
        if (libId === MANAGE_USER_SAMPLES) {
            librarySelect.value = ""; // an action, not a library: don't leave it selected
            openUserSamples();
        } else if (libId) actions.loadLibrary(libId);
    });
    onSelect("#quantize-frequency", actions.setQuantizePrecision);
    onSelect("#lightshow", actions.setLightshow);

    // Note clipboard
    copyButton.addEventListener("pointerdown", actions.copy);
    pasteButton.addEventListener("pointerdown", actions.paste);

    // Audio export (disabled while rendering)
    const exportButton = $("#export-wav-button");
    const loopsSelect = $("#export-loops");
    loopsSelect.addEventListener("change", blurActive);
    exportButton.addEventListener("click", async () => {
        exportButton.disabled = true;
        try {
            await actions.exportWav({ loops: Number(loopsSelect.value) });
        } catch (err) {
            console.error(err);
            window.alert("The export failed.");
        } finally {
            exportButton.disabled = false;
        }
    });

    // Song code
    $("#get-code-button").addEventListener("pointerdown", () =>
        navigator.clipboard.writeText(actions.getSongCode())
    );
    $("#enter-code-button").addEventListener("pointerdown", () =>
        loadSongSafely($("#code-input").value)
    );

    on("modes", renderModes);
    on("timing", renderTiming);
    on("selection", () => copyButton.classList.toggle("on", state.selected.size > 0));
    on("clipboard", () => pasteButton.classList.toggle("on", hasClip()));
    on("cleared", () => flash(lights.clear));
    on("grid", ({ sixteenth }) => {
        if (sixteenth % 4 === 0) flash(lights.beat);
    });

    renderModes();
    renderTiming();
};
