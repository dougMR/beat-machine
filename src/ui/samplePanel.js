// "Samples à la carte" panel: pick up to MAX_ACTIVE samples across libraries.
import { state, on } from "../store.js";
import { allLibraries, samplesInLibrary } from "../data/libraries.js";
import { MAX_ACTIVE } from "../core/samples.js";
import * as actions from "../actions.js";
import { $, el } from "./dom.js";

const panel = $("#sample-selector-panel");
const list = $("#sample-selector-panel ul");
const checkboxes = new Map(); // sampleId -> checkbox

const build = () => {
    const items = [];
    checkboxes.clear();
    for (const lib of allLibraries()) {
        const title = el("div", { className: "library-title", attrs: { "data-tip": "Put this whole library on the pads" } });
        title.append(el("b", { text: lib.name }));
        title.addEventListener("pointerdown", () => actions.loadLibrary(lib.id));
        items.push(title);

        for (const sample of samplesInLibrary(lib.id)) {
            const inputId = `sample-${sample.id}`;
            const checkbox = el("input", { attrs: { type: "checkbox", id: inputId } });
            checkbox.addEventListener("change", () => {
                checkbox.checked = actions.setSampleActive(sample.id, checkbox.checked);
            });
            checkboxes.set(sample.id, checkbox);

            const li = el("li", { className: "sample-checkbox", attrs: { "data-tip": "Click to hear it; tick it to put it on a pad" } });
            li.append(checkbox, el("label", { text: sample.name, attrs: { for: inputId } }));
            li.addEventListener("pointerdown", () => actions.previewSample(sample.id));
            items.push(li);
        }
    }
    list.replaceChildren(...items);
    syncChecks();
};

const syncChecks = () => {
    for (const [id, checkbox] of checkboxes) checkbox.checked = state.activeSampleIds.includes(id);
};

const close = () => {
    panel.classList.add("hidden");
    window.removeEventListener("pointerdown", close);
};

const toggle = () => {
    if (!panel.classList.toggle("hidden")) {
        syncChecks();
        // Defer so the opening click doesn't immediately close it
        setTimeout(() => window.addEventListener("pointerdown", close));
    } else {
        close();
    }
};

export const initSamplePanel = () => {
    $("legend", panel).textContent = `Choose up to ${MAX_ACTIVE} Samples`;
    build();
    panel.addEventListener("pointerdown", (e) => e.stopPropagation());
    $(".close", panel).addEventListener("pointerdown", close);
    $("#sample-selector-button").addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        toggle();
    });
    on("samples", syncChecks);
    on("libraries", build);
};
