# Deploy Walkup on Vercel and Upstash

1. Create an Upstash Redis database and copy `KV_REST_API_URL` and `KV_REST_API_TOKEN`.
2. Generate two random 32-byte hex secrets locally (`openssl rand -hex 32`) for `WALKUP_SIGNING_KEY` and `VISITOR_SALT`.
3. Create a Vercel project with Node.js 22 or newer, build command `npm run build`, and output directory `dist`. `vercel.json` keeps the server in Mumbai (`bom1`), so put the database there too.
4. Add every required setting from `.env.example` in Vercel Project Settings for Production (leave `TRUST_PROXY` unset).
5. Deploy and wait for the build and function check to finish.
6. Check `GET /api/health` returns `{"ok":true}` and `GET /a/ex_chai001` opens the built-in example.
7. Create one short test app on `/`, open its `/a/<id>` link, and reload it to confirm Upstash storage and streaming work.
8. Check Vercel function logs to confirm cost lines appear and no missing-setting warnings appear.
9. To pause new spending immediately, set `CAP_GLOBAL_DAILY_INR` to `0` and redeploy; built-in examples still open.
10. To roll back, open Vercel Deployments and click Promote to Production on the previous working deploy (or unassign the domain to return to local hosting).
