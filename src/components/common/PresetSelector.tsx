import React from 'react';
import { GenPreset } from '../../types';

interface PresetSelectorProps {
    selected: GenPreset;
    onSelect: (preset: GenPreset) => void;
    disabled?: boolean;
}

const PresetSelector: React.FC<PresetSelectorProps> = ({ selected, onSelect, disabled }) => {
    const presets: { id: GenPreset; label: string; desc: string }[] = [
        { id: 'FULL_PAGE', label: 'FULL PAGE (AI Auto)', desc: 'AI가 최적의 길이를 판단하여 생성 (3~5p)' },
        { id: 'PRODUCT_CUT', label: 'PRODUCT CUT', desc: '제품 위주 / 클린 배경' },
        { id: 'MODEL_CUT', label: 'MODEL CUT', desc: 'AI 모델 착용컷 생성' },
        { id: 'HERO_CUT', label: 'HERO CUT', desc: '임팩트 있는 연출컷 1장' },
    ];

    return (
        <div className="grid grid-cols-1 gap-2">
            {presets.map((p) => (
                <button
                    key={p.id}
                    onClick={() => onSelect(p.id)}
                    disabled={disabled}
                    className={`flex items-start text-left p-3 rounded-xl border transition-all
            ${selected === p.id
                            ? 'border-blue-500 bg-blue-50/50 ring-1 ring-blue-500'
                            : 'border-gray-200 hover:border-gray-300 bg-white'}
            ${disabled ? 'opacity-50 cursor-not-allowed' : ''}
          `}
                >
                    <div className={`w-4 h-4 rounded-full border mt-0.5 flex items-center justify-center
            ${selected === p.id ? 'border-blue-500' : 'border-gray-300'}
          `}>
                        {selected === p.id && <div className="w-2 h-2 rounded-full bg-blue-500" />}
                    </div>
                    <div className="ml-3">
                        <span className={`block text-xs font-bold ${selected === p.id ? 'text-blue-700' : 'text-gray-700'}`}>
                            {p.label}
                        </span>
                        <span className="block text-[10px] text-gray-400 mt-0.5">
                            {p.desc}
                        </span>
                    </div>
                </button>
            ))}
        </div>
    );
};

export default PresetSelector;
