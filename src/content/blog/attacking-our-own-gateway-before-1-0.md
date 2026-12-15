---
title: "We attacked our own API gateway before 1.0: 69 findings and what they taught us"
description: "Before tagging Barbacane 1.0, we ran a penetration test against its released images, behind real proxies and in front of real upstreams. It found 69 vulnerabilities across five release candidates. Here is how we ran it, what broke, what held, and what we changed."
publishDate: 2026-12-15
author: "Nicolas Dreno"
tags: ["barbacane", "security", "penetration-testing", "api-gateway", "waf", "http", "rust"]
draft: false
---

*A test suite tells you whether the gateway does what you designed. A penetration test tells you what it does when someone else decides what the request looks like.*

In June we wrote about [the security harness](/blog/building-a-security-harness-in-rust/) that runs in Barbacane's CI: adversarial integration tests, fuzzing, property tests, all asserting the boundaries we designed. That harness is good at keeping a known boundary from regressing. It is less good at finding the boundary nobody thought to draw, because the people who write the tests are the people who designed the system.

So before tagging 1.0, we changed the question. Instead of "does each boundary hold?", we asked "what does an attacker get from the release a user actually downloads?". We attacked the released container images, configured the way users run them, from 1.0.0-rc.7 through 1.0.0-rc.12.

The result: **69 findings** (4 high, 19 medium, 46 low). 67 are fixed, across five release candidates, and published as **23 security advisories**; the other two are documented. This post covers how the test worked, the patterns behind the findings, what held up, and what we changed in Barbacane because of it.

One thing up front: we ran this test ourselves. It is not an independent audit, and the [limits section](#what-this-test-does-not-tell-you) is there so you can weigh it accordingly.

---

### The target: the release, not the repository

The test used no debug builds and no test hooks. Specs were compiled into a signed artifact, and the data plane pinned the signing key, exactly as the documentation tells you to run it. Around the gateway, we rebuilt the environment it lives in:

- **Front proxies.** nginx and HAProxy forwarded client traffic to the gateway, the way a load balancer does in production. One gateway trusted nginx to report the client address.
- **Upstreams that read requests differently.** nginx, Express, Tomcat, Flask and Go services served routes that mirror the gateway's, and each reported how it parsed the request it received. A recording upstream returned the exact bytes that reached it.
- **The web application firewall.** The OWASP Core Rule Set 4.9.0 at paranoia level 1, in blocking mode, in front of the same upstreams.
- **Identity and policy services.** OpenLDAP, Open Policy Agent, and an OpenID Connect provider under the test's control, which could also serve broken, slow and hostile key sets.
- **Every outbound client pointed inward.** Each plugin that connects out (HTTP, WebSocket, LDAP, NATS, Kafka, S3, Lambda, the log sinks) targeted an internal address, directly and through a DNS server that answered a public address first and the internal one next.
- **Connected mode.** A control plane backed by PostgreSQL, managing projects, specs, data-plane keys and the data planes' sessions.
- **Hostile code and artifacts.** Plugins built to exhaust their sandbox or reach what they were not granted, upstreams that answer with malformed or endless responses, and signed artifacts altered in every part.

That last point matters more than it looks. Most of what we found lives between the gateway and something else: a proxy in front of it, an upstream behind it, a control plane above it. A gateway tested on its own agrees with itself about everything.

---

### How the probes work

Every attack is an automated probe that asserts the **safe** behaviour, so a failing probe is a finding. Probes send raw HTTP/1.1 bytes and hand-built HTTP/2 frames wherever a client library would tidy the request up before sending it. When an upstream is involved, the probe sends the same request through the gateway and compares the gateway's decision with what each upstream did with it. A full run against a release is about 2,180 cases.

Findings are tracked in the test itself. When a probe reproduces a known finding, its case is marked as a *strict* expected failure: the run stays green while the finding reproduces, and turns red the day the case starts passing. That red is how a fix announces itself, and it announces itself against the published images of the release that ships it, not against a branch on a laptop.

We did not want to rely on our own imagination for the attacks, so the test also replays other people's bad days. API gateways and proxies tend to fail in the same ways, and their published vulnerabilities are a catalogue of those ways. We turned advisories from Envoy, Kong, Apache APISIX, Spring Cloud Gateway, Traefik, Pingora, nginx, HAProxy and many others, plus the web application firewalls, plugin runtimes and Rust crates Barbacane builds on, and public research on request smuggling, cache poisoning and parser differentials, into **345 scenarios**, and settled every one. 242 are replayed by a probe. The other 103 were settled without one, each with its reason recorded: the version of a dependency Barbacane ships already has the fix, reading the code rules the attack out, or the test setup cannot replay it (a power cut in the middle of a write, for example).

---

### Pattern 1: two parsers, one request

The largest family of findings has one shape: the gateway reads a request one way, the upstream reads it another, and the gateway's checks apply to a request the upstream never sees.

The clearest example took three rounds:

1. **Encoded slashes.** A path parameter holding `%2F` stays one segment to the router, so `/orders/{id}` matches. An earlier fix kept `%2F` encoded on its way upstream. The test showed that this only helps with upstreams that leave it encoded: nginx and Flask's WSGI layer decode it, and served `/orders/export/{file}`, a different operation with different checks. 1.0.0-rc.8 answers `400` for `%2F` or `%5C` in a path parameter, unless the operation opts in with `x-barbacane-allow-encoded-slashes`.
2. **Raw backslashes.** A literal `\` needs no decoding at all. To the router it is part of a segment. On the way out, the URL parser in the gateway's own HTTP client follows the WHATWG URL standard, which turns `\` into `/` for `http` and `https` URLs. So `/orders/export\q4.csv` passed `/orders/{id}`, and nginx, Express, Tomcat and Flask all served their export route. 1.0.0-rc.10 escapes the backslash upstream and refuses it in a path parameter.
3. **The rest of the request.** The same shape showed up in bodies and query strings. A JSON body naming a member twice (`{"role":"admin","role":"user"}`) was validated on the last value, while some Go JSON parsers read the first. `role=user&role[]=admin` passed a check on `role`, while Express's query parser read `role` as `['user', 'admin']`. A multipart part with two `Content-Disposition` lines was read one way by the validator and another by Werkzeug.

The lesson we took: what the RFC says matters less than what nginx, Express, Tomcat and Flask actually do with the same bytes. A gateway cannot normalize a request into the one interpretation every upstream will share, because no such interpretation exists. What it can do is **refuse anything the parsers disagree on**. Duplicate JSON members, bracketed spellings of a declared field and ambiguous multipart headers now answer `400`. A legitimate client never needs them, and an attacker always does.

---

### Pattern 2: when the parser gives up, the check gives up

The second family is quieter and, in a way, worse: a security check that could not read its input simply let the request through.

- The web application firewall inspected the bodies it could parse. A JSON body starting with a UTF-8 byte order mark, containing `NaN`, or nested past 128 levels was not parsed, so it was not inspected, and it went on. Express and Flask strip the byte order mark, and Python reads `NaN`, so the payload inside reached the application.
- A `cel` rule on the request body saw no body at all when the body held one invalid UTF-8 byte, so a body the rule would have refused reached the upstream.
- `request-transformer`'s `body.remove` forwarded a body it could not parse unchanged, *including the field it was configured to remove*.

Each of these is a reasonable-looking engineering choice in isolation ("if we can't parse it, don't touch it"). On a security boundary, it is an open door. The firewall in blocking mode now answers `400` for a body it cannot parse as its declared media type. The transformer answers `400` instead of forwarding a body it was asked to edit and could not. And `cel` now sees a body that is not UTF-8, with its invalid bytes replaced.

---

### Pattern 3: rules that never fired

Three Core Rule Set rules never matched: 920420 (request content type not allowed), 920480 (charset not allowed) and 920440 (restricted file extension). Other rules of the same phase matched fine.

All three are chains whose first rule sets a transaction variable that the chained rule then reads. Our firewall engine applied that first `setvar` only after the whole chain had matched, so the chained rule always read an empty variable. With the rules silent, a body type the rule set refuses (`application/cloudevents+json`, which Flask and Spring both read as JSON) or a charset it refuses (`ibm037`, which Tomcat decodes) carried SQL injection, XSS and command payloads straight to the application.

Nothing about the configuration looked wrong. The rules loaded, the rule set compiled, the firewall blocked the classic payloads. **A rule you loaded is not a rule that fires.** The fix was in the engine, and the probes now check that each of these rules fires on what it exists to refuse.

---

### Pattern 4: the fix that became the attack

This is the finding we learned the most from.

The campaign against 1.0.0-rc.8 found that nothing bounded the requests in flight: one client multiplexing 600 slow requests over HTTP/2 queued every other route behind them. 1.0.0-rc.10 added `--max-requests-in-flight` (1,024 by default), answering `503` past the cap.

The campaign against 1.0.0-rc.10 then found that the cap counted a request as soon as it arrived, **before its body was read**. A client opening four HTTP/2 connections of 256 streams each, and sending each stream a request body it never finished, held every place until the body deadline (60 seconds by default). Every other request was answered `503` at once, no credential needed. When the deadline closed the streams, the client could start again. We rated it high and fixed it in 1.0.0-rc.11: a request takes its place under the cap only once its body has been read.

A limit is a resource, and an attacker can hold a resource. The same shape appeared elsewhere: connections that sent nothing at all were never closed and held every connection slot, and one project's data-plane key could take every session slot on the control plane. The takeaway is procedural: **every fix goes through the same campaign, against the release that ships it.** The run against rc.10 is what kept that cap out of 1.0.

---

### Pattern 5: configuration is input too

Barbacane is spec-driven: your OpenAPI and AsyncAPI documents, with their `x-barbacane-*` extensions, are the configuration. That makes the spec an input worth attacking, especially where the person writing a spec is not the person operating the gateway.

- `env://` references were resolved in every string of a plugin's configuration. A spec could put `env://SOME_VARIABLE` in a mock response body or a response header and have the data plane return that variable's value to any client.
- A WAF rule set path could name any folder on the compile host, by absolute path or `..`.
- Specs compiled together could set different firewall policies, and the first one silently governed all of them.
- A misspelled `x-barbacane-middlewares` key compiled with a warning. The operation then ran with no middleware at all, authentication included.

Because Barbacane compiles specs ahead of time, each of these became a **compile error** instead of a runtime check. Plugin schemas now mark the fields whose values reach the client, and an `env://` or `file://` reference in one of them fails compilation (`E1076`). Conflicting firewall policies fail (`E1080`). Rule sets are read only from inside a rule set folder. Any unknown `x-barbacane-*` extension fails compilation (`E1015`), so a typo can no longer quietly remove your authentication. The cheapest place to refuse a dangerous configuration is before it is ever deployed.

---

### Pattern 6: trust between the control plane and the data planes

Connected mode adds a second trust relationship: data planes receive artifacts from a control plane. The test found that an artifact's signature covered its content, but not the project or the deployment it belonged to. Whoever controlled delivery could hand a data plane an older artifact signed by the same key, from before authentication was added, or another project's artifact. Deployments are now numbered and signed together with their project and artifact, and a data plane that pins a key refuses an unsigned, foreign or older one.

The same area produced smaller findings: a data plane sent its API key to whatever host a deployment's download URL named, and session and record limits were shared across projects instead of being set per project. All are fixed by 1.0.0-rc.10.

---

### What held

Absent findings are weak evidence (more on that below), but they are still evidence, so here is where determined probing found nothing significant:

- **Request smuggling.** No smuggled request reached an upstream through nginx or HAProxy in front of the gateway, and the gateway refused every malformed framing the probes sent. The one finding was low: a connection kept open after a request framed both by `Content-Length` and chunked encoding, which RFC 9112 says to close.
- **The plugin sandbox.** Plugins that loop, allocate, recurse and panic were stopped within their bounds. Host functions refused every pointer outside a plugin's memory. A plugin read only the secrets it declared, and a plugin importing a function it was not granted was refused.
- **Token forgery.** Forged, misbound and expired tokens were refused, a failing issuer admitted nothing, and LDAP injection did not change who a request authenticated as.
- **Tampered artifacts.** The data plane refused every signed artifact the probes altered: changed routes, plugins, specs, capabilities, firewall policy, signature, an added key, duplicate members. Two gaps turned up anyway, both first found by reading the code: fields the artifact hash left out, which could be edited in a signed artifact, and a sparse archive member that expanded past the size limit before the signature was checked. Both are fixed in 1.0.0-rc.10.

The run against 1.0.0-rc.12 passes every case except those of the two findings we documented rather than fixed (see below).

---

### How we handled findings

Each confirmed finding got a severity (high, medium or low), and each one we fixed got a private GitHub security advisory. Code fixes came with regression tests, almost all shown to fail without the fix; a few findings were fixed in documentation or example configuration. Where a finding has a probe, the probe had to pass against the published release. Fixes stayed private until the release that shipped them, then the advisories went public, release candidates included. Low-severity findings of one release share an advisory.

| Release | Findings fixed | Advisories |
|---------|----------------|------------|
| 1.0.0-rc.8 | 9 | 5 |
| 1.0.0-rc.9 | 12 | 5 |
| 1.0.0-rc.10 | 38 | 11 |
| 1.0.0-rc.11 | 1 | 1 |
| 1.0.0-rc.12 | 7 | 1 |

The run against 1.0.0-rc.11 found nothing new among the existing probes. The seven findings fixed in 1.0.0-rc.12 came from replaying the catalogue's last scenarios against it, all low: the admin listener answered for any host name, so a page using DNS rebinding could read its metrics through a browser on the gateway host; a client could choose the trace id its request was recorded under; the built-in endpoints allowed every origin; and smaller issues in plugin metric labels, remote plugin downloads, `barbacane init` and WebSocket relays across a reload.

Two findings are not fixed in code, by choice, and are documented instead. An upstream that routes case-insensitively (Express does by default) can serve a route the gateway did not select, since the gateway follows the RFC and treats paths as case-sensitive. And the Core Rule Set at paranoia level 1 does not inspect path parameters or custom headers for SQL injection; constrain those with a `pattern` or `format` in your spec. 13 of the 69 findings came from reading the code rather than from a probe.

Every advisory is listed on the [repository's security page](https://github.com/barbacane-dev/barbacane/security/advisories).

---

### What this test does not tell you

- **We know the code.** That helped us test thoroughly where we looked, and it means an outside tester may look where we did not. This was not an independent audit.
- **A probe shows that one attack fails.** It does not show that no other attack succeeds.
- **Scope.** The test covered the official plugins in the configurations it compiled. Custom plugins and other configurations were not tested.

The campaign keeps running until 1.0.0, and every release that fixes a finding goes through it again. If you find something we missed, please report it privately through the [security policy](https://github.com/barbacane-dev/barbacane/security/policy).

---

### The short version

Most of what broke did not break inside the gateway. It broke at the seams: between the gateway and the parser behind it, between a check and the input it could not read, between a fix and the attacker it was not tested against. Three habits came out of this, and they apply well beyond API gateways:

1. **Refuse what parsers disagree on.** Normalizing ambiguous input into one interpretation is a bet that every downstream parser shares it. They don't.
2. **Fail closed when a check cannot read its input.** "Couldn't parse it, so I let it through" is a bypass with extra steps.
3. **Attack the fix.** Every new limit is a new resource to exhaust. Run the same campaign against the release that ships the fix, not just the branch that contains it.
