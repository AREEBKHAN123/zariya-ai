"""Real WhatsApp through Meta's WhatsApp Cloud API (Graph API). Works with Meta's free test number.

One Zariya number serves every business: an inbound message is routed by the SENDER's number, which must be linked
to a business first ("LINK <code>" sent from that phone; see auth.create_phone_link). Unknown numbers get a short
how-to reply at most once a day and nothing else.

Configuration (no secrets in code or env): Secrets Manager `unseen/platform/whatsapp` holds
  {"access_token", "app_secret", "verify_token", "phone_number_id", "display_number", "reminder_template"?,
   "template_lang"?}
Locally the same fields can come from env vars ZARIYA_WA_ACCESS_TOKEN, ZARIYA_WA_APP_SECRET, ... (dev only).

Meta rules this code follows:
  * webhook POSTs are signed: X-Hub-Signature-256 = HMAC-SHA256(app_secret, raw body); unsigned/mismatched -> 401
  * free-form replies only within 24 h of the person's last message; outside that only approved templates
    (error 131047). The test number has only the "hello_world" template, so outside 24 h a message stays in the
    in-app outbox with an honest "not delivered" status.
  * the test number only delivers to up to 5 recipient numbers verified in the Meta app (error 131030 otherwise).
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field


GRAPH = "https://graph.facebook.com"
GRAPH_VERSION = os.environ.get("ZARIYA_WA_GRAPH_VERSION", "v23.0")
SECRET_ID = os.environ.get("ZARIYA_WA_SECRET", "unseen/platform/whatsapp")
FIELDS = ("access_token", "app_secret", "verify_token", "phone_number_id", "display_number", "reminder_template", "template_lang")
OUTSIDE_WINDOW = 131047    # more than 24 hours since the customer last replied
NOT_ALLOWED = 131030       # recipient not in the test number's allowed list
BUTTON_TITLE_MAX, BODY_MAX = 20, 1024

_cfg: tuple[float, dict] | None = None


class WhatsAppError(Exception):
    def __init__(self, message: str, code: int | None = None):
        super().__init__(message)
        self.code = code


def load_config(force: bool = False) -> dict:
    """{} when WhatsApp is not set up. Cached 5 minutes per warm Lambda (token rotation shows up quickly)."""
    global _cfg
    if _cfg and not force and time.time() - _cfg[0] < 300:
        return _cfg[1]
    cfg = {k: os.environ[f"ZARIYA_WA_{k.upper()}"] for k in FIELDS if os.environ.get(f"ZARIYA_WA_{k.upper()}")}
    if not cfg and not os.environ.get("ZARIYA_LOCAL_STORE"):
        try:
            from .service.common import sm
            doc = json.loads(sm().get_secret_value(SecretId=SECRET_ID)["SecretString"])
            cfg = {k: str(v) for k, v in doc.items() if k in FIELDS and v}
        except Exception:
            cfg = {}
    if not all(cfg.get(k) for k in ("access_token", "app_secret", "verify_token", "phone_number_id")):
        cfg = {"verify_token": cfg["verify_token"]} if cfg.get("verify_token") else {}
    _cfg = (time.time(), cfg)
    return cfg


def configured() -> bool:
    return bool(load_config().get("access_token"))


def status() -> dict:
    cfg = load_config()
    return {"configured": bool(cfg.get("access_token")), "provider": "Meta WhatsApp Cloud API" if cfg.get("access_token") else None,
            "display_number": cfg.get("display_number", ""), "graph_version": GRAPH_VERSION,
            "templates": [t for t in ("hello_world", cfg.get("reminder_template")) if t],
            "webhook_path": "/api/whatsapp/webhook"}


# ------------------------------------------------------------------ webhook security + parsing
def verify_signature(raw: bytes, header: str, app_secret: str | None = None) -> bool:
    secret = app_secret if app_secret is not None else load_config().get("app_secret", "")
    if not secret or not header or not header.startswith("sha256="):
        return False
    want = hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    return hmac.compare_digest(want, header.split("=", 1)[1].strip())


def verify_subscription(query: dict) -> str | None:
    """Meta's GET handshake: returns the challenge to echo, or None."""
    token = load_config().get("verify_token", "")
    if query.get("hub.mode") == "subscribe" and token and hmac.compare_digest(str(query.get("hub.verify_token", "")), token):
        return str(query.get("hub.challenge", ""))[:200]
    return None


@dataclass
class Inbound:
    id: str
    sender: str                 # wa_id: digits with country code
    type: str                   # text | image | audio | button | interactive | document | ...
    text: str = ""
    button_id: str = ""
    media_id: str = ""
    mime: str = ""
    caption: str = ""
    profile_name: str = ""
    timestamp: int = 0
    phone_number_id: str = ""


@dataclass
class StatusUpdate:
    wamid: str
    status: str                 # sent | delivered | read | failed
    recipient: str
    errors: list = field(default_factory=list)


def parse_webhook(payload: dict) -> tuple[list[Inbound], list[StatusUpdate]]:
    msgs, stats = [], []
    if not isinstance(payload, dict) or payload.get("object") != "whatsapp_business_account":
        return msgs, stats
    for entry in payload.get("entry") or []:
        for ch in entry.get("changes") or []:
            v = ch.get("value") or {}
            pnid = (v.get("metadata") or {}).get("phone_number_id", "")
            names = {c.get("wa_id"): (c.get("profile") or {}).get("name", "") for c in v.get("contacts") or []}
            for m in v.get("messages") or []:
                t = m.get("type", "")
                ib = Inbound(id=str(m.get("id", ""))[:200], sender=str(m.get("from", ""))[:20], type=t,
                             profile_name=str(names.get(m.get("from"), ""))[:60], timestamp=int(m.get("timestamp") or 0),
                             phone_number_id=pnid)
                if t == "text":
                    ib.text = str((m.get("text") or {}).get("body", ""))[:4000]
                elif t == "interactive":
                    it = m.get("interactive") or {}
                    rep = it.get("button_reply") or it.get("list_reply") or {}
                    ib.button_id, ib.text = str(rep.get("id", ""))[:100], str(rep.get("title", ""))[:100]
                elif t == "button":  # quick-reply button on a template
                    b = m.get("button") or {}
                    ib.button_id, ib.text = str(b.get("payload", ""))[:100], str(b.get("text", ""))[:100]
                elif t in ("image", "document", "audio", "video", "sticker"):
                    md = m.get(t) or {}
                    ib.media_id, ib.mime, ib.caption = str(md.get("id", "")), str(md.get("mime_type", "")), str(md.get("caption", ""))[:1000]
                if ib.id and ib.sender:
                    msgs.append(ib)
            for s in v.get("statuses") or []:
                stats.append(StatusUpdate(str(s.get("id", "")), str(s.get("status", "")), str(s.get("recipient_id", "")),
                                          [{"code": e.get("code"), "title": str(e.get("title", ""))[:200]} for e in s.get("errors") or []]))
    return msgs, stats


# ------------------------------------------------------------------ outbound
class Sender:
    """What the inbound router needs. CloudSender talks to Meta; CollectSender just records (tests, simulator)."""
    live = False

    def text(self, to: str, body: str) -> dict: ...
    def buttons(self, to: str, body: str, buttons: list[tuple[str, str]]) -> dict: ...
    def template(self, to: str, name: str, params: list[str], lang: str = "en_US") -> dict: ...
    def media(self, media_id: str) -> tuple[bytes, str]: ...


class CollectSender(Sender):
    def __init__(self):
        self.sent: list[dict] = []
        self.media_store: dict[str, tuple[bytes, str]] = {}

    def _add(self, kind: str, to: str, body: str, extra: dict | None = None) -> dict:
        rec = {"kind": kind, "to": to, "text": body, **(extra or {}), "wamid": f"sim.{len(self.sent) + 1}"}
        self.sent.append(rec)
        return rec

    def text(self, to, body):
        return self._add("text", to, body)

    def buttons(self, to, body, buttons):
        return self._add("buttons", to, body, {"buttons": [{"id": i, "title": t} for i, t in buttons]})

    def template(self, to, name, params, lang="en_US"):
        return self._add("template", to, f"[template {name}] " + " | ".join(params), {"template": name})

    def media(self, media_id):
        if media_id not in self.media_store:
            raise WhatsAppError("media not found")
        return self.media_store[media_id]


class CloudSender(Sender):
    live = True

    def __init__(self, cfg: dict | None = None):
        self.cfg = cfg or load_config()
        if not self.cfg.get("access_token"):
            raise WhatsAppError("WhatsApp is not configured")

    def _call(self, method: str, url: str, body: dict | None = None, raw: bool = False, tries: int = 3):
        data = json.dumps(body).encode() if body is not None else None
        last = None
        for i in range(tries):
            req = urllib.request.Request(url, data=data, method=method, headers={
                "Authorization": f"Bearer {self.cfg['access_token']}", **({"Content-Type": "application/json"} if data else {})})
            try:
                with urllib.request.urlopen(req, timeout=15) as r:
                    payload = r.read()
                    return (payload, r.headers.get("Content-Type", "")) if raw else json.loads(payload or b"{}")
            except urllib.error.HTTPError as e:
                try:
                    err = json.loads(e.read() or b"{}").get("error", {})
                except Exception:
                    err = {}
                last = WhatsAppError(f"WhatsApp API {e.code}: {str(err.get('message', ''))[:200]}", err.get("code"))
                if e.code in (429, 500, 502, 503) and i < tries - 1:
                    time.sleep(0.5 * 2 ** i)
                    continue
                raise last
            except (urllib.error.URLError, TimeoutError) as e:
                last = WhatsAppError(f"WhatsApp API unreachable ({type(e).__name__})")
                if i < tries - 1:
                    time.sleep(0.5 * 2 ** i)
                    continue
        raise last or WhatsAppError("WhatsApp API failed")

    def _send(self, to: str, body: dict) -> dict:
        url = f"{GRAPH}/{GRAPH_VERSION}/{self.cfg['phone_number_id']}/messages"
        out = self._call("POST", url, {"messaging_product": "whatsapp", "recipient_type": "individual", "to": to, **body})
        return {"wamid": ((out.get("messages") or [{}])[0]).get("id", "")}

    def text(self, to, body):
        return self._send(to, {"type": "text", "text": {"preview_url": False, "body": body[:4096]}})

    def buttons(self, to, body, buttons):
        return self._send(to, {"type": "interactive", "interactive": {
            "type": "button", "body": {"text": body[:BODY_MAX]},
            "action": {"buttons": [{"type": "reply", "reply": {"id": i[:256], "title": t[:BUTTON_TITLE_MAX]}} for i, t in buttons[:3]]}}})

    def template(self, to, name, params, lang="en_US"):
        comp = [{"type": "body", "parameters": [{"type": "text", "text": p[:1000]} for p in params]}] if params else []
        return self._send(to, {"type": "template", "template": {"name": name, "language": {"code": lang}, "components": comp}})

    def media(self, media_id):
        meta = self._call("GET", f"{GRAPH}/{GRAPH_VERSION}/{media_id}")
        if not meta.get("url"):
            raise WhatsAppError("media url missing")
        if int(meta.get("file_size") or 0) > 8 * 1024 * 1024:
            raise WhatsAppError("photo is larger than 8 MB")
        data, ctype = self._call("GET", meta["url"], raw=True)
        return data, meta.get("mime_type") or ctype


def sender() -> Sender:
    return CloudSender() if configured() else CollectSender()

