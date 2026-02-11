import React from "react";
import type { AppController } from "../../hooks/useAppController";

interface SamplesPanelProps {
    controller: AppController;
}

export const SamplesPanel: React.FC<SamplesPanelProps> = ({ controller }) => {
    // These would typically come from a manifest or props
    const samples = [
        { id: 'sample1', name: 'Hero Banner Layout', url: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=800&q=80', aspect: '4:3' },
        { id: 'sample2', name: 'Feature Highlight 3-Grid', url: 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=800&q=80', aspect: '16:9' },
        { id: 'sample3', name: 'Product Detail Macro', url: 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=800&q=80', aspect: '1:1' },
        { id: 'sample4', name: 'Lifestyle Usage Shot', url: 'https://images.unsplash.com/photo-1491553895911-0055eca6402d?w=800&q=80', aspect: '4:3' },
        { id: 'sample5', name: 'Specs & Dimensions Table', url: 'https://images.unsplash.com/photo-1560343090-f0409e92791a?w=800&q=80', aspect: '3:1' },
        { id: 'sample6', name: 'Color Variants Row', url: 'https://images.unsplash.com/photo-1581235720704-06d3acfcba80?w=800&q=80', aspect: '16:9' },
    ];

    const handleDragStart = (e: React.DragEvent, sample: typeof samples[0]) => {
        // We wrap it in a file-like object so the canvas Drop handler works
        const node = {
            id: sample.id,
            name: sample.name,
            type: "image",
            url: sample.url
        };
        e.dataTransfer.setData("application/json", JSON.stringify(node));
        e.dataTransfer.effectAllowed = "copy";
    };

    return (
        <div className="h-full flex flex-col font-sans" style={{ background: '#000', color: '#fff' }}>
            <div className="p-6 border-b" style={{ borderColor: 'rgba(255,255,255,0.05)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <i className="fa-solid fa-magnifying-glass" style={{ color: 'var(--accent-lime)', fontSize: 18 }}></i>
                    <h2 style={{ fontSize: 12, fontWeight: 800, letterSpacing: 1.5, color: '#fff' }}>SAMPLE TEMPLATES</h2>
                </div>
                <p style={{ fontSize: 10, color: '#666', marginTop: 8 }}>Drag samples to canvas to use as reference or assets.</p>
            </div>

            <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
                <div className="grid grid-cols-1 gap-4">
                    {samples.map((s) => (
                        <div
                            key={s.id}
                            className="group relative rounded-xl overflow-hidden border border-white/5 bg-white/5 hover:border-[var(--accent-lime)]/30 transition-all cursor-grab active:cursor-grabbing"
                            draggable
                            onDragStart={(e) => handleDragStart(e, s)}
                        >
                            <div className="p-3 pb-1 flex justify-between items-center bg-black/40 backdrop-blur-md">
                                <span style={{ fontSize: 9, fontWeight: 700, opacity: 0.6, letterSpacing: 1 }}>{s.aspect.toUpperCase()}</span>
                                <i className="fa-solid fa-grip-lines text-white/20"></i>
                            </div>

                            <div style={{
                                position: 'relative',
                                width: '100%',
                                paddingBottom: s.aspect === '3:1' ? '33%' : (s.aspect === '16:9' ? '56.25%' : (s.aspect === '4:3' ? '75%' : '100%')),
                                overflow: 'hidden'
                            }}>
                                <img
                                    src={s.url}
                                    alt={s.name}
                                    style={{
                                        position: 'absolute',
                                        inset: 0,
                                        width: '100%',
                                        height: '100%',
                                        objectFit: 'cover',
                                        transition: '0.4s'
                                    }}
                                    className="group-hover:scale-110"
                                />
                            </div>

                            <div className="p-3 bg-black/60 backdrop-blur-sm">
                                <div style={{ fontSize: 11, fontWeight: 600, color: '#eee' }}>{s.name}</div>
                            </div>

                            {/* Hover Overlay */}
                            <div className="absolute inset-0 bg-[var(--accent-lime)]/10 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none flex items-center justify-center">
                                <div className="bg-black/80 rounded-full px-4 py-2 border border-[var(--accent-lime)]/30 text-[10px] font-bold text-[var(--accent-lime)] shadow-2xl scale-90 group-hover:scale-100 transition-transform">
                                    DRAG TO CANVAS
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            <div className="p-6 border-t" style={{ borderColor: 'rgba(255,255,255,0.05)', background: 'rgba(255,255,255,0.02)' }}>
                <p style={{ fontSize: 9, color: '#444', textAlign: 'center' }}>Samples are for reference and internal prototype use only.</p>
            </div>
        </div>
    );
};
