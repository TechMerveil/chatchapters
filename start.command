#!/bin/bash
# Lancement sur Mac (équivalent de start.bat) : double-clic dans le Finder.
# Installe les dépendances et crée .env si besoin, lance le serveur et ouvre le navigateur.
# Fonctionne aussi sous Linux : ./start.command
cd "$(dirname "$0")" || exit 1
printf '\033]0;ChatChapters\007' # titre de la fenêtre du Terminal

pause_and_exit() {
  echo
  read -r -n 1 -s -p "Appuie sur une touche pour fermer cette fenêtre..."
  echo
  exit "${1:-0}"
}

# Depuis le Finder, le Terminal ne lit pas toujours le profil du shell : on ajoute les
# emplacements habituels de Node (Homebrew, installateur officiel, nvm, Volta).
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.volta/bin:$PATH"
if ! command -v node >/dev/null 2>&1 && [ -s "$HOME/.nvm/nvm.sh" ]; then
  . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1
fi

if ! command -v node >/dev/null 2>&1; then
  echo "[ERREUR] Node.js est introuvable. Installe-le depuis https://nodejs.org (ou : brew install node) puis relance."
  pause_and_exit 1
fi

NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "[ERREUR] Node.js $(node -v) est trop ancien : il faut la version 22 ou plus (https://nodejs.org)."
  pause_and_exit 1
fi

if [ ! -d "node_modules" ]; then
  echo "Installation des dépendances..."
  if ! npm install; then
    echo "[ERREUR] npm install a échoué."
    pause_and_exit 1
  fi
fi

if [ ! -f ".env" ]; then
  cp ".env.example" ".env"
  echo "Fichier .env créé : ajoute tes clés API dedans."
fi

PORT=$(grep -E '^PORT=' .env | tail -n 1 | cut -d= -f2- | tr -d '\r" ')
PORT=${PORT:-3210}

echo "Démarrage sur http://localhost:$PORT  (Ctrl+C pour arrêter)"
if [ -z "$NO_BROWSER" ]; then
  if command -v open >/dev/null 2>&1; then
    (sleep 2; open "http://localhost:$PORT") &
  elif command -v xdg-open >/dev/null 2>&1; then
    (sleep 2; xdg-open "http://localhost:$PORT" >/dev/null 2>&1) &
  fi
fi
node server.js
pause_and_exit $?
