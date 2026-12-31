export class InvalidData extends Error {}

const reject = (path: string, expected: string): never => {
	throw new InvalidData(`${path} must be ${expected}`)
}

export class Reader {
	private constructor(
		private readonly fields: Record<string, unknown>,
		private readonly path: string,
	) {}

	static of(value: unknown, path: string, names: readonly string[]): Reader {
		if (typeof value !== "object" || value === null || Array.isArray(value)) {
			return reject(path, "an object")
		}
		const unknown = Object.keys(value).find((name) => !names.includes(name))
		if (unknown !== undefined) throw new InvalidData(`${path} has an unknown field: ${unknown}`)
		return new Reader(value as Record<string, unknown>, path)
	}

	has(name: string): boolean {
		return this.fields[name] !== undefined
	}

	text(name: string, pattern: RegExp, expected: string): string {
		const value = this.fields[name]
		return typeof value === "string" && pattern.test(value)
			? value
			: reject(`${this.path}.${name}`, expected)
	}

	oneOf<const T extends string>(name: string, values: readonly T[]): T {
		const value = values.find((value) => value === this.fields[name])
		return value ?? reject(`${this.path}.${name}`, `one of ${values.join(", ")}`)
	}

	count(name: string): number {
		const value = this.fields[name]
		return Number.isSafeInteger(value) && Number(value) >= 0
			? Number(value)
			: reject(`${this.path}.${name}`, "a whole number")
	}

	flag(name: string): boolean {
		const value = this.fields[name]
		return typeof value === "boolean" ? value : reject(`${this.path}.${name}`, "true or false")
	}

	time(name: string): string {
		const value = this.fields[name]
		const isTime = typeof value === "string" && !Number.isNaN(Date.parse(value))
		return isTime && new Date(value).toISOString().replace(".000Z", "Z") === value
			? value
			: reject(`${this.path}.${name}`, "a time in UTC, such as 2027-01-10T12:00:00Z")
	}

	list<T>(name: string, read: (value: unknown, path: string) => T): T[] {
		const value = this.fields[name]
		const path = `${this.path}.${name}`
		return Array.isArray(value)
			? value.map((each, index) => read(each, `${path}[${index}]`))
			: reject(path, "a list")
	}
}
