import { useState } from "react";
import { ActionButton, ErrorNote, PageHead, Panel, Spinner, Stat, useLoad } from "../components/ui";
import { api, setActiveTenant } from "../lib/api";
import { erpName, int, rs, when } from "../lib/fmt";
import { useSession } from "../session";

type Biz = { id: string; name: string; city?: string; status: string; demo?: boolean; health: "green" | "amber" | "red"; problems: string[]; warnings: string[];
  erps: Record<string, string>; pending_approvals: number; money_found: number; customers?: number; guardrail_blocks: number;
  usage: { llm_calls: number; erp_writes: number; est_cost_usd: number }; last_job?: { status: string; created: string } | null };
type Overview = { generated_at: string; totals: { businesses: number; active: number; health: Record<string, number>; money_found: number; pending_approvals: number;
  guardrail_blocks: number; llm_calls: number; erp_writes: number; est_cost_usd_month: number }; businesses: Biz[]; note: string };
type Dr = { ok: boolean; layers: Record<string, { ok: boolean; [k: string]: any }>; runbook: string };

const DOT = { green: "bg-green-fill", amber: "bg-amber", red: "bg-khata" };

export default function Admin() {
  const { me, reload, signOut } = useSession();
  const ov = useLoad<Overview>("/api/admin/overview");
  const dr = useLoad<Dr>("/api/admin/dr");
  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const [created, setCreated] = useState<{ name: string; key: string } | null>(null);
  const viewer = me?.role === "platform_viewer";

  async function open(t: string) { setActiveTenant(t); await reload(); }

  return (
    <div className="mx-auto max-w-[1180px] px-5 py-8 lg:px-10">
      <PageHead title="Platform admin" sub={viewer ? "Read-only view of every business on Zariya." : "Every business on Zariya: health, money found, usage and cost. Opening a business is audited."}
        actions={<button className="btn btn-quiet" onClick={signOut}>Sign out</button>} />
      <ErrorNote>{ov.error}</ErrorNote>
      {ov.loading && !ov.data ? <Spinner /> : ov.data && (
        <>
          <div className="panel mb-6 grid gap-5 p-5 sm:grid-cols-2 lg:grid-cols-5">
            <Stat label="Businesses" value={`${ov.data.totals.active} / ${ov.data.totals.businesses}`} note="active / all" />
            <Stat label="Paisa Mila, all businesses" value={rs(ov.data.totals.money_found)} tone="good" />
            <Stat label="Waiting for approval" value={int(ov.data.totals.pending_approvals)} />
            <Stat label="Guardrail blocks" value={int(ov.data.totals.guardrail_blocks)} />
            <Stat label="Est. cost this month" value={`$${ov.data.totals.est_cost_usd_month.toFixed(2)}`} note={`${int(ov.data.totals.llm_calls)} AI calls · ${int(ov.data.totals.erp_writes)} ERP writes`} />
          </div>
          <section className="panel overflow-x-auto p-2">
            <table className="tbl">
              <thead><tr><th>Business</th><th>ERPs</th><th className="text-right">Paisa Mila</th><th className="text-right">Pending</th><th>Last migration</th><th>Issues</th><th /></tr></thead>
              <tbody>{ov.data.businesses.map((b) => (
                <tr key={b.id}>
                  <td><span className="flex items-center gap-2"><span className={`h-2.5 w-2.5 rounded-full ${DOT[b.health]}`} aria-label={`health ${b.health}`} /><b>{b.name}</b>{b.demo && <span className="tag">demo</span>}{b.status !== "active" && <span className="tag tag-bad">{b.status}</span>}</span>
                    <span className="block pl-4.5 text-xs text-faint">{b.city} · {b.id}</span></td>
                  <td className="text-sm">{Object.entries(b.erps).map(([e, s]) => <span key={e} className={`tag mr-1 ${s === "connected" ? "tag-good" : "tag-bad"}`}>{erpName(e)}</span>)}</td>
                  <td className="num text-right">{rs(b.money_found)}</td><td className="num text-right">{b.pending_approvals}</td>
                  <td className="text-sm">{b.last_job ? `${b.last_job.status}, ${when(b.last_job.created)}` : "–"}</td>
                  <td className="max-w-60 text-xs">{[...b.problems, ...b.warnings].join("; ") || <span className="text-faint">none</span>}</td>
                  <td><button className="btn btn-quiet btn-sm" onClick={() => open(b.id)}>Open</button></td>
                </tr>
              ))}</tbody>
            </table>
            <p className="px-3 py-2 text-xs text-faint">{ov.data.note}</p>
          </section>
        </>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {!viewer && (
          <Panel title="Add a business">
            <form className="flex flex-wrap items-end gap-2" onSubmit={async (e) => { e.preventDefault(); const r = await api<{ tenant: { name: string }; owner_key: string }>("POST", "/api/admin/tenants", { name, city }); setCreated({ name: r.tenant.name, key: r.owner_key }); setName(""); setCity(""); ov.reload(); }}>
              <label className="flex-1 text-sm"><span className="label">Name</span><input className="field" value={name} onChange={(e) => setName(e.target.value)} required minLength={3} /></label>
              <label className="text-sm"><span className="label">City</span><input className="field" value={city} onChange={(e) => setCity(e.target.value)} /></label>
              <button className="btn btn-primary">Create</button>
            </form>
            {created && <div className="parchi mt-4"><p className="text-sm text-muted">Owner key for {created.name}. Shown once.</p><p className="num mt-1 break-all font-semibold">{created.key}</p></div>}
            <p className="mt-3 text-xs text-muted">Owners can also sign up themselves and create their business from the sign-in page.</p>
          </Panel>
        )}
        <Panel title="Disaster recovery" aside={dr.data && <span className={`tag ${dr.data.ok ? "tag-good" : "tag-warn"}`}>{dr.data.ok ? "all layers ready" : "check"}</span>}>
          {dr.loading && !dr.data ? <Spinner /> : dr.error ? <ErrorNote>{dr.error}</ErrorNote> : dr.data && (
            <ul className="divide-y divide-line-2 text-sm">
              {Object.entries(dr.data.layers).map(([k, v]) => (
                <li key={k} className="flex justify-between gap-3 py-2"><span className="font-medium">{k.replace("_", " ")}</span>
                  <span className="text-right text-xs text-muted">{v.ok ? "ready" : v.note || v.error || "check"}{v.latest ? ` · last ${when(v.latest)}` : ""}</span></li>
              ))}
            </ul>
          )}
          {!viewer && dr.data && <ActionButton className="btn btn-quiet btn-sm mt-3" run={dr.reload}>Check again</ActionButton>}
        </Panel>
      </div>
    </div>
  );
}
