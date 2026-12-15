// IndexedDB persistence for user samples: the file bytes plus metadata, and
// (for linked folders) directory handles. Everything stays in this browser.
const DB_NAME = "beatmachine";
const DB_VERSION = 1;

let dbPromise = null;
const open = () =>
    (dbPromise ??= new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
            const db = req.result;
            // samples: { hash, name, type, bytes: ArrayBuffer, lib, addedAt, folderId?, path? }
            if (!db.objectStoreNames.contains("samples")) db.createObjectStore("samples", { keyPath: "hash" });
            // folders: { id, name, handle: FileSystemDirectoryHandle }
            if (!db.objectStoreNames.contains("folders")) db.createObjectStore("folders", { keyPath: "id" });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    }));

// One request in its own transaction; resolves when the transaction commits.
const run = async (store, mode, request) => {
    const db = await open();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const req = request(tx.objectStore(store));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = tx.onabort = () => reject(tx.error);
    });
};

export const putSample = (record) => run("samples", "readwrite", (s) => s.put(record));
export const getSample = (hash) => run("samples", "readonly", (s) => s.get(hash));
export const listSamples = () => run("samples", "readonly", (s) => s.getAll());
export const deleteSample = (hash) => run("samples", "readwrite", (s) => s.delete(hash));

export const putFolder = (record) => run("folders", "readwrite", (s) => s.put(record));
export const listFolders = () => run("folders", "readonly", (s) => s.getAll());
export const deleteFolder = (id) => run("folders", "readwrite", (s) => s.delete(id));

// Ask the browser not to evict the library under storage pressure.
export const requestPersistence = async () => {
    try {
        if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
    } catch {
        // best effort
    }
};
