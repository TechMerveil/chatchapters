import crypto from "node:crypto";
// Construit la démo en ligne dans docs/ (à publier avec GitHub Pages : branche main, dossier /docs).
// Copie public/ tel quel, puis ajoute le mode démo (demo/demo.js) qui remplace le serveur par
// des réponses préenregistrées : aucune clé API n'est nécessaire.
//
//   npm run build:demo
//   DEMO_REPO_URL=https://github.com/<compte>/<dépôt> npm run build:demo
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "docs");
const REPO_URL = process.env.DEMO_REPO_URL || "https://github.com/TechMerveil/chatchapters";

fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(path.join(ROOT, "public"), OUT, { recursive: true });
for (const f of ["demo.js", "demo.css"]) fs.copyFileSync(path.join(ROOT, "demo", f), path.join(OUT, f));

const sampleText = fs.readFileSync(path.join(ROOT, "demo", "sample.json"), "utf8");
const conversations = JSON.parse(sampleText);
// Version des données : si elle change, la démo remplace les conversations déjà chargées chez le visiteur.
const version = crypto.createHash("sha1").update(sampleText).digest("hex").slice(0, 10);
fs.writeFileSync(
  path.join(OUT, "demo-data.js"),
  `// Généré par scripts/build-demo.mjs à partir de demo/sample.json.\nwindow.DEMO = ${JSON.stringify({ repoUrl: REPO_URL, version, conversations })};\n`,
);

// Numéro de build ajouté aux adresses des scripts : après une mise à jour, le navigateur
// ne réutilise pas les anciens fichiers gardés en cache.
const build = crypto.createHash("sha1");
for (const f of ["demo-data.js", "demo.js", "demo.css", "app.js", "store.js", "i18n.js", "style.css"]) build.update(fs.readFileSync(path.join(OUT, f)));
const buildId = build.digest("hex").slice(0, 10);

const indexPath = path.join(OUT, "index.html");
let html = fs.readFileSync(indexPath, "utf8");
const appTag = '<script src="app.js" type="module"></script>';
if (!html.includes(appTag) || !html.includes("</head>")) throw new Error("index.html a changé : mets à jour build-demo.mjs.");
html = html
  .replace("<title>ChatChapters</title>", "<title>ChatChapters · demo</title>")
  .replace("</head>", `  <link rel="stylesheet" href="demo.css?v=${buildId}">\n</head>`)
  .replace(appTag, `<script src="demo-data.js?v=${buildId}"></script>\n  <script src="demo.js?v=${buildId}"></script>\n  ${appTag.replace("app.js", `app.js?v=${buildId}`)}`);
fs.writeFileSync(indexPath, html);
fs.writeFileSync(path.join(OUT, ".nojekyll"), ""); // GitHub Pages sert les fichiers tels quels

console.log(`Démo construite dans docs/ (${conversations.length} conversations, lien : ${REPO_URL})`);
