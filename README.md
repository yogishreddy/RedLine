# RedLine | Blood and platelet coordination

**[Live Demo](https://redline-ai.onrender.com/)** · Explore a simulated donor cancellation and backup booking with fictional data.

When a donor cancels, who calls the backup? RedLine connects families, blood centres and donors by phone and tracks a request until the centre confirms issuance.

**Prototype scope** — The Bengaluru workflow currently supports single-donor and random-donor platelets (SDP and RDP). Broader blood-component coordination is the project goal. The browser demo uses fictional cases.

## Follow a cancellation

Select **Start demo** and watch the primary donor withdraw. In **Operator view**, follow the booking change and the call to the standby donor. A verbal commitment alone does not close the case.

```mermaid
flowchart TD
  A[Family request] --> B[Bolna voice agents]
  B --> C[FastAPI tools]
  C --> D[Python workflow engine]
  D <--> E[(SQLite case history)]
  D --> F{Donor booking}
  F -->|Cancelled| G[Release slot and contact backup]
  G --> F
  F -->|Confirmed| H[Track donation and centre updates]
  H --> I[Centre confirms all requested units issued]
```

## What the team tested

During a test call, an agent inferred missing screening answers. The workflow now enforces three ordered steps. The [engineering notes](ek_unit/docs/DESIGN.md) document 141 automated tests and 14 phone tests with a team member playing each role. These were simulations and controlled calls. Clinical deployment still requires centre validation, privacy review and access controls.

## Run locally

The code is in `ek_unit`, named after the first working title.

- [Run it on your computer](ek_unit/docs/SETUP.md) (the simulation needs no account or phone)
- [System design](ek_unit/docs/DESIGN.md)
- [Database map](ek_unit/docs/DATABASE.md)
- [Research and sources](ek_unit/RESEARCH.md)

`auto_anna/` and `spike/` are earlier experiments.

Hospital data: © OpenStreetMap contributors, ODbL.

## Public demo

Run `node build-demo.mjs` and serve `dist/` as a static site. On Render use the same build command and publish directory with the main branch. The site runs eight scenarios in the browser with fictional data. It has no server API, call credentials or shared database.

Choose **Start demo** to watch the primary donor cancel and a backup take over. Choose **Operator view** to explore the dashboard.
