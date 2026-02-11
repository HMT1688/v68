import React, { useEffect, useState } from 'react';
import { Project } from '../../types';
import { renderSectionToCanvas } from '../../utils/downloadUtils';

interface WysiwygProps {
    project: Project;
    onClose: () => void;
}

export const WysiwygPreview: React.FC<WysiwygProps> = ({ project, onClose }) => {
    const [images, setImages] = useState<string[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const generatePreviews = async () => {
            if (!project.plan) return;
            setLoading(true);
            const urls: string[] = [];

            // Render all sections
            for (const section of project.plan.sections) {
                // Force high quality render
                const canvas = await renderSectionToCanvas(section, 800, false, true);
                urls.push(canvas.toDataURL('image/png'));
            }
            setImages(urls);
            setLoading(false);
        };

        generatePreviews();
    }, [project]);

    return (
        <div style={{
            position: 'fixed',
            top: 0,
            left: 0,
            width: '100vw',
            height: '100vh',
            background: '#000',
            zIndex: 10000,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center'
        }}>
            {/* Header */}
            <div style={{
                width: '100%',
                height: '60px',
                borderBottom: '1px solid #333',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '0 20px',
                background: 'rgba(20,20,20,0.9)',
                backdropFilter: 'blur(10px)'
            }}>
                <div style={{ color: 'white', fontWeight: 'bold' }}>
                    👁️ 미리보기 (WYSIWYG)
                </div>
                <button
                    onClick={onClose}
                    className="btn-fashion-secondary"
                    style={{ borderColor: '#666', color: '#fff' }}
                >
                    ✕ 닫기 (Close)
                </button>
            </div>

            {/* Scroll Area */}
            <div style={{
                flex: 1,
                width: '100%',
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                padding: '40px 0',
                background: '#111'
            }}>
                {loading ? (
                    <div style={{ color: '#888' }}>렌더링 중입니다...</div>
                ) : (
                    <div style={{
                        width: '800px',
                        background: 'white',
                        boxShadow: '0 0 50px rgba(0,0,0,0.5)'
                    }}>
                        {images.map((img, idx) => (
                            <img
                                key={idx}
                                src={img}
                                alt={`Section ${idx}`}
                                style={{ display: 'block', width: '100%' }}
                            />
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
};
