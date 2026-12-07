## v1.9.125 Crafted visual refresh
- Reworked the menu, hub, panels, forms, tabs, shop surfaces, dialogs, arena studio, and in-match HUD with a consistent visual system.
- Shifted from default neon glow and generic sci-fi styling toward a more art-directed indie arena look: graphite surfaces, warm neutral type, sea-glass cyan, and restrained coral accents.
- Added `public/crafted.css` as an isolated theme layer for the hosted build and embedded the same theme into `public/standalone.html` for offline consistency.
- No gameplay or account logic was intentionally changed. The v1.9.124 Auto Fire behavior remains included.

## v1.9.124 Auto Fire behavior update
- Changed the Auto Fire perk so owning it automatically fires during active matches at the selected weapon's normal cooldown. Players no longer need to hold the fire button.
- Auto Fire pauses with the match and remains disabled in World Mode.
- Updated the shop descriptions and unlock messaging to explain the new behavior.

## v1.9.123 GamerDAC Admin Console and moderation controls

Adds a separate server-authorized moderation dashboard at `/admin.html`. The console uses the same Supabase sign-in session as the game and checks the administrator allowlist on every request. Configure `NEONARENA_ADMIN_EMAILS` with the exact administrator email or `NEONARENA_ADMIN_USER_IDS` with an administrator Supabase Auth UUID. These settings are server environment variables only; never put them in browser code or a public repository.

The dashboard includes online-player overview, player directory, immediate game-connection disconnect, active game-session revocation, temporary or permanent account suspension, unsuspension, 30-minute security containment, recent suspensions, and security-event history. Moderation writes are recorded in `security_events` where available. The existing `NEONARENA_SHOP_TEST_MODE=true` setting is still required separately for the in-game test-wallet tools.

To use it: deploy the server, sign into NEONARENA in the same browser, then open `https://YOUR-GAME-DOMAIN/admin.html`. The page reads the existing local sign-in session and does not ask for credentials a second time.

**Moderation behavior:** Disconnect and session revocation close the player's current WebSocket and clear the server's active play-session record. Suspension also writes a `player_bans` row, so the server rejects subsequent game connections until the ban expires or an administrator removes it. Security containment applies a 30-minute suspension and disconnects the active connection. These controls affect NEONARENA access only; they do not alter or damage a player's device. For the audit feed, the existing `security_events` table from `supabase/schema.sql` is used.

## v1.9.121 Bot-match ads and combat perks
- Completely removed the timed ARENA BREAK advertisement from the middle of bot matches, including its scheduler and modal.
- Added Auto Fire as a one-time unlock for 200 premium tokens, with a $0.99 option shown as unavailable until real-money checkout is connected. Automatically fires during active matches at the weapon's normal cooldown, without holding the fire button.
- Added Aim Assist to the shop at a planned $7.99 price, marked unavailable until real-money checkout is connected. No charge or unlock is simulated.

# NEONARENA by GamerDAC v1.9.125

[![🟢 CLICK HERE TO PLAY](https://img.shields.io/badge/CLICK%20HERE%20TO%20PLAY-00D957?style=for-the-badge&logo=gamepad&logoColor=white)](https://freefpsgame.onrender.com)
## v1.9.120 music HUD removal
- Removed the on-screen NOW PLAYING music status panel from the hosted game and standalone browser build.
- Music playback, playlist controls, and music settings remain available; only the HUD display is hidden.

## v1.9.119 Proximity voice chat
- Added optional WebRTC voice chat to online rooms with microphone permission requested only after the player presses the voice button.
- Voice is opt-in for each player. Players must enable their microphones to join voice chat.
- Incoming voice volume fades with player distance and becomes silent beyond 24 in-game units.
- Added same-room server signaling, ICE candidate buffering, disconnect cleanup, and hosted plus standalone browser support.
- Requires HTTPS, a supported browser, microphone permission, and network paths that permit WebRTC. Some restrictive networks may prevent peer-to-peer voice connections.

## v1.9.118 Arena Break notification fix
- Reworked the timed ARENA BREAK shop dialog layout with stronger style scoping to prevent global button and layout rules from breaking it.
- Improved mobile sizing, safe-area spacing, short-screen scrolling, button wrapping, contrast, and keyboard focus visibility.
- Preserved the existing five-minute bot-match promotion schedule and No Shop Ads behavior.


## v1.9.117 chat notifications
- Added a pop-up notification whenever another player sends a multiplayer chat message.
- Notifications show the sender and message, appear briefly at the top of the screen, and work in the hosted and standalone browser builds.
- Your own messages do not trigger notifications.

## v1.9.116 sanity system update
- World Mode now has a four-minute day/night cycle, with night beginning after 165 seconds and lasting 75 seconds.
- Sanity drains slowly while exploring, drains faster at night, and drains faster still in DENSE FOREST, TAIGA, and SWAMPLAND biomes.
- World Mode announces nightfall and sunrise.
- In regular FPS modes, sanity starts draining when health falls to 35% or lower, with faster loss at critical health. Above 35% health, sanity gradually recovers.


## v1.9.115 Potato Mode collision and controls fix
- Added a dedicated maze-grid collision check for Potato Mode, independent of the regular arena obstacle collision system.
- Player and bot movement now checks the actual wall tiles with a circle-versus-wall collision test, preventing wall clipping and corner slipping.
- Disabled slide boosts, grip climbing, and temporary speed multipliers in Potato Mode so movement stays predictable and easier to control.
- Applied the same fixes to the standalone browser build.
- Xsolla setup is postponed; no payment processing or real-money purchases were added in this release.

## v1.9.115 Potato Mode performance overhaul
- Rebuilt Potato Mode to use a dedicated low-power renderer instead of initializing the full detailed arena.
- Uses half-resolution rendering, a 30 FPS cap, no shadows, no post-processing/tone mapping, and flat unlit materials.
- Replaced individually rendered maze walls with one instanced wall mesh to reduce draw calls.
- Reduced the Potato Mode bot count from five to three and skipped unnecessary arena props and loot setup.
- Added the same low-power Potato Mode path to the standalone browser build.
- Other modes keep their existing graphics settings and rendering path.

## v1.9.113 Item Path
- Added a repeatable reward track to the shop: first reward free, second step priced at $1.99, followed by four free rewards.
- Completing the six-step track starts a new cycle. Cycle and step progress are saved in the player profile.
- Important: real-money checkout is not connected. The $1.99 step is visibly marked as unavailable to regular players until checkout is integrated. Admin test accounts can simulate that unlock without a real charge.

## v1.9.112 pre-match shop spotlight
- Added a shop promotion before **JOIN DEFAULT LOBBY** and **PLAY VS BOTS**.
- Players can visit the shop first or continue directly into the selected game mode.
- The promotion is skipped for players who own **No Shop Ads**.
- Added the same pre-match flow to the standalone browser build.

## v1.9.111 active game session cleanup
- Closing or refreshing the game now sends a best-effort request to release the account's active play-session lock.
- Reduced stale-session expiry from 90 seconds to 45 seconds as a fallback if the browser closes unexpectedly or the release request cannot complete.
- Keeps single-active-session protection while making abandoned sessions clear much faster.

## v1.9.110 Menu layout
- Moved **PLAY VS BOTS** directly below **JOIN DEFAULT LOBBY** on the main menu.
- Applied the same button order to the standalone browser build.

## v1.9.109 Roblox-inspired World Mode visuals
- Refreshed World Mode with brighter, more playful biome colors and colorful block-built village houses.
- Added simple geometric roofs, doors, glowing blue windows, front steps, paths, and fence posts for a friendly social-sandbox atmosphere.
- Village landmarks are generated consistently from the world seed, while the starting area stays clear.
- World Mode remains PC-only. Potato Mode was retired in v1.9.126.


## v1.9.108 Potato Mode + PC-only World Mode
- World Mode is hidden and blocked on phones and tablets. It remains available on desktop/PC-class devices.
- Added Potato Mode for all devices: a lightweight, classic maze-style FPS with simple geometry, low-resolution rendering, and bot combat.
- Added touch-device support through the existing mobile controls; desktop players use keyboard and mouse.


## v1.9.107 desktop textbox spacebar fix
- Keyboard gameplay handlers now ignore key events originating in inputs, textareas, selects, and editable text regions.
- Space inserts spaces normally in main-menu text fields on desktop.
- Space is prevented for jumping only while an active match is running.


## v1.9.103 automatic mobile mode and fullscreen behavior
- Automatically detects supported phone and tablet devices and applies the matching layout without asking the player to choose.
- Automatically enables touch controls on detected mobile devices.
- On Android browsers, requests fullscreen on the first user interaction, respecting browser gesture requirements.
- On iOS Safari, enables mobile controls and an immersive layout; standard webpages cannot programmatically enter fullscreen, so Add to Home Screen is recommended for a standalone app-like experience.

## v1.9.102 crosshair shop redesign
- Rebuilt crosshair shop entries as consistent neon cards with visible reticle previews, separated name/description/price, and styled action buttons.
- Added responsive desktop, tablet, and mobile layouts.

## v1.9.98 non-blocking game startup repair

- Removed the top-level wait for account restoration so a slow or unavailable authentication request cannot prevent the game module from attaching menu and gameplay click handlers.
- Account restoration continues in the background. If it fails, the game reports the issue in the browser console and continues in guest mode.
- Preserved the existing Friends system and Shift+Tab shortcut.

# NEONARENA by GamerDAC v1.9.103

## v1.9.87 buyable crosshair cosmetics

- Added six equipable crosshair styles: Classic Neon (free), Micro Dot, Orbit Ring, Volt X, Tactical T, and Precision Plus.
- Each premium crosshair is listed at $0.50 USD and is cosmetic-only; crosshair choice does not change weapon accuracy or damage.
- Crosshair ownership and equipped selection are saved in the local player profile and restored on load.
- In the current test storefront, only the shop test administrator can simulate a $0.50 purchase. Other players see Xsolla Coming Soon because real-money checkout is not connected. No real charge is processed.
- The current-season pass unlocks eligible crosshair cosmetics while active.

## v1.9.86 storefront CSS repair

- Fixed misplaced storefront CSS that was appearing as visible text instead of styling the page.

## v1.9.85 bot hit feedback

- Added bot-hit confirmation with target name, damage, green crosshair flash, and reduced camera shake.

## v1.9.84 guest offline play, online sign-in, and weapon model pass

- Guest players can launch bot matches, offline minigames, and offline World Mode without an account. Signed-in players can connect World Mode to the shared server. Offline progress remains on that browser/device unless the player signs in.
- Authentication is requested only when a player chooses an online room or default online lobby. The sign-in panel can be cancelled to return to the menu.
- Signed-in players no longer see or edit the separate menu callsign field. Their registered account username is used as their callsign; guests retain the editable callsign field.
- Rebuilt first-person and third-person rifles with bevelled receiver silhouettes, tapered handguards, machined barrel and muzzle details, shaped stock and grip, optics, rails, fasteners, and energy-cell accents instead of a stack of plain rectangles.
- Kept the existing tactical avatar rig and shop/admin testing tools. Admin eligibility is checked dynamically after a user signs in.
- No Xsolla checkout or real-money charging is enabled. Online multiplayer still requires an authenticated account.

## v1.9.80 Shop refresh

- Removed the Bot Difficulty setting and its Easy/Normal/Hard selector. Bot matches now use one consistent default AI tuning.
- Renamed the player-facing Armory label to Shop across the main menu, match HUD, and help text.
- Added a main-menu Shop promo strip highlighting the $29.99 current-season pass, coin bundles, and premium tokens.
- Added three shop highlight tiles for bundle value, season-pass benefits, and earning coins through gameplay.
- Replaced misleading "limited-time" promotional wording with a factual featured-shop label. No fake countdowns or scarcity claims are used.
- Existing test-mode checkout and admin test controls remain unchanged. Xsolla is not connected and no real payments are processed.


## v1.9.79 timed shop promotions and Season Pass price

- The NEON Season Pass preview price is now $29.99.
- Players without the No Shop Ads entitlement see an in-game shop promotion after every 10 minutes of active solo bot-match play.
- The promotion pauses the bot match until the player chooses Visit the Shop or Close Ad & Continue. Escape cannot dismiss the promotion.
- Online room matches do not show these timed promotions. Matches also do not accumulate the timer while paused or while the player owns No Shop Ads.
- These are in-game shop promotions, not third-party ad-network advertisements. No external ad SDK or payment processing is added.


NEONARENA is a browser-based 3D first-person arena game with bot matches, room-code multiplayer, Arena Studio, player progression, weapons, player homes, and a Friends system with private messaging.

## Earlier main-menu shop access

Adds a prominent **OPEN SHOP** button to the main menu. The existing Shop overlay can now be opened before starting a match, and the admin test-wallet controls appear inside it only when `NEONARENA_SHOP_TEST_MODE=true` and the signed-in account matches `NEONARENA_ADMIN_EMAILS` or `NEONARENA_ADMIN_USER_IDS`. This remains a test interface for the existing Shop, not the planned Xsolla store.

## v1.9.74 private admin shop-test update

This build adds a private, server-verified shop test panel for the allowlisted administrator account. It can grant test coins/tokens or reset the test wallet so the existing Shop can be exercised without a payment provider. It does not connect Xsolla or charge real money.

### Enable the private admin tools

In Render → your NEONARENA web service → Environment, add:

| Variable | Value |
|---|---|
| `NEONARENA_SHOP_TEST_MODE` | `true` |
| `NEONARENA_ADMIN_EMAILS` | The exact email used to sign in to NEONARENA |

You can alternatively set `NEONARENA_ADMIN_USER_IDS` to a comma-separated list of Supabase Auth user UUIDs. The admin panel is hidden unless test mode is enabled and the signed-in account matches an allowlist entry. The server independently checks the session and allowlist on every admin request. Do not add these settings to a public repository.

The admin panel appears inside the in-game Shop and offers +25K, +100K, +1M coins, +100, +1K tokens, and a reset button. Test wallet changes are written to the signed-in account in Supabase and recorded in `security_events` where logging is available.

**Important:** Keep this test mode enabled only on your private testing deployment. Turn it off or remove the admin allowlist before opening the game to the public. The test tools are not a real checkout flow and do not implement the planned Xsolla store, mystery crates, or premium upgrades.

## v1.9.73 account and cloud-save update

This version uses **Supabase Auth and Supabase Database**. Render hosts the Node.js game server only. There is no Render PostgreSQL dependency.

- Every player must sign in or create an account before entering any game mode.
- Registration uses email and password. If email confirmation is enabled in Supabase, players must confirm their email before signing in.
- Player profile, coins, XP, tokens, weapon unlocks, consumables, quick slots, and career profile are synchronized to Supabase.
- The server verifies Supabase access tokens before issuing one-time multiplayer connection tickets.
- The server checks account bans before starting gameplay and before accepting multiplayer connections.
- Monthly playtime is tracked by the server for active game sessions. Players receive a warning at 450 hours and are blocked at 500 hours per UTC calendar month.
- The multiplayer relay keeps its existing room limits and movement/fire rate checks. Direct client-submitted hit/tag events are rejected; damage from player shots is checked by the server.
- The old insecure client-side `givecoins` test command is not included.

**Important security scope:** cloud saves in this version persist the existing game progression, but the game still calculates many rewards in browser code. A modified client could attempt to submit altered coin/XP values. Fully server-authoritative rewards, combat validation, VPN/proxy reputation checks, persistent forum/home migration, and password-reset UI are not part of this first Supabase integration build and should be treated as follow-up work. VPN detection cannot reliably identify every VPN endpoint.

## Supabase setup

1. Create a Supabase project.
2. Run the provided `schema.sql` once in **Supabase → SQL Editor → New query**. The schema creates `player_profiles`, `player_saves`, `monthly_playtime`, `player_bans`, and `security_events`, enables RLS, and creates the new-user profile/save trigger.
3. In **Authentication → URL Configuration**, set the Site URL to `https://freefpsgame.onrender.com` and add `https://freefpsgame.onrender.com/**` to Redirect URLs.
4. Enable the Email provider under **Authentication → Sign In / Providers**.
5. In the Render web service, set these Environment variables:

| Variable | Value |
|---|---|
| `SUPABASE_URL` | Your Supabase Project URL |
| `SUPABASE_PUBLISHABLE_KEY` | Your `sb_publishable_...` key |
| `SUPABASE_SECRET_KEY` | Your server-only `sb_secret_...` key |

Never place `SUPABASE_SECRET_KEY` in browser code, a public repository, or a downloadable client. Do not use the old `service_role` key in frontend code.

## Deploy on Render

1. Upload/push this project to the repository connected to your Render web service.
2. Confirm the three Supabase variables are saved in Render Environment.
3. Deploy the latest commit. The start command is `npm start`.
4. Open `https://freefpsgame.onrender.com/health`. A successful response includes `"supabaseConfigured":true`.
5. Open the game, create a test account, confirm the email if requested, and sign in.

The included `render.yaml` provisions only a Node web service. It does not create a Render database. Environment variables marked `sync: false` must be entered in the Render dashboard.

## Local development

- Node.js 18 or newer.
- Run `npm install`, then `npm start`.
- Set the three Supabase environment variables in your local environment before starting the server.
- Open `http://localhost:3000`. Add that URL to Supabase Redirect URLs if you need to test email confirmation locally.

## Project files

- `server.js`: HTTP API, Supabase authentication/database integration, one-time WebSocket tickets, multiplayer relay, playtime enforcement.
- `supabase/schema.sql`: database schema used by this integration.
- `public/index.html`: game interface and account dialog.
- `public/game.js`: gameplay and cloud-save integration.
- `public/auth.js`: account session, registration/login, token refresh, cloud save, and playtime heartbeat.
- `public/styles.css`: game styling.
- `package.json`: Node dependencies and start command.
- `render.yaml`: Render web service blueprint.

## Known limitations in this first integration

- Solo and multiplayer playtime are tracked while the game reports an active session to the server. A modified browser can tamper with client-side heartbeat behavior; fully tamper-resistant timing requires moving more gameplay/session authority server-side.
- Coins and XP are cloud-saved but reward calculation is not yet fully server-authoritative.
- Homes and forum content remain on the existing server-side file/in-memory storage and are not yet migrated to Supabase.
- The old standalone `file://` HTML build is intentionally omitted. Account-required gameplay must use the hosted game so the server can verify identity and track sessions.
- VPN/proxy detection and advanced anti-cheat enforcement are planned follow-ups, not claims of this build.

## Previous security requirement

Do not reintroduce any client-side `givecoins` command or other public coin-granting test helper. Administrative rewards must be authenticated and enforced by the server.


### v1.9.74
- Added private, server-allowlisted admin shop test tools for granting/resetting test currency.
- Added a server-side audit event for admin test wallet changes.

### v1.9.73
- Removed the floating account/sign-out badge from the top corner.
- Moved the signed-in account label and SIGN OUT button into the normal page flow at the bottom of the main menu.


## v1.9.93
- Improved the Battle Pass menu button sizing and visual hierarchy.
- Redesigned crosshair shop cards with clearer previews, spacing, labels, and purchase/equip buttons.


## v1.9.93 Friends system
- Replaced the Community Forum menu with a Steam-style Friends panel (Shift+Tab).
- Added player search, friend requests, online presence for connected accounts, and private one-to-one messages.
- Run the updated `supabase/schema.sql` in Supabase SQL Editor to create the friends and messages tables.
- Friends features require signed-in accounts and the existing Render Supabase environment variables.


## v1.9.93 UI reliability patch
- Fixed keyboard shortcut overlap so Shift+Tab opens Friends without also toggling the player roster. Plain Tab continues to toggle the roster.
- Added explicit button types to menu, shop, and Friends controls to prevent accidental form submission behavior.


Version 1.9.98: removed the Friends menu button, Friends overlay, and Shift+Tab Friends shortcut from the client interface.


## v1.9.98 Friends
- Restored a click-opened Friends panel (no Shift+Tab shortcut).
- Added username search, friend requests, accepted-friend list, and private one-to-one messaging.
- Uses the existing authenticated `/api/friends` endpoints and Supabase `player_friendships` / `player_messages` tables.


## v1.9.98
- Improved button label wrapping and sizing throughout menus and overlays to prevent clipped text.


## v1.9.100 promotional copy spacing
- Fixed shop highlight cards so the heading, bold tagline, and description always render as separate readable lines.
- Added explicit responsive typography, wrapping, and spacing for desktop and mobile layouts.


## v1.9.100
- Improved button label sizing and wrapping to prevent clipped text in flex layouts.
- Added account-based daily login streaks with server-verified daily claims and coin rewards.
- Daily streak rewards: 100, 150, 200, 250, 300, 400, then 500 coins, repeating weekly.
- Requires running the appended `player_daily_streaks` SQL section in Supabase.


## v1.9.101
- Friend search now starts at two username characters, includes a visible Search button, and supports Enter to submit.
- Added clearer search guidance and result feedback to make sending friend requests easier.


## v1.9.107 update
- Removed the Custom Crosshairs and Weapon Finishes sections from the shop interface.
- Added a platform download center with standalone HTML downloads for desktop/offline browser use and install guidance for Android and iOS.
- Native Windows/macOS/Android/iOS installers are not included in this web release.
## v1.9.126 Potato Mode retirement and portfolio link
- Removed Potato Mode from the regular and standalone game builds, including its mode-specific arena, collision, renderer, and movement code.
- Added GamerDAC Portfolio links to the main menu and in-game pause menu.
