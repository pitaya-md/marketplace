import { type Item, isNewer } from "./item"

export type Decision =
	| { outcome: "publish" }
	| { outcome: "review"; reasons: string[] }
	| { outcome: "refuse"; reason: string }

const refuse = (reason: string): Decision => ({ outcome: "refuse", reason })

export function decide(published: Item | undefined, next: Item): Decision {
	if (!published) {
		return next.kind === "plugin"
			? { outcome: "review", reasons: ["It is a new plugin."] }
			: { outcome: "publish" }
	}
	if (published.id !== next.id) return refuse("The id of an item cannot change.")
	if (published.repositoryId !== next.repositoryId) {
		return refuse(`The id "${next.id}" belongs to another repository.`)
	}
	if (published.kind !== next.kind) return refuse(`"${next.id}" is a ${published.kind}.`)
	if (!isNewer(next.version, published.version)) {
		return refuse(`Version ${next.version} is not newer than ${published.version}.`)
	}
	const added = next.permissions.filter((each) => !published.permissions.includes(each))
	return added.length > 0
		? { outcome: "review", reasons: [`It asks for new permissions: ${added.join(", ")}.`] }
		: { outcome: "publish" }
}
