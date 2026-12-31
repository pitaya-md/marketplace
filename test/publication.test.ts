import { expect, test } from "bun:test"
import { decide } from "../scripts/publication"
import { sample } from "./sample"

const next = (changes = {}) => sample({ version: "1.10.0", tag: "v1.10.0", ...changes })

test("only a new plugin waits for a person the first time", () => {
	expect(decide(undefined, sample()).outcome).toBe("review")
	expect(decide(undefined, sample({ kind: "theme", permissions: [] })).outcome).toBe("publish")
})

test("an update goes in unless it asks for more", () => {
	expect(decide(sample(), next()).outcome).toBe("publish")
	expect(decide(sample(), next({ permissions: [] })).outcome).toBe("publish")
	expect(decide(sample(), next({ permissions: ["vault:read", "vault:write"] }))).toEqual({
		outcome: "review",
		reasons: ["It asks for new permissions: vault:write."],
	})
})

test("an id stays with its repository, even after the item is gone", () => {
	const gone = sample({ available: false })
	expect(decide(gone, next({ repositoryId: 8 })).outcome).toBe("refuse")
	expect(decide(gone, next({ repository: "lia/renamed" })).outcome).toBe("publish")
	expect(decide(sample(), next({ kind: "theme" })).outcome).toBe("refuse")
})

test("a version cannot come back or be replaced", () => {
	expect(decide(sample(), sample()).outcome).toBe("refuse")
	expect(decide(next(), sample()).outcome).toBe("refuse")
})
