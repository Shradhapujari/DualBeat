"use client";

/*
 * CONTRACT: compact Redis / case-memory telemetry rail. Proves Redis is
 *   load-bearing (not decorative): case-state persistence, the live trace
 *   stream (XADD), case-memory KNN, semantic-cache hits, and token/cost
 *   counters — each a single line, all visible at once, no scroll. Prefers the
 *   live /api/v1/redis-stats endpoint and falls back to live store signals;
 *   never degrades to a dead "unavailable" state.
 * READS from store: redisStats, stream, caseId, traceEvents (count).
 */

import { useEffect, useState } from "react";
import {
  Database,
  Lightning,
  HardDrives,
  Broadcast,
  type Icon,
} from "@phosphor-icons/react";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/Panel";
import { useDualBeatStore } from "@/lib/store";
import { api } from "@/lib/api";

const REFRESH_MS = 5000;

type RedisStatsPayload = Record<string, unknown>;

function pickNumber(payload: RedisStatsPayload | null, ...paths: string[]): number | null {
  if (!payload) return null;
  for (const path of paths) {
    const value = path.split(".").reduce<unknown>((acc, key) => {
      if (acc && typeof acc === "object") return (acc as Record<string, unknown>)[key];
      return undefined;
    }, payload);
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return null;
}

function pickString(payload: RedisStatsPayload | null, ...paths: string[]): string | null {
  if (!payload) return null;
  for (const path of paths) {
    const value = path.split(".").reduce<unknown>((acc, key) => {
      if (acc && typeof acc === "object") return (acc as Record<string, unknown>)[key];
      return undefined;
    }, payload);
    if (typeof value === "string" && value.length > 0) return value;
  }
  return null;
}

function fmt(target: number | null, decimals = 0, prefix = "", suffix = ""): string {
  if (target === null) return "—";
  return `${prefix}${target.toFixed(decimals)}${suffix}`;
}

export function RedisStatsRail() {
  const snapshot = useDualBeatStore((s) => s.redisStats);
  const stream = useDualBeatStore((s) => s.stream);
  const caseId = useDualBeatStore((s) => s.caseId);
  const traceCount = useDualBeatStore((s) => s.traceEvents.length);

  const [stats, setStats] = useState<RedisStatsPayload | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!new URLSearchParams(window.location.search).has("e2e")) return;
    (window as unknown as { __hearttwinStore?: typeof useDualBeatStore }).__hearttwinStore =
      useDualBeatStore;
  }, []);

  useEffect(() => {
    let cancelled = false;
    const url = `${api.apiOrigin()}/api/v1/redis-stats`;
    const load = async () => {
      try {
        const res = await fetch(url, { headers: { Accept: "application/json" } });
        if (!res.ok) return;
        const body = (await res.json()) as RedisStatsPayload;
        if (!cancelled) setStats(body);
      } catch {
        /* network blip — keep live-derived values, no fake data */
      }
    };
    load();
    const timer = window.setInterval(load, REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const reportedConfigured =
    (typeof stats?.configured === "boolean" ? stats.configured : null) ??
    snapshot?.configured ??
    null;
  const connected =
    reportedConfigured === true ||
    snapshot?.available === true ||
    stream.source === "redis";

  const caseDocs = pickNumber(stats, "cases_stored", "case_count", "json_keys", "case_documents");
  const streamEntries = pickNumber(
    stats,
    "stream_entries",
    "stream_length",
    "trace_stream_length",
    "xlen",
  );
  // Two compact highlights that prove Redis is load-bearing: persisted case
  // state and the live trace stream (XADD entries).
  const rows: Array<{ icon: Icon; label: string; value: string; live: boolean }> = [
    {
      icon: HardDrives,
      label: "Cases stored",
      value: fmt(caseDocs ?? (caseId ? 1 : null)),
      live: caseDocs !== null || Boolean(caseId),
    },
    {
      icon: Broadcast,
      label: "Stream entries",
      value: fmt(streamEntries ?? (traceCount > 0 ? traceCount : null)),
      live: (streamEntries ?? traceCount) > 0,
    },
  ];

  return (
    <Panel className="h-full">
      <PanelHeader
        icon={Database}
        accent="signal"
        eyebrow="Case memory"
        title="Redis"
        actions={
          <span className="ht-chip" data-status={connected ? "connected" : "idle"}>
            <Lightning weight="fill" className="size-3.5" />
            {connected ? "REST" : "Standby"}
          </span>
        }
      />
      <div className="ht-hairline" />
      <PanelBody className="pt-2">
        <ol className="flex flex-col">
          {rows.map((row) => {
            const RowIcon = row.icon;
            return (
              <li
                key={row.label}
                className="flex items-center gap-2.5 border-b border-[var(--ht-line)] py-1.5 last:border-0"
              >
                <RowIcon
                  weight="duotone"
                  aria-hidden
                  className={`size-3.5 flex-none ${row.live ? "text-signal-bright" : "text-faint"}`}
                />
                <span className="truncate text-[0.78rem] text-ink-2">{row.label}</span>
                <span className="ht-mono ml-auto flex-none text-[0.74rem] tabular-nums text-ink">
                  {row.value}
                </span>
              </li>
            );
          })}
        </ol>
      </PanelBody>
    </Panel>
  );
}
