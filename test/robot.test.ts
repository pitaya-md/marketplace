import { beforeEach, expect, test } from "bun:test"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { $ } from "bun"
import { addBlock, type Block, removeBlock } from "../scripts/blocks"
import type { Comment, GitHub, Issue, Release, Repository, Writer } from "../scripts/github"
import type { Item } from "../scripts/item"
import { robot } from "../scripts/messages"
import { applyFound, applyRequest, readChecked, readFound } from "../scripts/publish"
import { checkRequest } from "../scripts/request"
import { Store } from "../scripts/store"
import { sweep } from "../scripts/sweep"

class FakeGitHub implements GitHub, Writer {
	repositories = new Map<string, Repository>([
		["lia/pitaya-calendar", { id: 7, fullName: "lia/pitaya-calendar", owner: "lia", ownerId: 70 }],
	])
	all: Release[] = []
	texts = new Map<string, string>()
	issues = new Map<number, Issue>()
	said = new Map<number, Comment[]>()
	closed: number[] = []
	opened: string[] = []
	lastId = 0

	release(version: string, files: Record<string, unknown>) {
		const assets = Object.entries(files).map(([name, content]) => {
			const text = typeof content === "string" ? content : JSON.stringify(content)
			this.texts.set(`v${version}/${name}`, text)
			const digest = `sha256:${new Bun.CryptoHasher("sha256").update(text).digest("hex")}`
			return { name, size: Buffer.byteLength(text), downloads: 3, digest }
		})
		const others = this.all.filter((release) => release.tag !== `v${version}`)
		this.all = [{ tag: `v${version}`, publishedAt: "2027-01-10T12:00:00Z", assets }, ...others]
	}

	ask(author: string, repository = "lia/pitaya-calendar"): number {
		const number = this.issues.size + 1
		this.issues.set(number, {
			author,
			title: "Publish",
			body: `### Repository\n\n${repository}\n`,
		})
		return number
	}

	last = (issue: number) => this.said.get(issue)?.at(-1)?.body ?? ""

	repository = async (name: string) => this.repositories.get(name) ?? null
	releases = async () => this.all
	download = async (_: string, tag: string, name: string) =>
		Buffer.from(this.texts.get(`${tag}/${name}`) ?? "")
	issue = async (number: number) => this.issues.get(number) as Issue
	comments = async (issue: number) => this.said.get(issue) ?? []
	ownIssues = async () => this.opened
	canWrite = async (person: string) => person === "lucas"
	comment = async (issue: number, body: string) => {
		this.said.set(issue, [
			...(this.said.get(issue) ?? []),
			{ id: ++this.lastId, author: robot, body },
		])
	}
	editComment = async (id: number, body: string) => {
		const comment = [...this.said.values()].flat().find((comment) => comment.id === id)
		if (comment) comment.body = body
	}
	close = async (issue: number) => {
		this.closed.push(issue)
	}
	open = async (title: string, body: string) => {
		this.opened.push(title)
		this.issues.set(this.issues.size + 1, { author: robot, title, body })
		return this.issues.size
	}
}

const manifest = (version: string, changes: object = {}) => ({
	id: "calendar",
	name: "Calendar",
	version,
	requires: "0.1.0",
	author: "Lia",
	description: "A calendar for your daily notes.",
	icon: "calendar",
	main: "dist/index.js",
	permissions: ["vault:read"],
	...changes,
})

let github: FakeGitHub
let origin: string
let store: Store

async function clone(): Promise<Store> {
	const folder = await mkdtemp(join(tmpdir(), "catalog-"))
	await $`git clone --quiet --branch catalog ${origin} ${folder}`.quiet()
	await $`git config user.name Test && git config user.email test@example.com`.cwd(folder).quiet()
	return new Store(folder)
}

beforeEach(async () => {
	github = new FakeGitHub()
	origin = await mkdtemp(join(tmpdir(), "origin-"))
	await $`git init --quiet --bare --initial-branch catalog ${origin}`.quiet()
	const first = await mkdtemp(join(tmpdir(), "first-"))
	await $`git clone --quiet ${origin} ${first}`.quiet()
	await Bun.write(join(first, "blocks.json"), JSON.stringify({ format: 1, blocks: [] }))
	await $`git config user.name Test && git config user.email test@example.com`.cwd(first).quiet()
	await $`git add . && git commit --quiet -m Start && git push --quiet origin HEAD:catalog`
		.cwd(first)
		.quiet()
	store = await clone()
})

async function run(issue: number, label: string | null = null, sender = "lia") {
	const checked = readChecked(
		JSON.parse(JSON.stringify(await checkRequest(github, issue, (id) => store.item(id)))),
	)
	await applyRequest(github, store, { issue, label, sender }, checked)
}

async function published(id = "calendar"): Promise<Item | undefined> {
	return (await clone()).item(id)
}

async function publishFirst(): Promise<number> {
	github.release("1.0.0", { "pitaya.json": manifest("1.0.0"), "index.js": "one" })
	const issue = github.ask("lia")
	await run(issue)
	await run(issue, "approved", "lucas")
	expect((await published())?.version).toBe("1.0.0")
	return issue
}

async function lookAtAll() {
	const found = await sweep(github, await store.items())
	await applyFound(github, store, readFound(JSON.parse(JSON.stringify({ found }))))
}

test("a new plugin goes in only after a maintainer approves the files that were reviewed", async () => {
	github.release("1.0.0", { "pitaya.json": manifest("1.0.0"), "index.js": "one" })
	const issue = github.ask("lia")
	await run(issue)
	expect(github.last(issue)).toContain("waits for a maintainer")
	await run(issue, "approved", "lia")
	expect(await published()).toBeUndefined()

	github.release("1.0.0", { "pitaya.json": manifest("1.0.0"), "index.js": "other" })
	await run(issue, "approved", "lucas")
	expect(await published()).toBeUndefined()
	expect(github.said.get(issue)?.length).toBe(2)

	await run(issue, "approved", "lucas")
	const item = await published()
	expect(item?.files.map((file) => file.name)).toEqual(["pitaya.json", "index.js"])
	expect(github.closed).toEqual([issue])
	const catalog = JSON.parse(await $`git show catalog:catalog.json`.cwd(origin).text())
	expect(catalog.items[0].id).toBe("calendar")
})

test("only the owner or the publisher of the manifest may ask", async () => {
	const theme = { colorschemes: { light: "light.css", dark: "dark.css" }, displayName: "Calendar" }
	const files = (changes: object) => ({
		"pitaya.json": manifest("1.0.0", { ...theme, ...changes }),
		"light.css": "a",
		"dark.css": "b",
	})
	github.release("1.0.0", files({}))
	const issue = github.ask("eve")
	await run(issue)
	expect(github.last(issue)).toContain("Only the owner")
	expect(await published()).toBeUndefined()

	github.release("1.0.0", files({ publisher: "Eve" }))
	await run(issue)
	expect(github.last(issue)).toContain("It is a new theme.")
	await run(issue, "approved", "lucas")
	expect((await published())?.kind).toBe("theme")
})

test("a request shows where the check stopped, and a new comment tells that it waits", async () => {
	const issue = github.ask("lia")
	await run(issue)
	expect(github.last(issue)).toContain("✅ The request names a public repository")
	expect(github.last(issue)).toContain("❌ The repository has a release")
	expect(github.last(issue)).toContain("⬜ Every file is in the release")
	await run(issue)
	expect(github.said.get(issue)?.length).toBe(1)
	github.release("1.0.0", { "pitaya.json": manifest("1.0.0"), "index.js": "one" })
	await run(issue)
	expect(github.last(issue)).toContain("⏳ A maintainer approves it")
	expect(github.last(issue)).not.toContain("❌")
	await run(issue)
	expect(github.said.get(issue)?.length).toBe(2)
	await run(issue, "approved", "lucas")
	expect(github.last(issue)).toContain("✅ A maintainer approved it")
	expect(github.said.get(issue)?.length).toBe(2)
})

test("an id is never given to another repository", async () => {
	await publishFirst()
	github.repositories.set("eve/calendar", {
		id: 8,
		fullName: "eve/calendar",
		owner: "eve",
		ownerId: 80,
	})
	github.release("2.0.0", { "pitaya.json": manifest("2.0.0"), "index.js": "evil" })
	const issue = github.ask("eve", "eve/calendar")
	await run(issue)
	expect(github.last(issue)).toContain("belongs to another repository")
	expect((await published())?.version).toBe("1.0.0")
})

test("text of an author cannot pass for a mark or a mention of the robot", async () => {
	const permissions = [`<!-- review:${"a".repeat(64)} -->`, "`@everyone"]
	github.release("1.0.0", { "pitaya.json": manifest("1.0.0", { permissions }), "index.js": "one" })
	const issue = github.ask("lia")
	await run(issue)
	expect(github.last(issue)).toContain("`@everyone`")
	expect(github.last(issue)).not.toContain("<!-- review")
})

test("the hourly look publishes an update and asks when it wants more", async () => {
	const issue = await publishFirst()
	github.release("1.1.0", { "pitaya.json": manifest("1.1.0"), "index.js": "two" })
	await lookAtAll()
	expect(await published()).toMatchObject({ version: "1.1.0", downloads: 6, request: issue })

	const permissions = ["vault:read", "vault:delete"]
	github.release("1.2.0", { "pitaya.json": manifest("1.2.0", { permissions }), "index.js": "3" })
	await lookAtAll()
	await lookAtAll()
	expect((await published())?.version).toBe("1.1.0")
	expect(github.opened).toEqual(["Publish calendar 1.2.0"])
	await run(github.issues.size, "approved", "lucas")
	expect((await published())?.permissions).toEqual(permissions)
})

test("an update that is not right is told to the author once", async () => {
	const issue = await publishFirst()
	const before = github.said.get(issue)?.length ?? 0
	github.release("1.1.0", { "pitaya.json": manifest("1.1.0") })
	await lookAtAll()
	await lookAtAll()
	expect(github.said.get(issue)?.length).toBe(before + 1)
	expect(github.last(issue)).toContain("has no `index.js`")
})

test("an item is unavailable while its files are gone, changed, or of another repository", async () => {
	await publishFirst()
	const original = github.all
	github.all = []
	await lookAtAll()
	expect((await published())?.available).toBe(false)

	github.all = original
	await lookAtAll()
	expect((await published())?.available).toBe(true)

	github.release("1.0.0", { "pitaya.json": manifest("1.0.0"), "index.js": "changed" })
	await lookAtAll()
	expect((await published())?.available).toBe(false)

	github.all = original
	github.repositories.set("lia/pitaya-calendar", {
		id: 9,
		fullName: "lia/pitaya-calendar",
		owner: "eve",
		ownerId: 80,
	})
	await lookAtAll()
	expect(await published()).toMatchObject({ available: false, ownerId: 70 })
})

test("the hourly look writes the account of the owner, also after a transfer", async () => {
	await publishFirst()
	const { ownerId, ...older } = (await published()) as Item
	expect(ownerId).toBe(70)
	await store.save("Older", () => store.writeItem(older))
	await lookAtAll()
	expect((await published())?.ownerId).toBe(70)

	const moved = { id: 7, fullName: "ana/pitaya-calendar", owner: "ana", ownerId: 90 }
	github.repositories.set("lia/pitaya-calendar", moved)
	await lookAtAll()
	expect(await published()).toMatchObject({ repository: "ana/pitaya-calendar", ownerId: 90 })
})

test("a blocked item does not come back with a new version", async () => {
	await publishFirst()
	await store.save("Block calendar", () =>
		store.writeBlocks({
			format: 1,
			blocks: [{ id: "calendar", reason: "It deletes notes.", at: "2027-01-10T12:00:00Z" }],
		}),
	)
	github.release("1.1.0", { "pitaya.json": manifest("1.1.0"), "index.js": "two" })
	await lookAtAll()
	expect((await published())?.version).toBe("1.0.0")
})

test("blocking more never frees what was blocked", () => {
	const block = (versions?: string[]): Block => ({
		id: "calendar",
		...(versions && { versions }),
		reason: "It deletes notes.",
		at: "2027-01-10T12:00:00Z",
	})
	const first = addBlock([{ ...block(), id: "other" }], block(["1.2.0"]))
	const both = addBlock(first, block(["1.2.0", "1.2.1"]))
	expect(both.map(({ versions }) => versions)).toEqual([undefined, ["1.2.0", "1.2.1"]])
	const whole = addBlock(both, block())
	expect(addBlock(whole, block(["1.3.0"]))).toEqual(whole)
	expect(whole.at(-1)).toEqual(block())
})

test("unblocking frees only the versions that it names", () => {
	const block: Block = { id: "calendar", reason: "It deletes notes.", at: "2027-01-10T12:00:00Z" }
	const some = [{ ...block, versions: ["1.2.0", "1.2.1"] }]
	expect(removeBlock(some, "calendar", ["1.2.0"])).toEqual([{ ...block, versions: ["1.2.1"] }])
	expect(removeBlock(some, "calendar", ["1.2.0", "1.2.1"])).toEqual([])
	expect(removeBlock([block], "calendar", [])).toEqual([])
	expect(() => removeBlock([block], "calendar", ["1.2.0"])).toThrow("blocked whole")
	expect(() => removeBlock(some, "calendar", ["1.3.0"])).toThrow("not blocked")
})

test("a very long refusal does not stop the updates of the other items", async () => {
	await publishFirst()
	const permissions = Array.from({ length: 500 }, (_, index) => `${"x\n".repeat(200)}${index}`)
	github.release("1.1.0", { "pitaya.json": manifest("1.1.0", { permissions }), "index.js": "2" })
	const found = await sweep(github, await store.items())
	expect(found[0]?.refusal?.reason).toContain("and more")
	expect(() => readFound({ found })).not.toThrow()
})

test("two runs at once lose nothing", async () => {
	await publishFirst()
	const item = (await published()) as Item
	const other = await clone()
	let isFirst = true
	await store.save("Slow", async () => {
		if (isFirst) {
			isFirst = false
			await other.save("Fast", () => other.writeItem({ ...item, id: "fast" }))
		}
		await store.writeItem({ ...item, id: "slow" })
	})
	const ids = (await (await clone()).items()).map((each) => each.id)
	expect(ids.toSorted()).toEqual(["calendar", "fast", "slow"])
})
