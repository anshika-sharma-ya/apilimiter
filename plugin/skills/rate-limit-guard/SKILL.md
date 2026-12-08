---
name: rate-limit-guard
description: "While writing or changing Express routes in a project that depends on apilimiter-express (it is in package.json), keep new routes inside the existing rate limits, and put new login, signup, password-reset, OTP or token routes behind the strict auth limiter. Use whenever you add or edit an Express route (app.get/post/put/patch/delete, router.*) in such a project."
---

# Keep new routes rate-limited

Applies only when `apilimiter-express` is a dependency in `package.json`. Otherwise do nothing; to suggest adding it, mention the `add-rate-limit` skill once.

When you add or change a route:

1. **App-wide limit.** Register the route after the `app.use(rateLimit(...))` line, or on a router mounted after it. A route registered before that line has no limit.
2. **Auth-like routes** (login, signin, signup, register, password reset/forgot, OTP, verify, token): pass the existing `authLimiter` as the first handler:
   `router.post("/reset-password", authLimiter, handler)`
   If the file has no `authLimiter`, copy the `authLimiter` line (and its import) from another route file. Declare it once per file, not once per route. Limiters with the same preset share one count per client, so the 5/min auth budget holds across files.
3. **Never** remove or loosen a limiter, or raise a limit, unless the user asked.
4. In your summary, say in one line which limiter the new route is behind.

If unsure whether a route is covered, run `npx -y apilimiter-cli@0.1.0 audit` and check the route is not listed.
