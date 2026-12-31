# Pitaya Marketplace

The list of plugins, themes, and templates that [Pitaya](https://github.com/pitaya-md/pitaya) shows in
its Marketplace, and the robot that keeps it.

To publish, run `pitaya publish` in your project, with the [Pitaya CLI](https://docs.pitaya.software/developers/cli).
It makes the release and opens the request here.

## How it works

The files of an item stay in a release of its author's repository. This repository has only the list:
what each item is, its approved version, and the SHA-256 of every file. Pitaya refuses a file that does
not match.

| Branch | What it has |
| --- | --- |
| `main` | The code of the robot |
| `catalog` | `items/<id>.json`, one file for each item; `catalog.json`, made from them; `blocks.json` |

The robot is four workflows:

| Workflow | When | What it does |
| --- | --- | --- |
| `Publish` | A request is opened or changed, or gets the label `approved` | Checks the last release, then publishes it, asks a maintainer, or says what to fix |
| `Sweep` | Every hour | Publishes new versions, counts downloads, and marks what is gone |
| `Block` | A maintainer starts it | Blocks an item or some versions of it, or takes back a block or some versions of it |
| `CI` | A pull request | Tests the robot |

A new plugin, theme, or template waits for the label `approved` from somebody who can write in this
repository, and so does an update that asks for more permissions. The label counts only for the files that
the robot listed in its last review. Other updates go in by themselves.

The robot answers each request with a comment that shows every check, where it stopped, and what happens
next. A new try with the same result changes that comment. A request that starts to wait for a maintainer
gets a new one, because GitHub tells nobody about an edit.

An id belongs to the repository that first published it, by the number that GitHub gives to the
repository, and is never given to another one.

## Format

`catalog.json` is `{ "format": 1, "items": [...] }`. Each item has:

| Field | What it is |
| --- | --- |
| `kind` | `plugin`, `theme`, or `template` |
| `id`, `name`, `author`, `description` | What the author wrote |
| `repository` | `owner/name` on GitHub |
| `ownerId` | The number that GitHub gives to the account of the owner. It stays when the account changes its name |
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
