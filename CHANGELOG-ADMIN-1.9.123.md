# NEONARENA v1.9.123 / GamerDAC Admin Console

## Added
- Standalone `/admin.html` moderation dashboard.
- Server-side administrator allowlist validation for every admin endpoint.
- Live online-player list and player-account directory.
- Immediate player WebSocket disconnect.
- Active game-session revocation.
- Temporary and permanent account suspensions.
- Unsuspend action.
- 30-minute security containment action.
- Recent ban list and security-event audit feed.
- Admin action audit records in the existing `security_events` table.

## Security notes
- Admin access is configured with `NEONARENA_ADMIN_EMAILS` and/or `NEONARENA_ADMIN_USER_IDS` in the server environment.
- The existing in-game shop test tools still separately require `NEONARENA_SHOP_TEST_MODE=true`.
- No client-side admin secret is introduced. The server validates the Supabase bearer token and allowlist for each operation.
- Moderation affects NEONARENA game access only. It does not crash, freeze, or otherwise interfere with a player's device.
