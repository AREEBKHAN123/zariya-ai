import { useState } from "react";
import { ErrorNote, PageHead } from "../components/ui";
import { api } from "../lib/api";
import { useSession, type Erp } from "../session";

const SECRETY = /secret|password|token|key/;
const HELP: Record<string, string> = {
  quickbooks: "developer.intuit.com: create an app, then the OAuth Playground gives the refresh token and realm id.",
  xero: "developer.xero.com: a Web app authorised on the Demo Company; tenant id comes from /connections.",
  zoho_books: "api-console.zoho.com: Self Client with scope ZohoBooks.fullaccess.all; organization id under Settings.",
  salesforce: "An External Client App with the Client Credentials flow and a run-as user.",
  dynamics_bc: "An Entra app registration with API.ReadWrite.All, registered inside Business Central.",
  tally: "TallyPrime with “acts as server” on port 9000, reached through a private tunnel URL.",
  sage: "developer.sage.com app on a UK, Ireland or Canada trial business.",
  dolibarr: "Your Dolibarr URL and a user's API key (Users > API key).",
  odoo: "Your Odoo URL, database name, login and an API key (Preferences > Account Security).",
  erpnext: "Your ERPNext URL and an API key + secret for a user (User > API Access).",
};

function Card({ e }: { e: Erp }) {
  const { can, refreshErps } = useSession();
  const [open, setOpen] = useState(false);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<"" | "save" | "test">("");
  const [out, setOut] = useState<{ ok: boolean; text: string } | null>(null);
  const on = e.connection === "connected";

  async function save(ev: React.FormEvent) {
    ev.preventDefault(); setBusy("save"); setOut(null);
    try {
      const r = await api<{ connection: string; missing?: string[]; health?: { error?: string } }>("POST", `/api/erps/${e.erp}/connect`, { credentials: vals });
      setOut(r.connection === "connected" ? { ok: true, text: "Connected. Zariya can read and write this ERP now." }
        : { ok: false, text: r.missing?.length ? `Still missing: ${r.missing.join(", ")}` : `The ERP said: ${r.health?.error || r.connection}` });
      setVals({}); await refreshErps();
    } catch (err: any) { setOut({ ok: false, text: err.message }); } finally { setBusy(""); }
  }
  async function test() {
    setBusy("test"); setOut(null);
    try {
      const r = await api<{ health: { ok: boolean; error?: string; version?: string } }>("POST", `/api/erps/${e.erp}/test`);
      setOut(r.health.ok ? { ok: true, text: `Reachable${r.health.version ? ` (${r.health.version})` : ""}.` } : { ok: false, text: r.health.error || "Not reachable." });
    } catch (err: any) { setOut({ ok: false, text: err.message }); } finally { setBusy(""); }
  }

  return (
    <article className={`panel flex flex-col p-5 ${on ? "border-[#bfe6d6]" : ""}`}>
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-[1.05rem]">{e.display_name}</h3>
        <span className={`tag ${on ? "tag-good" : e.connection === "error" ? "tag-bad" : ""}`}>{on ? "Connected" : e.connection === "missing" ? "Not connected" : e.connection}</span>
      </div>
      <p className="mt-1 text-xs text-muted">{e.tier === "deep" ? "Deep: tested live end to end" : "Connector: built from the official API docs, goes live once connected"}</p>
      {e.status_note && <p className="mt-2 text-sm text-ink-2">{e.status_note}</p>}
      <div className="mt-auto flex flex-wrap gap-2 pt-4">
        {on && <button className="btn btn-quiet btn-sm" disabled={!!busy} onClick={test}>{busy === "test" && <span className="spin" />}Test connection</button>}
        {can("settings") && !(e.self_hosted && on) && <button className="btn btn-quiet btn-sm" onClick={() => setOpen(!open)} aria-expanded={open}>{on ? "Update login" : "Connect"}</button>}
        {e.self_hosted && (on
          ? <span className="text-xs text-muted">Hosted by Zariya for this business.</span>
          : <span className="text-xs text-muted">Zariya's hosted copy is set up for the demo businesses only. Connect your own server, or try it in the demo shop.</span>)}
      </div>
      {open && (
        <form onSubmit={save} className="mt-4 space-y-3 border-t border-line-2 pt-4">
          {HELP[e.erp] && <p className="text-xs text-muted">{HELP[e.erp]}</p>}
          {e.required_creds.map((f) => (
            <div key={f}><label className="label" htmlFor={`${e.erp}-${f}`}>{f.replace(/_/g, " ")}</label>
              <input id={`${e.erp}-${f}`} className="field" type={SECRETY.test(f) ? "password" : "text"} autoComplete="off" value={vals[f] || ""}
                onChange={(x) => setVals({ ...vals, [f]: x.target.value })} /></div>
          ))}
          <p className="text-xs text-muted">Saved straight to AWS Secrets Manager for this business only. Zariya never shows these again.</p>
          <button className="btn btn-primary btn-sm" disabled={!!busy}>{busy === "save" && <span className="spin" />}Save and test</button>
        </form>
      )}
      {out && <p role="status" className={`mt-3 text-sm ${out.ok ? "text-green" : "text-khata"}`}>{out.text}</p>}
    </article>
  );
}

export default function Erps() {
  const { erps } = useSession();
  const live = erps.filter((e) => e.connection === "connected");
  const rest = erps.filter((e) => e.connection !== "connected");
  return (
    <>
      <PageHead title="Your ERPs" sub="Zariya keeps one clean copy of your data and writes it into each ERP in that ERP's own structure. Connect one, or several side by side." />
      <ErrorNote>{!erps.length && "Could not load the ERP list."}</ErrorNote>
      {live.length > 0 && <><h2 className="mb-3">Connected</h2><div className="mb-10 grid gap-4 md:grid-cols-2 xl:grid-cols-3">{live.map((e) => <Card key={e.erp} e={e} />)}</div></>}
      <h2 className="mb-3">Available</h2>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{rest.map((e) => <Card key={e.erp} e={e} />)}</div>
    </>
  );
}
