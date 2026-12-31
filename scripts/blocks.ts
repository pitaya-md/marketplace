import { idPattern, versionPattern } from "./item"
import { InvalidData, Reader } from "./reader"

export interface Block {
	id: string
	versions?: string[]
	reason: string
	at: string
}

export interface Blocks {
	format: 1
	blocks: Block[]
}

const reasonPattern = /^(?=.*\S)[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}]{1,300}$/u

function readVersion(value: unknown, path: string): string {
	if (typeof value === "string" && versionPattern.test(value)) return value
	throw new InvalidData(`${path} must be MAJOR.MINOR.PATCH`)
}

function readBlock(value: unknown, path: string): Block {
	const block = Reader.of(value, path, ["id", "versions", "reason", "at"])
	const versions = block.has("versions") ? block.list("versions", readVersion) : undefined
	if (versions?.length === 0) {
		throw new InvalidData(`${path}.versions must name a version, or be left out to block them all`)
	}
	return {
		id: block.text("id", idPattern, "the id of an item"),
		...(versions && { versions }),
		reason: block.text("reason", reasonPattern, "one line of up to 300 characters"),
		at: block.time("at"),
	}
}

export function readBlocks(value: unknown): Blocks {
	const file = Reader.of(value, "blocks", ["format", "blocks"])
	if (file.count("format") !== 1) throw new InvalidData("blocks.format must be 1")
	return { format: 1, blocks: file.list("blocks", readBlock) }
}

/** Blocking only adds: what was blocked stays blocked until someone unblocks it. */
export function addBlock(blocks: readonly Block[], added: Block): Block[] {
	const others = blocks.filter((block) => block.id !== added.id)
	const earlier = blocks.find((block) => block.id === added.id)
	if (!earlier || !added.versions) return [...others, added]
	if (!earlier.versions) return [...blocks]
	const versions = [...new Set([...earlier.versions, ...added.versions])]
	return [...others, { ...added, versions }]
}

/** Without versions, all of the item is free again. */
export function removeBlock(
	blocks: readonly Block[],
	id: string,
	versions: readonly string[],
): Block[] {
	const earlier = blocks.find((block) => block.id === id)
	if (!earlier) throw new Error(`${id} is not blocked`)
	const others = blocks.filter((block) => block.id !== id)
	if (versions.length === 0) return others
	if (!earlier.versions) {
		throw new Error(`${id} is blocked whole. Unblock it without versions, then block some of them`)
	}
	const unknown = versions.filter((version) => !earlier.versions?.includes(version))
	if (unknown.length > 0) throw new Error(`${id} ${unknown.join(", ")} is not blocked`)
	const left = earlier.versions.filter((version) => !versions.includes(version))
	return left.length > 0 ? [...others, { ...earlier, versions: left }] : others
}
