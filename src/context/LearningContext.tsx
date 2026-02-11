import React, { createContext, useContext, useEffect, useState } from "react";

// The data structure for our learned style
export interface LearnedStyle {
    id: string; // UUID
    name: string; // User defined name
    category?: string; // Folder/Category name
    visualPrompt: string;
    layoutHint: string;
    colorPalette: string[];
    keywords: string[];
    timestamp: number;
}

interface LearningContextType {
    activeStyle: LearnedStyle | null; // Currently selected style for generation
    setActiveStyle: (style: LearnedStyle | null) => void;

    library: LearnedStyle[]; // Saved styles
    saveToLibrary: (style: Omit<LearnedStyle, "id" | "timestamp">) => void;
    deleteFromLibrary: (id: string) => void;
}

const LearningContext = createContext<LearningContextType | undefined>(undefined);

const STORAGE_KEY_ACTIVE = "v68_learning_active";
const STORAGE_KEY_LIB = "v68_learning_library";

export const LearningProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [activeStyle, setActiveStyleState] = useState<LearnedStyle | null>(null);
    const [library, setLibrary] = useState<LearnedStyle[]>([]);

    // 1. Load from localStorage
    useEffect(() => {
        try {
            const savedActive = localStorage.getItem(STORAGE_KEY_ACTIVE);
            if (savedActive) setActiveStyleState(JSON.parse(savedActive));

            const savedLib = localStorage.getItem(STORAGE_KEY_LIB);
            if (savedLib) setLibrary(JSON.parse(savedLib));
        } catch (e) {
            console.warn("Failed to load learning data", e);
        }
    }, []);

    // 2. Set Active Helper
    const setActiveStyle = (style: LearnedStyle | null) => {
        setActiveStyleState(style);
        if (style) localStorage.setItem(STORAGE_KEY_ACTIVE, JSON.stringify(style));
        else localStorage.removeItem(STORAGE_KEY_ACTIVE);
    };

    // 3. Library Helpers
    const saveToLibrary = (data: Omit<LearnedStyle, "id" | "timestamp">) => {
        const newStyle: LearnedStyle = {
            ...data,
            id: crypto.randomUUID(),
            timestamp: Date.now()
        };
        const newLib = [newStyle, ...library];
        setLibrary(newLib);
        localStorage.setItem(STORAGE_KEY_LIB, JSON.stringify(newLib));
        setActiveStyle(newStyle); // Auto-select newly saved
    };

    const deleteFromLibrary = (id: string) => {
        const newLib = library.filter(s => s.id !== id);
        setLibrary(newLib);
        localStorage.setItem(STORAGE_KEY_LIB, JSON.stringify(newLib));
        if (activeStyle?.id === id) setActiveStyle(null);
    };

    return (
        <LearningContext.Provider value={{
            activeStyle,
            setActiveStyle,
            library,
            saveToLibrary,
            deleteFromLibrary
        }}>
            {children}
        </LearningContext.Provider>
    );
};

export const useLearningContext = () => {
    const context = useContext(LearningContext);
    if (!context) {
        throw new Error("useLearningContext must be used within a LearningProvider");
    }
    return context;
};
