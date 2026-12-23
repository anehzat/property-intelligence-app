# Sydney CBD Default Suburb Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Discover's live Suburb box starts on `Sydney CBD`, and the request sent to Cotality uses `Sydney`.

**Architecture:** A nickname map in `lib/live.ts` is applied only in `listingsUrl`, where the suburb goes into the API URL. The store, the box and the search bar keep the text as typed.

**Tech Stack:** TypeScript, Node's built-in test runner (`node --test`), Next.js 16 front end.

**Spec:** `docs/superpowers/specs/2026-12-23-sydney-cbd-default-design.md`

## Global Constraints

- Box text and default: `Sydney CBD` (exact case).
- Sent to API: `suburb=Sydney` (Cotality returns `Sydney NSW 2000`, localityId 16119).
- Alias matching: lower-cased, whitespace collapsed and trimmed; unknown text passes through unchanged.
- `LIVE_SUBURBS` = `["Sydney CBD", "Glebe", "Blacktown", "Quakers Hill", "Seven Hills"]`.
- Test files may only `import type` local types; runtime imports use `.ts` extensions.

## Review Focus

- Mixed case and doubled spaces ("SYDNEY  cbd"): must still send `Sydney`. Covered in Task 1.
- Text that only contains the nickname ("North Sydney CBD", "Sydney"): must pass through unchanged, with no substring matching. Covered in Task 1.
- Search bar route ("Sydney CBD near station"): the route sets `suburb: "Sydney CBD"` and the alias applies at URL time. Covered by the browser check in Task 2.
- Reset (`lib/store.tsx:428`) returns the box to `Sydney CBD`. Covered because it uses `defaultLiveQuery`, with a Task 1 test on the default.
- Header after load shows Cotality's `place` ("Sydney NSW 2000"), not "Sydney". Checked in the browser in Task 2.

---

### Task 1: Nickname alias and new default

**Files:**
- Modify: `lib/live.ts:4` (`LIVE_SUBURBS`), `lib/live.ts:28` (`defaultLiveQuery`), `lib/live.ts:32-40` (`listingsUrl`)
- Test: `lib/live.test.ts`

**Interfaces:**
- Produces: `export function apiSuburb(suburb: string): string` in `lib/live.ts`. It returns the Cotality name for a known nickname, or the input unchanged. `listingsUrl` calls it.

- [ ] **Step 1: Write the failing tests** in `lib/live.test.ts` (add `apiSuburb`, `defaultLiveQuery` and `LIVE_SUBURBS` to the import):

```ts
test("apiSuburb maps Sydney CBD to Cotality's Sydney", () => {
  for (const s of ["Sydney CBD", "sydney  cbd", "SYDNEY CBD", " Sydney CBD "]) assert.equal(apiSuburb(s), "Sydney")
  for (const s of ["Sydney", "North Sydney CBD", "Glebe", "Quakers Hill"]) assert.equal(apiSuburb(s), s)
})

test("listingsUrl sends the Cotality name for a nickname", () => {
  assert.equal(
    listingsUrl("https://api.test", { suburb: "Sydney CBD", types: [], minLandArea: 0, page: 0 }),
    "https://api.test/listings?suburb=Sydney&page=0",
  )
})

test("default live suburb is Sydney CBD and leads the suggestions", () => {
  assert.equal(defaultLiveQuery.suburb, "Sydney CBD")
  assert.deepEqual([...LIVE_SUBURBS], ["Sydney CBD", "Glebe", "Blacktown", "Quakers Hill", "Seven Hills"])
})
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `node --test lib/live.test.ts`
Expected: FAIL (`apiSuburb` is not exported, and the default is still Blacktown).

- [ ] **Step 3: Implement.** Add a module-level `const SUBURB_ALIASES: Record<string, string> = { "sydney cbd": "Sydney" }` with a one-line comment saying Cotality has no "Sydney CBD" locality. Add `apiSuburb` (keyed on `suburb.trim().replace(/\s+/g, " ").toLowerCase()`). Use `apiSuburb(q.suburb)` in `listingsUrl`'s `URLSearchParams`. Set `defaultLiveQuery.suburb` to `"Sydney CBD"`, and set `LIVE_SUBURBS` to the value above.

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `pnpm test && pnpm exec tsc --noEmit`
Expected: all tests pass, and there are no type errors in `lib/live.ts` or `lib/live.test.ts`.

- [ ] **Step 5: Commit**

```bash
git add lib/live.ts lib/live.test.ts
git commit -m "feat: default live suburb to Sydney CBD, sent to Cotality as Sydney"
```

### Task 2: Browser check

**Files:** none changed.

- [ ] **Step 1:** Run `pnpm dev`. Sign in, open Discover and switch to Live · Cotality.
  Expected:
  - The Suburb box shows `Sydney CBD`.
  - The network request is `/listings?suburb=Sydney&page=0`.
  - The header reads "N for sale in Sydney NSW 2000", and the map centres on the CBD.
- [ ] **Step 2:** Type `Glebe` in the box and press Enter. Expected: `suburb=Glebe` is sent.
- [ ] **Step 3:** Search `Sydney CBD near station` in the search bar. Expected: the box shows `Sydney CBD`, `suburb=Sydney` is sent, and the near-station filter is on.
- [ ] **Step 4:** If browser automation fails, say so and list which of Steps 1 to 3 were not checked visually.
