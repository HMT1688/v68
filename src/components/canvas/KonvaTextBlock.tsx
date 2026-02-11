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
}

function fitFontSize(text: string, width: number, height: number, baseSize: number, lineHeight: number) {
    let size = baseSize;
    for (let i = 0; i < 6; i++) {
        const approxLines = Math.ceil(((text || "").length * size * 0.55) / (width || 1));
        const neededH = approxLines * size * (lineHeight || 1.2);
        if (neededH <= height) break;
        size = Math.max(10, Math.floor(size * 0.92));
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
    safeAreaPct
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
        const safeOverflow =
            rect.x < safeMargin - 1 ||
            rect.y < safeMargin - 1 ||
            rect.x + rect.width > stageWidth - safeMargin + 1 ||
            rect.y + rect.height > stageHeight - safeMargin + 1;

        setOverflow(boxOverflow || safeOverflow);
    }, [block.text, block.x, block.y, block.width, block.height, showGuides, stageWidth, stageHeight, safeAreaPct]);

    const finalFontSize = fitFontSize(
        block.text,
        block.width,
        block.height || 1000,
        block.fontSize || 24,
        block.lineHeight || 1.2
    );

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
                height={block.height}
                fontSize={finalFontSize}
                fontFamily={block.fontFamily || "Pretendard"}
                fill={block.color}
                align={block.align}
                wrap={"word"}
                lineHeight={block.lineHeight || 1.2}
                fontStyle={block.fontWeight === 700 ? "bold" : "normal"}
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
