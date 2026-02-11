import React, { useRef } from 'react';

interface UploadButtonProps {
    onFilesSelected: (files: File[]) => void;
    disabled?: boolean;
}

const UploadButton: React.FC<UploadButtonProps> = ({ onFilesSelected, disabled }) => {
    const fileInputRef = useRef<HTMLInputElement>(null);

    const handleClick = () => {
        fileInputRef.current?.click();
    };

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files.length > 0) {
            onFilesSelected(Array.from(e.target.files));
        }
    };

    return (
        <div className="w-full">
            <input
                type="file"
                multiple
                accept="image/*"
                className="hidden"
                ref={fileInputRef}
                onChange={handleFileChange}
                disabled={disabled}
            />
            <button
                onClick={handleClick}
                disabled={disabled}
                className={`w-full border-2 border-dashed rounded-xl p-8 transition-all flex flex-col items-center justify-center gap-3
          ${disabled
                        ? 'border-gray-200 bg-gray-50 text-gray-400 cursor-not-allowed'
                        : 'border-blue-200 bg-blue-50/50 hover:bg-blue-50 hover:border-blue-300 text-blue-600 cursor-pointer group'}
        `}
            >
                <div className={`p-3 rounded-full ${disabled ? 'bg-gray-100' : 'bg-white shadow-sm group-hover:scale-110 transition-transform'}`}>
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                    </svg>
                </div>
                <div className="text-center">
                    <p className="font-medium text-sm">이미지 업로드</p>
                    <p className="text-xs text-gray-400 mt-1">JPG, PNG support</p>
                </div>
            </button>
        </div>
    );
};

export default UploadButton;
