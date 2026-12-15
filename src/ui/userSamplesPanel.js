// "My samples" panel: add, rename, play and remove user samples; drop files on
// the pads area to import them. Opened from the library select ("Manage my samples…").
import { on } from "../store.js";
import * as user from "../userSamples.js";
import * as actions from "../actions.js";
import { $, el, blurActive } from "./dom.js";

const panel = $("#user-samples-panel");
const list = $("#user-samples-panel ul");
const status = $("#user-samples-panel .status");
const fileInput = $("#user-samples-input");
const useButton = $("#user-samples-use");
const dropZone = $("#drumpad");

const render = () => {
    const samples = user.userSamples();
    useButton.disabled = samples.length === 0;
    if (samples.length === 0) {
        list.replaceChildren(el("li", { className: "empty", text: "No samples yet." }));
        return;
    }
    list.replaceChildren(
        ...samples.map((sample) => {
            const play = el("button", { className: "play", text: "\u25B6", attrs: { title: "Play" } });
            play.addEventListener("click", () => actions.previewSample(sample.id));
            const name = el("input", { className: "name", attrs: { type: "text", value: sample.name, "aria-label": "Sample name" } });
            name.addEventListener("change", () => user.renameUserSample(sample.id, name.value));
            name.addEventListener("keydown", (e) => {
                if (e.key === "Enter") name.blur();
                if (e.key === "Escape") {
                    name.value = sample.name;
                    name.blur();
                }
            });
            const remove = el("button", { className: "remove", text: "\u00D7", attrs: { title: "Remove" } });
            remove.addEventListener("click", () => user.removeUserSample(sample.id));
            const li = el("li");
            li.append(play, name, remove);
            return li;
        })
    );
};

const showReport = ({ added, skipped, notes }) => {
    const parts = [];
    if (added.length) parts.push(`Added ${added.length}.`);
    if (skipped.length) parts.push(`Skipped ${skipped.length}: ${skipped.join("; ")}.`);
    if (notes.length) parts.push(notes.join("; ") + ".");
    status.textContent = parts.join(" ") || "Nothing to add.";
};

const importFiles = async (files) => {
    openUserSamples();
    status.textContent = "Adding…";
    try {
        showReport(await user.importFiles([...files]));
    } catch (err) {
        console.error(err);
        status.textContent = "Adding failed: " + err.message;
    }
};

const close = () => {
    panel.classList.add("hidden");
    window.removeEventListener("pointerdown", close);
};

export const openUserSamples = () => {
    if (!panel.classList.contains("hidden")) return;
    panel.classList.remove("hidden");
    render();
    // Defer so the opening click doesn't immediately close it
    setTimeout(() => window.addEventListener("pointerdown", close));
};

const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes("Files");

export const initUserSamplesPanel = () => {
    panel.addEventListener("pointerdown", (e) => e.stopPropagation());
    $(".close", panel).addEventListener("pointerdown", close);
    $("#user-samples-add").addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", () => {
        importFiles(fileInput.files);
        fileInput.value = ""; // allow picking the same file again
        blurActive();
    });
    useButton.addEventListener("click", () => actions.loadLibrary(user.USER_LIB.id));

    dropZone.addEventListener("dragover", (e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        dropZone.classList.add("drop-target");
    });
    dropZone.addEventListener("dragleave", (e) => {
        if (!dropZone.contains(e.relatedTarget)) dropZone.classList.remove("drop-target");
    });
    dropZone.addEventListener("drop", (e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        dropZone.classList.remove("drop-target");
        importFiles(e.dataTransfer.files);
    });

    // Re-render on changes, except while a name is being edited (it would lose focus).
    on("libraries", () => {
        const editing = panel.contains(document.activeElement) && document.activeElement.matches("input.name");
        if (!panel.classList.contains("hidden") && !editing) render();
    });
    render();
};
