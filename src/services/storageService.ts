import { Project } from "../types";

const PROJECT_STORE_KEY = "PROJECT_STORE_V1";

type ProjectStoreMap = Record<string, Project & { lastSaved?: string }>;

const canUseStorage = () =>
    typeof window !== "undefined" &&
    typeof window.localStorage !== "undefined";

const readStore = (): ProjectStoreMap => {
    if (!canUseStorage()) return {};
    try {
        const raw = window.localStorage.getItem(PROJECT_STORE_KEY);
        return raw ? (JSON.parse(raw) as ProjectStoreMap) : {};
    } catch {
        return {};
    }
};

const writeStore = (store: ProjectStoreMap): void => {
    if (!canUseStorage()) return;
    try {
        window.localStorage.setItem(PROJECT_STORE_KEY, JSON.stringify(store));
    } catch {
        // ignore
    }
};

const sanitizeProjectForStorage = (project: Project, key: string): Project & { lastSaved: string } => {
    const cloned = {
        ...project,
        productName: key,
        uploadedFiles: undefined,
        lastSaved: new Date().toISOString(),
    } as Project & { lastSaved: string };
    return cloned;
};

export const saveMasterBundle = async (productName: string, masterBundle: Project["masterBundle"]) => {
    if (!productName || !masterBundle) return;
    const store = readStore();
    const prev = store[productName];
    store[productName] = {
        ...(prev || ({} as any)),
        productName,
        masterBundle,
        lastSaved: new Date().toISOString(),
    } as any;
    writeStore(store);
};

export const loadMasterBundle = async (productName: string): Promise<Project["masterBundle"] | null> => {
    const store = readStore();
    return store[productName]?.masterBundle || null;
};

export const saveProjectToDB = async (project: Project) => {
    const key = project.productName?.trim() || project.runId?.trim();
    if (!key) throw new Error("productName/runId is required for saving");
    const store = readStore();
    store[key] = sanitizeProjectForStorage(project, key);
    writeStore(store);
};

export const loadProjectFromDB = async (productName: string): Promise<Project | null> => {
    const store = readStore();
    const saved = store[productName];
    if (!saved) return null;
    const out = { ...saved } as any;
    delete out.lastSaved;
    return out as Project;
};

export const listSavedProjects = async (): Promise<string[]> => {
    const store = readStore();
    return Object.keys(store).sort();
};

export const deleteProjectFromDB = async (productName: string) => {
    const store = readStore();
    delete store[productName];
    writeStore(store);
};
