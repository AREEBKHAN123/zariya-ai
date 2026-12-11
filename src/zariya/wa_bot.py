"""The Zariya WhatsApp bot: what happens when a message reaches the Zariya number, and how Zariya writes back.

Inbound (one message at a time, idempotent by Meta message id):
  "LINK 123456"            from any number: links that number to a business (code from the app). Proves ownership.
  unknown number           one short how-to reply per day, nothing else (no data, no LLM).
  staff / owner entry      "Rashid ko 10 Dalda diye 2000 cash mila" -> the same Daily Sync engine -> pending proposal.
                           The sender gets the draft back; the owner gets it with Approve / Reject buttons.
  parchi photo             -> S3 (KMS) -> parchi reader -> pending proposals -> same as above.
  owner question           "sab se zyada udhaar kis pe hai?" -> Ask (read-only, numbers from code).
  owner buttons            Approve writes to the business's ERP (the same conflict-safe decide() as the app);
                           entries with warnings need a second "Phir bhi approve" tap. Only OWNER numbers can approve.
  owner commands           report | pending | reminders | madad
  voice note               polite "not yet" (AWS has no Urdu speech-to-text; see README limits).
Every message text is DATA: it is screened (policy.screen_input) before it reaches a model and never executed.

Outbound: `deliver()` sends through Meta when configured, else records a simulated message; every message lands
in the business's OUTBOX with its delivery status (Meta status webhooks update it)."""
from __future__ import annotations

import re
import time

from . import auth, context, platform, policy
from .platform import PLATFORM
from .store import Store, new_id
from .whatsapp import NOT_ALLOWED, OUTSIDE_WINDOW, CollectSender, Inbound, Sender, StatusUpdate, WhatsAppError

HELP = ("Zariya AI 🤝\n"
        "• Entry bhejein: \"Rashid ko 10 Dalda diye, 2000 cash mila\"\n"
        "• Parchi ki photo bhejein\n"
        "• Owner: sawal poochein (\"sab se zyada udhaar kis pe hai?\")\n"
        "• Owner: \"report\" (subah ki report), \"pending\" (approval wali entries), \"reminders\" (udhaar reminders)\n"
        "Koi entry owner ki approval ke baghair ERP mein nahi jati.")
UNKNOWN = ("Assalam o Alaikum! Yeh Zariya AI ka number hai. Aap ka number abhi kisi business se linked nahi. "
           "Zariya app mein Team > \"WhatsApp number link karein\" se code lein aur yahan \"LINK <code>\" bhejein.")
_QUESTION = re.compile(r"(?i)(\?\s*$|^(kitna|kitni|kitne|kis|kaun|kon|kya|kab|kahan|batao|bataen|bataiye|how|what|who|which|show)\b"
                       r"|\b(kitna|kitni|kitne|kis ka|kis ki|kis pe|kis par|kaun sa|batao|bataen)\b)")
_ENTRY_VERB = re.compile(r"(?i)\b(diye|diya|di|becha|bechi|khareeda|khareedi|liya|liye|jama|wasool|mila|mile|bheje|bhej diye|aaya|aaye|stock)\b")


# ------------------------------------------------------------------ outbound
def deliver(st: Store, tenant: str, to: str, text: str, sender: Sender, *, kind: str, to_name: str = "",
            buttons: list[tuple[str, str]] | None = None, approval_id: str = "", template: tuple[str, list[str]] | None = None,
            actor: str = "zariya") -> dict:
    """Send one message and record it in the business's outbox. Never raises for delivery problems: the outbox row
    says what happened (Meta's 24-hour rule and the test-number allow-list are common, expected failures)."""
    mid = new_id("M")
    channel = "whatsapp" if sender.live else "whatsapp-sim"
    rec = {"id": mid, "channel": channel, "kind": kind, "to": {"name": to_name or auth.mask_phone(to), "phone": auth.mask_phone(to)},
           "text": text[:1500], "approval_id": approval_id, "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
    if buttons:
        rec["buttons"] = [t for _, t in buttons]
    try:
        if buttons:
            out = sender.buttons(to, text, buttons)
        else:
            out = sender.text(to, text)
        rec |= {"status": "sent" if sender.live else "delivered (simulated)", "wamid": out.get("wamid", "")}
    except WhatsAppError as e:
        if e.code == OUTSIDE_WINDOW and template:
            try:
                out = sender.template(to, template[0], template[1])
                rec |= {"status": "sent (template)", "wamid": out.get("wamid", ""), "template": template[0]}
            except WhatsAppError as e2:
                rec |= {"status": "failed", "error": str(e2)[:200]}
        else:
            why = {OUTSIDE_WINDOW: "24 ghante se zyada ho gaye: Meta sirf approved template bhejne deta hai",
                   NOT_ALLOWED: "test number: yeh number Meta app ki allowed list mein nahi"}.get(e.code, str(e)[:200])
            rec |= {"status": "not delivered", "error": why}
    st.put(tenant, f"OUTBOX#{mid}", rec)
    if rec.get("wamid") and sender.live:
        st.put(PLATFORM, f"WAMID#{rec['wamid']}", {"tenant": tenant, "outbox": mid})
    st.audit(tenant, actor, "message.sent", {"channel": channel, "kind": kind, "to": rec["to"]["name"], "status": rec["status"],
                                             "approval": approval_id, "message": mid})
    if hasattr(sender, "sent") and sender.sent:
        sender.sent[-1]["outbox"] = mid
    return rec


def notify_owners(st: Store, tenant: str, text: str, sender: Sender, *, kind: str,
                  buttons: list[tuple[str, str]] | None = None, skip: str = "") -> list[dict]:
    return [deliver(st, tenant, ph, text, sender, kind=kind, buttons=buttons, to_name="owner")
            for ph in auth.owner_phones(st, tenant) if ph != skip]


def on_status(st: Store, s: StatusUpdate) -> bool:
    ref = st.get(PLATFORM, f"WAMID#{s.wamid}")
    if not ref:
        return False
    rec = st.get(ref["tenant"], f"OUTBOX#{ref['outbox']}")
    if not rec:
        return False
    order = {"sent": 1, "delivered": 2, "read": 3}
    if s.status == "failed":
        rec |= {"status": "failed", "error": "; ".join(f"{e.get('code')}: {e.get('title')}" for e in s.errors)[:200]}
    elif order.get(s.status, 0) >= order.get(rec.get("status", ""), 0):
        rec["status"] = s.status
    st.put(ref["tenant"], f"OUTBOX#{ref['outbox']}", rec)
    return True


# ------------------------------------------------------------------ inbound
def handle(st: Store, ib: Inbound, sender: Sender, *, who: dict | None = None) -> dict:
    """Process one inbound message. `who` skips the number lookup (the in-app simulator)."""
    if who is None and not st.put_new(PLATFORM, f"WAIN#{ib.id}", {"at": int(time.time())}):
        return {"action": "duplicate"}  # Meta retries webhooks: each message is handled once
    text = (ib.text or "").strip()

    m = re.match(r"(?i)^\s*link\s+(\d{6})\s*$", text)
    if m and who is None:
        rec = auth.complete_phone_link(st, ib.sender, m.group(1), ib.profile_name)
        if not rec:
            sender.text(ib.sender, "Yeh code ghalat hai ya expire ho gaya. App mein naya code banayein.")
            return {"action": "link_failed"}
        biz = platform.get_profile(st, rec["tenant"]).get("name", "")
        deliver(st, rec["tenant"], ib.sender, f"✅ Aap ka number {biz} se link ho gaya ({'owner' if rec['role'] == 'owner' else 'staff'}).\n\n{HELP}",
                sender, kind="welcome", to_name=rec["name"])
        return {"action": "linked", "tenant": rec["tenant"], "role": rec["role"]}

    who = who or auth.phone_owner(st, ib.sender)
    if not who:
        if st.incr(PLATFORM, f"RATE#wa-unknown#{ib.sender}#{time.strftime('%Y%m%d')}", 90000) == 1:
            sender.text(ib.sender, UNKNOWN)
        return {"action": "unknown_number"}

    tenant, role, name = who["tenant"], who["role"], who.get("name") or "staff"
    profile = platform.get_profile(st, tenant)
    if profile.get("status") == "suspended":
        sender.text(ib.sender, "Yeh business abhi Zariya par band hai. Owner se rabta karein.")
        return {"action": "suspended"}
    context.bind(tenant, role, profile)
    actor = f"{tenant}:{role}:wa:{auth.mask_phone(ib.sender)}"
    say = lambda t, **kw: deliver(st, tenant, ib.sender, t, sender, kind=kw.pop("kind", "reply"), to_name=name, **kw)  # noqa: E731
    try:
        if ib.button_id:
            return _button(st, tenant, role, ib, sender, say, actor)
        if ib.type in ("audio", "video"):
            say("Voice note abhi support nahi (Urdu speech-to-text AWS par abhi nahi). Meherbani kar ke likh kar bhejein.")
            return {"action": "voice_unsupported"}
        if ib.type in ("image", "document") and ib.media_id:
            return _photo(st, tenant, role, name, ib, sender, say, actor)
        if not text:
            say("Yeh message type abhi samajh nahi aata. \"madad\" likhein.")
            return {"action": "unsupported"}
        low = text.lower().strip(" .!")
        if low in ("help", "madad", "menu", "hi", "hello", "salam", "assalam o alaikum", "aoa"):
            say(HELP)
            return {"action": "help"}
        if role == "owner" and low in ("report", "subah ki report", "aaj ki report"):
            return _report(st, tenant, say)
        if role == "owner" and low in ("pending", "approvals", "approval"):
            return _pending(st, tenant, say)
        if role == "owner" and low in ("reminders", "udhaar reminders", "reminder"):
            return _reminders(st, tenant, say)
        if role == "owner" and _QUESTION.search(text) and not _ENTRY_VERB.search(text):
            return _question(st, tenant, text, say, actor)
        return _entry(st, tenant, role, name, text, ib.sender, sender, say, actor)
    finally:
        context.reset()


def _entry(st, tenant, role, name, text, phone, sender, say, actor) -> dict:
    from .service.api import _insights
    from .service.common import load_master
    from .sync import propose
    context.add_usage("messages", 1)
    label = name if role == "owner" else f"{name} (staff, WhatsApp)"
    ps = propose(st, tenant, load_master(st, tenant), text=text[:2000], sender=label, channel="whatsapp",
                 insights=_insights(st, tenant), settings=context.profile().get("settings"))
    if not ps:
        say("Is message mein koi len-den nahi mila. Misaal: \"Rashid ko 10 Dalda diye, 2000 cash mila\". \"madad\" likhein.")
        return {"action": "no_transaction"}
    _announce(st, tenant, role, name, ps, phone, sender, say)
    st.audit(tenant, actor, "whatsapp.entry_received", {"proposals": [p["id"] for p in ps]})
    return {"action": "proposed", "proposals": [p["id"] for p in ps]}


def _announce(st, tenant, role, name, ps, phone, sender, say) -> None:
    settings = context.profile().get("settings") or {}
    for p in ps:
        body = _card(p, name)
        btns = [(f"ap:{p['id']}", "✅ Approve"), (f"rj:{p['id']}", "❌ Reject")]
        if role == "owner":
            say(body, buttons=btns, kind="approval_request")
        else:
            say(f"📝 Draft ban gaya:\n{p['summary']}\nOwner ki approval ke baad ERP mein jayega.", kind="receipt")
            if settings.get("whatsapp_notify_owner", True):
                notify_owners(st, tenant, body, sender, kind="approval_request", buttons=btns, skip=phone)


def _card(p: dict, name: str) -> str:
    lines = [f"📝 Nayi entry ({name}):", p["summary"]]
    lines += [f"⚠️ {c['text']}" for c in p.get("checks", [])][:3]
    if p.get("risk") == "money":
        lines.append("💰 Paisa ki entry: dhyan se check karein.")
    return "\n".join(lines)


def _button(st, tenant, role, ib, sender, say, actor) -> dict:
    kind, _, ref = ib.button_id.partition(":")
    if role != "owner":
        say("Sirf owner approve ya reject kar sakta hai.")
        policy.record(st, tenant, layer="role", reason="non-owner tapped an approval button", actor=actor, source="whatsapp")
        return {"action": "denied"}
    if kind in ("ap", "cf", "rj"):
        from .service.api import _remember
        from .service.common import adapter, load_links, save_links
        from .sync import decide
        try:
            if kind == "rj":
                p = decide(st, tenant, ref, "reject", actor)
                say(f"❌ Reject kar di: {p['summary']}")
                return {"action": "rejected", "proposal": ref}
            erp = context.erps()[0]
            links = load_links(st, tenant, erp)
            p = decide(st, tenant, ref, "approve", actor, adapter=adapter(tenant, erp), links=links, confirm=kind == "cf")
            save_links(st, tenant, erp, links)
            _remember(st, tenant, p)
        except PermissionError as e:
            msg = str(e)
            if "approve again with confirm" in msg:
                say("⚠️ Is entry mein warnings hain:\n" + msg.split("(", 1)[-1].split("):")[0] + "\nPhir bhi approve karna hai?",
                    buttons=[(f"cf:{ref}", "Haan, approve"), (f"rj:{ref}", "❌ Reject")], kind="approval_request")
                return {"action": "needs_confirm", "proposal": ref}
            say("Yeh entry pehle hi decide ho chuki hai." if "conflict" in msg else f"Nahi ho saka: {msg[:150]}")
            return {"action": "conflict", "proposal": ref}
        except Exception as e:
            say(f"ERP mein likhte waqt masla hua ({type(e).__name__}). Entry pending hai; app se dobara try karein.")
            return {"action": "erp_error", "proposal": ref}
        ref_url = (p.get("erp_ref") or {}).get("url", "")
        say(f"✅ {p['erp'].title()} mein likh diya: {p['summary']}" + (f"\n{ref_url}" if ref_url else ""))
        return {"action": "approved", "proposal": ref}
    if kind in ("ra", "rr"):
        from . import recovery
        try:
            r = recovery.decide(st, tenant, ref, "approve" if kind == "ra" else "reject", actor)
        except (PermissionError, ValueError) as e:
            say(f"Nahi ho saka: {str(e)[:150]}")
            return {"action": "conflict", "reminder": ref}
        say(f"{'✅ Reminder bhej diya' if kind == 'ra' else '❌ Reminder cancel'}: {r['party']} ({r.get('delivery', r.get('channel', ''))})")
        return {"action": "reminder_" + ("sent" if kind == "ra" else "rejected"), "reminder": ref}
    say("Yeh button ab kaam nahi karta. \"pending\" likhein.")
    return {"action": "unknown_button"}


def _photo(st, tenant, role, name, ib, sender, say, actor) -> dict:
    from .canonical import Dataset
    from .parsers.photo import read_photo
    from .service.api import _insights
    from .service.common import load_master
    from .sync import propose
    if ib.mime and not ib.mime.startswith("image/"):
        say("Sirf parchi ki photo (JPG/PNG) bhejein.")
        return {"action": "unsupported"}
    try:
        data, mime = sender.media(ib.media_id)
    except Exception as e:
        say("Photo download nahi ho saki. Dobara bhejein.")
        return {"action": "media_error", "error": type(e).__name__}
    ext = {"image/png": "png", "image/webp": "webp"}.get((mime or "").split(";")[0], "jpg")
    key = st.put_blob(tenant, f"uploads/whatsapp/{new_id('W')}.{ext}", data)
    say("📷 Parchi mil gayi, parh raha hoon…", kind="receipt")
    _, meta = read_photo(key.rsplit("/", 1)[-1], data, Dataset(), hint=ib.caption)
    label = name if role == "owner" else f"{name} (staff, WhatsApp)"
    ps = propose(st, tenant, load_master(st, tenant), photo_events=meta["events"], transcript=meta["transcript"],
                 photo_name=key.rsplit("/", 1)[-1], sender=label, channel="photo", insights=_insights(st, tenant),
                 settings=context.profile().get("settings"))
    if not ps:
        say("Is photo mein koi bill/len-den nahi mila. Saaf photo bhejein.")
        return {"action": "no_transaction", "key": key}
    _announce(st, tenant, role, name, ps, ib.sender, sender, say)
    st.audit(tenant, actor, "whatsapp.photo_received", {"key": key, "proposals": [p["id"] for p in ps]})
    return {"action": "proposed", "proposals": [p["id"] for p in ps], "key": key}


def _question(st, tenant, text, say, actor) -> dict:
    from .ask import ask
    from .service.common import adapter
    hit = policy.screen_input(text)
    if hit:
        policy.record(st, tenant, layer=hit["layer"], reason=hit["reason"], actor=actor, text=text, source="whatsapp")
        say("Maaf kijiye, yeh kaam main nahi kar sakta. Zariya ERP ka data kabhi delete ya overwrite nahi karta.")
        return {"action": "blocked"}
    erp = context.erps()[0] if context.erps() else None
    if not erp:
        say("Pehle app mein ERP connect karein, phir sawal poochein.")
        return {"action": "no_erp"}
    try:
        out = ask(text[:500], adapter(tenant, erp))
    except Exception as e:
        say(f"ERP se jawab nahi mil saka ({type(e).__name__}). Thori der baad try karein.")
        return {"action": "erp_error"}
    rows = (out.get("result") or {}).get("rows") or []
    extra = "\n".join(f"• {r.get('party') or r.get('item') or r.get('label') or ''}: {r.get('display', '')}" for r in rows[1:5] if r.get("display"))
    say(out["answer"] + (f"\n{extra}" if extra else "") + f"\n(ERP: {erp}, numbers code se)", kind="answer")
    st.audit(tenant, actor, "ask.read", {"erp": erp, "tool": out.get("tool"), "channel": "whatsapp"})
    return {"action": "answered", "tool": out.get("tool")}


def _report(st, tenant, say) -> dict:
    from . import briefing
    from .service.api import _insights
    rep = briefing.build(st, tenant, _insights(st, tenant), context.business_name())
    say(rep["text"], kind="morning_report")
    return {"action": "report"}


def _pending(st, tenant, say) -> dict:
    ps = [p for p in st.query(tenant, "PROPOSAL#", limit=200) if p.get("status") == "pending"]
    if not ps:
        say("Koi entry approval ke intezar mein nahi. 👍")
        return {"action": "pending", "count": 0}
    say(f"{len(ps)} entries approval ke intezar mein. Pehli {min(3, len(ps))}:")
    for p in ps[:3]:
        say(_card(p, p.get("sender", "")), buttons=[(f"ap:{p['id']}", "✅ Approve"), (f"rj:{p['id']}", "❌ Reject")], kind="approval_request")
    return {"action": "pending", "count": len(ps)}


def _reminders(st, tenant, say) -> dict:
    ds = [r for r in st.query(tenant, "RECOVERY#", limit=300) if r.get("status") == "draft"]
    if not ds:
        say("Koi reminder draft nahi. App mein Recovery > \"Draft reminders\" dabayein.")
        return {"action": "reminders", "count": 0}
    say(f"{len(ds)} udhaar reminder drafts. Pehle {min(3, len(ds))}:")
    for r in ds[:3]:
        say(f"👤 {r['party']} · baqaya Rs {r['outstanding']:,.0f}\n\n{r['text']}",
            buttons=[(f"ra:{r['id']}", "✅ Bhej do"), (f"rr:{r['id']}", "❌ Mat bhejo")], kind="approval_request")
    return {"action": "reminders", "count": len(ds)}


# ------------------------------------------------------------------ customer messages (recovery)
def send_to_customer(st: Store, tenant: str, to: dict, text: str, *, approval_id: str, actor: str) -> dict:
    """An owner-approved customer message, delivered per the business's `customer_delivery` setting."""
    from .whatsapp import configured, load_config, sender as make_sender
    if not approval_id:
        raise PermissionError("outbound message needs an owner approval")
    mode = (context.profile().get("settings") or {}).get("customer_delivery", "simulated")
    if mode == "simulated" or not configured():
        return deliver(st, tenant, "", text, CollectSender(), kind="customer_reminder", to_name=to.get("name", ""),
                       approval_id=approval_id, actor=actor) | {"delivery": "simulated"}
    snd, cfg = make_sender(), load_config()
    if mode == "owner_test":
        phones = auth.owner_phones(st, tenant)
        if not phones:
            return deliver(st, tenant, "", text, CollectSender(), kind="customer_reminder", to_name=to.get("name", ""),
                           approval_id=approval_id, actor=actor) | {"delivery": "simulated (no owner number linked)"}
        label = f"[TEST: asal mein {to.get('name', '')} ko jata]\n"
        recs = [deliver(st, tenant, ph, label + text, snd, kind="customer_reminder_test", to_name=f"owner (for {to.get('name', '')})",
                        approval_id=approval_id, actor=actor) for ph in phones]
        return recs[0] | {"delivery": "owner_test"}
    try:
        phone = auth.normalize_phone(to.get("phone") or "")
    except ValueError:
        return deliver(st, tenant, "", text, CollectSender(), kind="customer_reminder", to_name=to.get("name", ""),
                       approval_id=approval_id, actor=actor) | {"delivery": "simulated (customer has no valid number)"}
    tpl = (cfg["reminder_template"], [to.get("name", "").split(" ")[0], f"{to.get('amount', 0):,.0f}", context.business_name()]) \
        if cfg.get("reminder_template") else None
    return deliver(st, tenant, phone, text, snd, kind="customer_reminder", to_name=to.get("name", ""), approval_id=approval_id,
                   template=tpl, actor=actor) | {"delivery": "live"}
