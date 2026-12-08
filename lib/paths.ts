// Path strings with operator methods on the query, as in the chain of Mongoose. `where(path)`
// selects a dot path. The operator methods that follow depend on the type at that path, and each
// one adds a native condition to the filter. The filter, the update and the stages stay native MQL.
import type { UpdateResult } from 'mongodb';
import type { Plain, StageFor } from './pipeline.ts';
import type { DocumentOf, FindResult, InsertOf, OptionsArgument } from './step-api.ts';
import type { CheckedProjection, ElementMatch, ElementMatchIn, FilterArgument, Leaf, Operators, PathValue, ProjectionResult, Simplify, Sort, StepFilter, StepPaths, UndefinedCheck } from './step-filter.ts';
import type { Identifiers, IdentifierMap, UpdateDocument, UpdateOperators } from './step-update.ts';
import type { AfterStage, AggregateMql, FindMql, StageBody, UpdateMql } from './chain.ts';
import type { BlogSchema } from '../schema.ts';

type AnyCollection = { readonly $name: string; readonly $inferDocument: unknown };
type WritableCollection = AnyCollection & { readonly $inferInsert: unknown };

// ---------------------------------------------------------------------------------------------
// How two filters merge

type IsOperators<V> = V extends Leaf | readonly unknown[] ? false : [keyof V] extends [never] ? false : keyof V extends `$${string}` ? true : false;
type Mergeable<A, B> = [IsOperators<A>, IsOperators<B>] extends [true, true] ? ([keyof A & keyof B] extends [never] ? true : false) : false;
type Conflicts<F, X> = { [K in keyof X & keyof F]: K extends '$and' ? never : Mergeable<F[K], X[K]> extends true ? never : K }[keyof X & keyof F];
type AndOf<T> = T extends { readonly $and: infer A extends readonly unknown[] } ? A : [];

/**
 * The rule of `where()`: a new key is added. Two operator objects on one key merge if they have no
 * operator in common. Every other key that the filter already has goes into one new element of
 * `$and`, and the elements of a new `$and` are appended to the old ones.
 */
export type MergeFilter<F, X, Bad extends keyof X = Conflicts<F, X>, And extends readonly unknown[] = [...AndOf<F>, ...AndOf<X>, ...([Bad] extends [never] ? [] : [Simplify<Pick<X, Bad>>])]> = Simplify<
	{ [K in Exclude<keyof F, '$and'> | Exclude<keyof X, Bad | '$and'>]: K extends keyof F ? (K extends Exclude<keyof X, Bad> ? Simplify<F[K] & X[K]> : F[K]) : X[K & keyof X] } & (And extends [] ? {} : { $and: And })
>;

const isOperators = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date) && !(value instanceof RegExp) && Object.keys(value).length > 0 && Object.keys(value).every((key) => key.startsWith('$'));

function mergeFilter(filter: Record<string, unknown>, addition: Record<string, unknown>): Record<string, unknown> {
	const result = { ...filter };
	const and = [...((filter.$and as unknown[]) ?? [])];
	const conflicts: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(addition)) {
		const old = result[key];
		if (key === '$and') and.push(...(value as unknown[]));
		else if (!(key in result)) result[key] = value;
		else if (isOperators(old) && isOperators(value) && Object.keys(value).every((operator) => !(operator in old))) result[key] = { ...old, ...value };
		else conflicts[key] = value;
	}
	if (Object.keys(conflicts).length > 0) and.push(conflicts);
	if (and.length > 0) result.$and = and;
	return result;
}

// ---------------------------------------------------------------------------------------------
// The query types. One runtime class serves all of them. The types show each builder only the
// methods of its kind, and the operator methods only right after `where(path)`.

type Kind = 'filter' | 'find' | 'findOne' | 'updateOne' | 'updateMany';
export type FilterOf<Q> = Q extends { readonly filter: infer F } ? F : never;

/** The builder of a kind, with the filter `F` and the state `S` of the kind. */
type Host<K, C extends string, D, F, S> = K extends 'find' | 'findOne'
	? FindQuery<K, C, D, F, S>
	: K extends 'updateOne' | 'updateMany'
		? UpdateQuery<K, C, D, F, S & UpdateState>
		: FilterQuery<C, D, F>;
type AfterPath<K, C extends string, D, F, S, P extends string> = Host<K, C, D, F, S> & At<K, C, D, F, S, P>;
type Then<K, C extends string, D, F, S, P extends string, X> = AfterPath<K, C, D, MergeFilter<F, { [Key in P]: X }>, S, P>;

/** A callback gets an empty query of the same document and returns it with conditions. */
type Callback<C extends string, D> = (query: FilterQuery<C, D, {}>) => FilterQuery<C, D, any>;
type Branch<C extends string, D> = object | Callback<C, D>;
// A filter value is never a function, so a function member `where` or `toMql` marks a builder.
type AnyBuilder = { readonly where: Function } | { readonly toMql: Function };
type NotBuilder<X, Checked> = X extends AnyBuilder ? 'pass a callback that builds the condition, not a builder' : Checked;
type BranchFilter<B> = B extends (query: never) => infer Q ? FilterOf<Q> : B;
type CheckedBranches<C extends string, D, A> = { [I in keyof A]: A[I] extends (...args: never) => unknown ? Callback<C, D> : NotBuilder<A[I], FilterArgument<D, A[I]>> };
type BranchFilters<A> = { -readonly [I in keyof A]: BranchFilter<A[I]> };

// A top-level key, or one of the dot keys one segment below the written path.
type FilterPath<D, P> = (keyof D & string) | StepPaths<D, P>;

interface Filtering<in out K, in out C extends string, in out D, in out F, in out S> {
	readonly collection: C;
	readonly filter: F;
	/** A dot path, followed by operator methods, or a raw filter that is merged. */
	where<const T>(target: T extends never ? T : NoInfer<T extends string ? FilterPath<D, T> : NotBuilder<T, FilterArgument<D, T>>>): T extends string ? AfterPath<K, C, D, F, S, T> : Host<K, C, D, MergeFilter<F, T>, S>;
	or<const A extends readonly Branch<C, D>[]>(...branches: A & CheckedBranches<C, D, A>): Host<K, C, D, MergeFilter<F, { $or: BranchFilters<A> }>, S>;
	nor<const A extends readonly Branch<C, D>[]>(...branches: A & CheckedBranches<C, D, A>): Host<K, C, D, MergeFilter<F, { $nor: BranchFilters<A> }>, S>;
	and<const A extends readonly Branch<C, D>[]>(...branches: A & CheckedBranches<C, D, A>): Host<K, C, D, MergeFilter<F, { $and: BranchFilters<A> }>, S>;
}

export interface FilterQuery<in out C extends string, in out D, in out F> extends Filtering<'filter', C, D, F, {}> {}

// ---------------------------------------------------------------------------------------------
// The operator methods after `where(path)`. A group exists only if the typed MQL `Operators` of
// the type at the path has its operators.

type OperatorValue<T, Name extends string> = Exclude<Operators<T>[Name & keyof Operators<T>], undefined>;

interface CommonMethods<in out K, in out C extends string, in out D, in out F, in out S, in out P extends string, in out T> {
	equals<const V extends OperatorValue<T, '$eq'>>(value: V): Then<K, C, D, F, S, P, V>;
	ne<const V extends OperatorValue<T, '$ne'>>(value: V): Then<K, C, D, F, S, P, { $ne: V }>;
	in<const V extends OperatorValue<T, '$in'>>(values: V): Then<K, C, D, F, S, P, { $in: V }>;
	nin<const V extends OperatorValue<T, '$nin'>>(values: V): Then<K, C, D, F, S, P, { $nin: V }>;
	exists<const V extends boolean = true>(value?: V): Then<K, C, D, F, S, P, { $exists: V }>;
	/** A native operator object for the path, checked like the value of the key in a raw filter. */
	matches<const X>(operators: X extends never ? X : NoInfer<NotBuilder<X, Operators<T, ElementMatchIn<X>> & UndefinedCheck<X>>>): Then<K, C, D, F, S, P, X>;
}
interface ComparisonMethods<in out K, in out C extends string, in out D, in out F, in out S, in out P extends string, in out T> {
	gt<const V extends OperatorValue<T, '$gt'>>(value: V): Then<K, C, D, F, S, P, { $gt: V }>;
	gte<const V extends OperatorValue<T, '$gte'>>(value: V): Then<K, C, D, F, S, P, { $gte: V }>;
	lt<const V extends OperatorValue<T, '$lt'>>(value: V): Then<K, C, D, F, S, P, { $lt: V }>;
	lte<const V extends OperatorValue<T, '$lte'>>(value: V): Then<K, C, D, F, S, P, { $lte: V }>;
}
interface StringMethods<in out K, in out C extends string, in out D, in out F, in out S, in out P extends string> {
	regex<const V extends RegExp | string>(pattern: V): Then<K, C, D, F, S, P, { $regex: V }>;
}
interface NumberMethods<in out K, in out C extends string, in out D, in out F, in out S, in out P extends string> {
	mod<const Divisor extends number, const Remainder extends number>(divisor: Divisor, remainder: Remainder): Then<K, C, D, F, S, P, { $mod: [Divisor, Remainder] }>;
}
type ElementOf<T> = Exclude<T, undefined | null> extends readonly (infer E)[] ? E : never;
type ElementArgument<C extends string, E, X> = X extends (...args: never) => unknown ? Callback<C, E> : NotBuilder<X, ElementMatch<E, X> & UndefinedCheck<X>>;
interface ArrayMethods<in out K, in out C extends string, in out D, in out F, in out S, in out P extends string, in out T> {
	size<const V extends number>(length: V): Then<K, C, D, F, S, P, { $size: V }>;
	all<const V extends OperatorValue<T, '$all'>>(values: V): Then<K, C, D, F, S, P, { $all: V }>;
	/** A callback that builds the filter of one element, or the native `$elemMatch` value. */
	elemMatch<const X>(condition: X extends never ? X : NoInfer<ElementArgument<C, ElementOf<T>, X>>): Then<K, C, D, F, S, P, { $elemMatch: BranchFilter<X> }>;
}

type At<K, C extends string, D, F, S, P extends string, T = PathValue<D, P>, O = keyof Operators<T>> = CommonMethods<K, C, D, F, S, P, T> &
	('$gt' extends O ? ComparisonMethods<K, C, D, F, S, P, T> : {}) &
	('$regex' extends O ? StringMethods<K, C, D, F, S, P> : {}) &
	('$mod' extends O ? NumberMethods<K, C, D, F, S, P> : {}) &
	('$size' extends O ? ArrayMethods<K, C, D, F, S, P, T> : {});

// ---------------------------------------------------------------------------------------------
// find and findOne

type FindOutput<K, R> = K extends 'findOne' ? R | null : R[];

export interface FindQuery<in out K, in out C extends string, in out D, in out F, in out R> extends Filtering<K, C, D, F, R> {
	readonly method: K;
	/** Types only: the whole result. */
	readonly output?: FindOutput<K, R>;
	project<const X>(projection: X extends never ? X : NoInfer<CheckedProjection<D, X>>): FindQuery<K, C, D, F, ProjectionResult<D, X>>;
	sort<const X>(sort: X extends never ? X : NoInfer<Sort<D, X>>): FindQuery<K, C, D, F, R>;
	skip(skip: number): FindQuery<K, C, D, F, R>;
	limit(limit: number): FindQuery<K, C, D, F, R>;
	toMql(): FindMql;
}

// ---------------------------------------------------------------------------------------------
// updateOne and updateMany

interface UpdateState {
	insert: unknown;
	update: object;
	/** The identifiers that `arrayFilter()` has covered. */
	names: string;
	entries: readonly object[];
}
type WithUpdate<S extends UpdateState, U> = { insert: S['insert']; update: U; names: S['names']; entries: S['entries'] };
type MergeUpdate<U, X> = Simplify<{ [O in keyof U | keyof X]: O extends keyof U ? (O extends keyof X ? Simplify<U[O] & X[O]> : U[O]) : X[O & keyof X] }>;

// The fields of one operator for the written path `P` and value `V`, from the typed MQL update types.
type Fields<D, S extends UpdateState, Operator extends string, P extends string, V> = NonNullable<UpdateOperators<D, S['insert'], { [O in Operator]: { [Q in P]: V } }, Identifiers<S['update'] & { [O in Operator]: { [Q in P]: V } }> | S['names']>[Operator & keyof UpdateOperators<D, S['insert'], {}, never>]>;
// The server rejects an update that writes a path twice, or a path and a path inside it.
type WrittenPaths<U> = { [O in keyof U]: keyof U[O] & string }[keyof U];
type Overlap<P extends string, W> = W extends string ? (W extends P | `${P}.${string}` ? W : P extends `${W}.${string}` ? W : never) : never;
type UpdatePath<D, S extends UpdateState, Operator extends string, P extends string, V> = P extends never
	? P
	: NoInfer<[Overlap<P, WrittenPaths<S['update']>>] extends [never] ? keyof Fields<D, S, Operator, P, V> & string : `the update already writes '${Overlap<P, WrittenPaths<S['update']>>}'`>;
type UpdateValue<D, S extends UpdateState, Operator extends string, P extends string, V> = V extends never ? V : NoInfer<Exclude<Fields<D, S, Operator, P, V>[P & keyof Fields<D, S, Operator, P, V>], undefined>>;
type Write<K, C extends string, D, F, S extends UpdateState, Operator extends string> = <const P extends string, const V>(
	path: UpdatePath<D, S, Operator, P, V>,
	value: UpdateValue<D, S, Operator, P, V>,
) => UpdateQuery<K, C, D, F, WithUpdate<S, MergeUpdate<S['update'], { [O in Operator]: { [Q in P]: V } }>>>;

// A filter of `arrayFilters` names its identifier in each key: `{ 'popular.likes': ... }`.
type Prefixed<F, N extends string> = {
	[Key in keyof F as Key extends `$${string}` ? Key : `${N}.${Key & string}`]: Key extends '$and' | '$or' | '$nor' ? { [I in keyof F[Key]]: Prefixed<F[Key][I], N> } : F[Key];
};
// A callback or a filter on a document element, or a condition on a scalar element.
type ElementAt<D, S extends UpdateState, N> = IdentifierMap<D, S['update']>[N & keyof IdentifierMap<D, S['update']>];
type RawEntry<E, X> = NotBuilder<X, (E extends Leaf ? Operators<E> | E : StepFilter<E, X>) & UndefinedCheck<X>>;
// A union of a function type with the all-optional `Operators<string>` rejects a valid operator
// object, so an array of scalars takes no callback.
type EntryCallback<C extends string, E, R> = E extends Leaf ? never : (element: FilterQuery<C, E, {}>) => R;
type Entry<E, N extends string, X> = E extends Leaf ? { [Key in N]: X } : Simplify<Prefixed<X, N>>;
type Unused<S extends UpdateState> = Exclude<Identifiers<S['update']>, S['names']>;

type Missing<S extends UpdateState> = [keyof S['update']] extends [never]
	? { 'the update has no operator': true }
	: [Unused<S>] extends [never]
		? unknown
		: { 'arrayFilters has no entry for these identifiers': Unused<S> };
type UpdateOutput<S extends UpdateState> = unknown extends Missing<S> ? UpdateResult : Missing<S>;

export interface UpdateQuery<in out K, in out C extends string, in out D, in out F, in out S extends UpdateState> extends Filtering<K, C, D, F, S> {
	readonly method: K;
	/** Types only: the whole result, or the reason why the update is not complete. */
	readonly output?: UpdateOutput<S>;
	readonly update: S['update'];
	set: Write<K, C, D, F, S, '$set'>;
	inc: Write<K, C, D, F, S, '$inc'>;
	mul: Write<K, C, D, F, S, '$mul'>;
	min: Write<K, C, D, F, S, '$min'>;
	max: Write<K, C, D, F, S, '$max'>;
	push: Write<K, C, D, F, S, '$push'>;
	addToSet: Write<K, C, D, F, S, '$addToSet'>;
	pull: Write<K, C, D, F, S, '$pull'>;
	pop: Write<K, C, D, F, S, '$pop'>;
	unset<const P extends string>(path: UpdatePath<D, S, '$unset', P, ''>): UpdateQuery<K, C, D, F, WithUpdate<S, MergeUpdate<S['update'], { $unset: { [Q in P]: '' } }>>>;
	/** A native update document, merged operator by operator. Use it for an operator that has no method. */
	mergeUpdate<const X>(update: X extends never ? X : NoInfer<NotBuilder<X, UpdateDocument<D, S['insert'], X>>>): UpdateQuery<K, C, D, F, WithUpdate<S, MergeUpdate<S['update'], X>>>;
	/** The entry of `arrayFilters` for an identifier of the update, as a filter on one element. */
	arrayFilter<const N extends string, R extends FilterQuery<C, ElementAt<D, S, N>, any>, const X = never>(
		name: N extends never ? N : NoInfer<Unused<S>>,
		filter: EntryCallback<C, ElementAt<D, S, N>, R> | (X extends never ? X : NoInfer<RawEntry<ElementAt<D, S, N>, X>>),
	): UpdateQuery<K, C, D, F, { insert: S['insert']; update: S['update']; names: S['names'] | N; entries: [...S['entries'], Entry<ElementAt<D, S, N>, N, [X] extends [never] ? FilterOf<R> : X>] }>;
	toMql(this: Missing<S>): UpdateMql;
}

// ---------------------------------------------------------------------------------------------
// The runtime class

type Raw = Record<string, unknown>;
const logical = new Set(['$and', '$or', '$nor']);

function prefixed(filter: Raw, name: string): Raw {
	return Object.fromEntries(
		Object.entries(filter).map(([key, value]) => (logical.has(key) ? [key, (value as Raw[]).map((item) => prefixed(item, name))] : key.startsWith('$') ? [key, value] : [`${name}.${key}`, value])),
	);
}

interface State {
	kind: Kind;
	collection: string;
	filter: Raw;
	path?: string;
	options: Raw;
	update: Raw;
	arrayFilters: Raw[];
}

class PathQuery {
	readonly method: Kind;
	readonly collection: string;
	readonly filter: Raw;
	readonly update: Raw;
	readonly #state: State;

	constructor(state: State) {
		this.#state = state;
		this.method = state.kind;
		this.collection = state.collection;
		this.filter = state.filter;
		this.update = state.update;
	}

	// Every method except an operator method ends the current path.
	#next(changes: Partial<State>): never {
		return new PathQuery({ ...this.#state, path: undefined, ...changes }) as never;
	}
	#branch(branch: unknown): Raw {
		return typeof branch === 'function' ? branch(new PathQuery({ kind: 'filter', collection: this.collection, filter: {}, options: {}, update: {}, arrayFilters: [] })).filter : (branch as Raw);
	}
	#condition(condition: unknown): never {
		const path = this.#state.path;
		if (path === undefined) throw new Error('An operator method needs a path. Call where(path) before it.');
		return this.#next({ filter: mergeFilter(this.filter, { [path]: condition }), path });
	}
	#write(operator: string, path: string, value: unknown): never {
		return this.#next({ update: { ...this.update, [operator]: { ...(this.update[operator] as Raw), [path]: value } } });
	}

	where(target: string | Raw): never {
		return typeof target === 'string' ? this.#next({ path: target }) : this.#next({ filter: mergeFilter(this.filter, target) });
	}
	or(...branches: unknown[]): never {
		return this.#next({ filter: mergeFilter(this.filter, { $or: branches.map((branch) => this.#branch(branch)) }) });
	}
	nor(...branches: unknown[]): never {
		return this.#next({ filter: mergeFilter(this.filter, { $nor: branches.map((branch) => this.#branch(branch)) }) });
	}
	and(...branches: unknown[]): never {
		return this.#next({ filter: mergeFilter(this.filter, { $and: branches.map((branch) => this.#branch(branch)) }) });
	}

	equals(value: unknown): never {
		return this.#condition(value);
	}
	ne(value: unknown): never {
		return this.#condition({ $ne: value });
	}
	in(values: unknown): never {
		return this.#condition({ $in: values });
	}
	nin(values: unknown): never {
		return this.#condition({ $nin: values });
	}
	exists(value = true): never {
		return this.#condition({ $exists: value });
	}
	matches(operators: Raw): never {
		return this.#condition(operators);
	}
	gt(value: unknown): never {
		return this.#condition({ $gt: value });
	}
	gte(value: unknown): never {
		return this.#condition({ $gte: value });
	}
	lt(value: unknown): never {
		return this.#condition({ $lt: value });
	}
	lte(value: unknown): never {
		return this.#condition({ $lte: value });
	}
	regex(pattern: RegExp | string): never {
		return this.#condition({ $regex: pattern });
	}
	mod(divisor: number, remainder: number): never {
		return this.#condition({ $mod: [divisor, remainder] });
	}
	size(length: number): never {
		return this.#condition({ $size: length });
	}
	all(values: unknown): never {
		return this.#condition({ $all: values });
	}
	elemMatch(condition: unknown): never {
		return this.#condition({ $elemMatch: this.#branch(condition) });
	}

	project(projection: Raw): never {
		return this.#next({ options: { ...this.#state.options, projection } });
	}
	sort(sort: Raw): never {
		return this.#next({ options: { ...this.#state.options, sort } });
	}
	skip(skip: number): never {
		return this.#next({ options: { ...this.#state.options, skip } });
	}
	limit(limit: number): never {
		return this.#next({ options: { ...this.#state.options, limit } });
	}

	set(path: string, value: unknown): never {
		return this.#write('$set', path, value);
	}
	unset(path: string): never {
		return this.#write('$unset', path, '');
	}
	inc(path: string, value: unknown): never {
		return this.#write('$inc', path, value);
	}
	mul(path: string, value: unknown): never {
		return this.#write('$mul', path, value);
	}
	min(path: string, value: unknown): never {
		return this.#write('$min', path, value);
	}
	max(path: string, value: unknown): never {
		return this.#write('$max', path, value);
	}
	push(path: string, value: unknown): never {
		return this.#write('$push', path, value);
	}
	addToSet(path: string, value: unknown): never {
		return this.#write('$addToSet', path, value);
	}
	pull(path: string, value: unknown): never {
		return this.#write('$pull', path, value);
	}
	pop(path: string, value: 1 | -1): never {
		return this.#write('$pop', path, value);
	}
	mergeUpdate(update: Raw): never {
		const merged = { ...this.update };
		for (const [operator, fields] of Object.entries(update)) merged[operator] = { ...(merged[operator] as Raw), ...(fields as Raw) };
		return this.#next({ update: merged });
	}
	arrayFilter(name: string, filter: unknown): never {
		const built = this.#branch(filter);
		// A filter on a document element has a key that is a field or a logical operator. Anything else is a condition on a scalar element.
		const isDocumentFilter = typeof built === 'object' && built !== null && !Array.isArray(built) && Object.keys(built).some((key) => !key.startsWith('$') || logical.has(key));
		const entry = isDocumentFilter ? prefixed(built, name) : { [name]: built };
		return this.#next({ arrayFilters: [...this.#state.arrayFilters, entry] });
	}

	toMql(): FindMql | UpdateMql {
		const { kind, collection, filter, options, update, arrayFilters } = this.#state;
		if (kind === 'updateOne' || kind === 'updateMany') return { collection, filter, update, options: arrayFilters.length > 0 ? { arrayFilters } : {} };
		return { collection, filter, options };
	}
}

function start(kind: Kind, collection: AnyCollection, filter: unknown, options: unknown): never {
	return new PathQuery({ kind, collection: collection.$name, filter: { ...(filter as Raw) }, options: { ...(options as Raw) }, update: {}, arrayFilters: [] }) as never;
}

export function find<C extends AnyCollection, const F = {}, const O = {}>(
	collection: C,
	filter?: FilterArgument<DocumentOf<C>, F>,
	options?: OptionsArgument<DocumentOf<C>, O>,
): FindQuery<'find', C['$name'], DocumentOf<C>, F, FindResult<DocumentOf<C>, O>> {
	return start('find', collection, filter, options);
}

export function findOne<C extends AnyCollection, const F = {}, const O = {}>(
	collection: C,
	filter?: FilterArgument<DocumentOf<C>, F>,
	options?: OptionsArgument<DocumentOf<C>, O>,
): FindQuery<'findOne', C['$name'], DocumentOf<C>, F, FindResult<DocumentOf<C>, O>> {
	return start('findOne', collection, filter, options);
}

type NewUpdate<C> = { insert: InsertOf<C>; update: {}; names: never; entries: [] };

export function updateOne<C extends WritableCollection, const F = {}>(collection: C, filter?: FilterArgument<DocumentOf<C>, F>): UpdateQuery<'updateOne', C['$name'], DocumentOf<C>, F, NewUpdate<C>> {
	return start('updateOne', collection, filter, {});
}

export function updateMany<C extends WritableCollection, const F = {}>(collection: C, filter?: FilterArgument<DocumentOf<C>, F>): UpdateQuery<'updateMany', C['$name'], DocumentOf<C>, F, NewUpdate<C>> {
	return start('updateMany', collection, filter, {});
}

// ---------------------------------------------------------------------------------------------
// aggregate: the stage methods of the shared chain, and `match()` also takes a callback.

type BodyArgument<D, Name extends string, X> = X extends never ? X : NoInfer<StageBody<D, Name, X>>;
// A path of the callback is checked against the document at that stage.
type MatchArgument<C extends string, D, X> = X extends never ? X : NoInfer<X extends (...args: never) => unknown ? Callback<C, Plain<D>> : NotBuilder<X, StageBody<D, '$match', X>>>;

export class PathAggregate<in out C extends string, in out D> {
	declare readonly output?: Plain<D>[];
	readonly method = 'aggregate';
	readonly collection: C;
	readonly pipeline: readonly object[];

	constructor(collection: C, pipeline: readonly object[] = []) {
		this.collection = collection;
		this.pipeline = pipeline;
	}

	/** Any stage object of the typed pipeline. `raw<T>()` passes a stage that the types do not know. */
	addStage<const X>(stage: X extends never ? X : NoInfer<StageFor<BlogSchema, Plain<D>, {}, X>>): PathAggregate<C, AfterStage<D, X>> {
		return new PathAggregate(this.collection, [...this.pipeline, stage as object]);
	}
	private stage(name: string, body: unknown): never {
		return new PathAggregate(this.collection, [...this.pipeline, { [name]: body }]) as never;
	}
	match<const X>(filter: MatchArgument<C, D, X>): PathAggregate<C, AfterStage<D, { $match: BranchFilter<X> }>> {
		const body = typeof filter === 'function' ? filter(new PathQuery({ kind: 'filter', collection: this.collection, filter: {}, options: {}, update: {}, arrayFilters: [] }) as never).filter : filter;
		return this.stage('$match', body);
	}
	project<const X>(projection: BodyArgument<D, '$project', X>): PathAggregate<C, AfterStage<D, { $project: X }>> {
		return this.stage('$project', projection);
	}
	/** Changes fields that exist. A key must be an existing field or path. Use `addFields` to add a field. */
	set<const X>(fields: BodyArgument<D, '$set', X>): PathAggregate<C, AfterStage<D, { $set: X }>> {
		return this.stage('$set', fields);
	}
	/** Adds fields and changes fields that exist. A key can add a top-level field, a field below an embedded document, a field in each element of an array of documents, or a new embedded document. */
	addFields<const X>(fields: BodyArgument<D, '$addFields', X>): PathAggregate<C, AfterStage<D, { $addFields: X }>> {
		return this.stage('$addFields', fields);
	}
	lookup<const X>(lookup: BodyArgument<D, '$lookup', X>): PathAggregate<C, AfterStage<D, { $lookup: X }>> {
		return this.stage('$lookup', lookup);
	}
	unwind<const X>(path: BodyArgument<D, '$unwind', X>): PathAggregate<C, AfterStage<D, { $unwind: X }>> {
		return this.stage('$unwind', path);
	}
	group<const X>(group: BodyArgument<D, '$group', X>): PathAggregate<C, AfterStage<D, { $group: X }>> {
		return this.stage('$group', group);
	}
	sort(sort: StageBody<D, '$sort', {}>): PathAggregate<C, D> {
		return this.stage('$sort', sort);
	}
	limit(limit: number): PathAggregate<C, D> {
		return this.stage('$limit', limit);
	}
	skip(skip: number): PathAggregate<C, D> {
		return this.stage('$skip', skip);
	}
	toMql(): AggregateMql {
		return { collection: this.collection, pipeline: [...this.pipeline] };
	}
}

export function aggregate<C extends { readonly $name: keyof BlogSchema & string }>(collection: C): PathAggregate<C['$name'], BlogSchema[C['$name']]> {
	return new PathAggregate(collection.$name);
}
