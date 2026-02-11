import React, { useState } from 'react';

interface LoginModalProps {
  isOpen: boolean;
  onLogin: (credential: string) => Promise<boolean>; // Returns true if success
  onClose?: () => void;
  isTesting?: boolean;
}

const LoginModal: React.FC<LoginModalProps> = ({ isOpen, onLogin, onClose }) => {
  const [apiKey, setApiKey] = useState('');
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKey.trim()) {
      setError('API Key를 입력해주세요.');
      return;
    }

    setError('');
    setIsConnecting(true);

    try {
      // 🚀 실제 연결 시도 (useAuthGate의 handleLogin 호출)
      const success = await onLogin(apiKey.trim());
      if (!success) {
        setError('연결 실패: 유효하지 않은 키이거나 네트워크 오류입니다.');
      } else {
        // 성공 시 자동으로 닫힘 (부모 컴포넌트 제어)
      }
    } catch (err) {
      setError('연결 중 오류가 발생했습니다.');
    } finally {
      setIsConnecting(false);
    }
  };

  const handleOpenGoogle = () => {
    window.open('https://aistudio.google.com/app/apikey', '_blank');
  };

  return (
    <div className="fixed inset-0 z-[100000] flex items-center justify-center bg-black/80 backdrop-blur-sm">
      <div className="bg-[#111] border border-[#333] rounded-2xl shadow-2xl w-full max-w-sm p-8 transform transition-all scale-100 relative text-white">

        {/* Close Button */}
        {onClose && !isConnecting && (
          <button
            onClick={onClose}
            className="absolute top-4 right-4 text-gray-400 hover:text-white p-1"
          >
            <i className="fa-solid fa-xmark text-lg"></i>
          </button>
        )}

        {/* Header */}
        <div className="flex flex-col items-center mb-6">
          <div className="w-16 h-16 bg-[#D4FF00] rounded-full flex items-center justify-center mb-4 shadow-[0_0_15px_rgba(212,255,0,0.3)]">
            {isConnecting ? (
              <i className="fa-solid fa-circle-notch fa-spin text-2xl text-black"></i>
            ) : (
              <i className="fa-solid fa-key text-2xl text-black"></i>
            )}
          </div>
          <h2 className="text-xl font-bold text-white">
            {isConnecting ? "Connecting to Gemini..." : "Connect Gemini API"}
          </h2>
          <p className="text-gray-400 text-xs mt-1">
            Google AI Studio 키를 입력하여 연결하세요.
          </p>
        </div>

        {/* API KEY Form */}
        <form onSubmit={handleSubmit} className="space-y-4">

          {!isConnecting && (
            <button
              type="button"
              onClick={handleOpenGoogle}
              className="w-full flex items-center justify-center gap-2 bg-[#222] border border-[#444] hover:bg-[#333] text-gray-300 text-xs font-medium py-2 rounded-lg mb-2 transition-colors"
            >
              <i className="fa-brands fa-google"></i> Get API Key from Google
            </button>
          )}

          <div className="relative">
            <input
              type="password"
              value={apiKey}
              onChange={(e) => { setApiKey(e.target.value); setError(''); }}
              placeholder="Paste Gemini API Key here..."
              disabled={isConnecting}
              className="w-full px-4 py-3 bg-black border border-[#333] rounded-lg focus:border-[#D4FF00] outline-none transition-all font-mono text-sm text-[#D4FF00] placeholder-gray-600 disabled:opacity-50"
            />
          </div>

          {error && (
            <div className="text-[#ff4444] text-xs font-bold flex items-center gap-1 animate-pulse">
              <i className="fa-solid fa-circle-exclamation"></i> {error}
            </div>
          )}

          <button
            type="submit"
            disabled={isConnecting}
            className={`w-full font-bold py-3 px-4 rounded-lg shadow-lg mt-2 flex items-center justify-center gap-2 transition-all
                ${isConnecting
                ? 'bg-[#333] text-gray-500 cursor-not-allowed'
                : 'bg-[#D4FF00] hover:bg-[#b8dd00] text-black'
              }`}
          >
            {isConnecting ? "Verifying..." : "CONNECT"}
          </button>
        </form>

        <p className="text-center text-[10px] text-gray-500 mt-6">
          Key is stored locally in your browser only.
        </p>

      </div>
    </div>
  );
};

export default LoginModal;
