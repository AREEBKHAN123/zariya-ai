import { Link } from "react-router-dom";
import { Spark } from "../components/charts";
import { Parchi, type Proposal } from "../components/Parchi";
import { Empty, ErrorNote, PageHead, Spinner, useLoad } from "../components/ui";
import { rs } from "../lib/fmt";
import { useSession } from "../session";

type Report = { date: string; for_day: string; text: string; numbers: { sales: number; cash_in: number; invoices: number; avg7_sales: number;
  promises_due: number; leakage: number; mismatch: number; pending_approvals: number; recovery_drafts: number; top_udhaar: { party: string; outstanding: number }[] } };
type Money = { total: number; parts: { key: string; label: string; amount: number; count: number }[]; overdue_udhaar: number };
type Insights = { empty?: boolean; as_of: string; summary: { credit: { customers: number; outstanding: number; overdue: number; grades: Record<string, number>; broken_promises: number };
  reconcile: { leakage: number; leakage_amount: number; mismatch: number; payment_not_in_books: number; payment_not_in_books_amount: number } };
  daily: Record<string, { sales: number }> };
type Forecast = { days: { date: string; expected: number }[] };

function Row({ mark, label, note, value, tone, to }: { mark?: string; label: string; note?: string; value: string; tone?: "bad" | "good"; to?: string }) {
  const body = (
    <>
      <span className="mark">{mark}</span>
      <span><span className="font-medium">{label}</span>{note && <span className="block text-sm text-muted">{note}</span>}</span>
      <span className={`num font-display text-xl font-bold ${tone === "bad" ? "text-khata" : tone === "good" ? "text-green" : ""}`}>{value}</span>
    </>
  );
  return to ? <Link to={to} className="ledger-row text-ink no-underline hover:bg-paper/60">{body}</Link> : <div className="ledger-row">{body}</div>;
}

export default function Home() {
  const { biz, liveErps } = useSession();
  const rep = useLoad<Report>("/api/report/morning");
  const money = useLoad<Money>("/api/money-found");
  const ins = useLoad<Insights>("/api/insights");
  const fc = useLoad<Forecast>("/api/forecast");
  const props = useLoad<{ proposals: Proposal[] }>("/api/sync/proposals");
  const pending = (props.data?.proposals || []).filter((p) => p.status === "pending");
  const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

  if (ins.loading && !ins.data) return <Spinner label="Khata khol raha hoon…" />;
  const empty = !ins.data || ins.data.empty;
  const n = rep.data?.numbers;
  const c = ins.data?.summary?.credit;
  const r = ins.data?.summary?.reconcile;
  const trend = n && n.avg7_sales ? (n.sales - n.avg7_sales) / n.avg7_sales : null;
  const daily = Object.entries(ins.data?.daily || {}).slice(-30).map(([date, v]) => ({ date, value: v.sales }));
  const week = (fc.data?.days || []).reduce((a, d) => a + d.expected, 0);

  return (
    <>
      <PageHead title="Aaj ka khata" sub={<>{today} · {biz?.business}{ins.data?.as_of && <> · data up to {ins.data.as_of}</>}</>}
        actions={<Link to="/whatsapp" className="btn btn-primary">Open WhatsApp inbox</Link>} />
      <ErrorNote>{ins.error || rep.error}</ErrorNote>

      {empty ? (
        <Empty title="Your khata is empty"
          action={<div className="flex justify-center gap-2"><Link className="btn btn-primary" to="/migrate">Bring in your old data</Link>
            {!liveErps.length && <Link className="btn btn-quiet" to="/erps">Connect an ERP</Link>}</div>}>
          Upload your Excel books, a WhatsApp chat export or parchi photos. Zariya cleans them and shows you a plan before anything is written.
        </Empty>
      ) : (
        <div className="grid gap-6 xl:grid-cols-[1.35fr_1fr]">
          <div className="space-y-6">
            <div className="ledger" aria-label="Today's ledger">
              <Row mark="1" label="Kal ki sale" value={rs(n?.sales)} to="/ask"
                note={`${n?.invoices ?? 0} bills${trend !== null ? ` · ${trend >= 0 ? "+" : ""}${Math.round(trend * 100)}% vs 7-day average` : ""}`} />
              <Row mark="2" label="Kal wasooli" note="Cash and online payments received" value={rs(n?.cash_in)} tone="good" />
              <Row mark="3" label="Kul udhaar" note={`${rs(c?.overdue)} overdue · ${c?.customers ?? 0} customers`} value={rs(c?.outstanding)} to="/insights?k=credit" />
              <Row mark="4" label="Maal gaya, bill nahi bana" note={`${r?.leakage ?? 0} deliveries found only in WhatsApp`} value={rs(r?.leakage_amount)} tone="bad" to="/insights" />
              <Row mark="5" label="Paisa aaya, receipt nahi" note={`${r?.payment_not_in_books ?? 0} payments missing from the books`} value={rs(r?.payment_not_in_books_amount)} tone="bad" to="/insights?k=payment_not_in_books" />
              <Row mark="6" label="Agle 7 din ki wasooli (andaza)" note="From promises and each customer's payment history" value={rs(week)} to="/recovery" />
              <Row mark="7" label="Aaj ke waade" note={`${c?.broken_promises ?? 0} promises broken so far`} value={String(n?.promises_due ?? 0)} to="/recovery" />
            </div>

            {money.data && money.data.total > 0 && (
              <section className="panel p-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2>Paisa Mila</h2>
                  <span className="num font-display text-3xl font-bold text-green">{rs(money.data.total)}</span>
                </div>
                <p className="mt-1 text-sm text-muted">Money Zariya found that your books did not show. Every rupee links to its WhatsApp line or Excel row.</p>
                <ul className="mt-3 divide-y divide-line-2">
                  {money.data.parts.filter((p) => p.amount).map((p) => (
                    <li key={p.key} className="flex justify-between gap-3 py-2 text-sm"><span>{p.label} <span className="text-faint">({p.count})</span></span><span className="num font-semibold">{rs(p.amount)}</span></li>
                  ))}
                </ul>
              </section>
            )}

            {daily.length > 1 && (
              <section className="panel p-5">
                <h2>Roz ki sale</h2>
                <p className="mb-3 text-sm text-muted">Last {daily.length} days, from your books.</p>
                <Spark series={daily} />
              </section>
            )}
          </div>

          <div className="space-y-6">
            <section>
              <div className="mb-3 flex items-baseline justify-between">
                <h2>Aap ki approval</h2>
                <Link to="/whatsapp" className="text-sm font-semibold">{pending.length ? `All ${pending.length}` : "Inbox"}</Link>
              </div>
              {props.loading && !props.data ? <Spinner /> : pending.length ? (
                <div className="space-y-5 pt-2">{pending.slice(0, 3).map((p) => <Parchi key={p.id} p={p} compact onDone={props.reload} />)}</div>
              ) : <Empty title="Nothing waiting">New WhatsApp entries and parchi photos from your staff show up here.</Empty>}
            </section>
            {rep.data && (
              <section className="panel p-5">
                <div className="flex items-baseline justify-between"><h2>Subah ki report</h2><Link to="/recovery" className="text-sm font-semibold">Send to WhatsApp</Link></div>
                <pre className="mt-3 whitespace-pre-wrap font-sans text-sm leading-relaxed text-ink-2">{rep.data.text}</pre>
              </section>
            )}
          </div>
        </div>
      )}
    </>
  );
}
