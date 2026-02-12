import React, { useEffect, useRef, useState } from "react";
import { Text, Transformer, Group, Rect, Label, Tag } from "react-konva";

interface KonvaTextProps {
    block: any; // TextBlock configuration
    isSelected: boolean;
    onSelect: (multi?: boolean) => void;
    onChange: (newAttrs: any) => void;
    draggable: boolean;
    showGuides: boolean;
    stageWidth: number;
    stageHeight: number;
    safeAreaPct: number;
    safeBounds?: { x: number; y: number; width: number; height: number };
    autoFontScale?: boolean;
    overflowGuard?: boolean;
    minFontSize?: number;
    maxLines?: number;
}

function estimateWrappedHeight(
    text: string,
    width: number,
    fontSize: number,
    lineHeight: number,
    fontFamily: string
) {
    if (typeof document === "undefined") return fontSize * (lineHeight || 1.2);
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) return fontSize * (lineHeight || 1.2);

    ctx.font = `${fontSize}px ${fontFamily || "Pretendard"}`;
    const maxWidth = Math.max(1, width || 1);
    const raw = String(text || "");
    const paragraphs = raw.split("\n");
    let lineCount = 0;

    for (const p of paragraphs) {
        if (!p) {
            lineCount += 1;
            continue;
        }
        let line = "";
        for (const ch of p) {
            const next = line + ch;
            if (ctx.measureText(next).width <= maxWidth) {
                line = next;
            } else {
                lineCount += 1;
                line = ch;
            }
        }
        lineCount += 1;
    }

    return lineCount * fontSize * (lineHeight || 1.2);
}

function fitFontSize(
    text: string,
    width: number,
    height: number,
    baseSize: number,
    lineHeight: number,
    fontFamily: string,
    minFontSize: number,
    maxLines?: number
) {
    const minSize = Math.max(10, minFontSize || 10);
    let size = Math.max(minSize, Math.floor(baseSize || 24));
    const boxHeight = Math.max(20, height || 1000);

    for (let i = 0; i < 24; i++) {
        const neededH = estimateWrappedHeight(text, width, size, lineHeight, fontFamily);
        const lineCount = Math.max(1, Math.round(neededH / Math.max(1, size * (lineHeight || 1.2))));
        if (neededH <= boxHeight && (!maxLines || lineCount <= maxLines)) break;
        if (size <= minSize) break;
        size -= 1;
    }
    return size;
}

export const KonvaTextBlock: React.FC<KonvaTextProps> = ({
    block,
    isSelected,
    onSelect,
    onChange,
    draggable,
    showGuides,
    stageWidth,
    stageHeight,
    safeAreaPct,
    safeBounds,
    autoFontScale = true,
    overflowGuard = true,
    minFontSize = 24,
    maxLines
}) => {
    const shapeRef = useRef<any>(null);
    const trRef = useRef<any>(null);
    const [overflow, setOverflow] = useState(false);

    useEffect(() => {
        if (isSelected && trRef.current && shapeRef.current) {
            trRef.current.nodes([shapeRef.current]);
            trRef.current.getLayer().batchDraw();
        }
    }, [isSelected]);

    // [Step 17] Detect Overflow
    useEffect(() => {
        const node = shapeRef.current;
        if (!node || !showGuides) {
            setOverflow(false);
            return;
        }

        // Measure actual text bounding box
        const rect = node.getClientRect({ skipTransform: false });

        // 1) Box Overflow (outside the bounds defined in block)
        const boxOverflow =
            rect.x < block.x - 1 ||
            rect.y < block.y - 1 ||
            rect.x + rect.width > block.x + (block.width || 0) + 1 ||
            (block.height && rect.y + rect.height > block.y + block.height + 1);

        // 2) Safe Area Overflow
        const safeMargin = (stageWidth * safeAreaPct) / 100;
        const safeX = safeBounds?.x ?? safeMargin;
        const safeY = safeBounds?.y ?? safeMargin;
        const safeW = safeBounds?.width ?? (stageWidth - safeMargin * 2);
        const safeH = safeBounds?.height ?? (stageHeight - safeMargin * 2);
        const safeOverflow =
            rect.x < safeX - 1 ||
            rect.y < safeY - 1 ||
            rect.x + rect.width > safeX + safeW + 1 ||
            rect.y + rect.height > safeY + safeH + 1;

        setOverflow(boxOverflow || safeOverflow);
    }, [block.text, block.x, block.y, block.width, block.height, showGuides, stageWidth, stageHeight, safeAreaPct, safeBounds]);

    const finalFontSize = autoFontScale
        ? fitFontSize(
            block.text,
            block.width,
            block.height || 1000,
            block.fontSize || 24,
            block.lineHeight || 1.2,
            block.fontFamily || "Pretendard",
            minFontSize,
            maxLines
        )
        : Math.max(minFontSize, block.fontSize || 24);

    const lineHeight = block.lineHeight || 1.2;
    const cappedHeight = (overflowGuard && maxLines)
        ? Math.max(1, finalFontSize * lineHeight * maxLines)
        : block.height;

    const resolvedWeight = Number(block.fontWeight ?? block.weight ?? 500);
    const resolvedStyle = resolvedWeight >= 700 ? "bold" : "normal";

    return (
        <Group>
            {/* [Step 17] Overflow Warning Border */}
            {showGuides && (
                <Rect
                    x={block.x}
                    y={block.y}
                    width={block.width}
                    height={block.height || (shapeRef.current?.height() || 30)}
                    stroke={overflow ? "#ff3b30" : "#999"}
                    strokeWidth={overflow ? 2 : 1}
                    dash={overflow ? [] : [6, 4]}
                    listening={false}
                />
            )}

            <Text
                ref={shapeRef}
                text={block.text}
                x={block.x}
                y={block.y}
                width={block.width}
                height={cappedHeight}
                fontSize={finalFontSize}
                fontFamily={block.fontFamily || "Pretendard"}
                fill={block.color}
                align={block.align}
                wrap={"word"}
                lineHeight={block.lineHeight || 1.2}
                fontStyle={resolvedStyle}
                draggable={draggable}
                onClick={(e) => onSelect(e.evt.shiftKey)}
                onTap={(e) => onSelect(e.evt.shiftKey)}
                onDragEnd={(e) => {
                    onChange({
                        x: e.target.x(),
                        y: e.target.y(),
                    });
                }}
                onTransformEnd={(e) => {
                    const node = shapeRef.current;
                    const scaleX = node.scaleX();
                    node.scaleX(1);
                    node.scaleY(1);
                    onChange({
                        x: node.x(),
                        y: node.y(),
                        width: Math.max(20, node.width() * scaleX),
                    });
                }}
            />

            {/* [Step 17] Warning Badge */}
            {overflow && showGuides && (
                <Label x={block.x} y={block.y - 25} listening={false}>
                    <Tag fill="#ff3b30" cornerRadius={4} />
                    <Text text="OVERFLOW" fontSize={10} fill="#fff" padding={5} fontStyle="bold" />
                </Label>
            )}

            {isSelected && draggable && (
                <Transformer
                    ref={trRef}
                    enabledAnchors={['middle-left', 'middle-right']}
                    boundBoxFunc={(oldBox, newBox) => {
                        if (newBox.width < 20) return oldBox;
                        return newBox;
                    }}
                />
            )}
        </Group>
    );
};
