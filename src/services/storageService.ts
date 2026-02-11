
import { Project } from "../types";

const DB_NAME = "V68_DeepCoupang_DB";
const DB_VERSION = 2;
const STORE_PROJECTS = "projects";
const STORE_ASSETS = "assets";
const STORE_MASTER = "master_bundle";

// Helper to open DB
const openDB = (): Promise<IDBDatabase> => {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onupgradeneeded = (event) => {
            const db = (event.target as IDBOpenDBRequest).result;
            if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
                db.createObjectStore(STORE_PROJECTS, { keyPath: "productName" });
            }
            if (!db.objectStoreNames.contains(STORE_ASSETS)) {
                db.createObjectStore(STORE_ASSETS, { keyPath: "id" });
            }
            if (!db.objectStoreNames.contains(STORE_MASTER)) {
                db.createObjectStore(STORE_MASTER, { keyPath: "productName" });
            }
        };

        request.onsuccess = (event) => {
            resolve((event.target as IDBOpenDBRequest).result);
        };

        request.onerror = (event) => {
            reject((event.target as IDBOpenDBRequest).error);
        };
    });
};

// Generic Transaction Helper
const performTransaction = <T>(
    storeName: string,
    mode: IDBTransactionMode,
    operation: (store: IDBObjectStore) => IDBRequest<T> | void
): Promise<T> => {
    return new Promise(async (resolve, reject) => {
        try {
            const db = await openDB();
            const tx = db.transaction(storeName, mode);
            const store = tx.objectStore(storeName);

            let request: IDBRequest<T> | void;

            try {
                request = operation(store);
            } catch (e) {
                reject(e);
                return;
            }

            tx.oncomplete = () => {
                if (request && request.result !== undefined) {
                    resolve(request.result);
                } else {
                    resolve(undefined as T);
                }
            };

            tx.onerror = () => reject(tx.error);
        } catch (e) {
            reject(e);
        }
    });
};

// Asset Storage Type
interface StoredAsset {
    id: string;
    buffer: ArrayBuffer;
    name: string;
    type: string;
}

// Save Raw File
const saveRawFile = async (id: string, file: File) => {
    const buffer = await file.arrayBuffer();
    const asset: StoredAsset = {
        id,
        buffer,
        name: file.name,
        type: file.type,
    };

    return new Promise<void>(async (resolve, reject) => {
        const db = await openDB();
        const tx = db.transaction(STORE_ASSETS, "readwrite");
        const store = tx.objectStore(STORE_ASSETS);
        const req = store.put(asset);

        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
    });
};

// Load Raw File
const loadRawFile = async (id: string): Promise<File | null> => {
    return new Promise<File | null>(async (resolve, reject) => {
        const db = await openDB();
        const tx = db.transaction(STORE_ASSETS, "readonly");
        const store = tx.objectStore(STORE_ASSETS);
        const req = store.get(id);

        req.onsuccess = () => {
            const result = req.result as StoredAsset;
            if (result) {
                resolve(new File([result.buffer], result.name, { type: result.type }));
            } else {
                resolve(null);
            }
        };
        req.onerror = () => reject(req.error);
    });
};

// --- Public API ---

export const saveMasterBundle = async (productName: string, masterBundle: Project["masterBundle"]) => {
    if (!productName || !masterBundle) return;
    return new Promise<void>(async (resolve, reject) => {
        const db = await openDB();
        const tx = db.transaction(STORE_MASTER, "readwrite");
        const store = tx.objectStore(STORE_MASTER);
        const req = store.put({
            productName,
            masterBundle,
            updatedAt: new Date().toISOString(),
        });
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
    });
};

export const loadMasterBundle = async (productName: string): Promise<Project["masterBundle"] | null> => {
    const db = await openDB();
    const tx = db.transaction(STORE_MASTER, "readonly");
    const store = tx.objectStore(STORE_MASTER);
    const req = store.get(productName);
    return new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result?.masterBundle || null);
        req.onerror = () => reject(req.error);
    });
};

export const saveProjectToDB = async (project: Project) => {
    // Use runId as a fallback key when productName is not finalized.
    const key = project.productName?.trim() || project.runId?.trim();
    if (!key) throw new Error("productName/runId is required for saving");

    // console.log("Saving project:", project.productName);

    // 1. Separate Files
    const fileRefs: string[] = [];
    if (project.uploadedFiles && project.uploadedFiles.length > 0) {
        for (let i = 0; i < project.uploadedFiles.length; i++) {
            const file = project.uploadedFiles[i];
            const fileId = `${key}_file_${i}_${file.name}`;
            await saveRawFile(fileId, file);
            fileRefs.push(fileId);
        }
    }

    // 2. Clone and Clean Project
    // We don't save the actual File objects in the JSON object store
    const projectToSave = {
        ...project,
        productName: key,
        uploadedFiles: undefined, // Remove File objects
        _serializedFileRefs: fileRefs, // Add references
        lastSaved: new Date().toISOString()
    };

    // 3. Save Project Metadata & State
    await new Promise<void>(async (resolve, reject) => {
        const db = await openDB();
        const tx = db.transaction(STORE_PROJECTS, "readwrite");
        const store = tx.objectStore(STORE_PROJECTS);
        const req = store.put(projectToSave);

        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
    });

    // 4. Save master bundle (if exists)
    if (project.masterBundle) {
        await saveMasterBundle(key, project.masterBundle);
    }
};

export const loadProjectFromDB = async (productName: string): Promise<Project | null> => {
    // console.log("Loading project:", productName);

    // 1. Load Project State
    const db = await openDB();
    const tx = db.transaction(STORE_PROJECTS, "readonly");
    const store = tx.objectStore(STORE_PROJECTS);

    const projectRequest = store.get(productName);

    return new Promise((resolve, reject) => {
        projectRequest.onsuccess = async () => {
            const savedData = projectRequest.result;
            if (!savedData) {
                resolve(null);
                return;
            }

            // 2. Load Uploaded Files
            const files: File[] = [];
            const refs = savedData._serializedFileRefs || [];

            for (const ref of refs) {
                try {
                    const file = await loadRawFile(ref);
                    if (file) files.push(file);
                } catch (e) {
                    console.warn(`Failed to load file ref: ${ref}`, e);
                }
            }

            // 3. Reconstruct
            const project: Project = {
                ...savedData,
                uploadedFiles: files,
            };
            const masterBundle = await loadMasterBundle(productName).catch(() => null);
            if (masterBundle) {
                project.masterBundle = masterBundle;
            }
            // Clean up internal key
            delete (project as any)._serializedFileRefs;
            delete (project as any).lastSaved;

            resolve(project);
        };

        projectRequest.onerror = () => reject(projectRequest.error);
    });
};

export const listSavedProjects = async (): Promise<string[]> => {
    const db = await openDB();
    const tx = db.transaction(STORE_PROJECTS, "readonly");
    const store = tx.objectStore(STORE_PROJECTS);
    const req = store.getAllKeys();

    return new Promise((resolve, reject) => {
        req.onsuccess = () => {
            resolve((req.result as string[]) || []);
        };
        req.onerror = () => reject(req.error);
    });
};

export const deleteProjectFromDB = async (productName: string) => {
    const db = await openDB();

    // Get refs first to clean up assets (Optional but good practice)
    // For now, implementing simple delete
    const tx = db.transaction(STORE_PROJECTS, "readwrite");
    const store = tx.objectStore(STORE_PROJECTS);
    store.delete(productName);

    return new Promise<void>((resolve) => {
        tx.oncomplete = () => resolve();
    });
};
