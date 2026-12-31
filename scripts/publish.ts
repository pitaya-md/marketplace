import type { GitHub, Writer } from "./github"
import { type Item, readItem } from "./item"
import {
	approval,
	publishedText,
	refusalText,
	requestBody,
	requestTitle,
	reviewText,
	robot,
	updateRefusalText,
	wasRefused,
	wasReviewed,
} from "./messages"
import { decide } from "./publication"
import { InvalidData, Reader } from "./reader"
import type { Store } from "./store"

/** What the job without permissions hands to the one that writes. */
export type Checked = { item: Item } | { refusal: string }

export interface Event {
	issue: number
	/** The label that was added now, if that is what happened. */
	label: string | null
	sender: string
}

export function readChecked(value: unknown): Checked {
	const checked = Reader.of(value, "result", ["item", "refusal"])
	return checked.has("item")
		? { item: readItem((value as { item: unknown }).item) }
		: { refusal: checked.text("refusal", /^.{1,1000}$/u, "one line of text") }
}

async function isBlocked(store: Store, item: Item): Promise<boolean> {
	const { blocks } = await store.blocks()
	return blocks.some(
		({ id, versions }) => id === item.id && (!versions || versions.includes(item.version)),
	)
}

/** Decides with the list as it is now, and writes the item when nothing speaks against it. */
async function publish(store: Store, item: Item, isApproved: boolean) {
	if (await isBlocked(store, item)) {
		return { outcome: "refuse", reason: "A maintainer blocked it." } as const
	}
	const decision = decide(await store.item(item.id), item)
	if (decision.outcome === "refuse" || (decision.outcome === "review" && !isApproved)) {
		return decision
	}
	await store.writeItem(item)
	return { outcome: "publish" } as const
}

async function hasSameRepository(github: GitHub, item: Item): Promise<boolean> {
	return (await github.repository(item.repository))?.id === item.repositoryId
}

export async function applyRequest(
	github: GitHub & Writer,
	store: Store,
	event: Event,
	checked: Checked,
): Promise<void> {
	if ("refusal" in checked) return github.comment(event.issue, refusalText(checked.refusal))
	const { item } = checked
	if (!(await hasSameRepository(github, item))) throw new InvalidData("the repository changed")
	const isApproved =
		event.label === approval &&
		(await github.canWrite(event.sender)) &&
		wasReviewed(await github.comments(event.issue), item)
	const message = `Publish ${item.id} ${item.version}`
	const decision = await store.save(message, () => publish(store, item, isApproved))
	switch (decision.outcome) {
		case "publish":
			await github.comment(event.issue, publishedText(item))
			return github.close(event.issue)
		case "review":
			return github.comment(event.issue, reviewText(item, decision.reasons))
		case "refuse":
			return github.comment(event.issue, refusalText(decision.reason))
	}
}

/** What the hourly look found about one item. */
export interface Found {
	id: string
	repository: string
	downloads: number
	available: boolean
	next?: Item
	refusal?: { tag: string; reason: string }
}

export function readFound(value: unknown): Found[] {
	return Reader.of(value, "result", ["found"]).list("found", (each, path) => {
		const names = ["id", "repository", "downloads", "available", "next", "refusal"]
		const found = Reader.of(each, path, names)
		const { next, refusal } = each as { next?: unknown; refusal?: unknown }
		const read: Found = {
			id: found.text("id", /^[a-z0-9-]+$/, "an id"),
			repository: found.text("repository", /^[\w.-]+\/[\w.-]+$/, "owner/name"),
			downloads: found.count("downloads"),
			available: found.flag("available"),
		}
		if (next !== undefined) read.next = readItem(next)
		if (refusal !== undefined) {
			const fields = Reader.of(refusal, `${path}.refusal`, ["tag", "reason"])
			read.refusal = {
				tag: fields.text("tag", /^[\w.-]{1,40}$/, "a tag"),
				reason: fields.text("reason", /^.{1,1000}$/u, "one line of text"),
			}
		}
		return read
	})
}

export async function applyFound(
	github: GitHub & Writer,
	store: Store,
	all: readonly Found[],
): Promise<void> {
	const waiting = await store.save("Update versions and downloads", async () => {
		const waiting: { item: Item; reasons: string[] }[] = []
		for (const found of all) {
			const item = await store.item(found.id)
			if (!item) continue
			const { repository, downloads, available, next } = found
			await store.writeItem({ ...item, repository, downloads, available })
			if (!next || next.id !== item.id) continue
			const decision = await publish(store, { ...next, downloads }, false)
			if (decision.outcome === "review") waiting.push({ item: next, reasons: decision.reasons })
		}
		return waiting
	})
	const asked = new Set(waiting.length > 0 ? await github.ownIssues(robot) : [])
	for (const { item, reasons } of waiting) {
		if (asked.has(requestTitle(item))) continue
		const issue = await github.open(requestTitle(item), requestBody(item))
		await github.comment(issue, reviewText(item, reasons))
	}
	for (const { id, refusal } of all) {
		const item = refusal && (await store.item(id))
		if (!item || wasRefused(await github.comments(item.request), refusal.tag)) continue
		await github.comment(item.request, updateRefusalText(refusal.reason, refusal.tag))
	}
}
