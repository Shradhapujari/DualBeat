"use client";

// Composite case demo: EHR summary + ECG + echo (matched external modalities,
// clearly donor-labeled) + CT linkage + quality. Never presents a matched modality
// as the eICU patient's own.
import { useEffect, useState } from "react";
import { careguardCasesApi, type CaseDemo } from "@/lib/careguardCasesApi";
import ImagingLinkageBadge from "@/components/careguard/imaging/ImagingLinkageBadge";
import type { CtImaging } from "@/types/careguardImaging";

function Donor({ text }: { text?: string | null }) {
  if (!text) return null;
  return (
    <p style={{ margin: "4px 0 0", fontSize: 12, color: "#92400e", background: "#fef3c7",
      borderRadius: 6, padding: "4px 8px" }}>⚠ {text}</p>
  );
}

export function CaseDetail({ caseId }: { caseId: string }) {
  const [demo, setDemo] = useState<CaseDemo | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setDemo(null);
    setErr(null);
    careguardCasesApi.demo(caseId).then(setDemo).catch((e) => setErr(String(e)));
  }, [caseId]);

  if (err) return <p style={{ color: "#991b1b" }}>Failed to load {caseId}: {err}</p>;
  if (!demo) return <p>Loading {caseId}…</p>;

  const s = demo.summary as Record<string, any>;
  const demoAsset = (name: string) =>
    demo.assets[name] ? careguardCasesApi.assetUrl(demo.assets[name]) : null;

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <h2 style={{ margin: 0 }}>{demo.case_id}</h2>
        {demo.ct_imaging && (
          <ImagingLinkageBadge ctImaging={demo.ct_imaging as CtImaging} />
        )}
        <span style={{ fontSize: 13, color: "#555" }}>
          {String(s?.demographics?.age_band ?? "")} · {String(s?.demographics?.gender ?? "")} ·{" "}
          {String(s?.demographics?.icu_type ?? "")}
        </span>
      </div>

      <p style={{ fontSize: 12, background: "#fef3c7", borderLeft: "4px solid #f59e0b",
        borderRadius: 6, padding: "8px 12px", color: "#78350f" }}>
        {demo.composite_notice}
      </p>

      <section style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
        <div style={{ border: "1px solid #e5e7eb", borderRadius: 10, padding: 12 }}>
          <h4 style={{ margin: "0 0 6px" }}>Cardiovascular context</h4>
          <p style={{ margin: 0, fontSize: 13 }}>
            {(s?.cardiovascular_context ?? []).join(", ") || "n/a"}
          </p>
          <h4 style={{ margin: "10px 0 6px" }}>Non-cardiac organ systems</h4>
          <p style={{ margin: 0, fontSize: 13 }}>
            {(s?.noncardiac_organ_systems ?? []).join(", ")}
          </p>
          <h4 style={{ margin: "10px 0 6px" }}>Completeness</h4>
          <p style={{ margin: 0, fontSize: 13 }}>
            {demo.quality.overall_completeness_score ?? "—"}
          </p>
        </div>

        <div style={{ border: "1px solid #e5e7eb", borderRadius: 10, padding: 12 }}>
          <h4 style={{ margin: "0 0 6px" }}>ECG — matched external modality (PTB-XL)</h4>
          {demoAsset("ecg.png") ? (
            <img src={demoAsset("ecg.png")!} alt="ECG" style={{ maxWidth: "100%", maxHeight: 220 }} />
          ) : (
            <p style={{ fontSize: 13 }}>No ECG.</p>
          )}
          <Donor text={demo.modalities.ecg.warning} />
        </div>
      </section>

      <section style={{ border: "1px solid #e5e7eb", borderRadius: 10, padding: 12 }}>
        <h4 style={{ margin: "0 0 6px" }}>
          Echocardiogram — matched external modality (EchoNet-Dynamic)
        </h4>
        <div style={{ display: "flex", gap: 16, alignItems: "flex-start", flexWrap: "wrap" }}>
          {demoAsset("echo.gif") ? (
            <img src={demoAsset("echo.gif")!} alt="Echocardiogram"
              style={{ width: 224, imageRendering: "pixelated", borderRadius: 6, background: "#000" }} />
          ) : (
            <p style={{ fontSize: 13 }}>No echo.</p>
          )}
          <div style={{ fontSize: 13 }}>
            <p style={{ margin: "0 0 4px" }}>
              <strong>Donor EF:</strong> {demo.modalities.echo.donor_ejection_fraction_pct ?? "—"}%
            </p>
            <p style={{ margin: 0, color: "#92400e" }}>
              {demo.modalities.echo.note ?? "Donor value — not the eICU patient's."}
            </p>
            <Donor text={demo.modalities.echo.warning} />
          </div>
        </div>
      </section>

      {demo.quality.warnings.length > 0 && (
        <details style={{ fontSize: 12, color: "#555" }}>
          <summary>Data-quality warnings ({demo.quality.warnings.length})</summary>
          <ul>{demo.quality.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </details>
      )}
    </div>
  );
}

export default CaseDetail;
