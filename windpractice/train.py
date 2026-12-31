"""Compare score and acoustic features on two recording dates."""

import argparse
import csv
from pathlib import Path

import numpy as np
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error
from sklearn.model_selection import GroupKFold, cross_val_predict

SCORE = ("pitch", "up", "down", "before", "after", "phase")
ATTACK = ("period", "flux", "head", "body")


def evaluate(rows, train_day, check_day):
    """Use the second date only for scoring. Never split overlapping triplets at random."""
    train = [r for r in rows if r["day"] == train_day]
    probe = [r for r in rows if r["day"] == check_day]
    if not train or not probe or train_day == check_day:
        raise ValueError("Choose two different dates present in the input.")
    if {r["take"] for r in train} & {r["take"] for r in probe}:
        raise ValueError("A take occurs in both groups.")
    bars = np.array([int(r["bar"]) for r in train])
    if len(set(bars)) < 5:
        raise ValueError("GroupKFold requires at least five distinct training bars.")

    def matrix(group, fields):
        values = np.array([[float(r[k]) for k in fields] for r in group])
        if not np.isfinite(values).all():
            raise ValueError("Check the CSV for non-finite values.")
        return values

    y = matrix(train, ["near"]).ravel()
    target = matrix(probe, ["near"]).ravel()
    result = {}
    for label, fields in [("score", SCORE), ("acoustic", SCORE + ATTACK)]:
        x = matrix(train, fields)
        model = RandomForestRegressor(
            n_estimators=140,
            min_samples_leaf=8,
            max_features=0.8,
            random_state=29,
            n_jobs=2,
        )
        held_bars = cross_val_predict(model, x, y, cv=GroupKFold(5), groups=bars)
        model.fit(x, y)
        held_day = model.predict(matrix(probe, fields))
        result[label] = (
            mean_absolute_error(y, held_bars),
            mean_absolute_error(target, held_day),
        )
    return result


def synthetic_rows():
    """Planted relationship for a smoke test. No performer data."""
    rng = np.random.default_rng(29)
    for day in ("A", "B"):
        for bar in range(1, 13):
            for _ in range(12):
                head = rng.uniform(-20, -3)
                yield dict(
                    day=day,
                    take=day,
                    bar=bar,
                    pitch=int(rng.integers(46, 68)),
                    up=int(rng.integers(-6, 7)),
                    down=int(rng.integers(-6, 7)),
                    before=1,
                    after=1,
                    phase=int(rng.integers(0, 12)),
                    period=rng.uniform(0.5, 1),
                    flux=rng.uniform(0.1, 0.8),
                    head=head,
                    body=-18,
                    near=-1.5 * (head + 12) + rng.normal(0, 6),
                )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv_path", nargs="?", type=Path)
    parser.add_argument("--train-day")
    parser.add_argument("--check-day")
    args = parser.parse_args()
    if args.csv_path:
        if not (args.train_day and args.check_day):
            parser.error("Specify --train-day and --check-day for your CSV.")
        with args.csv_path.open(encoding="utf-8-sig", newline="") as f:
            rows = list(csv.DictReader(f))
        scores = evaluate(rows, args.train_day, args.check_day)
    else:
        if args.train_day or args.check_day:
            parser.error("Provide a CSV when choosing dates.")
        print("Synthetic smoke test only. These are not the reported results.")
        scores = evaluate(list(synthetic_rows()), "A", "B")
    print("MAE (ms)       held bars   other day")
    for label, (bars, day) in scores.items():
        print(f"{label:12} {bars:10.2f} {day:11.2f}")


if __name__ == "__main__":
    main()
