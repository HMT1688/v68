import React from "react";

export const FashionTheme = () => (
    <style>{`
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600&family=Playfair+Display:ital,wght@0,600;1,600&family=JetBrains+Mono:wght@400;500&display=swap');
    @import url('https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css');

    :root {
      --bg-body: #050505;
      --panel-bg: rgba(20, 20, 20, 0.6);
      --glass-border: rgba(255, 255, 255, 0.08);
      --accent-lime: #D4FF00;
      --accent-dim: rgba(212, 255, 0, 0.1);
      --text-main: #ffffff;
      --text-sub: #888888;
      
      --radius-xl: 24px;
      --radius-md: 12px;
      
      --font-sans: 'Inter', sans-serif;
      --font-serif: 'Playfair Display', serif;
      --font-mono: 'JetBrains Mono', monospace;
    }

    body {
      margin: 0;
      background-color: var(--bg-body);
      background-image: radial-gradient(circle at 50% 50%, #1a1a1a 0%, #000 100%);
      color: var(--text-main);
      font-family: var(--font-sans);
      overflow: hidden;
    }

    * { box-sizing: border-box; }

    ::-webkit-scrollbar { width: 6px; height: 6px; }
    ::-webkit-scrollbar-track { background: transparent; }
    ::-webkit-scrollbar-thumb { background: #333; border-radius: 3px; }
    ::-webkit-scrollbar-thumb:hover { background: #555; }

    /* UTILITIES */
    .glass-panel {
        background: var(--panel-bg);
        backdrop-filter: blur(40px);
        -webkit-backdrop-filter: blur(40px);
        border: 1px solid var(--glass-border);
        border-radius: var(--radius-xl);
        display: flex;
        flex-direction: column;
        overflow: hidden;
        box-shadow: 0 20px 50px rgba(0, 0, 0, 0.5);
        transition: 0.3s;
    }

    .glass-panel.active-glow {
        border: 2px solid var(--accent-lime);
        box-shadow: 0 0 30px rgba(212, 255, 0, 0.15), inset 0 0 20px rgba(212, 255, 0, 0.05);
    }
    
    /* Layout Containers (Legacy Support) */
    .panel-container, .panel-right-container {
        background: transparent; /* Now handled by glass-panel */
        height: 100%;
        display: flex;
        flex-direction: column;
    }

    /* RAIL */
    .icon-rail {
        align-items: center;
        padding: 30px 0;
        gap: 24px;
        z-index: 100;
        width: 80px;
    }

    .rail-btn {
        width: 44px;
        height: 44px;
        border-radius: 12px;
        border: 1px solid transparent;
        background: transparent;
        color: #666;
        font-size: 18px;
        cursor: pointer;
        transition: 0.2s;
        display: flex;
        align-items: center;
        justify-content: center;
    }

    .rail-btn:hover {
        color: #fff;
        background: rgba(255, 255, 255, 0.1);
    }

    .rail-btn.active {
        color: #000;
        background: var(--accent-lime);
        box-shadow: 0 0 15px rgba(212, 255, 0, 0.5);
        transform: scale(1.1);
    }

    /* MODE BAR */
    .mode-bar {
        /* Default floating behavior (Legacy) */
        position: absolute;
        top: 24px;
        left: 50%;
        transform: translateX(-50%);
        display: flex;
        gap: 4px;
        padding: 4px;
        background: rgba(30, 30, 30, 0.8);
        backdrop-filter: blur(20px);
        border: 1px solid rgba(255, 255, 255, 0.1);
        border-radius: 100px;
        z-index: 1000;
        transition: 0.3s;
    }

    /* Embedded Mode Bar (New) */
    .app-toolbar .mode-bar {
        position: static;
        transform: none;
        background: rgba(255, 255, 255, 0.03);
        border: 1px solid rgba(255, 255, 255, 0.05);
    }
    
    .app-toolbar {
        height: 64px;
        display: flex;
        align-items: center;
        padding: 0 24px;
        gap: 16px;
        border-bottom: 1px solid rgba(255,255,255,0.05);
        background: linear-gradient(180deg, rgba(20,20,20,0.8) 0%, rgba(20,20,20,0) 100%);
        z-index: 50;
    }

    .mode-btn {
        padding: 8px 24px;
        border-radius: 20px;
        font-size: 11px;
        font-weight: 600;
        color: #888;
        cursor: pointer;
        transition: 0.3s;
        display: flex;
        align-items: center;
        gap: 8px;
    }

    .mode-btn:hover {
        color: white;
        background: rgba(255, 255, 255, 0.05);
    }

    .mode-btn.active {
        background: var(--text-main);
        color: #000;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
    }

    /* COMPONENTS */
    .btn-fashion-primary {
      width: 100%;
      border: none;
      background: white;
      color: black;
      padding: 12px;
      border-radius: 6px;
      font-weight: 700;
      font-size: 13px;
      cursor: pointer;
      display: flex;
      justify-content: center;
      align-items: center;
      gap: 8px;
      transition: all 0.2s;
    }
    .btn-fashion-primary:hover {
        background: var(--accent-lime);
        box-shadow: 0 0 15px var(--accent-dim);
    }

    .fashion-input {
      width: 100%;
      background: rgba(255,255,255,0.03);
      border: 1px solid rgba(255,255,255,0.1);
      border-radius: 6px;
      padding: 8px 10px;
      font-family: var(--font-sans);
      font-size: 13px;
      color: white;
      transition: 0.2s;
    }
    .fashion-input:focus {
      outline: none;
      border-color: var(--accent-lime);
      background: rgba(255,255,255,0.05);
    }
    
    /* ANIMATIONS */
    @keyframes float {
        0% { transform: translateY(0px); }
        50% { transform: translateY(-10px); }
        100% { transform: translateY(0px); }
    }
  `}</style>
);
