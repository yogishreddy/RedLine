"""Replay a synthetic stress-test journey without a server or phone connection."""
import argparse
import json
import random

from journeys import journey


def replay(seed, start=1798761600):
    state = random.getstate()
    trace = []
    try:
        _, outcomes, problems = journey(seed, trace=trace, start=start)
    finally:
        random.setstate(state)
    # Crash diagnostics from the stress runner may include raw exception text.
    return dict(seed=seed, start=start, outcomes=outcomes, transitions=trace,
                problems=["simulation crashed"] if "CRASH" in outcomes else sorted(problems))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("seed", type=int)
    parser.add_argument("--start", type=int, default=1798761600, help="Unix time in seconds")
    args = parser.parse_args()
    report = replay(args.seed, args.start)
    print(json.dumps(report, indent=2))
    raise SystemExit(int(bool(report["problems"])))
