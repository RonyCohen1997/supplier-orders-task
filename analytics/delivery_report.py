"""On-time delivery report from the legacy delivery_log (Part 5).

Usage:  python3 analytics/delivery_report.py [path/to/task_data.json]

The log comes from an old system and is not clean. Each kind of problem and
what this code does about it is listed in analytics/README.md. In short:
  - supplier names that differ only in spaces or case are the same supplier
  - a record with a missing supplier or a date not in YYYY-MM-DD is rejected
  - an id seen twice with the same content: first kept, the copy rejected
  - an id seen twice with different content: all copies rejected
  - delivered = null means "not delivered yet": counted as pending, not scored
"""

import json
import re
import sys
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

DATE_FORMAT = re.compile(r"\d{4}-\d{2}-\d{2}")


def parse_date(value: object) -> date | None:
    """A real calendar date written exactly as YYYY-MM-DD, else None.

    The regex comes first because date.fromisoformat also accepts other ISO
    forms such as "20260815". fromisoformat then rejects impossible days
    such as 2026-06-31.
    """
    if not isinstance(value, str) or not DATE_FORMAT.fullmatch(value):
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        return None


def supplier_key(name: str) -> str:
    """Matching key: ' alpha  Components ' and 'ALPHA COMPONENTS' are equal."""
    return " ".join(name.split()).casefold()


def delivery_report(delivery_log: list[dict]) -> dict:
    """Per-supplier on-time rate, pending count and rejected records.

    Returns:
      suppliers: [{supplier, deliveries, on_time, on_time_pct}], lowest % first
      pending:   records not delivered yet (not part of any percentage)
      rejected:  [{id, reason}], in log order
    """
    rejected: list[dict] = []

    # 1. Duplicate ids. Look at all copies of an id before deciding.
    copies: dict[object, list[dict]] = defaultdict(list)
    for record in delivery_log:
        copies[record.get("id")].append(record)

    unique: list[dict] = []
    seen: set = set()
    for record in delivery_log:
        record_id = record.get("id")
        same_id = copies[record_id]
        if record_id is None:
            rejected.append({"id": None, "reason": "missing id"})
        elif any(other != same_id[0] for other in same_id):
            rejected.append({"id": record_id, "reason": "conflicting records share this id"})
        elif record_id in seen:
            rejected.append({"id": record_id, "reason": "duplicate of an earlier record (first one kept)"})
        else:
            seen.add(record_id)
            unique.append(record)

    # 2. Validate each record. Rejected records are not counted anywhere.
    deliveries: list[tuple[str, bool]] = []  # (supplier key, on time?)
    spellings: dict[str, Counter] = defaultdict(Counter)
    pending = 0
    for record in unique:
        record_id = record["id"]
        name = record.get("supplier")
        if not isinstance(name, str) or not name.strip():
            rejected.append({"id": record_id, "reason": "missing supplier"})
            continue
        due = parse_date(record.get("due"))
        if due is None:
            rejected.append({"id": record_id, "reason": f"invalid due date {record.get('due')!r} (must be a real date as YYYY-MM-DD)"})
            continue

        key = supplier_key(name)
        spellings[key][" ".join(name.split())] += 1

        if record.get("delivered") is None:
            pending += 1
            continue
        delivered = parse_date(record["delivered"])
        if delivered is None:
            rejected.append({"id": record_id, "reason": f"invalid delivered date {record['delivered']!r} (must be a real date as YYYY-MM-DD)"})
            continue
        deliveries.append((key, delivered <= due))  # on the due date = on time

    # 3. Per-supplier rates. The name shown is the spelling used most often.
    totals: dict[str, list[int]] = defaultdict(lambda: [0, 0])  # [deliveries, on time]
    for key, on_time in deliveries:
        totals[key][0] += 1
        totals[key][1] += on_time

    suppliers = [
        {
            "supplier": spellings[key].most_common(1)[0][0],
            "deliveries": count,
            "on_time": on_time,
            "on_time_pct": round(100 * on_time / count, 2),
        }
        for key, (count, on_time) in totals.items()
    ]
    suppliers.sort(key=lambda row: (row["on_time_pct"], row["supplier"]))

    return {"suppliers": suppliers, "pending": pending, "rejected": rejected}


if __name__ == "__main__":
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).parent.parent / "data" / "task_data.json"
    log = json.loads(path.read_text())["delivery_log"]
    print(json.dumps(delivery_report(log), indent=2))
