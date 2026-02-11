import React, { useEffect, useRef } from 'react';
import { LogEntry } from '../types';
import { getRateLimiterSnapshot } from '../services/core/rateLimiter';

interface SystemMonitorProps {
  logs: LogEntry[];
}

const SourceIcon = ({ source }: { source: LogEntry['source'] }) => {
  switch (source) {
    case 'VISION':
      return (
        <div className="w-6 h-6 rounded-md bg-green-100 flex items-center justify-center text-green-600">
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
          </svg>
        </div>
      );
    case 'GEMINI':
      return (
        <div className="w-6 h-6 rounded-md bg-blue-100 flex items-center justify-center text-blue-600">
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
          </svg>
        </div>
      );
    case 'IMAGEN':
      return (
        <div className="w-6 h-6 rounded-md bg-pink-100 flex items-center justify-center text-pink-600">
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
          </svg>
        </div>
      );
    case 'SYSTEM':
    default:
      return (
        <div className="w-6 h-6 rounded-md bg-gray-100 flex items-center justify-center text-gray-600">
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
        </div>
      );
  }
};

const SystemMonitor: React.FC<SystemMonitorProps> = ({ logs }) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [quota, setQuota] = React.useState(getRateLimiterSnapshot());

  const latestStage = logs?.[0]?.stage || "IDLE";
  const stagePct = (() => {
    switch (latestStage) {
      case "SENSING": return 25;
      case "PLANNING": return 50;
      case "CREATING": return 90;
      case "COMPLETED": return 100;
      case "ERROR": return 100;
      default: return 0;
    }
  })();

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [logs]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setQuota(getRateLimiterSnapshot());
    }, 1500);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="flex flex-col h-full bg-gray-50 border-t border-gray-200">
      {/* Header looking like Chainlit "Process" header */}
      {/* Header looking like Chainlit "Process" header */}
      <div className="px-4 py-3 bg-white border-b border-gray-200 flex justify-between items-center shadow-sm z-10">
        <div className="flex items-center gap-2">
          <svg className="w-4 h-4 text-gray-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </svg>
          <span className="font-bold text-gray-700 text-xs uppercase tracking-wider">System Logs</span>
          <span className="ml-2 text-[10px] font-mono text-gray-400">{latestStage}</span>
        </div>

        <div className="flex items-center gap-2">
          <div className="w-28 h-1.5 bg-gray-200 rounded-full overflow-hidden">
            <div className="h-full bg-gray-700" style={{ width: `${stagePct}%` }} />
          </div>
          <span className="text-[10px] font-mono text-gray-500">{stagePct}%</span>
        </div>
      </div>
      <div className="px-4 py-2 bg-white border-b border-gray-100 text-[10px] text-gray-500 flex items-center gap-3 flex-wrap">
        <span>G-Pro q:{quota.gemini_pro.queued} a:{quota.gemini_pro.active} d:{quota.gemini_pro.degradedCount}</span>
        <span>G-Flash q:{quota.gemini_flash.queued} a:{quota.gemini_flash.active}</span>
        <span>F-Pro q:{quota.fal_pro.queued} a:{quota.fal_pro.active} d:{quota.fal_pro.degradedCount}</span>
        <span>F-Fast q:{quota.fal_fast.queued} a:{quota.fal_fast.active}</span>
      </div>

      {/* Log Stream Area (Chainlit Style Steps) */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto p-4 space-y-3 bg-gray-50"
      >
        {logs.length === 0 && (
          <div className="h-full flex flex-col items-center justify-center text-gray-400 gap-2">
            <svg className="w-8 h-8 opacity-20" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M13 10V3L4 14h7v7l9-11h-7z" />
            </svg>
            <span className="text-xs">System Idle...</span>
          </div>
        )}

        {logs.map((log, idx) => {
          const isError = log.status === 'ERROR';
          const isSuccess = log.status === 'SUCCESS';

          return (
            <div key={log.id} className="flex gap-3 animate-fadeIn group">
              {/* Timeline Line */}
              <div className="flex flex-col items-center">
                <SourceIcon source={log.source} />
                {idx !== logs.length - 1 && (
                  <div className="w-0.5 flex-1 bg-gray-200 my-1 group-hover:bg-gray-300 transition-colors"></div>
                )}
              </div>

              {/* Content Card */}
              <div className={`flex-1 bg-white rounded-lg border p-3 shadow-sm transition-all hover:shadow-md ${isError ? 'border-red-200 bg-red-50' : 'border-gray-100'}`}>
                <div className="flex justify-between items-start mb-1">
                  <div className="flex items-center gap-2">
                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border
                              ${log.source === 'VISION' ? 'bg-green-50 text-green-700 border-green-100' : ''}
                              ${log.source === 'GEMINI' ? 'bg-blue-50 text-blue-700 border-blue-100' : ''}
                              ${log.source === 'IMAGEN' ? 'bg-pink-50 text-pink-700 border-pink-100' : ''}
                              ${log.source === 'SYSTEM' ? 'bg-gray-100 text-gray-600 border-gray-200' : ''}
                          `}>
                      {log.source}
                    </span>
                    {isSuccess && (
                      <svg className="w-3.5 h-3.5 text-green-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                      </svg>
                    )}
                    {isError && (
                      <svg className="w-3.5 h-3.5 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    )}
                  </div>
                  <span className="text-[10px] text-gray-400 font-mono">{log.ts}</span>
                </div>

                <p className={`text-xs leading-relaxed ${isError ? 'text-red-700 font-medium' : 'text-gray-700'}`}>
                  {log.message}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default SystemMonitor;
