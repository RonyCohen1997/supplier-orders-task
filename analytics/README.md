# Part 5: delivery report

```sh
python3 analytics/delivery_report.py          # reads data/task_data.json, prints JSON
python3 -m pytest analytics                   # tests (pip install -r requirements-dev.txt)
```

Plain Python 3.10+, standard library only.

## Result on the task data

| Supplier | Deliveries | On time | On-time % |
|---|---|---|---|
| Gamma Plastics | 3 | 1 | 33.33 |
| Alpha Components | 3 | 2 | 66.67 |
| Beta Logistics | 4 | 3 | 75.00 |

**Pending (not delivered yet): 1** (D12).

**Rejected:**

| Id | Reason |
|---|---|
| D05 | duplicate of an earlier record (first one kept) |
| D08 | invalid due date `2026-06-31` |
| D10 | missing supplier |
| D13 | invalid delivered date `15/08/2026` |

## What I found in the data and what I decided

| Problem | Records | Decision |
|---|---|---|
| Same supplier spelled differently: spaces, case | D02 `alpha components `, D06 `BETA LOGISTICS`, D09 ` Gamma Plastics` | **Merged.** The match key is the name with spaces trimmed and collapsed, and case ignored (`casefold`). The report shows the spelling used most often. |
| Same id twice, identical content | D05 | **Keep the first, reject the copy.** It's the same delivery exported twice, and counting it twice would inflate Beta's numbers. |
| Same id twice, different content | (none in this data) | **Reject all copies.** There's no way to know which one is right, and guessing would skew the result. |
| Date that is not a real day | D08 due `2026-06-31` | **Rejected.** The task says only YYYY-MM-DD is valid, and June has 30 days. Guessing June 30 or July 1 would be inventing data. |
| Date in another format | D13 delivered `15/08/2026` | **Rejected**, as the task requires, even though the intended date is obvious. |
| Missing supplier | D10 `null` | **Rejected.** The delivery can't be attributed to anyone. |
| Not delivered yet | D12 `delivered: null` | **Pending.** Counted separately and left out of the percentage, as the task says. It's only counted if its other fields are valid. |

Other rules:
- **On time means delivered on or before the due date**, inclusive. D03, D04 and D11 were delivered on their due date and count as on time.
- **"Strict YYYY-MM-DD"** means a regex for the exact shape, then `date.fromisoformat` to check that the day exists. The regex is needed because `fromisoformat` alone also accepts `20260815`.
- **Checks run in a fixed order**: id, supplier, due date, delivered date. Each rejected record gets a single reason: the first problem found.
- **Percentages** are rounded to 2 decimals. Sorting is lowest percentage first, then by name.
