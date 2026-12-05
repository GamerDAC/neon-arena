# NEONARENA by GamerDAC v1.9.70 — Online FPS + Arena Studio

NEONARENA by GamerDAC is a browser-based 3D first-person arena prototype with solo bot matches, room-code LAN/internet multiplayer, persistent XP progression, unlockable weapons, optional soundtrack playback, live in-game web search, public general-file discovery/downloads, shared LAN files, and a custom arena creator.

## Requirements

- A current desktop browser with WebGL (Chrome, Edge, or Firefox recommended)
- Internet access on first load for Three.js, OrbitControls, JSZip, and the optional Google Fonts stylesheet
- Node.js 18 or newer when you want to host LAN/internet multiplayer, shared files, and the server-backed search/download panels

## Run it

### Hosted play is required

Guest play is enabled. No registration, login, PostgreSQL database, or account billing is required. Players choose a callsign; if multiple players in one room use the same callsign, the server assigns match display names such as `EPICGAMER1` and `EPICGAMER2`. Homes use a random browser owner key. The forum accepts guest callsigns and runs in server memory, so its posts reset whenever the free service restarts or redeploys.

### LAN server

1. Unzip the project.
2. Open a terminal in the `neon-arena-lan` folder.
3. Run `npm install`.
4. Run `npm start`.
5. On the host computer, open `http://localhost:3000`.
6. Other players on the same network can open `http://HOST-LAN-IP:3000` (for example, `http://192.168.1.25:3000`).
7. Allow Node.js through the host computer's firewall on private networks.

After deployment, use **PLAY VS BOTS** for a bot match. For an online match, choose **CREATE ROOM** and share the room code with friends. They enter the same room code and choose **JOIN ROOM**. No one needs to register or sign in. The server upgrades HTTPS to secure WebSocket (WSS) for multiplayer traffic. The same room code works across different networks; players do not need to share a Wi-Fi network.

**Public hosting is required for cross-internet play.** The included `render.yaml` provisions only a free Node web service, with no managed database. Create a web service from this project in Render and deploy it. Rooms support up to 12 players, and state messages are rate-limited. Homes and the guest forum use server memory/disk storage without a database; Render free instances have ephemeral storage, so shared homes and forum posts may reset after a restart or redeploy. The public deployment blueprint disables anonymous file uploads.

## Online multiplayer rooms

- Create a private 8-character room code or join an existing code. Rooms are isolated: player movement, tags, music status, and the shared arena are only relayed to the same room.
- A public Node server is the relay. HTTPS pages use WSS automatically; the same server address can serve the game and host multiplayer rooms.
- Up to 12 players can occupy one room. If a room is full, the server rejects the next connection.
- Public server hosting is not automatic. Deploy the project using the included `render.yaml` blueprint, then paste the service's HTTPS URL into the game. Keep this relay at one server instance: room state is held in memory and is not shared between scaled instances. Review the hosting plan for availability and traffic limits before inviting players.
- No account database is used. The room relay keeps room and player state in memory, so deploy one instance rather than scaling horizontally. The included public blueprint disables anonymous file uploads.

## Controls

- Matches automatically pause when the browser tab is hidden, the game window loses focus, or the page is backgrounded. Returning does not auto-resume; press **Escape**, **P**, or choose **RESUME MATCH**.
- Opening the **ARMORY** pauses the match. Closing the shop resumes automatically only when the shop itself caused the pause; if the tab or window lost focus while the shop was open, the match stays paused until you explicitly resume.
- The page attempts to enter fullscreen at load. Browsers that block automatic fullscreen require the **ENTER FULLSCREEN** button or a click on a play button (the browser controls this permission).
- Use **MOBILE MODE** to enable a virtual move stick, swipe-to-look area, jump button, and fire button on touch screens. The match action buttons stay anchored in the same places when mobile mode is toggled.
- Press **Escape**, **P**, or use **PAUSE** to freeze the match; choose **RESUME MATCH** to continue.
- WASD: move
- Mouse: aim
- Left click: fire energy projectiles
- Space: jump (higher jump arc; jump pads launch even higher)
- 1–5: equip an unlocked weapon
- Escape: closes chat first when chat is open; otherwise pauses or resumes the match (and closes an open armory first). P also toggles pause.
- Chat: press T or CHAT to open; press Enter to send and immediately close chat; press Escape or × to close without sending.
- Leave Match: return to menu

Click inside the arena to lock the mouse. The Leave Match button releases it.

## Music

- **NEON SOUND LAB** generates three original electronic soundtracks (Synthwave Drive, Arcade Rush, and Cyber Chill) live with the browser's Web Audio API. No audio files, downloads, or music ZIP are needed; press **START BUILT-IN MUSIC** and adjust the volume.
- **STEP COMPOSER** is a five-track, 16-step sequencer with kick, snare, hi-hat, bass, and lead voices. Change the tempo, toggle steps, randomize or clear a pattern, play the loop, and save the pattern in the current browser. Audio is synthesized with Web Audio; there are no extra sound files.
- **NEXT STYLE** switches between the built-in music styles. The visualizer animates while the generated soundtrack is playing.
- Choose a ZIP containing MP3, M4A, AAC, WAV, OGG, OPUS, or FLAC tracks in the **SOUNDTRACK** tab. Tracks can be in the ZIP root or inside folders.
- Use **PLAY MUSIC** and **NEXT TRACK** to control your local soundtrack.
- Select **SHARE CURRENT TRACK WITH LAN** to upload the current track to the LAN server. This is an explicit opt-in; local tracks are not uploaded automatically.
- When a shared track is playing while connected to a LAN match, other connected players see which file is playing and can play or download it from the **DOWNLOADS** tab.
- Share only music you own or are authorized to distribute.

## Internet Archive search

- Open **ARCHIVE SEARCH** in the game hub to search the Internet Archive catalog for music, albums, game soundtracks, and collections.
- When an item includes a ZIP file, use its **DOWNLOAD ZIP** link to save the original bundle.
- When an item exposes individual audio files but no ZIP, use **BUILD ZIP** to package up to 20 tracks in the browser. The generated bundle is limited to 1 GB.
- Downloads are retrieved through the local game server from files listed in the selected Archive item's public metadata. Files larger than 1 GB are blocked by the in-game downloader.
- Use **ITEM / RIGHTS** to inspect the original Archive item. Internet Archive availability does not automatically mean a recording is public domain or cleared for redistribution; check each item's rights, license, and access notes before reuse or sharing.

## Arena Studio

- Open **ARENA STUDIO** to choose **NEON GRID**, **REACTOR CORE**, **CROSSFIRE**, or **MAZE RUNNER**.
- The arena footprint is now **116 × 116** with 14.5-unit perimeter walls and 18-unit corner beacons. Suspended skyways, floating platforms, upper trusses, a glowing crown, and hanging light columns add a second aerial layer.
- The editor floor and quick-edit grid cover the larger playfield. Use the live 3D editor to place neon crates, tower pillars, barriers, ramps, jump pads, mega spires, launch pads, speed pads, repair stations, link portals, sentry turrets, regenerating shield domes, gravity wells that pull players and bots, laser walls, bot spawners, coin spawners, and token spawners. Drag to orbit and scroll to zoom.
- Select, move, duplicate, delete, raise/lower, rotate, and nudge objects. Undo and redo are available, as are keyboard shortcuts. Up to eight custom arenas are saved in the current browser.
- Bot spawners create their configured bot groups and act as their respawn anchors; total local bot population is capped at 24 for performance. Coin and token spawners regenerate pickups at their configured intervals. Jump pads launch players into the air.
- In LAN mode, the first connected player supplies the active arena. Other clients receive that layout automatically; the active LAN arena remains in effect until the last player disconnects.

## Downloads

The **DOWNLOADS** tab has two sections:

- **LAN DOWNLOADS**: upload one or more files (up to 2 GB each) to make them available to everyone using the host's server. Music uploaded from the soundtrack is included in this list. ZIP downloads are capped at 1 GB per file; other shared files can be up to 2 GB.
- **FREE WEB MUSIC**: search Wikimedia Commons for audio files identified as Creative Commons or public domain. Use **SOURCE / LICENSE** to inspect the file's source page and license/attribution details, and **DOWNLOAD** to save the audio locally.

The Wikimedia search intentionally filters out files without an identifiable free/open license. Search results and licensing metadata come from Wikimedia Commons; still review the source file page before reusing or redistributing a track. A source may block direct browser downloads, in which case its source page opens instead.

## Web search and general-file downloads

- Open **WEB SEARCH** to run live web searches through DuckDuckGo and open results in a new tab.
- **GENERAL FILE FINDER** searches public Internet Archive collections for supported non-audio files, including documents, images, archives, and data files.
- **DOWNLOAD HELPER** accepts an Internet Archive item ID or item URL and lists supported public files from that item. File metadata is checked again before each download; general-file downloads are limited to 1 GB per file.
- The helper excludes music/audio and does not proxy arbitrary user-supplied URLs. Search results link to their original item pages so you can review source and rights information.

## Minigames and gameplay feedback

- **BOT BLITZ:** disable 12 bots within two minutes.
- **COIN RUSH:** collect 15 coins within 90 seconds.
- **LAST STAND:** survive a 90-second wave without your shield being depleted.
- Winning a challenge awards 100 coins and 120 XP; participation awards 15 coins and 25 XP.
- Bots use separation steering, spawn-spacing checks, collision-aware movement, and a final overlap-correction pass to reduce crowding and prevent them from stacking into one another.
- Firing has subtle viewmodel recoil and camera movement; taking damage produces a brief camera jolt and restrained red hit particles.
- Coins and rare tokens appear as arena pickups and bot drops. Coins start at 10 per pickup; quick loot chains increase the reward, and every fifth pickup in a streak grants a bonus token. Totals persist locally in the current browser and appear in the HUD.
- Coin and token pickups trigger larger, glowing full-screen reward showers, reward callouts, and a streak timer. Rare tokens have their own purple crystal rain.
- The loot magnet now visibly pulls nearby pickups toward the player while active.
- Open the in-game **ARMORY** to buy permanent weapons or match-only field boosts. The locker includes the Pulse Carbine, Tri-Burst SMG, Nova Scatter, Rail Lance, and Plasma Cannon. Purchased weapons stay unlocked in that browser and can be equipped from the locker.
- Earn persistent XP from bot eliminations, coin/token pickups, and match survival. Level requirements increase as you progress; every level-up awards bonus coins. Your XP, level, wallet, weapon unlocks, and equipped weapon are saved locally in the current browser.
- Match time, living bots, pickup count, XP progress, active weapon, and active boost timers are shown on screen.

## Shared-file behavior and safety

- The server listens on `0.0.0.0` so devices on the same LAN can connect.
- Uploaded files are stored in the `shared/` directory and persist across server restarts.
- Maximum upload size is 2 GB per file. The server disables its default request-body timeout so slower large uploads can finish; normal header parsing still has a 60-second timeout.
- Anyone who can reach the LAN server can view and download shared files. Only share files with people on a network you trust.
- The general download helper only fetches supported public files listed in Internet Archive metadata; it does not proxy arbitrary web URLs, bypass streaming restrictions, or extract audio from other players' private streams. A player must explicitly upload a track before others can download it.

## What is synchronized in LAN mode

LAN mode synchronizes player positions, simple hit/tag events, the active arena layout, shared-file notifications, and opt-in shared-music status. It is still a prototype: movement is not server-authoritative, and there is no matchmaking, anti-cheat, persistent stats, or lag compensation. Bot skirmishes are local to each browser.

The menu and armory use independent, touch-friendly scrolling areas so long panels remain reachable on smaller screens. `public/standalone.html` can run local bot play directly in a browser. Online multiplayer and shared community features require the hosted server. Both the hosted version and standalone file load Three.js and JSZip from public CDNs; a fully air-gapped build would require placing local copies of those libraries in the project and updating the import map/script references.


### v1.9.3 multiplayer combat fix

Multiplayer shots now send a normalized aim ray to the server. The server checks that ray against authoritative player positions in the same room and broadcasts confirmed damage. This avoids unreliable client-side remote-mesh hit tests.


### v1.9.3 combat feedback
- Attacker receives a green hitmarker animation, hit-confirmation sound, and target/damage label when the server confirms a hit.
- Missed server-validated shots briefly tint the reticle red.
- Victim-side damage feedback remains unchanged.


### v1.9.4 combat feedback polish
- Confirmed hits add a brief, restrained camera shake for the attacking player.
- The struck remote player emits a small burst of stylized red hit particles, visible to players in the same room.
- The hit effect uses the existing lightweight particle system and is not graphic.


## Tactical inventory (v1.9.45)

Buy field items in the Armory; purchases are stored as stackable inventory. Open inventory with **E** and use an item from the Field Items section. Quick-use: **G** throws a Pulse Grenade and **H** uses a Med Kit. Grenades damage nearby bots in solo mode and nearby opponents in the same multiplayer room. Med Kits restore 45 shield, Shield Cells restore 35, Overclock boosts movement, Loot Magnet expands pickup range, and Heavy Pulse doubles weapon damage for a limited time. Item counts persist in this browser.


## v1.9.45
- Improved bot platform traversal by checking movement at anticipated jump height, fixing raised-platform side collision softlocks.
- Added stuck detection, jump recovery, and safe respawn-point recovery for bots.
- Added saved visual themes: Classic Neon, Cyberpunk, Synthwave, and Arctic.


## v1.9.45

Adds bot wall-jump behavior with a compact kick-off animation and spark effects, motion blur and frame-rate cap controls, and a separate third-person online player avatar with a visible weapon model.


## v1.9.45
- Added multi-pass bot body depenetration against rotated arena obstacles and tighter arena-boundary clamping.
- Improved cross-device WebGL defaults with adaptive antialiasing, conservative pixel-ratio limits, and lower-cost shadow settings on touch devices.
- Kept desktop rendering quality while reducing GPU pressure on mobile and lower-capability devices.


### v1.9.45
- Added a multicolor neon movement trail that emits while the player is moving quickly and fades cleanly behind them.
- Fixed bot target selection so bots pursue the player in normal matches instead of getting distracted by decorative/arena platforms. Platform traversal remains active in Parkour Run.
- Reworked bot obstacle steering to sample multiple headings, reject blocked routes, and favor clear paths that reduce distance to the current target.
- Improved close-range bot behavior with alternating strafe decisions and more responsive jump recovery when all sampled routes are blocked.


## v1.9.45
- Added My Home: create a personal plot, preview the home, purchase decorations and upgrades with coins, and unlock higher-end decor/home classes through career eliminations. Home data is saved locally in the browser.


## v1.9.45 Community Homes
- Publish and update your home to the online neighborhood.
- Browse and visit player-created homes, with visit counters.
- Rate other homes from 1 to 5 stars, once per browser profile; self-ratings are blocked.
- Community homes persist on the multiplayer server in `shared/homes.json`.
- Creating and publishing a home is available to guests. Home ownership is associated with a random browser key, not an account.


## v1.9.45
- Added customizable bot-free 3D home interiors with furniture unlocks, purchases, drag-to-rotate viewing, and community visitor interior previews.
- Interior layouts persist locally and are included in published community home data.


## v1.9.45
- Walkable first-person 3D home interiors and community visits. Use WASD or arrow keys to move, mouse look with pointer lock, and Space to hop. Interiors remain bot-free and combat-free.


## v1.9.45: Home Raids & Maintenance
- Players can spend 300 coins to raid a published home. A successful raid reduces integrity by 25%; each raider can target a given home once per 12 hours.
- Homeowners can spend 150 coins on maintenance to restore integrity and reset the upkeep clock.
- After 7 days without maintenance, automated bot attacks begin reducing home integrity. At zero integrity the home is marked destroyed and cannot be visited.
- A destroyed home can be rebuilt by its owner by publishing again; the rebuild starts fresh.
- Community integrity and raid cooldowns are stored by the hosted server. Local upkeep is tracked in browser storage.


## v1.9.45 Home security
- Installable security cameras, laser perimeter, guard turret, neon shield generator, and intrusion alarm.
- Defenses reduce bot-decay and player-raid damage; guard turrets can repel a raid.
- Installed systems publish with community homes and are shown in neighborhood listings.


## v1.9.45 Desktop keyboard input fix
- Fixed an undefined `coarsePointer` reference in the global keydown handler that threw a ReferenceError during desktop keyboard input.
- Desktop WASD, arrow keys, jump, and gameplay hotkeys now work without enabling Mobile Mode.
- Mouse pointer lock remains dedicated to mouse-look and firing.


## v1.9.45 Bot movement and chat reliability
- Bots now initiate tactical slides when blocked, gain a short movement burst, use a lowered collision height, and animate a crouched slide pose.
- Bots can wall-jump from nearby wall contact while grounded and stuck, not only while falling. Wall jumps include a cooldown and outward impulse to avoid repeated wall contact loops.
- Chat Enter handling now runs in capture phase, sends exactly once, clears the input, and closes chat. Escape closes chat reliably.
- Empty chat submissions close cleanly; disconnected submissions show a system message and close.
- Clear held movement keys when opening chat or losing window focus to prevent sticky movement.


## v1.9.45
- Added animated elimination sequence, coin and match-frag penalties, and death streak reset.
- First-play tutorial now pauses the match until the player starts or skips it.


## v1.9.53 movement and bot navigation fixes

- Bot AI now actively wall-jumps when a wall blocks its route to a higher target, with stronger repeated wall-kick impulses and improved recovery.
- Bots perform short tactical slides while closing distance or recovering from blocked movement.
- Elevated platforms now count as grounded surfaces for player movement, slide timing, and jump reset logic.
- Grounded slide cooldown reduced to 420 ms, allowing chained slides on raised platforms without waiting for a full second.


## v1.9.53 gameplay expansion
- Bot/player capsule separation to prevent bots clipping into the player.
- Separate health and shield pools; shield absorbs damage first, then health drains at an increased rate.
- Stamina drains while sliding and regenerates while not sprinting; sanity is tracked and slowly declines while exploring World Mode.
- Removed the Active Boost HUD.
- Removed the nonfunctional menu skin selector; skins are selected from Player Profile.
- Added an Armory shortcut to the pause menu.
- Added seed-based, chunk-streamed voxel-style World Mode with bots, multiplayer room support, chat/emotes/combat, wood/stone harvesting, block placement, and transfer of gathered materials to My Home (N).
- World controls: F mine, B place a wood block, N store materials in My Home.
- World seeds are shared by the multiplayer room; locally built blocks and material inventory persist per browser.


## v1.9.53 mobile slide control
- Added a dedicated hold-to-slide touch button beside Jump and Fire.
- The button holds the Shift input while pressed and reliably releases on pointer up, cancel, or lost capture.
- Clears held slide input when mobile mode is disabled or the match stops.


## v1.9.53 World Mode survival update
- World Mode hides the FPS gun and uses hold-left-click mining plus right-click block placement.
- Added seven seed-determined biomes: plains, dense forest, desert, snowfield, taiga, red canyon, and swampland.
- Added distinct tree varieties, cactus, foliage variants, sandstone, ice, red rock, crystals, and flowers.
- Added wood, stone, dirt, sand, and crystal resource counters and block selection (1-4).
- Mining hold repeats every 0.42 seconds; release left mouse to stop.


## v1.9.53 Survival crafting and friendly villagers
- Removed hostile bot spawns from World Mode and added peaceful NPCs named Friendly Bot.
- Friendly Bots wander, walk around obstacles, and mine nearby trees, rocks, and cave ores for shared local resources.
- Added seeded walk-in cave chambers with coal, iron, and copper ore veins.
- Added a survival crafting panel (C), crafting tables, stone axes, and stone pickaxes.
- Axes increase wood yields; pickaxes increase ore yields and speed up repeated mining.
- World Mode remains weapon-free; Friendly Bots do not attack or damage players.


## v1.9.53 fullscreen behavior
- Adds a fullscreen entry gate before interacting with the game.
- Requests fullscreen from the initial user click and again when a match starts.
- If the player exits fullscreen with Escape, the gate returns. Browsers require a fresh user gesture to re-enter fullscreen.


## v1.9.53 manual fullscreen
- Fullscreen is optional and only entered after the player clicks a fullscreen button.
- Removed the fullscreen gate and all automatic fullscreen requests on page load, match start, and minigame start.
- Exiting fullscreen returns to normal windowed play without blocking or interrupting gameplay.
- Fullscreen controls remain available in the menu and in-game HUD.


## v1.9.53
- Reworked elimination screen with a pure black background and a large flashing TRY AGAIN button. Respawn now waits for the player to click the button.


## v1.9.54 World Mode expedition and Battle Pass progression

- Added a saved World Expedition for each world seed: mine 25 blocks, discover 3 biomes, and craft a stone axe or pickaxe. Claim 750 coins and 500 player XP when all three objectives are complete.
- Added expedition progress and reward claiming to the Survival Crafting panel.
- Simplified the menu button label to **BATTLE PASS**.
- Battle Pass seasons now unlock in order. Complete all 10 tiers (5,000 Season XP) before the next season becomes selectable. Locked future seasons remain visible but cannot be selected.
- Updated the standalone HTML to match the hosted game code.


## Branding

The game is branded as **NEONARENA by GamerDAC** throughout the player-facing interface and project documentation.


## v1.9.56 Battle Pass button label
- Removed the season number and decorative symbol from the Battle Pass menu button. The button now reads exactly **BATTLE PASS**.
- Kept the actual season display, season selector, and season-unlock progression unchanged.


## v1.9.57 visual combat fixes

- Corrected the visible character rig orientation so the chest, visor, and carried weapon face the gameplay forward direction without changing player physics or network coordinates. Applies to remote players and bot/friendly character models.
- Reworked energy projectiles into brighter, larger cores with elongated glowing tracers so fired shots are visibly rendered in the arena and World Mode.
- Rebuilt the standalone HTML from the same updated gameplay module as the hosted project.


## v1.9.61 mobile, bot, and hosting polish
- Fixed mobile jump input by generating a fresh jump press on touch, capturing the pointer, and reliably releasing the held state.
- Added Easy, Normal, and Hard bot difficulty controls in Settings during offline Bot Skirmish matches only.
- Added a local sparring bot to an online lobby when no other human players are present; it leaves when another player joins and returns when the last visitor leaves. The sparring bot is local to the client and is not a server-synchronized player.
- Hid the manual server-address field on the hosted website, where the game automatically connects to its own origin. Kept manual server entry for standalone HTML.
- Replaced the Render-specific placeholder with a generic server-address hint.



## Device form-factor setup (v1.9.62)

- Android and iOS devices that have not chosen a form factor are asked whether they are using a phone or tablet.
- Choosing Phone applies a compact button layout. Choosing Tablet keeps the existing sizing.
- The selection is saved in that browser and can be changed by clearing the `neonArenaDeviceFormFactorV1` local-storage key.
- Windows, macOS, and Linux devices do not see the prompt and retain their existing layout.


## Player accounts (v1.9.63)

- The hosted web service supports username/password registration, login, and logout.
- Usernames are 3–16 characters and may contain letters, numbers, and underscores. Passwords must be 10–128 characters.
- Registration is limited to two accounts per source IP address. The application stores an HMAC hash of the IP for this check, not the raw address. VPNs, rotating IPv6 addresses, and shared networks can affect this limit.
- Passwords are stored as salted scrypt hashes. Login sessions use random opaque tokens in HttpOnly, SameSite=Lax cookies; only token hashes are stored in Postgres.
- Login attempts are throttled to 10 attempts per IP per 15-minute window.
- Account registration and session data require Postgres. `render.yaml` provisions a Render Postgres database and wires `DATABASE_URL` into the web service. It also generates `AUTH_IP_HASH_SECRET`.
- Render's Free Postgres databases expire after 30 days. Upgrade the database to a paid plan before expiry to retain accounts. Free databases have no backups. See Render's current free-tier limitations.
- Account login currently reserves a username and provides a persistent identity session. Existing XP, coins, tokens, and game profile progression remain stored locally in the browser; they are not yet synchronized between devices.
- A GamerDAC account is mandatory for all gameplay, including bot matches, home creation/management, and forum browsing/posting. Standalone `file://` mode displays the account requirement and blocks gameplay because it has no same-origin account server.


## v1.9.65 community, anti-abuse, and simplification

- Removed Command Mode and all private-room chat command handling. Chat messages are ordinary player messages again, and all rooms use normal progression rules.
- Added a persistent player-to-player community forum backed by Postgres. Browsing, opening, starting, replying to, and reporting discussions all require a signed-in GamerDAC account.
- Forum categories: General, Looking for Players, Bug Reports, Ideas & Feedback, and Showcase.
- Forum anti-spam limits: 5 new discussions per account per hour and 20 replies per account per hour.
- Added best-effort VPN, Tor, and proxy screening to account registration and login through the server-side Proxycheck API. Detection results are cached for seven days in Postgres. The service is fail-closed for registration if the reputation provider is unavailable.
- Add a free Proxycheck API key to the Render `PROXYCHECK_API_KEY` environment variable to increase the daily allowance. Without a key, Proxycheck documents a 100-query daily allowance; with a free registered key, it documents 1,000 queries/day. See https://proxycheck.io/api/.
- VPN/proxy detection is not perfect. Residential VPN endpoints, new exit IPs, carrier NAT, and false positives can occur. The IP registration cap and account/login throttles remain in place as separate protections.
- Forum and accounts require the configured Postgres database. The existing Render free database expires after 30 days; upgrade it before expiry to retain accounts and discussions.

- Account verification is required before any match can start, including bot matches. VPN screening protects account registration and login; it is a best-effort IP reputation check, not a guarantee that every VPN endpoint is identified.


## v1.9.65 account enforcement and lobby polish

- Require a signed-in GamerDAC account before any game mode starts, including bot matches and minigames.
- Require a signed-in GamerDAC account to create/manage a home. The server enforces authentication when a home is published and binds its owner to the account session.
- Require a signed-in GamerDAC account for every forum endpoint, including reading thread lists and individual discussions, not only posting.
- Sign-out stops an active match so the session requirement cannot be bypassed by logging out mid-game.
- Standalone `file://` mode clearly explains that hosted account verification is required and disables play/login controls.
- Redesigned **JOIN DEFAULT LOBBY** as a large, full-width green main action.


## v1.9.70 guest access and free hosting

- Removed the GamerDAC account registration, login, logout, and mandatory account checks. All game modes, including bot matches, are available immediately.
- Removed PostgreSQL from the runtime dependencies and removed the database resource and database environment variables from `render.yaml`.
- Kept homes available without accounts by using a random per-browser owner key.
- Kept the community forum available without accounts by using player callsigns. Forum content is held in memory and is not durable across server restarts.
- Added room-authoritative duplicate callsign handling. When multiple players in a room choose the same callsign, all are assigned numbered names, such as `EPICGAMER1`, `EPICGAMER2`, and so on.
- Render free hosting still has its own service limits and may spin down when idle. This version does not require a paid Postgres database.


## v1.9.68 inventory and chat controls

- Chat button is paired next to the inventory button on desktop and beside the mobile bag control.
- Reworked the inventory into a Minecraft-inspired, pixel-beveled 9-column item grid with 27 storage cells, weapon slots, and a quick bar.


## Coin command removal

- The temporary client-side coin-testing helper from v1.9.69 was removed in v1.9.70. Do not add client-side coin-granting commands to future public builds. A future coin-admin feature should be authenticated and enforced by the server.


## v1.9.70
- Added hold-to-grip wall traversal with right-click desktop input and a dedicated mobile GRIP button.
- Added grip slip after sustained attachment, plus jump-launch momentum and XP rewards.
- Removed the temporary client-side givecoins developer command.
- Hid the ONLINE FREE-FOR-ALL mode label during active rounds.
- Increased base movement and slide speed for a faster arena feel.


## v1.9.71 online animation and bot facing fix

- Added replicated slide state for online matches so remote player avatars crouch, lean, and animate their limbs while sliding.
- Added lightweight running limb animation for remote players based on network position updates.
- Fixed combat bots facing away from the player by correcting their visible-rig yaw to account for the model forward-axis offset.
- Preserved the temporary coin-command removal; no client-side coin-granting commands were reintroduced.
