// User sample libraries. "My samples": files the user adds. Linked folders
// (Chrome/Edge): a folder on disk, rescanned for changes. Either way the bytes
// are kept in IndexedDB, so samples survive reloads, a moved folder or a denied
// permission. Nothing is uploaded. Sits at the actions layer: coordinates
// registry, storage and audio.
//
// Registry entries carry `key` (mine:<hash> or folder:<folderId>/<path>) to
// find their stored record, and src "user:<hash>" for song codes. Identical
// files in two places share a src but have their own keys.
import { state, emit } from "./store.js";
import * as registry from "./data/libraries.js";
import * as storage from "./storage/userSamples.js";
import * as engine from "./audio/engine.js";
import { capLength, trimLeadingSilence } from "./audio/bufferTools.js";
import * as actions from "./actions.js";

export const USER_LIB = { id: "user", name: "My samples" };
export const MAX_BYTES = 20e6;
export const MAX_SECONDS = 10;

const AUDIO_EXT = /\.(wav|wave|mp3|m4a|aac|mp4|flac|ogg|oga|opus|webm|aif|aiff|caf)$/i;
export const isAudioFile = (file) => file.type.startsWith("audio/") || AUDIO_EXT.test(file.name);

// "kick_02-hard.wav" -> "kick 02 hard"
const prettyName = (fileName) =>
    fileName.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim() || "sample";

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

// Content id used in song codes. crypto.subtle needs a secure origin; on plain
// http (e.g. a LAN IP) fall back to FNV-1a, two 32-bit lanes. Codes made on the
// two kinds of origin then match by name instead of by content.
export const hashBytes = async (bytes) => {
    if (globalThis.crypto?.subtle) return hex(await crypto.subtle.digest("SHA-256", bytes)).slice(0, 16);
    const b = new Uint8Array(bytes);
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193 ^ b.length;
    for (let i = 0; i < b.length; i++) {
        h1 = Math.imul(h1 ^ b[i], 16777619);
        h2 = Math.imul(h2 ^ b[i], 2246822519);
    }
    return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
};

// Decode, then trim leading silence and cap the length. The stored bytes stay untouched.
const prepare = async (bytes) => {
    const decoded = trimLeadingSilence(await engine.decode(bytes.slice(0)));
    const buffer = capLength(decoded, MAX_SECONDS);
    return { buffer, capped: buffer !== decoded };
};

const ensureLibrary = (lib) => {
    if (!registry.allLibraries().some((l) => l.id === lib.id)) registry.addLibrary(lib);
};

// Add or update (reviving if hidden) the registry entry for `key`; bind its audio if given.
const upsert = (key, fields, buffer) => {
    const existing = registry.sampleByKey(key);
    const sample = existing
        ? registry.updateSample(existing.id, { ...fields, hidden: false })
        : registry.addSample({ key, ...fields });
    if (buffer) engine.setBuffer(sample.id, buffer);
    return sample;
};

const register = (record, buffer) => {
    ensureLibrary(USER_LIB);
    const fields = { name: record.name, src: `user:${record.hash}`, lib: USER_LIB.id, hash: record.hash };
    return upsert(`mine:${record.hash}`, fields, buffer);
};

export const userSamples = () => registry.samplesInLibrary(USER_LIB.id);

// Import files. Returns { added: [sample], skipped: ["name: reason"], notes: ["name: info"] }.
export const importFiles = async (files) => {
    const report = { added: [], skipped: [], notes: [] };
    if (files.length) await storage.requestPersistence();
    for (const file of files) {
        if (!isAudioFile(file)) {
            report.skipped.push(`${file.name}: not an audio file`);
            continue;
        }
        if (file.size > MAX_BYTES) {
            report.skipped.push(`${file.name}: larger than ${MAX_BYTES / 1e6} MB`);
            continue;
        }
        const bytes = await file.arrayBuffer();
        const hash = await hashBytes(bytes);
        const existing = registry.sampleBySrc(`user:${hash}`);
        if (existing && !existing.hidden) {
            report.skipped.push(`${file.name}: already added as "${existing.name}"`);
            continue;
        }
        let prepared;
        try {
            prepared = await prepare(bytes);
        } catch {
            report.skipped.push(`${file.name}: this browser can't decode it`);
            continue;
        }
        const record = { hash, name: prettyName(file.name), type: file.type, bytes, lib: USER_LIB.id, addedAt: Date.now() };
        await storage.putSample(record);
        const sample = register(record, prepared.buffer);
        report.added.push(sample);
        if (prepared.capped) report.notes.push(`${sample.name}: cut to ${MAX_SECONDS}s`);
    }
    // Put them on the pads straight away when nothing on the track would be lost.
    if (report.added.length && state.notes.length === 0) actions.loadLibrary(USER_LIB.id);
    return report;
};

// Startup: register stored samples in the order they were added, decode in parallel.
const decodeInto = (entries) =>
    Promise.all(
        entries.map(async ({ record, sample }) => {
            try {
                engine.setBuffer(sample.id, (await prepare(record.bytes)).buffer);
            } catch (err) {
                console.error(`Couldn't decode saved sample "${record.name}":`, err);
            }
        })
    );

export const restoreUserSamples = async () => {
    let records;
    try {
        records = await storage.listSamples();
    } catch (err) {
        console.error("Couldn't read saved samples:", err);
        return;
    }
    records.sort((a, b) => a.addedAt - b.addedAt);
    await decodeInto(records.map((record) => ({ record, sample: register(record, null) })));
    await restoreFolders();
};

export const renameUserSample = async (id, name) => {
    name = name.trim();
    const sample = registry.sampleById(id);
    if (!name || !sample?.key || name === sample.name) return;
    registry.updateSample(id, { name });
    if (sample.key.startsWith("folder:")) {
        const record = await storage.getFolderFile(sample.key.slice("folder:".length));
        if (record) await storage.putFolderFile({ ...record, name }); // kept across rescans
    } else {
        const record = await storage.getSample(sample.hash);
        if (record) await storage.putSample({ ...record, name });
    }
};

// Remove from the library (and from the pads, confirming if notes use it).
// Returns false if the user cancelled.
export const removeUserSample = async (id) => {
    const sample = registry.sampleById(id);
    if (!sample?.key?.startsWith("mine:")) return false; // folder samples go with their folder
    if (state.activeSampleIds.includes(id) && actions.setSampleActive(id, false)) return false;
    registry.updateSample(id, { hidden: true }); // kept in the registry so undo can still play its notes
    await storage.deleteSample(sample.hash);
    if (userSamples().length === 0) registry.removeLibrary(USER_LIB.id);
    return true;
};

// ---------- linked folders (Chrome/Edge: File System Access API) ----------

const MAX_FOLDER_FILES = 500;
const folders = new Map(); // id -> { folder: { id, name, handle }, access: "granted" | "prompt" | "unavailable" }

export const canLinkFolders = () => typeof window.showDirectoryPicker === "function";
const folderLibId = (id) => `folder:${id}`;
const folderLib = (folder) => ({ id: folderLibId(folder.id), name: `${folder.name} (folder)` });

export const linkedFolders = () =>
    [...folders.values()].map(({ folder, access }) => ({ id: folder.id, name: folder.name, lib: folderLibId(folder.id), access }));
export const folderSamples = (id) => registry.samplesInLibrary(folderLibId(id));

const listAudioFiles = async (dir, prefix = "", out = []) => {
    for await (const [name, entry] of dir.entries()) {
        if (out.length >= MAX_FOLDER_FILES) break;
        if (name.startsWith(".")) continue;
        if (entry.kind === "directory") await listAudioFiles(entry, `${prefix}${name}/`, out);
        else if (AUDIO_EXT.test(name)) out.push({ path: prefix + name, entry });
    }
    return out;
};

const registerFolderFile = (record, buffer) =>
    upsert(
        `folder:${record.key}`,
        { name: record.name, src: `user:${record.hash}`, lib: folderLibId(record.folderId), hash: record.hash, missing: !!record.missing },
        buffer
    );

// Bring the stored copies in line with the folder: new files are added, changed
// files replace the audio of the same sample (notes keep playing it), deleted
// files are marked missing but keep their saved audio.
const scanFolder = async (folder) => {
    const report = { added: 0, updated: 0, missing: 0, skipped: [] };
    const stored = new Map((await storage.listFolderFiles(folder.id)).map((r) => [r.path, r]));
    const seen = new Set();
    const files = (await listAudioFiles(folder.handle)).sort((a, b) =>
        a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: "base" })
    ); // pads follow this order
    for (const { path, entry } of files) {
        seen.add(path);
        const file = await entry.getFile();
        const old = stored.get(path);
        if (old && !old.missing && old.size === file.size && old.lastModified === file.lastModified) continue;
        if (file.size > MAX_BYTES) {
            report.skipped.push(`${path}: larger than ${MAX_BYTES / 1e6} MB`);
            continue;
        }
        const bytes = await file.arrayBuffer();
        const hash = await hashBytes(bytes);
        if (old && !old.missing && old.hash === hash) {
            await storage.putFolderFile({ ...old, size: file.size, lastModified: file.lastModified }); // touched, not changed
            continue;
        }
        let prepared;
        try {
            prepared = await prepare(bytes);
        } catch {
            report.skipped.push(`${path}: this browser can't decode it`);
            continue;
        }
        const record = {
            key: `${folder.id}/${path}`,
            folderId: folder.id,
            path,
            hash,
            name: old?.name ?? prettyName(file.name),
            type: file.type,
            size: file.size,
            lastModified: file.lastModified,
            bytes,
            addedAt: old?.addedAt ?? Date.now(),
        };
        await storage.putFolderFile(record);
        registerFolderFile(record, prepared.buffer);
        if (old) report.updated++;
        else report.added++;
    }
    for (const [path, old] of stored) {
        if (seen.has(path) || old.missing) continue;
        const record = { ...old, missing: true };
        await storage.putFolderFile(record);
        registerFolderFile(record, null);
        report.missing++;
    }
    return report;
};

// Permission to read the folder; with `ask`, prompts (needs a user gesture).
const checkAccess = async (entry, ask) => {
    try {
        let permission = await entry.folder.handle.queryPermission({ mode: "read" });
        if (permission !== "granted" && ask) permission = await entry.folder.handle.requestPermission({ mode: "read" });
        entry.access = permission === "granted" ? "granted" : "prompt";
    } catch {
        entry.access = "unavailable";
    }
    return entry.access === "granted";
};

const scanSafely = async (entry) => {
    try {
        return await scanFolder(entry.folder);
    } catch (err) {
        console.error(`Couldn't read folder "${entry.folder.name}":`, err);
        entry.access = "unavailable"; // moved or deleted: saved copies still play
        return null;
    }
};

// Pick a folder and import it as a library. Returns { name, added, ... } or null if cancelled.
export const linkFolder = async () => {
    let handle;
    try {
        handle = await window.showDirectoryPicker({ id: "beatmachine-samples", mode: "read" });
    } catch (err) {
        if (err.name === "AbortError") return null;
        throw err;
    }
    for (const entry of folders.values()) {
        if (await entry.folder.handle.isSameEntry(handle)) return { name: entry.folder.name, ...(await rescanFolder(entry.folder.id)) };
    }
    await storage.requestPersistence();
    const folder = { id: crypto.randomUUID(), name: handle.name, handle };
    await storage.putFolder(folder);
    const entry = { folder, access: "granted" };
    folders.set(folder.id, entry);
    registry.addLibrary(folderLib(folder));
    const report = (await scanSafely(entry)) ?? { added: 0, updated: 0, missing: 0, skipped: [] };
    if (report.added && state.notes.length === 0) actions.loadLibrary(folderLibId(folder.id));
    emit("libraries");
    return { name: folder.name, ...report };
};

// Rescan (asking for permission again if needed). Also used for "Reconnect".
export const rescanFolder = async (id) => {
    const entry = folders.get(id);
    if (!entry) return null;
    const report = (await checkAccess(entry, true)) ? await scanSafely(entry) : null;
    emit("libraries");
    return report;
};

export const unlinkFolder = async (id) => {
    const entry = folders.get(id);
    if (!entry) return false;
    if (!actions.deactivateSamples(folderSamples(id).map((s) => s.id))) return false;
    registry.removeLibrary(folderLibId(id)); // hides its samples; undo can still play their notes
    folders.delete(id);
    await storage.deleteFolderFiles(id);
    await storage.deleteFolder(id);
    emit("libraries");
    return true;
};

// Startup: saved copies first (they play even without permission), then a
// silent rescan where the browser still grants access ("allow on every visit").
const restoreFolders = async () => {
    let saved;
    try {
        saved = await storage.listFolders();
    } catch (err) {
        console.error("Couldn't read linked folders:", err);
        return;
    }
    for (const folder of saved) {
        const entry = { folder, access: "prompt" };
        folders.set(folder.id, entry);
        registry.addLibrary(folderLib(folder));
        const records = (await storage.listFolderFiles(folder.id)).sort((a, b) => a.addedAt - b.addedAt);
        await decodeInto(records.map((record) => ({ record, sample: registerFolderFile(record, null) })));
        if (await checkAccess(entry, false)) await scanSafely(entry);
    }
    if (saved.length) emit("libraries");
};
