// Operator functions over field references. Each function returns a native MQL object. The
// builders take these objects or raw objects, and reject an object that uses the fields of another
// collection.
import type { UpdateResult } from 'mongodb';
import type { Plain, StageFor } from './pipeline.ts';
import type { DocumentOf, FindResult, InsertOf, OptionsArgument } from './step-api.ts';
import type { CheckedProjection, Condition, ElementMatch, Leaf, Operators, PathValue, ProjectionResult, Simplify, Sort, StepFilter, UndefinedCheck } from './step-filter.ts';
import type { Identifiers, UpdateArgument, UpdateOperators, UpsertOptions } from './step-update.ts';
import { type AfterStage, type AggregateMql, type Command, type FindMql, type StageBody, updateCommand, type UpdateMql } from './chain.ts';
import type { FieldReference, PathOf, References } from './refs.ts';
import type { BlogSchema, collections } from '../schema.ts';

// ---------------------------------------------------------------------------------------------
// Scopes

declare const scope: unique symbol;
/**
 * Types only: the scope whose fields a helper result uses. A scope is a collection name, or a
 * collection name and the path of an array for the references of one element: 'posts.comments'.
 */
export interface Scoped<Name extends string> {
	readonly [scope]?: Name;
}
type ScopeOf<X> = X extends unknown ? (typeof scope extends keyof X ? NonNullable<X[typeof scope]> : never) : never;
// The scopes of a raw object are read inside `$and`, `$or` and `$nor` too.
type ListScopes<X, K extends string> = X extends { readonly [Q in K]: infer List extends readonly unknown[] } ? ScopesIn<List[number]> : never;
type ScopesIn<X> = X extends unknown ? ScopeOf<X> | ListScopes<X, '$and'> | ListScopes<X, '$or'> | ListScopes<X, '$nor'> : never;
type WithScope<T, Name> = [Name] extends [never] ? T : T & Scoped<Name & string>;
type Unscoped<X> = X extends unknown ? { [K in keyof X as K extends typeof scope ? never : K]: X[K] } : never;
type ScopeCheck<X, Name extends string> = [Exclude<ScopesIn<X>, Name>] extends [never] ? unknown : { 'this part uses the fields of another scope': Exclude<ScopesIn<X>, Name> };

type Collections = typeof collections;
type Documents = { [K in keyof Collections as Collections[K]['$name']]: Collections[K]['$inferDocument'] };
type ElementOf<V> = Exclude<V, null | undefined> extends readonly (infer E)[] ? E : never;
type DocumentOfScope<S> = S extends `${infer C}.${infer P}` ? (C extends keyof Documents ? ElementOf<PathValue<Documents[C], P>> : never) : S extends keyof Documents ? Documents[S] : never;
/** The type at the path of a reference, as a filter sees it. An array stays an array, unlike `ValueOf`. */
type FieldType<R> = R extends FieldReference<infer S, infer P> ? PathValue<DocumentOfScope<S>, P> : never;
type ScopeName<R> = R extends FieldReference<infer S> ? S : never;
type ElementScope<R> = `${ScopeName<R>}.${PathOf<R>}`;
/** The references of one element of the array that `R` names. Their paths start at the element. */
export type ElementReferences<R> = References<ElementScope<R>, ElementOf<FieldType<R>>>;

// ---------------------------------------------------------------------------------------------
// Runtime helpers

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
}
function isOperatorObject(value: unknown): value is Record<string, unknown> {
	if (!isPlainObject(value)) return false;
	const keys = Object.keys(value);
	return keys.length > 0 && keys.every((key) => key.startsWith('$'));
}
function isReference(value: unknown): value is FieldReference {
	return isPlainObject(value) && typeof value.$path === 'string';
}

// Copies the child references of `reference` with new paths: the prefix `from` becomes `to`.
function rebase(reference: object, collection: string, from: string, to: string, visit: (copy: object) => void): Record<string, unknown> {
	const children: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(reference)) {
		if (!isReference(value)) continue;
		const copy = { $collection: collection, $path: `${to}${value.$path.slice(from.length)}`, ...rebase(value, collection, from, to, visit) };
		visit(copy);
		children[key] = copy;
	}
	return children;
}
function elementReferences(reference: FieldReference): Record<string, unknown> {
	return rebase(reference, `${reference.$collection}.${reference.$path}`, `${reference.$path}.`, '', () => {});
}
const field = (reference: FieldReference, value: unknown) => ({ [reference.$path]: value });

// ---------------------------------------------------------------------------------------------
// Query operators

type OperatorValue<T, K extends string> = K extends keyof Operators<T> ? Exclude<Operators<T>[K], undefined> : `${K} does not fit this field`;
type FieldResult<R extends FieldReference, V> = WithScope<{ [K in PathOf<R>]: V }, ScopeName<R>>;

export function eq<R extends FieldReference, const V extends OperatorValue<FieldType<R>, '$eq'>>(reference: R, value: V): FieldResult<R, V> {
	return field(reference, value) as never;
}
export function ne<R extends FieldReference, const V extends OperatorValue<FieldType<R>, '$ne'>>(reference: R, value: V): FieldResult<R, { $ne: V }> {
	return field(reference, { $ne: value }) as never;
}
export function gt<R extends FieldReference, const V extends OperatorValue<FieldType<R>, '$gt'>>(reference: R, value: V): FieldResult<R, { $gt: V }> {
	return field(reference, { $gt: value }) as never;
}
export function gte<R extends FieldReference, const V extends OperatorValue<FieldType<R>, '$gte'>>(reference: R, value: V): FieldResult<R, { $gte: V }> {
	return field(reference, { $gte: value }) as never;
}
export function lt<R extends FieldReference, const V extends OperatorValue<FieldType<R>, '$lt'>>(reference: R, value: V): FieldResult<R, { $lt: V }> {
	return field(reference, { $lt: value }) as never;
}
export function lte<R extends FieldReference, const V extends OperatorValue<FieldType<R>, '$lte'>>(reference: R, value: V): FieldResult<R, { $lte: V }> {
	return field(reference, { $lte: value }) as never;
}
export function inArray<R extends FieldReference, const V extends OperatorValue<FieldType<R>, '$in'>>(reference: R, values: V): FieldResult<R, { $in: V }> {
	return field(reference, { $in: values }) as never;
}
export function notInArray<R extends FieldReference, const V extends OperatorValue<FieldType<R>, '$nin'>>(reference: R, values: V): FieldResult<R, { $nin: V }> {
	return field(reference, { $nin: values }) as never;
}
export function exists<R extends FieldReference, const V extends boolean = true>(reference: R, value: V = true as V): FieldResult<R, { $exists: V }> {
	return field(reference, { $exists: value }) as never;
}
export function regex<R extends FieldReference, const P extends OperatorValue<FieldType<R>, '$regex'>, const O extends string | undefined = undefined>(
	reference: R,
	pattern: P,
	options?: O,
): FieldResult<R, O extends string ? { $regex: P; $options: O } : { $regex: P }> {
	return field(reference, options === undefined ? { $regex: pattern } : { $regex: pattern, $options: options }) as never;
}
export function all<R extends FieldReference, const V extends OperatorValue<FieldType<R>, '$all'>>(reference: R, values: V): FieldResult<R, { $all: V }> {
	return field(reference, { $all: values }) as never;
}
export function size<R extends FieldReference, const V extends OperatorValue<FieldType<R>, '$size'>>(reference: R, value: V): FieldResult<R, { $size: V }> {
	return field(reference, { $size: value }) as never;
}
/** A reference and a native condition, for an operator that has no function here: `condition(ref, custom({ $bitsAllSet: 6 }))`. */
export function condition<R extends FieldReference, const V extends Condition<FieldType<R>>>(reference: R, value: V): FieldResult<R, V> {
	return field(reference, value) as never;
}

// A condition built in a callback must use the references that the callback gets.
type ElementCondition<R, X> = X extends never ? X : NoInfer<ElementMatch<ElementOf<FieldType<R>>, Unscoped<X>> & ScopeCheck<X, ElementScope<R>>>;
// A function passes the check of a filter type, so the raw form rejects it here.
type RawElementCondition<R, X> = X extends never ? X : X extends (...args: never[]) => unknown ? never : NoInfer<ElementMatch<ElementOf<FieldType<R>>, Unscoped<X>> & ScopeCheck<X, ElementScope<R>>>;

/** `$elemMatch` on an array of documents. The callback gets the references of one element. */
export function elemMatch<R extends FieldReference, const X>(reference: R, condition: (element: ElementReferences<R>) => ElementCondition<R, X>): FieldResult<R, { $elemMatch: Unscoped<X> }>;
/** `$elemMatch` with a raw condition on one element, also on an array of scalars. */
export function elemMatch<R extends FieldReference, const X>(reference: R, condition: RawElementCondition<R, X>): FieldResult<R, { $elemMatch: Unscoped<X> }>;
export function elemMatch(reference: FieldReference, condition: unknown): object {
	const body = typeof condition === 'function' ? condition(elementReferences(reference)) : condition;
	return field(reference, { $elemMatch: body });
}

// `$not` takes the operators of one field.
type FieldKeys<X> = Exclude<keyof X, typeof scope> & string;
type IsUnion<T, U = T> = T extends unknown ? ([U] extends [T] ? false : true) : never;
type OneField<X> = [FieldKeys<X>] extends [never]
	? { 'not() takes a condition on one field': never }
	: true extends IsUnion<FieldKeys<X>>
		? { 'not() takes a condition on one field. Use nor() for a condition on several fields': never }
		: FieldKeys<X> extends `$${string}`
			? { 'not() takes a condition on one field. Use nor() for $and, $or and $nor': never }
			: unknown;
type NotValue<V> = V extends RegExp ? V : Kind<V> extends 'operators' ? V : Kind<V> extends 'unknown' ? V | { $eq: V } : { $eq: V };

/** `{ field: { $not: ... } }`. The short form `{ field: value }` becomes `{ field: { $not: { $eq: value } } }`. */
export function not<const X extends object>(condition: X & OneField<X>): WithScope<{ [K in FieldKeys<X>]: { $not: NotValue<X[K]> } }, ScopeOf<X>> {
	const keys = Object.keys(condition);
	if (keys.length !== 1 || keys[0].startsWith('$')) throw new Error('not() takes a condition on one field. Use nor() for other conditions.');
	const value = (condition as Record<string, unknown>)[keys[0]];
	return { [keys[0]]: { $not: value instanceof RegExp || isOperatorObject(value) ? value : { $eq: value } } } as never;
}

// --- and, or, nor ---

// 'unknown' stands for a type that the runtime check can read either way.
type Kind<V> = [V] extends [Leaf | readonly unknown[]]
	? 'value'
	: [V] extends [object]
		? string extends keyof V
			? 'unknown'
			: [keyof V] extends [never]
				? 'unknown'
				: [Exclude<keyof V, `$${string}`>] extends [never]
					? 'operators'
					: 'value'
		: 'unknown';
// For each key that two conditions share: `true` if the runtime merges them, `false` if it does not,
// `boolean` if the types cannot tell.
type KeyMerges<K, A, B> = K extends `$${string}`
	? false
	: [Kind<A>, Kind<B>] extends ['operators', 'operators']
		? [keyof A & keyof B] extends [never]
			? true
			: false
		: 'value' extends Kind<A> | Kind<B>
			? false
			: boolean;
type PairMerges<A, B> = { [K in keyof A & keyof B]: KeyMerges<K, A[K], B[K]> }[keyof A & keyof B];
type AllPairs<List> = List extends readonly [infer First, ...infer Rest] ? (Rest[number] extends infer Other ? (Other extends unknown ? PairMerges<Unscoped<First>, Unscoped<Other>> : never) : never) | AllPairs<Rest> : never;
type MergeTwo<A, B> = { [K in keyof A | keyof B]: K extends keyof A ? (K extends keyof B ? Simplify<A[K] & B[K]> : A[K]) : B[K & keyof B] };
type MergeAll<List, Result = {}> = List extends readonly [infer First, ...infer Rest] ? MergeAll<Rest, MergeTwo<Result, Unscoped<First>>> : Result;
type UnscopedList<List> = { [I in keyof List]: Unscoped<List[I]> };

type AndForm<List, Merges> = [Merges] extends [never]
	? MergeAll<List>
	: [Merges] extends [true]
		? MergeAll<List>
		: [Merges] extends [false]
			? { $and: UnscopedList<List> }
			: MergeAll<List> | { $and: UnscopedList<List> };
/**
 * The result type of `and()`. It follows the runtime rule: one object if the conditions merge,
 * `$and` if they do not, and both as a union if the types cannot tell.
 */
export type And<List extends readonly unknown[]> = WithScope<
	number extends List['length']
		? Unscoped<List[number]> | { $and: UnscopedList<List> }
		: AndForm<List, AllPairs<List>>,
	ScopesIn<List[number]>
>;

/**
 * One object if no key repeats, or if each repeated key holds operator objects with different
 * operators: `and(gte(views, 100), lt(views, 1000))` gives `{ views: { $gte: 100, $lt: 1000 } }`.
 * Otherwise `{ $and: [...] }`.
 */
export function and<const List extends readonly object[]>(...conditions: List): And<List> {
	const merged: Record<string, unknown> = {};
	for (const condition of conditions) {
		for (const [key, value] of Object.entries(condition)) {
			if (!Object.hasOwn(merged, key)) {
				merged[key] = value;
				continue;
			}
			const existing = merged[key];
			const isDisjoint = isOperatorObject(existing) && isOperatorObject(value) && Object.keys(value).every((operator) => !Object.hasOwn(existing, operator));
			if (key.startsWith('$') || !isDisjoint) return { $and: [...conditions] } as never;
			merged[key] = { ...existing, ...value };
		}
	}
	return merged as never;
}
export function or<const List extends readonly object[]>(...conditions: List): WithScope<{ $or: UnscopedList<List> }, ScopesIn<List[number]>> {
	return { $or: [...conditions] } as never;
}
export function nor<const List extends readonly object[]>(...conditions: List): WithScope<{ $nor: UnscopedList<List> }, ScopesIn<List[number]>> {
	return { $nor: [...conditions] } as never;
}

type AnyCollection = { readonly $name: string; readonly $inferDocument: unknown };
type WritableCollection = AnyCollection & { readonly $inferInsert: unknown };
type FilterParameter<D, Name extends string, F> = F extends never ? F : NoInfer<StepFilter<D, Unscoped<F>> & UndefinedCheck<F> & ScopeCheck<F, Name>>;

/** A raw filter that the collection checks, also inside another helper: `or(filter(posts, { ... }), ...)`. */
export function filter<C extends AnyCollection, const F>(collection: C, condition: FilterParameter<DocumentOf<C>, C['$name'], F>): WithScope<Unscoped<F>, C['$name']> {
	return condition as never;
}

// ---------------------------------------------------------------------------------------------
// Projection and sort

type PartResult<R extends readonly FieldReference[], V> = WithScope<{ [K in PathOf<R[number]>]: V }, ScopeName<R[number]>>;
const parts = (references: readonly FieldReference[], value: unknown) => Object.fromEntries(references.map((reference) => [reference.$path, value]));

export function include<const R extends readonly FieldReference[]>(...references: R): PartResult<R, 1> {
	return parts(references, 1) as never;
}
export function exclude<const R extends readonly FieldReference[]>(...references: R): PartResult<R, 0> {
	return parts(references, 0) as never;
}
export function asc<R extends FieldReference>(reference: R): FieldResult<R, 1> {
	return field(reference, 1) as never;
}
export function desc<R extends FieldReference>(reference: R): FieldResult<R, -1> {
	return field(reference, -1) as never;
}

// Several parts merge into one object. A later key replaces an earlier one, as in a spread.
type Merged<List> = List extends readonly [infer First, ...infer Rest] ? Simplify<Omit<Unscoped<First>, keyof Merged<Rest>> & Merged<Rest>> : {};
// Each part must fit the type of the merged object, so the excess property check reports a wrong
// key of a raw part.
type PartsParameter<List, Expected, Name extends string> = { [I in keyof List]: Expected & ScopeCheck<List[I], Name> };
const merge = (list: readonly object[]) => Object.assign({}, ...list);

// ---------------------------------------------------------------------------------------------
// find and findOne

type FindOutput<M, R> = M extends 'findOne' ? R | null : R[];

export class FunctionsFind<in out M extends 'find' | 'findOne', in out Name extends string, in out D, in out R> implements Command<M, FindOutput<M, R>, FindMql> {
	declare readonly output?: FindOutput<M, R>;
	readonly method: M;
	readonly collection: string;
	readonly filter: object;
	readonly options: Record<string, unknown>;

	constructor(method: M, collection: string, filter: object, options: Record<string, unknown>) {
		this.method = method;
		this.collection = collection;
		this.filter = filter;
		this.options = options;
	}

	private with(options: Record<string, unknown>): never {
		return new FunctionsFind(this.method, this.collection, this.filter, { ...this.options, ...options }) as never;
	}
	/** One or more `include()` and `exclude()` results, or a raw projection. */
	project<const List extends readonly object[]>(
		...projection: List extends never ? List : PartsParameter<List, CheckedProjection<D, Merged<List>>, Name>
	): FunctionsFind<M, Name, D, ProjectionResult<D, Merged<List>>> {
		return this.with({ projection: merge(projection) });
	}
	/** One or more `asc()` and `desc()` results, or a raw sort document. */
	sort<const List extends readonly object[]>(...sort: List extends never ? List : PartsParameter<List, Sort<D, Merged<List>>, Name>): FunctionsFind<M, Name, D, R> {
		return this.with({ sort: merge(sort) });
	}
	skip(skip: number): FunctionsFind<M, Name, D, R> {
		return this.with({ skip });
	}
	limit(limit: number): FunctionsFind<M, Name, D, R> {
		return this.with({ limit });
	}
	toMql(): FindMql {
		return { collection: this.collection, filter: this.filter, options: this.options };
	}
}

export function find<C extends AnyCollection, const F = {}, const O = {}>(
	collection: C,
	filter?: FilterParameter<DocumentOf<C>, C['$name'], F>,
	options?: OptionsArgument<DocumentOf<C>, O>,
): FunctionsFind<'find', C['$name'], DocumentOf<C>, FindResult<DocumentOf<C>, O>> {
	return new FunctionsFind('find', collection.$name, filter ?? {}, { ...options });
}

export function findOne<C extends AnyCollection, const F = {}, const O = {}>(
	collection: C,
	filter?: FilterParameter<DocumentOf<C>, C['$name'], F>,
	options?: OptionsArgument<DocumentOf<C>, O>,
): FunctionsFind<'findOne', C['$name'], DocumentOf<C>, FindResult<DocumentOf<C>, O>> {
	return new FunctionsFind('findOne', collection.$name, filter ?? {}, { ...options });
}

// ---------------------------------------------------------------------------------------------
// Array elements in updates

interface ArrayFilter {
	readonly name: string;
	readonly condition: object;
}
// The entry that a reference of `filtered()` brings into `arrayFilters`. A map keeps it off the
// reference objects.
const arrayFilterOf = new WeakMap<object, ArrayFilter>();

// Adds `name.` before each field key, also inside `$and`, `$or` and `$nor`.
function prefixKeys(condition: object, name: string): object {
	return Object.fromEntries(
		Object.entries(condition).map(([key, value]) =>
			key === '$and' || key === '$or' || key === '$nor' ? [key, (value as object[]).map((item) => prefixKeys(item, name))] : key.startsWith('$') ? [key, value] : [`${name}.${key}`, value],
		),
	);
}

type PositionalReferences<R, Segment extends string> = FieldReference<ScopeName<R>, `${PathOf<R>}.${Segment}`, ElementOf<FieldType<R>>> &
	References<ScopeName<R>, ElementOf<FieldType<R>>, {}, `${PathOf<R>}.${Segment}.`>;

function positional(reference: FieldReference, segment: string, entry: ArrayFilter | undefined): object {
	const visit = (copy: object) => entry && arrayFilterOf.set(copy, entry);
	const path = `${reference.$path}.${segment}`;
	const result = { $collection: reference.$collection, $path: path, ...rebase(reference, reference.$collection, `${reference.$path}.`, `${path}.`, visit) };
	visit(result);
	return result;
}

/**
 * The references of the elements that `condition` selects, with the path `array.$[name]`. The
 * update builder adds the condition to `arrayFilters` under `name`.
 */
export function filtered<R extends FieldReference, const Name extends string, const X>(
	reference: R,
	name: Name,
	condition: (element: ElementReferences<R>) => ElementCondition<R, X>,
): PositionalReferences<R, `$[${Name}]`> {
	const body = condition(elementReferences(reference) as never) as object;
	return positional(reference, `$[${name}]`, { name, condition: prefixKeys(body, name) }) as never;
}
/** The references of every element, with the path `array.$[]`. */
export function each<R extends FieldReference>(reference: R): PositionalReferences<R, '$[]'> {
	return positional(reference, '$[]', undefined) as never;
}

// ---------------------------------------------------------------------------------------------
// updateOne and updateMany

type Operator = keyof UpdateOperators<{}, {}, {}, never>;
type OneUpdate<O extends string, P extends string> = { [K in O]: { [Q in P]: unknown } };
type TargetFields<D, I, O extends Operator, P extends string> = NonNullable<UpdateOperators<D, I, OneUpdate<O, P>, Identifiers<OneUpdate<O, P>>>[O]>;
// A path that the operator cannot take is reported on the reference. The value is then not checked.
type TargetCheck<D, I, O extends Operator, P extends string> = P extends keyof TargetFields<D, I, O, P> ? unknown : { [K in `${P} is not a target of ${O}`]: never };
type ValueFor<D, I, O extends Operator, P extends string> = P extends keyof TargetFields<D, I, O, P> ? Exclude<TargetFields<D, I, O, P>[P], undefined> : unknown;
type Target<Name extends string> = FieldReference<Name, string, unknown>;
type Value<V, D, I, O extends Operator, R> = V extends never ? V : NoInfer<ValueFor<D, I, O, PathOf<R>>>;
type Ids<R> = Identifiers<OneUpdate<'$set', PathOf<R>>>;
type UpdateMethod = 'updateOne' | 'updateMany';
type UpdateOptions = { upsert?: boolean | UpsertOptions };

export class FunctionsUpdate<in out M extends UpdateMethod, in out Name extends string, in out D, in out I, in out Known extends string> implements Command<M, UpdateResult, UpdateMql> {
	declare readonly output?: UpdateResult;
	readonly method: M;
	readonly collection: string;
	readonly filter: object;
	readonly update: Readonly<Record<string, object>>;
	readonly arrayFilters: readonly ArrayFilter[];
	readonly options: object;

	constructor(method: M, collection: string, filter: object, update: Readonly<Record<string, object>>, arrayFilters: readonly ArrayFilter[], options: object) {
		this.method = method;
		this.collection = collection;
		this.filter = filter;
		this.update = update;
		this.arrayFilters = arrayFilters;
		this.options = options;
	}

	private with(operator: string, fields: object, references: readonly object[]): never {
		const arrayFilters = [...this.arrayFilters];
		for (const reference of references) {
			const entry = arrayFilterOf.get(reference);
			if (!entry) continue;
			const same = arrayFilters.find((other) => other.name === entry.name);
			if (!same) arrayFilters.push(entry);
			else if (JSON.stringify(same.condition) !== JSON.stringify(entry.condition)) {
				throw new Error(`The array filter "${entry.name}" has two different conditions. Give each condition its own name.`);
			}
		}
		const update = { ...this.update, [operator]: { ...this.update[operator], ...fields } };
		return new FunctionsUpdate(this.method, this.collection, this.filter, update, arrayFilters, this.options) as never;
	}
	private target(operator: string, reference: FieldReference, value: unknown): never {
		return this.with(operator, { [reference.$path]: value }, [reference]);
	}

	set<R extends Target<Name>, const V>(reference: R & TargetCheck<D, I, '$set', PathOf<R>>, value: Value<V, D, I, '$set', R>): FunctionsUpdate<M, Name, D, I, Known | Ids<R>> {
		return this.target('$set', reference, value);
	}
	/** The server ignores the value of `$unset`, so this method writes ''. */
	unset<R extends Target<Name>>(reference: R & TargetCheck<D, I, '$unset', PathOf<R>>): FunctionsUpdate<M, Name, D, I, Known | Ids<R>> {
		return this.target('$unset', reference, '');
	}
	inc<R extends Target<Name>, const V>(reference: R & TargetCheck<D, I, '$inc', PathOf<R>>, value: Value<V, D, I, '$inc', R>): FunctionsUpdate<M, Name, D, I, Known | Ids<R>> {
		return this.target('$inc', reference, value);
	}
	mul<R extends Target<Name>, const V>(reference: R & TargetCheck<D, I, '$mul', PathOf<R>>, value: Value<V, D, I, '$mul', R>): FunctionsUpdate<M, Name, D, I, Known | Ids<R>> {
		return this.target('$mul', reference, value);
	}
	min<R extends Target<Name>, const V>(reference: R & TargetCheck<D, I, '$min', PathOf<R>>, value: Value<V, D, I, '$min', R>): FunctionsUpdate<M, Name, D, I, Known | Ids<R>> {
		return this.target('$min', reference, value);
	}
	max<R extends Target<Name>, const V>(reference: R & TargetCheck<D, I, '$max', PathOf<R>>, value: Value<V, D, I, '$max', R>): FunctionsUpdate<M, Name, D, I, Known | Ids<R>> {
		return this.target('$max', reference, value);
	}
	/** The value is one element, or the native modifier object `{ $each, $slice, $sort, $position }`. */
	push<R extends Target<Name>, const V>(reference: R & TargetCheck<D, I, '$push', PathOf<R>>, value: Value<V, D, I, '$push', R>): FunctionsUpdate<M, Name, D, I, Known | Ids<R>> {
		return this.target('$push', reference, value);
	}
	addToSet<R extends Target<Name>, const V>(reference: R & TargetCheck<D, I, '$addToSet', PathOf<R>>, value: Value<V, D, I, '$addToSet', R>): FunctionsUpdate<M, Name, D, I, Known | Ids<R>> {
		return this.target('$addToSet', reference, value);
	}
	/** The value is a condition on one element: a value or operators for a scalar, a raw filter for a document. */
	pull<R extends Target<Name>, const V>(reference: R & TargetCheck<D, I, '$pull', PathOf<R>>, value: Value<V, D, I, '$pull', R>): FunctionsUpdate<M, Name, D, I, Known | Ids<R>> {
		return this.target('$pull', reference, value);
	}
	pop<R extends Target<Name>, const V>(reference: R & TargetCheck<D, I, '$pop', PathOf<R>>, value: Value<V, D, I, '$pop', R>): FunctionsUpdate<M, Name, D, I, Known | Ids<R>> {
		return this.target('$pop', reference, value);
	}
	/**
	 * Merges a raw update document, for an operator that has no method: `apply(custom({ $bit: ... }))`.
	 * A `$[name]` path needs a `filtered()` reference with that name in an earlier method call.
	 */
	apply<const U>(update: U extends never ? U : NoInfer<UpdateArgument<D, I, {}, U, { arrayFilters: readonly { [K in Known]: unknown }[] }>>): FunctionsUpdate<M, Name, D, I, Known> {
		let next = this as FunctionsUpdate<M, Name, D, I, Known>;
		for (const [operator, fields] of Object.entries(update as object)) next = next.with(operator, fields, []);
		return next;
	}
	toMql(): UpdateMql {
		const arrayFilters = this.arrayFilters.map((entry) => entry.condition);
		const options = arrayFilters.length > 0 ? { ...this.options, arrayFilters } : this.options;
		return updateCommand(this.method, this.collection, this.filter, this.update, options).toMql();
	}
}

/** An update builder. Each method adds one path to its operator. */
export function updateOne<C extends WritableCollection, const F>(
	collection: C,
	filter: FilterParameter<DocumentOf<C>, C['$name'], F>,
	options: UpdateOptions = {},
): FunctionsUpdate<'updateOne', C['$name'], DocumentOf<C>, InsertOf<C>, never> {
	return new FunctionsUpdate('updateOne', collection.$name, filter, {}, [], options);
}
export function updateMany<C extends WritableCollection, const F>(
	collection: C,
	filter: FilterParameter<DocumentOf<C>, C['$name'], F>,
	options: UpdateOptions = {},
): FunctionsUpdate<'updateMany', C['$name'], DocumentOf<C>, InsertOf<C>, never> {
	return new FunctionsUpdate('updateMany', collection.$name, filter, {}, [], options);
}

// ---------------------------------------------------------------------------------------------
// aggregate

type BodyArgument<D, Name extends string, X> = X extends never ? X : NoInfer<StageBody<D, Name, X>>;

// `$lookup` takes the collection object in `from` and references in `localField` and `foreignField`.
type NameOf<X> = X extends { readonly $name: infer N } ? N : X;
type PathOrString<X> = X extends FieldReference<string, infer P> ? P : X;
type NativeLookup<X> = { [K in keyof X]: K extends 'from' ? NameOf<X[K]> : K extends 'localField' | 'foreignField' ? PathOrString<X[K]> : X[K] };
type LookupForm<Body, Source extends string, From> = Body extends unknown
	? {
			[K in keyof Body]: K extends 'from'
				? Body[K] | { readonly $name: Body[K] }
				: K extends 'localField'
					? Body[K] | FieldReference<Source, Body[K] & string>
					: K extends 'foreignField'
						? Body[K] | FieldReference<From & string, Body[K] & string>
						: Body[K];
		}
	: never;
type LookupParameter<D, Source extends string, X> = X extends never ? X : NoInfer<LookupForm<StageBody<D, '$lookup', NativeLookup<X>>, Source, NameOf<X[keyof X & 'from']>>>;

export class FunctionsAggregate<in out Name extends string, in out D> implements Command<'aggregate', Plain<D>[], AggregateMql> {
	declare readonly output?: Plain<D>[];
	readonly method = 'aggregate';
	readonly collection: Name;
	readonly pipeline: readonly object[];

	constructor(collection: Name, pipeline: readonly object[] = []) {
		this.collection = collection;
		this.pipeline = pipeline;
	}

	private stage(name: string, body: unknown): never {
		return new FunctionsAggregate(this.collection, [...this.pipeline, { [name]: body }]) as never;
	}
	/** Any stage object of the typed pipeline. `raw<T>()` passes a stage that the types do not know. */
	addStage<const X>(stage: X extends never ? X : NoInfer<StageFor<BlogSchema, Plain<D>, {}, X>>): FunctionsAggregate<Name, AfterStage<D, X>> {
		return new FunctionsAggregate(this.collection, [...this.pipeline, stage as object]) as never;
	}
	/** A helper result of this collection, or a raw filter on the current documents. */
	match<const X>(filter: X extends never ? X : NoInfer<StageBody<D, '$match', Unscoped<X>> & ScopeCheck<X, Name>>): FunctionsAggregate<Name, AfterStage<D, { $match: Unscoped<X> }>> {
		return this.stage('$match', filter);
	}
	project<const X>(projection: BodyArgument<D, '$project', X>): FunctionsAggregate<Name, AfterStage<D, { $project: X }>> {
		return this.stage('$project', projection);
	}
	/** Changes fields that exist. A key must be an existing field or path. Use `addFields` to add a field. */
	set<const X>(fields: BodyArgument<D, '$set', X>): FunctionsAggregate<Name, AfterStage<D, { $set: X }>> {
		return this.stage('$set', fields);
	}
	/** Adds fields and changes fields that exist. A key can add a top-level field, a field below an embedded document, a field in each element of an array of documents, or a new embedded document. */
	addFields<const X>(fields: BodyArgument<D, '$addFields', X>): FunctionsAggregate<Name, AfterStage<D, { $addFields: X }>> {
		return this.stage('$addFields', fields);
	}
	/** `from` takes a collection object or its name. `localField` and `foreignField` take references or paths. */
	lookup<const X>(lookup: LookupParameter<D, Name, X>): FunctionsAggregate<Name, AfterStage<D, { $lookup: NativeLookup<X> }>> {
		const native = Object.fromEntries(
			Object.entries(lookup as object).map(([key, value]) => [key, key === 'from' && typeof value === 'object' && value !== null ? (value as { $name: string }).$name : isReference(value) ? value.$path : value]),
		);
		return this.stage('$lookup', native);
	}
	unwind<const X>(path: BodyArgument<D, '$unwind', X>): FunctionsAggregate<Name, AfterStage<D, { $unwind: X }>> {
		return this.stage('$unwind', path);
	}
	group<const X>(group: BodyArgument<D, '$group', X>): FunctionsAggregate<Name, AfterStage<D, { $group: X }>> {
		return this.stage('$group', group);
	}
	/** One or more `asc()` and `desc()` results, or a raw sort document. */
	sort<const List extends readonly object[]>(...sort: List extends never ? List : PartsParameter<List, StageBody<D, '$sort', Merged<List>>, Name>): FunctionsAggregate<Name, D> {
		return this.stage('$sort', merge(sort));
	}
	limit(limit: number): FunctionsAggregate<Name, D> {
		return this.stage('$limit', limit);
	}
	skip(skip: number): FunctionsAggregate<Name, D> {
		return this.stage('$skip', skip);
	}
	toMql(): AggregateMql {
		return { collection: this.collection, pipeline: [...this.pipeline] };
	}
}

export function aggregate<C extends { readonly $name: keyof BlogSchema & string }>(collection: C): FunctionsAggregate<C['$name'], BlogSchema[C['$name']]> {
	return new FunctionsAggregate(collection.$name);
}
