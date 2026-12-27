# Deploying

Needs a Cloudflare login with access to the domain. It fits the free plan.

```sh
cd app
npm ci
npm run build
npx wrangler deploy
npx wrangler secret put APP_KEY       # 64 hex characters: openssl rand -hex 32
npx wrangler secret put SIGNUP_CODE   # families need this to register
npx wrangler secret put ADMIN_CODE    # claims the administrator role
```

Keep a copy of `APP_KEY` in a password manager. Without it the encrypted data cannot be recovered.

Until the three secrets are set, the API answers with an error and no data is stored.

Then check:

1. `https://<domain>/api/health` answers `{"ok":true,...}`.
2. Sign up, turn on two-step sign-in, open **Admin panel** and enter `ADMIN_CODE`.
3. Add an invented child, pair a second browser as their phone, press SOS, answer it, close it, then erase the child.
