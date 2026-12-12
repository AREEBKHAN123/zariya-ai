import { useState } from "react";
import { api } from "../lib/api";
import { erpName, rs, when } from "../lib/fmt";
import { useSession } from "../session";

export type Proposal = {
  id: string; status: string; kind: string; channel?: string; sender?: string; raw?: string; summary: string; confidence?: number;
  created?: string; risk?: string; new_party?: boolean; lines?: { qty: number; rate: number; uom: string }[];
  object?: { amount?: number; paid?: number; date?: string }; cites?: string[]; checks?: { kind: string; level: string; text: string }[];
  needs_confirm?: boolean; erp?: string; erp_ref?: { url?: string }; last_error?: string; decided_by?: string;
};

const KIND = { sale: "Sale", purchase: "Purchase", payment: "Payment", stock: "Stock count" } as Record<string, string>;
const CHANNEL = { whatsapp: "WhatsApp", photo: "Parchi photo", "leakage-finder": "Leakage Finder", agent: "Zariya Agent" } as Record<string, string>;

export function amountOf(p: Proposal): number {
  if (p.lines?.length) return p.lines.reduce((a, l) => a + l.qty * l.rate, 0);
  return Number(p.object?.amount || 0);
}

/** A pending entry drawn as a parchi slip. Approve writes to the chosen ERP; warnings need a second, explicit tap. */
export function Parchi({ p, onDone, compact }: { p: Proposal; onDone?: () => void; compact?: boolean }) {
  const { liveErps, can } = useSession();
  const [erp, setErp] = useState(liveErps[0]?.erp || "");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [confirming, setConfirming] = useState(false);
  const pending = p.status === "pending";

  async function decide(decision: "approve" | "reject", confirm = false) {
    setBusy(decision); setErr("");
    try {
      await api("POST", `/api/sync/proposals/${p.id}/decide`, { decision, erp, confirm });
      onDone?.();
    } catch (e: any) {
      if (String(e.message).includes("confirm=true")) setConfirming(true);
      else setErr(e.message);
    } finally { setBusy(""); }
  }

  return (
    <article className={`parchi ${pending ? "" : "done"}`} aria-label={`${KIND[p.kind] || p.kind}: ${p.summary}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`tag ${p.risk === "money" ? "tag-warn" : ""}`}>{KIND[p.kind] || p.kind}</span>
          {p.new_party && <span className="tag">new customer</span>}
          {!pending && <span className={`tag ${p.status === "approved" ? "tag-good" : p.status === "rejected" ? "tag-bad" : ""}`}>{p.status}</span>}
        </div>
        {p.lines?.some((l) => !l.rate) ? <span className="tag tag-warn">Rate missing</span> : <span className="parchi-amt num">{rs(amountOf(p))}</span>}
      </div>
      <p className="mt-1.5 font-semibold leading-snug">{p.summary}</p>
      {!compact && p.raw && <p className="mt-1 text-sm text-muted">“{p.raw.length > 220 ? p.raw.slice(0, 220) + "…" : p.raw}”</p>}
      <p className="mt-1 text-xs text-faint">
        {CHANNEL[p.channel || ""] || p.channel} · {p.sender} · {when(p.created)}
        {p.confidence !== undefined && ` · ${Math.round((p.confidence || 0) * 100)}% sure`}
      </p>
      {(p.checks || []).length > 0 && (
        <ul className="mt-2 space-y-1">
          {p.checks!.map((c, i) => (
            <li key={i} className={`rounded px-2 py-1 text-sm ${c.level === "warn" ? "bg-amber-wash text-[#8a5a12]" : "bg-line-2"}`}>{c.text}</li>
          ))}
        </ul>
      )}
      {p.last_error && <p className="mt-2 text-sm text-khata">Last try failed: {p.last_error}</p>}
      {p.status === "approved" && p.erp_ref?.url && (
        <a className="mt-2 inline-block text-sm font-semibold" href={p.erp_ref.url} target="_blank" rel="noopener">Open in {erpName(p.erp)}</a>
      )}
      {pending && can("approve") && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {confirming ? (
            <>
              <span className="text-sm font-semibold text-[#8a5a12]">These warnings are fine?</span>
              <button className="btn btn-go btn-sm" disabled={!!busy} onClick={() => decide("approve", true)}>{busy === "approve" && <span className="spin" />}Yes, write to {erpName(erp)}</button>
              <button className="btn btn-quiet btn-sm" onClick={() => setConfirming(false)}>Back</button>
            </>
          ) : (
            <>
              <button className="btn btn-go btn-sm" disabled={!!busy || !erp} onClick={() => decide("approve")}>{busy === "approve" && <span className="spin" />}Approve</button>
              <button className="btn btn-danger btn-sm" disabled={!!busy} onClick={() => decide("reject")}>{busy === "reject" && <span className="spin" />}Reject</button>
              {liveErps.length > 1 && (
                <label className="ml-auto flex items-center gap-1 text-xs text-muted">to
                  <select className="rounded border border-line bg-white px-1.5 py-1 text-xs" value={erp} onChange={(e) => setErp(e.target.value)}>
                    {liveErps.map((e) => <option key={e.erp} value={e.erp}>{erpName(e.erp)}</option>)}
                  </select>
                </label>
              )}
            </>
          )}
        </div>
      )}
      {pending && !can("approve") && <p className="mt-2 text-sm text-muted">Waiting for the owner's approval.</p>}
      {err && <p role="alert" className="mt-2 text-sm text-khata">{err}</p>}
    </article>
  );
}
