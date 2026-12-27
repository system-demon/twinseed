# Quickstart

**Twinseed** turns a YAML tree into HTML for browsers and **JSON-LD** for the Semantic Web — from the same source. Optional JSON-RPC and WebSockets keep the presentational view and the linked-data graph in sync when state changes.

> One seed, two leaves.

## Requirements

- Node.js 18+

## Install & run

```bash
npm install
npm start
```

The server binds `127.0.0.1:3847` by default. Set `HOST` to listen on another address (`HOST=0.0.0.0 npm start`); `PORT` still overrides the port.

Open [http://localhost:3847](http://localhost:3847). Edit the fields and submit — the rendered fragment and the JSON-LD panel update together. Open a second tab to see live sync of both layers.

npm scripts: `start` (server, binds `127.0.0.1` unless `HOST` is set), `dev` (server with `--watch` auto-restart), `render` (CLI), `watch` (CLI, re-render on change), `examples` (the two `.js` extension samples).

## CLI

Render a seed — the YAML genome is the source of truth; flags only choose how the leaves are shown.

```bash
node src/cli.js --help
node src/cli.js templates/demo.yml            # HTML fragment + JSON-LD script (default)
node src/cli.js templates/demo.yml --json     # { html, ldJson, contentMap } as JSON
node src/cli.js templates/demo.yml --doc      # full HTML document, JSON-LD in <head>
node src/cli.js templates/demo.yml --watch    # re-render on change (status on stderr)
node src/cli.js templates/demo.yml --strict   # validate first (also TWINSEED_STRICT=1)

# Fill {{placeholders}} with entity / graph data
node src/cli.js templates/concept.yml --json id=json-rpc name="JSON-RPC" description="RPC over JSON" version=2.0 status=stable

# Profile for if:/flag: — key=value pairs after the flag, until the next --flag
# Vocabulary: audience, platform, product, version
node src/cli.js examples/16-profiles.yml --profile audience=admin platform=web
node src/cli.js examples/19-versions/api.yml --profile version=stable

# Print the resolved intermediate tree as YAML instead of rendering
node src/cli.js examples/12-keys.yml --emit resolved

# Other --emit targets (cannot combine with --json or --doc)
node src/cli.js examples/17-feed/knowledge.map.yml --emit atom
node src/cli.js examples/17-feed/knowledge.map.yml --emit rss
node src/cli.js examples/17-feed/knowledge.map.yml --emit context
```

`--emit resolved` shows exactly what the renderer consumes: the document after include inlining, profile filtering, `{{param}}` injection, and `{ key }` substitution. It composes with `KEY=value` params and `--profile`; for `map:` documents it prints the assembled tree (sections, nav) pre-render. `--emit atom` / `--emit rss` project the same graph into an Atom or RSS knowledge feed. `--emit context` prints an LLM knowledge pack (JSON with entities, relations, and a markdown `prompt`).

Via npm: `npm run render -- templates/demo.yml --json`, `npm run watch -- examples/12-keys.yml`.

Shell helpers (prompt chrome + tab completion): [`shell/README.md`](shell/README.md).

## Minimal Twinseed file

```yaml
body:
  main:
    h1: "Hello"
    p: |
      Multi-line text uses a YAML block scalar.
    div:
      class: "card"
      id: "c1"
      children:
        - p:
            class: "name"
            text: "Card title"
        - span:
            class: "version"
            text: "1.1"
```

Notes:

- Keys are HTML tags (`div`, `h1`, `p`, …).
- Use `text:` (or a bare string) for content; use `class`, `id`, `href`, `style`, etc. for attributes.
- YAML maps cannot repeat the same key — put siblings in a `children:` list.
- Bare `@context` / `@type` keys are fine; the parser quotes them for `js-yaml`.

## Linked data

The same tree can carry JSON-LD. `@context` may be a string, an array, or a map (all preserved as-is). Schema.org is used below as a familiar vocabulary; any `@context` works the same way.

**Implicit** — a convention maps a presentational class to a typed entity and harvests child fields (built-ins: `definedterm`, `techarticle`, `howto`, `article`):

```yaml
div:
  class: "definedterm"
  id: "json-ld"
  children:
    - h1: { class: "name", text: "JSON-LD" }
    - p: { class: "description", text: "A JSON-based concrete syntax for RDF." }
```

**Reactive** — `{ ref }` binds graph properties to the presentational content (one fact, two views):

```yaml
ld:
  "@type": DefinedTerm
  name: { ref: "#json-ld .name" }
  description: { ref: "#json-ld .description" }
```

**Conditional** — `ld_if` picks assertions from a comparison against the ContentMap (operators: `<`, `>`, `<=`, `>=`, `==`, `!=`, `contains`, `exists`):

```yaml
ld_if:
  condition: { ref: "#json-ld .version", operator: "<", value: 1 }
  then: { "@type": DraftSpecification }
  else: { "@type": StableSpecification }
```

**Identity** — `@id:` on any element names its graph node; two elements sharing an `@id` deep-merge into one node (differing `@type`s union).

Examples: [examples/03-reactive-ld.yml](examples/03-reactive-ld.yml), [examples/04-ld-if.yml](examples/04-ld-if.yml), [examples/05-implicit.yml](examples/05-implicit.yml), [examples/08-graph-merge.yml](examples/08-graph-merge.yml).

## Keys — `{ key: name }`

A top-level `keys:` block binds symbolic names; `{ key: name }` resolves them in `text:`, attributes, `ld:` / `ld_if` values, and `include:` paths. Literal and `{ href }` keys substitute pre-render; `{ ref }`-valued keys (ld positions only) resolve post-render against the ContentMap. Keys cascade into included partials — first definition wins. Strict mode errors on unknown keys.

```yaml
keys:
  term-name: "JSON-LD"
  glossary: { href: "https://www.w3.org/TR/json-ld11/" }

div:
  class: "definedterm"
  id: "json-ld"
  ld:
    "@type": DefinedTerm
    name: { key: term-name }
  children:
    - h1: { class: "name", text: { key: term-name } }
    - a: { href: { key: glossary }, text: "W3C JSON-LD 1.1" }
```

Example: [examples/12-keys.yml](examples/12-keys.yml).

## YAML conventions — `extends:` + `requires:`

Conventions can be declared in the file itself, with single inheritance: fields merge child-over-parent, `@type`s union ancestor-first (`["TechArticle", "APIReference"]`). `requires:` adds a `--strict` contract — every matching element must carry each selector.

```yaml
conventions:
  apidoc:
    extends: techarticle
    type: APIReference
    fields: { identifier: ".identifier" }
    requires: [.headline, .identifier]

apidoc:            # entity shorthand → <div class="apidoc">
  id: "auth_api"
  children:
    - h1: { class: "headline", text: "Authentication API" }
    - span: { class: "identifier", text: "auth-v2" }
```

Example: [examples/13-extends.yml](examples/13-extends.yml).

## Maps — composition documents

A top-level `map:` makes the file a publication: the map owns structure (order, nav, relations, pagination) while included fragments own content. Output: each item wrapped in `<section id="KEY">`, a `<nav>` mirroring the item tree, related-link lists from `relations:`, prev/next pagers, and a `CollectionPage` node whose `hasPart` lists every section.

```yaml
"@context": "https://schema.org"
map:
  title: "Twinseed Docs"
  ld: { "@type": CollectionPage }
  keys: { seed-name: "Twinseed" }          # cascades into all fragments
  items:
    - key: intro
      include: "intro.yml"                 # relative to the map file
      nav: "Introduction"
    - key: concepts
      include: "concepts.yml"
      nav: "Concepts"
  relations:
    - [intro, concepts]                    # related-links pair
```

```bash
node src/cli.js examples/14-map/site.map.yml --doc
```

Map-level `keys:`, `conventions:`, and `@context` cascade into fragments; `head:` does not. Over RPC, `params.item: "KEY"` returns just that section's HTML plus its slice of the graph.

Example: [examples/14-map/](examples/14-map/).

## Element-level includes — `file.yml#id`

`include:` with a fragment pulls one element (by its `id:`) out of a partial — conref-lite. The pulled element keeps its own tag; the including node's other keys merge over it (local keys win, classes union deduped). A key whose value carries `#id` is a conkeyref.

```yaml
footer:
  include: "partials/legal.yml#copyright"   # the element whose id: is "copyright"
  class: "site-footer"                      # unions with the element's own class
```

Whole-file includes (`include: "partials/footer.yml"`) work too — map partials merge as defaults, list partials become children.

Examples: [examples/15-include-id.yml](examples/15-include-id.yml), [examples/10-include.yml](examples/10-include.yml).

## Profiles — `if:` / `flag:`

Presentation-side conditionality against a per-render profile (fixed vocabulary: `audience`, `platform`, `product`, `version`). `if:` excludes before includes/params/keys resolve — filtered content never renders and never asserts into the graph. `flag:` never excludes; it adds a `flag-<value>` class when the whole condition matches. No profile supplied → everything renders, unflagged.

```yaml
div:
  class: "admin-panel"
  if: { audience: admin }        # rendered only when the profile has audience=admin

p:
  if: "platform == 'web'"        # string form: == and != only

span:
  text: "New in 2.0"
  flag: { audience: novice }     # always kept; gains flag-novice when matched
```

```bash
node src/cli.js examples/16-profiles.yml --profile audience=admin platform=web
node src/cli.js examples/19-versions/api.yml --profile version=beta
```

Conventional `version` values for docs slices: `stable`, `beta`, `deprecated` (open string equality, same as the other attributes).

RPC: `params.profile: { "audience": "admin" }` on `renderComponent`, `renderDocument`, `renderInline`, `updateState`, `evaluateWatches`, `renderFeed`, `getBacklinks`, and `renderContext`.

Example: [examples/16-profiles.yml](examples/16-profiles.yml).

## Server endpoints

| Endpoint | Purpose |
|----------|---------|
| `POST /rpc` | JSON-RPC 2.0 (methods below); also over Socket.IO as `rpc` messages |
| `POST /render` | Raw YAML (`Content-Type: text/yaml`) or `{ "yaml", "data", "strict" }`; query `?format=json\|html\|doc`, `?strict=1` |
| `GET /feed` | Atom (default) from `?path=` a repo seed; `?format=atom\|rss\|json`, `?strict=1` |
| `POST /feed` | Same feed from raw YAML, `{ "yaml", "data", "format" }`, or `{ "path" }` |
| `GET /context` | LLM knowledge pack from `?path=`; `?promptOnly=1` returns the markdown prompt; optional `?id=` |
| `POST /diagram` | JSON-LD graph as local SVG; `?format=uml` returns PlantUML `@startjson` source |
| `GET /health` | `{ ok, service, port }` |
| `GET /` | Live demo client (`public/`) |
| `GET /live/` | Reading room (`live/`) |
| `GET /exemplar/canvas.html` | Practice canvas (`exemplar/`) |
| `GET /ia/schema.jsonld` | Diagram highlight schema (`ia/`) |
| Socket.IO | `pushUpdate` broadcasts HTML + JSON-LD to the session on `updateState`; `knowledgeAlert` when watches fire |

RPC methods: `renderComponent`, `renderDocument`, `renderInline`, `renderFeed`, `getBacklinks`, `renderContext`, `updateState`, `addWatch`, `removeWatch`, `listWatches`, `evaluateWatches`, `getState`, `listTemplates`, `ping`.

## Publish over JSON-RPC

```bash
curl -s http://localhost:3847/rpc -H "Content-Type: application/json" -d "{
  \"jsonrpc\": \"2.0\",
  \"method\": \"renderComponent\",
  \"params\": {
    \"componentId\": \"concept\",
    \"data\": {
      \"id\": \"json-rpc\",
      \"name\": \"JSON-RPC 2.0\",
      \"description\": \"RPC encoded in JSON\",
      \"version\": \"2.0\",
      \"status\": \"stable\"
    }
  },
  \"id\": 1
}"
```

The result includes both `html` (presentation) and `ldJson` (graph). Templates live in `templates/<name>.yml` and are selected by `componentId`. `renderInline` takes YAML in the request body instead; `params.item` chunks `map:` documents; `params.profile` filters `if:` / `flag:`.

## The reading room

[http://localhost:3847/live/](http://localhost:3847/live/) renders `.yml` sources live into a book spread — JSON-LD on the verso page, HTML on the recto. `hello.yml` tours the whole language in one file (keys, conventions, `ld_if`, profiles — switchable in the header); `exotic` is a field guide to exotic HTML5; `semantic-web` mocks up the Wikipedia article.

## Project map

| Path | Role |
|------|------|
| `src/parser/yamlDom.js` | YAML → HTML + ContentMap + LD harvest |
| `src/parser/conventions.js` | Class → vocabulary type conventions |
| `src/parser/ldResolver.js` | `{ ref }` + `ld_if` |
| `src/parser/keys.js` | `keys:` block + `{ key }` resolution |
| `src/parser/map.js` | `map:` composition documents |
| `src/parser/profiles.js` | `if:` / `flag:` profile filtering |
| `src/parser/includes.js` | `include:` partials + `file.yml#id` |
| `src/parser/feed.js` | Atom / RSS knowledge feed + backlinks |
| `src/parser/context.js` | LLM knowledge pack (`--emit context` / `GET /context`) |
| `src/parser/validate.js` | strict-mode validation |
| `src/server/rpc.js` | JSON-RPC methods |
| `src/server/index.js` | HTTP + Socket.IO, `public/` + `/live/` + `/exemplar/` + `/ia/` static mounts |
| `src/server/diagram.js` | Local JSON diagram SVG and PlantUML `@startjson` text for `POST /diagram` |
| `templates/` | Named components for RPC |
| `live/` | Reading room (book-spread demos) |
| `exemplar/` | Practice canvas, skeletons, local vocabulary |
| `shell/` | Prompt chrome and tab completion |
| `ia/` | Diagram highlight JSON-LD schema |
| `examples/` | Extension & customization walkthrough |
| `docs/` | DITA research notes |

Next: see [examples/README.md](examples/README.md) for copy-paste patterns to extend conventions, templates, and RPC.
