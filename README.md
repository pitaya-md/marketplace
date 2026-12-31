# Pitaya Marketplace

The list of plugins, themes, and templates that [Pitaya](https://github.com/pitaya-md/pitaya) shows in
its Marketplace, and the robot that keeps it.

It is being built. Nothing can be published yet.

## How it works

The files of an item stay in a release of its author's repository. This repository has only the list:
what each item is, its approved version, and the SHA-256 of every file. Pitaya refuses a file that does
not match.

| Branch | What it has |
| --- | --- |
| `main` | The code of the robot |
| `catalog` | `items/<id>.json`, one file for each item; `catalog.json`, made from them; `blocks.json` |

An id belongs to the repository that first published it, by the number that GitHub gives to the
repository, and is never given to another one.

## Format

`catalog.json` is `{ "format": 1, "items": [...] }`. Each item has:

| Field | What it is |
| --- | --- |
| `kind` | `plugin`, `theme`, or `template` |
| `id`, `name`, `author`, `description` | What the author wrote |
| `repository` | `owner/name` on GitHub |
| `version`, `tag` | The approved version and the tag of its release |
| `requires` | The oldest version of Pitaya that can run it |
| `permissions` | What a plugin asks for |
| `files` | `name`, `size`, and `sha256` of each file of the release |
| `publishedAt`, `downloads` | When the version was published, and how often it was downloaded |
| `available` | `false` when the release is gone |

`blocks.json` is `{ "format": 1, "blocks": [...] }`. Each block has an `id`, a `reason`, the time `at`,
and `versions`. Without `versions`, it blocks the whole item.

## Development

```bash
bun install
bun run check                 # formatting and lint; check:fix applies them
bun run typecheck
bun test
bun run catalog <folder>      # writes catalog.json from the items of a folder
```

## License

[AGPL-3.0](LICENSE). Each plugin, theme, and template has the license of its own repository.
