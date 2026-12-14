# I built a whiteboard that draws along with our Google Meet calls

## Recording outline

| Start | Target | Section | Purpose |
| --- | --- | --- | --- |
| 0:00 | 1:05 | Watch Anna pick the queue | Put the reason and the working app first. Disclose Mastra as we open the code. |
| 1:05 | 1:25 | From Meet to one line | Trace the whole trip, then separate a draft from a finished thought. |
| 2:30 | 1:25 | The green sticky | Show structured output and how to check the quote. |
| 3:55 | 1:55 | Change the diagram | Follow a real tool call into the right room. Explain which decisions go in code. |
| 5:50 | 1:20 | Two ways into the browser | Show how the shared canvas and transcript meet. |
| 7:10 | 1:15 | Nobody touched the board | Reconstruct the overlap bug and the test that explained it. |
| 8:25 | 1:30 | When Claude should speak | Separate advice from decisions and trace a source link. |
| 9:55 | 1:35 | What the replay cost | Weigh latency against missed dates and explain prompt reuse. |
| 11:30 | 0:45 | Where I’d start | Reassemble the system and give viewers a small first build. |

Target 12:15 including screen holds. Memorize the opening, then record a section at a time. Read it out loud once and change anything you wouldn’t say to a friend. Only the paragraphs below the headings are spoken. Resolve the markers in `open-questions.md` before recording.

## 0:00 · Watch Anna pick the queue

*[01 · Open on the moving board with Replay visible. Show the original arrow from App API to Payments service.]*

So, we have a lot of internal meetings at my company, and I wanted to actually see what we’re talking about on a whiteboard while we’re still on the call. So I built this little app called openroom.

*[02 · Stay on the board. Punch in on Anna and the green sticky as the words fly across.]*

And this is a made-up meeting I’m replaying with a recorded run of the agents. They’re talking about whether to retry a payment or put it in a queue, and Anna just said, “Okay, let’s go with the queue. That’s decided.”

And you can see her words actually fly over here onto the board.

*[03 · Hover the decision, then show the check on Queue before payments.]*

If I hover over the sticky, Anna’s line lights up. And here where they’re comparing the two, you can see the little check mark next to the queue.

*[04 · Cut ahead to Anna’s drawing request. Hold the changed path.]*

And a bit later she asks Claude to draw the new checkout flow, and you can actually follow this arrow now from the API through the queue to payments.

[you: one short line about the actual meeting where you wanted this and what was hard to follow]

*[05 · First code shot, mastra/index.ts. Show “Sponsored by Mastra” clearly through the spoken disclosure.]*

And I’m using Mastra, which is a TypeScript framework for building agents, and Mastra is also sponsoring this video.

So let me show you how “let’s go with the queue” gets from Google Meet onto a board everybody can edit.

## 1:05 · From Meet to one line

*[06 · Build the live path one hop at a time. Carry Anna’s words through it as an example.]*

So if Anna said that on a real call, the bot would pick it up, I’d get a line of text back with her name on it, and one of these agents would pick out the decision. I save that in the room for this meeting, and I have a little piece of code that joins the whiteboard as Claude and puts the sticky there.

And I can swap out the bot for a JSON file and keep playing you the exact same call.

*[07 · Show the Meet field, then open the room route and the join message.]*

For a real one I just paste the Google Meet link here. I have this route on the Mastra server that creates the room, and once somebody lets the bot in, it posts a link to the board in the chat.

I was using Vexa for this originally, and Google Meet started turning the bot away, and even when it did get in, the transcription was pretty slow and it was getting a lot wrong. So I switched to Recall, and honestly it works great.

*[08 · Show Recall’s Deepgram settings and the two transcript events.]*

I’m using Deepgram Nova 3 through Recall, and I have the language set to multi because you can start a sentence in English and switch to Russian halfway through.

*[09 · Use the replay to show the draft growing. Match the final line to the early return in onSegment.]*

And while you’re talking, Recall keeps posting drafts to this webhook, so I can already show you the words on the left. But I return here until I get the final version, because otherwise I’d keep sending Claude half of the same sentence.

## 2:30 · The green sticky

*[10 · Zoom into highlighter.ts, then runFastLoop. Highlight the newest segment separately from the context.]*

So every finished line goes to this first agent I called the highlighter, and it’s Claude Haiku 5.5 on low effort.

And the thing with “let’s go with the queue” is that if I only give it that one sentence, it has to kind of guess what we’re putting in the queue. So I give it up to twelve recent lines for context and the notes it’s already taken, and I tell it which line I actually want it to look at.

*[11 · Show generate and HighlighterOutput together. Fill the fields from the saved decision.]*

And here I get the agent by ID from Mastra and call generate, and I pass in this Zod schema so it knows exactly what to give me back. Mastra calls this structured output. I get back an object with an array of notes, and if somebody just says “yeah,” that array can be empty.

It can pick up an idea or a decision like this one, an action item with who’s going to do it, an open question, or a number somebody mentioned.

*[12 · Put text, quote and segmentId next to the green note. Show the includes check.]*

And look at the difference here. On the board it says “Put a queue in front of payments,” and Anna never actually said the word payments in that sentence. So that’s fine for the sticky, but I also ask for the exact words she used, and then I check if they’re even in the transcript. If they aren’t, I just use the whole line.

And I save the ID of that line with the note, so even if Marcus says exactly the same thing later on, when I click on Anna’s sticky it takes me back to Anna.

## 3:55 · Change the diagram

*[13 · Return to the unchecked comparison. Show the saved update at seg-10 beside the live board trigger.]*

Now I want that sticky as soon as Anna finishes talking, but I’d be fine waiting a bit for the diagram, because they might still be going back and forth about the options.

So I have a separate timer here in my room controller, and about every twenty-five seconds, if somebody’s said something new, I give the board agent the recent transcript and what’s already on the board. This one’s Claude Opus 5.5, also on low effort.

So to get this check mark it just calls set comparison again with the same ID and marks the queue as chosen.

*[14 · Show the later “Claude” trigger. Follow the saved queue operation into the tool definition.]*

And if somebody says “Claude,” like Anna did here, I try to run it right away so she doesn’t have to wait for the timer.

And these are the actual edits from the replay. So here it adds a node called Payment queue, it takes out the arrow that goes straight to payments, and then it connects the API to the queue and the queue to payments.

*[15 · Follow connect through createTool, RequestContext and applyOp. Keep the two endpoint IDs visible.]*

So each of these is a TypeScript function with a description of when to use it and a schema for what to pass in.

For connect, that’s the IDs of the two boxes. I wrap each function with Mastra’s createTool, and here in execute I get the room ID from the request context. I pass that in when I call the agent, because I already know which meeting we’re in.

*[16 · Show stream and the matching activity entry, then the sort and timeline in the replay.]*

I stream the run so I can show you when Claude starts drawing, and my function returns what changed, which goes right here next to the transcript.

There’s a tool for the current topic and one for the timeline, and when Anna asks Claude to sort these, it just passes the IDs of the existing stickies grouped by how hard each one is to fix.

*[17 · Highlight the fixed box in upsert_node and Today in the request. Editorial [check] before adding any claim about better results.]*

I actually rewrote the prompts following Anthropic’s guide. I had “only” in caps all over the place. Now I explain that the label has to fit in this little box. And for the timeline I pass in today’s date so it can work out when Thursday is. I didn’t measure the difference.

## 5:50 · Two ways into the browser

*[18 · Split the room diagram into the event stream and the shared document. Show the two browser subscribers.]*

Okay, so now I know what connects to the queue and I still need to actually draw it.

And there are two separate connections here. When you open the page you get the current state of the room and then all the updates over server-sent events. That’s how you see the transcript and what Claude’s doing over here.

And the whiteboard is tldraw, so if you and I open the same link, we’re both connected to the same document over a WebSocket.

*[19 · In two views of one room, move a note. Point to Claude’s cursor and the server-side client.]*

So if I move this over here, you see it move on your end as well. And the cool thing is that I can join that same document from the server, so this is Claude here with its own cursor.

*[20 · Show the queue ID becoming a shape. Follow layoutDiagram into plan and syncItem.]*

I have one function that lays out the boxes based on what connects to what, and another that figures out where the whole diagram fits. And I keep the IDs so I can update the shapes that changed.

*[20a · Select Payment queue and open Ask Claude about this. Cut to the selection text in ask.]*

And if I select this and ask Claude to change it, I send the board agent a little text description of what I selected along with my request.

*[21 · Replay the quote flight slowly. Highlight the wait for rectOf in the browser.]*

And sometimes I’ve already got the quote over one connection and the sticky hasn’t shown up on the other one yet. So for that animation I wait until I can find the sticky, and then I fly a copy of the words over to it.

## 7:10 · Nobody touched the board

*[22 · Reconstruct the overlap. Label it “Reconstruction”. Show the diagram growing into the comparison.]*

And I had this bug where sometimes Claude would draw one of these frames right on top of another one.

It’s really tempting to go back to the prompt here and tell Claude to leave more space, but if you look at that tool again there’s nowhere to even pass in an x and a y.

*[23 · Show a real drag first, then the hands-off test. Hold “14 shapes pinned” next to the empty human side.]*

So if you drag a frame over here, I don’t want it to jump back the next time somebody says something and I redo the layout. So I keep track of what you moved and I pin it there.

And in one test where nobody touched the board at all, I had fourteen shapes pinned.

*[24 · Animate an earlier position coming back mid-move. Show remember, isOurs and freeY, then the fixed layout.]*

Basically as I’m moving a frame, tldraw sync can send me back a position I just wrote a little bit earlier, and by the time I get it I’ve already moved on. So my code thinks somebody else moved it, and now I’m leaving my own frame there and putting another one on top of it.

So now I remember the positions along the way as well, and if I get one of those back I can ignore it. And for the stuff you actually put there I check how much room it takes up and move the next frame down until it fits. After those changes I got zero overlaps in the replays.

## 8:25 · When Claude should speak

*[25 · Return to the queue decision. Beside it show a labeled summary of the separate teammate test.]*

Now Marcus wants to confirm your order and charge your card later, but your bank might still need you to approve the payment. Or the card could just get declined.

And when I ran this meeting with the third agent on, it actually brought that up by itself. It also suggested using an idempotency key, so when you retry a payment Stripe can tell it’s the same request and you don’t charge somebody twice.

I put that next to the transcript because over here with the decisions it’d look like we all agreed to do that.

*[26 · Show teammate instructions and the controller’s timer, question trigger and quiet period.]*

So that’s the teammate, also Opus. I run it about every forty seconds if there’s new conversation, or when the highlighter finds an open question. And I want it quiet most of the time, so after it jumps in on its own I give it at least a minute before it can do that again.

*[27 · Show the test question and result as a paraphrase. Bring up Stripe’s global and endpoint limits together.]*

You can still ask it directly. I asked about Stripe’s rate limit and whether creating a PaymentIntent counts, and about nine seconds later I got a yes with links to Stripe’s docs. That’s a hundred requests a second in live mode across the account, and individual endpoints can have lower limits.

*[28 · Follow webSearchTool through the source events to suggest and the spoken reply branch.]*

I give it Mastra’s web search tool, which uses Claude’s own search here, and a tool I wrote called suggest to post the message. And as the results stream in, I save the URLs, so if Claude tries to post a link I never got back I can just drop it.

You still have to open the link to see if it got the answer right. And if you asked out loud, I send the answer to the Meet chat as well, because you might not even have the board open.

## 9:55 · What the replay cost

*[29 · Show the live-agent test setup. Reveal dates first, then board time and board cost. Hold “One run per setup · same three-minute meeting”.]*

So once you have the meeting in a JSON file you can try different models on it.

*[29a · Show the model line in board-agent.ts: process.env.OPENROOM_BOARD_MODEL || 'anthropic/claude-opus-5-5'.]*

And with Mastra the model is just a string. It's "anthropic/claude-opus-5-5" here, so I read it from an environment variable, and I could run the exact same meeting on Sonnet or Haiku without changing any other code.

And my hunch going into this was that a smarter model on lower effort would do a better job on the board than a smaller one thinking for longer. So I replayed that same three-minute meeting once per setup with the agents actually running, and one thing I could actually check was how many of the five dates made it onto the timeline.

With Sonnet 5.5 on low effort I got three, on medium I got four, and with Opus on low I got all five.

But I also had to wait quite a bit longer. A typical board update with Opus took about ten seconds, compared to about six with Sonnet on medium, and just the board part of that meeting cost me about thirty-five cents with Opus and fifteen with Sonnet on medium.

*[30 · Separate the sticky timing from the board chart. Keep both models in each setup visible.]*

So I kept Opus for the board because I wanted all the dates. And for the stickies I went with Haiku because it was already taking about 1.7 seconds, and Sonnet only saved me half a second while costing about thirteen times as much.

And to be fair, I changed the notes setup too, so I’d try this on your own calls before picking a model.

*[31 · Align successive board prompts. Leave the first complete block still and append one line.]*

One more thing here, I’m sending a lot of the same conversation over and over again, so I have Anthropic’s cache markers on the system prompts, and for the board and the teammate I split the transcript into blocks of twenty lines.

So when line twenty-one comes in, I can leave the first twenty exactly the way they were, and put the stuff that keeps changing, like what’s on the board right now, at the end. That way Claude can reuse the beginning of the prompt.

## 11:30 · Where I’d start

*[32 · Rebuild the map from Anna’s words. Add the teammate off to the side. Return to the same sticky in the finished board.]*

So yeah, you can see exactly where Anna picked the queue, and when she asks Claude to draw it, it’s already got that whole discussion. And the teammate can still tell you why you might want to think twice about it.

*[32a · Back to mastra/index.ts. Highlight the three agents and the routes, then the canvas server started next to it.]*

And all of this runs in one Mastra server. The three agents, their tools, the web search, the routes for the board and Recall's webhook are all in there, and the tldraw sync socket runs right next to it in the same process. If you want to try Mastra, the link is in the description.

I have this running on Railway behind a password for our team, and every meeting gets saved while it's happening. The room is one JSON file with the transcript, the stickies and the board, and the whiteboard itself is a tldraw snapshot, and both go on a volume.

*[32b · Home page: the Meetings list. Click an earlier meeting and the saved board opens, marked Meeting ended.]*

So on the home page I have the list of our past meetings, and if I click on one, the board comes back exactly how we left it, with whatever somebody moved or drew by hand.

[you: the kind of call where you’d actually keep this open, or one where you’d leave it off]

If you’re building this I’d honestly start with a saved conversation and get that one sticky to point back to the right sentence. You can do that before you even have a bot.

If you found this helpful, let me know in the comments, and I’ll see you in the next one.
