// Operator methods on field references. Every method has the native operator name with its `$`.
// A query method returns a native condition, and an update method returns a native update
// document. The members that a result has in addition to its native keys are not enumerable.
import { isDeepStrictEqual } from 'node:util';
import type { Decimal128, ObjectId } from 'mongodb';
import type { Node } from './schema-core.ts';
import type { Plain, StageFor } from './pipeline.ts';
import type { DocumentOf, FindResult, InsertOf, OptionsArgument } from './step-api.ts';
import type { BsonTypeName, CheckedProjection, FilterArgument, Leaf, Operators, ProjectionResult, Sort, StepFilter, UndefinedCheck } from './step-filter.ts';
import type { OptionsArgument as UpdateOptionsArgument, UpdateArgument, UpdateDocument } from './step-update.ts';
import { type AfterStage, type AggregateMql, type Command, type FindMql, type StageBody, type UpdateCommand, updateCommand } from './chain.ts';
import { type FieldReference, type PathOf, refs } from './refs.ts';
import { type BlogSchema, posts, users } from '../schema.ts';

// ---------------------------------------------------------------------------------------------
// The type-only tag of a helper result

declare const helperType: unique symbol;
/** Types only: the fields that a helper result belongs to. `Name` tells two scopes apart, `D` is the document that its paths start from. */
export interface Scope<Name extends string = string, D = unknown> {
	name: Name;
	document: D;
}
/** Types only: the scope of a helper result. */
export interface Tagged<S> {
	readonly [helperType]?: S;
}
type ScopeOf<X> = X extends { readonly [helperType]?: infer S } ? (S extends Scope ? S : never) : never;
// A helper result can also stand in a raw `$and`, `$or` or `$nor` list.
type LogicalKey = '$and' | '$or' | '$nor';
type DeepScopeOf<X> = ScopeOf<X> | (X extends object ? { [K in keyof X & LogicalKey]: X[K] extends readonly (infer E)[] ? DeepScopeOf<E> : never }[keyof X & LogicalKey] : never);
type ScopeNames<X> = DeepScopeOf<X> extends infer S ? (S extends Scope<infer Name> ? Name : never) : never;
/** The native type of a helper result: the type without the query methods, `arrayFilters` and the tag. A raw object is its own native type. */
export type NativeOf<X> = IsTagged<X> extends true ? { [K in keyof X as K extends QueryMethodName | 'arrayFilters' | typeof helperType ? never : K]: X[K] } : X;

// The key of this type is the sentence that the error message shows.
type ScopeCheck<X, Name> = [Exclude<ScopeNames<X>, Name>] extends [never] ? unknown : { 'this helper result uses the fields of another scope': Exclude<ScopeNames<X>, Name> };

type UnionToIntersection<U> = (U extends unknown ? (value: U) => void : never) extends (value: infer I) => void ? I : never;
type IsUnion<T> = [T] extends [UnionToIntersection<T>] ? false : true;
// The document of the one scope that the tagged elements of `A` share. A raw element is checked
// against it. Without such a scope a raw element is not checked here.
type ScopeDocument<A extends readonly unknown[]> = ScopeOf<A[number]> extends infer S
	? [S] extends [never]
		? unknown
		: IsUnion<S> extends true
			? unknown
			: S extends Scope<string, infer D>
				? D
				: unknown
	: unknown;
type IsTagged<X> = [ScopeOf<X>] extends [never] ? false : true;
// The result of a callback: a helper result of the scope of the callback, or a raw filter on its document.
type CallbackCheck<R, S> = IsTagged<R> extends true ? ScopeCheck<R, S extends Scope<infer Name> ? Name : never> : S extends Scope<string, infer D> ? StepFilter<D, R> : unknown;

type Flat<T> = { [K in keyof T]: T[K] };

// ---------------------------------------------------------------------------------------------
// Field kinds

type Comparable = string | number | bigint | Date | ObjectId | Decimal128;
type Present<T> = Exclude<T, undefined | null>;
type ElementOf<T> = Present<T> extends readonly (infer E)[] ? E : never;
type Scalar<T> = Present<T> extends readonly (infer E)[] ? E : Present<T>;
type Has<T> = [T] extends [never] ? false : true;
type Inner<T> = T extends readonly (infer E)[] ? Inner<E> : T;
// A parent that can be missing or `null` makes every path below it able to be missing.
type Missing<T> = Extract<T, null | undefined> extends never ? never : undefined;
type IsArray<T> = Has<Extract<Present<T>, readonly unknown[]>>;

type Value<T> = Exclude<Operators<T>['$eq'], undefined>;
type NotValue<T> = Exclude<Operators<T>['$not'], undefined>;

declare const noOperator: unique symbol;
/** The operators of a reference before its first query method. */
type None = typeof noOperator;
type Added<Written, X> = [Written] extends [None] ? X : Flat<Omit<Written, keyof X> & X>;

/** A condition on one field. `Shown` is the value of the native object: the operators, or the value of a `$eq` alone. */
export type FieldCondition<S, P extends string, T, Written, Shown = Written> = { [K in P]: Shown } & QueryMethods<S, P, T, Written> & Tagged<S>;
type Next<S, P extends string, T, Written, X> = FieldCondition<S, P, T, Added<Written, X>>;

// `$not` takes operators. A `$eq` alone has the short form, so its value becomes `{ $eq: value }`.
type OperatorsOf<V> = IsOperators<V> extends true ? V : { $eq: V };
type FieldValue<R, P extends string> = NativeOf<R> extends { [K in P]: infer V } ? V : never;

interface CommonQuery<S, P extends string, T, Written> {
	/** Alone it gives the short form `{ path: value }`. With another operator it gives `{ $eq: value }`. */
	$eq<const V extends Value<T>>(value: V): [Written] extends [None] ? FieldCondition<S, P, T, { $eq: V }, V> : Next<S, P, T, Written, { $eq: V }>;
	$ne<const V extends Value<T>>(value: V): Next<S, P, T, Written, { $ne: V }>;
	$in<const V extends readonly Value<T>[]>(values: V): Next<S, P, T, Written, { $in: V }>;
	$nin<const V extends readonly Value<T>[]>(values: V): Next<S, P, T, Written, { $nin: V }>;
	$exists<const V extends boolean = true>(exists?: V): Next<S, P, T, Written, { $exists: V }>;
	$type<const V extends BsonTypeName | number | readonly (BsonTypeName | number)[]>(type: V): Next<S, P, T, Written, { $type: V }>;
	/** A native operator object of the field, also with `custom()`. */
	$is<const V>(operators: V extends never ? V : NoInfer<Operators<T>>): Next<S, P, T, Written, V>;
	$not<const R>(build: (field: QueryReference<S, P, T>) => (R extends never ? R : NoInfer<CallbackCheck<R, S>>)): Next<S, P, T, Written, { $not: OperatorsOf<FieldValue<R, P>> }>;
	$not<const V>(operators: V extends never ? V : NoInfer<NotValue<T>>): Next<S, P, T, Written, { $not: V }>;
}
interface ComparisonQuery<S, P extends string, T, Written, B = Extract<Scalar<T>, Comparable>> {
	$gt<const V extends B>(value: V): Next<S, P, T, Written, { $gt: V }>;
	$gte<const V extends B>(value: V): Next<S, P, T, Written, { $gte: V }>;
	$lt<const V extends B>(value: V): Next<S, P, T, Written, { $lt: V }>;
	$lte<const V extends B>(value: V): Next<S, P, T, Written, { $lte: V }>;
}
interface StringQuery<S, P extends string, T, Written> {
	$regex<const V extends RegExp | string, const O extends string = never>(pattern: V, options?: O): Next<S, P, T, Written, [O] extends [never] ? { $regex: V } : { $regex: V; $options: O }>;
}
interface ArrayQuery<S extends Scope, P extends string, T, Written, E = ElementOf<T>> {
	$all<const V extends readonly E[]>(values: V): Next<S, P, T, Written, { $all: V }>;
	$size<const V extends number>(size: V): Next<S, P, T, Written, { $size: V }>;
	/** The callback gets the references of one element, with paths that start at the element. */
	$elemMatch<const R>(build: (element: ElementReferences<S, P, E>) => (R extends never ? R : NoInfer<CallbackCheck<R, ElementScope<S, P, E>>>)): Next<S, P, T, Written, { $elemMatch: ElementMatchValue<R> }>;
	$elemMatch<const M>(filter: M extends never ? M : M extends Function ? never : NoInfer<E extends Leaf ? Operators<E> : StepFilter<E, M>>): Next<S, P, T, Written, { $elemMatch: M }>;
}
type QueryMethodName = keyof CommonQuery<never, string, never, never> | keyof ComparisonQuery<never, string, never, never> | keyof StringQuery<never, string, never, never> | keyof ArrayQuery<Scope, string, never, never>;
type QueryMethods<S, P extends string, T, Written> = CommonQuery<S, P, T, Written> &
	(Has<Extract<Scalar<T>, Comparable>> extends true ? ComparisonQuery<S, P, T, Written> : unknown) &
	(Has<Extract<Scalar<T>, string>> extends true ? StringQuery<S, P, T, Written> : unknown) &
	(IsArray<T> extends true ? ArrayQuery<S & Scope, P, T, Written> : unknown);

type ElementScope<S, P extends string, E> = Scope<`${S extends Scope<infer Name> ? Name : string}.${P}.$elemMatch`, E>;
// An element that is not a document gets one reference with the empty path. Its conditions are `{ '': operators }`.
type ElementReferences<S, P extends string, E> = E extends Leaf ? QueryReference<ElementScope<S, P, E>, '', E> : MethodReferences<ElementScope<S, P, E>, E, 'element'>;
type ElementMatchValue<R> = NativeOf<R> extends { '': infer V } ? OperatorsOf<V> : NativeOf<R>;
type QueryReference<S, P extends string, T> = FieldReference<S extends Scope<infer Name> ? Name : string, P, Inner<T>> & QueryMethods<S, P, T, None>;

// ---------------------------------------------------------------------------------------------
// Update methods

/** An update document. A document made from `$filtered()` references carries its `arrayFilters` entries in a member that is not enumerable. */
export type UpdatePart<S, Native, F extends readonly unknown[]> = Native & Tagged<S> & ([F] extends [readonly []] ? unknown : { readonly arrayFilters: F });
type FiltersOf<U> = U extends { readonly arrayFilters: infer F extends readonly unknown[] } ? F : [];
type Write<S, O extends string, P extends string, V, F extends readonly unknown[]> = UpdatePart<S, { [Operator in O]: { [K in P]: V } }, F>;

interface SetUpdate<S, P extends string, T, F extends readonly unknown[]> {
	$set<const V extends Exclude<T, undefined>>(value: V): Write<S, '$set', P, V, F>;
}
interface UnsetUpdate<S, P extends string, F extends readonly unknown[]> {
	$unset(): Write<S, '$unset', P, '', F>;
}
interface NumberUpdate<S, P extends string, F extends readonly unknown[]> {
	$inc<const V extends number>(value: V): Write<S, '$inc', P, V, F>;
	$mul<const V extends number>(value: V): Write<S, '$mul', P, V, F>;
}
interface ComparableUpdate<S, P extends string, T, F extends readonly unknown[]> {
	$min<const V extends Exclude<T, undefined>>(value: V): Write<S, '$min', P, V, F>;
	$max<const V extends Exclude<T, undefined>>(value: V): Write<S, '$max', P, V, F>;
}
type PushValue<E> = E | { $each: readonly E[]; $position?: number; $slice?: number; $sort?: 1 | -1 | (E extends Leaf ? never : Sort<E>) };
interface ArrayUpdate<S extends Scope, P extends string, T, F extends readonly unknown[], E = ElementOf<T>> {
	$push<const V extends PushValue<E>>(value: V): Write<S, '$push', P, V, F>;
	$addToSet<const V extends E | { $each: readonly E[] }>(value: V): Write<S, '$addToSet', P, V, F>;
	$pull<const V>(condition: V extends never ? V : NoInfer<E extends Leaf ? Value<E> | Operators<E> : StepFilter<E, V>>): Write<S, '$pull', P, V, F>;
	$pop<const V extends 1 | -1>(end: V): Write<S, '$pop', P, V, F>;
	/**
	 * The references of the elements that match the condition, with the path `array.$[name]`. An
	 * update document made from them carries the `arrayFilters` entry. The callback gets the
	 * references of one element, with paths that start at `name`.
	 */
	$filtered<const Name extends string, const R>(name: Name, build: (element: FilterReferences<S, P, Name, E>) => (R extends never ? R : NoInfer<CallbackCheck<R, FilterScope<S, P, Name, E>>>)): PositionalReferences<S, `${P}.$[${Name}]`, E, [...F, Flat<NativeOf<R>>]>;
	/** The references of every element, with the path `array.$[]`. */
	$each(): PositionalReferences<S, `${P}.$[]`, E, F>;
}
type UpdateMethods<S, P extends string, T, F extends readonly unknown[]> = SetUpdate<S, P, T, F> &
	(undefined extends T ? UnsetUpdate<S, P, F> : unknown) &
	([Present<T>] extends [number | bigint] ? NumberUpdate<S, P, F> : unknown) &
	([Present<T>] extends [Comparable] ? ComparableUpdate<S, P, T, F> : unknown) &
	(IsArray<T> extends true ? ArrayUpdate<S & Scope, P, T, F> : unknown);

type FilterScope<S, P extends string, Name extends string, E> = Scope<`${S extends Scope<infer N> ? N : string}.${P}.$[${Name}]`, { [K in Name]: E }>;
type FilterReferences<S, P extends string, Name extends string, E> = E extends Leaf ? QueryReference<FilterScope<S, P, Name, E>, Name, E> : MethodReferences<FilterScope<S, P, Name, E>, E, 'element', [], `${Name}.`>;
type PositionalReferences<S, P extends string, E, F extends readonly unknown[]> = FieldReference<S extends Scope<infer Name> ? Name : string, P, E> &
	UpdateMethods<S, P, E, F> &
	(E extends Leaf ? unknown : MethodReferences<S, E, 'positional', F, `${P}.`>);

// ---------------------------------------------------------------------------------------------
// References

/** `document`: query and update methods. `element`: query methods, for a condition on one element. `positional`: update methods, below `$[]` or `$[name]`. */
type Kind = 'document' | 'element' | 'positional';
type Methods<S, P extends string, T, K extends Kind, F extends readonly unknown[], InArray extends boolean> = (K extends 'positional' ? unknown : QueryMethods<S, P, T, None>) &
	(K extends 'element' ? unknown : InArray extends true ? unknown : UpdateMethods<S, P, T, F>);

/** The references of the fields of `D`, each with the methods that fit its type. A path below an array has no update methods: an update reaches an element only through `$each()` or `$filtered()`. */
export type MethodReferences<S, D, K extends Kind, F extends readonly unknown[] = [], Prefix extends string = '', Absent = never, InArray extends boolean = false> = {
	readonly [Key in keyof D & string]-?: FieldReference<S extends Scope<infer Name> ? Name : string, `${Prefix}${Key}`, Inner<D[Key]> | Absent> &
		Methods<S, `${Prefix}${Key}`, D[Key] | Absent, K, F, InArray> &
		(Inner<NonNullable<D[Key]>> extends infer V
			? V extends Leaf
				? unknown
				: MethodReferences<S, V, K, F, `${Prefix}${Key}.`, Absent | Missing<D[Key]>, InArray extends true ? true : IsArray<D[Key]>>
			: never);
};

type PlainObject = Record<string, unknown>;

function hide<T extends object>(target: T, members: object): T {
	for (const [key, value] of Object.entries(members)) Object.defineProperty(target, key, { value, enumerable: false });
	return target;
}

function elementOf(node: Node): Node {
	let inner = node;
	while (inner.kind === 'array') inner = inner.element!;
	return inner;
}

function nodeAt(shape: Record<string, Node>, path: string): Node {
	const [head, ...rest] = path.split('.');
	const node = shape[head];
	return rest.length === 0 ? node : nodeAt(elementOf(node).shape!, rest.join('.'));
}

function isOperators(value: unknown): value is PlainObject {
	return typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype && Object.keys(value).every((key) => key.startsWith('$'));
}

function condition(scope: string, path: string, node: Node, operators: PlainObject, short = false): object {
	return hide({ [path]: short ? operators.$eq : operators }, queryMethods(scope, path, node, operators));
}

function queryReference(scope: string, path: string, node: Node): object {
	return { $collection: scope, $path: path, ...queryMethods(scope, path, node) };
}

/** The references of the fields of `shape`. `refs()` builds the paths from the root of the shape, so the decorated `$path` puts `prefix` in front. */
function references(scope: string, shape: Record<string, Node>, prefix: string, kind: Kind, filters: readonly object[]): object {
	return refs({ $name: scope, $shape: shape, $inferDocument: undefined }, (reference) => {
		const path = prefix + reference.$path;
		const node = nodeAt(shape, reference.$path);
		const query = kind === 'positional' ? {} : queryMethods(scope, path, node);
		const update = kind === 'element' ? {} : updateMethods(scope, path, node, filters);
		return { $path: path, ...query, ...update };
	});
}

function elementReferences(scope: string, element: Node, prefix: string): object {
	return element.kind === 'object' ? references(scope, element.shape!, prefix ? `${prefix}.` : '', 'element', []) : queryReference(scope, prefix, element);
}

function positional(scope: string, path: string, element: Node, filters: readonly object[]): object {
	const children = element.kind === 'object' ? references(scope, element.shape!, `${path}.`, 'positional', filters) : {};
	return { $collection: scope, $path: path, ...updateMethods(scope, path, element, filters), ...children };
}

function queryMethods(scope: string, path: string, node: Node, operators?: PlainObject) {
	const next = (added: PlainObject) => condition(scope, path, node, { ...operators, ...added });
	return {
		$eq: (value: unknown) => (operators ? next({ $eq: value }) : condition(scope, path, node, { $eq: value }, true)),
		$ne: (value: unknown) => next({ $ne: value }),
		$in: (values: unknown) => next({ $in: values }),
		$nin: (values: unknown) => next({ $nin: values }),
		$exists: (exists = true) => next({ $exists: exists }),
		$type: (type: unknown) => next({ $type: type }),
		$is: (added: PlainObject) => next(added),
		$not: (value: unknown) => {
			if (typeof value !== 'function') return next({ $not: value });
			const result = value(queryReference(scope, path, node)) as PlainObject;
			return next({ $not: isOperators(result[path]) ? result[path] : { $eq: result[path] } });
		},
		$gt: (value: unknown) => next({ $gt: value }),
		$gte: (value: unknown) => next({ $gte: value }),
		$lt: (value: unknown) => next({ $lt: value }),
		$lte: (value: unknown) => next({ $lte: value }),
		$regex: (pattern: unknown, options?: string) => next(options === undefined ? { $regex: pattern } : { $regex: pattern, $options: options }),
		$all: (values: unknown) => next({ $all: values }),
		$size: (size: unknown) => next({ $size: size }),
		$elemMatch: (value: unknown) => {
			if (typeof value !== 'function') return next({ $elemMatch: value });
			const element = elementOf(node);
			const result = value(elementReferences(`${scope}.${path}.$elemMatch`, element, '')) as PlainObject;
			if (element.kind === 'object') return next({ $elemMatch: { ...result } });
			return next({ $elemMatch: isOperators(result['']) ? result[''] : { $eq: result[''] } });
		},
	};
}

function updatePart(update: PlainObject, filters: readonly object[]): object {
	return filters.length > 0 ? hide(update, { arrayFilters: filters }) : update;
}

function updateMethods(scope: string, path: string, node: Node, filters: readonly object[]) {
	const write = (operator: string, value: unknown) => updatePart({ [operator]: { [path]: value } }, filters);
	return {
		$set: (value: unknown) => write('$set', value),
		$unset: () => write('$unset', ''),
		$inc: (value: unknown) => write('$inc', value),
		$mul: (value: unknown) => write('$mul', value),
		$min: (value: unknown) => write('$min', value),
		$max: (value: unknown) => write('$max', value),
		$push: (value: unknown) => write('$push', value),
		$addToSet: (value: unknown) => write('$addToSet', value),
		$pull: (value: unknown) => write('$pull', value),
		$pop: (end: unknown) => write('$pop', end),
		$filtered: (name: string, build: (element: object) => object) => {
			const element = elementOf(node);
			// The spread keeps only the native keys of the condition.
			const entry = { ...build(elementReferences(`${scope}.${path}.$[${name}]`, element, name)) };
			return positional(scope, `${path}.$[${name}]`, element, [...filters, entry]);
		},
		$each: () => positional(scope, `${path}.$[]`, elementOf(node), filters),
	};
}

interface AnyCollection {
	readonly $name: string;
	readonly $shape: Record<string, Node>;
	readonly $inferDocument: unknown;
}
function methodReferences<C extends AnyCollection>(collection: C): MethodReferences<Scope<C['$name'], C['$inferDocument']>, C['$inferDocument'], 'document'> {
	return references(collection.$name, collection.$shape, '', 'document', []) as never;
}

export const postFields = methodReferences(posts);
export const userFields = methodReferences(users);

// ---------------------------------------------------------------------------------------------
// and, or, nor

// An operator object: every key starts with `$`. `{}` counts, which is the type of `custom()`.
type IsOperators<V> = V extends Leaf | readonly unknown[] ? false : V extends object ? (keyof V extends `$${string}` ? true : false) : false;
declare const cannotMerge: unique symbol;
type CannotMerge = typeof cannotMerge;
type MergeValue<A, B> = IsOperators<A> extends true ? (IsOperators<B> extends true ? ([keyof A & keyof B] extends [never] ? Flat<A & B> : CannotMerge) : CannotMerge) : CannotMerge;
type MergeTwo<A, B> = { [K in keyof A | keyof B]: K extends keyof A ? (K extends keyof B ? MergeValue<A[K], B[K]> : A[K]) : B[K & keyof B] };
type MergeAll<List, Merged = {}> = List extends readonly [infer First, ...infer Rest]
	? MergeTwo<Merged, NativeOf<First>> extends infer M
		? [Extract<M[keyof M], CannotMerge>] extends [never]
			? MergeAll<Rest, M>
			: CannotMerge
		: never
	: Merged;
type Natives<A extends readonly unknown[]> = { -readonly [I in keyof A]: NativeOf<A[I]> };
/** The native type of `and(...)`: one merged object, or `$and` when a key repeats with a value that cannot merge. */
export type AndNative<A extends readonly unknown[]> = MergeAll<A> extends infer M ? ([M] extends [CannotMerge] ? { $and: Natives<A> } : Flat<M>) : never;
type Combined<A extends readonly unknown[], Native> = Native & Tagged<DeepScopeOf<A[number]>>;
type ConditionArguments<A extends readonly unknown[], D = ScopeDocument<A>> = { [I in keyof A]: IsTagged<A[I]> extends true ? A[I] : unknown extends D ? A[I] : StepFilter<D, A[I]> };

/**
 * One condition that all conditions must meet. Without a repeated key the keys are merged. A key
 * that repeats with two operator objects that have no operator in common gets one operator
 * object. In every other case the result is `$and`.
 */
export function and<const A extends readonly unknown[]>(...conditions: A extends never ? A : NoInfer<ConditionArguments<A>>): Combined<A, AndNative<A>> {
	const merged: PlainObject = {};
	for (const item of conditions as readonly PlainObject[]) {
		for (const [key, value] of Object.entries(item)) {
			const before = merged[key];
			if (!(key in merged)) merged[key] = value;
			else if (isOperators(before) && isOperators(value) && Object.keys(value).every((operator) => !(operator in before))) merged[key] = { ...before, ...value };
			else return { $and: [...conditions] } as never;
		}
	}
	return merged as never;
}

export function or<const A extends readonly unknown[]>(...conditions: A extends never ? A : NoInfer<ConditionArguments<A>>): Combined<A, { $or: Natives<A> }> {
	return { $or: [...conditions] } as never;
}

export function nor<const A extends readonly unknown[]>(...conditions: A extends never ? A : NoInfer<ConditionArguments<A>>): Combined<A, { $nor: Natives<A> }> {
	return { $nor: [...conditions] } as never;
}

type AnyDocumentCollection = { readonly $name: string; readonly $inferDocument: unknown };
/** A raw filter, checked on the collection when it is written. The result carries the collection like a helper result. */
export function filter<C extends AnyDocumentCollection, const F>(collection: C, filter: FilterArgument<DocumentOf<C>, F>): F & Tagged<Scope<C['$name'], DocumentOf<C>>> {
	return filter as never;
}

// ---------------------------------------------------------------------------------------------
// combine

type OperatorKeys<A extends readonly unknown[]> = A[number] extends infer X ? (X extends unknown ? keyof NativeOf<X> : never) : never;
type FieldsOf<A extends readonly unknown[], O> = A[number] extends infer X ? (X extends unknown ? (O extends keyof NativeOf<X> ? NativeOf<X>[O] : never) : never) : never;
type CombineNative<A extends readonly unknown[]> = { [O in OperatorKeys<A>]: Flat<UnionToIntersection<FieldsOf<A, O>>> };
type Concat<A extends readonly unknown[]> = A extends readonly [infer First, ...infer Rest] ? [...FiltersOf<First>, ...Concat<Rest>] : [];
type UpdateArguments<A extends readonly unknown[], D = ScopeDocument<A>> = { [I in keyof A]: IsTagged<A[I]> extends true ? A[I] : unknown extends D ? A[I] : UpdateDocument<D, D, A[I]> };

/** One update document from several. The fields of one operator are merged. The `arrayFilters` entries are kept, and an entry that is equal to an earlier one is dropped. */
export function combine<const A extends readonly unknown[]>(...updates: A extends never ? A : NoInfer<UpdateArguments<A>>): UpdatePart<DeepScopeOf<A[number]>, CombineNative<A>, Concat<A>> {
	const result: Record<string, PlainObject> = {};
	const filters: object[] = [];
	for (const update of updates as readonly (Record<string, PlainObject> & { arrayFilters?: object[] })[]) {
		for (const [operator, fields] of Object.entries(update)) result[operator] = { ...result[operator], ...fields };
		for (const entry of update.arrayFilters ?? []) if (!filters.some((known) => isDeepStrictEqual(known, entry))) filters.push(entry);
	}
	return updatePart(result, filters) as never;
}

// ---------------------------------------------------------------------------------------------
// Projection and sort

type ReferenceScope<R> = R extends FieldReference<infer Name> ? Scope<Name> : never;
type Marks<R, Mark> = { [K in PathOf<R>]: Mark };

export function include<const R extends readonly FieldReference[]>(...references: R): Marks<R[number], 1> & Tagged<ReferenceScope<R[number]>> {
	return Object.fromEntries(references.map((reference) => [reference.$path, 1])) as never;
}
export function exclude<const R extends readonly FieldReference[]>(...references: R): Marks<R[number], 0> & Tagged<ReferenceScope<R[number]>> {
	return Object.fromEntries(references.map((reference) => [reference.$path, 0])) as never;
}
export function asc<R extends FieldReference>(reference: R): Marks<R, 1> & Tagged<ReferenceScope<R>> {
	return { [reference.$path]: 1 } as never;
}
export function desc<R extends FieldReference>(reference: R): Marks<R, -1> & Tagged<ReferenceScope<R>> {
	return { [reference.$path]: -1 } as never;
}

// ---------------------------------------------------------------------------------------------
// find and findOne

type FindOutput<M, R> = M extends 'findOne' ? R | null : R[];
type MergedParts<X extends readonly unknown[]> = Flat<UnionToIntersection<NativeOf<X[number]>>>;
// One parameter for each part, because a rest parameter of this form loses the literal types of a raw part.
type ProjectionPart<D, N, X, All extends readonly unknown[]> = X extends never ? X : NoInfer<CheckedProjection<D, MergedParts<All>> & ScopeCheck<X, N>>;
type SortPart<D, N, X, All extends readonly unknown[]> = X extends never ? X : NoInfer<Sort<D, MergedParts<All>> & ScopeCheck<X, N>>;

// The variance annotations stop TypeScript from measuring the variance by comparing the methods
// of two instantiations.
export class FindBuilder<in out M extends 'find' | 'findOne', in out D, in out R, in out N extends string> implements Command<M, FindOutput<M, R>, FindMql> {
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
		return new FindBuilder(this.method, this.collection, this.filter, { ...this.options, ...options }) as never;
	}
	/** One to three parts: `include()`, `exclude()` or raw projections. They are merged into one projection. */
	project<const A, const B = {}, const C = {}>(a: ProjectionPart<D, N, A, [A, B, C]>, b?: ProjectionPart<D, N, B, [A, B, C]>, c?: ProjectionPart<D, N, C, [A, B, C]>): FindBuilder<M, D, ProjectionResult<D, MergedParts<[A, B, C]>>, N> {
		return this.with({ projection: { ...a, ...b, ...c } });
	}
	/** One to three parts: `asc()`, `desc()` or raw sort documents, in the order of the sort. */
	sort<const A, const B = {}, const C = {}>(a: SortPart<D, N, A, [A, B, C]>, b?: SortPart<D, N, B, [A, B, C]>, c?: SortPart<D, N, C, [A, B, C]>): FindBuilder<M, D, R, N> {
		return this.with({ sort: { ...a, ...b, ...c } });
	}
	skip(skip: number): FindBuilder<M, D, R, N> {
		return this.with({ skip });
	}
	limit(limit: number): FindBuilder<M, D, R, N> {
		return this.with({ limit });
	}
	toMql(): FindMql {
		return { collection: this.collection, filter: this.filter, options: this.options };
	}
}

/** A helper result of the collection `C`, or a raw filter with the checks of the typed MQL. */
type FilterIn<C extends AnyDocumentCollection, F> = F extends never ? F : NoInfer<StepFilter<DocumentOf<C>, NativeOf<F>> & UndefinedCheck<NativeOf<F>> & ScopeCheck<F, C['$name']>>;

export function find<C extends AnyDocumentCollection, const F = {}, const O = {}>(
	collection: C,
	filter?: FilterIn<C, F>,
	options?: OptionsArgument<DocumentOf<C>, O>,
): FindBuilder<'find', DocumentOf<C>, FindResult<DocumentOf<C>, O>, C['$name']> {
	return new FindBuilder('find', collection.$name, filter ?? {}, { ...options });
}

export function findOne<C extends AnyDocumentCollection, const F = {}, const O = {}>(
	collection: C,
	filter?: FilterIn<C, F>,
	options?: OptionsArgument<DocumentOf<C>, O>,
): FindBuilder<'findOne', DocumentOf<C>, FindResult<DocumentOf<C>, O>, C['$name']> {
	return new FindBuilder('findOne', collection.$name, filter ?? {}, { ...options });
}

// ---------------------------------------------------------------------------------------------
// updateOne and updateMany

type WritableCollection = AnyDocumentCollection & { readonly $inferInsert: unknown };
type ArrayFiltersIn<O> = O extends { arrayFilters: infer F extends readonly unknown[] } ? F : [];
// The options that the server gets: the `arrayFilters` entries of the update follow those of the options.
type WithFilters<O, F extends readonly unknown[]> = [F] extends [readonly []] ? O : Omit<O, 'arrayFilters'> & { arrayFilters: [...ArrayFiltersIn<O>, ...F] };
type UpdateIn<C extends WritableCollection, F, U, O> = U extends never
	? U
	: NoInfer<UpdateArgument<DocumentOf<C>, InsertOf<C>, NativeOf<F>, NativeOf<U>, WithFilters<O, FiltersOf<U>>> & ScopeCheck<U, C['$name']>>;

function updateWithFilters<M extends 'updateOne' | 'updateMany'>(method: M, collection: string, filter: object, update: object, options: { arrayFilters?: readonly object[] } = {}): UpdateCommand<M> {
	const { arrayFilters } = update as { arrayFilters?: readonly object[] };
	if (!arrayFilters) return updateCommand(method, collection, filter, update, options);
	return updateCommand(method, collection, filter, update, { ...options, arrayFilters: [...(options.arrayFilters ?? []), ...arrayFilters] });
}

/** The update is a helper result, `combine(...)` or a raw update document. `arrayFilters` entries of the update go into the options. */
export function updateOne<C extends WritableCollection, const F, const U, const O = {}>(
	collection: C,
	filter: FilterIn<C, F>,
	update: UpdateIn<C, F, U, O>,
	options?: UpdateOptionsArgument<DocumentOf<C>, NativeOf<U>, O>,
): UpdateCommand<'updateOne'> {
	return updateWithFilters('updateOne', collection.$name, filter, update, options as object);
}

export function updateMany<C extends WritableCollection, const F, const U, const O = {}>(
	collection: C,
	filter: FilterIn<C, F>,
	update: UpdateIn<C, F, U, O>,
	options?: UpdateOptionsArgument<DocumentOf<C>, NativeOf<U>, O>,
): UpdateCommand<'updateMany'> {
	return updateWithFilters('updateMany', collection.$name, filter, update, options as object);
}

// ---------------------------------------------------------------------------------------------
// aggregate

type BodyArgument<D, Name extends string, X> = X extends never ? X : NoInfer<StageBody<D, Name, X>>;
type CollectionName<X> = X extends { readonly $name: infer Name extends string } ? Name : never;
// A collection object gives its name, and a reference gives its path.
type LookupNative<X> = { -readonly [K in keyof X]: X[K] extends FieldReference<string, infer P> ? P : X[K] extends { readonly $name: infer Name } ? Name : X[K] };
type LookupBody<D, N extends string, X, Body = StageBody<D, '$lookup', LookupNative<X>>> = X extends { from: string }
	? Body
	: {
			[K in keyof Body]: K extends 'from'
				? { readonly $name: Body[K] }
				: K extends 'localField'
					? FieldReference<N, Body[K] & string> | Body[K]
					: K extends 'foreignField'
						? FieldReference<CollectionName<X extends { from: infer From } ? From : never>, Body[K] & string> | Body[K]
						: Body[K];
		};

export class AggregateBuilder<in out D, in out N extends string> implements Command<'aggregate', Plain<D>[], AggregateMql> {
	declare readonly output?: Plain<D>[];
	readonly method = 'aggregate';
	readonly collection: string;
	readonly pipeline: readonly object[];

	constructor(collection: string, pipeline: readonly object[] = []) {
		this.collection = collection;
		this.pipeline = pipeline;
	}

	/** Any stage object of the typed pipeline. `raw<T>()` passes a stage that the types do not know. */
	addStage<const X>(stage: X extends never ? X : NoInfer<StageFor<BlogSchema, Plain<D>, {}, X>>): AggregateBuilder<AfterStage<D, X>, N> {
		return new AggregateBuilder(this.collection, [...this.pipeline, stage as object]);
	}
	private stage(name: string, body: unknown): never {
		return new AggregateBuilder(this.collection, [...this.pipeline, { [name]: body }]) as never;
	}
	/** A helper result of the collection, or a raw filter. */
	match<const X>(filter: X extends never ? X : NoInfer<StageBody<D, '$match', NativeOf<X>> & ScopeCheck<X, N>>): AggregateBuilder<AfterStage<D, { $match: NativeOf<X> }>, N> {
		return this.stage('$match', filter);
	}
	// After `$project` and `$group` the documents are no longer documents of the collection, so the
	// builder takes no helper result of the collection.
	project<const X>(projection: BodyArgument<D, '$project', X>): AggregateBuilder<AfterStage<D, { $project: X }>, never> {
		return this.stage('$project', projection);
	}
	/** Changes fields that exist. A key must be an existing field or path. Use `addFields` to add a field. */
	set<const X>(fields: BodyArgument<D, '$set', X>): AggregateBuilder<AfterStage<D, { $set: X }>, N> {
		return this.stage('$set', fields);
	}
	/** Adds fields and changes fields that exist. A key can add a top-level field, a field below an embedded document, a field in each element of an array of documents, or a new embedded document. */
	addFields<const X>(fields: BodyArgument<D, '$addFields', X>): AggregateBuilder<AfterStage<D, { $addFields: X }>, N> {
		return this.stage('$addFields', fields);
	}
	/** `from` takes a collection object or its name. `localField` and `foreignField` take references or paths. */
	lookup<const X>(lookup: X extends never ? X : NoInfer<LookupBody<D, N, X>>): AggregateBuilder<AfterStage<D, { $lookup: LookupNative<X> }>, N> {
		const native = Object.fromEntries(
			Object.entries(lookup as Record<string, unknown>).map(([key, value]) => {
				if (typeof value === 'object' && value !== null && '$path' in value) return [key, value.$path];
				if (typeof value === 'object' && value !== null && '$name' in value) return [key, value.$name];
				return [key, value];
			}),
		);
		return this.stage('$lookup', native);
	}
	unwind<const X>(path: BodyArgument<D, '$unwind', X>): AggregateBuilder<AfterStage<D, { $unwind: X }>, N> {
		return this.stage('$unwind', path);
	}
	group<const X>(group: BodyArgument<D, '$group', X>): AggregateBuilder<AfterStage<D, { $group: X }>, never> {
		return this.stage('$group', group);
	}
	/** `asc()`, `desc()` or a raw sort document. */
	sort<const X>(sort: X extends never ? X : NoInfer<StageBody<D, '$sort', {}> & ScopeCheck<X, N>>): AggregateBuilder<D, N> {
		return this.stage('$sort', sort);
	}
	limit(limit: number): AggregateBuilder<D, N> {
		return this.stage('$limit', limit);
	}
	skip(skip: number): AggregateBuilder<D, N> {
		return this.stage('$skip', skip);
	}
	toMql(): AggregateMql {
		return { collection: this.collection, pipeline: [...this.pipeline] };
	}
}

export function aggregate<C extends { readonly $name: keyof BlogSchema & string }>(collection: C): AggregateBuilder<BlogSchema[C['$name']], C['$name']> {
	return new AggregateBuilder(collection.$name);
}
