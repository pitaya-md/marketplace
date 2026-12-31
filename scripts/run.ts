import { Refusal } from "./candidate"
import { GitHubApi } from "./github"
import { applyFound, applyRequest, type Checked, readChecked, readFound } from "./publish"
import { readRequest } from "./request"
import { Store } from "./store"
import { sweep } from "./sweep"

function need(name: string): string {
	const value = process.env[name]
	if (!value) throw new Error(`${name} must be set`)
	return value
}

const github = GitHubApi.fromEnvironment()
const store = new Store(need("CATALOG"))
const resultFile = need("RESULT")
const readResult = () => Bun.file(resultFile).json()
const issueNumber = () => {
	const number = Number(need("ISSUE"))
	if (!Number.isSafeInteger(number) || number < 1) throw new Error("ISSUE must be a number")
	return number
}

async function checkRequest(): Promise<Checked> {
	try {
		return { item: await readRequest(github, issueNumber(), (id) => store.item(id)) }
	} catch (error) {
		if (error instanceof Refusal) return { refusal: error.message }
		throw error
	}
}

const steps: Record<string, () => Promise<unknown>> = {
	"check-request": async () => Bun.write(resultFile, JSON.stringify(await checkRequest())),
	"apply-request": async () => {
		const event = {
			issue: issueNumber(),
			label: process.env.LABEL || null,
			sender: need("SENDER"),
		}
		await applyRequest(github, store, event, readChecked(await readResult()))
	},
	"check-items": async () => {
		const found = await sweep(github, await store.items())
		await Bun.write(resultFile, JSON.stringify({ found }))
	},
	"apply-items": async () => applyFound(github, store, readFound(await readResult())),
}

const step = steps[process.argv[2] ?? ""]
if (!step) throw new Error(`usage: bun scripts/run.ts <${Object.keys(steps).join(" | ")}>`)
await step()
