import { cpSync, readFileSync, mkdirSync, writeFileSync, copyFileSync } from "node:fs";

// Publish only the isolated browser simulation. Keep the operator API private.
const read = name => readFileSync("ek_unit/static/" + name, "utf8");
const html = read("index.html")
  .replace("/*STYLE*/", () => read("style.css"))
  .replace("<body ", "<body data-public-demo ")
  .replace("<title>RedLine</title>", `<title>RedLine AI | Platelet coordination demo</title>
    <meta name="description" content="Explore how RedLine coordinates a platelet request, finds a backup donor and tracks the unit through issuance. Interactive simulation with fictional data." />`);
mkdirSync("dist/ui", { recursive: true });
writeFileSync("dist/index.html", html);
copyFileSync("ek_unit/static/js/dashboard.js", "dist/ui/dashboard.js");
cpSync("ek_unit/static/js/voices", "dist/ui/voices", { recursive: true });
