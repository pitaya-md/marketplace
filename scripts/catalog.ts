import type { Item } from "./item"
import { InvalidData } from "./reader"

export type Entry = Omit<Item, "repositoryId" | "request">

export interface Catalog {
	format: 1
	items: Entry[]
}

export function buildCatalog(items: readonly Item[]): Catalog {
	const ids = new Set(items.map((item) => item.id))
	if (ids.size !== items.length) throw new InvalidData("two items have the same id")
	const sorted = items.toSorted((one, other) => (one.id < other.id ? -1 : 1))
	return { format: 1, items: sorted.map(({ repositoryId, request, ...entry }) => entry) }
}
