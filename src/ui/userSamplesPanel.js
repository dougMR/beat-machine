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
const linkButton = $("#user-samples-link");
const foldersEl = $("#user-samples-panel .folders");
const dropZone = $("#drumpad");

const sampleRow = (sample, { removable }) => {
    const play = el("button", { className: "play", text: "▶", attrs: { "data-tip": "Play" } });
    play.addEventListener("click", () => actions.previewSample(sample.id));
    const name = el("input", { className: "name", attrs: { type: "text", value: sample.name, "aria-label": "Sample name", "data-tip": "Rename (Enter to save, Esc to cancel)" } });
    name.addEventListener("change", () => user.renameUserSample(sample.id, name.value));
    name.addEventListener("keydown", (e) => {
        if (e.key === "Enter") name.blur();
        if (e.key === "Escape") {
            name.value = sample.name;
            name.blur();
        }
    });
    const li = el("li");
    li.append(play, name);
    if (sample.missing) li.append(el("span", { className: "missing", text: "missing", attrs: { "data-tip": "Gone from the folder; the saved copy still plays" } }));
    if (removable) {
        const remove = el("button", { className: "remove", text: "×", attrs: { "data-tip": "Remove from My samples (and from the pads)" } });
        remove.addEventListener("click", () => user.removeUserSample(sample.id));
        li.append(remove);
    }
    return li;
};

const ACCESS_TEXT = {
    prompt: "Not connected: using saved copies.",
    unavailable: "Folder not found: using saved copies.",
};

const folderSection = (folder) => {
    const section = el("section", { className: "folder", attrs: { "data-folder": folder.id } });
    const header = el("div", { className: "folder-header" });
    header.append(el("b", { text: `\u{1F4C1} ${folder.name}` }));
    const button = (text, onClick, title) => {
        const b = el("button", { text, attrs: title ? { "data-tip": title } : {} });
        b.addEventListener("click", onClick);
        header.append(b);
    };
    button("Use on pads", () => actions.loadLibrary(folder.lib), "Put this folder's samples on the pads");
    if (folder.access === "granted") button("Rescan", () => rescan(folder), "Pick up added, changed and deleted files");
    else button("Reconnect", () => rescan(folder), "Allow access to the folder again");
    button("Unlink", async () => {
        if (await user.unlinkFolder(folder.id)) status.textContent = `Unlinked "${folder.name}".`;
    }, "Stop using this folder (files on disk are untouched)");
    section.append(header);
    if (ACCESS_TEXT[folder.access]) section.append(el("p", { className: "access", text: ACCESS_TEXT[folder.access] }));
    const ul = el("ul");
    const samples = user.folderSamples(folder.id);
    ul.append(...(samples.length ? samples.map((s) => sampleRow(s, { removable: false })) : [el("li", { className: "empty", text: "No audio files found." })]));
    section.append(ul);
    return section;
};

const render = () => {
    const samples = user.userSamples();
    useButton.disabled = samples.length === 0;
    linkButton.hidden = !user.canLinkFolders();
    list.replaceChildren(
        ...(samples.length
            ? samples.map((s) => sampleRow(s, { removable: true }))
            : [el("li", { className: "empty", text: "No samples yet." })])
    );
    foldersEl.replaceChildren(...user.linkedFolders().map(folderSection));
};

const folderReport = (verb, name, r) => {
    if (!r) return `Couldn't read "${name}".`;
    const counts = [["added", r.added], ["updated", r.updated], ["missing", r.missing]].filter(([, n]) => n).map(([w, n]) => `${n} ${w}`);
    let text = `${verb} "${name}": ${counts.join(", ") || "no changes"}.`;
    if (r.skipped.length) text += ` Skipped ${r.skipped.length}: ${r.skipped.join("; ")}.`;
    return text;
};

const rescan = async (folder) => {
    status.textContent = `Scanning "${folder.name}"…`;
    status.textContent = folderReport("Rescanned", folder.name, await user.rescanFolder(folder.id));
};

const linkFolder = async () => {
    try {
        const report = await user.linkFolder();
        if (report) status.textContent = folderReport("Linked", report.name, report);
    } catch (err) {
        console.error(err);
        status.textContent = "Linking failed: " + err.message;
    }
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
    linkButton.addEventListener("click", linkFolder);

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
