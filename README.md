# LLM Chatbot: a table of contents for long AI conversations

**Long conversations with an AI are hard to re-read.** After twenty questions, the answer you need is somewhere in a wall of text, and today's chatbots give you nothing but a scrollbar to find it.

This project is an open, working proposal for that problem: a multi-provider chat interface (Claude, OpenAI, Mistral, OpenRouter, Groq, Ollama) where **every conversation gets a table of contents**, built automatically and refined by you or by the model.

**[▶ Try the live demo](https://techmerveil.github.io/llm-chatbot/)** (no API key, nothing to install) · [Version française](README.fr.md)

![Demo: jumping through a long conversation from its table of contents, then asking about a selected passage](media/demo.gif)

> The interface is in French for now; the ideas are language-independent, and the AI features answer in the language of the conversation.

## What it adds to a chat interface

| | |
|---|---|
| **Automatic table of contents** | Every question becomes a clickable entry. The headings the model writes (`##`) appear under it. The entry you are reading is highlighted as you scroll. |
| **AI outline** | One click and the model outlines the whole conversation, either **by questions** or **by themes**, like the contents page of a book. Each entry jumps to the exact passage. |
| **AI key points** | Under each question, 2–5 key points of the answer, anchored on the sentence they come from and underlined in the text. |
| **Your own landmarks** | Select a passage in an answer → **+ Titre** (title), **+ Sous-titre** (subtitle) or **Nommer…** (name it): it is highlighted and added to the table of contents. |
| **Ask about a passage** | Select a passage → **❝ Demander** (ask): it is quoted above your question, and the quote stays clickable to jump back to it. |
| **Search inside the conversation** | Ctrl+F, accent- and case-insensitive; the table of contents shows how many hits each question has. |

![Overview: conversation in the middle, AI outline by themes on the right](media/hero.png)

<table>
<tr>
<td width="50%"><img src="media/selection.png" alt="Selecting a passage shows Demander, Titre, Sous-titre and Nommer"></td>
<td width="50%"><img src="media/ask.png" alt="The selected passage is quoted above the question"></td>
</tr>
<tr>
<td>Select a passage: ask about it, or turn it into a landmark.</td>
<td>The passage is quoted with the question.</td>
</tr>
</table>

<p align="center"><img src="media/mobile-toc.png" alt="Mobile: the table of contents opens as a panel" width="280"></p>

## Also a complete chat client

- Streaming answers from **Claude, OpenAI, Mistral, OpenRouter, Groq and Ollama** (local models, free). Switch model mid-conversation.
- Claude: adaptive thinking (summary shown), effort setting, prompt caching.
- Attachments (images and text/code files), voice dictation, prompt library, Markdown export with its table of contents.
- Response time and **estimated cost** per answer and per conversation.
- Conversations stay in your browser (IndexedDB). **API keys stay on your machine**, in the local server's `.env`, never in the page.

## Run it locally

Requires Node.js 22+.

```bash
git clone https://github.com/TechMerveil/llm-chatbot.git
cd llm-chatbot
npm install
cp .env.example .env     # then paste the keys of the providers you use
npm start                # http://localhost:3210
```

On Windows, double-click `start.bat`; on Mac, double-click `start.command`. Both install the dependencies, create `.env` and open the browser. (On Mac, the first time, macOS may block a downloaded script: right-click `start.command` → **Open**, or run `chmod +x start.command` if it lost its permissions.)
No key at all? Install [Ollama](https://ollama.com), pull a model (`ollama pull qwen2.5:7b`) and pick "Ollama" in the app.

## How it is built

No framework, no build step: an Express server that relays requests to the providers, and a vanilla JS page.

```
server.js          Express server: providers, streaming (NDJSON), AI outline and key points
public/            The interface (index.html, style.css, app.js, store.js for IndexedDB)
demo/              Demo mode: canned answers and sample conversations, no server
scripts/           build-demo.mjs builds the static demo into docs/ (GitHub Pages)
```

The live demo is the same interface with a small script (`demo/demo.js`) that answers the `/api/...` calls with pre-recorded content, so it runs on GitHub Pages without any key. Rebuild it with `npm run build:demo`.

Any OpenAI-compatible provider can be added with one entry in `PROVIDERS` in `server.js`.

## Why share it

Chatbots have become the place where people learn, plan and think through long problems, but their interface is still a single scrolling column. This project shows a few concrete, tested ideas for navigating long conversations. Feedback, issues and forks are welcome, and if you build chat products, feel free to take whatever is useful.

## License

[MIT](LICENSE)
