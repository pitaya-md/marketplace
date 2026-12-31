import { expect, test } from "bun:test"
import { readBlocks } from "../scripts/blocks"
import { buildCatalog } from "../scripts/catalog"
import { readItem } from "../scripts/item"
import { sample } from "./sample"

test("an item is read back as it was written", () => {
	expect(readItem(JSON.parse(JSON.stringify(sample())))).toEqual(sample())
})

test.each([
	["a path as the id", { id: "../calendar" }],
	["a path as a file", { files: [{ name: "../main.js", size: 1, sha256: "a".repeat(64) }] }],
	["a repository with a parent folder", { repository: "lia/.." }],
	["a digest that is not one", { files: [{ name: "main.js", size: 1, sha256: "abc" }] }],
	["no files", { files: [] }],
	["two files of one name", { files: [...sample().files, ...sample().files] }],
	["the tag of another version", { tag: "v1.3.0" }],
	["a name of two lines", { name: "Calendar\nOfficial" }],
	["a name that turns the text around", { name: "Calendar\u202e" }],
	["a field that is not known", { verified: true }],
])("an item with %s is refused", (_, changes) => {
	expect(() => readItem({ ...sample(), ...changes })).toThrow()
})

test("the catalog is sorted and leaves out what only the robot uses", () => {
	const { items } = buildCatalog([sample({ id: "weather" }), sample()])
	expect(items.map((item) => item.id)).toEqual(["calendar", "weather"])
	expect(items[0]).not.toHaveProperty("repositoryId")
	expect(() => buildCatalog([sample(), sample()])).toThrow()
})

test("a block of no version is refused, because an app could read it as harmless", () => {
	const block = { id: "calendar", reason: "It deletes notes.", at: "2027-01-10T12:00:00Z" }
	const read = (changes: object) => readBlocks({ format: 1, blocks: [{ ...block, ...changes }] })
	expect(read({}).blocks[0]).toEqual(block)
	expect(read({ versions: ["1.2.0"] }).blocks[0]?.versions).toEqual(["1.2.0"])
	expect(() => read({ versions: [] })).toThrow()
})
