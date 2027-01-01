# Online game for two, with voice and video: feasibility study

> Status (2027-01-01): the owner dropped phase 1 (two players on one device). Online play is a separate release, on the `online-relay` branch.

Checked on 2027-01-01. Nothing here is built. **[A]** marks an assumption or estimate that needs a test.
**[L]** marks a question for a lawyer; this document is not legal advice.

## Short answer

- **Playing together is feasible at no cost.** Start with two players on one device. Then add online moves through a
  tiny WebSocket relay, joined only by a private link.
- **Talking: use the family's own call app beside the game** (FaceTime, WhatsApp and so on). Do not build video or
  audio into the game now.
- **A built-in call is technically possible**, and its traffic would probably fit a free tier. The obstacle is
  responsibility: the game would connect the cameras and microphones of children aged 7-9. Build it only if the
  trial of phase 2 shows that call apps do not work for families, and only after legal advice.

## Ways to exchange moves

Effort: **S** = browser code only, about one new screen. **M** = several screens, or a small service to run.
**L** = a service plus media, device testing and legal work.

| Option | How a family connects | Server and free limits | Mobile reliability | Breaks today | Effort |
|---|---|---|---|---|---|
| **A. One device** | Tap "Play together", pass the device | None | Full, works offline | Nothing | S |
| **B. Local network** | Both on one Wi-Fi | A browser page cannot listen for connections, so it needs option C or an app | Guest Wi-Fi may isolate devices [A] | As C | M |
| **C. WebRTC, manual QR** | Parent 1 shows a code, parent 2 scans it and shows one back | No signalling server; STUN is needed outside the home network | Poor without TURN | "No data sent"; needs a bundled QR scanner | M |
| **D. WebRTC, signalling service** | Open a private link | Signalling service plus TURN | Good only with TURN | "No data sent", static-only hosting | M |
| **E. WebSocket relay** | Open a private link or scan one QR | One small service; limits below | Good: an ordinary outgoing TLS connection | As D | M |
| **F. Third-party realtime** | As E | Supabase, Firebase, PeerJS; limits below | Good | As D, plus a vendor and usually its SDK | M |

**Option C is a trap.** It looks serverless, but it needs a two-way code exchange, which is hard at a distance. iOS Safari
has no usable built-in QR reader: `BarcodeDetector` is
[unsupported or off by default](https://caniuse.com/mdn-api_barcodedetector). With option E the phone's own camera app
scans one ordinary link, so the game needs only a small QR generator.

**Why not peer-to-peer for moves.** WebRTC's own guide says a direct connection is
[often not possible](https://webrtc.org/getting-started/turn-server) and that most applications need a relay. The public
figure is old: about [22% of conferences needed TURN](https://webrtchacks.com/usage-stats/) in 2015-2016. I found no
reliable current figure for mobile networks. Peer-to-peer also shows each family's IP address to the other. A move is a few
bytes, so a relay is simpler and costs almost nothing.

### Services for options E and F

| Service | Free tier | Catch |
|---|---|---|
| Cloudflare Workers + Durable Objects | [100,000 requests and 13,000 GB-s a day; 20 incoming WebSocket messages count as one request](https://developers.cloudflare.com/durable-objects/platform/pricing/) | Operations fail after the daily limit. Use [hibernation](https://developers.cloudflare.com/durable-objects/best-practices/websockets/), or duration runs out first |
| Supabase Realtime | [200 connections, 2 million messages a month](https://supabase.com/pricing) | Free projects pause after a week of inactivity |
| Firebase Realtime Database | [100 simultaneous connections](https://firebase.google.com/docs/database/usage/limits) | About 50 games at once |
| PeerJS cloud | [Docs](https://peerjs.com/docs/) state no limits, TURN or privacy terms | Not a basis for a children's product |

Capacity on Cloudflare **[A]**: a game of about 120 messages and a few joins costs roughly 10 requests, so the request limit
allows thousands of games a day. Without hibernation, an object held at 128 MB uses the duration limit in about
29 hours of total room time a day.

## Voice and video

| Option | Connects whom | Our cost | Our responsibility | Effort |
|---|---|---|---|---|
| **V1. Family call app beside the game** | People the parents already have as contacts | None | Instructions only | S |
| **V2. Built-in voice** | Whoever holds the link | TURN, very little traffic | Children's voices | L |
| **V3. Built-in video and voice** | Whoever holds the link | TURN | Children's faces, voices and homes | L |
| **V4. Embedded call service** | Whoever holds the link | Depends on the vendor | Shared with the vendor, terms apply | M-L |

**V1 in practice.** On Apple devices, FaceTime continues in a small
[Picture in Picture window](https://support.apple.com/guide/iphone/multitask-with-picture-in-picture-iphcc3587b5d) over other
apps. The window can cover part of the board on a phone, so the child moves it or uses voice only. A second device also
works. Parents keep their own controls, such as Apple's
[allowed contacts](https://support.apple.com/en-us/105121). Each app has its own age rules, which the parent must check.
The game should offer to turn its music off. Behaviour on Android and with other apps needs a test **[A]**.

**V4.** The public Jitsi service is unsuitable: its
[terms](https://jitsi.org/meet-jit-si-terms-of-service/) require users to be of legal age. Other vendors were not reviewed.

### What V2 and V3 would need

- **Media path.** `getUserMedia` and `RTCPeerConnection` are built into the browsers, so no library is required. The option E
  relay can carry the signalling. Media is encrypted in transit and must never pass through our own code.
- **TURN.** Cloudflare charges [$0.05 per GB sent to clients after the first 1,000 GB](https://developers.cloudflare.com/realtime/turn/faq/).
  At 500 kbit/s each way **[A]**, a 30-minute call is about 225 MB. If every call is relayed, the free amount
  covers about 4,400 such calls a month; after that a call costs about 1 cent. Voice only is about 10 times smaller **[A]**.
- **Abuse of TURN.** The secret key must stay on a server that issues
  [short-lived credentials](https://developers.cloudflare.com/realtime/turn/generate-credentials/). Issue them only to a full
  room. I did not find a hard spending cap; check this before adding a payment card.
- **IP addresses.** Use relay-only mode (`iceTransportPolicy: 'relay'`), so the families do not see each other's address.
- **Permissions.** Camera and microphone need a
  [secure context and the user's permission](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia).
  GitHub Pages is HTTPS, so it qualifies. MDN also counts `file://` as secure, but browsers may differ there **[A]**.
  Offer online play and calls only on the HTTPS site; from `file://`, show a link to it.
- **iOS Safari.** WebKit reports describe a camera that
  [stays muted after switching apps](https://bugs.webkit.org/show_bug.cgi?id=232599) and call sound that
  [goes to the earpiece](https://bugs.webkit.org/show_bug.cgi?id=230902), so it seems very quiet. Many are for iOS 13-17,
  which overlaps our iOS 15+ range. Game sounds and the recorded voice share that audio output. Real devices are a must.
- **Phone layout.** On a 375 x 667 screen the board takes the full width, leaving about 290 px of height. That fits a strip
  of about 96 px: the friend's video, a smaller self-view, and large "microphone", "camera" and "end call" buttons. The
  speech bubble and move list must shrink. In landscape, video goes beside the board. Voice only needs just the buttons.

### Safety rules if a call is ever built

- Off by default. A parent turns it on **on both devices**, for one game, and both sides confirm before media starts.
- The room is locked to two seats. No lobby, search, friend list, public rooms or text chat.
- Camera and microphone start off. "End call" is always visible, stops both at once and does not end the game.
- "Block" means closing the room and voiding its link. Without accounts, we cannot recognise a person who returns.
- No recording by us. We cannot stop the other side from recording the screen, and the parent text must say so.
- **The remaining risk:** the game cannot verify who is holding the other device. A forwarded link could put a stranger on a
  child's camera. Link-only access is acceptable for chess moves, but weak for video.

## Privacy and legal duties

The parents screen now says "Гра нікуди не надсилає даних". Every online option makes that untrue for online play, so the text
must change **before** release. It should name the service, the data and how long it is kept. The IP address is always
visible to the relay provider. Offline play should still send nothing.

| Topic | Moves only | Built-in voice or video |
|---|---|---|
| **COPPA (US)** | The rule covers persistent identifiers, with an [exception for internal operations](https://www.law.cornell.edu/cfr/text/16/312.5) that still requires a notice | [Files with a child's image or voice](https://www.law.cornell.edu/cfr/text/16/312.2) are personal information. Whether live, unrecorded media counts: **[L]** |
| **GDPR (EU)** | Needs a legal basis, a notice and minimal storage **[L]** | Much heavier. If consent is the basis, a parent gives it below [16, or a lower national age of at least 13](https://gdpr-info.eu/art-8-gdpr/). Impact assessment: **[L]** |
| **Ukraine** | Law 2297-VI applies; duties for IP addresses and transfer abroad: **[L]** | Parental consent and duties for children's images and voices: **[L]** |

- **Does COPPA apply at all?** The FTC says it covers
  [commercial services, including foreign ones directed to US children](https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions).
  A free game in Ukrainian without ads may fall outside it **[L]**. The amended rule's main compliance date
  [was 22 April 2026](https://www.federalregister.gov/documents/2025/04/22/2025-05904/childrens-online-privacy-protection-rule).
- **The GDPR household exemption** may cover the families, but it
  [does not cover those who provide the means](https://gdpr-info.eu/recitals/no-18/).
- **Ukraine's reform**, bill 8153, had passed only its first reading
  [as of May 2026](https://www.recordinglaw.com/uk/world-laws/world-data-privacy-laws/ukraine-data-privacy-laws/) (secondary source).
  I could not open the official text of the current law, so a lawyer must confirm this row.
- **The existing gate is not consent.** The multiplication question in `js/gate.js` keeps children out of a
  setting. It is not among the [verifiable consent methods](https://www.law.cornell.edu/cfr/text/16/312.5) in COPPA.
- Provider terms for children's services, and a data processing agreement, must be checked before launch **[L]**.

## Design for the recommended online mode

**Joining.** A parent passes the gate and taps "Create a game". The game shows a link and a QR code, which the
parent sends to a family they know. The link holds a random 128-bit room token after `#`, so GitHub Pages never receives it.
Short numeric codes are easier to guess and are not used. The first two devices take the seats, then the room locks. Each
gets its own seat secret for reconnecting. An unused link expires in 24 hours and a room is deleted 24 hours after its last move.

**No personal content.** Names stay on the device; the screens say "you" and "your friend". The only messages
are moves, draw offer, resign, rematch and, if wanted, a fixed set of reaction pictures.

**Reuse.**

- `js/rules.js`: `Game.play(uci)` already checks legality and moves are already UCI strings. `status()` detects the end.
- `js/board.js`: unchanged. It has `flip` for Black, `unlock(side)` for turns and `show` for a received move.
- `js/app.js`: `showBot` shows the pattern to follow, but a separate `showFriend` screen is cleaner.
- New: `js/online.js`, a protocol state machine without DOM, tested with `node --test`, and a small server in its own folder.

**Keeping both boards equal.**

- A move message is `{v, room, game, ply, uci, key}`, where `key` identifies the position after the move.
- The server stores an ordered move list. It accepts a move only from the seat to move and only for the next `ply`. A
  repeated message with the same `ply` and `uci` is acknowledged and ignored.
- The receiver plays the move through `rules.js`. If it is illegal or `key` differs, the game pauses, downloads the list and
  replays it from the start. If it still fails, show "the game got mixed up" and offer a new game.
- On reconnect the client sends its last `ply` and receives the rest. Retries use growing, randomised delays.
- A different protocol version `v` shows "reload the game on both devices".

**Cheating.** An edited client cannot make an illegal move pass on the other side. Nobody can prevent the use of another chess
program. This is a friendly game with no rating, so that is acceptable. Hints and the coach are off in online games.

## Recommendation and plan

Build **A, then E on Cloudflare, with V1 for talking**. Keep V3 as an optional phase with its own go/no-go. Confidence:
high for A and E; high that V1 should come first; medium on V1 comfort on small phones, which phase 2 will test.

**Phase 1: two players on one device (S).**

- Works from `file://` with the network off, and sends nothing.
- Full game with promotion, every end reason, undo by agreement and resume after reload.
- The board can turn after each move or stay fixed.

**Phase 2: private online game, talking through a call app (M).**

- Two devices on different networks, one of them mobile, finish a game on iOS 15 Safari and on Android Chrome.
- After 60 seconds offline, or a reload, both boards show the same position without lost or repeated moves.
- A third device cannot join. Expired and malformed links show a clear message in Ukrainian.
- Tests cover duplicate, late, out-of-order and illegal messages, and a version mismatch.
- No request goes to the relay until a parent opens online mode. Single-player works when the relay is down.
- The server stores no names and writes no application logs of IP addresses or tokens; deletion after 24 hours is tested.
- The parents screen explains the data and the "call beside the game" steps. A lawyer has reviewed that text.
- Trial with about five families: can they connect without help, and is the separate call comfortable?

**Phase 3, optional: built-in call (L).** Start only if the trial shows that call apps are a real barrier, a lawyer approves the
consent flow, and someone is named to handle safety reports. Try voice first, then video.

- Every safety rule above has a test, and media never starts without both confirmations.
- On real iOS 15+ and Android devices, the call survives an app switch or offers a clear "turn on again" button.
- Sound comes from the loudspeaker at a usable level, together with game sounds.
- If the call fails or permission is refused, the chess game continues.
- Only relay candidates are exchanged, and spending has an alert and a tested off switch.

## Decisions for the owner

1. Is a separate call app acceptable as the first version of "talking"? Recommended: yes.
2. May online play add one external service, as an exception to static-only hosting and "no data sent"?
3. Who owns the Cloudflare account, and who reacts when the service fails or a parent complains?
4. Which countries is online mode for? This sets the legal scope and the lawyer's budget.
5. Is a 24-hour life for links and rooms right, or should slow games over several days be possible?
6. Are fixed reaction pictures wanted, or moves only?
7. Would a built-in call be worth the legal cost and ongoing responsibility if the trial shows a need?
