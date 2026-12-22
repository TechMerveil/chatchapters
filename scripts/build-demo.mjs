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
const REPO_URL = process.env.DEMO_REPO_URL || "https://github.com/TechMerveil/llm-chatbot";

fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(path.join(ROOT, "public"), OUT, { recursive: true });
for (const f of ["demo.js", "demo.css"]) fs.copyFileSync(path.join(ROOT, "demo", f), path.join(OUT, f));

const conversations = JSON.parse(fs.readFileSync(path.join(ROOT, "demo", "sample.json"), "utf8"));
fs.writeFileSync(
  path.join(OUT, "demo-data.js"),
  `// Généré par scripts/build-demo.mjs à partir de demo/sample.json.\nwindow.DEMO = ${JSON.stringify({ repoUrl: REPO_URL, conversations })};\n`,
);

const indexPath = path.join(OUT, "index.html");
let html = fs.readFileSync(indexPath, "utf8");
const appTag = '<script src="app.js" type="module"></script>';
if (!html.includes(appTag) || !html.includes("</head>")) throw new Error("index.html a changé : mets à jour build-demo.mjs.");
html = html
  .replace("<title>LLM Chatbot</title>", "<title>LLM Chatbot · démo</title>")
  .replace("</head>", '  <link rel="stylesheet" href="demo.css">\n</head>')
  .replace(appTag, `<script src="demo-data.js"></script>\n  <script src="demo.js"></script>\n  ${appTag}`);
fs.writeFileSync(indexPath, html);
fs.writeFileSync(path.join(OUT, ".nojekyll"), ""); // GitHub Pages sert les fichiers tels quels

console.log(`Démo construite dans docs/ (${conversations.length} conversations, lien : ${REPO_URL})`);
