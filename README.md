# RedLine

RedLine takes one platelet request by phone and keeps working on it until the blood centre confirms the unit was issued. Voice agents on [Bolna](https://www.bolna.ai) do the talking; our own code decides every next step.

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
