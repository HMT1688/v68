import React from "react";

interface VerificationModalProps {
    isOpen: boolean;
    onClose: () => void;
    imageUrl: string;
    onConfirm: () => void;
}

const VerificationModal: React.FC<VerificationModalProps> = ({
    isOpen,
    onClose,
    imageUrl,
    onConfirm,
}) => {
    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
            <div className="bg-[#1f2937] border border-gray-700 rounded-2xl max-w-2xl w-full flex flex-col shadow-2xl overflow-hidden">
                {/* Header */}
                <div className="px-6 py-4 border-b border-gray-700 flex justify-between items-center bg-[#111827]">
                    <h3 className="text-lg font-bold text-white flex items-center gap-2">
                        <span className="text-blue-400">✨</span> 무결성 검증 (Verification)
                    </h3>
                    <button onClick={onClose} className="text-gray-400 hover:text-white transition-colors">
                        ✕
                    </button>
                </div>

                {/* Content */}
                <div className="p-6 flex flex-col items-center gap-6">
                    <div className="text-center space-y-2">
                        <p className="text-gray-300 text-sm">
                            Factory가 생성한 <b>"완벽한 제품 원본(Clean Asset)"</b>입니다.<br />
                            텍스트 제거, 누끼, 오염 제거 상태를 확인해주세요.
                        </p>
                    </div>

                    {/* Image Preview Area */}
                    <div className="relative w-full aspect-square max-h-[400px] bg-[url('https://fal.media/files/k/ko/kontext/transparent-grid.png')] bg-repeat rounded-lg overflow-hidden border border-gray-600 shadow-inner group">
                        {imageUrl ? (
                            <img
                                src={imageUrl}
                                alt="Verification Candidate"
                                className="w-full h-full object-contain"
                            />
                        ) : (
                            <div className="w-full h-full flex items-center justify-center text-gray-500">
                                이미지 없음
                            </div>
                        )}

                        {/* Hover Overlay Hint */}
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center pointer-events-none">
                            <span className="text-white font-medium px-4 py-2 bg-black/60 rounded-full backdrop-blur-md">
                                🔍 꼼꼼히 확인해주세요
                            </span>
                        </div>
                    </div>

                    <div className="text-xs text-gray-500 flex items-center gap-2 bg-[#111827] px-4 py-2 rounded-full border border-gray-800">
                        <span>💡 이 이미지가 모든 생성의 <b>기준(Anchor)</b>이 됩니다.</span>
                    </div>
                </div>

                {/* Footer Actions */}
                <div className="p-4 border-t border-gray-700 bg-[#111827] flex justify-end gap-3">
                    <button
                        onClick={onClose}
                        className="px-5 py-2.5 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition-all text-sm font-medium"
                    >
                        다시 생성 (Reject)
                    </button>
                    <button
                        onClick={onConfirm}
                        className="px-6 py-2.5 rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold shadow-lg shadow-blue-500/20 text-sm flex items-center gap-2 transition-all transform hover:scale-[1.02]"
                    >
                        <span>승인 및 진행</span>
                        <span>→</span>
                    </button>
                </div>
            </div>
        </div>
    );
};

export default VerificationModal;
