# RedLine
Takes a platelet request and follows it until the blood centre confirms the unit was issued.

Run (no calls): `.venv/bin/python server.py`, then open http://localhost:8787

Run with real calls:
1. `ngrok http 8787` and copy the https address.
2. `.venv/bin/python server.py --public-url https://YOUR-ADDRESS --allow-calls` (updates the four Bolna agents first)
3. Dashboard > People and phones: set agreed, Bolna-verified phones. Anyone left on "Simulated" is scripted.
4. New request > Real calls. This spends Bolna credit.

Other options: `--call-limit N` caps real calls per run (default 20). `--pace real` uses real follow-up gaps.  Reset: stop the server and delete `data/ek.db*`.

## Tests
- All suites: `.venv/bin/python -m pytest -q tests`. Thousands of random journeys: `.venv/bin/python tests/journeys.py 3000`.
- `test_rules` official rules. `test_case_flow` step by step. `test_real_life` named situations. `test_server` access and limits. `test_agents` agent setup matches the code. `test_real_calls` replays real calls. `test_journeys` random people.
- Found a bug? Add it to `test_real_life.py` first, see it fail, then fix it. After a real intake call: `.venv/bin/python save_call.py CALL_ID short-name`.
- `.venv/bin/python hospitals.py` refreshes the hospital list (OpenStreetMap contributors, ODbL).

## Design
- [docs/SETUP.md](docs/SETUP.md): install and run it on your own computer.
- [docs/DESIGN.md](docs/DESIGN.md): how the whole system works. [docs/DATABASE.md](docs/DATABASE.md): database map, statuses and every column. `test_docs` fails if the database map falls behind the code.

## Files
- `engine.py` decides every step and checks every tool call. `tools.py` defines the tools. `eligibility.py` holds the official rules.
- `bolna.py` holds the agents' instructions and places calls. `simulate.py` plays scripted people. `stock.py` reads e-RaktKosh.
- Only tool calls (with a secret) and the centre page (with its key) are reachable through the tunnel. The dashboard is local only.

Voice quality problems and the plan to fix them: see VOICE_NOTES.md.

### Replay a simulated journey

From `ek_unit`, run `python tests/replay.py 12 > trace.json`. Supply any integer seed.
The simulator uses a fixed clock by default. Pass `--start UNIX_SECONDS` to set a different start.
Use the same seed, start, Python version and revision to reproduce a run. The original stress runner uses its own clock.
The JSON records changes sampled after each simulation step, including booking states, issued units and review flags.
It omits names, PINs, phone numbers and transcripts. A nonzero exit signals a failed check or crash.
