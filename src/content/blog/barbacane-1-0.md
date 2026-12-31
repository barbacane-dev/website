---
title: "Barbacane 1.0: your spec is your gateway"
description: "Barbacane 1.0 is out: a spec-driven API gateway in Rust that compiles your OpenAPI or AsyncAPI spec into a signed artifact and enforces it. What is in 1.0, how it was tested, how it is licensed, and how to try it."
publishDate: 2027-01-12
author: "Nicolas Dreno"
tags: ["barbacane", "api-gateway", "openapi", "asyncapi", "rust", "webassembly", "release"]
draft: true
---

Barbacane 1.0 is out. It is an API gateway that takes the OpenAPI or AsyncAPI spec you already write and enforces it: routing, request validation, authentication, rate limiting, a web application firewall and observability, all declared in the spec. There is no second configuration to keep in step with the contract, because the contract is the configuration.

1.0.0 shipped on 22 December 2026, after thirteen release candidates, and 1.0.1 followed on 29 December. This post covers what is in it, how it was tested, how it is licensed, and how to try it.

## The spec is the configuration

An operation in your spec says what a valid request looks like. Barbacane adds what to do with one, in the same file:

```yaml
paths:
  /orders/{id}:
    get:
      parameters:
        - name: id
          in: path
          required: true
          schema: { type: string, format: uuid }
      x-barbacane-middlewares:
        - name: oidc-auth
          config:
            issuer_url: https://auth.example.com
            audience: orders-api
      x-barbacane-dispatch:
        name: http-upstream
        config:
          url: https://orders.internal.example.com
```

The compiler turns your specs into one artifact, a `.bca` file, and refuses what it cannot enforce: an unknown plugin, a config its schema rejects, conflicting routes, a plaintext upstream, a secret reference in a field the client receives. It signs the artifact, and in production the gateway loads only an artifact signed by the key it pins. What runs is what you reviewed.

At run time, the request is checked against the spec before any plugin sees it. A path or method the spec does not declare gets a 404 or 405, a parameter or body that does not match its schema gets a 400, and headers the spec does not declare are dropped before the middleware chain.

## What 1.0 brings

- **A full gateway from the spec:** schema validation of parameters and bodies, authentication (JWT, OpenID Connect, OAuth 2.0 introspection, API keys, Basic, LDAP), authorization (ACLs, CEL, Open Policy Agent), rate limiting, caching, CORS and transformations.
- **A native WAF:** a rule engine compatible with the OWASP Core Rule Set inspects requests and responses, in detection-only or blocking mode, configured with one block in the spec.
- **AsyncAPI too:** operations that publish to Kafka or NATS, validated against their message schemas.
- **29 official plugins, and your own:** plugins are WebAssembly modules in a sandbox, with memory, fuel and time limits and only the host functions their manifest declares. The plugin SDK is under MIT or Apache-2.0, so a plugin may be proprietary.
- **Post-quantum by default:** every TLS connection offers the hybrid ML-KEM key exchange first, artifacts can be signed with ML-DSA, and JWTs signed with it are verified.
- **A control plane:** it stores specs, compiles and signs artifacts, and deploys them to connected data planes, which keep serving their last verified artifact when it is out of reach.
- **Observability:** Prometheus metrics, structured logs, and traces exported over OTLP.

The data plane is one Rust binary on Tokio and Hyper, with no garbage collector. Route lookup among 1,000 routes takes about 71 ns and full request validation about 1.3 µs (Criterion micro-benchmarks on an Apple M5; [run them yourself](https://github.com/barbacane-dev/barbacane#performance)).

## Tested before it shipped

A gateway is the first thing an attacker reaches, so 1.0 waited until it had been attacked. Alongside code reviews and fuzzing, an in-house penetration test ran against each release candidate as users run it: the published images, a signed artifact, and real upstreams behind the gateway to check that each one reads a request the way the gateway validated it. Every finding was fixed in a release candidate and published in a security advisory before 1.0.0, except two that depend on the upstream or the rule set and are documented in the guides. The campaign keeps running against every release.

We publish the method, the results and the limits of that test tomorrow, 13 January.

## A stability policy

1.0 comes with a written [stability policy](https://docs.barbacane.dev/reference/stability.html): what a 1.x release may change and what it may not, from the spec extensions and the CLI to the plugin interface and the metrics. A spec that compiles with one 1.x release compiles with every later one, and a plugin built with the 1.x SDK runs on every later 1.x gateway. The one exception is a change that is the only way to fix a vulnerability, and the changelog lists each with what to do.

## Licensing, and founding customers

Barbacane is open source under the AGPLv3, with every feature in it. Organisations that cannot meet the AGPLv3's terms use the Commercial License instead: free for small companies, non-profits, academic institutions and open-source projects, paid for everyone else. Same software either way.

Until 31 March, the first ten organisations on the paid tier can become [founding customers](/founding/): a perpetual licence for every 1.x release, in return for a public reference and regular feedback that shapes 1.x.

Two more offers run until then:

- **A free spec check** for the first [20] teams: we run your OpenAPI or AsyncAPI specs through the compiler and send you a written report of what Barbacane would enforce and what to fix. Write to contact@barbacane.dev.
- **Community plugins:** write a plugin and we list it on barbacane.dev.

## Try it

The [playground](https://github.com/barbacane-dev/playground) runs a demo API behind Barbacane with authentication, NATS, S3 storage, the WAF and a Grafana stack, in one command:

```bash
git clone https://github.com/barbacane-dev/playground
cd playground
docker-compose up -d
```

To start your own project, install the binary from the [installation guide](https://docs.barbacane.dev/guide/installation.html), then:

```bash
barbacane init my-api --fetch-plugins
cd my-api
barbacane dev
```

`barbacane dev` compiles your specs, serves them, and reloads when you save. The [documentation](https://docs.barbacane.dev) covers the rest, from the spec extensions to running signed artifacts in production.

On Thursday 14 January, we run a live demo: 45 minutes, with questions, recorded. [Time and link.]

## What comes next

1.0.x releases keep fixing what you find, and 1.1 is planned in the open, on the [v1.1.0 milestone](https://github.com/barbacane-dev/barbacane/milestone/3). If Barbacane refuses a spec you think it should accept, or accepts one it should refuse, [open an issue](https://github.com/barbacane-dev/barbacane/issues). If you find a vulnerability, please [report it privately](https://github.com/barbacane-dev/barbacane/security/policy).

Thank you to everyone who tested a release candidate, filed an issue or asked a hard question. Now go break it, politely, and tell us what you think.
