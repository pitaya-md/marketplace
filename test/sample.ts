import type { Item } from "../scripts/item"

export const sample = (changes: Partial<Item> = {}): Item => ({
	kind: "plugin",
	id: "calendar",
	name: "Calendar",
	author: "Lia",
	description: "A calendar for your daily notes.",
	repository: "lia/pitaya-calendar",
	repositoryId: 7,
	request: 1,
	version: "1.2.0",
	tag: "v1.2.0",
	requires: "0.1.0",
	permissions: ["vault:read"],
	files: [{ name: "pitaya.json", size: 412, sha256: "a".repeat(64) }],
	publishedAt: "2027-01-10T12:00:00Z",
	downloads: 0,
	available: true,
	...changes,
})
