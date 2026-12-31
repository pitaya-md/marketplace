import { fingerprint, quote, quoteAll } from "./candidate"
import type { Comment } from "./github"
import type { Item } from "./item"

/** The account of the workflows. */
export const robot = "github-actions[bot]"

export const approval = "approved"

const reviewMarker = (item: Item) => `<!-- review:${fingerprint(item)} -->`
const refusalMarker = (tag: string) => `<!-- refused:${tag} -->`

const has = (comments: readonly Comment[], marker: string) =>
	comments.some(({ author, body }) => author === robot && body.includes(marker))

/** Whether a person saw exactly these files before they approved. */
export function wasReviewed(comments: readonly Comment[], item: Item): boolean {
	const reviews = comments.filter(
		({ author, body }) => author === robot && body.includes("<!-- review:"),
	)
	return has(reviews.slice(-1), reviewMarker(item))
}

export const wasRefused = (comments: readonly Comment[], tag: string) =>
	has(comments, refusalMarker(tag))

export const requestTitle = (item: Item) => `Publish ${item.id} ${item.version}`

export const requestBody = (item: Item) => `### Repository\n\n${item.repository}\n`

export const publishedText = (item: Item) =>
	`${quote(item.name)} ${item.version} is in the Marketplace. People see it in a few minutes.

For the next version, only make a new release: it goes in by itself within the hour.`

export function reviewText(item: Item, reasons: readonly string[]): string {
	const link = `https://github.com/${item.repository}`
	return `${quote(item.name)} ${item.version} passed the checks and waits for a person. ${reasons.join(" ")}

- Release: ${link}/releases/tag/${item.tag}
- Code: ${link}/tree/${item.tag}
- Permissions: ${item.permissions.length > 0 ? quoteAll(item.permissions) : "none"}

| File | Bytes | SHA-256 |
| --- | --- | --- |
${item.files.map((file) => `| ${quote(file.name)} | ${file.size} | ${file.sha256} |`).join("\n")}

A maintainer adds the label \`${approval}\` to publish these files. If one of them changes, the review starts again.

${reviewMarker(item)}`
}

export const refusalText = (reason: string, tag = "") =>
	`This cannot be published yet. ${reason}

Fix it, make a new release, and edit this issue to try again.${tag && `\n\n${refusalMarker(tag)}`}`

export const updateRefusalText = (reason: string, tag: string) =>
	`The release ${quote(tag)} did not go to the Marketplace. ${reason}

The version that people have stays as it is. Fix it and make a release with a higher version.

${refusalMarker(tag)}`
