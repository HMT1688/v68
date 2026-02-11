import React, { useEffect, useMemo, useRef } from "react";
import { Image as KonvaImage, Transformer } from "react-konva";
import useImage from "use-image";

type FitMode = "fill" | "cover"; // (필요하면 나중에 contain 추가 가능)

type SourceCropSpec = {
    x: number;
    y: number;
    width: number;
    height: number;
};

type ShadowSpec = {
    enabled?: boolean;
    color?: string;
    blur?: number;
    offsetX?: number;
    offsetY?: number;
    opacity?: number;
};

interface UrlImageProps {
    image: any; // Image configuration object (expects url, x, y, width, height)
    isSelected: boolean;
    onSelect: (multi?: boolean) => void;
    onChange: (newAttrs: any) => void;
    draggable: boolean;

    /**
     * How the bitmap should fit into the layer bounds (image.width/height).
     * - fill: stretch to bounds (기존 동작)
     * - cover: keep aspect, fill bounds, crop overflow (배경용)
     */
    fit?: FitMode;

    /** Optional normalized source crop (0..1) */
    sourceCrop?: SourceCropSpec;

    /** Optional drop shadow for the bitmap */
    shadow?: ShadowSpec;
}

export const UrlImage: React.FC<UrlImageProps> = ({
    image,
    isSelected,
    onSelect,
    onChange,
    draggable,
    fit = "fill",
    shadow,
    sourceCrop,
}) => {
    const [img] = useImage(image.url, "anonymous");
    const shapeRef = useRef<any>(null);
    const trRef = useRef<any>(null);

    useEffect(() => {
        if (isSelected && trRef.current && shapeRef.current) {
            trRef.current.nodes([shapeRef.current]);
            trRef.current.getLayer().batchDraw();
        }
    }, [isSelected]);

    // Compute crop rectangle for "cover" mode (center-crop)
    const cropProps = useMemo(() => {
        if (!img) return null;

        const sw = img.width || 0;
        const sh = img.height || 0;
        const dw = Number(image?.width) || 0;
        const dh = Number(image?.height) || 0;

        if (sw <= 0 || sh <= 0 || dw <= 0 || dh <= 0) return null;

        // 1) Explicit sourceCrop (normalized 0..1) has top priority
        if (sourceCrop && typeof sourceCrop.x === "number") {
            const nx = Math.min(1, Math.max(0, sourceCrop.x));
            const ny = Math.min(1, Math.max(0, sourceCrop.y));
            const nw = Math.min(1, Math.max(0.001, sourceCrop.width));
            const nh = Math.min(1, Math.max(0.001, sourceCrop.height));

            const cropX = Math.round(nx * sw);
            const cropY = Math.round(ny * sh);
            const cropW = Math.round(nw * sw);
            const cropH = Math.round(nh * sh);

            return { x: cropX, y: cropY, width: Math.min(sw - cropX, cropW), height: Math.min(sh - cropY, cropH) };
        }

        // 2) Auto "cover" mode crop (center-crop)
        if (fit !== "cover") return null;

        const scale = Math.max(dw / sw, dh / sh);
        const cw = dw / scale;
        const ch = dh / scale;
        const cx = (sw - cw) / 2;
        const cy = (sh - ch) / 2;

        const cropX = Math.max(0, cx);
        const cropY = Math.max(0, cy);
        const cropWidth = Math.min(sw, cw);
        const cropHeight = Math.min(sh, ch);

        return { x: cropX, y: cropY, width: cropWidth, height: cropHeight };
    }, [img, fit, image?.width, image?.height, sourceCrop]);

    return (
        <>
            <KonvaImage
                image={img}
                ref={shapeRef}
                x={image.x}
                y={image.y}
                width={image.width}
                height={image.height}
                draggable={draggable}
                onClick={(e) => onSelect(e.evt.shiftKey)}
                onTap={(e) => onSelect(e.evt.shiftKey)}
                // cover 모드일 때만 crop 적용 (fill은 기존처럼 스트레치)
                crop={cropProps || undefined}
                shadowEnabled={shadow?.enabled ?? false}
                shadowColor={shadow?.color}
                shadowBlur={shadow?.blur}
                shadowOffsetX={shadow?.offsetX}
                shadowOffsetY={shadow?.offsetY}
                shadowOpacity={shadow?.opacity}
                onDragEnd={(e) => {
                    onChange({
                        x: e.target.x(),
                        y: e.target.y(),
                    });
                }}
                onTransformEnd={() => {
                    const node = shapeRef.current;
                    const scaleX = node.scaleX();
                    const scaleY = node.scaleY();

                    // Reset scale to 1 and adjust width/height instead
                    node.scaleX(1);
                    node.scaleY(1);

                    onChange({
                        x: node.x(),
                        y: node.y(),
                        width: Math.max(5, node.width() * scaleX),
                        height: Math.max(5, node.height() * scaleY),
                    });
                }}
            />

            {isSelected && draggable && (
                <Transformer
                    ref={trRef}
                    boundBoxFunc={(oldBox, newBox) => {
                        // Limit minimum size
                        if (newBox.width < 5 || newBox.height < 5) {
                            return oldBox;
                        }
                        return newBox;
                    }}
                />
            )}
        </>
    );
};
