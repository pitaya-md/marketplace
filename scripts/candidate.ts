import { Refusal } from "./checks"
import type { GitHub, Release, Repository } from "./github"
import { type Item, type Kind, type ReleaseFile, readItem } from "./item"
import { permissions } from "./permissions"
import { InvalidData } from "./reader"

export interface Candidate {
	item: Item
	/** Who may publish it besides the owner of the repository. */
	publisher: string | null
}

const manifestName = "pitaya.json"
const oldestApp = "0.1.0"
const megabyte = 1024 * 1024
const mostOfManifest = megabyte
const mostOfFile = 5 * megabyte
const mostOfAll = 25 * megabyte
const mostFiles = 100
const mostNames = 5
const themeFilePattern = /\.(?:css|woff2?|ttf|otf|svg|png|jpe?g|gif|webp|avif)$/i

type Manifest = Record<string, unknown>

function parseManifest(bytes: Uint8Array): Manifest {
	try {
		const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))
		if (typeof value === "object" && value !== null && !Array.isArray(value))
			return value as Manifest
	} catch {}
	throw new Refusal("manifest", `\`${manifestName}\` is not valid JSON.`)
}

function kindOf(manifest: Manifest): Kind {
	if ("colorschemes" in manifest) return "theme"
	const isTemplate = "body" in manifest || ["note", "database"].includes(String(manifest.kind))
	return isTemplate ? "template" : "plugin"
}

/** A release has no folders, so a file is there under its name alone. */
function assetName(path: unknown, field: string): string {
	const name = typeof path === "string" ? path.split("/").at(-1) : undefined
	if (!name) throw new Refusal("manifest", `\`${field}\` in \`${manifestName}\` must name a file.`)
	return name
}

function neededFiles(kind: Kind, manifest: Manifest, release: Release): string[] {
	switch (kind) {
		case "plugin":
			return [
				assetName(manifest.main, "main"),
				...(manifest.styles === undefined ? [] : [assetName(manifest.styles, "styles")]),
			]
		case "template":
			return ["template.json"]
		case "theme": {
			const { light, dark } = (manifest.colorschemes ?? {}) as Manifest
			const brought = release.assets.map((asset) => asset.name)
			return [
				assetName(light, "colorschemes.light"),
				assetName(dark, "colorschemes.dark"),
				...brought.filter((name) => themeFilePattern.test(name)),
			]
		}
	}
}

function readPermissions(kind: Kind, manifest: Manifest): string[] {
	if (kind !== "plugin" || manifest.permissions === undefined) return []
	if (!Array.isArray(manifest.permissions))
		throw new Refusal("permissions", "`permissions` must be a list.")
	const unknown = manifest.permissions.filter((name) => !permissions.includes(name))
	if (unknown.length > 0) {
		throw new Refusal(
			"permissions",
			`\`permissions\` has names that Pitaya does not know: ${quoteAll(unknown.slice(0, mostNames))}${unknown.length > mostNames ? " and more" : ""}.`,
		)
	}
	return permissions.filter((name) => (manifest.permissions as unknown[]).includes(name))
}

/**
 * Author text as inline code, so that it cannot mention people, draw links and pictures, or pass for a
 * mark that the robot leaves in its own comments.
 */
export function quote(text: unknown): string {
	const line = String(text)
		.replace(/[`<>\p{C}\p{Zl}\p{Zp}]/gu, "")
		.slice(0, 100)
	return `\`${line || " "}\``
}

export const quoteAll = (texts: readonly unknown[]) => texts.map(quote).join(", ")

async function readFiles(
	github: GitHub,
	repository: Repository,
	release: Release,
	names: string[],
	manifest: Uint8Array,
): Promise<ReleaseFile[]> {
	const files: ReleaseFile[] = []
	let total = 0
	for (const name of new Set([manifestName, ...names])) {
		const asset = release.assets.find((asset) => asset.name === name)
		if (!asset)
			throw new Refusal("files", `The release ${quote(release.tag)} has no ${quote(name)}.`)
		if (asset.size > mostOfFile) throw new Refusal("files", `${quote(name)} is larger than 5 MB.`)
		total += asset.size
		if (total > mostOfAll) throw new Refusal("files", "The files are larger than 25 MB together.")
		if (files.length === mostFiles)
			throw new Refusal("files", `The release has more than ${mostFiles} files.`)
		const bytes =
			name === manifestName
				? manifest
				: await github.download(repository.fullName, release.tag, name, mostOfFile)
		const sha256 = new Bun.CryptoHasher("sha256").update(bytes).digest("hex")
		files.push({ name, size: bytes.byteLength, sha256 })
	}
	return files
}

/** Reads what a release says about itself. Nothing of it runs. */
export async function readCandidate(
	github: GitHub,
	repository: Repository,
	release: Release,
	request: number,
	published?: Item,
): Promise<Candidate> {
	const asset = release.assets.find((asset) => asset.name === manifestName)
	if (!asset)
		throw new Refusal("manifest", `The release ${quote(release.tag)} has no \`${manifestName}\`.`)
	if (asset.size > mostOfManifest)
		throw new Refusal("manifest", `\`${manifestName}\` is larger than 1 MB.`)
	const bytes = await github.download(
		repository.fullName,
		release.tag,
		manifestName,
		mostOfManifest,
	)
	const manifest = parseManifest(bytes)
	const kind = kindOf(manifest)
	const names = neededFiles(kind, manifest, release)
	try {
		const item = readItem({
			kind,
			id: manifest.id,
			name: kind === "theme" ? manifest.displayName : manifest.name,
			author: manifest.author,
			description: manifest.description,
			repository: repository.fullName,
			repositoryId: repository.id,
			ownerId: repository.ownerId,
			request: published?.request ?? request,
			version: manifest.version,
			tag: release.tag,
			requires: manifest.requires ?? (kind === "plugin" ? undefined : oldestApp),
			permissions: readPermissions(kind, manifest),
			files: await readFiles(github, repository, release, names, bytes),
			publishedAt: release.publishedAt,
			downloads: published?.downloads ?? 0,
			available: true,
		})
		const publisher = typeof manifest.publisher === "string" ? manifest.publisher : null
		return { item, publisher }
	} catch (error) {
		if (!(error instanceof InvalidData)) throw error
		const text = error.message.replace(/^item\.(\S+)/, "`$1`")
		throw new Refusal(
			"details",
			`${text}. It comes from \`${manifestName}\` or from the tag of the release.`,
		)
	}
}

/** Changes when any file or any field that people see changes. */
export function fingerprint(item: Item): string {
	const { downloads, ...checked } = item
	return new Bun.CryptoHasher("sha256").update(JSON.stringify(checked)).digest("hex")
}
