import { type Candidate, quote, readCandidate } from "./candidate"
import { type ReadCheck, Refusal } from "./checks"
import type { GitHub, Issue, Release, Repository } from "./github"
import { type Item, isNewer, repositoryPattern, versionPattern } from "./item"

const repositoryField = /^### Repository\s+(?:https:\/\/github\.com\/)?(\S+?)(?:\.git)?\/?\s*$/m

/** The repository that a request names, whether the form or `pitaya publish` wrote it. */
export function repositoryOf(issue: Issue): string {
	const name = repositoryField.exec(issue.body.replaceAll("\r", ""))?.[1]
	if (name && repositoryPattern.test(name)) return name
	throw new Refusal("repository", "The request does not name a repository, such as `owner/name`.")
}

const isSame = (one: string, other: string) => one.toLowerCase() === other.toLowerCase()

/** Who already published an id keeps it, so only the first request needs the owner. */
export function mayPublish(
	author: string,
	repository: Repository,
	{ publisher }: Candidate,
): boolean {
	return isSame(author, repository.owner) || (publisher !== null && isSame(author, publisher))
}

const versionOf = (release: Release) => release.tag.replace(/^v/, "")

/** By its version, because the order of GitHub follows the dates of commits. */
export function newest(releases: readonly Release[]): Release | undefined {
	return releases
		.filter((release) => versionPattern.test(versionOf(release)))
		.toSorted((one, other) => (isNewer(versionOf(one), versionOf(other)) ? -1 : 1))[0]
}

/** What the job without permissions hands to the one that writes. */
export type Checked = { item: Item } | { refusal: { check: ReadCheck; reason: string } }

async function readRequest(
	github: GitHub,
	number: number,
	itemOf: (id: string) => Promise<Item | undefined>,
): Promise<Item> {
	const issue = await github.issue(number)
	const name = repositoryOf(issue)
	const repository = await github.repository(name)
	if (!repository) throw new Refusal("repository", `${quote(name)} is not a public repository.`)
	const releases = await github.releases(repository.fullName)
	const release = newest(releases)
	if (!release) {
		throw new Refusal("release", `${quote(name)} has no release with a tag such as \`v1.0.0\`.`)
	}
	const candidate = await readCandidate(github, repository, release, number)
	const published = await itemOf(candidate.item.id)
	const isKnown = published?.repositoryId === repository.id
	if (!isKnown && !mayPublish(issue.author, repository, candidate)) {
		throw new Refusal(
			"publisher",
			`Only the owner of ${quote(repository.fullName)} can ask for this. In an organization, write \`"publisher": ${quote(issue.author).replaceAll("`", '"')}\` in \`pitaya.json\` and make a new release.`,
		)
	}
	return isKnown && published
		? { ...candidate.item, request: published.request, downloads: published.downloads }
		: candidate.item
}

export async function checkRequest(...request: Parameters<typeof readRequest>): Promise<Checked> {
	try {
		return { item: await readRequest(...request) }
	} catch (error) {
		if (error instanceof Refusal) return { refusal: { check: error.check, reason: error.message } }
		throw error
	}
}
