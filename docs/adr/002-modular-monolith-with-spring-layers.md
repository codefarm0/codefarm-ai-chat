# ADR 002: A modular monolith, with standard Spring layers inside each feature

**Status:** accepted · 2026-12-15

## Context

The backend will grow to about a dozen features. The structure should look familiar to any Spring developer, and still stop features from tangling together.

## Options

1. Top-level `controller`, `service` and `repository` packages for the whole app. Familiar, but every feature is spread over three places and anything can call anything.
2. Microservices. Strong boundaries, with network calls and several deployments for one user on one machine.
3. One package per feature, with `controller`, `service`, `repository`, `entity` and `dto` inside it.

## Decision

Option 3. Request flow is the usual one: controller → service → repository. A feature is also a module: other features may use only the types in its top package, and everything in its sub-packages is private.

Tests enforce this, not convention:

| Rule | Checked by |
|---|---|
| Modules use only each other's top package, with no cycles | Spring Modulith `verify()` |
| Controllers don't touch repositories or entities | ArchUnit |
| Services and repositories don't know about HTTP | ArchUnit |

The tests were themselves checked by breaking each module and controller rule on purpose.

## Consequences

- Spring Modulith is a test dependency only. Nothing of it runs in production.
- Classes in a sub-package are sometimes `public` so that the next layer can use them. The module test stops other features from doing so.
- Splitting a feature out later is possible, because its public interface is already known.

## Revisit if

One part has to scale or be deployed separately.
