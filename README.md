# ChatChapters: a table of contents for AI conversations

**An open UX proposal for chatbot interfaces, with a working implementation.**

You asked something important at the start of a long chat. Forty messages later you want to go back to it, and all you have is a scrollbar. You scroll, you skim, you give up, and you ask the model again.

Every chatbot has this problem, because every chatbot shows a conversation as one long scrolling column. This project proposes a simple fix: **give every conversation a table of contents**, built automatically, refined by the model, and editable by you.

It is meant as a **contribution**: a set of interface ideas that the teams building ChatGPT, Claude, Gemini, Grok, Le Chat, the Ollama app, opencode and other chat tools are free to take and adapt. It is also a complete chat client you can run yourself, with local models or your own API keys.

**[▶ Try the live demo](https://techmerveil.github.io/chatchapters/)** (no API key, nothing to install) · [Version française](README.fr.md)

> 🖥️ **Use it yourself, today.** ChatChapters is also a full chat app that runs on your computer: with **local models through [Ollama](https://ollama.com)** (free, private, no account, no key), or with **cloud models using your own API key** (Claude, OpenAI, Mistral, OpenRouter, Groq). You can mix both and switch model mid-conversation. [Run it with one double-click ↓](#run-it-one-double-click)

> 🌟 **Want this in the chatbot you use every day?** Star the repository. Every star makes the idea more visible, and helps it reach the teams who can build it into their products.

![Demo: jumping through a long conversation from its table of contents, then asking about a selected passage](media/demo.gif)

## The problem

- **Finding something said early.** A definition, a number, a list of options from the first messages is buried under everything that came after.
- **Re-reading is slow.** Long answers have structure (headings, steps, key points) but nothing exposes it outside the text itself.
- **No way to mark what matters.** You cannot bookmark a sentence in an answer, name it, and come back to it.
- **Follow-up questions lose their context.** Asking about one sentence of a long answer means copying it by hand.

## The proposal

Six patterns, each usable on its own. The first one needs no extra model call at all.

| Pattern | What it does | Cost |
|---|---|---|
| **Automatic table of contents** | Each question becomes a clickable entry; the headings the model writes (`##`) appear under it. The entry you are reading is highlighted as you scroll. | Free: built from the text already on screen |
| **AI outline** | One click: the model outlines the whole conversation **by questions** or **by themes**, like the contents page of a book. Each entry jumps to the exact passage. | One model call, on demand |
| **AI key points** | Under each question, 2 to 5 key points of the answer, anchored on the sentence they come from and underlined in the text. | One small call per answer, optional |
| **Your own landmarks** | Select a passage → **+ Title**, **+ Subtitle** or **Name…**: it is highlighted and added to the table of contents. | Free |
| **Ask about a passage** | Select a passage → **❝ Ask**: it is quoted above your question, and the quote stays clickable to jump back to it. | Free |
| **Search linked to the contents** | **Ctrl+F** inside the conversation, accent- and case-insensitive: matches are highlighted and the table of contents shows **how many matches each question has**, so you see at a glance where a topic was discussed. The sidebar search looks **inside every conversation**, not only in titles. | Free |

> 🔎 **Search is half of the answer.** A table of contents tells you how the conversation is organised; search tells you where a word appears. Linked together, "where did we talk about the JR Pass?" takes one keystroke: type it, and the contents panel lights up the questions that mention it.

![Search inside a conversation: "JR Pass", match 1 of 5, highlighted in the answer](media/search.png)

![Overview: conversation in the middle, AI outline by themes on the right](media/hero.png)

<table>
<tr>
<td width="50%"><img src="media/selection.png" alt="Selecting a passage shows Ask, Title, Subtitle and Name"></td>
<td width="50%"><img src="media/ask.png" alt="The selected passage is quoted above the question"></td>
</tr>
<tr>
<td>Select a passage: ask about it, or turn it into a landmark.</td>
<td>The passage is quoted with the question.</td>
</tr>
</table>

<p align="center"><img src="media/mobile-toc.png" alt="Mobile: the table of contents opens as a panel" width="280"></p>

## For teams building chat interfaces

Everything here is MIT-licensed: copy the ideas, the prompts or the code.

- **Start with the free part.** The automatic table of contents only reads the questions and the headings already in the answers. It works for any model, costs nothing, and already solves "where was that?".
- **Anchors, not positions.** AI outline entries and key points point to a message plus a short exact quote from it. The interface finds the quote in the rendered text and scrolls to it, so links survive re-rendering, resizing and edits elsewhere in the chat.
- **The prompts are in [`server.js`](server.js)** (`outlinePrompt`, `KEYPOINTS_PROMPT`). They ask for compact JSON and work with small models (tested down to a 7B local model).
- **It fits the existing layout.** The table of contents is a side panel on desktop and a drawer on mobile; the selection toolbar extends the one most chatbots already show.

Feedback from people who build these products is the most useful thing this repository can get: open an issue, or reuse the ideas and say what worked.

## Help it reach them 🌟

This project has one goal: that the chatbots people use every day stop making long conversations hard to navigate. A small repository only gets there if people see it. If you would like a table of contents in your own chatbot, **[star the repository](https://github.com/TechMerveil/chatchapters)** and share the [live demo](https://techmerveil.github.io/chatchapters/): each star and each share makes it more likely to reach the teams who decide.

## Use it yourself: local models or API keys

It is also a complete chat client that runs on your own machine:

- Streaming answers from **Ollama** (local and free) as well as **Claude, OpenAI, Mistral, OpenRouter and Groq**. Switch model mid-conversation.
- Attachments (images, text and code files), voice dictation, prompt library, Markdown export with the table of contents.
- Response time and **estimated cost** per answer and per conversation (local models show "free").
- Conversations stay in your browser (IndexedDB). **API keys stay on your machine**, in the local server's `.env`, never in the page.
- Interface in **English and French** (button at the bottom of the sidebar).

### Run it: one double-click

1. Install **[Node.js](https://nodejs.org)** (version 22 or later), once.
2. Download this project: green **Code** button → **Download ZIP**, then unzip it (or `git clone` it).
3. Double-click **`start.bat`** on Windows, or **`start.command`** on Mac.

That's it. The first time, it installs what it needs and creates the `.env` settings file; then it starts the app and opens it in your browser at http://localhost:3210. Next time, the same double-click starts it in a few seconds.

- **With local models:** install [Ollama](https://ollama.com), download a model (`ollama pull qwen2.5:7b`) and choose "Ollama" in the app. No key, no account, nothing leaves your computer.
- **With cloud models:** open `.env` in any text editor and paste the API key of the providers you use (Claude, OpenAI, Mistral, OpenRouter, Groq), then restart.
- **On Mac, the first time,** macOS may block a downloaded script: right-click `start.command` → **Open**. If it lost its permissions (ZIP download), run `chmod +x start.command` once in Terminal.

From a terminal instead:

```bash
git clone https://github.com/TechMerveil/chatchapters.git
cd chatchapters
npm install
cp .env.example .env     # then paste the keys of the providers you use
npm start                # http://localhost:3210
```

## How it is built

No framework, no build step: an Express server that relays requests to the providers, and a vanilla JS page.

```
server.js          Express server: providers, streaming (NDJSON), AI outline and key points
public/            The interface (index.html, style.css, app.js, i18n.js, store.js for IndexedDB)
demo/              Demo mode: canned answers and sample conversations, no server
scripts/           build-demo.mjs builds the static demo into docs/ (GitHub Pages)
```

The live demo is the same interface with a small script (`demo/demo.js`) that answers the `/api/...` calls with pre-recorded content, so it runs on GitHub Pages without any key. Rebuild it with `npm run build:demo`.

Any OpenAI-compatible provider can be added with one entry in `PROVIDERS` in `server.js`.

## License

[MIT](LICENSE). This is an independent project, not affiliated with any of the companies or products named above.
