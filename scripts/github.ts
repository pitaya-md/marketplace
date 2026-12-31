import { repositoryPattern } from "./item"

export interface Repository {
	id: number
	fullName: string
	owner: string
	ownerId: number
}

export interface ReleaseAsset {
	name: string
	size: number
	downloads: number
	digest: string | null
}

export interface Release {
	tag: string
	publishedAt: string
	assets: ReleaseAsset[]
}

export interface Issue {
	author: string
	title: string
	body: string
}

export interface Comment {
	id: number
	author: string
	body: string
}

/** What the robot reads from GitHub. */
export interface GitHub {
	/** Follows a repository that was renamed. */
	repository(name: string): Promise<Repository | null>
	/** Published releases, without drafts and pre-releases, newest first. */
	releases(repository: string): Promise<Release[]>
	download(repository: string, tag: string, name: string, most: number): Promise<Uint8Array>
	issue(number: number): Promise<Issue>
	comments(issue: number): Promise<Comment[]>
	/** The titles of the issues that the robot opened, also of those that are closed. */
	ownIssues(robot: string): Promise<string[]>
	/** Whether a person may write in this repository, and so approve. */
	canWrite(person: string): Promise<boolean>
}

/** What only a job with permission to write does. */
export interface Writer {
	comment(issue: number, body: string): Promise<void>
	editComment(id: number, body: string): Promise<void>
	close(issue: number): Promise<void>
	open(title: string, body: string): Promise<number>
}

const pageSize = 100

// biome-ignore lint/suspicious/noExplicitAny: each caller names the fields that it reads
type Answer = any

export class GitHubApi implements GitHub, Writer {
	constructor(
		private readonly home: string,
		private readonly token: string,
	) {
		if (!repositoryPattern.test(home)) throw new Error("GITHUB_REPOSITORY must be owner/name")
	}

	static fromEnvironment(): GitHubApi {
		const { GITHUB_REPOSITORY, GITHUB_TOKEN } = process.env
		if (!GITHUB_REPOSITORY || !GITHUB_TOKEN) {
			throw new Error("GITHUB_REPOSITORY and GITHUB_TOKEN must be set")
		}
		return new GitHubApi(GITHUB_REPOSITORY, GITHUB_TOKEN)
	}

	private async call(path: string, method = "GET", body?: object): Promise<Answer | null> {
		const response = await fetch(`https://api.github.com/${path}`, {
			method,
			headers: {
				accept: "application/vnd.github+json",
				authorization: `Bearer ${this.token}`,
				"x-github-api-version": "2022-11-28",
			},
			...(body && { body: JSON.stringify(body) }),
			signal: AbortSignal.timeout(30_000),
		})
		if (response.status === 404 && method === "GET") return null
		if (!response.ok) throw new Error(`GitHub answered ${response.status} to ${method} ${path}`)
		return response.json()
	}

	private async all(path: string): Promise<Answer[]> {
		const found: Answer[] = []
		for (let page = 1; ; page++) {
			const answer = await this.call(`${path}per_page=${pageSize}&page=${page}`)
			found.push(...(answer ?? []))
			if (!answer || answer.length < pageSize) return found
		}
	}

	async repository(name: string): Promise<Repository | null> {
		const found = await this.call(`repos/${name}`)
		return (
			found &&
			!found.private && {
				id: found.id,
				fullName: found.full_name,
				owner: found.owner.login,
				ownerId: found.owner.id,
			}
		)
	}

	async releases(repository: string): Promise<Release[]> {
		const found = (await this.call(`repos/${repository}/releases?per_page=${pageSize}`)) ?? []
		return found
			.filter((release: Answer) => !release.draft && !release.prerelease)
			.map((release: Answer) => ({
				tag: release.tag_name,
				publishedAt: release.published_at,
				assets: release.assets.map((asset: Answer) => ({
					name: asset.name,
					size: asset.size,
					downloads: asset.download_count,
					digest: asset.digest ?? null,
				})),
			}))
	}

	async download(repository: string, tag: string, name: string, most: number): Promise<Uint8Array> {
		const address = `https://github.com/${repository}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(name)}`
		const response = await fetch(address, { signal: AbortSignal.timeout(60_000) })
		if (!response.ok || !response.body)
			throw new Error(`GitHub answered ${response.status} to ${address}`)
		const chunks: Uint8Array[] = []
		let size = 0
		for await (const chunk of response.body) {
			size += chunk.byteLength
			if (size > most) throw new Error(`${name} is larger than it said`)
			chunks.push(chunk)
		}
		return Buffer.concat(chunks)
	}

	async issue(number: number): Promise<Issue> {
		const issue = await this.call(`repos/${this.home}/issues/${number}`)
		if (!issue || issue.pull_request) throw new Error(`there is no issue ${number}`)
		return { author: issue.user.login, title: issue.title, body: issue.body ?? "" }
	}

	async comments(issue: number): Promise<Comment[]> {
		const found = await this.all(`repos/${this.home}/issues/${issue}/comments?`)
		return found.map((comment) => ({
			id: comment.id,
			author: comment.user?.login ?? "",
			body: comment.body ?? "",
		}))
	}

	async ownIssues(robot: string): Promise<string[]> {
		const creator = encodeURIComponent(robot)
		const found = await this.all(`repos/${this.home}/issues?state=all&creator=${creator}&`)
		return found.filter((issue) => !issue.pull_request).map((issue) => issue.title)
	}

	async canWrite(person: string): Promise<boolean> {
		const path = `repos/${this.home}/collaborators/${encodeURIComponent(person)}/permission`
		const permission = (await this.call(path))?.permission
		return permission === "admin" || permission === "write"
	}

	async comment(issue: number, body: string): Promise<void> {
		await this.call(`repos/${this.home}/issues/${issue}/comments`, "POST", { body })
	}

	async editComment(id: number, body: string): Promise<void> {
		await this.call(`repos/${this.home}/issues/comments/${id}`, "PATCH", { body })
	}

	async close(issue: number): Promise<void> {
		await this.call(`repos/${this.home}/issues/${issue}`, "PATCH", { state: "closed" })
	}

	async open(title: string, body: string): Promise<number> {
		return (await this.call(`repos/${this.home}/issues`, "POST", { title, body })).number
	}
}
