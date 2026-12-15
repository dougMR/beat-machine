// User sample library ("My samples"). Files the user adds are decoded in the
// browser and their bytes kept in IndexedDB, so they survive reloads. Nothing
// is uploaded. Sits at the actions layer: coordinates registry, storage, audio.
import { state } from "./store.js";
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

// Add (or revive) the registry entry for a stored record; bind its audio if given.
const register = (record, buffer) => {
    ensureLibrary(USER_LIB);
    const src = `user:${record.hash}`;
    let sample = registry.sampleBySrc(src);
    if (sample) sample = registry.updateSample(sample.id, { name: record.name, lib: record.lib, hidden: false });
    else sample = registry.addSample({ name: record.name, src, lib: record.lib, hash: record.hash });
    if (buffer) engine.setBuffer(sample.id, buffer);
    return sample;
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
export const restoreUserSamples = async () => {
    let records;
    try {
        records = await storage.listSamples();
    } catch (err) {
        console.error("Couldn't read saved samples:", err);
        return;
    }
    records.sort((a, b) => a.addedAt - b.addedAt);
    const entries = records.map((record) => ({ record, sample: register(record, null) }));
    await Promise.all(
        entries.map(async ({ record, sample }) => {
            try {
                engine.setBuffer(sample.id, (await prepare(record.bytes)).buffer);
            } catch (err) {
                console.error(`Couldn't decode saved sample "${record.name}":`, err);
            }
        })
    );
};

export const renameUserSample = async (id, name) => {
    name = name.trim();
    const sample = registry.sampleById(id);
    if (!name || !sample?.hash || name === sample.name) return;
    registry.updateSample(id, { name });
    const record = await storage.getSample(sample.hash);
    if (record) await storage.putSample({ ...record, name });
};

// Remove from the library (and from the pads, confirming if notes use it).
// Returns false if the user cancelled.
export const removeUserSample = async (id) => {
    const sample = registry.sampleById(id);
    if (!sample?.hash) return false;
    if (state.activeSampleIds.includes(id) && actions.setSampleActive(id, false)) return false;
    registry.updateSample(id, { hidden: true }); // kept in the registry so undo can still play its notes
    await storage.deleteSample(sample.hash);
    if (userSamples().length === 0) registry.removeLibrary(USER_LIB.id);
    return true;
};
