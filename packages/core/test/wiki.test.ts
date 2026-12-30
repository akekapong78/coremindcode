import { Effect, Option } from "effect"
import { describe, expect, it } from "vitest"
import { Wiki } from "../src/wiki.js"

describe("Wiki service", () => {
  it("defines Service tag correctly", () => {
    expect(Wiki.Service.key).toBe("@opencode/Wiki")
  })
})
