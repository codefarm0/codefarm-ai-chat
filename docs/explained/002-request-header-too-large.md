# 002: The home page fails with "Request header is too large"

*Why cookies from other apps on your machine can break this one, and why the error comes from Spring Boot and not from Vite.*

**Area:** local setup · **Milestone:** 11 · **Date:** 2026-12-29 · Related: [ADR 020](../adr/020-replace-the-mock-feature-by-feature.md)

---

## The question

> When trying to hit the home page I'm getting an error: `java.lang.IllegalArgumentException: Request header is too large`, from `Http11InputBuffer` in Tomcat.

## Short answer

A browser sends the cookies for `localhost` to every port on it. Cookies set by Grafana, other dev servers and other projects on `localhost` all go to Codefarm AI as well. The Vite dev server passes them on to Spring Boot, and Tomcat refuses any request whose headers come to more than 8 KB. The app itself sets one small cookie, `CODEFARM_SESSION`.

---

## What happens

```mermaid
flowchart LR
    B[Browser<br/>cookies for localhost<br/>from every app] -->|all of them| V[Vite :5173<br/>accepts up to 16 KB]
    V -->|/api, same headers| T[Tomcat :8090<br/>accepted 8 KB]
    T -->|over 8 KB| E[400<br/>Request header is too large]

    classDef ours fill:#DCFCE7,stroke:#16A34A,color:#14532D
    classDef outside fill:#FEF3C7,stroke:#D97706,color:#78350F
    classDef fail fill:#FEE2E2,stroke:#DC2626,color:#7F1D1D
    class V,T ours
    class B outside
    class E fail
```

Cookies are scoped to a host, not to a host and port. That's in the cookie standard (RFC 6265), so it isn't a browser bug. Our session cookie has its own name for the same reason: a plain `SESSION` would clash with another Spring app on `localhost`.

## What we measured

Requests with a cookie of a given size, without a browser:

| Header size | Through Vite to Tomcat, 8 KB limit | With the 16 KB limit |
|---:|---:|---:|
| 6 KB | 200 | 200 |
| 9 KB | 400 | 200 |
| 12 KB | not measured | 200 |
| 15 KB | not measured | 200 |
| 17 KB | not measured | 400 |

A request without cookies always worked, so the server and the database were fine. Only the size of what the browser sent mattered.

## Ways to handle it

| Option | What it does | Cost |
|---|---|---|
| 1. Clear the cookies for `localhost` | Removes what other apps left behind | Signs you out of those apps. It comes back as they set cookies again |
| 2. Raise Tomcat's limit | `server.max-http-request-header-size` | Slightly more memory per connection. Only useful up to what Vite accepts |
| 3. Use `127.0.0.1:5173` instead of `localhost:5173` | A different host, with its own cookies | Easy to forget. Links and bookmarks point at `localhost` |
| 4. Have Vite drop other apps' cookies | The proxy forwards only `CODEFARM_SESSION` | More dev configuration, and a difference from production |

## What we did

Option 2. `server.max-http-request-header-size` is now 16 KB, the same as Node's default, so whatever the Vite proxy accepts, Spring Boot accepts too. Past 16 KB, Vite refuses the request itself with `431 Request Header Fields Too Large`. Then option 1 or 3 is the fix.

---

## How to see it yourself

1. With the backend running, `curl -H "Cookie: x=$(python3 -c "print('a'*9000)")" localhost:8090/api/v1/health` gives 200, and gave 400 before the change.
2. In the browser's developer tools, open **Application → Cookies → http://localhost:5173** and look at how many there are, and from which apps.

## Talking points

- "Cookies don't care about ports. Every app you run on localhost shares one cookie jar."
- "The error was in the backend, but the cause was the browser. A request without cookies worked, which showed that right away."
- "The two limits in a chain should match. Otherwise the inner one fails with a less helpful error than the outer one would have."

## Concepts

- **Cookie scope:** a cookie belongs to a domain and a path, not a port (RFC 6265).
- **Header size limits:** servers cap headers to protect memory. Tomcat's default is 8 KB, Node's 16 KB, and nginx's large buffers are 8 KB each.
- **431 Request Header Fields Too Large:** the status for this, from RFC 6585. Tomcat answers 400.
- **Reverse proxy:** forwards the browser's headers, so its limits and the backend's both apply.
