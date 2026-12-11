import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Parchi, type Proposal } from "../components/Parchi";
import { Empty, ErrorNote, PageHead, Seg, Spinner, useLoad } from "../components/ui";
import { api, uploadFile } from "../lib/api";
import { when } from "../lib/fmt";
import { useSession } from "../session";

type Reply = { kind: string; text: string; buttons?: { id: string; title: string }[] };
type Msg = { who: "me" | "them"; text: string; buttons?: { id: string; title: string }[]; at: number };
type Status = { configured: boolean; display_number: string; linked_numbers: number; owner_numbers: number; customer_delivery: string };
type Out = { id: string; channel: string; kind: string; to: { name: string; phone?: string }; text: string; status: string; at: string; error?: string; buttons?: string[] };
type Trust = { approved: number; edited: number; rejected: number; decisions: number; score: number; autopilot_eligible: boolean };

const QUICK = ["Rashid ko 10 Dalda 1500 wale diye, 2000 cash mila", "Haji Akram se 15000 wasool hue", "Bilal Store ko 2 ctn chai 4700 wali bheji", "pending", "sab se zyada udhaar kis pe hai?", "report"];

function Phone({ onChange }: { onChange: () => void }) {
  const { biz } = useSession();
  const [as, setAs] = useState<"owner" | "staff">(biz?.role === "staff" ? "staff" : "owner");
  const [thread, setThread] = useState<Msg[]>([{ who: "them", at: Date.now(), text: "Assalam o Alaikum! Entry, parchi ki photo ya sawal bhejein. \"madad\" likh kar menu dekhein." }]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [thread]);

  async function send(body: Record<string, string>, shown: string) {
    setThread((t) => [...t, { who: "me", text: shown, at: Date.now() }]);
    setBusy(true);
    try {
      const out = await api<{ replies: Reply[] }>("POST", "/api/whatsapp/simulate", { ...body, as });
      setThread((t) => [...t, ...out.replies.filter((r) => r.kind !== "template").map((r) => ({ who: "them" as const, text: r.text, buttons: r.buttons, at: Date.now() }))]);
      onChange();
    } catch (e: any) {
      setThread((t) => [...t, { who: "them", text: `⚠️ ${e.message}`, at: Date.now() }]);
    } finally { setBusy(false); }
  }

  return (
    <section aria-label="WhatsApp simulator" className="flex h-[640px] flex-col overflow-hidden rounded-[22px] border-[6px] border-ink bg-[#efeae2] shadow-xl">
      <div className="flex items-center gap-3 bg-[#075e54] px-4 py-3 text-white">
        <img src="/favicon-64.png" alt="" className="h-8 w-8 rounded-full bg-white p-0.5" />
        <div className="min-w-0 flex-1"><p className="font-semibold leading-tight">Zariya AI</p><p className="text-xs text-white/70">simulator · nothing leaves AWS</p></div>
        {biz?.role !== "staff" && (
          <select aria-label="Send as" value={as} onChange={(e) => setAs(e.target.value as "owner" | "staff")} className="rounded bg-white/15 px-1.5 py-1 text-xs">
            <option value="owner" className="text-ink">as owner</option><option value="staff" className="text-ink">as staff</option>
          </select>
        )}
      </div>
      <div className="flex-1 space-y-2 overflow-y-auto px-3 py-3" aria-live="polite">
        {thread.map((m, i) => (
          <div key={i} className={`bubble ${m.who === "me" ? "bubble-me" : "bubble-them"}`}>
            {m.text}
            {m.buttons && (
              <div className="mt-2 grid gap-1 border-t border-line-2 pt-1.5">
                {m.buttons.map((b) => (
                  <button key={b.id} className="rounded py-1 text-sm font-semibold text-[#027eb5] hover:bg-line-2" disabled={busy}
                    onClick={() => send({ button_id: b.id }, b.title)}>{b.title}</button>
                ))}
              </div>
            )}
          </div>
        ))}
        {busy && <div className="bubble bubble-them"><span className="spin" /></div>}
        <div ref={end} />
      </div>
      <div className="flex gap-1.5 overflow-x-auto px-2 pb-1.5">
        {QUICK.filter((q) => as === "owner" || !["pending", "report", "sab se zyada udhaar kis pe hai?"].includes(q)).map((q) => (
          <button key={q} className="shrink-0 rounded-full bg-white px-2.5 py-1 text-xs shadow-sm hover:bg-line-2" onClick={() => send({ text: q }, q)} disabled={busy}>{q}</button>
        ))}
      </div>
      <form className="flex items-center gap-2 bg-[#f0f2f5] px-2 py-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { send({ text }, text); setText(""); } }}>
        <label className="cursor-pointer rounded-full p-2 hover:bg-line" title="Send a parchi photo">
          <input type="file" accept=".png,.jpg,.jpeg,.webp" className="sr-only" disabled={busy} onChange={async (e) => {
            const f = e.target.files?.[0]; e.target.value = "";
            if (!f) return;
            try { const key = await uploadFile(f); await send({ photo_key: key }, `📷 ${f.name}`); } catch (err: any) { setThread((t) => [...t, { who: "them", text: `⚠️ ${err.message}`, at: Date.now() }]); }
          }} />
          <span aria-hidden="true">📎</span><span className="sr-only">Attach parchi photo</span>
        </label>
        <input className="flex-1 rounded-full border-0 bg-white px-4 py-2 text-sm" placeholder="Message" value={text} onChange={(e) => setText(e.target.value)} aria-label="Message" />
        <button className="rounded-full bg-[#00a884] px-3.5 py-2 text-sm font-semibold text-white" disabled={busy}>Send</button>
      </form>
    </section>
  );
}

export default function WhatsApp() {
  const { can } = useSession();
  const [view, setView] = useState<"queue" | "sent">("queue");
  const st = useLoad<Status>("/api/whatsapp/status");
  const props = useLoad<{ proposals: Proposal[] }>("/api/sync/proposals");
  const trust = useLoad<Trust>(can("approve") ? "/api/trust" : null);
  const out = useLoad<{ messages: Out[] }>(view === "sent" && can("approve") ? "/api/whatsapp/messages" : null, [view]);
  const all = (props.data?.proposals || []).filter((p) => p.id !== "-");
  const pending = all.filter((p) => p.status === "pending");
  const done = all.filter((p) => p.status !== "pending" && p.status !== "ignored").slice(0, 6);
  const refresh = () => { props.reload(); trust.reload(); if (view === "sent") out.reload(); };

  return (
    <>
      <PageHead title="WhatsApp inbox" sub="Staff send entries and parchi photos on WhatsApp. Each becomes a draft here and on the owner's phone. Nothing reaches the ERP until the owner approves." />
      {st.data && (
        <div className={`mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${st.data.configured ? "border-[#bfe6d6] bg-green-wash" : "border-line bg-white"}`}>
          <p>
            {st.data.configured
              ? <>Real WhatsApp is on: <b className="num">{st.data.display_number || "Zariya number"}</b>. {st.data.linked_numbers} numbers linked to this business ({st.data.owner_numbers} owner).</>
              : <>Real WhatsApp is not connected yet, so the simulator below runs the same bot. <span className="text-muted">Setup: docs/WHATSAPP_SETUP.md.</span></>}
          </p>
          <Link to="/team" className="btn btn-quiet btn-sm">Link a WhatsApp number</Link>
        </div>
      )}
      <div className="grid gap-8 lg:grid-cols-[380px_1fr]">
        <Phone onChange={refresh} />
        <div>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <Seg label="Inbox view" value={view} onChange={setView} options={[["queue", `Approvals${pending.length ? ` (${pending.length})` : ""}`], ["sent", "Messages sent"]]} />
            {trust.data && (
              <p className="text-sm text-muted" title="Share of entries approved without changes">
                Trust score <b className="num text-ink">{Math.round(trust.data.score * 100)}%</b> over {trust.data.decisions} decisions
                {trust.data.autopilot_eligible ? " · autopilot ready for routine entries" : " · shadow mode"}
              </p>
            )}
          </div>
          <ErrorNote>{props.error}</ErrorNote>
          {view === "queue" ? (
            props.loading && !props.data ? <Spinner /> : (
              <div className="space-y-6 pt-2">
                {pending.length ? pending.map((p) => <Parchi key={p.id} p={p} onDone={refresh} />)
                  : <Empty title="Nothing waiting for approval">Send "Rashid ko 10 Dalda 1500 wale diye" from the simulator to see a draft appear.</Empty>}
                {done.length > 0 && (
                  <div className="space-y-4 pt-4">
                    <h3 className="text-muted">Recently decided</h3>
                    {done.map((p) => <Parchi key={p.id} p={p} compact />)}
                  </div>
                )}
              </div>
            )
          ) : (
            <div className="panel divide-y divide-line-2">
              {out.loading && !out.data ? <div className="p-4"><Spinner /></div> : (out.data?.messages || []).length === 0 ? (
                <p className="p-5 text-sm text-muted">No messages yet. Approved reminders, reports and bot replies are logged here with their delivery status.</p>
              ) : out.data!.messages.map((m) => (
                <div key={m.id} className="p-4">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-ink">To {m.to?.name}</span>
                    <span className="tag">{m.kind.replace(/_/g, " ")}</span>
                    <span className={`tag ${/fail|not deliv/.test(m.status) ? "tag-bad" : /simulated/.test(m.status) ? "" : "tag-good"}`}>{m.status}</span>
                    <span className="text-faint">{when(m.at)} · {m.channel === "whatsapp" ? "WhatsApp" : "in-app (simulated)"}</span>
                  </div>
                  <p className="mt-1.5 whitespace-pre-wrap text-sm">{m.text.length > 400 ? m.text.slice(0, 400) + "…" : m.text}</p>
                  {m.error && <p className="mt-1 text-xs text-khata">{m.error}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
