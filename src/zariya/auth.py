"""User sign-in (Amazon Cognito) and business membership.

A signed-in person sends `Authorization: Bearer <Cognito ID token>`. The token is verified here against the user
pool's JWKS (issuer, audience = app client id, token_use = id, expiry) with PyJWT; nothing in it is trusted before
that. The person's businesses and roles live in Zariya's own registry, not in the token, so an owner can add or
remove staff without touching Cognito:

  platform partition   USER#<sub>          {sub, email, name, memberships: {tenant: role}}
                       INVITE#<code>       a one-time invite to join a business as owner/staff (hashed code)
                       WAPHONE#<e164>      a verified WhatsApp number -> (business, role, name)
                       WALINK#<code>       a pending "LINK <code>" sent from WhatsApp to verify a number
  business partition   MEMBER#<sub>        the business's team list (app users)
                       WASTAFF#<e164>      the business's WhatsApp-only staff and linked numbers

Platform admins are the Cognito group `platform_admin`.

Local development without a user pool: `ZARIYA_DEV_AUTH=1` (only with the local store) makes the dev server issue
HS256 tokens of the same shape from /api/auth/dev/*. Production never accepts them: the dev secret is unset there
and the issuer differs."""
from __future__ import annotations

import hashlib
import os
import re
import secrets
import time

from . import config
from .platform import PLATFORM
from .store import Store

POOL_ID = os.environ.get("ZARIYA_COGNITO_POOL_ID", "")
CLIENT_ID = os.environ.get("ZARIYA_COGNITO_CLIENT_ID", "")
ADMIN_GROUP = "platform_admin"
MEMBER_ROLES = ("owner", "staff")
INVITE_DAYS = 7
LINK_MINUTES = 30
DEV_ISSUER = "zariya-dev-auth"


class AuthError(Exception):
    pass


def enabled() -> bool:
    return bool(POOL_ID and CLIENT_ID) or dev_enabled()


def dev_enabled() -> bool:
    return os.environ.get("ZARIYA_DEV_AUTH") == "1" and bool(os.environ.get("ZARIYA_LOCAL_STORE"))


def public_config() -> dict:
    """What the browser needs to sign in (no secrets)."""
    if POOL_ID and CLIENT_ID:
        return {"mode": "cognito", "region": POOL_ID.split("_", 1)[0], "user_pool_id": POOL_ID, "client_id": CLIENT_ID}
    if dev_enabled():
        return {"mode": "dev"}
    return {"mode": "off"}


# ------------------------------------------------------------------ token verification
_jwks = None


def _jwks_client():
    global _jwks
    if _jwks is None:
        import jwt
        region = POOL_ID.split("_", 1)[0]
        _jwks = jwt.PyJWKClient(f"https://cognito-idp.{region}.amazonaws.com/{POOL_ID}/.well-known/jwks.json",
                                cache_keys=True, lifespan=6 * 3600, timeout=5)
    return _jwks


def _dev_secret() -> bytes:
    return hashlib.sha256(("zariya-dev-auth|" + os.environ.get("ZARIYA_LOCAL_STORE", "")).encode()).digest()


def verify(token: str) -> dict:
    """Claims of a valid ID token, else AuthError. Accepts dev tokens only when dev auth is on."""
    import jwt
    try:
        header = jwt.get_unverified_header(token)
    except jwt.PyJWTError as e:
        raise AuthError("malformed token") from e
    if header.get("alg") == "HS256":
        if not dev_enabled():
            raise AuthError("dev tokens are not accepted here")
        try:
            return jwt.decode(token, _dev_secret(), algorithms=["HS256"], audience="zariya-dev", issuer=DEV_ISSUER)
        except jwt.PyJWTError as e:
            raise AuthError(f"invalid token ({type(e).__name__})") from e
    if not (POOL_ID and CLIENT_ID):
        raise AuthError("sign-in is not configured")
    if header.get("alg") != "RS256":
        raise AuthError("unexpected token algorithm")
    region = POOL_ID.split("_", 1)[0]
    try:
        key = _jwks_client().get_signing_key_from_jwt(token).key
        claims = jwt.decode(token, key, algorithms=["RS256"], audience=CLIENT_ID,
                            issuer=f"https://cognito-idp.{region}.amazonaws.com/{POOL_ID}", leeway=30,
                            options={"require": ["exp", "iat", "sub", "aud", "iss"]})
    except jwt.PyJWTError as e:
        raise AuthError(f"invalid token ({type(e).__name__})") from e
    if claims.get("token_use") != "id":
        raise AuthError("send the ID token")
    return claims


def dev_issue(email: str, name: str = "", groups: list[str] | None = None, hours: int = 8) -> str:
    """Local-only stand-in for Cognito (the dev server's sign-in form)."""
    import jwt
    if not dev_enabled():
        raise AuthError("dev sign-in is off")
    email = normalize_email(email)
    sub = "dev-" + hashlib.sha256(email.encode()).hexdigest()[:24]
    now = int(time.time())
    return jwt.encode({"sub": sub, "email": email, "name": name or email.split("@")[0], "email_verified": True,
                       "cognito:groups": groups or [], "token_use": "id", "iss": DEV_ISSUER, "aud": "zariya-dev",
                       "iat": now, "exp": now + hours * 3600}, _dev_secret(), algorithm="HS256")


def normalize_email(email: str) -> str:
    email = (email or "").strip().lower()
    if not re.match(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[a-z]{2,}$", email):
        raise ValueError("enter a valid email address")
    return email


def normalize_phone(phone: str) -> str:
    """WhatsApp numbers as digits with country code (Meta's wa_id format): 0300 1234567 -> 923001234567."""
    d = re.sub(r"\D", "", phone or "")
    if d.startswith("00"):
        d = d[2:]
    if d.startswith("0") and len(d) == 11:  # Pakistani mobile written locally
        d = "92" + d[1:]
    if not 10 <= len(d) <= 15:
        raise ValueError("enter the WhatsApp number with country code, e.g. +92 300 1234567")
    return d


def mask_phone(e164: str) -> str:
    return (e164[:4] + "•" * max(0, len(e164) - 7) + e164[-3:]) if e164 else ""


def _now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def _h(code: str) -> str:
    return hashlib.sha256(("zariya-invite|" + code.strip().upper()).encode()).hexdigest()


# ------------------------------------------------------------------ users and memberships
def user(st: Store, claims: dict) -> dict:
    """The registry record for a verified token (created on first sight)."""
    sub = claims["sub"]
    u = st.get(PLATFORM, f"USER#{sub}")
    if not u:
        u = {"sub": sub, "email": claims.get("email", ""), "name": claims.get("name") or (claims.get("email") or "").split("@")[0],
             "memberships": {}, "created": _now()}
        st.put(PLATFORM, f"USER#{sub}", u)
    elif claims.get("email") and u.get("email") != claims["email"]:
        u["email"] = claims["email"]
        st.put(PLATFORM, f"USER#{sub}", u)
    return u


def is_admin(claims: dict) -> bool:
    return ADMIN_GROUP in (claims.get("cognito:groups") or [])


def resolve(st: Store, claims: dict, act_as: str = "") -> tuple[str, str]:
    """(tenant, role) for a verified token. A user with no business yet gets (platform, "user"), which only
    allows the onboarding routes."""
    if is_admin(claims):
        return (act_as or PLATFORM), "platform_admin"
    u = user(st, claims)
    ms = u.get("memberships") or {}
    if act_as and act_as in ms:
        return act_as, ms[act_as]
    if ms:
        t = sorted(ms)[0]
        return t, ms[t]
    return PLATFORM, "user"


def add_member(st: Store, tenant: str, sub: str, role: str, actor: str) -> dict:
    if role not in MEMBER_ROLES:
        raise ValueError("role must be owner or staff")
    u = st.get(PLATFORM, f"USER#{sub}")
    if not u:
        raise ValueError("user not found")
    u.setdefault("memberships", {})[tenant] = role
    st.put(PLATFORM, f"USER#{sub}", u)
    m = {"sub": sub, "tenant": tenant, "email": u.get("email"), "name": u.get("name"), "role": role, "added_by": actor, "at": _now(),
         "status": "active"}
    st.put(tenant, f"MEMBER#{sub}", m)
    st.audit(tenant, actor, "team.member_added", {"member": u.get("email"), "role": role})
    return m


def remove_member(st: Store, tenant: str, sub: str, actor: str) -> dict:
    m = st.get(tenant, f"MEMBER#{sub}")
    if not m:
        raise ValueError("member not found")
    owners = [x for x in st.query(tenant, "MEMBER#", limit=500) if x.get("role") == "owner" and x.get("status") == "active"]
    if m.get("role") == "owner" and len(owners) <= 1:
        raise PermissionError("a business needs at least one owner")
    u = st.get(PLATFORM, f"USER#{sub}") or {}
    (u.get("memberships") or {}).pop(tenant, None)
    if u:
        st.put(PLATFORM, f"USER#{sub}", u)
    st.delete(tenant, f"MEMBER#{sub}")
    st.audit(tenant, actor, "team.member_removed", {"member": m.get("email"), "role": m.get("role")})
    return {"removed": sub}


def team(st: Store, tenant: str) -> dict:
    return {"members": st.query(tenant, "MEMBER#", limit=500, newest_first=False),
            "whatsapp": [w | {"phone_masked": mask_phone(w["phone"])} for w in st.query(tenant, "WASTAFF#", limit=500, newest_first=False)],
            "invites": [i for i in st.query(tenant, "INVITEREF#", limit=100) if i.get("status") == "open" and i.get("expires", 0) > time.time()]}


def create_business(st: Store, claims: dict, body: dict) -> tuple[dict, dict]:
    """Self-service onboarding: a signed-in person creates a business and becomes its owner."""
    from . import platform
    u = user(st, claims)
    if len(u.get("memberships") or {}) >= 5:
        raise PermissionError("you already own or belong to 5 businesses")
    p, _ = platform.create_tenant(st, str(body.get("name", "")), f"user:{u['email']}", city=str(body.get("city", "")),
                                     kind=str(body.get("kind", "distributor")), erps=[], with_key=False)
    add_member(st, p["id"], u["sub"], "owner", f"user:{u['email']}")
    return p, st.get(PLATFORM, f"USER#{u['sub']}")


# ------------------------------------------------------------------ invites (app accounts)
def create_invite(st: Store, tenant: str, role: str, actor: str, email: str = "") -> dict:
    if role not in MEMBER_ROLES:
        raise ValueError("role must be owner or staff")
    code = "ZI-" + secrets.token_hex(4).upper()
    exp = int(time.time()) + INVITE_DAYS * 86400
    rec = {"tenant": tenant, "role": role, "email": normalize_email(email) if email else "", "created_by": actor,
           "expires": exp, "status": "open"}
    st.put(PLATFORM, f"INVITE#{_h(code)}", rec)
    ref = {"id": _h(code)[:12], "role": role, "email": rec["email"], "expires": exp, "status": "open", "created": _now(),
           "hint": code[:5] + "…"}
    st.put(tenant, f"INVITEREF#{ref['id']}", ref)
    st.audit(tenant, actor, "team.invite_created", {"role": role, "email": rec["email"]})
    return {"code": code, "role": role, "expires": exp, "note": "share this code once; it works for 7 days"}


def accept_invite(st: Store, claims: dict, code: str) -> dict:
    u = user(st, claims)
    sk = f"INVITE#{_h(code or '')}"
    inv = st.get(PLATFORM, sk)
    if not inv or inv.get("status") != "open" or inv.get("expires", 0) < time.time():
        raise ValueError("invite code is wrong or expired")
    if inv.get("email") and inv["email"] != (u.get("email") or "").lower():
        raise PermissionError("this invite is for another email address")
    if not st.transition(PLATFORM, sk, "open", inv | {"status": "used", "used_by": u["sub"], "used_at": _now()}):
        raise PermissionError("conflict: this invite was just used")
    ref = st.get(inv["tenant"], f"INVITEREF#{_h(code)[:12]}")
    if ref:
        st.put(inv["tenant"], f"INVITEREF#{ref['id']}", ref | {"status": "used", "used_by": u.get("email")})
    return add_member(st, inv["tenant"], u["sub"], inv["role"], f"invite:{u.get('email')}")


# ------------------------------------------------------------------ WhatsApp numbers
def create_phone_link(st: Store, tenant: str, role: str, name: str, actor: str, sub: str = "") -> dict:
    """A code the person sends from their own WhatsApp ("LINK 123456") to the Zariya number. Sending it from the
    phone proves the number is theirs, and opens Meta's 24-hour window so Zariya can reply."""
    if role not in MEMBER_ROLES:
        raise ValueError("role must be owner or staff")
    code = f"{secrets.randbelow(900000) + 100000}"
    st.put(PLATFORM, f"WALINK#{code}", {"tenant": tenant, "role": role, "name": (name or "staff")[:60], "sub": sub,
                                         "created_by": actor, "expires": int(time.time()) + LINK_MINUTES * 60, "status": "open"})
    st.audit(tenant, actor, "whatsapp.link_code_created", {"role": role, "name": (name or "staff")[:60]})
    return {"code": code, "message": f"LINK {code}", "expires_in_minutes": LINK_MINUTES}


def complete_phone_link(st: Store, phone: str, code: str, profile_name: str = "") -> dict | None:
    """Inbound "LINK <code>" from `phone`. Returns the new phone record, or None if the code is wrong/expired."""
    sk = f"WALINK#{code}"
    rec = st.get(PLATFORM, sk)
    if not rec or rec.get("status") != "open" or rec.get("expires", 0) < time.time():
        return None
    if not st.transition(PLATFORM, sk, "open", rec | {"status": "used", "phone": phone, "used_at": _now()}):
        return None
    prev = st.get(PLATFORM, f"WAPHONE#{phone}")
    if prev and prev.get("tenant") != rec["tenant"]:
        st.delete(prev["tenant"], f"WASTAFF#{phone}")  # one number belongs to one business at a time
        st.audit(prev["tenant"], "whatsapp", "whatsapp.number_moved_away", {"phone": mask_phone(phone)})
    out = {"phone": phone, "tenant": rec["tenant"], "role": rec["role"], "name": rec["name"] or profile_name, "sub": rec.get("sub", ""),
           "linked_at": _now(), "profile_name": profile_name[:60]}
    st.put(PLATFORM, f"WAPHONE#{phone}", out)
    st.put(rec["tenant"], f"WASTAFF#{phone}", out)
    if rec.get("sub"):
        u = st.get(PLATFORM, f"USER#{rec['sub']}")
        if u:
            st.put(PLATFORM, f"USER#{rec['sub']}", u | {"phone": phone})
    st.audit(rec["tenant"], f"whatsapp:{mask_phone(phone)}", "whatsapp.number_linked", {"role": rec["role"], "name": out["name"]})
    return out


def unlink_phone(st: Store, tenant: str, phone: str, actor: str) -> dict:
    rec = st.get(tenant, f"WASTAFF#{phone}")
    if not rec:
        raise ValueError("number not linked to this business")
    st.delete(tenant, f"WASTAFF#{phone}")
    cur = st.get(PLATFORM, f"WAPHONE#{phone}")
    if cur and cur.get("tenant") == tenant:
        st.delete(PLATFORM, f"WAPHONE#{phone}")
    st.audit(tenant, actor, "whatsapp.number_unlinked", {"phone": mask_phone(phone), "role": rec.get("role")})
    return {"unlinked": mask_phone(phone)}


def phone_owner(st: Store, phone: str) -> dict | None:
    return st.get(PLATFORM, f"WAPHONE#{phone}")


def owner_phones(st: Store, tenant: str) -> list[str]:
    return [w["phone"] for w in st.query(tenant, "WASTAFF#", limit=500) if w.get("role") == "owner"]
