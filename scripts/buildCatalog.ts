import { Store } from "./store"

const [folder] = process.argv.slice(2)
if (!folder) throw new Error("usage: bun run catalog <folder of the catalog branch>")
console.log(`catalog.json has ${await new Store(folder).writeCatalog()} items`)
