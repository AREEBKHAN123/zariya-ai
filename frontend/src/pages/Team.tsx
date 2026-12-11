import { useState } from "react";
import { ActionButton, Empty, ErrorNote, PageHead, Panel, Spinner, useLoad } from "../components/ui";
import { api } from "../lib/api";
import { when } from "../lib/fmt";
import { useSession } from "../session";

type Member = { sub: string; email?: string; name?: string; role: string; at?: string };
type Wa = { phone: string; phone_id: string; name: string; role: string; linked_at: string; profile_name?: string };
type Invite = { id: string; role: string; email: string; expires: number; hint: string };
type Link = { code: string; message: string; expires_in_minutes: number; zariya_number: string; whatsapp_configured: boolean };

function LinkBox({ link, onClose }: { link: Link; onClose: () => void }) {
  const digits = (link.zariya_number || "").replace(/\D/g, "");
  return (
    <div className="parchi mt-4">
      <p className="text-sm text-muted">From the phone you want to link, send this message to the Zariya number{link.zariya_number && <> <b className="num text-ink">{link.zariya_number}</b></>}:</p>
      <p className="num mt-2 font-display text-3xl font-bold tracking-wide">{link.message}</p>
      <p className="mt-1 text-xs text-faint">Works once, for {link.expires_in_minutes} minutes. Sending it proves the number is yours.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {digits && <a className="btn btn-go btn-sm" href={`https://wa.me/${digits}?text=${encodeURIComponent(link.message)}`} target="_blank" rel="noopener">Open WhatsApp with this message</a>}
        <button className="btn btn-quiet btn-sm" onClick={onClose}>Done</button>
      </div>
      {!link.whatsapp_configured && <p className="mt-3 text-xs text-[#8a5a12]">Real WhatsApp is not connected on this deployment yet. The code still works in the WhatsApp simulator setup and once the number is live.</p>}
    </div>
  );
}

export default function Team() {
  const { biz, me, can } = useSession();
  const team = useLoad<{ members: Member[]; whatsapp: Wa[]; invites: Invite[] }>("/api/team");
  const [invite, setInvite] = useState<{ code: string; role: string } | null>(null);
  const [inviteRole, setInviteRole] = useState("staff");
  const [inviteEmail, setInviteEmail] = useState("");
  const [link, setLink] = useState<Link | null>(null);
  const [staffName, setStaffName] = useState("");
  const owner = can("settings");
  const signedIn = !!me?.signed_in;

  return (
    <>
      <PageHead title="Team & numbers" sub="Who can use Zariya for this business, and which WhatsApp numbers can send entries. Only owners approve ERP writes and messages." />
      <ErrorNote>{team.error}</ErrorNote>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="WhatsApp numbers">
          <p className="text-sm text-muted">Staff send sales, payments and parchi photos to the Zariya number. Owner numbers also get Approve / Reject buttons, answers and the morning report.</p>
          {team.loading && !team.data ? <div className="mt-3"><Spinner /></div> : (team.data?.whatsapp || []).length === 0 ? <p className="mt-4 text-sm">No numbers linked yet.</p> : (
            <ul className="mt-3 divide-y divide-line-2">
              {team.data!.whatsapp.map((w) => (
                <li key={w.phone_id} className="flex items-center justify-between gap-3 py-2.5">
                  <span><b>{w.name}</b> <span className={`tag ml-1 ${w.role === "owner" ? "tag-good" : ""}`}>{w.role}</span>
                    <span className="num block text-xs text-faint">{w.phone} · linked {when(w.linked_at)}</span></span>
                  {owner && <ActionButton className="btn btn-danger btn-sm" confirm={`Unlink ${w.name}'s number?`} run={async () => { await api("DELETE", `/api/team/whatsapp/${w.phone_id}`); team.reload(); }}>Unlink</ActionButton>}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-5 flex flex-wrap items-end gap-2 border-t border-line-2 pt-4">
            {(owner || biz?.role === "judge") && (
              <ActionButton className="btn btn-primary btn-sm" run={async () => setLink(await api<Link>("POST", "/api/team/whatsapp-links", { role: "owner", self: true }))}>Link my number (owner)</ActionButton>
            )}
            <form className="flex items-end gap-2" onSubmit={async (e) => { e.preventDefault(); setLink(await api<Link>("POST", "/api/team/whatsapp-links", { role: "staff", name: staffName || "Staff" })); setStaffName(""); }}>
              <label className="text-sm"><span className="label">Staff name</span><input className="field py-1.5" value={staffName} onChange={(e) => setStaffName(e.target.value)} placeholder="Munshi Akram" /></label>
              <button className="btn btn-quiet btn-sm">Link a staff number</button>
            </form>
          </div>
          {link && <LinkBox link={link} onClose={() => { setLink(null); team.reload(); }} />}
        </Panel>

        <Panel title="People with app access">
          {!signedIn && <p className="mb-3 rounded-md bg-amber-wash px-3 py-2 text-sm text-[#8a5a12]">You opened this business with an access key or a demo session. Sign in with an account to invite people.</p>}
          {team.loading && !team.data ? <Spinner /> : (team.data?.members || []).length === 0 ? <Empty title="No accounts yet">Invite your partner or munshi. They create an account and enter the code.</Empty> : (
            <ul className="divide-y divide-line-2">
              {team.data!.members.map((m) => (
                <li key={m.sub || m.name} className="flex items-center justify-between gap-3 py-2.5">
                  <span><b>{m.name}</b> <span className={`tag ml-1 ${m.role === "owner" ? "tag-good" : ""}`}>{m.role}</span>{m.email && <span className="block text-xs text-faint">{m.email}</span>}</span>
                  {owner && m.email !== me?.email && m.sub && <ActionButton className="btn btn-danger btn-sm" confirm={`Remove ${m.name} from ${biz?.business}?`} run={async () => { await api("DELETE", `/api/team/members/${m.sub}`); team.reload(); }}>Remove</ActionButton>}
                </li>
              ))}
            </ul>
          )}
          {owner && signedIn && (
            <form className="mt-5 flex flex-wrap items-end gap-2 border-t border-line-2 pt-4" onSubmit={async (e) => { e.preventDefault(); const r = await api<{ code: string; role: string }>("POST", "/api/team/invites", { role: inviteRole, email: inviteEmail }); setInvite(r); setInviteEmail(""); team.reload(); }}>
              <label className="text-sm"><span className="label">Role</span><select className="field py-1.5" value={inviteRole} onChange={(e) => setInviteRole(e.target.value)}><option value="staff">Staff</option><option value="owner">Owner</option></select></label>
              <label className="min-w-48 flex-1 text-sm"><span className="label">Their email (optional, locks the invite to it)</span><input className="field py-1.5" type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} /></label>
              <button className="btn btn-primary btn-sm">Create invite</button>
            </form>
          )}
          {invite && (
            <div className="parchi mt-4"><p className="text-sm text-muted">Share this code once. It works for 7 days.</p>
              <p className="num mt-1 font-display text-3xl font-bold tracking-wider">{invite.code}</p><p className="text-xs text-faint">Role: {invite.role}</p></div>
          )}
          {(team.data?.invites || []).length > 0 && (
            <p className="mt-4 text-xs text-muted">Open invites: {team.data!.invites.map((i) => `${i.hint} (${i.role}${i.email ? `, ${i.email}` : ""})`).join(", ")}</p>
          )}
        </Panel>
      </div>
    </>
  );
}
