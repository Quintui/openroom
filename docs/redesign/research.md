# Designing openroom for a live call

The main task is to see a conversation turn into an editable board. The second is to check why something appeared or ask a question without losing sight of the board. I reviewed public product guides, screenshots and design write-ups, then compared the patterns against the launch-planning replay at 1440 × 900. The dimensions below are design choices for openroom. The sources describe patterns, and do not establish an optimum split or provide usability test results.

## Primary reference – Claude Meetings

Anthropic’s [November 12 beta announcement](https://claude.com/resources/articles/claude-meetings) shows the same meeting in three contexts. I reviewed the three supplied official screenshots. The most useful idea is that the conversation and the work each have their own navigation.

- **In the call**, the Claude tile identifies a participant and signals its state with a few words and a small drawing. Openroom runs alongside Meet. Put listening, thinking and drawing in the room header and show the more specific search state near the question field. The camera and call controls belong to Meet.
- **On the shared whiteboard**, the thin title bar holds people, sharing and a way to show chat. Large pastel notes have short signatures, an orange name flag identifies Claude and the bottom tool strip ends with a direct ask. Keep openroom’s orange cursor, existing speaker signatures and action owners, increase color separation, and give the toolbar an Ask Claude button that opens and focuses the same composer. The default follow camera is useful for reading a detail. Show everything gives the presenter an overview of how the pieces connect.
- **On the meeting page**, the left conversation occupies about 28% of the supplied image. It switches between chat and transcript. The larger right side switches among documents. Its serif title and sparse subheadings distinguish reading from operating controls. Use the same approximate proportions with the board on the left so it starts at the same origin when the right rail closes. The Transcript tab retains suggestions at the moment they mattered. The Claude tab collects them newest first with sources. The composer remains available in either tab. Openroom has no person-to-person chat API, so every ask is explicitly addressed to Claude.
- **Board and Notes** are two views of the same room. Notes uses a serif heading, timestamped topic summaries, decisions, action items and unresolved questions, all derived from existing room data. Select an outcome to return to the corresponding shape. Keep the editor mounted while reading so selection, edits and camera position survive the switch. No extra generation or document storage is needed.

## Other patterns worth borrowing

| Live meetings | Implication for openroom |
| --- | --- |
| [Granola's note hierarchy](https://www.granola.ai/blog/ai-notes-client-kickoff-call) and [transcript citations](https://www.granola.ai/blog/query-meeting-notes-across-folders) | Granola uses black and gray to separate author and AI contributions. Retain a visible authorship cue, and keep the path from an interpretation to the original words short. Use a labeled, warm Claude mark and clickable quotes here. |
| [Otter's conversation view](https://help.otter.ai/hc/en-us/articles/360049722894-Otter-Quick-Start-Guide) | Highlights and action items live with the transcript. Group consecutive lines by speaker, align the time with the name and attach a note badge to the actual sentence. |
| [Fireflies Live Assist](https://guide.fireflies.ai/articles/6032274417-what-is-fireflies-live-assist-get-real-time-suggestions-answers-and-notes-live-during-the-meeting) | Its live pane brings speech, answers and suggestions together. A single time-ordered feed keeps the exchange understandable even when the viewer joins mid-sentence. |
| [tl;dv library](https://support.tldv.io/en/articles/5946160-how-to-use-your-tl-dv-library) | Recordings and highlights are things people return to. Give the saved boards a permanent place next to the start flow, with enough metadata to distinguish repeated meeting titles. |
| [Zoom in-meeting questions](https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0057748) and [Gemini in Meet](https://support.google.com/meet/answer/16024610?hl=en) | Preset questions help people catch up while listening. Keep common asks and free text together in reach at the bottom of the panel. Make replay status explicit because a scripted call cannot answer freely. |

| Collaborative canvases | Implication for openroom |
| --- | --- |
| [tldraw Make Real](https://tldraw.dev/blog/make-real-the-story-so-far) and [tldraw experiments](https://tldraw.dev/showcase) | The artifact itself is where people collaborate. Preserve ordinary editable shapes, selection, the remote cursor and following. Keep the assistant beside the canvas. |
| [FigJam AI](https://help.figma.com/hc/en-us/articles/18711926790423-Sort-and-summarize-stickies-with-FigJam-AI) | Sorting starts from a selection toolbar and summaries can sit to the right. Keep the selection-specific ask attached to the selected shapes and the general ask in the rail. |
| [Miro Sidekicks](https://help.miro.com/hc/en-us/articles/30139627329042-Sidekicks) and [sticky notes](https://help.miro.com/hc/en-us/articles/360017572054-Sticky-notes) | Board objects give prompts context. Strong differences between sticky fills make clusters easy to scan. Keep the five color meanings stable and pair them with a labeled key. |
| [Excalidraw Zen Mode](https://plus.excalidraw.com/changelog) | Controls can recede for focused work. Give the board back its full width with a panel switch, and gather tools at the edge instead of scattering them over the drawing. |

| Agent interfaces | Implication for openroom |
| --- | --- |
| [Cursor side chats](https://cursor.com/changelog/side-chat) | Keep a question in the context of the work. Offer a shortcut back to the assistant's contributions without requiring users to leave the room. |
| [Linear agents](https://linear.app/docs/agents-in-linear) and [Linear's UI redesign](https://linear.app/now/how-we-redesigned-the-linear-ui) | Agents have visible activity like teammates. Linear's alignment and density work is particularly relevant to small panels. Match header baselines, compress routine updates and reserve prominent cards for substantive suggestions. |
| [Notion Agent](https://www.notion.com/help/notion-agent) | A predictable place to start a chat and access to surrounding content lower the cost of asking. Keep the composer fixed while the reader looks back through the call. |

## Applying the patterns

**Live room.** The baseline at 1:19 shows why a floating topic card is risky. It covers the mobile app node and touches a decision sticky as the camera follows Claude. Put topic and outcomes in their own row above tldraw. Keep the agenda, summary, outcome lists and legend available on demand. The room header needs a way home, a readable title and export menu, elapsed transcript time, replay or call status, a bounded participant group, link sharing and the panel switch. The time follows transcript progress, so a replay at 3× still lines up with its words.

**Reading while listening.** Let people scroll back without snapping them forward. Keep an explicit jump to the newest entry. Routine board writes take one expandable row per group. Suggestions get their own title, body, timestamp and linked source domains, with hover highlighting for the supporting speech. Keep thinking and web-search feedback by the composer. After the call, reclaim the disabled composer's space for reading.

**Starting and returning.** A compact start area always shows the Meet field and both replay speeds. With no history, use the list area to explain joining, sharing and drawing. During the initial fetch, reserve space for rows so users never see a false empty state. With history, prioritize title, latest context, people, time and outcomes. Keep deletion separate from navigation and require confirmation.

**Recording.** At 1440 × 900, record at 2× and inspect at 1×. Keep speaker text at 15px with generous leading, use tabular times, and make key actions recognizable by text. Use the same scripted moment for the live pair. The baseline follows Claude, while the redesign uses Show everything so you can see the diagram and comparison together. Fit the whole board for both finished rooms. At overview zoom, clustered notes and the overall flow are readable as groups. Use the outcome controls or zoom for presenting individual notes. Check that the drawing controls clear the license badge and the last transcript line clears the composer.

## Chosen direction

Use a light, paper-like workspace with dark ink, violet controls and a warm clay accent reserved for Claude. Geist gives the transcript and canvas a common voice, with larger, tightly spaced headings and monospaced timecodes. Small colored initials identify speakers across the header and feed. A folded note motif connects the home page and login to the board. Keep shadows for lifted controls and use quiet separators for dense rows.

At 1440px, give the left canvas 1040px and the right conversation 400px, roughly 72/28. This keeps the diagram in the primary reading position while leaving enough width for speech and sources. The panel can close, and on narrow screens it opens over the board so neither view is squeezed into a sliver.
