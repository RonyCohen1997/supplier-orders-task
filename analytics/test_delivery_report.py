import json
from pathlib import Path

import pytest

from delivery_report import delivery_report

TASK_DATA = Path(__file__).parent.parent / "data" / "task_data.json"


def record(id, supplier="Alpha Components", due="2026-05-10", delivered="2026-05-09"):
    return {"id": id, "supplier": supplier, "due": due, "delivered": delivered}


def test_task_data_report():
    log = json.loads(TASK_DATA.read_text())["delivery_log"]
    report = delivery_report(log)

    assert report["suppliers"] == [
        {"supplier": "Gamma Plastics", "deliveries": 3, "on_time": 1, "on_time_pct": 33.33},
        {"supplier": "Alpha Components", "deliveries": 3, "on_time": 2, "on_time_pct": 66.67},
        {"supplier": "Beta Logistics", "deliveries": 4, "on_time": 3, "on_time_pct": 75.0},
    ]
    assert report["pending"] == 1
    assert [(r["id"], r["reason"].split(" ")[0]) for r in report["rejected"]] == [
        ("D05", "duplicate"),
        ("D08", "invalid"),
        ("D10", "missing"),
        ("D13", "invalid"),
    ]


def test_name_variants_are_one_supplier_shown_with_the_common_spelling():
    report = delivery_report([
        record("A", "Alpha Components"),
        record("B", "  alpha   components "),
        record("C", "ALPHA COMPONENTS"),
        record("D", "Alpha Components"),
    ])
    assert len(report["suppliers"]) == 1
    assert report["suppliers"][0]["supplier"] == "Alpha Components"
    assert report["suppliers"][0]["deliveries"] == 4


def test_delivered_on_the_due_date_is_on_time():
    report = delivery_report([
        record("A", due="2026-07-15", delivered="2026-07-15"),
        record("B", due="2026-07-15", delivered="2026-07-16"),
    ])
    assert report["suppliers"][0]["on_time"] == 1
    assert report["suppliers"][0]["on_time_pct"] == 50.0


@pytest.mark.parametrize("bad_date", [
    "2026-06-31",   # no such day
    "2026-02-29",   # 2026 is not a leap year
    "15/08/2026",   # DD/MM/YYYY
    "2026-8-5",     # missing zero padding
    "20260815",     # ISO basic format: fromisoformat alone would accept it
    "2026-08-15T10:00:00",
    "",
    20260815,
])
@pytest.mark.parametrize("field", ["due", "delivered"])
def test_dates_not_strict_yyyy_mm_dd_are_rejected(field, bad_date):
    report = delivery_report([record("A", **{field: bad_date})])
    assert report["suppliers"] == []
    assert report["rejected"] == [
        {"id": "A", "reason": f"invalid {field} date {bad_date!r} (must be a real date as YYYY-MM-DD)"}
    ]


def test_exact_duplicate_counts_once():
    report = delivery_report([record("A"), record("A"), record("B")])
    assert report["suppliers"][0]["deliveries"] == 2
    assert report["rejected"] == [{"id": "A", "reason": "duplicate of an earlier record (first one kept)"}]


def test_conflicting_duplicates_are_all_rejected():
    report = delivery_report([record("A", delivered="2026-05-09"), record("A", delivered="2026-05-20")])
    assert report["suppliers"] == []
    assert [r["reason"] for r in report["rejected"]] == ["conflicting records share this id"] * 2


@pytest.mark.parametrize("supplier", [None, "", "   "])
def test_missing_supplier_is_rejected(supplier):
    report = delivery_report([record("A", supplier=supplier)])
    assert report["rejected"] == [{"id": "A", "reason": "missing supplier"}]


def test_pending_is_counted_but_not_scored():
    report = delivery_report([record("A", delivered=None), record("B")])
    assert report["pending"] == 1
    assert report["suppliers"][0]["deliveries"] == 1
    assert report["suppliers"][0]["on_time_pct"] == 100.0


def test_sorted_from_lowest_on_time_rate():
    report = delivery_report([
        record("A", "Good Co"),
        record("B", "Late Co", delivered="2026-06-01"),
    ])
    assert [s["supplier"] for s in report["suppliers"]] == ["Late Co", "Good Co"]


def test_empty_log():
    assert delivery_report([]) == {"suppliers": [], "pending": 0, "rejected": []}
