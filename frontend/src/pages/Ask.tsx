import { useEffect, useRef, useState } from "react";
import { Bars } from "../components/charts";
import { Parchi, type Proposal } from "../components/Parchi";
import { PageHead } from "../components/ui";
import { api } from "../lib/api";
import { erpName } from "../lib/fmt";

type Step = { step: number; type: string; tool?: string; args?: Record<string, unknown>; risk?: string; ok?: boolean; result?: string; policy?: string; planner?: string; ms?: number };
type Answer = { answer: string; trace?: Step[]; chart?: { labels: string[]; values: number[]; unit?: string; label_name?: string } | null;
  cites?: ({ url?: string; label?: string } | string)[]; proposals?: Proposal[]; blocked?: { layer: string; reason: string } | null; erps?: string[];
  model?: string; verified_numbers?: boolean; ms?: number; tools_used?: string[] };
type Turn = { q: string; a?: Answer; err?: string };

const STARTERS = ["sab se zyada udhaar kis pe hai?", "agle hafte kitna paisa aayega?", "Rashid ko 20000 udhaar dun?", "is mahine kaunsa item sab se zyada bika?",
  "stock kitna bacha hai?", "Odoo aur ERPNext mein udhaar ka farq?"];

export default function Ask() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [turns]);

  async function ask(question: string) {
    if (!question.trim() || busy) return;
    setQ(""); setBusy(true);
    setTurns((t) => [...t, { q: question }]);
    try {
      const a = await api<Answer>("POST", "/api/agent", { question });
      setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, a } : x)));
    } catch (e: any) {
      setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, err: e.message } : x)));
    } finally { setBusy(false); }
  }

  return (
    <>
      <PageHead title="Apne business se poochain" sub="Ask in Roman Urdu, Urdu or English. Zariya reads your ERPs (it never changes them from here), and every number is computed in code, not guessed by the AI." />
      <div className="mx-auto max-w-3xl">
        {turns.length === 0 && (
          <div className="flex flex-wrap gap-2">
            {STARTERS.map((s) => <button key={s} className="rounded-full border border-line bg-white px-3.5 py-1.5 text-sm hover:border-green" onClick={() => ask(s)}>{s}</button>)}
          </div>
        )}
        <div className="space-y-8">
          {turns.map((t, i) => (
            <div key={i} className="space-y-3">
              <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-tr-sm bg-ink px-4 py-2 text-white">{t.q}</p>
              {t.err ? <p role="alert" className="text-khata">{t.err}</p> : !t.a ? <span className="inline-flex items-center gap-2 text-muted"><span className="spin" />Soch raha hoon…</span> : (
                <div className={`panel p-5 ${t.a.blocked ? "border-[#efc9c5]" : ""}`}>
                  <p className="font-display text-[1.2rem] font-semibold leading-snug">{t.a.answer}</p>
                  {t.a.blocked && <p className="mt-2 text-sm text-khata">Stopped by the {t.a.blocked.layer} guardrail: {t.a.blocked.reason}</p>}
                  {t.a.chart && t.a.chart.labels?.length > 0 && <Bars chart={t.a.chart} title={t.a.chart.label_name ? `By ${t.a.chart.label_name.toLowerCase()}` : undefined} />}
                  {(t.a.cites || []).length > 0 && (
                    <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-sm">
                      <span className="text-muted">Sources:</span>
                      {t.a.cites!.slice(0, 8).map((c, j) => typeof c === "string" ? <span key={j} className="text-muted">{c}</span>
                        : <a key={j} href={c.url} target="_blank" rel="noopener">{c.label || "record"}</a>)}
                    </p>
                  )}
                  {(t.a.proposals || []).length > 0 && (
                    <div className="mt-5 space-y-5"><p className="text-sm text-muted">Drafted for your approval (not written yet):</p>{t.a.proposals!.map((p) => <Parchi key={p.id} p={p} />)}</div>
                  )}
                  {(t.a.trace || []).length > 0 && (
                    <details className="mt-4 text-sm">
                      <summary className="cursor-pointer text-muted">How I got this ({t.a.trace!.length} step{t.a.trace!.length > 1 ? "s" : ""}{t.a.erps?.length ? ` · ${t.a.erps.map(erpName).join(", ")}` : ""}{t.a.ms ? ` · ${(t.a.ms / 1000).toFixed(1)} s` : ""})</summary>
                      <ol className="mt-2 space-y-2 border-l-2 border-line pl-4">
                        {t.a.trace!.map((s) => (
                          <li key={s.step}>
                            <span className="font-semibold">{s.tool || s.type}</span>
                            {s.risk && <span className={`tag ml-2 ${s.risk === "read" ? "" : "tag-warn"}`}>{s.risk}</span>}
                            {s.policy && s.policy !== "allowed" && <span className="tag tag-bad ml-1">{s.policy}</span>}
                            {s.args && Object.keys(s.args).length > 0 && <span className="ml-2 text-xs text-faint">{JSON.stringify(s.args)}</span>}
                            {s.result && <p className="mt-0.5 text-muted">{s.result.length > 260 ? s.result.slice(0, 260) + "…" : s.result}</p>}
                          </li>
                        ))}
                      </ol>
                      <p className="mt-2 text-xs text-faint">Planner: {t.a.model || "rules"}{t.a.verified_numbers ? " · every number checked against the tool results" : ""}</p>
                    </details>
                  )}
                </div>
              )}
            </div>
          ))}
          <div ref={end} />
        </div>
        <form className="sticky bottom-4 mt-8 flex gap-2 rounded-xl border border-line bg-white p-2 shadow-lg" onSubmit={(e) => { e.preventDefault(); ask(q); }}>
          <input className="flex-1 rounded-lg px-3 py-2 outline-none" placeholder="sab se zyada udhaar kis pe hai?" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Your question" />
          <button className="btn btn-primary" disabled={busy || !q.trim()}>Ask</button>
        </form>
      </div>
    </>
  );
}
