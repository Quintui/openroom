# openroom

An open-source AI meeting participant. It joins your Google Meet and posts one link in the chat. Everyone opens it and watches the conversation turn into a shared whiteboard ([tldraw](https://tldraw.dev)) next to the live transcript:

- **Sticky notes** appear as people talk: ideas, decisions, action items (owner and due date), open questions (marked answered when someone answers them) and key numbers, one column per agenda topic, each signed with who said it
- **"Claude, sort these…"**: Claude sorts stickies into labelled columns in a new frame (easiest to hardest, by theme…), and they fly there
- **Diagram**: how the thing you're discussing works, redrawn as the plan changes
- **Options**: alternatives side by side, with the criteria people mentioned and the chosen one marked
- **Timeline**: every date and deadline that came up

It's a real multiplayer whiteboard ([tldraw sync](https://tldraw.dev/docs/sync)): everyone in the meeting edits the same canvas live, and Claude is just another collaborator on it, with its own cursor, name, selection and a "thinking…" bubble. Drag, edit, draw and delete anything; Claude never moves what you moved or brings back what you deleted. Your camera follows Claude like you'd follow a colleague (pan or zoom to look around on your own). Select anything, even your own scribble, and **Ask Claude about this**.

Everything links back to the exact words it came from: hover a sticky and its sentence lights up in the transcript, and when a new sticky lands its quote flies from the transcript onto the board. Up top: the current topic and agenda, and the decisions, actions and open questions as lists. Export it all as Markdown after the call.

![The whiteboard after a replayed planning call](docs/board.png)

!["Claude, sort these from easiest to hardest"](docs/board-sort.png)

## How it works

```
Google Meet ──► meeting bot (Vexa) ──► transcript segments
                                            │
                     apps/agent (Mastra)    ▼
              ┌──────────── fast loop: Haiku, every finished sentence
              │             → sticky notes: ideas, decisions, actions, questions, numbers
              ├──────────── slow loop: Opus + board tools, every ~25 s or "Claude, …"
              │             → set_topic, group_notes, upsert_node / connect,
              │               set_comparison, add_milestone, resolve_question …
              ▼
        room store ──► diagram layout ──┬─► SSE /rooms/:id/events (transcript, notes, status)
                                        └─► Claude on the canvas: a tldraw sync client that
                                            draws the board as ordinary shapes
                                                     │
                     tldraw sync room per meeting (ws :4112) ◄──► every browser (useSync)
                                                     │       (through the web app's /sync)
                     apps/web (Next + tldraw + shadcn/ui), the only thing browsers talk to
            transcript │ whiteboard: stickies · clusters · diagram · options · timeline
```

| Path | What it is |
| --- | --- |
| `apps/agent/src/room/board-ops.ts` | Everything the slow loop can do to the board. The Mastra tools and the scripted replay both go through it. |
| `apps/agent/src/room/layout.ts` | Places the diagram like a whiteboard: left to right, wrapping into rows, right-angle arrows |
| `apps/agent/src/room/controller.ts` | One meeting: the meeting source, the fast loop and the slow loop |
| `apps/agent/src/meeting` | `mock` (replays a scripted call) and `vexa` (real Google Meet). Recall is still to do. |
| `apps/agent/scripts` | Scripted calls, plus a recorded agent run for each (`*.agent.json`) |
| `apps/agent/src/canvas` | The shared whiteboard: `server.ts` (a tldraw sync room per meeting on :4112), `claude.ts` (Claude as a collaborator: its presence, and the writes that keep people's edits), `plan.ts` (room → frames and shapes), `shapes.ts` (shape props) |
| `apps/web/src/components/room/whiteboard` | The board in the browser: `whiteboard.tsx` (joins the sync room, follows Claude, ask about a selection), `chrome.tsx` (the shadcn controls around it) |
| `apps/web/src/components/room` | Transcript panel, header, room layout |
| `packages/shared` | Zod schemas for rooms, notes, the board and the events |

The canvas is tldraw (Geist, soft sticky colours). Everything around it is [shadcn/ui](https://ui.shadcn.com) with a minimal neutral theme in `apps/web/src/app/globals.css`: Geist and Geist Mono, a near-black primary, and one warm accent that always means Claude (its cursor, its activity, the words it picked up).

## Run it

```bash
pnpm install
cp apps/agent/.env.example apps/agent/.env   # add ANTHROPIC_API_KEY
cp apps/web/.env.example apps/web/.env.local
pnpm dev                                     # agent on :4111 (+ whiteboard sync on :4112), board on :3000
```

The browser only talks to the web app: `next.config.ts` forwards `/api/rooms/*` to the agent and `/sync/*` (the whiteboard socket) to its sync server.

Open http://localhost:3000 and pick **Replay a demo meeting**. The mock source replays `scripts/launch-planning.json` at speaking pace: partial lines first, then final lines, the same way a streaming speech-to-text service sends them.

**Without an API key**, a mock meeting replays the recorded agent run in `scripts/launch-planning.agent.json` instead of calling Claude. It goes through the same board ops, status changes and timing as a live run, so the whole board builds up, and it's identical every take, which is what you want when recording. The header shows **Replay** when this is on. Pass `"agent": "scripted"` to force it even with a key.

### API

Served by the agent; the browser reaches them as `/api/rooms/…` on the web app.

| Route | |
| --- | --- |
| `POST /rooms` | `{ source: "mock" \| "vexa", meetingUrl?, title?, script?, speed?, agent? }` returns `{ id, url }` |
| `GET /rooms/:id` | room snapshot |
| `GET /rooms/:id/events` | SSE: `snapshot`, then `segment` / `note` / `board` / `activity` / `status` / `participants` |
| `POST /rooms/:id/ask` | `{ text, selection? }`: ask Claude something; `selection` describes what was selected on the whiteboard |

## Joining a real meeting

openroom sends a bot into the call with [Recall.ai](https://www.recall.ai) when `RECALL_API_KEY` is set (and `RECALL_REGION` if your account isn't in `us-west-2`). Recall streams each person's audio to Deepgram Nova-3 (`language: multi`, so English and Russian can mix in one sentence), and posts each line to `PUBLIC_BOARD_URL/hooks/recall/<room>` while people talk, with their Meet names. Add your Deepgram key under Transcription in Recall's dashboard, in the same region. The bot asks to join; admit "openroom", and it posts the board link in the chat.

Without a Recall key, openroom falls back to Vexa (below): cheaper, but slower and less accurate.

openroom uses [Vexa](https://github.com/Vexa-ai/vexa) to join calls, either the hosted service (`VEXA_API_URL=https://api.cloud.vexa.ai`, with a **Bot Key** `vxa_bot_…` from vexa.ai) or a self-hosted one. Vexa sends a headless Chrome into the Meet as a guest and transcribes each speaker. openroom then:

1. starts the bot (`POST /bots`),
2. reads the transcript every second,
3. watches `GET /bots/status`, and ends the meeting when the bot drops out (everyone left for 2 minutes, the host removed it, or it was never admitted),
4. removes the bot when the meeting ends.

Things to know:

- **Share the board link by hand.** Vexa 0.12 can't post in the meeting chat yet. After **Join call**, use **Share** on the board and paste the link into the Meet chat.
- **Someone has to admit the bot.** It joins as a guest named "openroom". Google Meet turns away a lot of anonymous join requests, so have the host admit it.
- **Language.** Vexa detects the language on its own. Set `VEXA_LANGUAGE` (an ISO code such as `ru`) on the agent to force one.
- **Self-hosting** needs an amd64 Linux box. The bot image is amd64-only; on Apple Silicon, Chrome runs under emulation and is slow.

**Plan B: [Recall.ai](https://www.recall.ai/).** It's hosted and costs about $0.50 per hour per bot. It has better join reliability, can pin a chat message when the bot joins, and gives you per-speaker audio streams. The `MeetingSource` interface (`start` / `postChat` / `stop`) is the only thing an adapter for it needs to implement.

## Deploy on Railway

openroom is two services from this repo, defined in `.railway/railway.ts`:

- **web**: the only public one. It serves the board and forwards the API and the whiteboard socket to the agent over Railway's private network.
- **agent**: the Mastra API and the tldraw sync server. It has no public domain.

Everything sits behind one team password (`TEAM_PASSWORD`). People enter it once and stay signed in for 30 days. That includes anyone who opens the board link from the Meet chat.

```bash
railway login
railway init --name openroom              # or: railway link, for an existing project
railway config plan                       # review the two services
railway config apply

railway variable set --service agent ANTHROPIC_API_KEY=… TEAM_PASSWORD=…
railway variable set --service agent VEXA_API_URL=… VEXA_API_KEY=…   # for real calls
railway domain --service web              # the public URL
railway variable set --service web NEXT_PUBLIC_TLDRAW_LICENSE_KEY=…

railway up --service agent --detach
railway up --service web --detach
```

**tldraw needs a licence key in production.** On any real domain without one, the canvas disappears after 5 seconds. Get one at [tldraw.dev/pricing](https://tldraw.dev/pricing): a free 100-day trial is enough to try it, and a team tool that stays in use needs a commercial licence. The key is tied to your domain, so create the Railway domain first. Then set the key, and redeploy `web`, because the key is read at build time.

Meetings and boards live in the agent's memory, so a redeploy of `agent` clears them. Finish a call before you deploy.

## Models

| Job | Model | Why |
| --- | --- | --- |
| Speech to text | faster-whisper large-v3-turbo (inside Vexa) | open source; fits in ~2 GB of VRAM |
| Speech to text (dev) | Groq Whisper through Vexa's `TRANSCRIPTION_SERVICE_URL` | no GPU needed |
| Fast loop | `anthropic/claude-haiku-5-5` | one structured-output call per final segment; about $0.30 per hour |
| Slow loop | `anthropic/claude-opus-5-5`, reasoning `low` | draws and edits the diagram with tools; about $5–11 per hour depending on caching |

Swap the slow loop to Sonnet in `apps/agent/src/mastra/agents/board-agent.ts` to roughly halve the cost.

## Notes

- Rooms live in memory. Restarting or redeploying the agent, or a `mastra dev` hot reload, clears them.
- `pnpm dev` in `apps/agent` clears Mastra's cached build of `packages/shared` on start. If you change the shared schemas while it runs, restart it.
