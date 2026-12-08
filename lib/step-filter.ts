// Filter, projection and sort types that read the document type that the schema infers.
// The values are native MQL objects. The types only check them.
// A dot path is never taken from a list of all paths. The call captures the literal as written, and
// the types offer only the keys one segment below each written prefix.
import type { Binary, Decimal128, Long, ObjectId, Timestamp } from 'mongodb';

export type Simplify<T> = { [K in keyof T]: T[K] } & {};

// Values that a path does not enter. A path ends at such a value.
export type Leaf = string | number | boolean | bigint | null | undefined | Date | RegExp | ObjectId | Decimal128 | Long | Binary | Timestamp | Uint8Array;

// ---------------------------------------------------------------------------------------------
// Paths, one segment at a time

// The value at a path. A path through an array gives the element, because a condition on such a
// path tests each element. A path that a value does not have gives `undefined`: the field is
// missing in that document. Thus a path that only some variants of a union have is optional.
export type PathValue<T, P extends string> = T extends readonly (infer E)[]
	? PathValue<E, P>
	: T extends Leaf
		? undefined
		: P extends `${infer Head}.${infer Rest}`
			? Head extends keyof T
				? PathValue<T[Head], Rest>
				: undefined
			: P extends keyof T
				? T[P]
				: undefined;

// The documents that a path can enter at a value: arrays are transparent, leaves end the path.
type Inner<T> = T extends readonly (infer E)[] ? Inner<E> : T extends Leaf ? never : T;
// `C extends unknown` distributes, so every variant of a union gives its keys. `keyof never` is
// `string | number | symbol`, so a prefix that does not exist must give `never` here, not `keyof`.
export type KeysOf<C> = C extends unknown ? keyof C & string : never;
// 'author.address.ci' gives 'author.address'. A key without a dot gives `never`.
export type Prefix<K> = K extends `${infer Head}.${infer Rest}` ? (Rest extends `${string}.${string}` ? `${Head}.${Prefix<Rest>}` : Head) : never;

/**
 * The dot keys one segment below each prefix of the written keys. A written key that is a valid
 * path is one of them. A written key that is not a valid path is not, so the excess property check
 * reports it on the key.
 */
type Continuations<D, K> = Prefix<K> extends infer P ? (P extends string ? `${P}.${KeysOf<Inner<PathValue<D, P>>>}` : never) : never;
// A written key that is a valid path gives only itself, so a finished key does not bring its
// siblings into the list of the next key.
export type StepPaths<D, Written> = Written extends unknown ? (Written extends Continuations<D, Written> ? Written : Continuations<D, Written>) : never;

// The value of a key in the captured literal, or `{}` for a key that the literal does not have.
type ValueIn<F, K> = K extends keyof F ? F[K] : {};

// ---------------------------------------------------------------------------------------------
// Query operators

type Element<T> = T extends readonly (infer E)[] ? E : T;
type Comparable = string | number | bigint | Date | ObjectId | Decimal128;

// The value of an equality. `T` can hold `undefined` for a field that can be missing. Such a field
// accepts `null`, because `{ field: null }` matches a missing field. An array field accepts one
// element or the whole array.
type Value<T> = (Exclude<T, undefined> extends infer V ? (V extends readonly (infer E)[] ? E | readonly E[] : V) : never) | (undefined extends T ? null : never);

export type BsonTypeName =
	| 'double'
	| 'string'
	| 'object'
	| 'array'
	| 'binData'
	| 'objectId'
	| 'bool'
	| 'date'
	| 'null'
	| 'regex'
	| 'javascript'
	| 'int'
	| 'timestamp'
	| 'long'
	| 'decimal'
	| 'minKey'
	| 'maxKey'
	| 'number';

interface CommonOperators<T> {
	$eq?: Value<T>;
	$ne?: Value<T>;
	$in?: readonly Value<T>[];
	$nin?: readonly Value<T>[];
	$exists?: boolean;
	$type?: BsonTypeName | number | readonly (BsonTypeName | number)[];
}
type ComparisonOperators<S> = [S] extends [never] ? {} : { $gt?: S; $gte?: S; $lt?: S; $lte?: S };
type StringOperators<S> = [S] extends [never] ? {} : { $regex?: RegExp | string; $options?: string };
type NumberOperators<S> = [S] extends [never] ? {} : { $mod?: readonly [divisor: number, remainder: number] };
type ArrayOperators<A, M> = [A] extends [never]
	? {}
	: {
			$size?: number;
			$all?: readonly Element<A>[];
			$elemMatch?: ElementMatch<Element<A>, M>;
		};
// `$elemMatch` on an array of documents takes a filter on the element, with the written filter `M`
// as its own captured literal. On an array of scalars it takes operators. The conditional type
// distributes, so each variant of a union gets its filter.
export type ElementMatch<E, M> = E extends Leaf ? Operators<E> : StepFilter<E, M>;
// Only the part of a written value that a nested filter needs is passed on. Most values give `{}`,
// so `Operators<T>` of the same field is the same type in every call.
export type ElementMatchIn<W> = W extends { $elemMatch: infer M } ? M : {};

/** The operators that fit the type `T` of a field or a path. `M` is the written `$elemMatch` value. */
export type Operators<T, M = {}, V = Exclude<T, undefined | null>, S = Element<V>> = CommonOperators<T> &
	ComparisonOperators<Extract<S, Comparable>> &
	StringOperators<Extract<S, string>> &
	NumberOperators<Extract<S, number | bigint>> &
	ArrayOperators<Extract<V, readonly unknown[]>, M> & {
		// `$not` takes operators, or a regular expression for a string.
		$not?: Operators<T> | ([Extract<S, string>] extends [never] ? never : RegExp);
	};

export type Condition<T, M = {}> = Value<T> | Operators<T, M>;

// ---------------------------------------------------------------------------------------------
// The filter

// Each element of `$and`, `$or` and `$nor` is a filter with its own captured literal. The mapped
// type keeps a tuple a tuple.
type LogicalList<D, F, O extends string> = F extends { readonly [K in O]: infer List extends readonly unknown[] } ? { [I in keyof List]: StepFilter<D, List[I]> } : readonly StepFilter<D, {}>[];

interface RootOperators<D, F> {
	$and?: LogicalList<D, F, '$and'>;
	$or?: LogicalList<D, F, '$or'>;
	$nor?: LogicalList<D, F, '$nor'>;
	$comment?: string;
	$text?: { $search: string; $language?: string; $caseSensitive?: boolean; $diacriticSensitive?: boolean };
	// Aggregation expressions are not typed here.
	$expr?: Record<string, unknown>;
}

// The top-level keys are a mapped type over `keyof D`. TypeScript keeps the link from such a key to
// the schema field, so "go to definition" from `title` in a filter leads to `title: string()`.
// The plain part depends only on `D`, so every call on a collection shares it. A plain part that
// depends on `F` is a new type in each call. Measured on 200 calls on one collection with 65 fields,
// it cost about 40 instantiations more for each call, and a conditional type that chose between the
// two cost more again.
type PlainFilter<D> = { [K in keyof D]?: Condition<D[K]> };
// A plain key with a written `$elemMatch` gets a second object for the same key, with the written
// value as the captured literal of the element filter. The value must fit both objects, and the
// excess property check accepts a key that either of them has. Thus dot keys inside `$elemMatch` work.
export type ElementMatchKeys<F> = { [K in keyof F]: F[K] extends { $elemMatch: unknown } ? K : never }[keyof F];
type WrittenElementMatch<D, F> = {
	[K in ElementMatchKeys<F> & keyof D]: Exclude<D[K], undefined | null> extends readonly (infer E)[] ? { $elemMatch: ElementMatch<E, ElementMatchIn<F[K & keyof F]>> } : {};
};

/** A filter on `D` for the written literal `F`. */
export type StepFilter<D, F> = PlainFilter<D> &
	WrittenElementMatch<D, F> & { [P in StepPaths<D, keyof F & string>]?: Condition<PathValue<D, P>, ElementMatchIn<ValueIn<F, P>>> } & RootOperators<D, F>;

/** The type for a variable that holds a filter. It has no dot paths, because a dot path is read from the filter as written. */
export type Filter<D> = StepFilter<D, {}>;

// ---------------------------------------------------------------------------------------------
// `undefined` in a filter

// Without `exactOptionalPropertyTypes`, every optional property accepts `undefined`, so the filter
// type alone cannot reject it. The call captures the type of the filter as written (`F`) and adds an
// object that has only the keys whose value can be `undefined`. Each such key gets its value type
// without `undefined`, so the compiler reports the key with "Type 'undefined' is not assignable".
// Only the offending keys are in that object. If it had all keys of `F`, a misspelled key would pass
// the excess property check.

type UndefinedMessage = 'undefined is not a filter value. Leave the key out, or use null or $exists.';

// An optional key does not count. Otherwise a variable of type `Filter<D>`, where every key is
// optional and thus accepts `undefined`, would be an error in every call. Such a variable is thus
// not checked.
type KeysWithUndefined<T> = { [K in keyof T]-?: {} extends Pick<T, K> ? never : true extends HasUndefined<T[K]> ? K : never }[keyof T];
export type HasUndefined<T> = undefined extends T
	? true
	: T extends Leaf
		? false
		: T extends readonly (infer E)[]
			? HasUndefined<E>
			: [KeysWithUndefined<T>] extends [never]
				? false
				: true;
// The mapped type keeps a tuple a tuple, so each element of `$and` or `$in` gets its own check.
// `F` must be a `const` type parameter for that.
type Defined<T> = [T] extends [undefined]
	? UndefinedMessage
	: T extends Leaf
		? Exclude<T, undefined>
		: T extends readonly unknown[]
			? { [I in keyof T]: true extends HasUndefined<T[I]> ? Defined<T[I]> : unknown }
			: { [K in KeysWithUndefined<T>]: Defined<T[K]> };

export type UndefinedCheck<F> = HasUndefined<F> extends true ? Defined<F> : unknown;

// `F` occurs alone in this conditional type, so TypeScript infers `F` from the argument. The
// condition is never true, so the argument must have the type of the second branch. `NoInfer` stops
// a second inference through that branch.
export type FilterArgument<D, F> = F extends never ? F : NoInfer<StepFilter<D, F> & UndefinedCheck<F>>;

// ---------------------------------------------------------------------------------------------
// Projection

type IncludeMark = 1 | true;
type ExcludeMark = 0 | false;
type ArrayProjection<T> = Exclude<T, undefined | null> extends readonly (infer E)[]
	? { $slice: number | readonly [skip: number, limit: number] } | { $elemMatch: ElementMatch<E, {}> }
	: never;

// `Mark` is `1 | true` for an inclusion and `0 | false` for an exclusion. The server rejects a
// projection that mixes the two, except for `_id`. `X` is the projection as written.
// As in the filter, the plain part depends only on `D`. The second object for a written `$elemMatch`
// of the filter is left out here: it cost about 100 instantiations for each call with a projection.
// `$elemMatch` in a projection thus takes plain keys of the element only.
type PlainProjection<D, Mark> = { [K in keyof D]?: (K extends '_id' ? IncludeMark | ExcludeMark : Mark) | ArrayProjection<D[K]> };
type ProjectionOf<D, Mark, X> = PlainProjection<D, Mark> & { [P in StepPaths<D, keyof X & string>]?: Mark };
export type Projection<D> = ProjectionOf<D, IncludeMark, {}> | ProjectionOf<D, ExcludeMark, {}>;

type KeysWith<X, Value> = { [K in keyof X]-?: X[K] extends Value ? K : never }[keyof X];
// An inclusion has a key other than `_id` with 1, `true` or `$elemMatch`. A projection with only
// `_id: 1` is an inclusion too. `$slice` alone keeps every other field.
type IsInclusion<X> = [Exclude<KeysWith<X, IncludeMark | { $elemMatch: unknown }>, '_id'>] extends [never] ? ([Exclude<keyof X, '_id'>] extends [never] ? (X extends { _id: IncludeMark } ? true : false) : false) : true;
export type CheckedProjection<D, X> = IsInclusion<X> extends true ? ProjectionOf<D, IncludeMark, X> : ProjectionOf<D, ExcludeMark, X>;

type Head<P> = P extends `${infer H}.${string}` ? H : never;
type Below<X, H extends string> = { [P in keyof X as P extends `${H}.${infer Rest}` ? Rest : never]: X[P] };

// Inside an embedded document, a key is kept if it is listed or if a listed path goes through it.
// An array of documents keeps the array and projects each element. A value that is not a document
// stays as it is: the server keeps `null` and scalars there.
type ProjectInside<T, X, Mode> = T extends readonly (infer E)[] ? ProjectInside<E, X, Mode>[] : T extends Leaf ? T : ProjectKeys<T, X, Mode>;
// `P` is a `Pick` of `T`, so this mapped type keeps the `?` modifier of each key.
type ProjectNested<P, X, Mode> = { [K in keyof P]: ProjectInside<P[K], Below<X, K & string>, Mode> };
type ProjectKeys<T, X, Mode, Heads = Head<keyof X>> = Simplify<
	Pick<T, (Mode extends 'include' ? KeysWith<X, IncludeMark | { $slice: unknown }> : Exclude<keyof T, KeysWith<X, ExcludeMark> | Heads>) & keyof T> &
		ProjectNested<Pick<T, Heads & keyof T>, X, Mode>
>;

/** The document type after the projection `X`. */
export type ProjectionResult<D, X> =
	IsInclusion<X> extends true
		? Simplify<
				// `_id` stays unless the projection excludes it.
				ProjectKeys<D, X & (X extends { _id: ExcludeMark } ? {} : { _id: 1 }), 'include'> &
					// `$elemMatch` returns the field only if an element matches.
					Partial<Pick<D, KeysWith<X, { $elemMatch: unknown }> & keyof D>>
			>
		: ProjectKeys<D, X, 'exclude'>;

// ---------------------------------------------------------------------------------------------
// Sort

export type SortDirection = 1 | -1 | { $meta: 'textScore' };
/** A sort document on `D` for the written literal `S`. */
export type Sort<D, S = {}> = { [K in keyof D]?: SortDirection } & { [P in StepPaths<D, keyof S & string>]?: SortDirection };
