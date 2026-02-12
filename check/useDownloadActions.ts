import { useCallback } from "react";
import { renderSectionToCanvas, downloadDataUri } from "../utils/downloadUtils";
import { buildQaReport } from "../utils/exportQa";
import { generatePsdFromProject } from "../utils/psdUtils";
import { preflightReportToText, runCoupangPreflight } from "../utils/coupangPreflight";
import type { ProjectState, Section } from "../types";

interface DownloadOptions {
  project: ProjectState;
  selectedSectionId: string | null;
}

export const useDownloadActions = ({ project, selectedSectionId }: DownloadOptions) => {
  const EXPORT_WIDTHS: Array<750 | 1000> = [750, 1000];

  const runPreflightGate = useCallback(async (sections: Section[]) => {
    const report = await runCoupangPreflight(sections, 750);
    const reportText = preflightReportToText(report);
    if (!report.passHardGate) {
      alert(`쿠팡 프리플라이트 하드게이트 실패\n\n${reportText}`);
      throw new Error("COUPANG_PREFLIGHT_HARD_FAIL");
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
    await runPreflightGate([section]);
    // Export both 750/1000 (Coupang common widths)
    for (const w of EXPORT_WIDTHS) {
      const canvas = await renderSectionToCanvas(section, w, true, true, true, 5);
      downloadDataUri(canvas.toDataURL("image/png"), `${section.id}_image_${w}.png`);
    }
  }, [project.plan, selectedSectionId, runPreflightGate]);

  const handleDownloadAllImagesOnly = useCallback(async () => {
    if (!project.plan) return;
    const preflightText = await runPreflightGate(project.plan.sections);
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
    await runPreflightGate([section]);
    for (const w of EXPORT_WIDTHS) {
      const canvas = await renderSectionToCanvas(section, w, false, true, true, 5);
      downloadDataUri(canvas.toDataURL("image/png"), `${section.id}_composite_${w}.png`);
    }
  }, [project.plan, selectedSectionId, runPreflightGate]);

  const handleDownloadAllComposite = useCallback(async () => {
    if (!project.plan) return;
    const preflightText = await runPreflightGate(project.plan.sections);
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
      await runPreflightGate(project.plan.sections);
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
  }, [project, runPreflightGate]);

  return {
    handleDownloadPageImageOnly,
    handleDownloadAllImagesOnly,
    handleDownloadPageComposite,
    handleDownloadAllComposite,
    handleDownloadPsd,
  };
};
