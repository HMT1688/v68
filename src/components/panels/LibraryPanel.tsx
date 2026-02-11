import React, { useState } from "react";
import type { AppController } from "../../hooks/useAppController";

interface LibraryPanelProps {
    controller: AppController;
}

type FileNode = {
    id: string;
    name: string;
    type: "folder" | "image" | "psd" | "json";
    children?: FileNode[];
    url?: string; // For images/content
};

export const LibraryPanel: React.FC<LibraryPanelProps> = ({ controller }) => {
    const { pipeline } = controller;
    const project = pipeline.project;

    // Mock Data + Real Data Integration
    // In a real app, this would read from a file system or database.
    // Here we assume "Local Storage" or just valid session data.

    const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set(["root", "current"]));

    const toggleNode = (id: string) => {
        const newSet = new Set(expandedNodes);
        if (newSet.has(id)) {
            newSet.delete(id);
        } else {
            newSet.add(id);
        }
        setExpandedNodes(newSet);
    };

    const handleDragStart = (e: React.DragEvent, node: FileNode) => {
        e.dataTransfer.setData("application/json", JSON.stringify(node));
        e.dataTransfer.effectAllowed = "copy";
    };

    // Construct Tree from Current Project
    const currentProjectNodes: FileNode[] = [];

    if (project.plan) {
        currentProjectNodes.push({
            id: "plan-json",
            name: "implementation_plan.json",
            type: "json",
            url: "", // In real logic this would be the plan object
        });
    }

    // Collect images from plan (Step 4 results are usually applied to layers)
    if (project.plan && project.plan.sections) {
        project.plan.sections.forEach(section => {
            if (section.content && section.content.image) {
                currentProjectNodes.push({
                    id: `img-${section.id}`,
                    name: `${section.type}_${section.id}.png`,
                    type: "image",
                    url: section.content.image
                });
            }
        });
    }

    // Add a PSD entry if plan exists (Conceptual)
    if (project.productName) {
        currentProjectNodes.push({
            id: "project-psd",
            name: `${project.productName}.psd`,
            type: "psd"
        });
    }

    const tree: FileNode = {
        id: "root",
        name: "LIBRARY",
        type: "folder",
        children: [
            {
                id: "current",
                name: project.productName || "Untitled Project",
                type: "folder",
                children: currentProjectNodes.length > 0 ? currentProjectNodes : [{ id: "empty", name: "(Empty)", type: "json" }]
            },
            {
                id: "samples",
                name: "Sample Assets",
                type: "folder",
                children: [
                    { id: "s1", name: "fashion_bg_01.png", type: "image", url: "/assets/sample_full_page.png" },
                    { id: "s2", name: "texture_paper.jpg", type: "image", url: "/assets/texture.jpg" }
                ]
            }
        ],
    };

    const renderTree = (node: FileNode, depth: number = 0) => {
        const isExpanded = expandedNodes.has(node.id);
        const paddingLeft = depth * 16 + 16;

        return (
            <div key={node.id}>
                <div
                    className={`file-node ${node.type === 'folder' ? 'folder' : 'file'}`}
                    style={{ paddingLeft, paddingRight: 16, display: 'flex', alignItems: 'center', height: 32, cursor: 'pointer', color: '#fff', fontSize: 13 }}
                    onClick={() => node.type === 'folder' && toggleNode(node.id)}
                    draggable={node.type !== 'folder'}
                    onDragStart={(e) => handleDragStart(e, node)}
                >
                    <span style={{ marginRight: 8, width: 16, textAlign: 'center' }}>
                        {node.type === 'folder' && (isExpanded ? <i className="fa-solid fa-folder-open text-yellow-500"></i> : <i className="fa-solid fa-folder text-yellow-500"></i>)}
                        {node.type === 'image' && <i className="fa-regular fa-image text-blue-400"></i>}
                        {node.type === 'psd' && <i className="fa-solid fa-file-invoice text-blue-600"></i>}
                        {node.type === 'json' && <i className="fa-solid fa-file-code text-green-500"></i>}
                    </span>
                    <span className="truncate">{node.name}</span>
                </div>
                {node.type === 'folder' && isExpanded && node.children && (
                    <div>
                        {node.children.map(child => renderTree(child, depth + 1))}
                    </div>
                )}
            </div>
        );
    };

    return (
        <div className="h-full flex flex-col font-sans" style={{ background: '#000', color: '#fff', borderRight: '1px solid rgba(255,255,255,0.05)' }}>
            <div className="p-6 border-b" style={{ borderColor: 'rgba(255,255,255,0.05)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <i className="fa-solid fa-graduation-cap" style={{ color: 'var(--accent-lime)', fontSize: 18 }}></i>
                    <h2 style={{ fontSize: 12, fontWeight: 800, letterSpacing: 1.5, color: '#fff' }}>LEARNING CENTER</h2>
                </div>
                <p style={{ fontSize: 10, color: '#666', marginTop: 8 }}>Management of learned styles and themes.</p>
            </div>

            <div className="flex-1 overflow-y-auto py-4 custom-scrollbar">
                {renderTree(tree)}
            </div>

            <div className="p-6 border-t" style={{ borderColor: 'rgba(255,255,255,0.05)', background: 'rgba(255,255,255,0.02)' }}>
                <button
                    className="w-full py-3 px-4 rounded-xl flex items-center justify-center gap-2 transition active:scale-95"
                    style={{
                        background: 'rgba(255,255,255,0.05)',
                        border: '1px solid rgba(255,255,255,0.1)',
                        color: '#fff',
                        fontSize: 11,
                        fontWeight: 700
                    }}
                >
                    <i className="fa-solid fa-plus-circle" style={{ color: 'var(--accent-lime)' }}></i>
                    NEW STYLE ANALYSIS
                </button>
            </div>
        </div>
    );
};
