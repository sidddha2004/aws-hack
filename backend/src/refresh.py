"""Scheduled Lambda (Amazon EventBridge Scheduler).

Recomputes the monitored corridor's risk every run, stores it in DynamoDB, and
emails an SNS briefing when the corridor newly enters High/Critical risk.
"""

from __future__ import annotations

import logging
import os

from frostguard import analysis, aws_extras
from frostguard.store import get_store

logging.getLogger().setLevel(os.environ.get("LOG_LEVEL", "INFO"))
log = logging.getLogger(__name__)


def _briefing(doc: dict) -> str:
    lines = [f"FrostGuard corridor briefing: {doc['corridor']['name']}", f"Generated {doc['generated_at']}", ""]
    s = doc["summary"]
    lines.append(f"Highest risk: {s['max_level'].upper()} ({s['max_score']}/100)")
    by_id = {s["id"]: s for s in doc["segments"]}
    for z in doc.get("zones", []):
        lines.append(f"- {z['name']}, {z['length_km']} km: {z['level'].upper()} up to {z['max_score']}/100, "
                     f"{z['eta_start']}–{z['eta_end']}")
        lines.extend(f"    * {r}" for r in by_id[z["worst_segment_id"]]["reasons"][:3])
    best = next((o for o in doc.get("departure_options", []) if o.get("is_best")), None)
    if best:
        lines += ["", f"Lowest-risk departure in the next hours: {best['departure_local']} "
                      f"(max {best['summary']['max_level']} {best['summary']['max_score']}/100)"]
    lines += ["", *doc["disclaimers"]]
    return "\n".join(lines)


def handler(event=None, context=None):
    store = get_store()
    results = {}
    for cid in analysis.CORRIDORS:
        doc = analysis.analyse_corridor(cid, store)
        store.put_doc(f"CORRIDOR#{cid}", "LATEST", doc)

        dangerous = doc["summary"]["max_level"] in ("high", "critical")
        state = store.get_doc("STATE", f"ALERT#{cid}") or {"dangerous": False}
        sent = False
        if dangerous and not state["dangerous"]:
            try:
                sent = aws_extras.publish_briefing(
                    f"FrostGuard: {doc['summary']['max_level'].upper()} risk on {doc['corridor']['name']}",
                    _briefing(doc),
                )
            except Exception:
                log.exception("SNS publish failed")
        store.put_doc("STATE", f"ALERT#{cid}", {"dangerous": dangerous, "updated_at": doc["generated_at"]})
        results[cid] = {"max_score": doc["summary"]["max_score"], "max_level": doc["summary"]["max_level"],
                        "briefing_sent": sent}
        log.info("corridor %s refreshed: %s", cid, results[cid])
    return results
