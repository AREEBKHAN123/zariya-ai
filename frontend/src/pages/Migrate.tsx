import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ActionButton, Empty, ErrorNote, PageHead, Panel, Spinner, useLoad } from "../components/ui";
import { api, uploadFile } from "../lib/api";
import { erpName, int, rs, when } from "../lib/fmt";
import { useSession, type Erp } from "../session";

type Fix = { before: string; after: string; reason: string; cites: string[] };
type Job = {
  id: string; status: string; error?: string; erps: string[]; created: string; source?: string; plan_hash: string;
  files_report?: { file: string; kind?: string; status: string; stats?: Record<string, number> }[];
  health_before?: { score: number; issues: Record<string, number> }; health_after?: { score: number };
  xray?: { total: number; groups: Record<string, Fix[]>; group_counts?: Record<string, number> };
  plan?: { counts: Record<string, number>; ops: { label: string; cites: string[] }[]; ops_total?: number; ops_truncated?: boolean;
    amounts?: Record<string, number>; cutover?: { cutover?: string; folded_sales?: number; folded_payments?: number; proposals_held?: number } };
  plan_counts?: Record<string, number>; progress?: Record<string, number>;
  erp_results?: Record<string, { summary: { ok?: number; errors?: number }; results: { label: string; erp_url?: string; erp_label?: string }[]; errors?: { label: string; error: string }[] } | null>;
};

const OPS: Record<string, string> = { upsert_party: "customers & suppliers", upsert_item: "items", set_stock: "stock levels", set_opening: "opening balances",
  create_sale: "sales invoices", create_purchase: "purchase bills", record_payment: "payments" };
const FIXES: Record<string, string> = { phone: "Phones put in +92 format", name: "Names cleaned", number: "Amounts read (Urdu, Roman, “4.5k”)",
  merge_party: "Duplicate customers merged", merge_item: "Duplicate items merged", unit: "Units made consistent", check: "Totals checked",
  missing: "Missing values filled", date: "Dates fixed" };
const ISSUES: Record<string, string> = { duplicates: "duplicates", unreadable_numbers: "unreadable amounts", inconsistent_units: "mixed units",
  missing_fields: "missing fields", date_problems: "date problems", amount_mismatches: "totals that don't add up", messy_names_phones: "messy names or phones" };

function Health({ before, after }: { before: number; after: number }) {
  return (
    <div className="flex items-end gap-6">
      <div><p className="text-sm text-muted">Data health before</p><p className={`num font-display text-5xl font-bold ${before < 60 ? "text-khata" : "text-amber"}`}>{before}</p></div>
      <svg width="40" height="20" viewBox="0 0 40 20" aria-hidden="true" className="mb-4 text-faint"><path d="M2 10h34M28 3l8 7-8 7" fill="none" stroke="currentColor" strokeWidth="2" /></svg>
      <div><p className="text-sm text-muted">After Zariya</p><p className="num font-display text-5xl font-bold text-green">{after}</p></div>
      <span className="mb-2 text-sm text-faint">out of 100</span>
    </div>
  );
}

function Xray({ job }: { job: Job }) {
  const x = job.xray;
  if (!x) return null;
  return (
    <div className="mt-5">
      <h3>{int(x.total)} fixes, each traced to its source</h3>
      <div className="mt-2 divide-y divide-line-2 rounded-lg border border-line">
        {Object.entries(x.groups).map(([k, rows]) => (
          <details key={k} className="group">
            <summary className="flex cursor-pointer items-center justify-between px-4 py-2.5 hover:bg-paper">
              <span className="font-medium">{FIXES[k] || k}</span><span className="tag num">{int(x.group_counts?.[k] ?? rows.length)}</span>
            </summary>
            <div className="overflow-x-auto px-2 pb-3">
              <table className="tbl"><thead><tr><th>Before</th><th>After</th><th>Why</th><th>Source</th></tr></thead>
                <tbody>{rows.map((r, i) => (
                  <tr key={i}><td className="text-khata">{r.before}</td><td className="font-semibold text-green">{r.after}</td><td>{r.reason}</td>
                    <td className="text-xs text-muted">{r.cites.join(", ")}</td></tr>
                ))}</tbody></table>
            </div>
          </details>
        ))}
      </div>
    </div>
  );
}

export default function Migrate() {
  const { erps, liveErps, refreshErps, can } = useSession();
  const [files, setFiles] = useState<{ name: string; key?: string; err?: string; sample?: string }[]>([]);
  const [pick, setPick] = useState<string[]>(liveErps.filter((e) => e.tier === "deep").map((e) => e.erp));
  const [jobId, setJobId] = useState<string>("");
  const [job, setJob] = useState<Job | null>(null);
  const [err, setErr] = useState("");
  const [starting, setStarting] = useState(false);
  const [drag, setDrag] = useState(false);
  const jobs = useLoad<{ jobs: Job[] }>("/api/jobs");
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!jobId) return;
    let stop = false;
    const tick = async () => {
      try {
        const j = await api<Job>("GET", `/api/jobs/${jobId}`);
        if (stop) return;
        setJob(j);
        if (["parsing", "planned", "executing"].includes(j.status)) timer.current = window.setTimeout(tick, j.status === "executing" ? 2500 : 2000);
        else jobs.reload();
      } catch (e: any) { setErr(e.message); }
    };
    tick();
    return () => { stop = true; clearTimeout(timer.current); };
  }, [jobId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function add(list: File[]) {
    for (const f of list) {
      setFiles((x) => [...x, { name: f.name }]);
      try {
        const key = await uploadFile(f);
        setFiles((x) => x.map((y) => (y.name === f.name && !y.key ? { ...y, key } : y)));
      } catch (e: any) {
        setFiles((x) => x.map((y) => (y.name === f.name && !y.key ? { ...y, err: e.message } : y)));
      }
    }
  }
  async function sample(set: string) {
    const d = await api<{ keys: string[] }>("POST", "/api/demo/sample-files", { set });
    setFiles((x) => [...x, ...d.keys.map((k) => ({ name: k.split("/").pop()!, key: k, sample: set }))]);
  }
  async function start() {
    setStarting(true); setErr(""); setJob(null);
    try {
      const r = await api<{ job_id: string }>("POST", "/api/jobs", { files: files.filter((f) => f.key).map((f) => f.key), erps: pick });
      setJobId(r.job_id);
    } catch (e: any) { setErr(e.message); } finally { setStarting(false); }
  }

  const ready = files.some((f) => f.key) && pick.length > 0;
  const total = Object.values(job?.plan_counts || {}).reduce((a, b) => a + b, 0);

  return (
    <>
      <PageHead title="Migrate your old data" sub="Excel or CSV books, WhatsApp chat exports (.txt or .zip) and parchi photos. Zariya reads and cleans them, then shows a plan. Nothing is written to an ERP until you approve that exact plan." />
      <div className="grid gap-6 lg:grid-cols-[1fr_1.1fr]">
        <Panel title="1. Files">
          <label onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); add([...e.dataTransfer.files]); }}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-4 py-9 text-center ${drag ? "border-green bg-green-wash" : "border-line hover:bg-paper"}`}>
            <input type="file" multiple className="sr-only" accept=".xlsx,.xlsm,.csv,.txt,.zip,.png,.jpg,.jpeg,.webp" onChange={(e) => { add([...(e.target.files || [])]); e.target.value = ""; }} />
            <span className="font-semibold">Drop files here, or choose them</span>
            <span className="mt-1 text-sm text-muted">xlsx, csv, WhatsApp export (txt/zip), jpg/png parchi</span>
          </label>
          {files.length > 0 && (
            <ul className="mt-3 space-y-1 text-sm">
              {files.map((f, i) => (
                <li key={i} className="flex items-center justify-between gap-2">
                  <span className="truncate">{f.name}{f.sample && <span className="tag ml-2">sample</span>}</span>
                  {f.err ? <span className="text-khata">{f.err}</span> : f.key ? <span className="text-green">ready</span> : <span className="spin" />}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">Or try fictional sample data:</span>
            <ActionButton className="btn btn-quiet btn-sm" run={() => sample("small")}>Small shop</ActionButton>
            <ActionButton className="btn btn-quiet btn-sm" run={() => sample("500")}>500 customers</ActionButton>
            <ActionButton className="btn btn-quiet btn-sm" run={() => sample("madina")}>Madina Electric</ActionButton>
          </div>

          <h2 className="mt-7">2. Into which ERP?</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {erps.filter((e) => e.connection === "connected" || e.selected).map((e) => (
              <label key={e.erp} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${pick.includes(e.erp) ? "border-green bg-green-wash" : "border-line bg-white"}`}>
                <input type="checkbox" checked={pick.includes(e.erp)} onChange={() => setPick((p) => (p.includes(e.erp) ? p.filter((x) => x !== e.erp) : [...p, e.erp]))} />
                {e.display_name}{e.connection !== "connected" && <span className="tag tag-warn">not connected</span>}
              </label>
            ))}
            {!liveErps.length && <p className="text-sm text-muted">No ERP connected yet. <Link to="/erps" onClick={refreshErps}>Connect one</Link> first.</p>}
          </div>
          <div className="mt-6 flex items-center gap-3">
            <button className="btn btn-primary" disabled={!ready || starting || !can("approve")} onClick={start}>{starting && <span className="spin" />}Analyse files</button>
            <span className="text-sm text-muted">Takes 20–60 seconds. Nothing is written yet.</span>
          </div>
          <div className="mt-3"><ErrorNote>{err}</ErrorNote></div>
        </Panel>

        <Panel title="Data X-ray">
          {!job ? (
            <p className="text-sm text-muted">Health score before and after, and every fix Zariya makes: merged duplicate customers, “do carton” read as 2 cartons, “4.5k” as 4,500. Each fix points to its Excel cell or chat line.</p>
          ) : job.status === "parsing" ? (
            <Spinner label="Reading sheets, chats and photos…" />
          ) : job.status === "failed" ? (
            <ErrorNote>Migration failed: {job.error}</ErrorNote>
          ) : (
            <>
              <div className="mb-4 flex flex-wrap gap-1.5">
                {(job.files_report || []).map((f) => <span key={f.file} className={`tag ${f.status === "ok" ? "" : "tag-bad"}`}>{f.file} · {f.kind || f.status}</span>)}
              </div>
              {job.health_before && job.health_after && <Health before={job.health_before.score} after={job.health_after.score} />}
              {job.health_before && (
                <p className="mt-3 text-sm text-muted">Found {Object.entries(job.health_before.issues).filter(([, v]) => v).map(([k, v]) => `${int(v)} ${ISSUES[k] || k}`).join(", ")}.</p>
              )}
              <Xray job={job} />
            </>
          )}
        </Panel>
      </div>

      {job?.plan && ["planned", "awaiting_approval"].includes(job.status) && (
        <section className="parchi mt-10 !pl-8">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2>3. Migration plan</h2>
            <span className="num text-xs text-faint" title="Your approval is tied to this exact plan">plan {job.plan_hash.slice(0, 12)}</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {Object.entries(job.plan.counts).map(([k, v]) => <span key={k} className="tag"><b className="num">{int(v)}</b> {OPS[k] || k}</span>)}
          </div>
          {job.plan.cutover?.cutover && (
            <p className="mt-4 max-w-3xl text-[0.95rem]">
              <b>Cut-over {job.plan.cutover.cutover}.</b> Older history becomes each customer's opening udhaar ({rs(job.plan.amounts?.opening_udhaar)} in all;
              {" "}{int(job.plan.cutover.folded_sales)} old bills and {int(job.plan.cutover.folded_payments)} old payments folded in). Bills from the cut-over onwards are written one by one ({rs(job.plan.amounts?.sales)}).
              {!!job.plan.cutover.proposals_held && <> <b>{int(job.plan.cutover.proposals_held)}</b> WhatsApp-only entries are not written; they wait in <Link to="/insights">Leakage & credit</Link> for your decision.</>}
            </p>
          )}
          <details className="mt-4">
            <summary className="cursor-pointer text-sm font-semibold">See the steps ({job.plan.ops_truncated ? `sample of ${int(job.plan.ops_total)}` : int(job.plan.ops_total || job.plan.ops.length)})</summary>
            <div className="mt-2 max-h-80 overflow-y-auto"><table className="tbl"><tbody>{job.plan.ops.map((o, i) => <tr key={i}><td>{o.label}</td><td className="text-xs text-muted">{o.cites.join(", ")}</td></tr>)}</tbody></table></div>
          </details>
          <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-dashed border-[#e7e2d6] pt-4">
            <p className="mr-auto max-w-xl text-sm">Approving writes these records to <b>{job.erps.map(erpName).join(" and ")}</b>. Your approval is tied to this plan and saved in the audit log.</p>
            <ActionButton className="btn btn-go" run={async () => { await api("POST", `/api/jobs/${job.id}/approve`, { plan_hash: job.plan_hash }); setJobId(""); setTimeout(() => setJobId(job.id), 0); }}>Approve and migrate</ActionButton>
            <ActionButton className="btn btn-danger" run={async () => { await api("POST", `/api/jobs/${job.id}/reject`, {}); setJobId(""); setTimeout(() => setJobId(job.id), 0); }}>Reject</ActionButton>
          </div>
        </section>
      )}
      {job?.status === "rejected" && <p className="mt-6 text-muted">Plan rejected. Nothing was written.</p>}

      {job && ["executing", "done"].includes(job.status) && (
        <Panel className="mt-8" title={job.status === "done" ? "Done: the same data, side by side" : "Writing to your ERPs…"}>
          <div className={`grid gap-6 ${job.erps.length > 1 ? "md:grid-cols-2" : ""}`}>
            {job.erps.map((e) => {
              const r = job.erp_results?.[e];
              const done = job.progress?.[e] || r?.summary.ok || 0;
              return (
                <div key={e}>
                  <div className="flex items-baseline justify-between"><h3>{erpName(e)}</h3>
                    {r && <span className="text-sm"><span className="text-green">{int(r.summary.ok)} written</span>{!!r.summary.errors && <span className="text-khata"> · {r.summary.errors} errors</span>}</span>}</div>
                  {job.status === "executing" && (
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-line-2" role="progressbar" aria-valuenow={done} aria-valuemax={total}>
                      <div className="h-full bg-green transition-all" style={{ width: `${Math.min(100, (100 * done) / (total || 1))}%` }} />
                    </div>
                  )}
                  {r && (
                    <ul className="mt-3 max-h-72 divide-y divide-line-2 overflow-y-auto text-sm">
                      {r.results.filter((x) => x.erp_url).slice(0, 40).map((x, i) => (
                        <li key={i} className="flex justify-between gap-3 py-1.5"><span className="truncate">{x.label}</span><a href={x.erp_url} target="_blank" rel="noopener" className="shrink-0">{x.erp_label || "open"}</a></li>
                      ))}
                    </ul>
                  )}
                  {r?.errors?.length ? <p className="mt-2 text-sm text-khata">{r.errors.slice(0, 5).map((x) => `${x.label}: ${x.error}`).join(" · ")}</p> : null}
                </div>
              );
            })}
          </div>
        </Panel>
      )}

      <div className="mt-10 grid gap-6 lg:grid-cols-2">
        <SwitchErp liveErps={liveErps} onJob={setJobId} />
        <Panel title="Recent migrations">
          {jobs.loading && !jobs.data ? <Spinner /> : !jobs.data?.jobs.length ? <Empty title="No migrations yet" /> : (
            <table className="tbl"><tbody>
              {jobs.data.jobs.slice(0, 8).map((j) => (
                <tr key={j.id} className="cursor-pointer hover:bg-paper" onClick={() => setJobId(j.id)}>
                  <td>{when(j.created)}</td><td>{j.source?.startsWith("erp:") ? `ERP badlo from ${erpName(j.source.slice(4))}` : "Files"}</td>
                  <td>{j.erps.map(erpName).join(", ")}</td><td><span className={`tag ${j.status === "done" ? "tag-good" : j.status === "failed" ? "tag-bad" : ""}`}>{j.status.replace("_", " ")}</span></td>
                </tr>
              ))}
            </tbody></table>
          )}
        </Panel>
      </div>
    </>
  );
}

function SwitchErp({ liveErps, onJob }: { liveErps: Erp[]; onJob: (id: string) => void }) {
  const [from, setFrom] = useState(liveErps[0]?.erp || "");
  const [to, setTo] = useState(liveErps[1]?.erp || "");
  return (
    <Panel title="ERP badlo">
      <p className="text-sm text-muted">Move master data, opening udhaar and stock from one connected ERP to another. Same plan and approval as a file migration. No lock-in.</p>
      {liveErps.length < 2 ? <p className="mt-3 text-sm">Connect two ERPs to use this.</p> : (
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="text-sm"><span className="label">From</span><select className="field" value={from} onChange={(e) => setFrom(e.target.value)}>{liveErps.map((e) => <option key={e.erp} value={e.erp}>{e.display_name}</option>)}</select></label>
          <label className="text-sm"><span className="label">To</span><select className="field" value={to} onChange={(e) => setTo(e.target.value)}>{liveErps.map((e) => <option key={e.erp} value={e.erp}>{e.display_name}</option>)}</select></label>
          <ActionButton className="btn btn-quiet" run={async () => { const r = await api<{ job_id: string }>("POST", "/api/erp-switch", { from, to }); onJob(r.job_id); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Plan the switch</ActionButton>
        </div>
      )}
    </Panel>
  );
}

