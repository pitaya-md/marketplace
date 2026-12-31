import { fingerprint, quote, quoteAll } from "./candidate"
import { type Check, checks, meaning } from "./checks"
import type { Comment } from "./github"
import type { Item } from "./item"

/** The account of the workflows. */
export const robot = "github-actions[bot]"

export const approval = "approved"

const reviewMarker = (item: Item) => `<!-- review:${fingerprint(item)} -->`
const reportMarker = "<!-- report -->"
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

/**
 * The answer that a new one takes the place of. Once a maintainer may have read a review, other files
 * get a comment of their own, so that nobody approves them without seeing that they changed.
 */
export function answerToEdit(comments: readonly Comment[], next: string): Comment | undefined {
	const markOf = (body: string) => /<!-- review:[0-9a-f]+ -->/.exec(body)?.[0]
	const own = comments.filter(({ author }) => author === robot)
	const last = own.findLast(({ body }) => body.includes(reportMarker))
	const reviewed = own.map(({ body }) => markOf(body)).findLast((mark) => mark)
	const isSameReview = !reviewed || reviewed === markOf(next)
	return isSameReview || (last && !markOf(last.body) && !markOf(next)) ? last : undefined
}

export const wasRefused = (comments: readonly Comment[], tag: string) =>
	has(comments, refusalMarker(tag))

export const requestTitle = (item: Item) => `Publish ${item.id} ${item.version}`

export const requestBody = (item: Item) => `### Repository\n\n${item.repository}\n`

type Mark = "passed" | "failed" | "waits" | "skipped"

const signs: Record<Mark, string> = { passed: "✅", failed: "❌", waits: "⏳", skipped: "⬜" }

const line = (mark: Mark, text: string) => `- ${signs[mark]} ${text}`

function listOf(failed: Check | null): string {
	const stop = failed ? checks.indexOf(failed) : checks.length
	const markOf = (index: number): Mark =>
		index < stop ? "passed" : index === stop ? "failed" : "skipped"
	return checks.map((check, index) => line(markOf(index), meaning[check])).join("\n")
}

function filesOf(item: Item): string {
	const rows = item.files.map((file) => `| ${quote(file.name)} | ${file.size} | ${file.sha256} |`)
	return `<details>
<summary>Files that were checked</summary>

| File | Bytes | SHA-256 |
| --- | --- | --- |
${rows.join("\n")}

</details>`
}

/** Each answer to a request, with the steps of the check. */
const report = (title: string, steps: string, next: string) =>
	`### ${title}\n\n${steps}\n\n**What happens next:** ${next}\n\n${reportMarker}`

export const publishedText = (item: Item, wasReviewed: boolean) =>
	report(
		`${quote(item.name)} ${item.version} is in the Marketplace`,
		`${listOf(null)}
${line("passed", wasReviewed ? "A maintainer approved it" : "It is an update that asks for nothing new, so it needs no approval")}

${filesOf(item)}`,
		`people see it in a few minutes. For the next version, only make a new release: it goes in by itself within the hour.${wasReviewed ? `\n\n${reviewMarker(item)}` : ""}`,
	)

export function reviewText(item: Item, reasons: readonly string[]): string {
	const link = `https://github.com/${item.repository}`
	return report(
		`${quote(item.name)} ${item.version} waits for a maintainer`,
		`${listOf(null)}
${line("waits", `A maintainer approves it. ${reasons.join(" ")}`)}

Release: ${link}/releases/tag/${item.tag}
Code: ${link}/tree/${item.tag}
Permissions: ${item.permissions.length > 0 ? quoteAll(item.permissions) : "none"}

${filesOf(item)}`,
		`a maintainer looks at it and adds the label \`${approval}\`. That publishes exactly these files. If one of them changes, the review starts again.\n\n${reviewMarker(item)}`,
	)
}

export const refusalText = (check: Check, reason: string) =>
	report(
		"This cannot be published yet",
		`${listOf(check)}

**What to fix:** ${reason}`,
		"make a new release with the fix, and edit this issue. The robot checks it again, from the first step.",
	)

export const updateRefusalText = (reason: string, tag: string) =>
	`The release ${quote(tag)} did not go to the Marketplace. ${reason}

The version that people have stays as it is. Fix it and make a release with a higher version.

${refusalMarker(tag)}`
