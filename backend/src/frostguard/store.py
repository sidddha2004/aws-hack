"""Persistence. DynamoDB single-table design in AWS, a JSON file locally.

Item layout (pk / sk):
  REPORT        / <created_at ISO>#<id>   hazard reports, auto-expired by DynamoDB TTL (expires_at)
  CORRIDOR#<id> / LATEST                  latest scheduled corridor assessment
  STATE         / <key>                   small bits of state (e.g. last alert sent)
"""

from __future__ import annotations

import json
import os
import threading
import time
import zlib
from pathlib import Path


class DynamoStore:
    def __init__(self, table_name: str):
        import boto3

        self.table = boto3.resource("dynamodb").Table(table_name)

    def put_report(self, report: dict) -> None:
        self.table.put_item(Item={
            "pk": "REPORT",
            "sk": f"{report['created_at']}#{report['id']}",
            "data": json.dumps(report),
            "expires_at": int(report["expires_at_epoch"]),
        })

    def list_reports(self, since_iso: str) -> list[dict]:
        from boto3.dynamodb.conditions import Key

        items, kwargs = [], {"KeyConditionExpression": Key("pk").eq("REPORT") & Key("sk").gte(since_iso)}
        while True:
            resp = self.table.query(**kwargs)
            items.extend(resp.get("Items", []))
            if "LastEvaluatedKey" not in resp:
                break
            kwargs["ExclusiveStartKey"] = resp["LastEvaluatedKey"]
        now = time.time()
        # TTL deletion can lag by hours, so filter expired items explicitly.
        return [json.loads(i["data"]) for i in items if int(i.get("expires_at", 0)) > now]

    def put_doc(self, pk: str, sk: str, doc: dict) -> None:
        # Corridor docs with ~135 micro-segments are large; compress to stay far below the 400 KB item limit.
        blob = zlib.compress(json.dumps(doc, separators=(",", ":")).encode("utf-8"), 6)
        self.table.put_item(Item={"pk": pk, "sk": sk, "blob": blob})

    def get_doc(self, pk: str, sk: str) -> dict | None:
        item = self.table.get_item(Key={"pk": pk, "sk": sk}).get("Item")
        if not item:
            return None
        if "blob" in item:
            return json.loads(zlib.decompress(bytes(item["blob"])).decode("utf-8"))
        return json.loads(item["data"])


class FileStore:
    """Local development store. Not for production use."""

    def __init__(self, path: Path):
        self.path = path
        self.lock = threading.Lock()
        self.data = json.loads(path.read_text("utf-8")) if path.exists() else {"reports": [], "docs": {}}

    def _save(self) -> None:
        self.path.write_text(json.dumps(self.data, indent=1), "utf-8")

    def put_report(self, report: dict) -> None:
        with self.lock:
            self.data["reports"].append(report)
            self._save()

    def list_reports(self, since_iso: str) -> list[dict]:
        now = time.time()
        with self.lock:
            return [r for r in self.data["reports"] if r["created_at"] >= since_iso and r["expires_at_epoch"] > now]

    def put_doc(self, pk: str, sk: str, doc: dict) -> None:
        with self.lock:
            self.data["docs"][f"{pk}|{sk}"] = doc
            self._save()

    def get_doc(self, pk: str, sk: str) -> dict | None:
        return self.data["docs"].get(f"{pk}|{sk}")


_store = None


def get_store():
    global _store
    if _store is None:
        table = os.environ.get("TABLE_NAME")
        if table:
            _store = DynamoStore(table)
        else:
            _store = FileStore(Path(os.environ.get("LOCAL_STORE_PATH", ".localdata.json")))
    return _store
