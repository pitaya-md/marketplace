import { InvalidData, Reader } from "./reader"

export const kinds = ["plugin", "theme", "template"] as const
export type Kind = (typeof kinds)[number]

export interface ReleaseFile {
	name: string
	size: number
	sha256: string
}

export interface Item {
	kind: Kind
	id: string
	name: string
	author: string
	description: string
	repository: string
	repositoryId: number
	/** Items published before this field get it at the next hourly look. */
	ownerId?: number
	request: number
	version: string
	tag: string
	requires: string
	permissions: string[]
	files: ReleaseFile[]
	publishedAt: string
	downloads: number
	available: boolean
}

const fields = [
	"kind",
	"id",
	"name",
	"author",
	"description",
	"repository",
	"repositoryId",
	"ownerId",
	"request",
	"version",
	"tag",
	"requires",
	"permissions",
	"files",
	"publishedAt",
	"downloads",
	"available",
] as const satisfies readonly (keyof Item)[]

export const idPattern = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/
export const versionPattern = /^(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})$/
export const repositoryPattern =
	/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/
const tagPattern = /^v?\d+\.\d+\.\d+$/
const fileNamePattern = /^(?!\.)[A-Za-z0-9._-]{1,200}$/
const digestPattern = /^[0-9a-f]{64}$/
const permissionPattern = /^[a-z]+(?::[a-z]+)?$/
const line = (most: number) =>
	new RegExp(`^(?=.*\\S)[^\\p{Cc}\\p{Cf}\\p{Zl}\\p{Zp}]{1,${most}}$`, "u")
const shortLine = line(80)
const longLine = line(300)

function readFile(value: unknown, path: string): ReleaseFile {
	const file = Reader.of(value, path, ["name", "size", "sha256"])
	return {
		name: file.text("name", fileNamePattern, "the name of a file of the release"),
		size: file.count("size"),
		sha256: file.text("sha256", digestPattern, "a SHA-256 in lowercase"),
	}
}

function readPermission(value: unknown, path: string): string {
	if (typeof value === "string" && permissionPattern.test(value)) return value
	throw new InvalidData(`${path} must be a permission`)
}

export function readItem(value: unknown): Item {
	const item = Reader.of(value, "item", fields)
	const read: Item = {
		kind: item.oneOf("kind", kinds),
		id: item.text("id", idPattern, "lowercase letters, digits and hyphens"),
		name: item.text("name", shortLine, "one line of up to 80 characters"),
		author: item.text("author", shortLine, "one line of up to 80 characters"),
		description: item.text("description", longLine, "one line of up to 300 characters"),
		repository: item.text("repository", repositoryPattern, "owner/name"),
		repositoryId: item.count("repositoryId"),
		...(item.has("ownerId") && { ownerId: item.count("ownerId") }),
		request: item.count("request"),
		version: item.text("version", versionPattern, "MAJOR.MINOR.PATCH"),
		tag: item.text("tag", tagPattern, "the version, with or without a v"),
		requires: item.text("requires", versionPattern, "MAJOR.MINOR.PATCH"),
		permissions: item.list("permissions", readPermission),
		files: item.list("files", readFile),
		publishedAt: item.time("publishedAt"),
		downloads: item.count("downloads"),
		available: item.flag("available"),
	}
	if (read.tag.replace(/^v/, "") !== read.version) {
		throw new InvalidData("item.tag must be the tag of item.version")
	}
	if (read.files.length === 0) throw new InvalidData("item.files must not be empty")
	if (new Set(read.files.map((file) => file.name)).size !== read.files.length) {
		throw new InvalidData("item.files has two files of the same name")
	}
	return read
}

export function isNewer(version: string, other: string): boolean {
	const [parts, others] = [version, other].map((each) => each.split(".").map(Number))
	for (const [index, part] of (parts ?? []).entries()) {
		const difference = part - (others?.[index] ?? 0)
		if (difference !== 0) return difference > 0
	}
	return false
}
