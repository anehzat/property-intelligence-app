import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

// .env is committed and every value ships to the browser, so it may only hold NEXT_PUBLIC_ keys.
const ENV_URL = new URL("../.env", import.meta.url)

function keys(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== "" && !l.startsWith("#"))
    .map((l) => l.replace(/^export\s+/, "").split("=")[0].trim())
}

test("committed .env holds only NEXT_PUBLIC_ keys", () => {
  const bad = keys(readFileSync(ENV_URL, "utf8")).filter((k) => !k.startsWith("NEXT_PUBLIC_"))
  assert.deepEqual(bad, [], `.env must not hold non-public keys (put secrets in Secrets Manager): ${bad.join(", ")}`)
})

test("committed .env has no secret-looking key names", () => {
  const bad = keys(readFileSync(ENV_URL, "utf8")).filter((k) => /SECRET|PASSWORD|PRIVATE|API_KEY|TOKEN/i.test(k))
  assert.deepEqual(bad, [], `.env key names look like secrets: ${bad.join(", ")}`)
})

test("key parser catches the cases the guard relies on", () => {
  assert.deepEqual(keys("# c\n\nNEXT_PUBLIC_A=1\nexport COTALITY_CLIENT_SECRET=x\r\n  B = 2"), [
    "NEXT_PUBLIC_A",
    "COTALITY_CLIENT_SECRET",
    "B",
  ])
})
