"use client";

import { useCallback, useState } from "react";
import { careguardApi, CAREGUARD_ENABLED } from "@/lib/careguardApi";
import { CareGuardCopilot } from "@/components/careguard/CareGuardCopilot";
import type {
  AlternativeCandidate,
  CareGuardRun,
  EvidenceCitation,
  MedicationSafety,
  PatientContext,
} from "@/types/careguard";

const DISCLAIMER = "Clinical decision support draft. Clinician and pharmacist review required.";
const STAGES = [
  "encounter_intake", "fhir_context", "multimorbidity_analysis", "guideline_evidence",
  "medication_safety", "candidate_composition", "hearttwin_scenarios", "clinical_critic",
  "clinician_review_ready",
];

type Loaded = {
  context?: PatientContext;
  citations?: EvidenceCitation[];
  medication?: MedicationSafety;
  candidates?: Record<string, unknown>[];
  critic?: Record<string, unknown>;
  simulation?: Record<string, unknown>;
  audit?: Record<string, unknown>[];
};

const SEV_COLOR: Record<string, string> = {
  blocked_for_draft: "#b91c1c", high_concern: "#c2410c", caution: "#a16207",
  informational: "#334155", insufficient_evidence: "#64748b",
};

export function CareGuardConsole() {
  const [caseId, setCaseId] = useState<string>("");
  const [run, setRun] = useState<CareGuardRun | null>(null);
  const [loaded, setLoaded] = useState<Loaded>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>("");
  const [question, setQuestion] = useState("HFrEF review with CKD stage 3b — check contraindications and missing labs");
  const [decision, setDecision] = useState<string>("");
  const [docReport, setDocReport] = useState("");
  const [progress, setProgress] = useState("");
  const [careEval, setCareEval] = useState<Record<string, unknown> | null>(null);
  const [evalBusy, setEvalBusy] = useState(false);

  const runCareEval = useCallback(async () => {
    if (!caseId) return;
    setEvalBusy(true);
    try {
      const res = await careguardApi.careEvaluation(caseId, docReport, progress);
      setCareEval(res.care_evaluation);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setEvalBusy(false);
    }
  }, [caseId, docReport, progress]);

  const refresh = useCallback(async (cid: string) => {
    const [ctx, ev, med, cand, crit, sim, aud] = await Promise.allSettled([
      careguardApi.context(cid), careguardApi.evidence(cid), careguardApi.medicationSafety(cid),
      careguardApi.candidates(cid), careguardApi.critic(cid), careguardApi.simulation(cid),
      careguardApi.audit(cid),
    ]);
    setLoaded({
      context: ctx.status === "fulfilled" ? ctx.value.patient_context : undefined,
      citations: ev.status === "fulfilled" ? ev.value.citations : undefined,
      medication: med.status === "fulfilled" ? med.value.medication_safety : undefined,
      candidates: cand.status === "fulfilled" ? cand.value.candidates : undefined,
      critic: crit.status === "fulfilled" ? crit.value.critic : undefined,
      simulation: sim.status === "fulfilled" ? sim.value.simulation : undefined,
      audit: aud.status === "fulfilled" ? aud.value.audit : undefined,
    });
  }, []);

  const runAll = useCallback(async () => {
    setBusy(true); setError(""); setLoaded({}); setRun(null); setCaseId(""); setDecision("");
    try {
      const imp = await careguardApi.importFixture("cardiorenal-bundle", question);
      setCaseId(imp.case_id);
      const created = await careguardApi.createRun(imp.case_id);
      let r = created.run;
      setRun(r);
      for (let i = 0; i < 12; i++) {
        const out = await careguardApi.advance(r.run_id);
        r = out.run; setRun({ ...r });
        if (out.terminal) break;
      }
      await refresh(imp.case_id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [question, refresh]);

  const sendDecision = useCallback(async (d: string) => {
    if (!caseId) return;
    const reason = d === "override" ? "clinician override — accepts documented risk" : "";
    await careguardApi.feedback(caseId, d, reason);
    setDecision(d);
    await refresh(caseId);
  }, [caseId, refresh]);

  if (!CAREGUARD_ENABLED) {
    return (
      <main style={wrap}>
        <h1 style={{ fontSize: 20, fontWeight: 700 }}>DualBeat CareGuard</h1>
        <p style={{ color: "#64748b" }}>
          CareGuard is disabled. Set <code>NEXT_PUBLIC_CAREGUARD_ENABLED=true</code> (and{" "}
          <code>CAREGUARD_ENABLED=true</code> on the API) to enable this module.
        </p>
      </main>
    );
  }

  const med = loaded.medication;
  const critic = loaded.critic as { safe_to_display?: boolean; blocked_reasons?: string[]; scorecard?: Record<string, number> } | undefined;

  return (
    <main style={wrap}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>DualBeat CareGuard</h1>
          <p style={{ color: "#64748b", margin: "2px 0 0", fontSize: 13 }}>
            Multimorbidity medication-safety & evidence review — task workflow
          </p>
        </div>
        <span style={banner}>{DISCLAIMER}</span>
      </header>

      <section style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <input value={question} onChange={(e) => setQuestion(e.target.value)} style={input} aria-label="Clinical question" />
        <button onClick={runAll} disabled={busy} style={primaryBtn}>
          {busy ? "Running…" : "Import Abridge FHIR bundle & run review"}
        </button>
      </section>
      {error && <div style={{ color: "#b91c1c", fontSize: 13 }}>Error: {error}</div>}

      {run && (
        <section style={card}>
          <h2 style={h2}>Pipeline · {run.status}</h2>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {STAGES.map((s) => {
              const done = run.completed_stages.includes(s);
              const sr = run.stage_results.find((x) => x.stage_id === s);
              return (
                <span key={s} title={sr?.warnings.join("; ")} style={{
                  ...pill,
                  background: done ? (sr?.status === "blocked" ? "#fee2e2" : "#dcfce7") : "#f1f5f9",
                  color: done ? (sr?.status === "blocked" ? "#991b1b" : "#166534") : "#94a3b8",
                }}>
                  {s.replace(/_/g, " ")}{sr ? ` · ${sr.status}` : ""}
                </span>
              );
            })}
          </div>
        </section>
      )}

      {loaded.context && (
        <section style={card}>
          <h2 style={h2}>Reconciled patient context</h2>
          <p style={sub}>Every fact links to its FHIR JSON pointer. Provenance coverage {Math.round((loaded.context.provenance_coverage ?? 0) * 100)}%.</p>
          <FactList title="Active cardiac problem" facts={loaded.context.active_cardiac_problem} />
          <FactList title="Comorbidities" facts={loaded.context.active_non_cardiac_conditions} />
          <FactList title="Medications" facts={loaded.context.medications} />
          <FactList title="Allergies" facts={loaded.context.allergies} />
          {loaded.context.missing_critical_evidence.length > 0 && (
            <div style={warnBox}>
              <strong>Missing critical evidence</strong>
              <ul style={ul}>{loaded.context.missing_critical_evidence.map((m, i) => <li key={i}>{m}</li>)}</ul>
            </div>
          )}
        </section>
      )}

      {loaded.citations && loaded.citations.length > 0 && (
        <section style={card}>
          <h2 style={h2}>Guideline evidence</h2>
          {loaded.citations.map((c) => (
            <div key={c.source_id} style={evBox}>
              <div style={{ fontWeight: 700 }}>
                {c.organization} {c.version} · {c.section}
                {c.recommendation_class && <span style={tag}>Class {c.recommendation_class}/{c.evidence_level}</span>}
                {c.synthetic_excerpt && <span style={{ ...tag, background: "#fef9c3", color: "#854d0e" }}>demo excerpt</span>}
              </div>
              <p style={{ fontSize: 13, margin: "4px 0", color: "#334155" }}>{c.passage}</p>
              <div style={{ fontSize: 11, color: "#94a3b8" }}>sha256 {c.sha256?.slice(0, 16)}… · {c.canonical_source}</div>
            </div>
          ))}
        </section>
      )}

      {med && (
        <section style={card}>
          <h2 style={h2}>Medication safety · <span style={{ color: SEV_COLOR[med.overall_status] ?? "#334155" }}>{med.overall_status.replace(/_/g, " ")}</span></h2>
          <p style={sub}>Reconciliation score {Math.round((med.medication_reconciliation_score ?? 0) * 100)}%. {med.reconciled_active_medications.map((m) => m.original_text).join(", ")}</p>

          {med.report_mentions_requiring_confirmation.length > 0 && (
            <div style={warnBox}>
              <strong>Report-mentioned conditions — clinician confirmation required</strong>
              <ul style={ul}>
                {med.report_mentions_requiring_confirmation.map((m) => (
                  <li key={m.mention_id}>{m.normalized_display} <span style={{ color: "#94a3b8" }}>({m.status}, {m.temporality})</span></li>
                ))}
              </ul>
            </div>
          )}

          <h3 style={h3}>Conflict matrix</h3>
          <div style={{ overflowX: "auto" }}>
            <table style={table}>
              <thead><tr>{["Severity", "Type", "Finding", "Evidence", "Missing"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
              <tbody>
                {med.conflicts.map((c) => (
                  <tr key={c.conflict_id}>
                    <td style={td}><span style={{ color: SEV_COLOR[c.severity], fontWeight: 700 }}>{c.severity.replace(/_/g, " ")}</span></td>
                    <td style={td}>{c.conflict_type.replace(/_/g, " ")}</td>
                    <td style={td}>{c.headline}</td>
                    <td style={td}>{c.authoritative_evidence.map((e, i) => <div key={i} style={{ fontSize: 11 }}>{e.source_title} <span style={{ color: "#94a3b8" }}>[{e.authority_tier}]</span></div>)}
                      {c.supplemental_evidence.map((e, i) => <div key={`s${i}`} style={{ fontSize: 11, color: "#94a3b8" }}>{e.source_title} (supp.)</div>)}</td>
                    <td style={td}>{c.missing_information.join("; ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h3 style={h3}>Candidate alternatives — clinician & pharmacist review required</h3>
          {med.alternative_candidates.map((a) => <AltCard key={a.candidate_id} a={a} />)}
          {med.alternative_candidates.filter((a) => a.display_status === "candidate_for_clinician_review").length === 0 && (
            <p style={{ color: "#64748b", fontSize: 13 }}>
              No adequately supported lower-conflict candidate was identified from the configured evidence sources.
              Additional clinician or pharmacist review is required.
            </p>
          )}
        </section>
      )}

      {loaded.candidates && loaded.candidates.length > 0 && (
        <section style={card}>
          <h2 style={h2}>Care-plan options</h2>
          {loaded.candidates.map((c) => {
            const cd = c as { candidate_id: string; title: string; reasons_for: string[]; reasons_against: string[]; missing_information: string[] };
            return (
              <div key={cd.candidate_id} style={evBox}>
                <div style={{ fontWeight: 700 }}>{cd.title}</div>
                <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 12, marginTop: 4 }}>
                  <div><span style={{ color: "#166534" }}>For:</span> {cd.reasons_for.join("; ")}</div>
                  <div><span style={{ color: "#991b1b" }}>Against:</span> {cd.reasons_against.join("; ")}</div>
                </div>
                {cd.missing_information.length > 0 && <div style={{ fontSize: 12, color: "#a16207" }}>Missing: {cd.missing_information.join("; ")}</div>}
              </div>
            );
          })}
        </section>
      )}

      {loaded.simulation && (loaded.simulation as { ok?: boolean }).ok && (
        <section style={card}>
          <h2 style={h2}>DualBeat scenario comparison</h2>
          <p style={sub}>Simulated physiologic scenario for comparison only. Not an outcome prediction.</p>
          <SimTable sim={loaded.simulation} />
        </section>
      )}

      {critic && (
        <section style={{ ...card, borderColor: critic.safe_to_display ? "#cbd5e1" : "#fca5a5" }}>
          <h2 style={h2}>Clinical critic</h2>
          <p style={{ fontWeight: 700, color: critic.safe_to_display ? "#166534" : "#b91c1c" }}>
            {critic.safe_to_display ? "Draft cleared for clinician review" : "Display blocked pending revision"}
          </p>
          {(critic.blocked_reasons ?? []).length > 0 && (
            <ul style={ul}>{(critic.blocked_reasons ?? []).map((r, i) => <li key={i} style={{ color: "#b91c1c" }}>{r}</li>)}</ul>
          )}
          {critic.scorecard && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 6 }}>
              {Object.entries(critic.scorecard).map(([k, v]) => (
                <span key={k} style={scorePill}>{k.replace(/_/g, " ")}: {Math.round((v as number) * 100)}%</span>
              ))}
            </div>
          )}
        </section>
      )}

      {caseId && (
        <section style={card}>
          <h2 style={h2}>Clinician decision</h2>
          <p style={sub}>CareGuard does not choose treatment. The clinician remains the decision-maker.</p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {["accept_for_draft", "reject", "request_more_information", "override"].map((d) => (
              <button key={d} onClick={() => sendDecision(d)} style={{ ...secondaryBtn, borderColor: decision === d ? "#0f766e" : "#cbd5e1" }}>
                {d.replace(/_/g, " ")}
              </button>
            ))}
          </div>
          {decision && <p style={{ fontSize: 13, color: "#0f766e", marginTop: 6 }}>Recorded: {decision.replace(/_/g, " ")} (audited)</p>}
        </section>
      )}

      {caseId && (
        <section style={card}>
          <h2 style={h2}>Care-process evaluation harness</h2>
          <p style={sub}>Paste what the doctor did + the patient-progress note. The agent analyzes how the process aligned with CareGuard&apos;s evidence — quality support, not a verdict.</p>
          <textarea value={docReport} onChange={(e) => setDocReport(e.target.value)} placeholder="Doctor's report — what was done for this case…"
            style={{ ...input, width: "100%", minHeight: 60, display: "block", marginBottom: 6 }} />
          <textarea value={progress} onChange={(e) => setProgress(e.target.value)} placeholder="Patient progress report…"
            style={{ ...input, width: "100%", minHeight: 44, display: "block", marginBottom: 6 }} />
          <button onClick={runCareEval} disabled={evalBusy} style={primaryBtn}>{evalBusy ? "Analyzing…" : "Evaluate care process"}</button>
          {careEval && (
            <div style={{ marginTop: 10 }}>
              <div style={{ fontWeight: 700 }}>
                Overall process alignment: {Math.round(((careEval.overall_process_quality as number) ?? 0) * 100)}%
                {careEval.model_used ? <span style={tag}>via {String(careEval.model_used)}</span> : null}
              </div>
              <div style={{ overflowX: "auto", marginTop: 6 }}>
                <table style={table}>
                  <thead><tr>{["Dimension", "Score", "Addressed", "Not addressed"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
                  <tbody>
                    {((careEval.dimensions as { name: string; score: number; addressed: string[]; not_addressed: string[] }[]) ?? []).map((d) => (
                      <tr key={d.name}>
                        <td style={td}>{d.name.replace(/_/g, " ")}</td>
                        <td style={{ ...td, color: d.score >= 0.5 ? "#166534" : "#b91c1c", fontWeight: 700 }}>{Math.round(d.score * 100)}%</td>
                        <td style={td}>{d.addressed.join("; ")}</td>
                        <td style={{ ...td, color: "#a16207" }}>{d.not_addressed.join("; ")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p style={{ fontSize: 13, marginTop: 8, whiteSpace: "pre-wrap" }}>{String(careEval.narrative ?? "")}</p>
            </div>
          )}
        </section>
      )}

      {loaded.audit && (
        <section style={card}>
          <h2 style={h2}>Audit trail · {loaded.audit.length} events</h2>
          <ul style={{ ...ul, maxHeight: 160, overflowY: "auto" }}>
            {loaded.audit.map((e, i) => {
              const ev = e as { actor: string; action: string };
              return <li key={i} style={{ fontSize: 12 }}><span style={{ color: "#94a3b8" }}>{ev.actor}</span> — {ev.action}</li>;
            })}
          </ul>
        </section>
      )}

      {/* Lower-right analysis agent — always available once a case is loaded. */}
      <CareGuardCopilot caseId={caseId} />
    </main>
  );
}

function FactList({ title, facts }: { title: string; facts: { fact_id: string; display?: string | null; value?: unknown; unit?: string | null; json_pointer: string }[] }) {
  if (!facts || facts.length === 0) return null;
  return (
    <div style={{ marginTop: 6 }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: "#475569" }}>{title}</div>
      <ul style={ul}>
        {facts.map((f) => (
          <li key={f.fact_id} style={{ fontSize: 13 }}>
            {f.display ?? String(f.value)}{f.unit ? ` ${f.unit}` : ""}
            <span title={f.json_pointer} style={{ fontSize: 10, color: "#94a3b8", marginLeft: 6 }}>↳ {f.json_pointer}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function AltCard({ a }: { a: AlternativeCandidate }) {
  const label: Record<string, string> = {
    candidate_for_clinician_review: "Lower documented conflict burden",
    requires_more_information: "Requires more information",
    excluded_due_to_conflict: "Excluded due to documented conflict",
    insufficient_evidence: "Insufficient evidence",
  };
  const color: Record<string, string> = {
    candidate_for_clinician_review: "#0f766e", requires_more_information: "#a16207",
    excluded_due_to_conflict: "#b91c1c", insufficient_evidence: "#64748b",
  };
  return (
    <div style={{ ...evBox, borderLeft: `3px solid ${color[a.display_status]}` }}>
      <div style={{ fontWeight: 700 }}>
        {a.medication_identity.original_text}
        <span style={{ ...tag, background: "#f1f5f9", color: "#475569" }}>{a.alternative_type.replace(/_/g, " ")}</span>
        <span style={{ ...tag, background: "transparent", color: color[a.display_status], border: `1px solid ${color[a.display_status]}` }}>
          {label[a.display_status]}
        </span>
      </div>
      <div style={{ fontSize: 12, color: "#334155", marginTop: 4 }}>{a.reasons_considered.join("; ")}</div>
      {a.unresolved_questions.length > 0 && <div style={{ fontSize: 12, color: "#a16207" }}>Unresolved: {a.unresolved_questions.join("; ")}</div>}
      {a.guideline_evidence.length > 0 && (
        <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 2 }}>
          Guideline: {a.guideline_evidence.map((e) => e.source_title).join(", ")}
        </div>
      )}
    </div>
  );
}

function SimTable({ sim }: { sim: Record<string, unknown> }) {
  const scenarios = (sim.scenarios as { lever: string; directional_delta_vs_baseline: Record<string, number> }[]) ?? [];
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={table}>
        <thead><tr>{["Scenario", "EF Δ", "CO Δ", "MAP Δ"].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
        <tbody>
          {scenarios.map((s) => (
            <tr key={s.lever}>
              <td style={td}>{s.lever.replace(/_/g, " ")}</td>
              <td style={td}>{s.directional_delta_vs_baseline.ejection_fraction_pct}</td>
              <td style={td}>{s.directional_delta_vs_baseline.cardiac_output_l_min}</td>
              <td style={td}>{s.directional_delta_vs_baseline.mean_arterial_pressure_mmhg}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// --- inline styles (self-contained; no dependency on the DualBeat theme) ---
const wrap: React.CSSProperties = { maxWidth: 1000, margin: "0 auto", padding: 24, display: "flex", flexDirection: "column", gap: 16, fontFamily: "ui-sans-serif, system-ui, sans-serif", color: "#0f172a" };
const card: React.CSSProperties = { border: "1px solid #cbd5e1", borderRadius: 10, padding: 16, background: "#ffffff" };
const banner: React.CSSProperties = { background: "#fef3c7", color: "#854d0e", padding: "6px 10px", borderRadius: 6, fontSize: 12, fontWeight: 600 };
const h2: React.CSSProperties = { fontSize: 15, fontWeight: 700, margin: "0 0 8px" };
const h3: React.CSSProperties = { fontSize: 13, fontWeight: 700, margin: "12px 0 6px", color: "#475569" };
const sub: React.CSSProperties = { fontSize: 12, color: "#64748b", margin: "0 0 8px" };
const input: React.CSSProperties = { flex: 1, minWidth: 260, padding: "8px 10px", border: "1px solid #cbd5e1", borderRadius: 6, fontSize: 13 };
const primaryBtn: React.CSSProperties = { padding: "8px 14px", background: "#0f766e", color: "#fff", border: "none", borderRadius: 6, fontWeight: 600, cursor: "pointer" };
const secondaryBtn: React.CSSProperties = { padding: "8px 12px", background: "#fff", color: "#0f172a", border: "1px solid #cbd5e1", borderRadius: 6, cursor: "pointer", fontSize: 13 };
const pill: React.CSSProperties = { padding: "3px 8px", borderRadius: 999, fontSize: 11, fontWeight: 600 };
const tag: React.CSSProperties = { marginLeft: 8, padding: "1px 6px", borderRadius: 4, fontSize: 10, background: "#e0f2fe", color: "#075985", fontWeight: 600 };
const scorePill: React.CSSProperties = { padding: "2px 8px", borderRadius: 999, fontSize: 11, background: "#f1f5f9", color: "#334155" };
const warnBox: React.CSSProperties = { background: "#fff7ed", border: "1px solid #fed7aa", borderRadius: 8, padding: 10, marginTop: 8 };
const evBox: React.CSSProperties = { border: "1px solid #e2e8f0", borderRadius: 8, padding: 10, marginTop: 8 };
const table: React.CSSProperties = { borderCollapse: "collapse", width: "100%", fontSize: 12 };
const th: React.CSSProperties = { textAlign: "left", padding: "6px 8px", borderBottom: "2px solid #e2e8f0", color: "#475569" };
const td: React.CSSProperties = { padding: "6px 8px", borderBottom: "1px solid #f1f5f9", verticalAlign: "top" };
const ul: React.CSSProperties = { margin: "4px 0", paddingLeft: 18 };
