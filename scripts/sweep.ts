import { readCandidate } from "./candidate"
import { Refusal } from "./checks"
import type { GitHub, Release } from "./github"
import { type Item, isNewer } from "./item"
import type { Found } from "./publish"
import { newest } from "./request"

const workers = 8

function hasTheFiles(release: Release | undefined, item: Item): boolean {
	return item.files.every((file) => {
		const asset = release?.assets.find((asset) => asset.name === file.name)
		const digest = asset?.digest ?? `sha256:${file.sha256}`
		return asset?.size === file.size && digest === `sha256:${file.sha256}`
	})
}

/** An app downloads this file once for each installation. */
function countDownloads(releases: readonly Release[]): number {
	const manifests = releases.flatMap((release) =>
		release.assets.filter((asset) => asset.name === "pitaya.json"),
	)
	return manifests.reduce((sum, asset) => sum + asset.downloads, 0)
}

export async function look(github: GitHub, item: Item): Promise<Found> {
	const { id } = item
	const repository = await github.repository(item.repository)
	if (repository?.id !== item.repositoryId) {
		return { id, repository: item.repository, downloads: item.downloads, available: false }
	}
	const releases = await github.releases(repository.fullName)
	const found: Found = {
		id,
		repository: repository.fullName,
		ownerId: repository.ownerId,
		downloads: Math.max(item.downloads, countDownloads(releases)),
		available: hasTheFiles(
			releases.find((release) => release.tag === item.tag),
			item,
		),
	}
	const last = newest(releases)
	if (!last || !isNewer(last.tag.replace(/^v/, ""), item.version)) return found
	try {
		const { item: next } = await readCandidate(github, repository, last, item.request, item)
		if (next.id !== id)
			throw new Refusal("details", "`id` in `pitaya.json` changed, and it never can.")
		return { ...found, next }
	} catch (error) {
		if (!(error instanceof Refusal)) throw error
		return { ...found, refusal: { tag: last.tag, reason: error.message } }
	}
}

/** An item that could not be looked at is left as it is until the next hour. */
export async function sweep(github: GitHub, items: readonly Item[]): Promise<Found[]> {
	const [found, waiting]: [Found[], Item[]] = [[], [...items]]
	const work = async () => {
		for (let item = waiting.pop(); item; item = waiting.pop()) {
			try {
				found.push(await look(github, item))
			} catch (error) {
				console.warn(`${item.id}: ${error}`)
			}
		}
	}
	await Promise.all(Array.from({ length: workers }, work))
	if (items.length > 0 && found.length === 0) throw new Error("no item could be looked at")
	return found
}
