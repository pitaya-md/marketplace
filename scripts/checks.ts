/** In the order in which they run. When one fails, those after it did not run. */
export const readChecks = [
	"repository",
	"release",
	"manifest",
	"permissions",
	"files",
	"details",
	"publisher",
] as const

export const listChecks = ["block", "id", "version"] as const

export type ReadCheck = (typeof readChecks)[number]
export type ListCheck = (typeof listChecks)[number]
export type Check = ReadCheck | ListCheck

export const checks: readonly Check[] = [...readChecks, ...listChecks]

/** What each check makes sure of, as people read it. */
export const meaning: Record<Check, string> = {
	repository: "The request names a public repository",
	release: "The repository has a release with a version",
	manifest: "`pitaya.json` is in the release and names its files",
	permissions: "Pitaya knows every permission that it asks for",
	files: "Every file is in the release, within the size limits",
	details: "The name, the version, and the other fields are right",
	publisher: "The person who asks may publish it",
	block: "No maintainer blocked it",
	id: "The id is free, or belongs to this repository",
	version: "The version is newer than the one in the Marketplace",
}

/** What the person who made a release has to fix. The robot answers with these words. */
export class Refusal extends Error {
	constructor(
		readonly check: ReadCheck,
		message: string,
	) {
		super(message)
	}
}
