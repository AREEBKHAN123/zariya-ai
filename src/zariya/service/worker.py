"""Worker Lambda. Invoked by Step Functions (migration workflow) and asynchronously by the API
(photo sync) and EventBridge Scheduler. Actions: parse, await_approval, execute, finalize, fail, sync_photo,
morning_report, morning_report_all, demo_reset. Every action runs inside its business's context (profile, ERPs)."""
from __future__ import annotations

import time

import os

from .. import config, context, platform
from ..migration import apply_cutover, build_plan, default_cutover, execute, unique_ids, xray_report
from ..store import default_store
from .common import adapter, erp_target, ingest, jlog, load_links, load_master, merge_master, save_links, save_master

store = None


def _store():
    global store
    store = store or default_store()
    return store


def _job(tenant, job_id):
    j = _store().get(tenant, f"JOB#{job_id}")
    if not j:
        raise ValueError("job not found")
    return j


def _save(tenant, job):
    job["updated"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    _store().put(tenant, f"JOB#{job['id']}", job)


def _small(stats: dict) -> dict:
    return {k: v for k, v in stats.items() if isinstance(v, (int, float, dict))}


def _merge_results(prev: dict | None, res: dict) -> dict:
    """Accumulate chunk results; keep the file bounded (errors in full, ok rows capped)."""
    rows = (prev or {}).get("results", []) + res["results"]
    errors = (prev or {}).get("errors", []) + res["errors"]
    summ = {k: (prev or {}).get("summary", {}).get(k, 0) + res["summary"][k] for k in ("ok", "errors", "skipped")}
    return {"erp": res["erp"], "results": rows[-3000:], "errors": errors[-1000:], "summary": summ, "done": res["done"]}


def insights(ds) -> dict:
    from .. import credit
    scores = credit.score_customers(ds)
    findings = ds.findings
    daily: dict[str, dict] = {}
    for s in ds.sales:
        if "only_in_" not in " ".join(s.flags):
            d = daily.setdefault(s.date, {"sales": 0.0, "cash_in": 0.0, "invoices": 0})
            d["sales"] += s.total; d["cash_in"] += s.paid or 0; d["invoices"] += 1
    for p in ds.payments:
        if p.direction == "in" and "only_in_" not in " ".join(p.flags):
            daily.setdefault(p.date, {"sales": 0.0, "cash_in": 0.0, "invoices": 0})["cash_in"] += p.amount
    daily = {k: {kk: round(vv, 2) for kk, vv in v.items()} for k, v in sorted(daily.items())[-60:]}
    return {"as_of": credit.as_of_date(ds), "findings": findings, "credit": scores, "daily": daily,
            "summary": {"credit": credit.summary(scores), "reconcile": ds.stats.get("reconcile", {}),
                        "findings": {k: sum(1 for f in findings if f["kind"] == k) for k in
                                     ("leakage", "mismatch", "payment_not_in_books")}}}


DEMO_TENANTS = [t for t in os.environ.get("ZARIYA_DEMO_TENANTS", f"{config.DEMO_TENANT},demo-bilal-store,demo-madina-electric").split(",") if t]


def handler(event, lambda_context=None):
    action, tenant = event["action"], event.get("tenant", platform.PLATFORM)
    st = _store()
    jlog("worker.start", action=action, tenant=tenant, job=event.get("job_id"))
    if tenant != platform.PLATFORM:
        context.bind(tenant, "system", platform.get_profile(st, tenant))
    try:
        return _run(action, tenant, event, st, lambda_context)
    finally:
        try:
            platform.flush_usage(st, context.take_usage())
        except Exception:
            pass
        context.reset()


def _run(action, tenant, event, st, context_=None):
    context = context_  # Lambda context (remaining time); the business context lives in the module `context`
    from .. import context as bizctx

    if action == "morning_report_all":  # one schedule for every active business
        out = {}
        for p in platform.list_tenants(st):
            if p.get("status", "active") != "active":
                continue
            try:
                bizctx.bind(p["id"], "system", p)
                out[p["id"]] = _run("morning_report", p["id"], {"tenant": p["id"]}, st)
            except Exception as e:  # one business failing never stops the others
                out[p["id"]] = {"error": type(e).__name__}
        return out

    if action == "morning_report":  # EventBridge Scheduler, 08:00 Asia/Karachi
        from .. import briefing
        ins = st.get_blob(tenant, "insights/latest.json")
        rep = briefing.build(st, tenant, ins, bizctx.business_name())
        return {"sent": briefing.send(st, tenant, rep)["id"], "date": rep["date"]}

    if action == "demo_reset":  # EventBridge Scheduler, daily: clears the judges' app state, keeps ERP data + audit
        if tenant == platform.PLATFORM:
            return {t: _run("demo_reset", t, {"tenant": t}, st) for t in DEMO_TENANTS}
        if tenant not in DEMO_TENANTS:
            raise PermissionError("demo_reset only runs on demo businesses")
        n = 0
        for prefix in ("RECOVERY#", "OUTBOX#", "FINDING#", "REPORT#"):
            for sk in st.keys(tenant, prefix, limit=5000):
                st.delete(tenant, sk); n += 1
        for p in st.query(tenant, "PROPOSAL#", limit=2000):
            if p.get("status") == "pending":
                p["status"] = "expired"; st.put(tenant, f"PROPOSAL#{p['id']}", p); n += 1
        st.audit(tenant, "scheduler", "demo.reset", {"items": n})
        return {"reset": n}

    if action == "parse":
        job = _job(tenant, event["job_id"])
        src = str(job.get("source") or "")
        if src.startswith("erp:"):  # ERP badlo: the source is another ERP, already clean; no reconcile, no new insights
            return _parse_erp_switch(st, tenant, job, src[4:])
        ds, reports = ingest(st, tenant, job["files"], use_llm=job.get("use_llm", True))
        # insights use the full history (before cut-over): credit score, findings, payment promises
        ins = insights(ds)
        st.put_blob(tenant, "books/full.json", ds.to_dict())  # Zariya Network + staff view read the full history
        st.put_blob(tenant, f"jobs/{job['id']}/insights.json", ins)
        st.put_blob(tenant, "insights/latest.json", ins | {"job": job["id"]})
        cut = apply_cutover(ds, job.get("cutover") or default_cutover(ds)) if job.get("cutover", "auto") else None
        if cut:
            held = cut.pop("held", None)
            st.put_blob(tenant, f"jobs/{job['id']}/held.json", held)
            st.put_blob(tenant, "insights/held.json", held)
        unique_ids(ds)
        st.put_blob(tenant, f"jobs/{job['id']}/dataset.json", ds.to_dict())
        plan = build_plan(ds, job["erps"], cut)
        st.put_blob(tenant, f"jobs/{job['id']}/plan.json", plan)
        xr = xray_report(ds)
        job.update(status="planned", files_report=reports, plan_hash=plan["hash"], plan_counts=plan["counts"],
                   health_before=plan["health_before"], health_after=plan["health_after"], xray_total=xr["total"],
                   warnings=ds.warnings[:50], cutover=cut, plan_amounts=plan["amounts"], stats=_small(ds.stats),
                   insights_summary=ins["summary"])
        st.put_blob(tenant, f"jobs/{job['id']}/xray.json", xr)
        _save(tenant, job)
        return {"tenant": tenant, "job_id": job["id"], "erps": job["erps"], "plan_hash": plan["hash"]}

    if action == "await_approval":  # called with a Step Functions task token; returns immediately
        job = _job(tenant, event["job_id"])
        job.update(status="awaiting_approval", task_token=event["token"])
        _save(tenant, job)
        return {"ok": True}

    if action == "execute":
        job = _job(tenant, event["job_id"])
        if job.get("approved_hash") != job.get("plan_hash"):
            raise PermissionError("plan not approved (hash mismatch): refusing to write to the ERP")
        from ..canonical import Dataset
        ds = Dataset.from_dict(st.get_blob(tenant, f"jobs/{job['id']}/dataset.json"))
        erp = event["erp"]
        progress = {"n": int(event.get("done_ops", 0))}
        # time-boxed chunk: stop well before the Lambda timeout; Step Functions loops until done
        remaining = context.get_remaining_time_in_millis() / 1000 if context else 600
        deadline = time.time() + max(30, remaining - 120)

        import threading
        plock = threading.Lock()

        def on_progress(row):  # called from writer threads: count under a lock, one writer saves at a time
            with plock:
                progress["n"] += 1
                if progress["n"] % 25:
                    return
                try:
                    j = _job(tenant, job["id"])
                    j.setdefault("progress", {})[erp] = progress["n"]
                    _save(tenant, j)
                except Exception:  # progress is cosmetic; never fail a write because of it
                    pass

        target = erp_target(adapter(tenant, erp))
        res = execute(ds, lambda: adapter(tenant, erp), on_progress=on_progress, existing_links=load_links(st, tenant, erp, target),
                      threads=min(config.ERP_WRITE_THREADS, _max_threads(erp)), deadline=deadline,
                      checkpoint=lambda links: save_links(st, tenant, erp, links, target), checkpoint_every=200)
        save_links(st, tenant, erp, res["links"], target)
        bizctx.add_usage("erp_writes", res["summary"]["ok"])
        prev = st.get_blob(tenant, f"jobs/{job['id']}/result_{erp}.json") if event.get("chunk") else None
        merged = _merge_results(prev, res)
        st.put_blob(tenant, f"jobs/{job['id']}/result_{erp}.json", merged)
        chunk = int(event.get("chunk", 0)) + 1
        st.audit(tenant, "migration-engine", "migration.erp_write",
                 {"job": job["id"], "erp": erp, "plan_hash": job["plan_hash"], "chunk": chunk, "done": res["done"], **res["summary"]})
        j = _job(tenant, job["id"])
        j.setdefault("progress", {})[erp] = progress["n"]
        _save(tenant, j)
        return {"tenant": tenant, "job_id": job["id"], "erp": erp, "done": res["done"], "chunk": chunk,
                "done_ops": progress["n"], **merged["summary"]}

    if action == "finalize":
        job = _job(tenant, event["job_id"])
        from ..canonical import Dataset
        ds = Dataset.from_dict(st.get_blob(tenant, f"jobs/{job['id']}/dataset.json"))
        save_master(st, tenant, merge_master(load_master(st, tenant), ds))
        for r in event.get("results", []):  # drift detector compares each ERP with what Zariya wrote there
            st.put(tenant, f"BOOKS#written#{r['erp']}", {"job": job["id"], "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())})
        job.update(status="done", results={r["erp"]: {k: r[k] for k in ("ok", "errors", "skipped")} for r in event.get("results", [])})
        job.pop("task_token", None)
        if str(job.get("source") or "").startswith("erp:"):  # Zariya Switch: prove the books match right away
            try:
                job["proof"] = _switch_proof(st, tenant, job)
            except Exception as e:  # the proof can be re-run from the API; the switch itself is done
                job["proof_error"] = type(e).__name__
        _save(tenant, job)
        return {"ok": True}

    if action == "fail":
        job = _job(tenant, event["job_id"])
        job.update(status=event.get("status", "failed"), error=str(event.get("error", ""))[:500])
        job.pop("task_token", None)
        _save(tenant, job)
        return {"ok": True}

    if action == "switch_proof":
        job = _job(tenant, event["job_id"])
        job["proof"] = _switch_proof(st, tenant, job)
        _save(tenant, job)
        return job["proof"]

    if action == "bridge_seed":
        return _bridge_seed(st, tenant, event["bridge_id"])

    if action == "bridge_run":
        return _bridge_run(st, tenant, event["bridge_id"], bool(event.get("resync_stock")))

    if action == "bridge_all":  # EventBridge Scheduler: every active bridge of every active business
        out = {}
        for prof in platform.list_tenants(st):
            if prof.get("status", "active") != "active":
                continue
            for b in st.query(prof["id"], "BRIDGE#", limit=50):
                if b.get("status") in ("active", "running"):
                    try:
                        bizctx.bind(prof["id"], "system", prof)
                        out[f"{prof['id']}/{b['id']}"] = _bridge_run(st, prof["id"], b["id"])
                    except Exception as e:  # one bridge failing never stops the others
                        out[f"{prof['id']}/{b['id']}"] = {"error": type(e).__name__}
        return out

    if action == "sync_photo":
        from ..parsers.photo import read_photo
        from ..canonical import Dataset
        from ..sync import propose
        raw = st.get_blob(tenant, event["key"], as_json=False)
        name = event["key"].rsplit("/", 1)[-1]
        _, meta = read_photo(name, raw, Dataset())
        ins = st.get_blob(tenant, "insights/latest.json")
        ps = propose(st, tenant, load_master(st, tenant), photo_events=meta["events"], transcript=meta["transcript"],
                     photo_name=name, sender=event.get("sender", "owner"), channel="photo", insights=ins,
                     settings=bizctx.profile().get("settings"))
        return {"proposals": [p["id"] for p in ps]}

    if action == "wa_inbound":  # Meta webhook messages, acknowledged by the API Lambda, processed here
        from .. import wa_bot, whatsapp
        snd, out = whatsapp.sender(), []
        for d in event.get("messages", [])[:20]:
            try:
                out.append(wa_bot.handle(st, whatsapp.Inbound(**d), snd))
            except Exception as e:  # one bad message must not drop the others
                jlog("whatsapp.inbound_error", error=type(e).__name__, detail=str(e)[:200])
                out.append({"action": "error"})
        return {"results": out}

    raise ValueError(f"unknown action {action}")


def _parse_erp_switch(st, tenant: str, job: dict, src_erp: str) -> dict:
    """Zariya Switch: read the source ERP (open documents or balances), map units/entities, plan; the owner approves."""
    from .. import switch
    from ..adapters.registry import ADAPTERS
    src = adapter(tenant, src_erp)
    strategy = job.get("strategy") or "open_documents"
    note = None
    if strategy == "open_documents" and not src.supports("documents"):
        strategy, note = "balances", f"{src_erp} has no document reader yet: switched with one opening balance per party"
    llm = switch.llm_units if job.get("ai_units", True) and not st.local else None
    ds, snap, rep = switch.export(src, time.strftime("%Y-%m-%d"), strategy, job.get("uom_map"), llm)
    rep |= switch.entity_map(ADAPTERS[src_erp], [ADAPTERS[e] for e in job["erps"]])
    if note:
        rep["note"] = note
    unique_ids(ds)
    st.put_blob(tenant, f"jobs/{job['id']}/dataset.json", ds.to_dict())
    st.put_blob(tenant, f"jobs/{job['id']}/switch.json", rep)
    st.put_blob(tenant, f"jobs/{job['id']}/snapshot.json", snap)
    plan = build_plan(ds, job["erps"], None)
    st.put_blob(tenant, f"jobs/{job['id']}/plan.json", plan)
    xr = xray_report(ds)
    st.put_blob(tenant, f"jobs/{job['id']}/xray.json", xr)
    job.update(status="planned", files_report=[{"file": f"{src_erp} (live ERP export, {strategy})", "parties": len(ds.parties), "items": len(ds.items),
                                                "open_sales": len(ds.sales), "open_bills": len(ds.purchases), "openings": len(ds.openings),
                                                "stock": len(ds.stock)}],
               plan_hash=plan["hash"], plan_counts=plan["counts"], health_before=plan["health_before"], health_after=plan["health_after"],
               xray_total=xr["total"], warnings=ds.warnings[:50], plan_amounts=plan["amounts"], stats=_small(ds.stats), strategy=strategy,
               switch={"source": src_erp, "strategy": strategy, "units_to_review": len(rep["units_to_review"]),
                       "adjustments": len(rep["adjustments"]), "gaps": rep["gaps"], "counts": snap["counts"],
                       "receivable_total": round(sum(snap["receivables"].values()), 2), "payable_total": round(sum(snap["payables"].values()), 2),
                       "note": note})
    _save(tenant, job)
    return {"tenant": tenant, "job_id": job["id"], "erps": job["erps"], "plan_hash": plan["hash"]}


def _switch_proof(st, tenant: str, job: dict) -> dict:
    """Books-match proof for each target of a finished switch (udhaar, payables, stock vs the source snapshot)."""
    from .. import switch
    snap = st.get_blob(tenant, f"jobs/{job['id']}/snapshot.json")
    if not snap:
        return {}
    out = {}
    for erp in job["erps"]:
        try:
            pr = switch.books_match(adapter(tenant, erp), snap)
        except Exception as e:  # reading the target failed: say so, never pretend it matched
            pr = {"verdict": "error", "summary": f"{erp}: could not read the target ERP ({type(e).__name__})", "target": erp}
        st.put_blob(tenant, f"jobs/{job['id']}/proof_{erp}.json", pr)
        out[erp] = {"verdict": pr["verdict"], "summary": pr["summary"]}
    st.audit(tenant, "system", "switch.proof", {"job": job["id"], "result": out})
    return out


def _bridge_run(st, tenant: str, bid: str, resync_stock: bool = False) -> dict:
    """Dual-run: new activity in the source ERP becomes pending proposals for the target ERP (owner approves each).
    A lock (status active -> running) stops the scheduler and a manual run from proposing the same change twice."""
    from .. import switch
    from ..sync import proposal_from_doc
    sk = f"BRIDGE#{bid}"
    b = st.get(tenant, sk)
    if not b:
        raise ValueError("bridge not found")
    now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    stale = b.get("status") == "running" and b.get("run_started", "") < time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() - 900))
    if b.get("status") != "active" and not stale:
        return {"skipped": f"bridge is {b.get('status')}"}
    if not st.transition(tenant, sk, ("active", "running") if stale else "active", dict(b, status="running", run_started=now)):
        return {"skipped": "already running"}
    ids, conflicts, err = [], [], None
    try:
        state = st.get_blob(tenant, f"bridges/{bid}/state.json") or {}
        events, conflicts, mark = switch.bridge_changes(adapter(tenant, b["source"]), state, b.get("watermark", ""), time.strftime("%Y-%m-%d"))
        if resync_stock:  # the proof found stock differences: propose the source's count for each of them
            have = {e["object"].item_id for e in events if e["type"] == "stock"}
            events += [e for e in switch.stock_resync(adapter(tenant, b["source"]), adapter(tenant, b["target"])) if e["object"].item_id not in have]
        for e in events:
            p = proposal_from_doc(st, tenant, e["dataset"], e["kind"], e["object"], raw=e["raw"], channel=f"bridge:{b['source']}->{b['target']}",
                                  sender="bridge", reason=f"dual-run {b['source']} -> {b['target']}")
            p |= {"target_erp": b["target"], "bridge": bid}
            st.put(tenant, f"PROPOSAL#{p['id']}", p)
            ids.append(p["id"])
        st.put_blob(tenant, f"bridges/{bid}/state.json", state)
        b["watermark"] = mark
    except Exception as e:  # the source ERP was unreachable: the next run retries from the same watermark
        err = f"{type(e).__name__}: {str(e)[:200]}"
    cur = st.get(tenant, sk) or b
    cur |= {"watermark": b.get("watermark", ""), "last_run": now, "runs": int(cur.get("runs", 0)) + 1,
            "last_result": {"proposed": len(ids), "conflicts": len(conflicts), "error": err},
            "conflicts": (conflicts + cur.get("conflicts", []))[:50]}
    if not st.transition(tenant, sk, "running", dict(cur, status="active")):
        st.put(tenant, sk, cur)  # paused/stopped meanwhile: keep that status, still save progress
    if ids or conflicts:
        st.audit(tenant, "bridge", "bridge.run", {"bridge": bid, "proposals": ids[:50], "conflicts": len(conflicts)})
    return {"bridge": bid, "proposed": len(ids), "conflicts": len(conflicts), "error": err}


def _bridge_seed(st, tenant: str, bid: str) -> dict:
    from .. import switch
    sk = f"BRIDGE#{bid}"
    b = st.get(tenant, sk)
    if not b or b.get("status") != "seeding":
        return {"skipped": True}
    try:
        state, mark = switch.seed_bridge(adapter(tenant, b["source"]))
    except Exception as e:
        b |= {"status": "error", "error": f"{type(e).__name__}: {str(e)[:200]}"}
        st.put(tenant, sk, b)
        return {"error": b["error"]}
    st.put_blob(tenant, f"bridges/{bid}/state.json", state)
    st.transition(tenant, sk, "seeding", dict(b, status="active", watermark=mark, seeded_docs=len(state)))
    return {"bridge": bid, "seeded": len(state)}


def _max_threads(erp: str) -> int:
    from ..adapters.registry import ADAPTERS
    return getattr(ADAPTERS.get(erp), "max_threads", 1)
