import { Fragment, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ActionButton, Empty, ErrorNote, Grade, PageHead, Seg, Spinner, Stat, useLoad } from "../components/ui";
import { api } from "../lib/api";
import { int, rs } from "../lib/fmt";
import { useSession } from "../session";

type Proof = { cite: string; source: string; raw: string };
type Finding = { id: string; kind: string; party: string; date: string; amount: number; summary: string; proofs: Proof[]; book_total?: number; other_total?: number;
  other_source?: string; diffs?: { text: string }[]; decision_by_owner?: { decision: string; by: string; proposal?: string } | null };
type Credit = { party_id: string; party: string; area?: string; score: number; grade: string; outstanding: number; overdue: number; oldest_overdue_days?: number;
  avg_days_to_pay?: number; promises: { kept: number; broken: number; pending: number }; promise_log: { status: string; said_on: string; due: string; raw: string }[];
  reasons: { points: number; text: string }[] };
type Ins = { empty?: boolean; as_of: string; summary: { credit: { customers: number; outstanding: number; overdue: number; grades: Record<string, number>; broken_promises: number };
  reconcile: { matched?: number; leakage: number; leakage_amount: number; mismatch: number; payment_not_in_books: number; payment_not_in_books_amount: number } };
  findings: Record<string, Finding[]>; credit: Credit[] };
type K = "leakage" | "mismatch" | "payment_not_in_books" | "credit";

const ACTIONS: Record<string, [string, string][]> = {
  leakage: [["bill", "Make the bill"], ["ignore", "Ignore"]],
  payment_not_in_books: [["receipt", "Make the receipt"], ["ignore", "Ignore"]],
  mismatch: [["keep_books", "Books are right"], ["use_other", "Chat is right"], ["ignore", "Ignore"]],
};
const DECIDED: Record<string, string> = { bill: "Bill drafted", receipt: "Receipt drafted", keep_books: "Books kept", use_other: "Chat value chosen", ignore: "Ignored" };

function FindingCard({ f, onDone, canAct }: { f: Finding; onDone: () => void; canAct: boolean }) {
  return (
    <article className="border-b border-line-2 py-4 last:border-0">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3>{f.party}</h3>
        <span className="num font-display text-lg font-bold">
          {f.kind === "mismatch" ? <>books {rs(f.book_total)} <span className="text-faint">vs</span> {f.other_source} {rs(f.other_total)}</> : <span className="text-khata">{rs(f.amount)}</span>}
        </span>
      </div>
      <p className="mt-1 text-[0.95rem]">{f.summary}</p>
      <div className="mt-2 space-y-1.5">
        {f.proofs.map((p, i) => (
          <blockquote key={i} className="rounded-md border-l-[3px] border-khata/50 bg-paper px-3 py-1.5 text-sm">
            <span className="whitespace-pre-wrap">{p.raw}</span>
            <span className="block text-xs text-faint">{p.cite}</span>
          </blockquote>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {f.decision_by_owner ? (
          <span className="tag tag-good">{DECIDED[f.decision_by_owner.decision] || f.decision_by_owner.decision}{f.decision_by_owner.proposal && <> · <Link to="/whatsapp">waiting for approval</Link></>}</span>
        ) : canAct ? ACTIONS[f.kind].map(([d, l], i) => (
          <ActionButton key={d} className={`btn btn-sm ${i === 0 ? "btn-primary" : "btn-quiet"}`} run={async () => { await api("POST", `/api/findings/${f.id}/decide`, { decision: d }); onDone(); }}>{l}</ActionButton>
        )) : null}
      </div>
    </article>
  );
}

export default function Insights() {
  const { can } = useSession();
  const [sp, setSp] = useSearchParams();
  const k = (sp.get("k") as K) || "leakage";
  const ins = useLoad<Ins>("/api/insights");
  const [open, setOpen] = useState<string | null>(null);

  if (ins.loading && !ins.data) return <Spinner label="Teen sources mila raha hoon…" />;
  if (ins.error) return <ErrorNote>{ins.error}</ErrorNote>;
  if (!ins.data || ins.data.empty) return (
    <><PageHead title="Teen sources, ek sach" /><Empty title="Run a migration first" action={<Link className="btn btn-primary" to="/migrate">Go to Migrate</Link>}>Zariya compares your books with every WhatsApp chat and parchi after a migration.</Empty></>
  );
  const d = ins.data, r = d.summary.reconcile, c = d.summary.credit;

  return (
    <>
      <PageHead title="Teen sources, ek sach" sub={<>Your books, every WhatsApp chat and every parchi, matched against each other. Each finding shows its proof; the books stay as they are until you decide. Data up to {d.as_of}.</>} />
      <div className="panel mb-6 grid gap-5 p-5 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Maal gaya, bill nahi" value={rs(r.leakage_amount)} note={`${r.leakage} deliveries`} tone="bad" />
        <Stat label="Paisa aaya, receipt nahi" value={rs(r.payment_not_in_books_amount)} note={`${r.payment_not_in_books} payments`} tone="bad" />
        <Stat label="Galti Pakar" value={int(r.mismatch)} note="same sale, different numbers" />
        <Stat label="Kul udhaar" value={rs(c.outstanding)} note={`${rs(c.overdue)} overdue · ${c.broken_promises} broken promises`} />
      </div>
      <div className="mb-4">
        <Seg label="Findings" value={k} onChange={(v) => setSp({ k: v })} options={[["leakage", `Leakage (${r.leakage})`], ["mismatch", `Galti Pakar (${r.mismatch})`],
          ["payment_not_in_books", `Missing receipts (${r.payment_not_in_books})`], ["credit", "Credit score"]]} />
      </div>
      {k !== "credit" ? (
        <section className="panel px-5 py-1">
          {(d.findings[k] || []).length === 0 ? <p className="py-6 text-muted">Nothing found here.</p>
            : <>
              <p className="pt-3 text-sm text-muted">{k === "mismatch" ? "Pick which source is right; Zariya never overwrites the books on its own." : "Making a bill or receipt puts a draft in the WhatsApp inbox for your approval before anything reaches the ERP."}</p>
              {d.findings[k].map((f) => <FindingCard key={f.id} f={f} onDone={ins.reload} canAct={can("approve")} />)}
            </>}
        </section>
      ) : (
        <section className="panel overflow-x-auto p-5">
          <div className="mb-4 flex flex-wrap gap-4 text-sm">
            {(["A", "B", "C", "D"] as const).map((g) => <span key={g} className="flex items-center gap-1.5"><Grade g={g} /> <span className="num">{c.grades[g] ?? 0}</span> customers</span>)}
          </div>
          <p className="mb-3 text-sm text-muted">A 0–100 score computed in code from days to pay, overdue amount, promises kept or broken and credit-limit use. Select a customer to see why.</p>
          <table className="tbl">
            <thead><tr><th>Customer</th><th>Grade</th><th className="text-right">Score</th><th className="text-right">Udhaar</th><th className="text-right">Overdue</th><th className="text-right">Avg days to pay</th><th className="text-right">Promises kept / broken</th></tr></thead>
            <tbody>
              {d.credit.map((x) => (
                <Fragment key={x.party_id}>
                  <tr className="cursor-pointer hover:bg-paper" onClick={() => setOpen(open === x.party_id ? null : x.party_id)} aria-expanded={open === x.party_id}>
                    <td><span className="font-medium">{x.party}</span>{x.area && <span className="block text-xs text-faint">{x.area}</span>}</td>
                    <td><Grade g={x.grade} /></td><td className="num text-right">{x.score}</td><td className="num text-right">{rs(x.outstanding)}</td>
                    <td className="num text-right">{rs(x.overdue)}{x.oldest_overdue_days ? <span className="block text-xs text-faint">{x.oldest_overdue_days} din</span> : null}</td>
                    <td className="num text-right">{x.avg_days_to_pay ?? "–"}</td><td className="num text-right">{x.promises.kept} / {x.promises.broken}</td>
                  </tr>
                  {open === x.party_id && (
                    <tr><td colSpan={7} className="bg-paper">
                      <ul className="space-y-0.5 text-sm">{x.reasons.map((rr, i) => <li key={i}><b className={`num ${rr.points < 0 ? "text-khata" : "text-green"}`}>{rr.points > 0 ? "+" : ""}{rr.points}</b> {rr.text}</li>)}</ul>
                      {x.promise_log.map((p, i) => <p key={i} className="mt-1 text-xs text-muted">Promise {p.status}: said {p.said_on}, due {p.due}: “{p.raw}”</p>)}
                    </td></tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
