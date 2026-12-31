import { mkdir } from "node:fs/promises"
import { basename, join } from "node:path"
import { type Blocks, readBlocks } from "./blocks"
import { buildCatalog } from "./catalog"
import { type Item, idPattern, readItem } from "./item"
import { InvalidData } from "./reader"

const branch = "catalog"
const attempts = 5

const json = (value: unknown) => `${JSON.stringify(value, null, "\t")}\n`

/** The files of the branch `catalog`, in a folder. */
export class Store {
	constructor(private readonly folder: string) {}

	private path(id: string): string {
		if (!idPattern.test(id)) throw new InvalidData(`"${id}" is not an id`)
		return join(this.folder, "items", `${id}.json`)
	}

	async item(id: string): Promise<Item | undefined> {
		const file = Bun.file(this.path(id))
		if (!(await file.exists())) return undefined
		const item = readItem(await file.json())
		if (item.id !== id) throw new InvalidData(`items/${id}.json holds "${item.id}"`)
		return item
	}

	async items(): Promise<Item[]> {
		await mkdir(join(this.folder, "items"), { recursive: true })
		const names = await Array.fromAsync(new Bun.Glob("*.json").scan(join(this.folder, "items")))
		const items = await Promise.all(names.map((name) => this.item(basename(name, ".json"))))
		return items.filter((item) => item !== undefined)
	}

	async blocks(): Promise<Blocks> {
		return readBlocks(await Bun.file(join(this.folder, "blocks.json")).json())
	}

	async writeItem(item: Item): Promise<void> {
		await Bun.write(this.path(item.id), json(readItem(item)))
	}

	async writeBlocks(blocks: Blocks): Promise<void> {
		await Bun.write(join(this.folder, "blocks.json"), json(readBlocks(blocks)))
	}

	async writeCatalog(): Promise<number> {
		const [items] = await Promise.all([this.items(), this.blocks()])
		await Bun.write(join(this.folder, "catalog.json"), `${JSON.stringify(buildCatalog(items))}\n`)
		return items.length
	}

	private async git(...words: string[]): Promise<{ ok: boolean; text: string }> {
		const run = Bun.spawn(["git", ...words], {
			cwd: this.folder,
			stdout: "pipe",
			stderr: "inherit",
		})
		const text = await new Response(run.stdout).text()
		return { ok: (await run.exited) === 0, text }
	}

	private async mustGit(...words: string[]): Promise<string> {
		const { ok, text } = await this.git(...words)
		if (!ok) throw new Error(`git ${words[0]} failed`)
		return text
	}

	/**
	 * Commits what `change` writes and pushes it. Other runs push too, so `change` starts again from
	 * the newest files when one of them was faster.
	 */
	async save<T>(message: string, change: () => Promise<T>): Promise<T> {
		for (let attempt = 1; attempt <= attempts; attempt++) {
			await this.mustGit("fetch", "--quiet", "origin", branch)
			await this.mustGit("checkout", "--quiet", "--force", "-B", branch, "FETCH_HEAD")
			await this.mustGit("clean", "--quiet", "--force", "-d")
			const result = await change()
			await this.writeCatalog()
			await this.mustGit("add", "--all")
			if (!(await this.mustGit("status", "--porcelain"))) return result
			await this.mustGit("commit", "--quiet", "--message", message)
			if ((await this.git("push", "--quiet", "origin", `HEAD:refs/heads/${branch}`)).ok)
				return result
			await Bun.sleep(Math.random() * 1000 * attempt)
		}
		throw new Error(`the branch ${branch} changed ${attempts} times meanwhile`)
	}
}
