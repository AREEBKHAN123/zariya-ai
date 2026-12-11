import { useState, type FormEvent } from "react";
import { api, setActiveTenant } from "../lib/api";
import { Wordmark } from "../components/Shell";
import { ErrorNote } from "../components/ui";
import { useSession } from "../session";

const KINDS: [string, string][] = [["distributor", "Distributor / wholesaler"], ["retailer", "Shop / retailer"], ["manufacturer", "Manufacturer"], ["services", "Services"]];

export default function Onboarding() {
  const { me, reload, signOut } = useSession();
  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const [kind, setKind] = useState("distributor");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"" | "create" | "join">("");
  const [err, setErr] = useState("");

  async function go(which: "create" | "join", e: FormEvent) {
    e.preventDefault(); setBusy(which); setErr("");
    try {
      const out = which === "create"
        ? await api<{ tenant: string }>("POST", "/api/onboarding/business", { name, city, kind })
        : await api<{ tenant: string }>("POST", "/api/invites/accept", { code });
      setActiveTenant(out.tenant);
      await reload();
    } catch (e: any) { setErr(e.message); } finally { setBusy(""); }
  }

  return (
    <div className="min-h-screen px-6 py-10">
      <div className="mx-auto max-w-3xl">
        <div className="flex items-center justify-between"><Wordmark /><button className="text-sm text-muted hover:text-ink" onClick={signOut}>Sign out</button></div>
        <h1 className="mt-12">Khush aamdeed{me?.name ? `, ${me.name}` : ""}.</h1>
        <p className="mt-2 max-w-xl text-muted">Set up your business on Zariya, or join one your team already uses.</p>
        <ErrorNote>{err}</ErrorNote>
        <div className="mt-8 grid gap-5 md:grid-cols-[1.4fr_1fr]">
          <form onSubmit={(e) => go("create", e)} className="panel space-y-4 p-6">
            <h2>Start a new business</h2>
            <div><label className="label" htmlFor="bn">Business name</label>
              <input id="bn" className="field" value={name} onChange={(e) => setName(e.target.value)} required minLength={3} placeholder="e.g. Al-Madina Traders" /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="label" htmlFor="bc">City</label><input id="bc" className="field" value={city} onChange={(e) => setCity(e.target.value)} placeholder="Karachi" /></div>
              <div><label className="label" htmlFor="bk">Type</label>
                <select id="bk" className="field" value={kind} onChange={(e) => setKind(e.target.value)}>{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
            </div>
            <p className="text-sm text-muted">Next you connect your ERP and bring in your old data. You become the owner: only owners approve ERP writes and messages.</p>
            <button className="btn btn-primary" disabled={!!busy}>{busy === "create" && <span className="spin" />}Create business</button>
          </form>
          <form onSubmit={(e) => go("join", e)} className="panel space-y-4 p-6">
            <h2>Join your team</h2>
            <p className="text-sm text-muted">The owner can make an invite code under Team & numbers.</p>
            <div><label className="label" htmlFor="ic">Invite code</label>
              <input id="ic" className="field num uppercase tracking-wider" value={code} onChange={(e) => setCode(e.target.value)} required placeholder="ZI-XXXXXXXX" /></div>
            <button className="btn btn-quiet" disabled={!!busy}>{busy === "join" && <span className="spin" />}Join business</button>
          </form>
        </div>
      </div>
    </div>
  );
}
