// IndexedDB persistence for user samples: the file bytes plus metadata, and
// (for linked folders) directory handles. Everything stays in this browser.
const DB_NAME = "beatmachine";
const DB_VERSION = 2; // 2: folderFiles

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
            // folderFiles: copies of a linked folder's files, keyed "<folderId>/<path>":
            // { key, folderId, path, hash, name, type, size, lastModified, bytes, addedAt, missing? }
            if (!db.objectStoreNames.contains("folderFiles")) {
                db.createObjectStore("folderFiles", { keyPath: "key" }).createIndex("folderId", "folderId");
            }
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

export const putFolderFile = (record) => run("folderFiles", "readwrite", (s) => s.put(record));
export const getFolderFile = (key) => run("folderFiles", "readonly", (s) => s.get(key));
export const listFolderFiles = (folderId) => run("folderFiles", "readonly", (s) => s.index("folderId").getAll(folderId));
export const deleteFolderFiles = async (folderId) => {
    const db = await open();
    return new Promise((resolve, reject) => {
        const tx = db.transaction("folderFiles", "readwrite");
        const store = tx.objectStore("folderFiles");
        const req = store.index("folderId").openKeyCursor(IDBKeyRange.only(folderId));
        req.onsuccess = () => {
            const cursor = req.result;
            if (!cursor) return;
            store.delete(cursor.primaryKey);
            cursor.continue();
        };
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(tx.error);
    });
};

// Ask the browser not to evict the library under storage pressure.
export const requestPersistence = async () => {
    try {
        if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
    } catch {
        // best effort
    }
};
