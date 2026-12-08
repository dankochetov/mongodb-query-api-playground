// The core of the schema: the field model, the validator generator, the
// application-side check, the defaults, and the inferred types.
import type { ObjectId } from 'mongodb';

export type Simplify<T> = { [K in keyof T]: T[K] } & {};
export type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
export type Expect<T extends true> = T;

export type JsonSchema = Record<string, unknown>;

/** Adds keywords that the types do not know. Use it in a spread, or in place of the keywords. */
export const custom = (keywords: Record<string, unknown>): {} => keywords;

// ---------------------------------------------------------------------------------------------
// Native `$jsonSchema` keywords, by BSON type. The names are MongoDB's names.
// `dependencies` and `patternProperties` are left out on purpose: they stand for a keyword that
// the library does not know yet.

export interface CommonKeywords {
	title?: string;
	description?: string;
}
export interface StringKeywords<E extends string = string> extends CommonKeywords {
	minLength?: number;
	maxLength?: number;
	/** A `RegExp` keeps its anchors. Flags have no place in `$jsonSchema`, so a flag is an error. */
	pattern?: RegExp | string;
	enum?: readonly E[];
}
export interface NumberKeywords extends CommonKeywords {
	minimum?: number;
	maximum?: number;
	exclusiveMinimum?: boolean;
	exclusiveMaximum?: boolean;
	multipleOf?: number;
}
export interface ArrayKeywords extends CommonKeywords {
	minItems?: number;
	maxItems?: number;
	uniqueItems?: boolean;
}
export interface ObjectKeywords extends CommonKeywords {
	additionalProperties?: boolean;
	minProperties?: number;
	maxProperties?: number;
}

// ---------------------------------------------------------------------------------------------
// The field model. Every field function builds these nodes.

export interface Node {
	kind: 'scalar' | 'object' | 'array' | 'union' | 'combined';
	/** Native keywords of this value, `bsonType` included. */
	keywords: JsonSchema;
	optional?: boolean;
	nullable?: boolean;
	/** A value, or a function that returns the value. Not a part of the validator. */
	default?: unknown;
	/** Not a part of the validator. */
	references?: () => unknown;
	shape?: Record<string, Node>;
	element?: Node;
	discriminator?: string;
	variants?: Record<string, Record<string, Node>>;
	/** `anyOf`, `oneOf` or `allOf`, with its members. */
	combine?: 'anyOf' | 'oneOf' | 'allOf';
	members?: Node[];
}

export function normalizeKeywords(keywords: object = {}): JsonSchema {
	const result: JsonSchema = { ...keywords };
	if (result.pattern instanceof RegExp) {
		if (result.pattern.flags) throw new Error(`The pattern ${result.pattern} has flags. $jsonSchema has no flags. Write the flag inside the pattern, for example (?i).`);
		result.pattern = result.pattern.source;
	}
	return result;
}
export const scalarNode = (bsonType: string, keywords?: object): Node => ({ kind: 'scalar', keywords: { bsonType, ...normalizeKeywords(keywords) } });
export const literalNode = (value: unknown): Node => ({ kind: 'scalar', keywords: { enum: [value] } });

function objectSchema(shape: Record<string, Node>, keywords: JsonSchema): JsonSchema {
	const required = Object.keys(shape).filter((key) => !shape[key]!.optional);
	return {
		bsonType: 'object',
		properties: Object.fromEntries(Object.entries(shape).map(([key, node]) => [key, toJsonSchema(node)])),
		// The server rejects `required: []`.
		...(required.length > 0 && { required }),
		additionalProperties: false,
		...keywords,
	};
}

function withNull(schema: JsonSchema): JsonSchema {
	// `properties` and `required` say nothing about `null`, so `null` would match every branch of
	// a `oneOf`, and `oneOf` wants one match. `null` gets a branch of its own.
	if (Array.isArray(schema.oneOf)) return { ...schema, oneOf: [...schema.oneOf, { bsonType: 'null' }] };
	if (Array.isArray(schema.anyOf)) return { ...schema, anyOf: [...schema.anyOf, { bsonType: 'null' }] };
	// `null` cannot be one more member of `allOf`, because the value must match every member.
	if (Array.isArray(schema.allOf)) return { anyOf: [schema, { bsonType: 'null' }] };
	if (schema.bsonType === undefined) return { anyOf: [schema, { bsonType: 'null' }] };
	return {
		...schema,
		bsonType: [schema.bsonType, 'null'].flat(),
		...(Array.isArray(schema.enum) && { enum: [...schema.enum, null] }),
	};
}

export function toJsonSchema(node: Node): JsonSchema {
	let schema: JsonSchema;
	if (node.kind === 'object') schema = objectSchema(node.shape!, node.keywords);
	else if (node.kind === 'array') schema = { bsonType: 'array', items: toJsonSchema(node.element!), ...node.keywords };
	else if (node.kind === 'union') {
		// A branch must be closed and complete. `additionalProperties: false` sees only the
		// `properties` next to it, so shared fields cannot stand outside of `oneOf`.
		const branches = Object.entries(node.variants!).map(([name, shape]) => objectSchema({ [node.discriminator!]: literalNode(name), ...shape }, {}));
		schema = { oneOf: branches, ...node.keywords };
	} else if (node.kind === 'combined') schema = { [node.combine!]: node.members!.map(toJsonSchema) };
	else schema = { ...node.keywords };
	return node.nullable ? withNull(schema) : schema;
}

// ---------------------------------------------------------------------------------------------
// The application-side check. It reads the same `$jsonSchema` that goes to the server, so the
// two cannot disagree on a keyword that both know.

export interface Issue {
	path: string;
	keyword: string;
	message: string;
}
export interface CheckResult {
	issues: Issue[];
}

const bsonNames: Record<string, string> = {
	ObjectId: 'objectId',
	Long: 'long',
	Double: 'double',
	Int32: 'int',
	Decimal128: 'decimal',
	Binary: 'binData',
	Timestamp: 'timestamp',
	BSONRegExp: 'regex',
};
/** The BSON type that the driver sends for a JavaScript value. */
export function bsonTypeOf(value: unknown): string {
	if (value === null) return 'null';
	if (typeof value === 'string') return 'string';
	if (typeof value === 'boolean') return 'bool';
	// The driver sends an integer in the int32 range as `int`, and every other number as `double`.
	if (typeof value === 'number') return Number.isInteger(value) && Math.abs(value) < 2 ** 31 ? 'int' : 'double';
	if (typeof value === 'bigint') return 'long';
	if (value instanceof Date) return 'date';
	if (value instanceof RegExp) return 'regex';
	if (Array.isArray(value)) return 'array';
	if (value instanceof Uint8Array) return 'binData';
	const tag = (value as { _bsontype?: string })._bsontype;
	return (tag && bsonNames[tag]) ?? 'object';
}
const numeric = new Set(['int', 'long', 'double', 'decimal']);
const matchesType = (actual: string, expected: string) => actual === expected || (expected === 'number' && numeric.has(actual));

const annotations = new Set(['title', 'description']);
type Rule = (value: any, argument: any, schema: JsonSchema, context: Context) => string | undefined | void;
interface Context {
	path: string;
	result: CheckResult;
}
const rules: Record<string, Rule> = {
	bsonType: (value, expected: string | string[]) => {
		const actual = bsonTypeOf(value);
		if (![expected].flat().some((name) => matchesType(actual, name))) return `expected ${[expected].flat().join(' or ')}, got ${actual}`;
	},
	enum: (value, allowed: unknown[]) => (allowed.includes(value) ? undefined : `expected one of ${JSON.stringify(allowed)}`),
	minimum: (value, limit: number, schema) => (typeof value !== 'number' || (schema.exclusiveMinimum ? value > limit : value >= limit) ? undefined : `must be at least ${limit}`),
	maximum: (value, limit: number, schema) => (typeof value !== 'number' || (schema.exclusiveMaximum ? value < limit : value <= limit) ? undefined : `must be at most ${limit}`),
	exclusiveMinimum: () => undefined,
	exclusiveMaximum: () => undefined,
	multipleOf: (value, step: number) => (typeof value !== 'number' || value % step === 0 ? undefined : `must be a multiple of ${step}`),
	// The server counts code points, not UTF-16 units.
	minLength: (value, limit: number) => (typeof value !== 'string' || [...value].length >= limit ? undefined : `must have at least ${limit} characters`),
	maxLength: (value, limit: number) => (typeof value !== 'string' || [...value].length <= limit ? undefined : `must have at most ${limit} characters`),
	pattern: (value, pattern: string) => (typeof value !== 'string' || new RegExp(pattern, 'u').test(value) ? undefined : `must match ${pattern}`),
	minItems: (value, limit: number) => (!Array.isArray(value) || value.length >= limit ? undefined : `must have at least ${limit} items`),
	maxItems: (value, limit: number) => (!Array.isArray(value) || value.length <= limit ? undefined : `must have at most ${limit} items`),
	uniqueItems: (value, unique: boolean) =>
		!unique || !Array.isArray(value) || new Set(value.map((item) => JSON.stringify(item))).size === value.length ? undefined : 'must not repeat an item',
	items: (value, schema: JsonSchema, _, context) => {
		if (Array.isArray(value)) value.forEach((item, index) => check(schema, item, { ...context, path: `${context.path}.${index}` }));
	},
	required: (value, keys: string[]) => {
		const missing = isPlainObject(value) ? keys.filter((key) => value[key] === undefined) : [];
		if (missing.length > 0) return `is missing ${missing.join(', ')}`;
	},
	properties: (value, properties: Record<string, JsonSchema>, _, context) => {
		if (!isPlainObject(value)) return;
		for (const [key, schema] of Object.entries(properties)) {
			if (value[key] !== undefined) check(schema, value[key], { ...context, path: context.path ? `${context.path}.${key}` : key });
		}
	},
	additionalProperties: (value, allowed: boolean | JsonSchema, schema, context) => {
		if (allowed === true || !isPlainObject(value)) return;
		const known = Object.keys((schema.properties as object) ?? {});
		const extra = Object.keys(value).filter((key) => value[key] !== undefined && !known.includes(key));
		if (allowed === false) return extra.length > 0 ? `has fields that the schema does not declare: ${extra.join(', ')}` : undefined;
		// A schema here is the type of every key that `properties` does not name: a record.
		for (const key of extra) check(allowed, value[key], { ...context, path: context.path ? `${context.path}.${key}` : key });
	},
	minProperties: (value, limit: number) => (!isPlainObject(value) || Object.keys(value).length >= limit ? undefined : `must have at least ${limit} fields`),
	maxProperties: (value, limit: number) => (!isPlainObject(value) || Object.keys(value).length <= limit ? undefined : `must have at most ${limit} fields`),
	oneOf: (value, branches: JsonSchema[], _, context) => {
		const matches = branches.filter((branch) => {
			const attempt: CheckResult = { issues: [] };
			check(branch, value, { path: context.path, result: attempt });
			return attempt.issues.length === 0;
		});
		if (matches.length !== 1) return `must match one variant, and it matches ${matches.length}`;
	},
	allOf: (value, branches: JsonSchema[], _, context) => {
		for (const branch of branches) check(branch, value, context);
	},
	anyOf: (value, branches: JsonSchema[], _, context) => {
		const matches = branches.some((branch) => {
			const attempt: CheckResult = { issues: [] };
			check(branch, value, { path: context.path, result: attempt });
			return attempt.issues.length === 0;
		});
		if (!matches) return 'matches no variant';
	},
};
const isPlainObject = (value: unknown): value is Record<string, unknown> => bsonTypeOf(value) === 'object';

function check(schema: JsonSchema, value: unknown, context: Context): void {
	for (const [keyword, argument] of Object.entries(schema)) {
		// A keyword that this check does not know is left to the server. See `serverOnlyKeywords`.
		const message = annotations.has(keyword) ? undefined : rules[keyword]?.(value, argument, schema, context);
		if (message) context.result.issues.push({ path: context.path, keyword, message });
	}
}
export function checkDocument(schema: JsonSchema, document: unknown): CheckResult {
	const result: CheckResult = { issues: [] };
	check(schema, document, { path: '', result });
	return result;
}

/** The keywords of a validator that only the server checks, with the path of each one. */
export function serverOnlyKeywords(schema: JsonSchema, path = ''): { path: string; keyword: string }[] {
	const found = Object.keys(schema)
		.filter((keyword) => !rules[keyword] && !annotations.has(keyword))
		.map((keyword) => ({ path, keyword }));
	const child = (name: string) => (path ? `${path}.${name}` : name);
	for (const [name, property] of Object.entries((schema.properties as Record<string, JsonSchema>) ?? {})) found.push(...serverOnlyKeywords(property, child(name)));
	if (schema.items) found.push(...serverOnlyKeywords(schema.items as JsonSchema, path));
	for (const keyword of ['oneOf', 'anyOf', 'allOf']) for (const branch of (schema[keyword] as JsonSchema[]) ?? []) found.push(...serverOnlyKeywords(branch, path));
	return found;
}

// ---------------------------------------------------------------------------------------------
// Defaults. They run in the application, on a whole document or a whole embedded document.

export function applyDefaults(shape: Record<string, Node>, input: Record<string, unknown>): Record<string, unknown> {
	const output: Record<string, unknown> = {};
	for (const [key, node] of Object.entries(shape)) {
		let value = input[key];
		if (value === undefined && node.default !== undefined) value = typeof node.default === 'function' ? node.default() : node.default;
		if (value !== undefined) output[key] = applyNodeDefaults(node, value);
	}
	// Fields that the schema does not declare stay, so that the check can report them.
	for (const key of Object.keys(input)) if (!(key in shape) && input[key] !== undefined) output[key] = input[key];
	return output;
}
function applyNodeDefaults(node: Node, value: unknown): unknown {
	if (node.kind === 'object' && bsonTypeOf(value) === 'object') return applyDefaults(node.shape!, value as Record<string, unknown>);
	if (node.kind === 'array' && Array.isArray(value)) return value.map((item) => applyNodeDefaults(node.element!, item));
	if (node.kind === 'union' && bsonTypeOf(value) === 'object') {
		const variant = node.variants![(value as Record<string, string>)[node.discriminator!]!];
		return variant ? applyDefaults({ [node.discriminator!]: literalNode(undefined), ...variant }, value as Record<string, unknown>) : value;
	}
	return value;
}

// An upsert inserts a document that the server builds from the filter and the update. The
// defaults go into `$setOnInsert`, which the server reads only when it inserts. A default is left
// out if the update writes its path, a parent of it or a child of it, because the server rejects
// two operators on one path (code 40). `_id` is left out: the server creates it. A path that the
// filter fixes with an equality is left out too: the server copies that value into the new
// document, and `$setOnInsert` would replace it. Equalities inside `$and` are not handled here.
const isEquality = (condition: unknown) => bsonTypeOf(condition) !== 'object' || '$eq' in (condition as object) || !Object.keys(condition as object).some((key) => key.startsWith('$'));
export function upsertUpdate(shape: Record<string, Node>, filter: Record<string, unknown>, update: Record<string, Record<string, unknown>>): Record<string, Record<string, unknown>> {
	const fixed = Object.keys(filter).filter((path) => !path.startsWith('$') && isEquality(filter[path]));
	const written = [...Object.values(update).flatMap((fields) => Object.keys(fields)), ...fixed];
	const overlaps = (path: string) => written.some((other) => other === path || other.startsWith(`${path}.`) || path.startsWith(`${other}.`));
	const defaults = Object.entries(shape)
		.filter(([path, node]) => path !== '_id' && node.default !== undefined && !overlaps(path))
		.map(([path, node]) => [path, typeof node.default === 'function' ? node.default() : node.default]);
	return defaults.length === 0 ? update : { ...update, $setOnInsert: { ...Object.fromEntries(defaults), ...update.$setOnInsert } };
}

// The runtime form of the completeness check for an upsert: the required fields that the new
// document would not have. It reads the same three sources as the types: the filter, the update,
// and the defaults if the library adds them. It runs before the command is sent, so it gives
// the same answer whether a document matches or not. The server validator answers only when it
// inserts. `undefined` means that a pipeline stage hides the result, and the check does not apply.
export function missingOnUpsert(shape: Record<string, Node>, filter: Record<string, unknown>, update: Record<string, Record<string, unknown>> | Record<string, unknown>[], addsDefaults: boolean): string[] | undefined {
	let names = new Set(Object.keys(filter).filter((path) => !path.startsWith('$') && isEquality(filter[path])));
	if (Array.isArray(update)) {
		for (const stage of update) {
			const [[operator, argument]] = Object.entries(stage) as [[string, any]];
			if (operator === '$set' || operator === '$addFields') for (const name of Object.keys(argument)) names.add(name);
			else if (operator === '$unset') for (const name of [argument].flat()) names.delete(name);
			else if (operator === '$replaceWith' || operator === '$replaceRoot') {
				const root = operator === '$replaceRoot' ? argument.newRoot : argument;
				if (typeof root === 'string') return undefined;
				names = new Set(Object.keys(root));
			} else return undefined;
		}
	} else {
		for (const operator of ['$set', '$inc', '$push', '$setOnInsert']) for (const name of Object.keys(update[operator] ?? {})) names.add(name);
	}
	return Object.entries(shape)
		.filter(([name, node]) => !node.optional && !names.has(name) && !(addsDefaults && node.default !== undefined))
		// The server creates an `ObjectId` for a missing `_id`.
		.filter(([name, node]) => !(name === '_id' && node.keywords.bsonType === 'objectId'))
		.map(([name]) => name);
}

export interface UpsertOptions {
	/** `false` sends the update as it is written. The default adds the defaults of the schema. */
	setDefaultsOnInsert?: boolean;
}
export interface UpdateOptions {
	/** `true` is the driver's option. An object is an upsert with options of the library. */
	upsert?: boolean | UpsertOptions;
}
/** The server accepts only a boolean for `upsert`, so the library sends this value. */
export const driverUpsert = (options: UpdateOptions): boolean => Boolean(options.upsert);

// A pipeline has no `$setOnInsert`. This stage stands first and sets each default where the
// field is missing. `$literal` keeps a default such as '$5' a value, and not a field path.
function defaultsStage(shape: Record<string, Node>): Record<string, unknown> | undefined {
	const defaults = Object.entries(shape)
		.filter(([path, node]) => path !== '_id' && node.default !== undefined)
		.map(([path, node]) => [path, { $cond: [{ $eq: [{ $type: `$${path}` }, 'missing'] }, { $literal: typeof node.default === 'function' ? node.default() : node.default }, `$${path}`] }]);
	return defaults.length > 0 ? { $set: Object.fromEntries(defaults) } : undefined;
}

type UpdateArgument = Record<string, Record<string, unknown>> | Record<string, unknown>[];
/**
 * What the library does with an update before it sends it. A plain update goes out unchanged.
 * An upsert is checked first. Then an update document gets the defaults in `$setOnInsert`, and a
 * pipeline gets them in a first stage.
 */
export function prepareUpdate(shape: Record<string, Node>, filter: Record<string, unknown>, update: UpdateArgument, options: UpdateOptions = {}): UpdateArgument {
	if (!options.upsert) return update;
	const addsDefaults = options.upsert === true || options.upsert.setDefaultsOnInsert !== false;
	const missing = missingOnUpsert(shape, filter, update, addsDefaults);
	if (missing && missing.length > 0) {
		const place = Array.isArray(update) ? 'Set them in the pipeline.' : 'Add them to $setOnInsert.';
		throw new Error(`This upsert can insert a document without the required fields: ${missing.join(', ')}. ${place}`);
	}
	if (!addsDefaults) return update;
	if (!Array.isArray(update)) return upsertUpdate(shape, filter, update);
	const stage = defaultsStage(shape);
	return stage ? [stage, ...update] : update;
}

// ---------------------------------------------------------------------------------------------
// Types. A field carries its document type, its insert type, two flags, and the BSON type of its
// numbers.

declare const bsonType: unique symbol;
declare const lazyObject: unique symbol;
declare const lazyArray: unique symbol;
declare const lazyUnion: unique symbol;
/** A `number` with its BSON type. Only `Field['$']['bson']` holds it. `$inferDocument` has plain `number`. */
export type BsonNumber<B extends 'int' | 'double'> = number & { readonly [bsonType]: B };
// The two aliases repeat the body of `BsonNumber`. Written as `BsonNumber<'int'>`, they would print as
// `BsonNumber<"int">`, because the compiler keeps the first alias of a type.
export type BsonInt = number & { readonly [bsonType]: 'int' };
export type BsonDouble = number & { readonly [bsonType]: 'double' };
// An embedded document, an array or a union keeps its parts in `bson`, and a reader of `bson` builds
// the type from them. Building it in every `object()` call costs about 14% more for the schema alone.
export interface BsonObject<S> { readonly [lazyObject]: S }
export interface BsonArray<E> { readonly [lazyArray]: E }
export interface BsonUnion<K, V> { readonly [lazyUnion]: [K, V] }

export interface Field<T = any, I = T, Optional extends boolean = boolean, HasDefault extends boolean = boolean, Bson = T> {
	/** Types only. No value at runtime. */
	readonly $: { readonly type: T; readonly insert: I; readonly optional: Optional; readonly hasDefault: HasDefault; readonly bson: Bson };
	readonly node: Node;
}
export type Shape = Record<string, Field>;

export type InferDocument<S extends Shape> = Simplify<
	{ [K in keyof S as S[K]['$']['optional'] extends true ? never : K]: S[K]['$']['type'] } & {
		[K in keyof S as S[K]['$']['optional'] extends true ? K : never]?: S[K]['$']['type'];
	}
>;
type CanOmit<F extends Field> = F['$']['optional'] extends true ? true : F['$']['hasDefault'];
export type InferInsert<S extends Shape> = Simplify<
	{ [K in keyof S as CanOmit<S[K]> extends true ? never : K]: S[K]['$']['insert'] } & {
		[K in keyof S as CanOmit<S[K]> extends true ? K : never]?: S[K]['$']['insert'];
	}
>;
// `extends infer U` makes the compiler print the members of the union, not the name of this type.
export type InferUnion<K extends string, V extends Record<string, Shape>, Mode extends 'document' | 'insert'> = {
	[N in keyof V]: Simplify<{ [P in K]: N } & (Mode extends 'document' ? InferDocument<V[N]> : InferInsert<V[N]>)>;
}[keyof V] extends infer U
	? U
	: never;

// Dot paths of a shape. Arrays are transparent, as in MongoDB: 'comments.createdAt'.
// The depth limit stops at five levels, so that a recursive type gives a finite list of paths.
type Unwrapped<T> = T extends readonly (infer E)[] ? Unwrapped<E> : T;
export type Paths<D, Depth extends 0[] = []> = Depth['length'] extends 5
	? never
	: D extends object
		? {
				[K in keyof D & string]:
					| K
					| (Unwrapped<NonNullable<D[K]>> extends infer V ? (V extends Date | ObjectId | Uint8Array ? never : V extends object ? `${K}.${Paths<V, [...Depth, 0]>}` : never) : never);
			}[keyof D & string]
		: never;

// The index list of the collection. These types cover only the key and a few options.
export type IndexDefinition<D> =
	| ({ key: { [P in Paths<D>]?: 1 | -1 | 'text' | 'hashed' | '2dsphere' }; definition?: never } & Record<string, unknown>)
	| { name: string; type?: 'search' | 'vectorSearch'; definition: Record<string, unknown>; key?: never };
export const unique = <D = any>(key: { [P in Paths<NoInfer<D>>]?: 1 | -1 }): IndexDefinition<D> => ({ key, unique: true }) as IndexDefinition<D>;
export const searchIndex = <D = any>(name: string, definition: { fields: { [P in Paths<NoInfer<D>>]?: string } }): IndexDefinition<D> => ({ name, type: 'search', definition });

// The third argument of `collection()`: the index list and the native options of the `create`
// command. `validator` adds to the generated validator.
export interface CollectionOptions<D> {
	indexes?: readonly IndexDefinition<D>[];
	/** `$jsonSchema` here holds keywords for the document itself. Every other key is a query operator, such as `$expr`. */
	validator?: { $jsonSchema?: JsonSchema; $expr?: unknown };
	validationLevel?: 'off' | 'strict' | 'moderate' | 'constraint';
	validationAction?: 'error' | 'warn' | 'errorAndLog';
	collation?: { locale: string; strength?: 1 | 2 | 3 | 4 | 5 };
	capped?: boolean;
	size?: number;
	max?: number;
	changeStreamPreAndPostImages?: { enabled: boolean };
}

export type Collection<Name extends string, S extends Shape> = S & {
	readonly $name: Name;
	readonly $shape: Record<string, Node>;
	readonly $validator: JsonSchema & { $jsonSchema: JsonSchema };
	readonly $indexes: readonly unknown[];
	/** The options of the `create` command, with the validator. */
	readonly $createOptions: Record<string, unknown>;
	readonly $inferDocument: InferDocument<S>;
	readonly $inferInsert: InferInsert<S>;
	$withDefaults(input: Record<string, unknown>): Record<string, unknown>;
};

const generatedKeywords = ['bsonType', 'properties', 'required', 'additionalProperties'];
// A closed validator rejects every document if `_id` is not declared, so the schema must have it.
// The intersection puts the error on the schema object, with the message "Property '_id' is missing".
type WithId = { _id: Field };
export function collection<const Name extends string, S extends Shape>(name: Name, shape: S & WithId, options: CollectionOptions<InferDocument<NoInfer<S>>> = {}): Collection<Name, S> {
	if (!('_id' in shape)) throw new Error(`The collection "${name}" does not declare _id. Add a field, for example: _id: objectId().autogenerate()`);
	const nodes = Object.fromEntries(Object.entries(shape as Shape).map(([key, field]) => [key, field.node]));
	const { indexes = [], validator: { $jsonSchema: documentKeywords = {}, ...operators } = {}, ...createOptions } = options;
	const collision = Object.keys(documentKeywords).find((keyword) => generatedKeywords.includes(keyword));
	if (collision) throw new Error(`The collection "${name}" sets "${collision}" in validator.$jsonSchema. The schema generates this keyword.`);
	const $validator = { $jsonSchema: toJsonSchema({ kind: 'object', keywords: documentKeywords, shape: nodes }), ...operators };
	const $withDefaults = (input: Record<string, unknown>) => applyDefaults(nodes, input);
	return { ...shape, $name: name, $shape: nodes, $validator, $indexes: indexes, $createOptions: { validator: $validator, ...createOptions }, $withDefaults } as unknown as Collection<Name, S>;
}
