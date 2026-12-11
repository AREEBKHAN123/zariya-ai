import { useState } from "react";
import { Link } from "react-router-dom";
import { ActionButton, Empty, ErrorNote, Grade, PageHead, Panel, Spinner, useLoad } from "../components/ui";
import { api } from "../lib/api";
import { rs, when } from "../lib/fmt";
import { useSession } from "../session";

type Rec = { id: string; status: string; kind: string; party: string; grade?: string; outstanding: number; overdue: number; days?: number; text: string; why?: string[];
  sent_at?: string; delivery?: string; delivery_status?: string; reply?: { text: string }; reply_promise?: { status: string; due: string; amount?: number } };
type Forecast = { days: { date: string; expected: number; lines: { party: string; amount: number; why: string }[] }[] };
const DELIVERY: Record<string, string> = { simulated: "in-app outbox (simulated)", owner_test: "your own WhatsApp, as a test", live: "the customer's WhatsApp" };

function Draft({ r, onDone }: { r: Rec; onDone: () => void }) {
  const [text, setText] = useState(r.text);
  return (
    <article className="parchi">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><h3>{r.party}</h3>
          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-sm text-muted"><Grade g={r.grade} />
            {r.kind === "followup" ? <span className="tag tag-warn">promise missed</span> : <span className="tag">reminder</span>}
            {rs(r.overdue)} overdue{r.days ? `, ${r.days} din` : ""}</p></div>
        <span className="parchi-amt num">{rs(r.outstanding)}</span>
      </div>
      {r.why?.length ? <p className="mt-2 text-xs text-faint">{r.why.join(" · ")}</p> : null}
      <label className="mt-3 block"><span className="sr-only">Message to {r.party}</span>
        <textarea className="field min-h-24 bg-white text-sm" value={text} onChange={(e) => setText(e.target.value)} /></label>
      <div className="mt-3 flex flex-wrap gap-2">
        <ActionButton className="btn btn-go btn-sm" run={async () => { await api("POST", `/api/recovery/${r.id}/decide`, { decision: "approve", text }); onDone(); }}>Approve and send</ActionButton>
        <ActionButton className="btn btn-danger btn-sm" run={async () => { await api("POST", `/api/recovery/${r.id}/decide`, { decision: "reject" }); onDone(); }}>Don't send</ActionButton>
      </div>
    </article>
  );
}

function Sent({ r, onDone }: { r: Rec; onDone: () => void }) {
  const [reply, setReply] = useState("");
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2"><b>{r.party}</b><span className="text-xs text-faint">{when(r.sent_at)} · {DELIVERY[r.delivery || "simulated"] || r.delivery}{r.delivery_status ? ` · ${r.delivery_status}` : ""}</span></div>
      {r.reply ? (
        <p className="mt-1 text-sm">Reply: “{r.reply.text}”{r.reply_promise
          ? <span className={`tag ml-2 ${r.reply_promise.status === "broken" ? "tag-bad" : r.reply_promise.status === "kept" ? "tag-good" : "tag-warn"}`}>promise {r.reply_promise.status}, due {r.reply_promise.due}{r.reply_promise.amount ? `, ${rs(r.reply_promise.amount)}` : ""}</span>
          : <span className="ml-2 text-xs text-muted">no promise in the reply</span>}</p>
      ) : (
        <form className="mt-2 flex gap-2" onSubmit={async (e) => { e.preventDefault(); if (!reply.trim()) return; await api("POST", `/api/recovery/${r.id}/reply`, { text: reply }); onDone(); }}>
          <input className="field text-sm" placeholder="Customer's reply, e.g. Jumma ko 20000 de dunga" value={reply} onChange={(e) => setReply(e.target.value)} aria-label={`Reply from ${r.party}`} />
          <button className="btn btn-quiet btn-sm">Save reply</button>
        </form>
      )}
    </li>
  );
}

export default function Recovery() {
  const { biz } = useSession();
  const rec = useLoad<{ items: Rec[] }>("/api/recovery");
  const fc = useLoad<Forecast>("/api/forecast");
  const [report, setReport] = useState("");
  const [msg, setMsg] = useState("");
  const drafts = (rec.data?.items || []).filter((r) => r.status === "draft");
  const sent = (rec.data?.items || []).filter((r) => r.status === "sent");
  const delivery = biz?.settings?.customer_delivery || "simulated";

  return (
    <>
      <PageHead title="Udhaar recovery" sub="Polite Roman Urdu reminders for overdue customers and broken promises, with the amount taken from your books. Nothing is sent until you approve each one."
        actions={<ActionButton className="btn btn-primary" run={async () => { const d = await api<{ drafts: Rec[] }>("POST", "/api/recovery/drafts"); setMsg(d.drafts.length ? `${d.drafts.length} new drafts.` : "No new drafts: every overdue customer already has a recent reminder."); rec.reload(); }}>Draft reminders</ActionButton>} />
      <p className="mb-6 text-sm text-muted">Approved reminders go to <b className="text-ink">{DELIVERY[delivery]}</b>. <Link to="/settings">Change</Link></p>
      {msg && <p className="mb-4 text-sm text-green">{msg}</p>}
      <ErrorNote>{rec.error}</ErrorNote>
      <div className="grid gap-8 xl:grid-cols-[1.2fr_1fr]">
        <div className="space-y-6">
          {rec.loading && !rec.data ? <Spinner /> : drafts.length ? drafts.map((r) => <Draft key={r.id} r={r} onDone={rec.reload} />)
            : <Empty title="No drafts waiting">Press “Draft reminders”. Zariya picks the most overdue customers and anyone who broke a promise.</Empty>}
          {sent.length > 0 && (
            <Panel title="Sent, waiting for a reply"><ul className="divide-y divide-line-2">{sent.slice(0, 20).map((r) => <Sent key={r.id} r={r} onDone={rec.reload} />)}</ul></Panel>
          )}
        </div>
        <div className="space-y-6">
          <Panel title="Subah ki report" aside={<span className="flex gap-2">
            <ActionButton className="btn btn-quiet btn-sm" run={async () => setReport((await api<{ text: string }>("GET", "/api/report/morning")).text)}>Preview</ActionButton>
            <ActionButton className="btn btn-primary btn-sm" run={async () => { const d = await api<{ report: { text: string }; message: { whatsapp?: { status: string }[] } }>("POST", "/api/report/morning/send"); setReport(d.report.text); setMsg(d.message.whatsapp?.length ? `Report sent to ${d.message.whatsapp.length} owner WhatsApp number(s).` : "Report saved to the in-app outbox."); }}>Send now</ActionButton></span>}>
            <p className="text-sm text-muted">Goes out every day at 8:00 Pakistan time (Amazon EventBridge Scheduler), to the owner's linked WhatsApp. Every number is computed from your data.</p>
            {report && <pre className="mt-3 whitespace-pre-wrap rounded-md bg-paper p-3 font-sans text-sm leading-relaxed">{report}</pre>}
          </Panel>
          <Panel title="Agle 7 din ki wasooli">
            {fc.loading && !fc.data ? <Spinner /> : (
              <ul className="divide-y divide-line-2 text-sm">
                {(fc.data?.days || []).map((d) => (
                  <li key={d.date} className="py-2">
                    <details><summary className="flex cursor-pointer justify-between"><span>{new Date(d.date).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}</span><span className="num font-semibold">{rs(d.expected)}</span></summary>
                      <ul className="mt-1 space-y-0.5 text-xs text-muted">{d.lines.slice(0, 5).map((l, i) => <li key={i}>{l.party}: {rs(l.amount)} ({l.why})</li>)}</ul></details>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-2 text-xs text-faint">An estimate from tracked promises and each customer's payment history; not a guarantee.</p>
          </Panel>
        </div>
      </div>
    </>
  );
}
