import { useCallback } from "react";
import { renderSectionToCanvas, downloadDataUri } from "../utils/downloadUtils";
import { buildQaReport } from "../utils/exportQa";
import { generatePsdFromProject } from "../utils/psdUtils";
import { preflightReportToText, runCoupangPreflightLight } from "../utils/coupangPreflight";
import type { ProjectState, Section } from "../types";

interface DownloadOptions {
  project: ProjectState;
  selectedSectionId: string | null;
}

type PreflightExportMode = "psd" | "composite" | "all";

const WATERMARK_FAIL = "WATERMARK_DETECTED";
const RELAXED_TEXT_FAILS = new Set(["TEXT_CONTAMINATION_CHINESE"]);

export const useDownloadActions = ({ project, selectedSectionId }: DownloadOptions) => {
  const EXPORT_WIDTHS: Array<750 | 1000> = [750, 1000];

  const runPreflightGate = useCallback(async (sections: Section[], exportMode: PreflightExportMode) => {
    // Download must never trigger AI API
    if (
      (typeof process !== "undefined" ? process.env?.NODE_ENV : "development") !== "production"
    ) {
      console.assert(
        typeof (globalThis as any).analyzeGeneratedImageQuality === "undefined",
        "AI QA must not run during download"
      );
    }

    // PSD export: no preflight gate
    if (exportMode === "psd") return "";

    const report = await runCoupangPreflightLight(sections, 750);
    const reportText = preflightReportToText(report);

    const allHardFails = report.items.flatMap((item) => item.hardFails || []);
    const sectionFailRows = report.items.map((item, idx) => ({
      row: idx + 1,
      sectionId: item.sectionId,
      passHardGate: (item.hardFails || []).length === 0,
      hardFails: (item.hardFails || []).join(", "),
      warnings: (item.warnings || []).join(", "),
    }));
    if (allHardFails.length > 0 || report.warningCount > 0) {
      console.groupCollapsed(`[Preflight:${exportMode}] fail/warn summary`);
      console.table(Array.from(new Set(allHardFails)).map((code) => ({ hardFailCode: code })));
      console.table(report.items);
      console.table(sectionFailRows);
      console.groupEnd();
    }
    const hasWatermarkFail = allHardFails.includes(WATERMARK_FAIL);
    const nonBlockingFailsForAll = new Set([
      "CENTER_OCCUPANCY_TOO_HIGH",
      "CENTER_OCCUPANCY_TOO_LOW",
      ...Array.from(RELAXED_TEXT_FAILS),
    ]);
    const hasFatalFailInAllMode = allHardFails.some(
      (code) => code !== WATERMARK_FAIL && !nonBlockingFailsForAll.has(code)
    );

    const shouldBlock =
      exportMode === "composite"
        ? hasWatermarkFail
        : hasWatermarkFail || hasFatalFailInAllMode;

    if (shouldBlock) {
      alert(`쿠팡 프리플라이트 하드게이트 실패 (${exportMode})\n\n${reportText}`);
      throw new Error(`COUPANG_PREFLIGHT_HARD_FAIL_${exportMode.toUpperCase()}`);
    }

    if (report.warningCount > 0) {
      const proceed = window.confirm(`쿠팡 프리플라이트 경고 ${report.warningCount}건\n계속 내보내시겠습니까?`);
      if (!proceed) {
        throw new Error("COUPANG_PREFLIGHT_ABORTED_BY_USER");
      }
    }
    return reportText;
  }, []);

  const handleDownloadPageImageOnly = useCallback(async () => {
    const section = project.plan?.sections.find((s) => s.id === selectedSectionId);
    if (!section) return;
    await runPreflightGate([section], "composite");
    // Export both 750/1000 (Coupang common widths)
    for (const w of EXPORT_WIDTHS) {
      const canvas = await renderSectionToCanvas(section, w, true, true, true, 5);
      downloadDataUri(canvas.toDataURL("image/png"), `${section.id}_image_${w}.png`);
    }
  }, [project.plan, selectedSectionId, runPreflightGate]);

  const handleDownloadAllImagesOnly = useCallback(async () => {
    if (!project.plan) return;
    const preflightText = await runPreflightGate(project.plan.sections, "all");
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();

    // Include QA report for quick final review
    zip.file("QA_REPORT.txt", buildQaReport(project.plan.sections, 5));
    zip.file("COUPANG_PREFLIGHT.txt", preflightText);

    for (const w of EXPORT_WIDTHS) {
      const folder = zip.folder(String(w));
      if (!folder) continue;
      for (let i = 0; i < project.plan.sections.length; i++) {
        const s = project.plan.sections[i];
        const canvas = await renderSectionToCanvas(s, w, true, true, true, 5);
        const base64 = canvas.toDataURL("image/png").split(",")[1];
        folder.file(`${i + 1}_${s.id}_image.png`, base64, { base64: true });
      }
    }

    const content = await zip.generateAsync({ type: "blob" });
    const url = URL.createObjectURL(content);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${project.productName || "project"}_images_750_1000.zip`;
    a.click();
    URL.revokeObjectURL(url);
  }, [project.plan, project.productName, runPreflightGate]);

  const handleDownloadPageComposite = useCallback(async () => {
    const section = project.plan?.sections.find((s) => s.id === selectedSectionId);
    if (!section) return;
    await runPreflightGate([section], "composite");
    for (const w of EXPORT_WIDTHS) {
      const canvas = await renderSectionToCanvas(section, w, false, true, true, 5);
      downloadDataUri(canvas.toDataURL("image/png"), `${section.id}_composite_${w}.png`);
    }
  }, [project.plan, selectedSectionId, runPreflightGate]);

  const handleDownloadAllComposite = useCallback(async () => {
    if (!project.plan) return;
    const preflightText = await runPreflightGate(project.plan.sections, "all");
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();

    // QA report included in the export zip
    zip.file("QA_REPORT.txt", buildQaReport(project.plan.sections, 5));
    zip.file("COUPANG_PREFLIGHT.txt", preflightText);

    for (const w of EXPORT_WIDTHS) {
      const folder = zip.folder(String(w));
      if (!folder) continue;
      for (let i = 0; i < project.plan.sections.length; i++) {
        const s = project.plan.sections[i];
        const canvas = await renderSectionToCanvas(s, w, false, true, true, 5);
        const base64 = canvas.toDataURL("image/png").split(",")[1];
        folder.file(`${i + 1}_${s.id}_composite.png`, base64, { base64: true });
      }
    }

    const content = await zip.generateAsync({ type: "blob" });
    const url = URL.createObjectURL(content);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${project.productName || "project"}_composite_750_1000.zip`;
    a.click();
    URL.revokeObjectURL(url);

    // Also provide the stitched long image if users still want it? 
    // The user said "separately in zip", so I'll stick to zip only for now.
  }, [project.plan, project.productName, runPreflightGate]);

  const handleDownloadPsd = useCallback(async () => {
    if (!project.plan) return;
    try {
      const blob = await generatePsdFromProject(project);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${project.productName || "project"}_expert.psd`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error("PSD Generation failed", e);
      alert("PSD 생성 실패: " + e);
    }
  }, [project]);

  return {
    handleDownloadPageImageOnly,
    handleDownloadAllImagesOnly,
    handleDownloadPageComposite,
    handleDownloadAllComposite,
    handleDownloadPsd,
  };
};
