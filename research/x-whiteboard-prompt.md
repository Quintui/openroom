You are a research assistant with live access to X (Twitter). I can't read X myself, so you are my eyes. Today is 2026-12-07.

**Who I am:** I run a YouTube channel, "Building AI into real apps". My audience is TypeScript and React developers who ship AI features. My stack is Mastra, the Vercel AI SDK, Next.js, shadcn and Claude.

**What I'm building:** `openroom`, an open-source take on Anthropic's "Claude Meetings". A bot joins a Google Meet or Zoom call and posts a link in the chat. Everyone opens a live board in the browser, with the live transcript next to it. AI agents (Mastra on Claude) listen to the transcript and work on the board in real time. They also respond when someone says "Claude, draw X".

**The decision this research feeds:** the board is becoming a real freeform whiteboard, an infinite canvas built on tldraw. The current version uses fixed cards (decisions, one diagram, a comparison table, a timeline), and I'm dropping that. I need to know **what an AI should actually draw and show on a whiteboard during a live call** so that people find it useful rather than gimmicky. I also need the moments that will look great on camera.

**Background from my web research (check it against X, don't trust it blindly):**
- Anthropic announced Claude Whiteboards (beta), Claude Sheets and Claude Data around Nov 10, 2026, and Claude Meetings (beta, Team and Enterprise) around Nov 10–12. Reports differ on the exact date.
- Claude Meetings is in Google Meet, with Teams and Zoom reported as "coming". Claude joins as a visible participant and posts a notice in the chat. It answers in writing when someone says "Claude, …" or types in the chat. It builds docs and whiteboards on a claude.ai meeting page that shows the live transcript. Reviews describe it as acting only when asked, not proactive.
- Claude Whiteboards turn a messy plan into groups, flows and timelines with owners and due dates. They have a "Tidy up" action, "Ask Claude" on a selected region, and export to Miro, Lucid or Zoho Vani. They can't read connected apps yet. Almost all the coverage I found is launch reporting, not hands-on use in a real meeting, so real user reactions on X are the gap.
- tldraw in 2026: the agent starter kit, the "fairies" multi-agent experiment (fairies.tldraw.com), the tldraw MCP app (Mar), "Agents can't point" (Aug), "Harnessing the agents" (Sep), tldraw for ChatGPT and Codex (Sep 29), tldraw offline, tldraw flash, and "tldraw office" (Dec 3). Older: "make real" (Nov 2023) and tldraw computer (2024).
- Miro Canvas 26 (May 2026): Sidekicks became agents with memory and voice, plus Flows, a Granola connector and MCP access to the canvas.
- Zoom has AI-first canvases and transcript-to-whiteboard visuals. Microsoft Teams has the Facilitator agent with live shared notes.
- Small voice-to-canvas projects: Agent Draw (tldraw, Show HN, by James Whitford / ritza-co), autopreso (Excalidraw, by kunchenguid), VoiceDraw, "bud" voice canvas, DVidal1205/voiceboard, and the DrawDash paper (arXiv 2512.01234).
- Backlash against meeting bots: the Otter.ai class action, lawyers ejecting notetakers, bots outnumbering people, and an AP piece from July 2026.

## Time window
Main window: 2025-12-01 to today. Look hardest at 2026-11-10 onward (reactions to Claude Meetings and Whiteboards). Also include standout older posts of any age, such as tldraw "make real", early voice-to-diagram demos and classic graphic-recording threads. Mark them `OLDER`.

## What to find (six angles)

1. **Live visual formats people loved.** Which things on a board get praised in a meeting? Look for: architecture and flow diagrams, mind maps, sticky-note clusters and affinity maps, decision logs, action items with owners, timelines and roadmaps, sketches of the thing being described (UI wireframes, physical objects), live charts of numbers mentioned, a "parking lot", open-questions lists, pro/con or option comparisons, disagreement or argument maps ("who thinks what"), vote tallies, agenda and time trackers, 2x2 matrices, and user-journey maps. Note which ones show up in posts with real engagement.
2. **Complaints and failure modes.** Noise and clutter, the board changing while people look at it, layout chaos, wrong or made-up summaries, wrong owners, lag, distraction from the conversation, "nobody looks at it after the call", bots joining uninvited, privacy and consent, and cost.
3. **Wish lists.** "I wish my meeting AI would…", "why can't Granola / Otter / Fathom / Claude…", "someone should build…".
4. **Interaction patterns.** Voice commands ("Claude, draw…"), pointing at or selecting things, the AI asking clarifying questions, proactive versus only-when-asked, people editing or correcting what the AI drew, the AI showing what it changed, AI cursors or avatars on the canvas, and undo.
5. **Demo moments for YouTube.** Short clips that made people say "wow": the AI drawing while someone talks, a sketch turned into a diagram, a messy board tidied in one move, a diagram redrawn when the plan changes. Give the exact moment and why it works.
6. **Whiteboard versus structured cards or docs.** How people compare freeform canvases with structured notes (Granola-style docs, Notion, cards, dashboards) for meetings. Who argues for each, and why?

## Searches to run
Adapt the syntax to what your search supports (`min_faves:`, `since:`, `until:`, `from:`, `to:`, `filter:native_video`, `-filter:replies`, `lang:en`). If an operator isn't supported, do the equivalent by hand. Lower the min_faves thresholds when a query returns nothing. Run each product query twice: once with a faves floor for the top posts, and once without it, sorted by latest, for honest small-account reactions.

**Claude Meetings and Whiteboards**
- `"Claude Meetings" since:2026-11-09 min_faves:50`
- `"Claude Meetings" (whiteboard OR board OR diagram OR timeline) since:2026-11-09`
- `"Claude Whiteboards" OR "Claude Whiteboard" since:2026-11-09 min_faves:20`
- `"Claude Meetings" (tried OR tested OR "first meeting" OR "in our standup" OR useless OR gimmick OR distracting OR creepy OR wrong)`
- `"Claude Meetings" (wish OR "should be able" OR "why can't" OR missing)`
- `"Claude Meetings" filter:native_video`
- `("Claude Meetings" OR "Claude Whiteboards") (Miro OR FigJam OR tldraw OR Excalidraw OR Granola)`
- `("Claude Meetings") ("open source" OR clone OR "built my own" OR rebuilt)`
- `to:claudeai (meetings OR whiteboard) since:2026-11-09` and `from:claudeai (meetings OR whiteboard OR whiteboards) since:2026-11-01`
- Find the Anthropic people who posted launch threads or demos. Nicholas Lin was named in the press as the product lead; find his handle.

**tldraw and canvas agents**
- `from:tldraw (agent OR agents OR fairies OR MCP OR voice OR office) since:2025-12-01`
- `from:steveruizok (agent OR fairies OR canvas OR "make real" OR office) min_faves:100`
- `tldraw (fairies OR "agent starter kit" OR "tldraw office" OR "tldraw flash") min_faves:50`
- `tldraw (meeting OR call OR voice OR "while you talk" OR transcript) (agent OR AI) since:2025-12-01`
- `"make real" tldraw min_faves:1000` (OLDER: what made it viral)
- `"agents can't point" OR ("tldraw" "agents" "point")`
- `tldraw MCP (Claude OR ChatGPT OR Codex) filter:native_video min_faves:50`

**Other whiteboards**
- `(Miro) (Sidekicks OR "Miro AI" OR Flows) (meeting OR workshop OR live) since:2025-12-01 min_faves:20`
- `"FigJam AI" OR (FigJam AI (meeting OR retro OR stickies)) since:2025-12-01 min_faves:20`
- `Excalidraw (AI OR MCP OR "text to diagram") (live OR voice OR meeting) since:2025-12-01 min_faves:50`
- `(eraser.io OR "Eraser AI" OR DiagramGPT) min_faves:50 since:2025-12-01`
- `("Napkin AI" OR napkin.ai) min_faves:100 since:2025-12-01`
- `(Lucid OR Lucidchart OR "Canva whiteboard") AI (meeting OR live) min_faves:20 since:2025-12-01`
- `Zoom ("AI Companion" OR "AI-first canvas" OR whiteboard) (diagram OR visual OR canvas) since:2025-12-01`
- `(Teams OR Copilot) (Facilitator OR Whiteboard) (meeting) (live OR "real time") since:2025-12-01 min_faves:20`

**Meeting AI tools (visuals, live notes, wishes, complaints)**
- `(Granola OR Fathom OR Otter OR "Read.ai" OR "tl;dv" OR Fireflies) (wish OR "should" OR "why can't" OR "feature request") (diagram OR visual OR whiteboard OR live OR "real time")`
- `(Granola) (diagram OR whiteboard OR canvas OR visual) since:2025-12-01`
- `to:meetgranola (wish OR please OR feature)` (verify the handle)
- `("AI notetaker" OR "meeting bot" OR "AI note taker") (hate OR annoying OR useless OR wrong OR hallucinated OR "nobody reads") min_faves:200 since:2025-12-01`
- `("meeting notes" OR "AI summary") ("nobody reads" OR "never read" OR "no one reads") min_faves:100`
- `"I wish my" (meeting OR notetaker OR "meeting AI" OR "AI notetaker")`
- `(Gemini "take notes for me" OR "Gemini in Meet") (wrong OR useless OR great OR love) since:2025-12-01 min_faves:50`

**Live drawing, voice-to-diagram and graphic recording**
- `("voice to diagram" OR "speech to diagram" OR "talk to diagram" OR "draws while you talk" OR "draws as you speak") min_faves:50`
- `(whiteboard OR canvas OR diagram) (realtime OR "real-time" OR live) (voice OR speaking OR transcript) AI filter:native_video min_faves:200 since:2025-12-01`
- `("Agent Draw" tldraw) OR autopreso OR VoiceDraw OR voiceboard OR ("bud" "voice canvas")`
- `("graphic recording" OR "live sketchnotes" OR "visual notes" OR "graphic facilitation") AI min_faves:50`
- `("AI" "live" (mindmap OR "mind map")) (meeting OR call OR podcast) min_faves:100 since:2025-12-01`
- `(Gemini Live OR "Realtime API" OR "gpt-realtime") (whiteboard OR canvas OR tldraw OR excalidraw) filter:native_video min_faves:100`
- `("generative UI" OR "gen UI") meeting (live OR realtime) min_faves:100 since:2025-12-01`

**Whiteboard versus structured**
- `(whiteboard OR "infinite canvas") (vs OR versus OR "instead of" OR better) (doc OR docs OR notes OR Notion OR cards) (meeting OR AI) min_faves:50 since:2025-12-01`
- `("infinite canvas") AI (overrated OR gimmick OR "nobody uses" OR future OR "right interface") min_faves:100`
- `(Miro OR FigJam) board ("graveyard" OR "never look at" OR "never open again" OR messy)`

**Accounts to check.** I couldn't verify these on X, so confirm each one. Don't limit the search to them.
- Anthropic: @AnthropicAI, @claudeai, and the people who demoed Meetings and Whiteboards.
- tldraw: @tldraw, @steveruizok, @TodePond (Lu Wilson), plus current staff who post agent demos (Max Drake, Tim Gilboy, Lake Faith: find their handles).
- Whiteboards: @excalidraw, @Vjeux, @MiroHQ, @figma, @eraserlabs, @napkin_ai, @lucidsoftware, @canva.
- Meeting AI: @meetgranola, @cjpedregal, @FathomDotVideo, @otter_ai, @read_dot_ai, @tldview, @firefliesai, @Zoom, @MicrosoftTeams, @recallai, @vexa_ai.
- Builders and commentators who post canvas or voice demos: @mckaywrigley, @rauchg, @swyx, @simonw, @karpathy, @levelsio, @GergelyOrosz, @lennysan, @mastra.
- Also find the 5–10 smaller builders who posted the best voice-to-canvas or AI-whiteboard demos in the window. They matter more than the big accounts.

## Hard rules
- **Never fabricate.** Every quote must be verbatim text from a real post you retrieved in this session. Label paraphrases `PARAPHRASE`. If you can't find something, say so. An empty section beats an invented one.
- Every claim needs at least one post with: **author + @handle, date, direct post URL, verbatim quote (or PARAPHRASE), engagement** (likes, reposts, replies and views if visible), and the type (original, reply or quote-post). Say if it has a video or image and describe in one line what it shows.
- Mark confidence on each post: `VERIFIED` (you opened it just now) or `UNSURE`.
- Mark every conclusion that isn't stated directly in a post as `INFERRED`, and say what it's inferred from.
- Flag vendor and affiliated accounts (employees, investors, sponsored posts). Praise from a vendor counts for less than praise from a user.
- Separate **people who used it in a real meeting** from **people reacting to a launch video**. Label each post `USED IT` or `REACTING`.
- If X contradicts my background notes above (dates, platforms, features), tell me.
- Don't pad. If an angle has thin evidence, say "thin" and give what exists.

## Output format

### A. Ranked list: things to show on the board
15–20 items, best first. Rank by evidence of real usefulness first, demo value second. For each:
- **Name** and a one-line description of what the AI draws and when it appears in the call
- **Why it's useful** (one or two lines, from the posts)
- **Supporting posts** (1–3, with all the fields above)
- **Evidence strength:** STRONG / MEDIUM / THIN / INFERRED
- **Demo wow: 1–5** (how good it looks in a 10-second clip), with one line on why
- **Risk:** how this format goes wrong, if posts show it

### B. Top complaints to avoid
The 8–10 most common failure modes, ranked by how often and how loudly they come up. Each with 1–3 posts and a one-line design rule I can take from it (mark the rule `INFERRED`).

### C. Wish list
Up to 10 things people ask for that no product does well yet, with posts. Flag the ones a small open-source project could build.

### D. Interaction patterns
What people praise or mock about voice commands, pointing and selection, the AI asking questions, proactive versus on-request behaviour, editing the AI's work, and AI presence on the canvas (cursors, avatars, change highlights). Posts for each.

### E. Whiteboard versus structured cards or docs
The best arguments on each side, with posts, and a one-paragraph verdict (`INFERRED`).

### F. Top 10 posts to reference in the video
The posts I should put on screen. For each: all the fields above, what the media shows, and where it fits (hook, problem, proof or inspiration).

### G. Demo moments to recreate
5–8 specific on-camera moments, each tied to a post that shows it working, with a note on what makes it land.

### H. Accounts worth following
10–15 accounts, each with the verified handle, who they are, and the one post that earns them the spot.

### I. Reactions to Claude Meetings and Whiteboards
A short summary of the mood: what people praised, what they mocked, what they said is missing, and whether anyone has posted an open-source clone or a tldraw / Excalidraw version. Posts for each point.

### J. Gaps and search log
What you couldn't find, which handles from my list were wrong, and every query you ran, so I can rerun or extend them.
