# openroom

An open-source AI meeting participant. It joins your Google Meet and posts one link in the chat. Everyone opens the link and sees a live board. The board has:

- the transcript,
- the decisions, action items, key points and open questions, each linked back to the exact words it came from,
- a diagram that Claude draws and updates as the conversation moves.

![The board after a replayed planning call](docs/board.png)

## How it works

```
Google Meet ──► meeting bot (Vexa) ──► transcript segments
                                            │
                     apps/agent (Mastra)    ▼
              ┌──────────── fast loop: Haiku, every final segment
              │             → highlights, decisions, actions, questions (with the quote)
              ├──────────── slow loop: Opus + board tools, every ~25 s or "Claude, …"
              │             → upsert_node / connect / remove_node / set_board_title
              ▼
        room store ──► ELK layout ──► SSE /rooms/:id/events
                                            │
                     apps/web (Next + tldraw)  ▼
                         board · rail · live transcript
```

| Path | What it is |
| --- | --- |
| `apps/agent` | Mastra server: agents, board tools, rooms, SSE, meeting sources |
| `apps/agent/src/meeting` | `mock` (replays a scripted call) and `vexa` (real Google Meet). Recall is still to do. |
| `apps/agent/scripts` | Scripted calls for the mock source |
| `apps/web` | The board: Next.js, tldraw, the Bright UI kit |
| `packages/shared` | Zod schemas for rooms, segments, rail items, the board, and events |

## Run it

```bash
pnpm install
cp apps/agent/.env.example apps/agent/.env   # add ANTHROPIC_API_KEY
cp apps/web/.env.example apps/web/.env.local
pnpm dev                                     # agent on :4111, board on :3000
```

Open http://localhost:3000 and pick **Replay a demo meeting**. The mock source replays `scripts/launch-planning.json` at speaking pace: partial lines first, then final lines, the same way a streaming speech-to-text service sends them. Every take is identical, which is what you want when recording.

Without an API key the transcript still streams, but the rail and the board stay empty. To check the UI without spending tokens:

```bash
curl -X POST localhost:4111/rooms -H 'content-type: application/json' -d '{"source":"mock","speed":8}'
# after the replay finishes:
curl -X POST localhost:4111/rooms/<id>/dev/fixture     # dev only: a sample board and rail
```

### API

| Route | |
| --- | --- |
| `POST /rooms` | `{ source: "mock" \| "vexa", meetingUrl?, title?, script?, speed? }` returns `{ id, url }` |
| `GET /rooms/:id` | room snapshot |
| `GET /rooms/:id/events` | SSE: `snapshot`, then `segment` / `rail` / `board` / `status` / `participants` |
| `POST /rooms/:id/ask` | `{ text }`: ask Claude to draw something (the board's composer uses this) |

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

- tldraw shows a "Get a license for production" badge until you set `NEXT_PUBLIC_TLDRAW_LICENSE_KEY`.
- Rooms live in memory. Restarting the agent, or a `mastra dev` hot reload, clears them.
- The UI uses the Bright UI kit (`apps/web/src/styles`, `apps/web/src/components/bright.tsx`). The SF Mono font files are gitignored; copy them in with the kit's `scripts/copy-sf-mono.sh public/fonts`.
