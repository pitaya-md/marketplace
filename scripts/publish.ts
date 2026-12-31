import { readChecks } from "./checks"
import type { GitHub, Writer } from "./github"
import { type Item, readItem } from "./item"
import {
	answerToEdit,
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
import type { Checked } from "./request"
import type { Store } from "./store"

export interface Event {
	issue: number
	/** The label that was added now, if that is what happened. */
	label: string | null
	sender: string
}

export function readChecked(value: unknown): Checked {
	const checked = Reader.of(value, "result", ["item", "refusal"])
	const { item, refusal } = value as { item?: unknown; refusal?: unknown }
	if (checked.has("item")) return { item: readItem(item) }
	const fields = Reader.of(refusal, "result.refusal", ["check", "reason"])
	return {
		refusal: {
			check: fields.oneOf("check", readChecks),
			reason: fields.text("reason", /^.{1,1000}$/u, "one line of text"),
		},
	}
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
		return { outcome: "refuse", check: "block", reason: "A maintainer blocked it." } as const
	}
	const decision = decide(await store.item(item.id), item)
	if (decision.outcome === "refuse" || (decision.outcome === "review" && !isApproved)) {
		return decision
	}
	await store.writeItem(item)
	return { outcome: "publish", wasReviewed: decision.outcome === "review" } as const
}

async function hasSameRepository(github: GitHub, item: Item): Promise<boolean> {
	return (await github.repository(item.repository))?.id === item.repositoryId
}

async function answer(github: GitHub & Writer, issue: number, text: string): Promise<void> {
	const earlier = answerToEdit(await github.comments(issue), text)
	if (earlier) await github.editComment(earlier.id, text)
	else await github.comment(issue, text)
}

export async function applyRequest(
	github: GitHub & Writer,
	store: Store,
	event: Event,
	checked: Checked,
): Promise<void> {
	if ("refusal" in checked) {
		const { check, reason } = checked.refusal
		return answer(github, event.issue, refusalText(check, reason))
	}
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
			await answer(github, event.issue, publishedText(item, decision.wasReviewed))
			return github.close(event.issue)
		case "review":
			return answer(github, event.issue, reviewText(item, decision.reasons))
		case "refuse":
			return answer(github, event.issue, refusalText(decision.check, decision.reason))
	}
}

/** What the hourly look found about one item. */
export interface Found {
	id: string
	repository: string
	ownerId?: number
	downloads: number
	available: boolean
	next?: Item
	refusal?: { tag: string; reason: string }
}

export function readFound(value: unknown): Found[] {
	return Reader.of(value, "result", ["found"]).list("found", (each, path) => {
		const names = ["id", "repository", "ownerId", "downloads", "available", "next", "refusal"]
		const found = Reader.of(each, path, names)
		const { next, refusal } = each as { next?: unknown; refusal?: unknown }
		const read: Found = {
			id: found.text("id", /^[a-z0-9-]+$/, "an id"),
			repository: found.text("repository", /^[\w.-]+\/[\w.-]+$/, "owner/name"),
			...(found.has("ownerId") && { ownerId: found.count("ownerId") }),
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
			const { repository, ownerId = item.ownerId, downloads, available, next } = found
			await store.writeItem({ ...item, repository, ownerId, downloads, available })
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
