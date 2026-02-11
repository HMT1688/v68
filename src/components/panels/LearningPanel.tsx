import React, { useState, useMemo } from "react";
import { analyzeReferenceStyle } from "../../services/pipeline/styleService";
import { compressImage, processImageForAnalysis } from "../../utils/imageUtils";
import { useLearningContext, LearnedStyle } from "../../context/LearningContext";

interface LearningPanelProps {
    onStyleLearned?: (styleData: any) => void;
}

export const LearningPanel: React.FC<LearningPanelProps> = () => {
    const { activeStyle, setActiveStyle, library, saveToLibrary, deleteFromLibrary } = useLearningContext();

    // -- INPUT STATE --
    const [inputTab, setInputTab] = useState<"IMAGE" | "URL" | "TEXT">("IMAGE");
    const [files, setFiles] = useState<File[]>([]);
    const [textInput, setTextInput] = useState("");
    const [urlInput, setUrlInput] = useState("");
    const [urls, setUrls] = useState<string[]>([]);

    // -- ANALYSIS STATE --
    const [isAnalyzing, setIsAnalyzing] = useState(false);
    const [errorV, setErrorV] = useState<string | null>(null);
    const [tempResult, setTempResult] = useState<any>(null);

    // -- SAVE STATE --
    const [saveName, setSaveName] = useState("");
    const [saveCategory, setSaveCategory] = useState("Uncategorized");
    const [isCreatingFolder, setIsCreatingFolder] = useState(false);
    const [newFolderName, setNewFolderName] = useState("");

    // -- LIBRARY STATE (Tree) --
    const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});

    // Group styles by folder
    const folders = useMemo(() => {
        const grouped: Record<string, LearnedStyle[]> = {};
        // Ensure default folder exists
        grouped["Uncategorized"] = [];

        // Add all existing categories
        library.forEach(style => {
            const cat = style.category || "Uncategorized";
            if (!grouped[cat]) grouped[cat] = [];
            grouped[cat].push(style);
        });

        // Add any manually created folders that might be empty (persisting empty folders would require separate state, simpler to just derive for now)
        // For this V1, folders exist if they contain items.
        return grouped;
    }, [library]);

    const toggleFolder = (cat: string) => {
        setCollapsedFolders(prev => ({ ...prev, [cat]: !prev[cat] }));
    };

    // -- HANDLERS --
    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files) {
            const newFiles = Array.from(e.target.files);
            setFiles((prev) => [...prev, ...newFiles]);
        }
    };

    const addUrl = () => {
        if (urlInput.trim()) {
            setUrls(prev => [...prev, urlInput.trim()]);
            setUrlInput("");
        }
    };

    const handleAnalyze = async () => {
        if (files.length === 0 && !textInput.trim() && urls.length === 0) {
            alert("분석할 이미지, 텍스트 또는 URL을 입력해주세요.");
            return;
        }

        setIsAnalyzing(true);
        setErrorV(null);
        setTempResult(null);

        try {
            // Use new Smart Slicing logic
            // This turns [LongFile] -> [Part1, Part2, Part3, ...]
            const processedArrays = await Promise.all(
                files.map(f => processImageForAnalysis(f))
            );
            const allParts = processedArrays.flat();

            const report = await analyzeReferenceStyle(allParts, textInput, urls);

            setTempResult(report);
            setSaveName(report.keywords?.[0] ? `${report.keywords[0]} 스타일` : "새로운 스타일");
        } catch (err: any) {
            console.error(err);
            setErrorV(err.message || "분석 중 오류가 발생했습니다.");
        } finally {
            setIsAnalyzing(false);
        }
    };

    const handleCreateFolder = () => {
        if (newFolderName.trim()) {
            setSaveCategory(newFolderName.trim());
            setNewFolderName("");
            setIsCreatingFolder(false);
        }
    };

    const handleSave = () => {
        if (!tempResult) return;
        saveToLibrary({
            name: saveName || "이름 없는 스타일",
            category: saveCategory,
            visualPrompt: tempResult.visualPrompt,
            layoutHint: tempResult.layoutHint,
            colorPalette: tempResult.colorPalette,
            keywords: tempResult.keywords
        });
        setTempResult(null);
        setFiles([]);
        setTextInput("");
        setUrls([]);
        alert(`"${saveCategory}" 폴더에 저장되었습니다!`);
    };

    return (
        <div className="flex flex-col h-full overflow-hidden" style={{ background: '#000', color: '#fff' }}>
            {/* HEADER */}
            <div className="p-4 border-b shrink-0" style={{ borderColor: 'rgba(255,255,255,0.05)', background: 'rgba(255,255,255,0.02)' }}>
                <h2 className="text-lg font-bold flex items-center gap-2 uppercase tracking-tight" style={{ color: '#fff' }}>
                    <i className="fa-solid fa-graduation-cap" style={{ color: 'var(--accent-lime)' }}></i> Style Library
                </h2>
                <p className="text-[11px] mt-1" style={{ color: '#666' }}>Management of learned styles and themes.</p>
            </div>

            {/* BODY (Split: Library vs Analyzer) */}
            <div className="flex-1 overflow-y-auto p-4 space-y-6">

                {/* 1. LIBRARY TREE */}
                <section>
                    <h3 className="text-xs font-bold uppercase tracking-wider mb-2" style={{ color: '#444' }}>My Library</h3>
                    {Object.keys(folders).length === 0 ? (
                        <div className="text-center py-8 text-xs border border-dashed rounded" style={{ color: '#333', borderColor: '#222' }}>
                            저장된 스타일이 없습니다.
                        </div>
                    ) : (
                        <div className="space-y-4">
                            {Object.entries(folders).map(([cat, styles]) => (
                                <div key={cat} className="rounded-lg overflow-hidden border" style={{ borderColor: 'rgba(255,255,255,0.05)', background: 'rgba(255,255,255,0.02)' }}>
                                    <div
                                        onClick={() => toggleFolder(cat)}
                                        className="px-3 py-2 flex justify-between items-center cursor-pointer transition-colors border-b"
                                        style={{ borderColor: 'rgba(255,255,255,0.05)', background: 'rgba(255,255,255,0.03)' }}
                                    >
                                        <div className="flex items-center gap-2">
                                            <i className={`fa-solid ${collapsedFolders[cat] ? "fa-folder" : "fa-folder-open"}`} style={{ color: '#D4FF00' }}></i>
                                            <span className="font-bold text-sm" style={{ color: '#fff' }}>{cat}</span>
                                            <span className="text-xs" style={{ color: '#444' }}>({styles.length})</span>
                                        </div>
                                        <span className="text-xs" style={{ color: '#444' }}>{collapsedFolders[cat] ? "▼" : "▲"}</span>
                                    </div>

                                    {!collapsedFolders[cat] && (
                                        <div className="p-2 space-y-2">
                                            {styles.length === 0 && <div className="text-xs text-gray-400 p-2 italic">비어있음</div>}
                                            {styles.map(style => (
                                                <div
                                                    key={style.id}
                                                    onClick={() => setActiveStyle(style)}
                                                    className={`group relative flex items-start p-2 rounded cursor-pointer transition-all border
                                                ${activeStyle?.id === style.id ? "ring-1 ring-[#D4FF00] border-transparent" : "border-white/5 bg-white/5"}
                                            `}
                                                    style={{ background: activeStyle?.id === style.id ? 'rgba(212, 255, 0, 0.05)' : 'rgba(255,255,255,0.02)' }}
                                                >
                                                    <div className="flex-1">
                                                        <div className="flex justify-between">
                                                            <h4 className="text-sm font-bold" style={{ color: '#fff' }}>{style.name}</h4>
                                                            <button
                                                                onClick={(e) => { e.stopPropagation(); deleteFromLibrary(style.id); }}
                                                                className="text-xs text-gray-500 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity"
                                                            >
                                                                <i className="fa-solid fa-trash-can"></i>
                                                            </button>
                                                        </div>
                                                        <div className="flex gap-1 mt-1 mb-1">
                                                            {style.colorPalette.slice(0, 4).map((c, i) => (
                                                                <div key={i} className="w-3 h-3 rounded-full border border-white/20" style={{ background: c }} />
                                                            ))}
                                                        </div>
                                                        <p className="text-[10px] line-clamp-2" style={{ color: '#666' }}>{style.visualPrompt}</p>
                                                    </div>
                                                    {activeStyle?.id === style.id && (
                                                        <div className="absolute right-2 bottom-2 text-[10px] font-bold" style={{ color: 'var(--accent-lime)' }}>● Active</div>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </section>

                <hr style={{ borderColor: 'rgba(255,255,255,0.05)' }} />

                {/* 2. ANALYZER (Multi-Modal) */}
                <section>
                    <h3 className="text-xs font-bold uppercase tracking-wider mb-2" style={{ color: 'var(--accent-lime)' }}>✨ New Analysis</h3>

                    {/* Input Tabs */}
                    <div className="flex p-1 rounded-lg mb-4" style={{ background: 'rgba(255,255,255,0.05)' }}>
                        {(["IMAGE", "URL", "TEXT"] as const).map(tab => (
                            <button
                                key={tab}
                                onClick={() => setInputTab(tab)}
                                className={`flex-1 py-1.5 text-xs font-bold rounded transition-all
                            ${inputTab === tab ? "bg-white text-black shadow-sm" : "text-gray-500 hover:text-white"}
                        `}
                            >
                                {tab === "IMAGE" ? <span><i className="fa-solid fa-image mr-1"></i> Images</span> : tab === "URL" ? <span><i className="fa-solid fa-link mr-1"></i> URL</span> : <span><i className="fa-solid fa-font mr-1"></i> Text</span>}
                            </button>
                        ))}
                    </div>

                    {/* Input Content */}
                    <div className="mb-4">
                        {inputTab === "IMAGE" && (
                            <div className="space-y-2">
                                <label className="flex flex-col items-center justify-center w-full h-24 border-2 border-dashed rounded-lg cursor-pointer hover:bg-white/5 transition-colors" style={{ borderColor: 'rgba(255,255,255,0.1)' }}>
                                    <i className="fa-solid fa-download text-xl mb-1" style={{ color: '#444' }}></i>
                                    <span className="text-[11px]" style={{ color: '#666' }}>Image Upload</span>
                                    <input type="file" multiple accept="image/*" className="hidden" onChange={handleFileChange} />
                                </label>
                                {files.length > 0 && (
                                    <div className="flex gap-2 overflow-x-auto pb-2">
                                        {files.map((f, i) => (
                                            <div key={i} className="w-12 h-12 relative flex-shrink-0">
                                                <img src={URL.createObjectURL(f)} className="w-full h-full object-cover rounded border" />
                                                <button onClick={() => setFiles(p => p.filter((_, idx) => idx !== i))} className="absolute -top-1 -right-1 bg-red-500 text-white w-4 h-4 text-[10px] rounded-full flex items-center justify-center">×</button>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}

                        {inputTab === "URL" && (
                            <div className="space-y-2">
                                <div className="flex gap-2">
                                    <input
                                        value={urlInput}
                                        onChange={(e) => setUrlInput(e.target.value)}
                                        placeholder="이미지 또는 페이지 URL 입력..."
                                        className="flex-1 border rounded px-2 text-xs"
                                        onKeyDown={(e) => e.key === "Enter" && addUrl()}
                                    />
                                    <button onClick={addUrl} className="px-3 bg-gray-200 rounded text-xs">추가</button>
                                </div>
                                <div className="space-y-1">
                                    {urls.map((u, i) => (
                                        <div key={i} className="flex justify-between items-center text-xs bg-gray-50 px-2 py-1 rounded">
                                            <span className="truncate flex-1 pr-2">{u}</span>
                                            <button onClick={() => setUrls(p => p.filter((_, idx) => idx !== i))} className="text-red-500">×</button>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {inputTab === "TEXT" && (
                            <textarea
                                value={textInput}
                                onChange={(e) => setTextInput(e.target.value)}
                                placeholder="원하는 스타일을 자세히 묘사해주세요. (예: 90년대 사이버펑크 스타일, 네온 조명과 비오는 거리...)"
                                className="w-full h-24 border rounded p-2 text-xs resize-none focus:ring-1 focus:ring-indigo-500 outline-none"
                            />
                        )}
                    </div>

                    {/* Action Button */}
                    {!tempResult ? (
                        <div className="flex flex-col gap-2">
                            <button
                                onClick={handleAnalyze}
                                disabled={isAnalyzing}
                                className="w-full py-4 text-black rounded-xl text-sm font-black shadow-[0_0_20px_rgba(212,255,0,0.2)] hover:scale-[1.02] active:scale-[0.98] transition-all disabled:bg-gray-700"
                                style={{ background: isAnalyzing ? '#444' : 'var(--accent-lime)' }}
                            >
                                {isAnalyzing ? <><i className="fa-solid fa-spinner fa-spin mr-2"></i> ANALYZING Style DNA...</> : "EXTRACT STYLE DNA"}
                            </button>
                            {files.length > 5 && (
                                <button
                                    onClick={async () => {
                                        // Auto Batch Learning Logic
                                        setIsAnalyzing(true);
                                        try {
                                            // Split files into chunks of 5 and analyze+save each
                                            const CHUNK_SIZE = 5;
                                            for (let i = 0; i < files.length; i += CHUNK_SIZE) {
                                                const chunk = files.slice(i, i + CHUNK_SIZE);
                                                const processedArrays = await Promise.all(chunk.map(f => processImageForAnalysis(f)));
                                                const report = await analyzeReferenceStyle(processedArrays.flat(), "", []);
                                                saveToLibrary({
                                                    name: report.keywords?.[0] ? `${report.keywords[0]} (Auto)` : `Learned ${Math.floor(i / CHUNK_SIZE) + 1}`,
                                                    category: "Auto Learned",
                                                    visualPrompt: report.visualPrompt,
                                                    layoutHint: report.layoutHint,
                                                    colorPalette: report.colorPalette,
                                                    keywords: report.keywords
                                                });
                                            }
                                            setFiles([]);
                                            alert(`${files.length} images analyzed and saved to "Auto Learned" folder.`);
                                        } catch (err: any) {
                                            setErrorV(err.message || "Batch analysis failed.");
                                        } finally {
                                            setIsAnalyzing(false);
                                        }
                                    }}
                                    disabled={isAnalyzing}
                                    className="w-full py-2 bg-gray-900 text-white rounded-lg text-xs font-bold hover:bg-black transition-colors disabled:bg-gray-400"
                                >
                                    <i className="fa-solid fa-wand-magic-sparkles mr-2"></i> Auto Batch Learn (Multi-Folder)
                                </button>
                            )}
                        </div>
                    ) : (
                        <div className="bg-indigo-50 border border-indigo-100 rounded-lg p-3 animate-fade-in">
                            <div className="mb-2">
                                <label className="block text-[10px] font-bold text-indigo-800 mb-1">이름 (Name)</label>
                                <input value={saveName} onChange={e => setSaveName(e.target.value)} className="w-full text-xs p-1.5 border rounded" />
                            </div>

                            <div className="mb-3">
                                <label className="block text-[10px] font-bold text-indigo-800 mb-1">폴더 (Category)</label>
                                {!isCreatingFolder ? (
                                    <div className="flex gap-1">
                                        <select
                                            value={saveCategory}
                                            onChange={e => {
                                                if (e.target.value === "+NEW") setIsCreatingFolder(true);
                                                else setSaveCategory(e.target.value);
                                            }}
                                            className="flex-1 text-xs p-1.5 border rounded"
                                        >
                                            {Object.keys(folders).map(k => <option key={k} value={k}>{k}</option>)}
                                            <option value="+NEW">+ 새 폴더 만들기...</option>
                                        </select>
                                    </div>
                                ) : (
                                    <div className="flex gap-1">
                                        <input
                                            placeholder="새 폴더 이름"
                                            value={newFolderName}
                                            onChange={e => setNewFolderName(e.target.value)}
                                            className="flex-1 text-xs p-1.5 border rounded"
                                            autoFocus
                                        />
                                        <button onClick={handleCreateFolder} className="bg-indigo-600 text-white px-2 py-1 rounded text-xs">OK</button>
                                        <button onClick={() => setIsCreatingFolder(false)} className="bg-gray-200 px-2 py-1 rounded text-xs">취소</button>
                                    </div>
                                )}
                            </div>

                            <div className="flex gap-2 mt-3">
                                <button onClick={() => setTempResult(null)} className="flex-1 py-2 bg-white border border-gray-300 rounded text-xs hover:bg-gray-50">취소</button>
                                <button onClick={handleSave} className="flex-[2] py-2 bg-indigo-600 text-white rounded text-xs font-bold hover:bg-indigo-700 shadow">💾 라이브러리 저장</button>
                            </div>
                        </div>
                    )}

                    {errorV && <div className="mt-2 text-xs text-red-600">{errorV}</div>}

                </section>
            </div>
        </div>
    );
};
