import { useState } from "react";
import { ErrorNote, PageHead, Seg, Spinner, useLoad } from "../components/ui";

type A = { id: string; at: string; actor: string; action: string; detail: Record<string, unknown> };
type G = { at: string; layer: string; reason: string; actor?: string; source?: string; text?: string };
type L = { id: string; what: string };

const LABEL: Record<string, string> = {
  "sync.approve.erp_write": "Entry approved and written", "sync.reject": "Entry rejected", "migration.approve": "Migration approved", "migration.reject": "Migration rejected",
  "message.sent": "Message sent", "recovery.approve": "Reminder approved", "recovery.reject": "Reminder rejected", "settings.update": "Settings changed",
  "erp.credentials_saved": "ERP login saved", "ask.read": "Question answered", "finding.decide": "Finding decided", "whatsapp.number_linked": "WhatsApp number linked",
  "team.member_added": "Team member added", "team.invite_created": "Invite created",
};

export default function Audit() {
  const [tab, setTab] = useState<"audit" | "guard">("audit");
  const audit = useLoad<{ audit: A[] }>("/api/audit");
  const guard = useLoad<{ events: G[]; layers: L[] }>(tab === "guard" ? "/api/guardrails/events" : null, [tab]);

  return (
    <>
      <PageHead title="Audit log" sub="Every approval, ERP write, message and question, with who did it and when. Nothing here can be edited or deleted." />
      <div className="mb-4"><Seg label="Log" value={tab} onChange={setTab} options={[["audit", "Activity"], ["guard", "Guardrail blocks"]]} /></div>
      {tab === "audit" ? (
        <section className="panel overflow-x-auto p-2">
          <ErrorNote>{audit.error}</ErrorNote>
          {audit.loading && !audit.data ? <div className="p-4"><Spinner /></div> : (
            <table className="tbl">
              <thead><tr><th>When</th><th>Who</th><th>What</th><th>Details</th></tr></thead>
              <tbody>{(audit.data?.audit || []).map((a) => (
                <tr key={a.id}>
                  <td className="num whitespace-nowrap text-xs">{a.at.replace("T", " ").slice(0, 16)}</td>
                  <td className="max-w-48 break-words text-xs">{a.actor}</td>
                  <td><span className="font-medium">{LABEL[a.action] || a.action}</span></td>
                  <td className="max-w-md break-words text-xs text-muted">{JSON.stringify(a.detail).slice(0, 240)}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </section>
      ) : (
        <section className="space-y-6">
          {guard.loading && !guard.data ? <Spinner /> : (
            <>
              <div className="panel p-5">
                <h2>Nine layers between a message and your ERP</h2>
                <ol className="mt-3 grid gap-x-6 gap-y-2 text-sm md:grid-cols-2">
                  {(guard.data?.layers || []).map((l, i) => <li key={l.id || i}><b>{i + 1}. {l.id.replace(/-/g, " ")}</b> <span className="text-muted">{l.what}</span></li>)}
                </ol>
              </div>
              <div className="panel overflow-x-auto p-2">
                {(guard.data?.events || []).length === 0 ? <p className="p-4 text-sm text-muted">No blocks yet. Try asking the agent to delete all customers.</p> : (
                  <table className="tbl"><thead><tr><th>When</th><th>Layer</th><th>Why</th><th>Text (phone numbers masked)</th></tr></thead>
                    <tbody>{guard.data!.events.map((g, i) => (
                      <tr key={i}><td className="num whitespace-nowrap text-xs">{g.at.replace("T", " ").slice(0, 16)}</td><td><span className="tag tag-bad">{g.layer}</span></td>
                        <td className="text-sm">{g.reason}</td><td className="max-w-md text-xs text-muted">{g.text}</td></tr>
                    ))}</tbody></table>
                )}
              </div>
            </>
          )}
        </section>
      )}
    </>
  );
}
