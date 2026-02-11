import React, { useEffect, useState } from 'react';

interface StatusIslandProps {
    status: string; // "idle", "sensing", "generating", "error", etc.
    isProcessing: boolean;
}

export const StatusIsland: React.FC<StatusIslandProps> = ({ status, isProcessing }) => {
    const [displayMsg, setDisplayMsg] = useState('V68 Ready');
    const [active, setActive] = useState(false);

    useEffect(() => {
        if (isProcessing) {
            setActive(true);
            // Map status codes to Korean friendly messages
            if (status.includes('Sensing')) setDisplayMsg('제품 분석 중... (Sensing)');
            else if (status.includes('Thinking')) setDisplayMsg('기획 생성 중... (Brain)');
            else if (status.includes('Factory')) setDisplayMsg('이미지 생성 중... (Factory)');
            else if (status.includes('Export')) setDisplayMsg('다운로드 준비 중...');
            else setDisplayMsg('처리 중...');
        } else {
            setDisplayMsg('V68 Ready');
            const timer = setTimeout(() => setActive(false), 2000); // Linger for a moment
            return () => clearTimeout(timer);
        }
    }, [status, isProcessing]);

    return (
        <div style={{
            position: 'absolute',
            bottom: '20px',
            display: 'flex',
            justifyContent: 'center',
            pointerEvents: 'none',
            zIndex: 9999
        }}>
            <div style={{
                background: '#000',
                border: active ? '1px solid rgba(212, 255, 0, 0.4)' : '1px solid #333',
                borderRadius: '40px',
                height: '48px',
                minWidth: active ? '380px' : '200px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '0 20px',
                boxShadow: active
                    ? '0 20px 50px rgba(0,0,0,0.8), 0 0 30px rgba(212, 255, 0, 0.2)'
                    : '0 10px 30px rgba(0,0,0,0.5)',
                transition: 'all 0.5s cubic-bezier(0.16, 1, 0.3, 1)',
                gap: '12px'
            }}>
                {active && (
                    <div style={{
                        width: '16px',
                        height: '16px',
                        borderRadius: '50%',
                        border: '2px solid #333',
                        borderTopColor: '#D4FF00',
                        animation: 'spin 1s linear infinite'
                    }} />
                )}
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'center' }}>
                    {displayMsg.split('|').map((line, idx) => (
                        <span key={idx} style={{
                            color: idx === 0 ? 'white' : '#888',
                            fontSize: idx === 0 ? '13px' : '11px',
                            fontWeight: idx === 0 ? 600 : 400,
                            fontFamily: "'Inter', sans-serif"
                        }}>
                            {line.trim()}
                        </span>
                    ))}
                </div>
                <style>{`
          @keyframes spin { to { transform: rotate(360deg); } }
        `}</style>
            </div>
        </div>
    );
};
