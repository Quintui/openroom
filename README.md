# openroom

An open-source AI meeting participant. It joins your Google Meet and posts one link in the chat. Everyone opens it and watches the conversation turn into a board:

- **Now discussing**: the current topic in one sentence, and the agenda so far (each topic as wide as the time spent on it)
- **Diagram**: how the thing you're discussing works, redrawn as the plan changes
- **Decisions**, **action items** (owner and due date), **open questions** (marked answered when someone answers them)
- **Options**: alternatives side by side, with the criteria people mentioned and the chosen one marked
- **Timeline**: every date and deadline that came up
- **Key numbers**: the figures that matter

Everything links back to the exact words it came from: hover a decision and its sentence lights up in the transcript. When a new note lands, its quote flies from the transcript onto the board, and Claude's changes show up inline in the transcript ("Claude updated the board · Added Payment queue to the diagram"). Export it all as Markdown after the call.

![The board after a replayed planning call](docs/board.png)

## How it works

```
Google Meet ──► meeting bot (Vexa) ──► transcript segments
                                            │
                     apps/agent (Mastra)    ▼
              ┌──────────── fast loop: Haiku, every finished sentence
              │             → decisions, action items, questions, numbers (with the quote)
              ├──────────── slow loop: Opus + board tools, every ~25 s or "Claude, …"
              │             → set_topic, upsert_node / connect, set_comparison,
              │               add_milestone, resolve_question …
              ▼
        room store ──► diagram layout ──► SSE /rooms/:id/events
                                            │
                     apps/web (Next + shadcn/ui)  ▼
               transcript · now discussing · diagram · notes · options · timeline
```

| Path | What it is |
| --- | --- |
| `apps/agent/src/room/board-ops.ts` | Everything the slow loop can do to the board. The Mastra tools and the scripted replay both go through it. |
| `apps/agent/src/room/layout.ts` | Places the diagram like a whiteboard: left to right, wrapping into rows, right-angle arrows |
| `apps/agent/src/room/controller.ts` | One meeting: the meeting source, the fast loop and the slow loop |
| `apps/agent/src/meeting` | `mock` (replays a scripted call) and `vexa` (real Google Meet). Recall is still to do. |
| `apps/agent/scripts` | Scripted calls, plus a recorded agent run for each (`*.agent.json`) |
| `apps/web/src/components/room` | The board: transcript panel, board blocks, diagram, header |
| `packages/shared` | Zod schemas for rooms, notes, the board and the events |

The UI is [shadcn/ui](https://ui.shadcn.com) themed with the Bright UI tokens (`apps/web/src/styles/bright.css`, mapped in `globals.css`): flat surfaces, hairlines, SF Pro and SF Mono, one blue accent.

## Run it

```bash
pnpm install
cp apps/agent/.env.example apps/agent/.env   # add ANTHROPIC_API_KEY
cp apps/web/.env.example apps/web/.env.local
pnpm dev                                     # agent on :4111, board on :3000
```

Open http://localhost:3000 and pick **Replay a demo meeting**. The mock source replays `scripts/launch-planning.json` at speaking pace: partial lines first, then final lines, the same way a streaming speech-to-text service sends them.

**Without an API key**, a mock meeting replays the recorded agent run in `scripts/launch-planning.agent.json` instead of calling Claude. It goes through the same board ops, status changes and timing as a live run, so the whole board builds up, and it's identical every take, which is what you want when recording. The header shows **Replay** when this is on. Pass `"agent": "scripted"` to force it even with a key.

### API

| Route | |
| --- | --- |
| `POST /rooms` | `{ source: "mock" \| "vexa", meetingUrl?, title?, script?, speed?, agent? }` returns `{ id, url }` |
| `GET /rooms/:id` | room snapshot |
| `GET /rooms/:id/events` | SSE: `snapshot`, then `segment` / `note` / `board` / `activity` / `status` / `participants` |
| `POST /rooms/:id/ask` | `{ text }`: ask Claude to add something (the board's ask box uses this) |

## Joining a real meeting

openroom uses [Vexa](https://github.com/Vexa-ai/vexa) (Apache-2.0, self-hosted) to join calls. Vexa runs a headless Chrome that joins the Meet as a guest and transcribes the audio. openroom then:

1. starts the bot (`POST /bots`),
2. polls the transcript,
3. posts the board link in the Meet chat,
4. removes the bot at the end.

Things to know:

- **Use Vexa's `main` branch.** The chat endpoint (`POST /bots/google_meet/:id/chat`) isn't in a tagged release yet.
- **Anonymous joins get refused a lot.** Google Meet turns away about half of anonymous "ask to join" requests. For anything you show on camera, run the bot signed in to a Google account, and have the host admit it.
- **Run Vexa on an amd64 Linux box.** The bot image is amd64-only; on Apple Silicon, Chrome runs under emulation and is slow.
- **The board link must be public.** `PUBLIC_BOARD_URL` goes into the chat message, so people in the call need to be able to open it. Use a tunnel (cloudflared, ngrok) or deploy `apps/web`.

Set `VEXA_API_URL` and `VEXA_API_KEY` in `apps/agent/.env`, then paste a Meet link on the home page.

**Plan B: [Recall.ai](https://www.recall.ai/).** It's hosted and costs about $0.50 per hour per bot. It has better join reliability, can pin a chat message when the bot joins, and gives you per-speaker audio streams. The `MeetingSource` interface (`start` / `postChat` / `stop`) is the only thing an adapter for it needs to implement.

## Models

| Job | Model | Why |
| --- | --- | --- |
| Speech to text | faster-whisper large-v3-turbo (inside Vexa) | open source; fits in ~2 GB of VRAM |
| Speech to text (dev) | Groq Whisper through Vexa's `TRANSCRIPTION_SERVICE_URL` | no GPU needed |
| Fast loop | `anthropic/claude-haiku-5-5` | one structured-output call per final segment; about $0.30 per hour |
| Slow loop | `anthropic/claude-opus-5-5`, reasoning `low` | draws and edits the diagram with tools; about $5–11 per hour depending on caching |

Swap the slow loop to Sonnet in `apps/agent/src/mastra/agents/board-agent.ts` to roughly halve the cost.

## Notes

- Rooms live in memory. Restarting the agent, or a `mastra dev` hot reload, clears them.
- `pnpm dev` in `apps/agent` clears Mastra's cached build of `packages/shared` on start. If you change the shared schemas while it runs, restart it.
- The SF Mono font files are gitignored; copy them in with the Bright UI kit's `scripts/copy-sf-mono.sh public/fonts` (it falls back to the system mono).
