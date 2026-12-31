import type { ListCheck } from "./checks"
import { type Item, isNewer } from "./item"

export type Decision =
	| { outcome: "publish" }
	| { outcome: "review"; reasons: string[] }
	| { outcome: "refuse"; check: ListCheck; reason: string }

const refuse = (check: ListCheck, reason: string): Decision => ({
	outcome: "refuse",
	check,
	reason,
})

export function decide(published: Item | undefined, next: Item): Decision {
	if (!published) {
		return { outcome: "review", reasons: [`It is a new ${next.kind}.`] }
	}
	if (published.id !== next.id) return refuse("id", "The id of an item cannot change.")
	if (published.repositoryId !== next.repositoryId) {
		return refuse("id", `The id "${next.id}" belongs to another repository.`)
	}
	if (published.kind !== next.kind) return refuse("id", `"${next.id}" is a ${published.kind}.`)
	if (!isNewer(next.version, published.version)) {
		return refuse("version", `Version ${next.version} is not newer than ${published.version}.`)
	}
	const added = next.permissions.filter((each) => !published.permissions.includes(each))
	return added.length > 0
		? { outcome: "review", reasons: [`It asks for new permissions: ${added.join(", ")}.`] }
		: { outcome: "publish" }
}
