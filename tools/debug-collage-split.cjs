// tools/debug-collage-split.cjs
// Usage:
//   node tools/debug-collage-split.cjs "C:\path\to\image.jpg"
//
// Output:
//   tools/_collage_out/<basename>__q1.jpg ... q4.jpg

const fs = require("node:fs");
const path = require("node:path");

let sharp;
try {
    sharp = require("sharp");
} catch (e) {
    console.error("❌ 'sharp' 모듈이 필요합니다.");
    console.error("   설치: npm i sharp");
    process.exit(1);
}

function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n));
}

async function main() {
    const imgPath = process.argv[2];
    if (!imgPath) {
        console.error('Usage: node tools/debug-collage-split.cjs "<path_to_image>"');
        process.exit(1);
    }

    const abs = path.resolve(imgPath);
    if (!fs.existsSync(abs)) {
        console.error("❌ Not found:", abs);
        process.exit(1);
    }

    const outDir = path.resolve("tools", "_collage_out");
    fs.mkdirSync(outDir, { recursive: true });

    const base = path.basename(abs, path.extname(abs));
    const image = sharp(abs);
    const meta = await image.metadata();

    const w = meta.width || 0;
    const h = meta.height || 0;
    if (!w || !h) {
        console.error("❌ Failed to read image size.");
        process.exit(1);
    }

    // 내부 분할선(십자) 섞이지 않게 margin을 줌 (2%)
    const margin = Math.round(Math.min(w, h) * 0.02);

    // (선택) 패널 하단 텍스트 바를 포함시키고 싶으면 아래 비율을 올리세요 (기본 0.14=14%)
    const textPadRatio = 0.14;

    const midX = Math.floor(w / 2);
    const midY = Math.floor(h / 2);

    // 4분할 기본 박스(가운데 경계는 margin만큼 벌림)
    const boxes = [
        // Q1 (top-left)
        { name: "q1", x1: 0, y1: 0, x2: midX - margin, y2: midY - margin },
        // Q2 (top-right)
        { name: "q2", x1: midX + margin, y1: 0, x2: w, y2: midY - margin },
        // Q3 (bottom-left)
        { name: "q3", x1: 0, y1: midY + margin, x2: midX - margin, y2: h },
        // Q4 (bottom-right)
        { name: "q4", x1: midX + margin, y1: midY + margin, x2: w, y2: h },
    ];

    console.log(`[Split] Image: ${abs}`);
    console.log(`[Split] Size: ${w}x${h}, margin=${margin}px, textPadRatio=${textPadRatio}`);

    const outputs = [];

    for (const b of boxes) {
        const bw = Math.max(1, b.x2 - b.x1);
        const bh = Math.max(1, b.y2 - b.y1);

        // 하단 텍스트 바 포함: 아래로 padding을 늘리되, 다음 패널 침범 방지 위해 clamp
        const pad = Math.round(bh * textPadRatio);
        let y2p = b.y2 + pad;

        // 위쪽 패널은 midY - margin까지만 허용(아래 패널 침범 금지)
        if (b.name === "q1" || b.name === "q2") {
            y2p = clamp(y2p, 1, midY - margin);
        } else {
            // 아래쪽 패널은 이미지 끝까지
            y2p = clamp(y2p, 1, h);
        }

        const bh2 = Math.max(1, y2p - b.y1);

        const outPath = path.join(outDir, `${base}__${b.name}.jpg`);
        await sharp(abs)
            .extract({ left: b.x1, top: b.y1, width: bw, height: bh2 })
            .jpeg({ quality: 92 })
            .toFile(outPath);

        outputs.push(outPath);
        console.log(`✅ ${b.name}: (${b.x1},${b.y1}) ${bw}x${bh2} -> ${outPath}`);
    }

    console.log("\n[DONE] Outputs:");
    for (const p of outputs) console.log(" -", p);
}

main().catch((e) => {
    console.error("❌ Failed:", e?.message || e);
    process.exit(1);
});
