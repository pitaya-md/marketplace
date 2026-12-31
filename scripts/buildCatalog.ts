import { basename, join } from "node:path"
import { readBlocks } from "./blocks"
import { buildCatalog } from "./catalog"
import { readItem } from "./item"
import { InvalidData } from "./reader"

const [folder] = process.argv.slice(2)
if (!folder) throw new Error("usage: bun run catalog <folder of the catalog branch>")

async function readItemFile(path: string) {
	const item = readItem(await Bun.file(join(folder as string, path)).json())
	if (basename(path, ".json") !== item.id) throw new InvalidData(`${path} holds "${item.id}"`)
	return item
}

const paths = await Array.fromAsync(new Bun.Glob("items/*.json").scan({ cwd: folder }))
const [items] = await Promise.all([
	Promise.all(paths.map(readItemFile)),
	Bun.file(join(folder, "blocks.json")).json().then(readBlocks),
])
await Bun.write(join(folder, "catalog.json"), `${JSON.stringify(buildCatalog(items))}\n`)
console.log(`catalog.json has ${items.length} items`)
