"""Recalculate development metrics from aggregate counts. Standard library only."""

import csv
import json
from pathlib import Path

RESULTS = Path(__file__).resolve().parent / "results"


def violin():
    with (RESULTS / "violin.csv").open() as f:
        rows = list(csv.DictReader(f))

    def total(column, group=None):
        return sum(
            int(r[column]) * int(r["files"])
            for r in rows
            if group is None or r["group"] == group
        )

    files = sum(int(r["files"]) for r in rows)
    print(f"Violin: {files} recordings, {total('refs')} transitions")
    for name in ["H", "U", "safe"]:
        hits = total(name + "_hits")
        same = total(name + "_hits", "same")
        extra = total(name + "_extra")
        print(
            f"{name:5} {hits} hits ({hits / total('refs'):.1%}), "
            f"{same}/{total('refs', 'same')} same pitch, {extra} extra"
        )


def trombone():
    data = json.loads((RESULTS / "timing.json").read_text())
    print("Trombone MAE (ms)")
    for split, sums in data.items():
        values = [sums[field] / sums["n"] for field in ("zero", "score", "acoustic")]
        print(
            f"{split} (n={sums['n']}): zero {values[0]:.2f}, "
            f"score {values[1]:.2f}, acoustic {values[2]:.2f}"
        )


if __name__ == "__main__":
    violin()
    trombone()
