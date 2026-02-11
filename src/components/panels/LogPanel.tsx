import React, { useState } from "react";
import type { LogEntry } from "../../types";
import { getRateLimiterSnapshot } from "../../services/core/rateLimiter";

interface LogPanelProps {
    logs: LogEntry[];
}

export const LogPanel: React.FC<LogPanelProps> = ({ logs }) => {
    const [isFolded, setIsFolded] = useState<Record<string, boolean>>({});
    const [quota, setQuota] = useState(getRateLimiterSnapshot());

    React.useEffect(() => {
        const timer = window.setInterval(() => {
            setQuota(getRateLimiterSnapshot());
        }, 1600);
        return () => window.clearInterval(timer);
    }, []);

    const toggleFold = (id: string) => {
        setIsFolded((prev) => ({ ...prev, [id]: !prev[id] }));
    };

    const getStatusColor = (status: string) => {
        switch (status) {
            case "SUCCESS": return "var(--accent-lime)";
            case "ERROR": return "#ff4444";
            case "WARNING": return "#ffaa00";
            default: return "#888";
        }
    };

    const getSourceIcon = (source: string) => {
        switch (source) {
            case "VISION": return "fa-eye";
            case "GEMINI": return "fa-brain";
            case "FAL": return "fa-bolt";
            case "PIPE": return "fa-bridge";
            default: return "fa-info-circle";
        }
    };

    return (
        <div className="log-panel" style={{ height: "100%", display: "flex", flexDirection: "column" }}>
            <div className="panel-header" style={{ padding: '12px 20px', borderBottom: '1px solid rgba(255,255,255,0.05)', display: 'flex', justifyContent: 'space-between' }}>
                <span>PIPE LOGS</span>
                <span style={{ fontSize: 10, opacity: 0.5 }}>{logs.length} entries</span>
            </div>
            <div style={{ padding: "8px 12px", borderBottom: "1px solid rgba(255,255,255,0.05)", fontSize: 10, opacity: 0.7, display: "flex", gap: 10, flexWrap: "wrap" }}>
                <span>G-Pro q:{quota.gemini_pro.queued}/a:{quota.gemini_pro.active}/d:{quota.gemini_pro.degradedCount}</span>
                <span>FAL-Pro q:{quota.fal_pro.queued}/a:{quota.fal_pro.active}/d:{quota.fal_pro.degradedCount}</span>
            </div>

            <div style={{ flex: 1, overflowY: "auto", padding: "10px" }}>
                {[...logs].reverse().map((log) => (
                    <div
                        key={log.id}
                        className="log-item"
                        style={{
                            marginBottom: 8,
                            borderRadius: 8,
                            background: "rgba(255,255,255,0.02)",
                            border: `1px solid rgba(255,255,255,0.05)`,
                            overflow: "hidden"
                        }}
                    >
                        <div
                            onClick={() => toggleFold(log.id)}
                            style={{
                                padding: "8px 12px",
                                cursor: "pointer",
                                display: "flex",
                                gap: 10,
                                alignItems: "center",
                                background: isFolded[log.id] ? "transparent" : "rgba(255,255,255,0.03)"
                            }}
                        >
                            <i className={`fa-solid ${getSourceIcon(log.source)}`} style={{ fontSize: 12, color: getStatusColor(log.status) }}></i>
                            <span style={{ flex: 1, fontSize: 12, fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                                {log.message}
                            </span>
                            <span style={{ fontSize: 10, opacity: 0.3 }}>{new Date(log.ts).toLocaleTimeString()}</span>
                            <i className={`fa-solid fa-chevron-${isFolded[log.id] ? "down" : "up"}`} style={{ fontSize: 10, opacity: 0.3 }}></i>
                        </div>

                        {!isFolded[log.id] && (
                            <div style={{ padding: "8px 12px", fontSize: 11, color: "#aaa", borderTop: "1px solid rgba(255,255,255,0.05)", background: "rgba(0,0,0,0.2)" }}>
                                <div style={{ display: "flex", gap: 8, marginBottom: 4 }}>
                                    <span style={{ color: getStatusColor(log.status), fontWeight: "bold" }}>{log.status}</span>
                                    <span style={{ opacity: 0.5 }}>|</span>
                                    <span>{log.source}</span>
                                </div>
                                <div style={{ lineHeight: 1.4, wordBreak: "break-all" }}>
                                    {log.message}
                                </div>
                            </div>
                        )}
                    </div>
                ))}
            </div>
        </div>
    );
};
