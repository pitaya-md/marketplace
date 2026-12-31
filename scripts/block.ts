import { addBlock, type Block, removeBlock } from "./blocks"
import { Store } from "./store"

const { CATALOG, ACTION, ID, VERSIONS, REASON } = process.env
if (!CATALOG || !ID) throw new Error("CATALOG and ID must be set")
if (ACTION !== "block" && ACTION !== "unblock") throw new Error("ACTION must be block or unblock")

const store = new Store(CATALOG)
const versions = (VERSIONS ?? "").split(/[\s,]+/).filter(Boolean)

await store.save(`${ACTION === "block" ? "Block" : "Unblock"} ${ID}`, async () => {
	if (!(await store.item(ID))) throw new Error(`there is no item ${ID}`)
	const { format, blocks } = await store.blocks()
	const block: Block = {
		id: ID,
		...(versions.length > 0 && { versions }),
		reason: REASON ?? "",
		at: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
	}
	await store.writeBlocks({
		format,
		blocks: ACTION === "block" ? addBlock(blocks, block) : removeBlock(blocks, ID, versions),
	})
})
console.log(`${ACTION}ed ${ID}`)
