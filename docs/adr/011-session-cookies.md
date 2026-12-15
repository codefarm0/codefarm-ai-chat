# ADR 011: Local accounts with a session cookie, not tokens

**Status:** accepted · 2026-12-15

## Context

The app runs on one machine, but has accounts, and every row belongs to a user. The browser is the only client, on the same origin as the API.

## Options

| | Session cookie | JWT in the browser |
|---|---|---|
| Sign out | Ends at once | The token works until it expires |
| Readable by a script | No (`HttpOnly`) | Yes, in local storage |
| `EventSource` | Sends it by itself | Can't set a header |
| Needs | A session store, CSRF protection | Key management, refresh logic |

## Decision

Spring Security with **Spring Session JDBC**. Sessions are rows in Postgres, so a restart signs nobody out.

- The cookie is `HttpOnly` and `SameSite=Lax`. It is called `CODEFARM_SESSION`, because all ports on `localhost` share their cookies.
- "Keep me signed in" lasts 30 days without use. Otherwise the cookie goes with the browser, and the session after 12 hours.
- Each sign-in starts a new session, so an id planted beforehand is worthless.
- Writes need a CSRF token: Spring puts it in a readable cookie, and the web app returns it as a header. If the cookie was missing, the refusal sets it and the web app tries once more.
- Passwords are hashed with **Argon2id**. BCrypt reads only the first 72 bytes, which long passphrases can exceed.
- A wrong password and an unknown email give the same answer, and take about as long.

## Consequences

- Controllers get the user from `CurrentUser` and pass the id on. Services never look at the session.
- Anyone can still see that an email is registered by trying to register it. Hiding that needs email confirmation, which a local app doesn't have.
- There is no limit on sign-in attempts. The API listens on this machine only.

## Revisit if

The API is reachable from other machines. Then add HTTPS, rate limits and email confirmation first.
