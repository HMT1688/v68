import React from 'react';
import { GenPreset } from '../../types';

interface EmptyStateProps {
    onSelectPreset: (preset: GenPreset) => void;
    currentPreset: GenPreset;
    onDrop?: (source: string | number) => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({ onSelectPreset, currentPreset, onDrop }) => {
    const baseUrl = import.meta.env.BASE_URL || "/";

    const handleDragOver = (e: React.DragEvent) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
    };

    const handleDrop = (e: React.DragEvent) => {
        e.preventDefault();
        try {
            const dataStr = e.dataTransfer.getData("application/json");
            if (!dataStr) return;
            const data = JSON.parse(dataStr);
            if (data.url && onDrop) {
                onDrop(data.url);
            }
        } catch (err) {
            console.error("Drop failed in EmptyState", err);
        }
    };

    return (
        <div
            className="flex-1 flex items-center justify-center h-full p-8"
            onDragOver={handleDragOver}
            onDrop={handleDrop}
        >
            <div className="max-w-4xl w-full text-center space-y-12">
                {/* Hero Section */}
                <div className="space-y-4">
                    <h1 className="text-5xl font-serif text-white tracking-tight" style={{ fontFamily: 'Playfair Display' }}>
                        Create New Project
                    </h1>
                    <p className="text-lg text-gray-400 max-w-2xl mx-auto font-sans">
                        원하는 스타일을 선택하세요.AI가 고전환율 상세페이지를 만들어드립니다.
                    </p>
                </div>

                {/* Style Selection Cards */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    <button
                        onClick={() => onSelectPreset("FULL_PAGE")}
                        className={`group relative bg-[#1A1A1A] rounded-2xl p-6 border text-left transition-all hover:-translate-y-2 hover:shadow-[0_0_30px_rgba(0,0,0,0.5)] ${currentPreset === "FULL_PAGE" ? "border-[#D4FF00] ring-1 ring-[#D4FF00]/50" : "border-gray-800 hover:border-gray-600"
                            }`}
                    >
                        <div className="w-full aspect-[3/4] bg-black/50 rounded-xl mb-4 overflow-hidden relative">
                            <img src={`${baseUrl}assets/sample_full_page.png`} alt="Full Page" className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity" />
                            <div className="absolute inset-0 bg-gradient-to-t from-black/80 to-transparent"></div>
                            <div className="absolute bottom-3 left-3 text-xs font-bold text-white bg-black/50 px-2 py-1 rounded backdrop-blur-md border border-white/10">BEST</div>
                        </div>
                        <h3 className="text-lg font-bold text-white mb-1 font-sans">Full Page Layout</h3>
                        <p className="text-sm text-gray-400">히어로, 특장점, 상세 섹션을 포함한 완성형 상세페이지</p>
                    </button>

                    <button
                        onClick={() => onSelectPreset("PRODUCT_CUT")}
                        className={`group relative bg-[#1A1A1A]rounded-2xl p-6 border text-left transition-all hover: -translate-y-2 hover: shadow-[0_0_30px_rgba(0, 0, 0, 0.5)]${currentPreset === "PRODUCT_CUT" ? "border-[#D4FF00] ring-1 ring-[#D4FF00]/50" : "border-gray-800 hover:border-gray-600"
                            }`}
                    >
                        <div className="w-full aspect-[3/4] bg-black/50 rounded-xl mb-4 overflow-hidden relative">
                            <img src={`${baseUrl}assets/sample_product_cut.jpg`} alt="Product Cut" className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity" />
                            <div className="absolute inset-0 bg-gradient-to-t from-black/80 to-transparent"></div>
                        </div>
                        <h3 className="text-lg font-bold text-white mb-1 font-sans">Product Shot</h3>
                        <p className="text-sm text-gray-400">깔끔한 배경의 프로페셔널 제품 사진</p>
                    </button>

                    <button
                        onClick={() => onSelectPreset("MODEL_CUT")}
                        className={`group relative bg-[#1A1A1A]rounded-2xl p-6 border text-left transition-all hover: -translate-y-2 hover: shadow-[0_0_30px_rgba(0, 0, 0, 0.5)]${currentPreset === "MODEL_CUT" ? "border-[#D4FF00] ring-1 ring-[#D4FF00]/50" : "border-gray-800 hover:border-gray-600"
                            }`}
                    >
                        <div className="w-full aspect-[3/4] bg-black/50 rounded-xl mb-4 overflow-hidden relative">
                            <img src={`${baseUrl}assets/sample_model_cut.jpg`} alt="Model Cut" className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity" />
                            <div className="absolute inset-0 bg-gradient-to-t from-black/80 to-transparent"></div>
                        </div>
                        <h3 className="text-lg font-bold text-white mb-1 font-sans">Model Shot</h3>
                        <p className="text-sm text-gray-400">AI가 생성한 라이프스타일 착용 장면</p>
                    </button>
                </div>

                {/* Action Hint */}
                <div className="pt-8">
                    <div className="inline-block bg-[#D4FF00] text-black px-8 py-3 rounded-full font-bold text-base shadow-[0_0_20px_rgba(212,255,0,0.3)] animate-pulse">
                        Please Start from Left Panel 👈
                    </div>
                </div>
            </div>
        </div>
    );
};
