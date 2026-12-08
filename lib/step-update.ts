// Update operator types on the document type and the insert type that the schema infers.
// The values are native MQL update documents. The types only check them.
// As in `filter.ts`, no list of all paths is built. Each operator offers the keys one segment below
// the prefixes that the captured update writes in that operator.
import type { ObjectId } from 'mongodb';
import type { Simplify } from './syntax-core.ts';
import type { Condition, HasUndefined, KeysOf, Leaf, Prefix, Sort, StepFilter, UndefinedCheck as FilterUndefinedCheck } from './step-filter.ts';

type Comparable = string | number | bigint | Date | ObjectId | import('mongodb').Decimal128;

// ---------------------------------------------------------------------------------------------
// Paths of an update

/** The form of a filtered positional segment that completion offers while the update and `arrayFilters` have no identifier. */
export type Placeholder = 'identifier';
type IsPositional<S> = S extends '$' | `$[${string}]` ? true : false;

type At<T, K> = K extends keyof T ? T[K] : never;
type ElementOf<V> = Exclude<V, undefined | null> extends readonly (infer E)[] ? E : never;
type HasPositional<P> = P extends `${string}$${string}` ? true : false;

// The value at a path. In an update, an array is not transparent: a path goes into an element only
// through `$`, `$[]` or `$[name]`, with any name. It distributes over a union, so a path that only
// one variant has gives the value of that variant. A path that does not exist gives `never`.
export type ValueAt<T, P extends string> = T extends readonly (infer E)[]
	? P extends `${infer Head}.${infer Rest}`
		? IsPositional<Head> extends true
			? ValueAt<E, Rest>
			: never
		: IsPositional<P> extends true
			? E
			: never
	: T extends Leaf
		? never
		: P extends `${infer Head}.${infer Rest}`
			? ValueAt<At<T, Head>, Rest>
			: At<T, P>;

// The segments one step below a value: the keys of every document variant, and for an array the
// three positional forms. `Ids` are the identifiers that the update and `arrayFilters` already use.
type NextSegments<V, Ids extends string> =
	| KeysOf<Exclude<V, Leaf | readonly unknown[]>>
	| ([Extract<V, readonly unknown[]>] extends [never] ? never : '$' | '$[]' | `$[${[Ids] extends [never] ? Placeholder : Ids}]`);
/** The dot keys one segment below each prefix of the written keys `W`, on the document type `D`. */
type UpdateContinuations<D, K, Ids extends string> = Prefix<K> extends infer P ? (P extends string ? `${P}.${NextSegments<ValueAt<D, P>, Ids>}` : never) : never;
// A written key that is a valid path gives only itself, as in `StepPaths`.
export type UpdateSteps<D, W, Ids extends string> = W extends unknown ? (W extends UpdateContinuations<D, W, Ids> ? W : UpdateContinuations<D, W, Ids>) : never;

// A key that an operator cannot take can still lead to one that it can: `comments.$[]` leads to
// `comments.$[].likes` for `$inc`. Such a key is offered while the update does not write it, so that
// completion can continue. A written key of that kind is an excess key.
type IsContainer<V> = [Exclude<V, Leaf>] extends [never] ? false : true;
type Keep<Q, Fits, V, Written> = Fits extends true ? Q : Q extends Written ? never : IsContainer<V> extends true ? Q : never;

// The first list of a typed operator also offers the top-level fields that hold documents, as steps:
// `$inc: { ‸ }` offers `comments`, so that the user can type `'comments.'`. Such a field is not a
// target. Its value type is a sentence, so a written step gives an error that says what to do. The
// plain part stays a type of `D` alone, which all calls on a collection share.
// The tuple stops the distribution over a union: `cover | undefined` holds a document.
type HoldsDocument<V> = [V] extends [Leaf | readonly Leaf[]] ? false : true;
// The values at all paths below a value, to five levels, for the precise form of `OffersStep`.
type ValuesBelow<T, Depth extends unknown[] = []> = Depth['length'] extends 5
	? never
	: T extends Leaf
		? never
		: T extends readonly (infer E)[]
			? E | ValuesBelow<E, [...Depth, 0]>
			: { [K in keyof T]: T[K] | ValuesBelow<T[K], [...Depth, 0]> }[keyof T];
type HasFittingPath<V, Fit> = [Extract<ValuesBelow<V>, Fit>] extends [never] ? false : true;
// Every field that holds a document is offered. The precise form, `HasFittingPath<V, Fit>`, offers
// only a field with a fitting path below it. It costs more type instantiations.
type OffersStep<V, Fit> = HoldsDocument<V>;
// The value type of a step is an object type with the sentence as its key, written inline, so that
// the compiler prints the sentence. A string literal type also gives the sentence in the error, but
// "go to definition" from a written step then finds nothing, because the written value does not fit a
// literal type. An alias of the object type is printed by its name.
type StepSentence<K, O extends string> = `'${K & string}' is not a target of ${O}. Type '${K & string}.' and choose a path below it.`;

// ---------------------------------------------------------------------------------------------
// The fields of each operator. The plain keys map `keyof D`, so "go to definition" from a plain key
// leads to the schema field. An `as` clause that removes keys keeps that link. `S` is the set of dot
// keys for the operator, and `W` is the operator object as written.

// A whole embedded document or array has the insert type: a field with a default can be missing.
type SetFields<D, I, S extends string> = { [K in keyof D]?: Exclude<At<I, K>, undefined> } & { [Q in S]?: Exclude<ValueAt<I, Q>, undefined> };

/** The server ignores the value of `$unset`. */
export type UnsetMark = '' | 1 | true;
// Only a field that can be missing can be removed. The validator rejects a document without a required field.
type UnsetFields<D, S extends string, W> = {
	[K in keyof D as undefined extends D[K] ? K : OffersStep<D[K], undefined> extends true ? K : never]?: undefined extends D[K] ? UnsetMark : { [Sentence in StepSentence<K, '$unset'>]: never };
} & {
	[Q in S as Keep<Q, undefined extends ValueAt<D, Q> ? true : false, ValueAt<D, Q>, keyof W>]?: UnsetMark;
};

// The key filters are plain conditionals on `D[K]` and on the value at a key. Neither is a bare type
// parameter, so the conditional does not distribute: `number | null` does not extend `number | undefined`.

// `$inc` and `$mul` on `null` fail on the server, so a nullable number is not a number field here.
type NumberValue<V> = V extends bigint | undefined ? bigint : number;
type NumberFields<D, S extends string, W, O extends string> = {
	[K in keyof D as D[K] extends number | bigint | undefined ? K : OffersStep<D[K], number | bigint> extends true ? K : never]?: D[K] extends number | bigint | undefined ? NumberValue<D[K]> : { [Sentence in StepSentence<K, O>]: never };
} & {
	[Q in S as Keep<Q, ValueAt<D, Q> extends number | bigint | undefined ? true : false, ValueAt<D, Q>, keyof W>]?: NumberValue<ValueAt<D, Q>>;
};

type ComparableFields<D, S extends string, W, O extends string> = {
	[K in keyof D as D[K] extends Comparable | null | undefined ? K : OffersStep<D[K], Comparable> extends true ? K : never]?: D[K] extends Comparable | null | undefined ? Exclude<D[K], undefined> : { [Sentence in StepSentence<K, O>]: never };
} & {
	[Q in S as Keep<Q, ValueAt<D, Q> extends Comparable | null | undefined ? true : false, ValueAt<D, Q>, keyof W>]?: Exclude<ValueAt<D, Q>, undefined>;
};

type DateMark = true | { $type: 'date' };
type DateFields<D, S extends string, W> = {
	[K in keyof D as D[K] extends Date | null | undefined ? K : OffersStep<D[K], Date> extends true ? K : never]?: D[K] extends Date | null | undefined ? DateMark : { [Sentence in StepSentence<K, '$currentDate'>]: never };
} & {
	[Q in S as Keep<Q, ValueAt<D, Q> extends Date | null | undefined ? true : false, ValueAt<D, Q>, keyof W>]?: DateMark;
};

// `$rename` cannot go through an array, so the source and the target are paths without a
// positional segment. The target must hold the value of the source. The target is a string value,
// so its continuations come from the written target, one segment at a time, as for a key.
type Fits<Source, Target> = [Exclude<Source, undefined>] extends [Exclude<Target, undefined>] ? true : false;
type RenameSteps<D, Target> = Target extends string
	? Prefix<Target> extends infer P extends string
		? P extends unknown
			? `${P}.${KeysOf<Exclude<ValueAt<D, P>, Leaf | readonly unknown[]>>}`
			: never
		: never
	: never;
type RenameTargets<D, V, Target> =
	| { [K in keyof D & string]-?: Fits<V, D[K]> extends true ? K : never }[keyof D & string]
	| (RenameSteps<D, Target> extends infer Q extends string ? (Q extends unknown ? (Fits<V, ValueAt<D, Q>> extends true ? Q : Q extends Target ? never : IsContainer<ValueAt<D, Q>> extends true ? Q : never) : never) : never);
type RenameFields<D, S extends string, W> = { [K in keyof D]?: RenameTargets<D, D[K], At<W, K>> } & {
	[Q in S as HasPositional<Q> extends true ? never : Q]?: RenameTargets<D, ValueAt<D, Q>, At<W, Q>>;
};

// The modifiers of `$push` exist only next to `$each`. `$addToSet` has `$each` alone. `$sort` on
// documents is a sort document with its own captured literal.
type SortIn<V> = V extends { $sort: infer S } ? S : {};
type ElementSort<E, V> = 1 | -1 | (E extends Leaf ? never : Sort<E, SortIn<V>>);
type PushValue<E, V> = E | { $each: readonly E[]; $position?: number; $slice?: number; $sort?: ElementSort<E, V> };
type AddToSetValue<E> = E | { $each: readonly E[] };
type AnyArray = readonly unknown[] | null | undefined;
type IsArray<V> = V extends AnyArray ? true : false;
// The plain part of every array operator: the array fields with `Value`, and the steps.
type ArrayPlain<D, O extends string, Value> = { [K in keyof D as D[K] extends AnyArray ? K : OffersStep<D[K], readonly unknown[]> extends true ? K : never]?: D[K] extends AnyArray ? Value : { [Sentence in StepSentence<K, O>]: never } };
type ArrayFields<D, S extends string, W, Value> = ArrayPlain<D, '$pop', Value> & {
	[Q in S as Keep<Q, IsArray<ValueAt<D, Q>>, ValueAt<D, Q>, keyof W>]?: Value;
};
type PushFields<D, I, S extends string, W> = {
	[K in keyof D as D[K] extends AnyArray ? K : OffersStep<D[K], readonly unknown[]> extends true ? K : never]?: D[K] extends AnyArray ? PushValue<ElementOf<At<I, K>>, At<W, K>> : { [Sentence in StepSentence<K, '$push'>]: never };
} & {
	[Q in S as Keep<Q, IsArray<ValueAt<D, Q>>, ValueAt<D, Q>, keyof W>]?: PushValue<ElementOf<ValueAt<I, Q>>, At<W, Q>>;
};
type AddToSetFields<D, I, S extends string, W> = {
	[K in keyof D as D[K] extends AnyArray ? K : OffersStep<D[K], readonly unknown[]> extends true ? K : never]?: D[K] extends AnyArray ? AddToSetValue<ElementOf<At<I, K>>> : { [Sentence in StepSentence<K, '$addToSet'>]: never };
} & {
	[Q in S as Keep<Q, IsArray<ValueAt<D, Q>>, ValueAt<D, Q>, keyof W>]?: AddToSetValue<ElementOf<ValueAt<I, Q>>>;
};
// `$pull` takes a condition on one element: a filter for a document, with the written condition as
// its captured literal, and a value or operators for a scalar.
type PullCondition<E, V> = E extends Leaf ? Condition<E> : StepFilter<E, V>;
type PullFields<D, S extends string, W> = {
	[K in keyof D as D[K] extends AnyArray ? K : OffersStep<D[K], readonly unknown[]> extends true ? K : never]?: D[K] extends AnyArray ? PullCondition<ElementOf<D[K]>, At<W, K>> : { [Sentence in StepSentence<K, '$pull'>]: never };
} & {
	[Q in S as Keep<Q, IsArray<ValueAt<D, Q>>, ValueAt<D, Q>, keyof W>]?: PullCondition<ElementOf<ValueAt<D, Q>>, At<W, Q>>;
};
type PullAllFields<D, S extends string, W> = {
	[K in keyof D as D[K] extends AnyArray ? K : OffersStep<D[K], readonly unknown[]> extends true ? K : never]?: D[K] extends AnyArray ? readonly ElementOf<D[K]>[] : { [Sentence in StepSentence<K, '$pullAll'>]: never };
} & {
	[Q in S as Keep<Q, IsArray<ValueAt<D, Q>>, ValueAt<D, Q>, keyof W>]?: readonly ElementOf<ValueAt<D, Q>>[];
};

// The operator object `O` as written in `U`, and the dot keys that it gets.
type Written<U, O extends string> = O extends keyof U ? NonNullable<U[O]> : {};
type Steps<D, U, O extends string, Ids extends string> = UpdateSteps<D, keyof Written<U, O> & string, Ids>;

// The members are resolved only when a call uses the operator.
export interface UpdateOperators<D, I, U, Ids extends string> {
	$set?: SetFields<D, I, Steps<D, U, '$set', Ids>>;
	/** The server reads these values only when the upsert inserts a document. */
	$setOnInsert?: SetFields<D, I, Steps<D, U, '$setOnInsert', Ids>>;
	$unset?: UnsetFields<D, Steps<D, U, '$unset', Ids>, Written<U, '$unset'>>;
	$inc?: NumberFields<D, Steps<D, U, '$inc', Ids>, Written<U, '$inc'>, '$inc'>;
	$mul?: NumberFields<D, Steps<D, U, '$mul', Ids>, Written<U, '$mul'>, '$mul'>;
	$min?: ComparableFields<D, Steps<D, U, '$min', Ids>, Written<U, '$min'>, '$min'>;
	$max?: ComparableFields<D, Steps<D, U, '$max', Ids>, Written<U, '$max'>, '$max'>;
	$currentDate?: DateFields<D, Steps<D, U, '$currentDate', Ids>, Written<U, '$currentDate'>>;
	$rename?: RenameFields<D, Steps<D, U, '$rename', Ids>, Written<U, '$rename'>>;
	$push?: PushFields<D, I, Steps<D, U, '$push', Ids>, Written<U, '$push'>>;
	$addToSet?: AddToSetFields<D, I, Steps<D, U, '$addToSet', Ids>, Written<U, '$addToSet'>>;
	$pull?: PullFields<D, Steps<D, U, '$pull', Ids>, Written<U, '$pull'>>;
	$pullAll?: PullAllFields<D, Steps<D, U, '$pullAll', Ids>, Written<U, '$pullAll'>>;
	$pop?: ArrayFields<D, Steps<D, U, '$pop', Ids>, Written<U, '$pop'>, 1 | -1>;
}
/** The update for the written literal `U` and the options `O`. With `U = {}` it is the type for a variable, without dot paths. */
export type UpdateDocument<D, I, U = {}, O = {}> = UpdateOperators<D, I, U, KnownIdentifiers<U, O>>;

// ---------------------------------------------------------------------------------------------
// A pipeline as the update. The stage contents are not typed here. The pipeline types are the
// place for them.

type Expression = unknown;
export type Stage<D> =
	| { $set: { [K in keyof D]?: Expression } }
	| { $addFields: { [K in keyof D]?: Expression } }
	| { $unset: keyof D | readonly (keyof D)[] }
	| { $project: { [K in keyof D]?: Expression } }
	| { $replaceWith: { [K in keyof D]?: Expression } | `$${string}` }
	| { $replaceRoot: { newRoot: { [K in keyof D]?: Expression } | `$${string}` } };

// ---------------------------------------------------------------------------------------------
// Checks on the update as written. The call captures it as `U`.

// The keys that the update writes. An optional key does not count, so that a variable of type
// `UpdateDocument<D, I>`, where every key is optional, passes the checks below.
type WrittenKeys<T> = { [K in keyof T]-?: {} extends Pick<T, K> ? never : K }[keyof T] & string;
type KeysOfOperator<U, O> = O extends keyof U ? WrittenKeys<U[O]> : never;
type UpdateKeys<U> = KeysOfOperator<U, WrittenKeys<U>>;

// An update needs an operator. The key gets a sentence as its type, so the compiler prints it.
type OperatorCheck<U> = { [K in Exclude<WrittenKeys<U>, `$${string}`>]: `${K} is not an update operator. Write { $set: { ${K}: ... } }` };

// The server rejects an update that writes one path twice, or a path and a path inside it
// ("Updating the path 'x' would create a conflict at 'x'", code 40).
type Overlaps<K extends string, Other extends string> = Other extends K | `${K}.${string}` ? true : K extends `${Other}.${string}` ? true : never;
type Conflicts<U> = {
	[O in WrittenKeys<U>]: { [K in KeysOfOperator<U, O>]: [Overlaps<K, KeysOfOperator<U, Exclude<WrittenKeys<U>, O>> | Exclude<KeysOfOperator<U, O>, K>>] extends [never] ? never : K }[KeysOfOperator<U, O>];
}[WrittenKeys<U>];
// The key of this type is the sentence that the error message shows.
type ConflictCheck<U> = [Conflicts<U>] extends [never] ? unknown : { 'the server rejects an update that writes these paths twice': Conflicts<U> };

// --- arrayFilters --------------------------------------------------------------------------------

type IdentifiersIn<P> = P extends `${string}$[${infer Id}]${infer Rest}` ? (Id extends '' ? never : Id) | IdentifiersIn<Rest> : never;
export type Identifiers<U> = IdentifiersIn<UpdateKeys<U>>;

// The identifiers that an entry of `arrayFilters` names, also inside `$or`, `$and` and `$nor`.
type Heads<Entry> = Entry extends unknown
	? { [K in keyof Entry & string]: K extends '$or' | '$and' | '$nor' ? Heads<Entry[K] extends readonly (infer Inner)[] ? Inner : never> : K extends `${infer Head}.${string}` ? Head : K }[keyof Entry & string]
	: never;
type Covered<O> = O extends { arrayFilters: readonly (infer Entry)[] } ? Heads<Entry> : never;
// The names that completion offers in `$[...]`: the identifiers of all keys of the update, also
// unfinished ones, and the heads of the `arrayFilters` entries. TypeScript infers the options before
// it gives completion in the update, so the entries are known there.
type AllKeys<U> = { [O in keyof U]: keyof NonNullable<U[O]> }[keyof U] & string;
type KnownIdentifiers<U, O> = IdentifiersIn<AllKeys<U>> | (Covered<O> & string);

// A filter in `arrayFilters` reads stored elements, so the element comes from the document type.
type ArrayBefore<Keys, Id extends string> = Keys extends `${infer Before}.$[${Id}]${string}` ? Before : never;
/** Each identifier with the element type of its array. */
export type IdentifierMap<D, U> = { [Id in Identifiers<U>]: ElementOf<ValueAt<D, ArrayBefore<UpdateKeys<U>, Id>>> };
// Each entry is a filter on the map of identifiers, with the entry as its captured literal.
type EntryFilters<D, U, O> = O extends { arrayFilters: infer List extends readonly unknown[] }
	? { [I in keyof List]: StepFilter<IdentifierMap<D, U>, List[I]> }
	: readonly StepFilter<IdentifierMap<D, U>, {}>[];

// An identifier with no entry is an error on the update. The server rejects it with "No array
// filter found for identifier". An entry that no path uses is an excess key in `arrayFilters`.
type ArrayFiltersCheck<U, O> = [Exclude<Identifiers<U>, Covered<O>>] extends [never]
	? unknown
	: { 'arrayFilters has no entry for these identifiers': Exclude<Identifiers<U>, Covered<O>> };

// --- undefined -------------------------------------------------------------------------------------

type UndefinedMessage = 'undefined is not an update value. Leave the key out, or use $unset.';
type KeysWithUndefined<T> = { [K in keyof T]-?: {} extends Pick<T, K> ? never : true extends HasUndefined<T[K]> ? K : never }[keyof T];
type Defined<T> = [T] extends [undefined]
	? UndefinedMessage
	: T extends Leaf
		? Exclude<T, undefined>
		: T extends readonly unknown[]
			? { [I in keyof T]: true extends HasUndefined<T[I]> ? Defined<T[I]> : unknown }
			: { [K in KeysWithUndefined<T>]: Defined<T[K]> };
type UndefinedCheck<U> = HasUndefined<U> extends true ? Defined<U> : unknown;

// --- upsert ------------------------------------------------------------------------------------------
// The upsert rule, on any collection. With `upsert: true`, the fields that
// an insert needs must stand in `$setOnInsert`, unless the filter or the update gives them.

export interface UpsertOptions {
	/**
	 * The library adds the defaults of the schema: to `$setOnInsert` of an update document, and
	 * as a first stage of a pipeline. `false` turns this off, and the command goes to the server as
	 * it is written.
	 */
	setDefaultsOnInsert?: boolean;
}
export interface UpdateOptions<Entries> {
	/**
	 * The update inserts a document if no document matches the filter. `true` is the driver's
	 * option. An object is an upsert with options of the library.
	 */
	upsert?: boolean | UpsertOptions;
	/** One filter for each identifier of a `$[identifier]` path, on the element of that array. */
	arrayFilters?: Entries;
}

type RequiredKeys<T> = { [K in keyof T]-?: undefined extends T[K] ? never : K }[keyof T];
// The server creates an `ObjectId` for a missing `_id`.
type CreatedByServer<D> = D extends { _id: ObjectId } ? '_id' : never;
type InsertFields<D, I, O> = O extends { upsert: { setDefaultsOnInsert: false } } ? Omit<D, CreatedByServer<D>> : Omit<I, CreatedByServer<D>>;
type IsUpsert<O> = O extends { upsert: true } | { upsert: UpsertOptions } ? true : false;

// A key counts only if its value is a whole value of the field. The filter also accepts one
// element for an array field, `{ tags: 'x' }`, and the server then copies `tags: 'x'` into the new
// document. `F` holds readonly arrays through `const`, so an array value does not count either.
type FixedByFilter<D, F> = {
	[K in keyof F]: K extends keyof D
		? F[K] extends { $eq: infer V }
			? V extends D[K]
				? K
				: never
			: F[K] extends Leaf
				? F[K] extends D[K]
					? K
					: never
				: F[K] extends readonly unknown[] | Record<`$${string}`, unknown>
					? never
					: F[K] extends D[K]
						? K
						: never
		: never;
}[keyof F];
// A dot path writes only a part of a top-level field, so it does not count.
type WrittenOutside<U> = KeysOfOperator<U, '$set' | '$inc' | '$mul' | '$min' | '$max' | '$currentDate' | '$push' | '$addToSet'>;

type RemainingForDocument<D, I, F, U> = Exclude<RequiredKeys<I>, FixedByFilter<D, F> | WrittenOutside<U>>;
type CompleteDocument<D, I, F, U> = [RemainingForDocument<D, I, F, U>] extends [never] ? unknown : { $setOnInsert: Simplify<Pick<I, RemainingForDocument<D, I, F, U>>> };

// A pipeline: the field names go through the stages. `Unknown` stands for a document that the
// types cannot follow, such as `$replaceWith: '$draft'`. It switches the check off.
declare const unknownShape: unique symbol;
type Unknown = typeof unknownShape;
type ExcludedByProject<P> = { [K in keyof P]: P[K] extends 0 | false ? K : never }[keyof P];
type AfterStage<S, Names> = S extends { $set: infer Fields }
	? Names | keyof Fields
	: S extends { $addFields: infer Fields }
		? Names | keyof Fields
		: S extends { $unset: infer Removed }
			? Exclude<Names, Removed extends readonly (infer Name)[] ? Name : Removed>
			: S extends { $project: infer Fields }
				? [Exclude<ExcludedByProject<Fields>, '_id'>] extends [never]
					? Exclude<keyof Fields, ExcludedByProject<Fields>> | Extract<Names, Unknown>
					: Exclude<Names, ExcludedByProject<Fields>>
				: S extends { $replaceWith: infer Root }
					? Root extends string
						? Unknown
						: keyof Root
					: S extends { $replaceRoot: { newRoot: infer Root } }
						? Root extends string
							? Unknown
							: keyof Root
						: Names;
type AfterPipeline<Stages, Names> = Stages extends readonly [infer First, ...infer Rest] ? AfterPipeline<Rest, AfterStage<First, Names>> : Names;
type RemainingForPipeline<D, I, F, Stages> = AfterPipeline<Stages, FixedByFilter<D, F>> extends infer Names ? (Unknown extends Names ? never : Exclude<RequiredKeys<I>, Names>) : never;
type CompletePipeline<D, I, F, Stages> = [RemainingForPipeline<D, I, F, Stages>] extends [never]
	? unknown
	: { 'an insert requires these fields, and the pipeline does not set them': Simplify<Pick<I, RemainingForPipeline<D, I, F, Stages>>> };

type UpsertCheck<D, I, F, U, O> = IsUpsert<O> extends true ? (U extends readonly unknown[] ? CompletePipeline<D, InsertFields<D, I, O>, F, U> : CompleteDocument<D, InsertFields<D, I, O>, F, U>) : unknown;

// ---------------------------------------------------------------------------------------------
// The arguments of the call

type DocumentChecks<U, O> = OperatorCheck<U> & ConflictCheck<U> & ArrayFiltersCheck<U, O>;

// The same capture as `FilterArgument`: `U` occurs alone in this conditional type, so TypeScript
// infers `U` from the argument, and the argument must have the type of the second branch. A
// pipeline gets the stage types and the upsert rule only.
export type UpdateArgument<D, I, F, U, O> = U extends never
	? U
	: NoInfer<(U extends readonly unknown[] ? readonly Stage<D>[] : UpdateDocument<D, I, U, O> & DocumentChecks<U, O> & UndefinedCheck<U>) & UpsertCheck<D, I, F, U, O>>;
// `arrayFilters` holds filters, so `undefined` there gets the check of the filter types.
export type OptionsArgument<D, U, O> = O extends never ? O : NoInfer<UpdateOptions<EntryFilters<D, U, O>> & FilterUndefinedCheck<O>>;
