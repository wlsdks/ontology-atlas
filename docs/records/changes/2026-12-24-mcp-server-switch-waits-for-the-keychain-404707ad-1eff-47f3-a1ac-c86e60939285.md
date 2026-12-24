---
id: 404707ad-1eff-47f3-a1ac-c86e60939285
date: 2026-12-24
category: Fixed
---
An MCP server that needs a token from your keychain can be switched on only once the keychain has answered, so it no longer starts without its token. While the keychain is being read, its row says so instead of saying that the token is missing, and tells you when the keychain does not answer. A server that is on can always be switched off, even when its token is gone.
