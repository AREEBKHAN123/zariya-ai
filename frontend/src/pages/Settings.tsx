import { useEffect, useState } from "react";
import { ErrorNote, PageHead, Panel } from "../components/ui";
import { api } from "../lib/api";
import { useSession } from "../session";

type S = Record<string, any>;

function Toggle({ id, label, note, checked, onChange, disabled }: { id: string; label: string; note: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start justify-between gap-4 py-3">
      <span><span className="font-medium">{label}</span><span className="block text-sm text-muted">{note}</span></span>
      <input id={id} type="checkbox" role="switch" className="mt-1 h-5 w-9 shrink-0 cursor-pointer accent-[#0f9e6e]" checked={checked} onChange={(e) => onChange(e.target.checked)} disabled={disabled} />
    </label>
  );
}

export default function Settings() {
  const { biz, can, reload } = useSession();
  const [s, setS] = useState<S>(biz?.settings || {});
  const [name, setName] = useState(biz?.business || "");
  const [city, setCity] = useState(biz?.city || "");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const edit = can("settings");
  useEffect(() => { setS(biz?.settings || {}); }, [biz]);
  const set = (k: string, v: unknown) => setS({ ...s, [k]: v });

  async function save() {
    setBusy(true); setErr(""); setMsg("");
    try {
      const { blocked_tools: _b, ...settings } = s;
      await api("PUT", "/api/settings", { name, city, settings });
      await reload();
      setMsg("Saved. The change is in the audit log.");
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }

  return (
    <>
      <PageHead title="Settings" sub={edit ? "Every change is saved to the audit log with the before and after values." : "Only owners can change settings."} />
      <div className="grid max-w-5xl gap-6 lg:grid-cols-2">
        <Panel title="Business">
          <div className="space-y-4">
            <div><label className="label" htmlFor="n">Business name</label><input id="n" className="field" value={name} onChange={(e) => setName(e.target.value)} disabled={!edit} /></div>
            <div><label className="label" htmlFor="c">City</label><input id="c" className="field" value={city} onChange={(e) => setCity(e.target.value)} disabled={!edit} /></div>
            <p className="text-sm text-muted">Your Zariya Network code: <b className="num text-ink">{biz?.network_code}</b>. A supplier or customer on Zariya can use it to match books with you, only if you both agree.</p>
          </div>
        </Panel>
        <Panel title="Approvals and safety">
          <div className="divide-y divide-line-2">
            <Toggle id="shadow" label="Shadow mode" note="Every WhatsApp entry waits for your approval. Payments always do, whatever this says." checked={!!s.shadow_mode} onChange={(v) => set("shadow_mode", v)} disabled={!edit} />
            <Toggle id="risk" label="Udhaar risk alerts" note="Warn before a new credit sale to a C or D grade customer." checked={!!s.risk_alerts} onChange={(v) => set("risk_alerts", v)} disabled={!edit} />
            <div className="py-3">
              <label className="label" htmlFor="th">Large entry limit (Rs)</label>
              <input id="th" className="field num max-w-48" type="number" min={0} step={1000} value={s.approval_threshold ?? 100000} onChange={(e) => set("approval_threshold", Number(e.target.value))} disabled={!edit} />
              <p className="mt-1 text-sm text-muted">Entries above this need a second, explicit confirmation.</p>
            </div>
            <div className="py-3">
              <label className="label" htmlFor="ct">Credit terms (days)</label>
              <input id="ct" className="field num max-w-32" type="number" min={1} max={120} value={s.credit_terms_days ?? 15} onChange={(e) => set("credit_terms_days", Number(e.target.value))} disabled={!edit} />
            </div>
          </div>
        </Panel>
        <Panel title="WhatsApp">
          <div className="divide-y divide-line-2">
            <Toggle id="notify" label="Send staff entries to my WhatsApp" note="With Approve and Reject buttons, so you can decide from your phone." checked={s.whatsapp_notify_owner !== false} onChange={(v) => set("whatsapp_notify_owner", v)} disabled={!edit} />
            <fieldset className="py-3">
              <legend className="label">Where approved customer reminders go</legend>
              {[["simulated", "In-app outbox only", "Nothing leaves Zariya. Good for trying things out."],
                ["owner_test", "My own WhatsApp, as a test", "You receive each reminder labelled with the customer it was meant for."],
                ["live", "The customer's WhatsApp", "Sent to the customer's number after you approve each one."]].map(([v, l, n]) => (
                <label key={v} className="flex cursor-pointer items-start gap-2.5 py-1.5">
                  <input type="radio" name="delivery" className="mt-1.5 accent-[#0f9e6e]" checked={(s.customer_delivery || "simulated") === v} onChange={() => set("customer_delivery", v)} disabled={!edit} />
                  <span><span className="font-medium">{l}</span><span className="block text-sm text-muted">{n}</span></span>
                </label>
              ))}
            </fieldset>
          </div>
        </Panel>
        <Panel title="Zariya Agent and network">
          <div className="divide-y divide-line-2">
            <Toggle id="net" label="Zariya Network" note="Allow linking books with suppliers and customers on Zariya. Each link still needs both owners' consent." checked={!!s.network_sharing} onChange={(v) => set("network_sharing", v)} disabled={!edit} />
            <div className="py-3">
              <label className="label" htmlFor="steps">Agent steps per question</label>
              <input id="steps" className="field num max-w-24" type="number" min={1} max={10} value={s.agent_max_steps ?? 6} onChange={(e) => set("agent_max_steps", Number(e.target.value))} disabled={!edit} />
            </div>
          </div>
        </Panel>
      </div>
      {edit && (
        <div className="mt-6 flex items-center gap-3">
          <button className="btn btn-primary" disabled={busy} onClick={save}>{busy && <span className="spin" />}Save changes</button>
          {msg && <span className="text-sm text-green">{msg}</span>}
          <ErrorNote>{err}</ErrorNote>
        </div>
      )}
    </>
  );
}
