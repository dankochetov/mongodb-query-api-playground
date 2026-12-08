// Typed MongoDB aggregation pipelines written as plain arrays of native stage objects.
// `Schema` is the schema: a map from collection name to document type.
// `V` is the map of `$$` variables that a `$lookup` `let` makes visible.
import type { Binary, Decimal128, Long, ObjectId, Timestamp } from 'mongodb';
import type { BsonDouble, BsonInt, BsonNumber } from './schema-core.ts';
import type { Condition, ElementMatch, ElementMatchIn, ElementMatchKeys, PathValue, Prefix, StepPaths, UndefinedCheck } from './step-filter.ts';

// The same list as `Leaf` in `step-filter.ts`. A path ends at such a value.
type Leaf = string | number | boolean | bigint | null | undefined | Date | RegExp | ObjectId | Decimal128 | Long | Binary | Timestamp | Uint8Array;
type Cast<T, U> = T extends U ? T : U;

// The shapes between the stages hold numbers with their BSON type: `BsonInt` and `BsonDouble`. A `bigint` is
// a `long` and a `Decimal128` is a `decimal`. A plain `number`, for example from `raw<T>()`, can be
// an `int` or a `double`. `Plain` removes the BSON types wherever a user sees a type: in the type
// that a stage must have, and in the result.
type BsonIntOrDouble = BsonNumber<'int' | 'double'>;
declare const literalValue: unique symbol;
// A number with a BSON type that a `$match` narrowed to a literal. The literal is a property, because
// `Plain` cannot remove the BSON type from an intersection such as `BsonInt & 5`, and the rules must
// still read the BSON type.
type BsonLiteral<T, L> = T & { readonly [literalValue]: L };
type NumberKind = 'int' | 'long' | 'double' | 'decimal';
type KindsOf<T> = T extends number
	? T extends BsonInt
		? 'int'
		: T extends BsonDouble
			? 'double'
			: 'int' | 'double'
	: T extends bigint
		? 'long'
		: T extends Decimal128
			? 'decimal'
			: never;
type TypeOfKind<K> = K extends 'int' ? BsonInt : K extends 'double' ? BsonDouble : K extends 'long' ? bigint : K extends 'decimal' ? Decimal128 : never;
// The driver sends an integer in the int32 range as an `int`, and every other number as a `double`.
// A 10-digit integer that starts with 2 is not compared with 2^31 here.
type ConstantType<N extends number> = number extends N
	? BsonInt | BsonDouble
	: `${N}` extends `${string}.${string}` | `${string}e${string}`
		? BsonDouble
		: `${N}` extends `${'-' | ''}${infer Digits}`
			? DigitCount<Digits> extends 'short'
				? BsonInt
				: DigitCount<Digits> extends 'long'
					? BsonDouble
					: Digits extends `1${string}`
						? BsonInt
						: Digits extends `2${string}`
							? BsonInt | BsonDouble
							: BsonDouble
			: BsonInt;
// Each `infer` before another placeholder takes one character. The last one takes the rest.
type DigitCount<D extends string> = D extends `${infer _1}${infer _2}${infer _3}${infer _4}${infer _5}${infer _6}${infer _7}${infer _8}${infer _9}${infer _10}${infer Rest}`
	? Rest extends ''
		? 'ten'
		: 'long'
	: 'short';
// The depth limit stops at a recursive type, which otherwise becomes `any`. A document deeper than
// the limit keeps its BSON types below it. A recursive type from `raw<T>()` thus prints expanded to
// the limit. A test that keeps such a type as it is cost 19% more instantiations.
export type Plain<T, Depth extends 0[] = []> = T extends BsonIntOrDouble
	? T extends { readonly [literalValue]: infer L extends number }
		? RegularLiteral<L>
		: number
	: T extends Leaf
		? T
		: Depth['length'] extends 6
			? T
			: T extends readonly unknown[]
				? { [K in keyof T]: Plain<T[K], Depth> }
				: { [K in keyof T]: Plain<T[K], [...Depth, 0]> };

// A shape is the document type between two stages. The `Apply...` types build a shape from the shape
// before it, with mapped types such as `Omit`. Thus each shape has a reference to the shape before it,
// and TypeScript goes through all these references each time it instantiates or compares a shape.
// A chain of about 30 such shapes reaches the depth limit (TS2589).
// `Seal` builds a shape again from [key, value] entries. The entries hold only the value types, so the
// new shape has no reference to the shape before it.
// Embedded documents are sealed too. An embedded document that is a type literal, which the schema
// API always produces, keeps each shape linked to the shapes before it otherwise.
type FieldEntries<T> = { [K in keyof T]-?: [K, SealValue<T[K]>] }[keyof T];
type SealValue<T> = T extends Leaf ? T : T extends readonly (infer E)[] ? SealValue<E>[] : Seal<T>;
// An optional property of `T` has the type `0 | undefined` here.
type OptionalMarks<T> = { [K in keyof T]: 0 };
type OptionalKeys<T, M = OptionalMarks<T>> = { [K in keyof M]-?: undefined extends M[K] ? K : never }[keyof M];
// The result maps the key names `E[0]`, not the entries. A mapped type over the entries puts a field
// with a new value type after the fields that did not change.
// The constraint of `Values` makes `Values[K]` valid without `keyof Values`.
type FromEntries<
	E extends [PropertyKey, unknown],
	O,
	Values extends Record<E[0], unknown> = Cast<{ [X in E as X[0]]: X[1] }, Record<E[0], unknown>>,
> = [O] extends [never]
	? { [K in E[0]]: Values[K] } & {}
	: Simplify<{ [K in Exclude<E[0], O>]: Values[K] } & { [K in O & E[0]]?: Exclude<Values[K], undefined> }>;
// `Seal` handles each member of a union separately.
// A type with a string index signature is built again from its keys that are literal names, and the
// index signature is added back with its value type.
type LiteralKeyPart<T> = { [K in keyof T as string extends K ? never : number extends K ? never : symbol extends K ? never : K]: T[K] };
// The conditional types defer `Seal`: an intersection with `Seal` directly gives TS2456 "circularly references
// itself". `infer Value` reads the index value type from
// the index signature alone; on `T` it would also take the types of the literal keys. `T[string & keyof T]` keeps the link to the shapes before it.
type IndexPart<T> = { [K in keyof T as string extends K ? K : never]: T[K] };
type SealIndexed<T> = IndexPart<T> extends { [key: string]: infer Value } ? (Seal<LiteralKeyPart<T>> extends infer Known ? Simplify<Known & { [key: string]: SealValue<Value> }> : never) : never;
type Seal<T> = T extends unknown
	? string extends keyof T
		? SealIndexed<T>
		: number extends keyof T
			? T
			: FromEntries<FieldEntries<T>, T extends { [K in keyof T]-?: unknown } ? never : OptionalKeys<T>>
	: never;
// `Base` is a shape that has no reference to an earlier shape. If no stage changed the shape after
// `Base`, the result is `Base`. A document type from the schema thus keeps its name.
type SealChanged<Base, T> = [T] extends [Base] ? ([Base] extends [T] ? Base : Seal<T>) : Seal<T>;
type Simplify<T> = { -readonly [K in keyof T]: T[K] } & {};
// `Omit` reads `keyof T`, which is `string | number` for a type with a string index signature, so it
// drops every literal key of such a type. A key remapping visits each property.
type Without<T, Keys> = { [K in keyof T as K extends Keys ? never : K]: T[K] };
type At<T, K> = K extends keyof T ? T[K] : never;
type Element<T> = T extends readonly (infer E)[] ? E : T;

// A path is completed one segment at a time from the path as written, and a written path that is
// not valid is never a member of these types. `P` is the path without the leading '$'.
type FieldStep<D, P> = (keyof D & string) | StepPaths<D, P>;
type IsPath<D, P> = P extends FieldStep<D, P> ? true : false;
// The paths next to `P`: the other keys of the same document.
type Siblings<D, P> = [Prefix<P>] extends [never] ? keyof D & string : StepPaths<D, `${Prefix<P> & string}.`>;

// A list of all dot paths for a caller that needs a path type without a written path. Arrays are
// transparent. A recursive type has no end, so the list stops at 5 segments. The stages do not use it.
type ChildPaths<T, Depth extends unknown[]> = Depth['length'] extends 5
	? never
	: T extends Leaf
		? never
		: T extends readonly (infer E)[]
			? ChildPaths<E, Depth>
			: { [K in keyof T & string]-?: K | `${K}.${ChildPaths<T[K], [...Depth, 0]>}` }[keyof T & string];
export type Paths<T> = (keyof T & string) | { [K in keyof T & string]-?: `${K}.${ChildPaths<T[K], [0]>}` }[keyof T & string];

// The value of a path. A path through an array gives an array, as the `$path` expression does.
// A path below a value that is not a document, or a key that one variant of a union does not have,
// gives `undefined`: the expression is missing for that document.
export type Get<T, P extends string> = T extends readonly (infer E)[]
	? Get<E, P>[]
	: T extends Leaf
		? undefined
		: P extends `${infer Head}.${infer Rest}`
			? Head extends keyof T
				? Get<T[Head], Rest>
				: undefined
			: P extends keyof T
				? T[P]
				: undefined;

type VariableRef<V> = `$$${keyof V & string}`;
// The top-level fields only. A stage checks a written path with `RefFor` and `KindRefFor`, so these
// lists are what completion shows for a string without '$', and what error messages print.
type FieldRef<D> = `$${keyof D & string}`;
// A distributive conditional type, so that an error message prints the candidates and not this alias.
type FieldsOfKind<D, Keys, Kind> = Keys extends string ? (NonNullable<Get<D, Keys>> extends Kind ? `$${Keys}` : never) : never;
type NumberValue = number | bigint | Decimal128;
// Fields whose value is a number, a `long()` (a `bigint`) or a `decimal()`, also an optional or nullable one.
type NumberFieldRef<D> = FieldsOfKind<D, keyof D, NumberValue>;
// An optional or nullable array field counts: `$unwind` drops the documents that do not have it.
type ArrayFieldRef<D> = FieldsOfKind<D, keyof D, readonly unknown[]>;

// A string with '$' as written: a field path, completed one segment at a time, or a `$$` variable.
// The body is a conditional type, so that an error message prints the candidates and not this alias.
type RefFor<D, V, E> = E extends `$${infer P}` ? `$${FieldStep<D, P>}` | VariableRef<V> : VariableRef<V>;
// The same for a place that needs a value of the kind `Kind`. Only a finished path is tested for
// the kind. Before the first dot, the candidates are the top-level fields that have the kind and the
// fields that hold a document, as steps toward a path below. After a dot, they are every
// continuation. A finished path of another kind gives the paths next to it that have the kind, or
// the top-level fields that have it if no path next to it has it.
type KindRefFor<D, V, E, Kind> = E extends `$${infer P}`
	? (IsPath<D, P> extends true
			? NonNullable<Get<D, P>> extends Kind
				? E
				: OtherOfKind<D, P, Kind>
			: [Prefix<P>] extends [never]
				? KindOrStep<D, Kind>
				: `$${FieldStep<D, P>}`) | VariableRef<V>
	: KindOrStep<D, Kind> | VariableRef<V>;
type KindOrStep<D, Kind, Keys = keyof D> = Keys extends string
	? NonNullable<Get<D, Keys>> extends Kind
		? `$${Keys}`
		: [Exclude<NonNullable<Get<D, Keys>>, Leaf | readonly unknown[]>] extends [never]
			? never
			: `$${Keys}`
	: never;
type OtherOfKind<D, P, Kind> = FieldsOfKind<D, Siblings<D, P>, Kind> extends infer Next ? ([Next] extends [never] ? FieldsOfKind<D, keyof D, Kind> : Next) : never;

// MongoDB reads every string that starts with '$' as a field path.
// Thus plain string constants are not part of `Expr`. Use `{ $literal: 'text' }` for them.
// A stage checks a written value with `ValueFor` and `ExprFor`. `Expr` is the type for a value that
// the call did not capture, and the type that an error message prints for a wrong operator.
type Expr<D, V> =
	| FieldRef<D>
	| VariableRef<V>
	| number
	| bigint
	| boolean
	| null
	| Date
	| { $literal: unknown }
	| { $size: Expr<D, V> }
	| { $add: readonly Expr<D, V>[] }
	| { $multiply: readonly Expr<D, V>[] }
	| { $toInt: Expr<D, V> }
	| { $toLong: Expr<D, V> }
	| { $toDouble: Expr<D, V> }
	| { $toDecimal: Expr<D, V> }
	| { $ifNull: readonly [Expr<D, V>, Expr<D, V>] }
	| { $dateDiff: { startDate: Expr<D, V>; endDate: Expr<D, V>; unit: string } }
	| { $concat: readonly Expr<D, V>[] }
	| { $eq: readonly [Expr<D, V>, Expr<D, V>] }
	| { $ne: readonly [Expr<D, V>, Expr<D, V>] }
	| { $gt: readonly [Expr<D, V>, Expr<D, V>] }
	| { $lt: readonly [Expr<D, V>, Expr<D, V>] }
	| { $in: readonly [Expr<D, V>, Expr<D, V>] }
	| { $round: RoundArgs<D, V> }
	| { $slice: readonly [ArrayExpr<D, V>, NumberExpr<D, V>] | readonly [ArrayExpr<D, V>, NumberExpr<D, V>, NumberExpr<D, V>] }
	| { $sortArray: { input: ArrayExpr<D, V>; sortBy: 1 | -1 | SortDocument } };
// A string constant is not an array, so every string must be an array path or a variable.
type ArrayExpr<D, V> = ArrayFieldRef<D> | VariableRef<V> | Exclude<Expr<D, V>, string | number | bigint | boolean | null | Date>;

// The server rejects a value that is not a number.
type NumberExpr<D, V> =
	| NumberFieldRef<D>
	| VariableRef<V>
	| number
	| bigint
	| { $size: Expr<D, V> }
	| { $add: readonly Expr<D, V>[] }
	| { $multiply: readonly Expr<D, V>[] }
	| { $toInt: Expr<D, V> }
	| { $toLong: Expr<D, V> }
	| { $toDouble: Expr<D, V> }
	| { $toDecimal: Expr<D, V> }
	| { $round: RoundArgs<D, V> };
// The place must be an integer constant.
type RoundArgs<D, V> =
	| NumberExpr<D, V>
	| readonly [NumberExpr<D, V>]
	| readonly [NumberExpr<D, V>, number];

// The type for a value as written, where the stage knows it. `Otherwise` is the type for the other values.
// A string without a leading '$' is a constant here. A string with '$' must be a field path or a variable.
type ValueFor<D, V, E, Otherwise = Expr<D, V>> = E extends string ? (E extends `$${string}` ? RefFor<D, V, E> : E) : OperatorFor<D, V, E, Otherwise>;
// The type for an argument of an operator as written. A string without '$' is not a constant here, as in `Expr`.
type ExprFor<D, V, E> = E extends `$${string}` ? RefFor<D, V, E> : OperatorFor<D, V, E, Expr<D, V>>;
type ExprList<D, V, A> = { [I in keyof A]: ExprFor<D, V, A[I]> };
type OneArgumentOperator<A> = { $size: A } | { $toInt: A } | { $toLong: A } | { $toDouble: A } | { $toDecimal: A };
type ListOperator<A> = { $add: A } | { $multiply: A };
type PairOperator<A> = { $ifNull: A } | { $eq: A } | { $ne: A } | { $gt: A } | { $lt: A } | { $in: A };
// Each branch keeps the shape of the operator in `Expr` and checks the written arguments. A written
// operator that `Expr` does not have, or a wrong number of arguments, gives `Otherwise`.
type OperatorFor<D, V, E, Otherwise> = E extends Leaf | readonly unknown[]
	? Otherwise
	: E extends { $concat: infer A extends readonly unknown[] }
		? { $concat: { [I in keyof A]: ValueFor<D, V, A[I]> } }
		: E extends { $slice: infer A extends readonly [unknown, unknown] | readonly [unknown, unknown, unknown] }
			? { $slice: { [I in keyof A]: I extends '0' ? ArrayValueFor<D, V, A[I]> : NumberValueFor<D, V, A[I]> } }
			: E extends { $sortArray: infer A extends { input: unknown } }
				? { $sortArray: { input: ArrayValueFor<D, V, A['input']>; sortBy: SortBy<Element<NonNullable<ExprType<D, V, A['input']>>>, ValueIn<A, 'sortBy'>> } }
				: E extends { $round: infer A }
					? { $round: RoundFor<D, V, A> }
					: E extends OneArgumentOperator<infer A>
						? { [K in keyof E]: ExprFor<D, V, A> }
						: E extends ListOperator<infer A extends readonly unknown[]>
							? { [K in keyof E]: ExprList<D, V, A> }
							: E extends PairOperator<infer A extends readonly [unknown, unknown]>
								? { [K in keyof E]: ExprList<D, V, A> }
								: E extends { $dateDiff: infer A extends { startDate: unknown; endDate: unknown } }
									? { $dateDiff: { startDate: ExprFor<D, V, A['startDate']>; endDate: ExprFor<D, V, A['endDate']>; unit: string } }
									: Otherwise;
type RoundFor<D, V, A> = A extends readonly [infer X]
	? readonly [NumberValueFor<D, V, X>]
	: A extends readonly [infer X, unknown]
		? readonly [NumberValueFor<D, V, X>, number]
		: A extends readonly unknown[]
			? RoundArgs<D, V>
			: NumberValueFor<D, V, A>;
type NumberOperator = OneArgumentOperator<unknown> | ListOperator<unknown> | { $round: unknown };
type NumberValueFor<D, V, E> = E extends string ? KindRefFor<D, V, E, NumberValue> : E extends NumberOperator ? OperatorFor<D, V, E, NumberExpr<D, V>> : NumberExpr<D, V>;
// A path through an array of documents gives an array too.
type ArrayValueFor<D, V, E> = E extends string ? KindRefFor<D, V, E, readonly unknown[]> : ValueFor<D, V, E, ArrayExpr<D, V>>;
// The server accepts a sort document on an array of scalars and leaves the array as it is. The types reject it.
// An input with an unknown type, or with an error on it (`never`), takes any sort document.
// `B` is the sort document as written.
type SortBy<T, B = {}> = 1 | -1 | ([T] extends [never] ? SortDocument : unknown extends T ? SortDocument : T extends Leaf ? never : SortSpec<T, B extends object ? B : {}>);
type SortDocument = { [path: string]: 1 | -1 };
// The value of a key in the stage as written, or `{}` for a key that the stage does not have.
type ValueIn<X, K> = K extends keyof X ? X[K] : {};
type RoundInput<A> = A extends readonly [infer X, ...unknown[]] ? X : A;
// $round and the cast operators return null when their input is missing or null.
type NullIfMissing<T> = [Extract<T, null | undefined>] extends [never] ? never : null;

// The numeric results have the type of the normal case. The server returns another type in three
// rare cases, which the types ignore: an `int` result past 2^31 is a `long`, a `long` result past 2^63
// is a `double`, and a `long` sum of a group with no value is the `int` 0. A cast in the query gives
// one type in every case.
// `$sum`: a group where no value is a number gives the `int` 0.
type HasNonNumber<T> = [Exclude<T, number | bigint | Decimal128>] extends [never] ? false : true;
type SumType<T> = TypeOfKind<KindsOf<T> | (HasNonNumber<T> extends true ? ('long' extends KindsOf<T> ? never : 'int') : never)>;
// `$avg` gives a `double`, a `decimal` for `decimal` values, and null when no value is a number.
type AverageType<T> =
	| (Exclude<KindsOf<T>, 'decimal'> extends never ? never : BsonDouble)
	| ('decimal' extends KindsOf<T> ? Decimal128 : never)
	| (HasNonNumber<T> extends true ? null : never);
// `$add` and `$multiply` give the widest type of their operands: int < long < double < decimal. A
// kind is possible if one operand can have it and every operand can have it or a narrower kind.
type NarrowerOrEqual = { int: 'int'; long: 'int' | 'long'; double: 'int' | 'long' | 'double'; decimal: NumberKind };
type OperandKinds<D, V, A> = A extends readonly unknown[] ? { [I in keyof A]: KindsOf<ExprType<D, V, A[I]>> } : [];
type PossibleKind<Kinds extends readonly unknown[], K extends NumberKind> = K extends Kinds[number]
	? false extends { [I in keyof Kinds]: [Extract<Kinds[I], NarrowerOrEqual[K]>] extends [never] ? false : true }[number]
		? never
		: K
	: never;
type OperandTypes<D, V, A> = A extends readonly unknown[] ? { [I in keyof A]: ExprType<D, V, A[I]> }[number] : never;
type ArithmeticType<D, V, A> =
	| TypeOfKind<PossibleKind<OperandKinds<D, V, A>, NumberKind>>
	| NullIfMissing<OperandTypes<D, V, A>>;
// $round keeps the BSON type of its input.
type RoundType<T> = TypeOfKind<KindsOf<T>>;
type ExprType<D, V, E> = E extends `$$${infer Name}`
	? Name extends keyof V
		? V[Name]
		: unknown
	: E extends `$${infer P}`
		? Get<D, P>
		: E extends { $literal: infer L }
			? L
			: E extends { $round: infer A }
				? RoundType<ExprType<D, V, RoundInput<A>>> | NullIfMissing<ExprType<D, V, RoundInput<A>>>
			: E extends { $add: infer A }
				? Date extends OperandTypes<D, V, A>
					? Date | NullIfMissing<OperandTypes<D, V, A>>
					: ArithmeticType<D, V, A>
			: E extends { $multiply: infer A }
				? ArithmeticType<D, V, A>
			: E extends { $toInt: infer A }
				? BsonInt | NullIfMissing<ExprType<D, V, A>>
			: E extends { $toDouble: infer A }
				? BsonDouble | NullIfMissing<ExprType<D, V, A>>
			: E extends { $toLong: infer A }
				? bigint | NullIfMissing<ExprType<D, V, A>>
			: E extends { $toDecimal: infer A }
				? Decimal128 | NullIfMissing<ExprType<D, V, A>>
			: E extends { $ifNull: readonly [infer A, infer B] }
				? Exclude<ExprType<D, V, A>, null | undefined> | ExprType<D, V, B>
			: E extends { $slice: infer A extends readonly unknown[] }
				? Exclude<ExprType<D, V, A[0]>, null | undefined> | NullIfMissing<OperandTypes<D, V, A>>
			: E extends { $sortArray: { input: infer A } }
				? Exclude<ExprType<D, V, A>, null | undefined> | NullIfMissing<ExprType<D, V, A>>
			: E extends { $dateDiff: unknown }
				? bigint
			: E extends { $size: unknown }
				? BsonInt
				: E extends { $concat: unknown }
					? string
					: E extends
								| { $eq: unknown }
								| { $ne: unknown }
								| { $gt: unknown }
								| { $lt: unknown }
								| { $in: unknown }
						? boolean
						: E extends number
							? ConstantType<E>
							: E extends bigint
							? bigint
							: E extends boolean
								? boolean
								: E;

// $match
// The keys and conditions are those of `StepFilter` in `step-filter.ts`, for the filter `F` as written.
// The root operators are written again here, because `step-filter.ts` types `$expr` as
// `Record<string, unknown>`. In a pipeline, `$expr` takes the expressions of this file and the `$$`
// variables of a `$lookup`. A variable of type `Filter<D, V>` holds no dot paths, and its `$expr`
// is not checked.
// A value that the stage does not write is `unknown`, not `Expr`. For string completion, TypeScript
// first infers without the stage that holds the cursor, and 5.9.3 then uses that type alone if it
// has a string literal at the cursor. `Expr` has the top-level field paths, and they would hide the
// paths one segment below. The same holds for `ProjectSpec` and the `let` of `$lookup`.
// TypeScript reports an argument that has no key of the filter (the weak type check) only if every
// member of the intersection has keys, all optional. A member `{}` turns the check off, and `unknown`
// leaves it on. See `DotKeys`.
export type Filter<D, V = {}, F = {}> = { [K in keyof D]?: Condition<D[K]> } & WrittenElementMatch<D, F> & DotKeys<D, F> & {
	$and?: LogicalList<D, V, F, '$and'>;
	$or?: LogicalList<D, V, F, '$or'>;
	$nor?: LogicalList<D, V, F, '$nor'>;
	$comment?: string;
	$text?: { $search: string; $language?: string; $caseSensitive?: boolean; $diacriticSensitive?: boolean };
	$expr?: '$expr' extends keyof F ? ExprFor<D, V, F['$expr']> : unknown;
};
// Each element of `$and`, `$or` and `$nor` is a filter with its own element of `F`.
type LogicalList<D, V, F, O extends string> = F extends { readonly [K in O]: infer List extends readonly unknown[] }
	? { [I in keyof List]: Filter<D, V, List[I]> }
	: readonly Filter<D, V>[];
// A plain array key with a written `$elemMatch` gets a second object, so that dot keys inside
// `$elemMatch` work. This is `WrittenElementMatch` of `step-filter.ts`, which that file does not export.
type WrittenElementMatch<D, F> = [ElementMatchKeys<F> & keyof D] extends [never]
	? unknown
	: {
			[K in ElementMatchKeys<F> & keyof D]: Exclude<D[K], undefined | null> extends readonly (infer E)[] ? { $elemMatch: ElementMatch<E, ElementMatchIn<F[K & keyof F]>> } : {};
		};
// Without a written dot key, the weak type check stays on for a document with a field that holds
// more than a leaf or an array of leaves, and is off for a document without one. The mapped type over
// no key is an empty member that the intersection keeps; a written `{}` would be dropped.
// `query-builder/experiments` relies on both cases: `exact-helpers.ts` on the check for `posts`,
// `functions-helpers.ts` on no check after a `$group`. The test reads every field value, and it costs
// about 6,900 instantiations in a chain of 39 stage methods.
type DotKeys<D, F> = StepPaths<D, keyof F & string> extends infer P extends string
	? [P] extends [never]
		? [D[keyof D]] extends [Leaf | readonly Leaf[]]
			? { [K in P]?: never }
			: unknown
		: { [K in P]?: Condition<PathValue<D, K>, ElementMatchIn<ValueIn<F, K>>> }
	: never;
// The `undefined` check of `step-filter.ts` needs the filter as written, which `StageFor` has.
type MatchStage<D, V, F> = { $match: Filter<D, V, F> & UndefinedCheck<F> };

// $project
// A number or a boolean means "include" or "exclude". Thus a new key must hold an expression.
type ProjectExpr<D, V> = Exclude<Expr<D, V>, number | boolean>;
type ProjectSpec<D, V, X> = {
	[K in keyof D]?: K extends keyof X ? ValueFor<D, V, X[K], 0 | 1 | boolean | ProjectExpr<D, V>> : unknown;
} & {
	[K in Exclude<keyof X, keyof D>]: ValueFor<D, V, X[K], ProjectExpr<D, V>>;
};
type ExcludedKeys<X> = {
	[K in keyof X]: X[K] extends 0 | false ? K : never;
}[keyof X];
type IsExclusion<X> = [Exclude<keyof X, "_id">] extends [never]
	? true
	: [ExcludedKeys<Omit<X, "_id">>] extends [never]
		? false
		: true;
// $set and its alias $addFields: each key gets the value of an expression. Other fields stay.
// A number or a boolean is a constant here, not "include" or "exclude" as in $project.
// The server accepts a new field in both stages. Here `$set` only changes fields that exist: each key
// must be a field or a path of the document, so a misspelled segment is an error on the key.
// `$addFields` can also name a new field: at the top level, below an embedded document, in each
// element of an array of documents, or in a new embedded document.
// Two keys where one is a prefix of the other fail on the server.
type Prefixes<K> = K extends `${infer H}.${infer R}` ? H | `${H}.${Prefixes<R>}` : never;
type ConflictingKeys<X> = {
	[K in keyof X & string]: [Prefixes<K> & keyof X] extends [never] ? never : K;
}[keyof X & string];
type ConflictError<K> = { error: `The path '${K & string}' conflicts with another key of this stage` };
// A new key of `$set` gets a message type, so that the error on the key says what to do.
type NewPathError<K> = `'${K & string}' is not a field of the document. Use $addFields to add a new field.`;
type SetSpec<D, V, X> = { [K in keyof D]?: unknown } & { [P in StepPaths<D, keyof X & string>]?: unknown } & {
	[K in keyof X]: K extends ConflictingKeys<X>
		? ConflictError<K>
		: K extends keyof D
			? ValueFor<D, V, X[K]>
			: K extends `${string}.${string}`
				? K extends StepPaths<D, K>
					? ValueFor<D, V, X[K]>
					: NewPathError<K>
				: NewPathError<K>;
};
type AddFieldsSpec<D, V, X> = { [K in keyof D]?: unknown } & { [P in StepPaths<D, keyof X & string>]?: unknown } & {
	[K in keyof X]: K extends ConflictingKeys<X> ? ConflictError<K> : ValueFor<D, V, X[K]>;
};

type Head<K> = K extends `${infer H}.${string}` ? H : K;
type SubSpec<S, H extends string> = {
	[K in keyof S as K extends `${H}.${infer R}` ? R : never]: S[K];
};
// `S` maps keys, which can be dot paths, to the types of their new values.
type SetFields<T, S> = Simplify<
	Without<T, Head<keyof S>> & {
		[H in Head<keyof S> & string]: H extends keyof S
			? S[H]
			: SetInside<H extends keyof T ? T[H] : undefined, SubSpec<S, H>>;
	}
>;
// The server sets the field in each element of an array of documents.
// It replaces a missing value or a value that is not a document with a new document.
type SetInside<T, S> = T extends readonly (infer E)[]
	? SetInside<E, S>[]
	: T extends Leaf
		? SetFields<{}, S>
		: SetFields<T, S>;
type ApplySet<D, V, X> = SetFields<D, { -readonly [K in keyof X]: ExprType<D, V, X[K]> }>;

// Top-level fields included with 1 or true. `Pick` keeps their optional modifiers.
type IncludedKeys<D, X> = {
	[K in keyof X]: X[K] extends 1 | true ? (K extends keyof D ? K : never) : never;
}[keyof X];
type ApplyProject<D, V, X> =
	IsExclusion<X> extends true
		? Simplify<Without<D, ExcludedKeys<X>>>
		: Simplify<
				Pick<D, (IncludedKeys<D, X> | ("_id" extends keyof X ? never : "_id")) & keyof D> & {
						[K in Exclude<keyof X, ExcludedKeys<X> | IncludedKeys<D, X>>]: X[K] extends 1 | true
							? Get<D, K & string>
							: ExprType<D, V, X[K]>;
					}
			>;

// $lookup
type FromOf<Schema, X> = X extends { from: infer C extends keyof Schema }
	? C
	: keyof Schema;
type LetVariables<D, V, X> = X extends { let: infer L }
	? { -readonly [K in keyof L]: ExprType<D, V, L[K]> }
	: {};
type FieldLookup<Schema, D, X> = {
	from: keyof Schema & string;
	// For string completion, TypeScript first infers without the stage that holds the cursor.
	// Then `from` and the written paths are not known. `string` gives no candidates, so TypeScript
	// infers again with the full stage.
	// The union is written out, so that an error message prints the candidates.
	localField: X extends { localField: infer L extends string } ? (keyof D & string) | StepPaths<D, L> : string;
	foreignField: X extends { from: infer C extends keyof Schema; foreignField: infer F extends string }
		? (keyof Plain<Schema[C]> & string) | StepPaths<Plain<Schema[C]>, F>
		: string;
	as: string;
};
type PipelineLookup<Schema, D, V, X> = {
	from: keyof Schema & string;
	let?: X extends { let: infer L } ? { [K in keyof L]: ExprFor<D, V, L[K]> } : { [name: string]: unknown };
	pipeline: X extends { pipeline: infer P extends readonly unknown[] }
		? CheckPipeline<Schema, Schema[FromOf<Schema, X>], LetVariables<D, V, X>, P>
		: readonly unknown[];
	as: string;
};
type LookupSpec<Schema, D, V, X> = X extends { pipeline: unknown }
	? PipelineLookup<Schema, D, V, X>
	: X extends { localField: unknown }
		? FieldLookup<Schema, D, X>
		: FieldLookup<Schema, D, X> | PipelineLookup<Schema, D, V, X>;
type ApplyLookup<Schema, D, V, X> = X extends {
	from: infer C extends keyof Schema;
	as: infer A extends string;
}
	? Simplify<
			Without<D, A> & {
				[K in A]: (X extends { pipeline: infer P extends readonly unknown[] }
					? Output<Schema, Schema[C], LetVariables<D, V, X>, P>
					: Schema[C])[];
			}
		>
	: D;

// $unwind
type UnwindSpec<D> =
	| ArrayFieldRef<D>
	| {
			path: ArrayFieldRef<D>;
			preserveNullAndEmptyArrays?: boolean;
			includeArrayIndex?: string;
	  };
// Without `preserveNullAndEmptyArrays`, the field is always present in the output.
// With it, a missing field or an empty array gives a document without the field, and `null` stays `null`.
// `includeArrayIndex` adds the index as a `long`, thus a `bigint`. It is `null` for a document that
// `preserveNullAndEmptyArrays` keeps without an element.
type ArrayIndex<X> = X extends { includeArrayIndex: infer I extends string }
	? { [P in I]: bigint | (X extends { preserveNullAndEmptyArrays: true } ? null : never) }
	: {};
type ApplyUnwind<D, X> = X extends `$${infer K}` | { path: `$${infer K}` }
	? X extends { preserveNullAndEmptyArrays: true }
		? Simplify<
				Without<D, K | keyof ArrayIndex<X>> & {
					[P in K & keyof D]?: Element<NonNullable<D[P]>> | Extract<D[P], null>;
				} & ArrayIndex<X>
			>
		: Simplify<Without<D, K | keyof ArrayIndex<X>> & { [P in K & keyof D]-?: Element<NonNullable<D[P]>> } & ArrayIndex<X>>
	: D;

// $group
type Accumulator<D, V> =
	| { $sum: Expr<D, V> }
	| { $avg: Expr<D, V> }
	| { $min: Expr<D, V> }
	| { $max: Expr<D, V> }
	| { $push: Expr<D, V> }
	| { $addToSet: Expr<D, V> }
	| { $first: Expr<D, V> }
	| { $last: Expr<D, V> };
type AccumulatorName = '$sum' | '$avg' | '$min' | '$max' | '$push' | '$addToSet' | '$first' | '$last';
// A written accumulator gets its argument checked as written. An empty object or another key gets
// the list of accumulators.
type AccumulatorFor<D, V, A> = [keyof A] extends [never]
	? Accumulator<D, V>
	: keyof A extends AccumulatorName
		? { [K in keyof A]: ExprFor<D, V, A[K]> }
		: Accumulator<D, V>;
// A string without '$' or a number is not a group key, so it gets the list of the forms.
type GroupIdFor<D, V, I> = I extends `$${string}`
	? RefFor<D, V, I>
	: I extends Leaf
		? null | FieldRef<D> | { [name: string]: Expr<D, V> }
		: { [K in keyof I]: ExprFor<D, V, I[K]> };
type GroupSpec<D, V, X> = {
	_id: GroupIdFor<D, V, At<X, '_id'>>;
} & {
	[K in Exclude<keyof X, "_id">]: AccumulatorFor<D, V, X[K]>;
};
type AccumulatorType<D, V, A> = A extends { $sum: infer E }
	? SumType<ExprType<D, V, E>>
	: A extends { $avg: infer E }
		? AverageType<ExprType<D, V, E>>
		: A extends { $push: infer E } | { $addToSet: infer E }
			? ExprType<D, V, E>[]
			: A extends
						| { $first: infer E }
						| { $last: infer E }
						| { $min: infer E }
						| { $max: infer E }
				? ExprType<D, V, E>
				: unknown;
type GroupIdType<D, V, I> = I extends null | string
	? ExprType<D, V, I>
	: { -readonly [K in keyof I]: ExprType<D, V, I[K]> };
type ApplyGroup<D, V, X> = Simplify<
	{ _id: GroupIdType<D, V, At<X, "_id">> } & {
		[K in Exclude<keyof X, "_id">]: AccumulatorType<D, V, X[K]>;
	}
>;

// Raw stage: any stage object with an output type that the caller states.
declare const rawOutput: unique symbol;
export type RawStage<Out> = { readonly [rawOutput]: Out };
export function raw<Out>(stage: object): RawStage<Out> {
	return stage as RawStage<Out>;
}

// `S` is the sort document as written.
type SortSpec<D, S = {}> = { [K in keyof D]?: 1 | -1 } & { [P in StepPaths<D, keyof S & string>]?: 1 | -1 };

type AnyStage<Schema, D, V> =
	| MatchStage<D, V, {}>
	| { $project: ProjectSpec<D, V, {}> }
	| {
			/** Changes fields that exist. A key must be an existing field or path. Use `$addFields` to add a field. */
			$set: SetSpec<D, V, {}>;
	  }
	| {
			/** Adds fields and changes fields that exist. A key can add a top-level field, a field below an embedded document, a field in each element of an array of documents, or a new embedded document. */
			$addFields: AddFieldsSpec<D, V, {}>;
	  }
	| { $lookup: LookupSpec<Schema, D, V, {}> }
	| { $unwind: UnwindSpec<D> }
	| { $group: GroupSpec<D, V, {}> }
	| { $sort: SortSpec<D> }
	| { $limit: number }
	| { $skip: number };

// The type that stage `X` must have when the input document is `D`.
// `X` is the stage as written. It selects the stage kind and gives the new keys of $project and $group.
export type StageFor<Schema, D, V, X> =
	X extends RawStage<unknown>
		? RawStage<unknown>
		: X extends { $match: infer F }
			? MatchStage<D, V, F>
			: X extends { $project: infer P }
				? { $project: ProjectSpec<D, V, P> }
				: X extends { $set: infer A }
				? {
						/** Changes fields that exist. A key must be an existing field or path. Use `$addFields` to add a field. */
						$set: SetSpec<D, V, A>;
					}
				: X extends { $addFields: infer A }
				? {
						/** Adds fields and changes fields that exist. A key can add a top-level field, a field below an embedded document, a field in each element of an array of documents, or a new embedded document. */
						$addFields: AddFieldsSpec<D, V, A>;
					}
				: X extends { $lookup: infer L }
					? { $lookup: LookupSpec<Schema, D, V, L> }
					: X extends { $unwind: unknown }
						? { $unwind: UnwindSpec<D> }
						: X extends { $group: infer G }
							? { $group: GroupSpec<D, V, G> }
							: X extends { $sort: infer S }
								? { $sort: SortSpec<D, S> }
								: X extends { $limit: unknown }
									? { $limit: number }
									: X extends { $skip: unknown }
										? { $skip: number }
										: AnyStage<Schema, D, V>;

// $match narrows the types of the fields that it tests.
// $and, $or and $expr do not narrow. A condition on a path through an array tests the elements, so it does not narrow.
// A name that is not in this list, or a number code, does not narrow.
type BsonTypeOf<N> = N extends "int"
	? BsonInt
	: N extends "double"
	? BsonDouble
	: N extends "long"
		? bigint
		: N extends "decimal"
			? Decimal128
			: N extends "number"
				? BsonInt | BsonDouble | bigint | Decimal128
				: N extends "string"
					? string
					: N extends "bool"
						? boolean
						: N extends "date"
							? Date
							: N extends "null"
								? null
								: N extends "objectId"
									? ObjectId
									: N extends "regex"
										? RegExp
										: N extends "array"
											? readonly unknown[]
											: unknown;
// A number without a BSON type is an `int` or a `double`, so `$type` can tell which.
type WithNumberKinds<T> = T extends number ? (T extends BsonIntOrDouble ? T : BsonInt | BsonDouble) : T;
type NarrowByType<T, N> = N extends "object"
	? Exclude<T, Leaf | readonly unknown[]>
	: N extends "array"
		? Extract<T, readonly unknown[]>
		: Extract<WithNumberKinds<T>, BsonTypeOf<N>>;
type TypeNames<N> = N extends readonly (infer E)[] ? E : N;
// Equality with a value narrows to the value. On an array field, it matches an element, so the type stays.
// A number with a BSON type keeps its BSON type and gets the literal as a property.
type NarrowEqual<T, Value> = T extends readonly unknown[]
	? T
	: T extends BsonIntOrDouble
		? number extends Value
			? T
			: LiteralsOf<T, Extract<Value, number>>
		: T & Value;
type LiteralsOf<T, Values> = Values extends number ? BsonLiteral<T, Values> : never;
// The literal from the stage as written can be a fresh literal type, which prints as `1` but is not
// identical to `1`. A template literal gives the regular literal type.
type RegularLiteral<L extends number> = `${L}` extends `${infer N extends number}` ? N : L;
// A comparison operator matches only values of the same BSON type as its operand. All numeric types
// compare with each other.
type ComparedType<C> = C extends { $gt: infer O } | { $gte: infer O } | { $lt: infer O } | { $lte: infer O }
	? O extends number | bigint | Decimal128
		? number | bigint | Decimal128
		: O extends string
			? string
			: O extends Date
				? Date
				: O extends ObjectId
					? ObjectId
					: unknown
	: unknown;
type NarrowByOperators<T, C> =
	C extends { $exists: false }
		? Extract<T, undefined>
		: NarrowByEqual<
				NarrowNotNull<
					Extract<
						C extends { $type: infer N } ? NarrowByType<T, TypeNames<N>> : T,
						ComparedType<C> | (unknown extends ComparedType<C> ? T : never)
					>,
					C
				>,
				C
			>;
type NarrowNotNull<T, C> = C extends { $exists: true }
	? C extends { $ne: null } ? Exclude<T, null | undefined> : Exclude<T, undefined>
	: C extends { $ne: null }
		? Exclude<T, null | undefined>
		: T;
type NarrowByEqual<T, C> = C extends { $eq: infer Value }
	? NarrowEqual<T, Value>
	: C extends { $in: readonly (infer Value)[] }
		? NarrowEqual<T, Value>
		: T;
type IsOperatorObject<C> = C extends object
	? C extends readonly unknown[] | Date | RegExp
		? false
		: keyof C extends `$${string}`
			? true
			: false
	: false;
// `{ field: null }` matches null and a missing field.
type NarrowValue<T, C> = IsOperatorObject<C> extends true
	? NarrowByOperators<T, C>
	: C extends null
		? Extract<T, null | undefined>
		: NarrowEqual<T, C>;

type MatchKeys<F> = Exclude<keyof F & string, `$${string}`>;
type MatchSpec<F> = { [K in MatchKeys<F>]: F[K] };
// `S` maps paths, relative to `T`, to their conditions.
type NarrowFields<T, S> = Simplify<
	Without<T, Head<keyof S>> & {
		[K in Head<keyof S> & keyof T as undefined extends NarrowedField<T[K], S, K> ? never : K]-?: NarrowedField<T[K], S, K>;
	} & {
		[K in Head<keyof S> & keyof T as undefined extends NarrowedField<T[K], S, K> ? K : never]?: NarrowedField<T[K], S, K>;
	}
>;
type NarrowedField<T, S, K> = K extends keyof S ? NarrowValue<T, S[K]> : NarrowInside<T, SubSpec<S, K & string>>;
// A condition on a nested path needs the parent document, except a condition that a missing field meets.
type MissingMatches<S> = { [K in keyof S]: undefined extends NarrowValue<undefined, S[K]> ? never : K }[keyof S] extends never
	? true
	: false;
// An embedded document whose narrowed field is `never` cannot match. This drops the variants of a
// `union('kind', ...)` that a condition on the key excludes.
type NeverKeys<T> = { [K in keyof T]-?: [T[K]] extends [never] ? K : never }[keyof T];
type DropImpossible<T> = [NeverKeys<T>] extends [never] ? T : never;
type NarrowInside<T, S> = T extends readonly unknown[]
	? T
	: T extends Leaf
		? MissingMatches<S> extends true
			? Extract<T, null | undefined>
			: never
		: DropImpossible<NarrowFields<T, S>>;
type ApplyMatch<D, F> = [MatchKeys<F>] extends [never] ? D : NarrowFields<D, MatchSpec<F>>;

export type ApplyStage<Schema, D, V, X> =
	X extends RawStage<infer Out>
		? Out
		: X extends { $match: infer F }
		? ApplyMatch<D, F>
		: X extends { $project: infer P }
			? ApplyProject<D, V, P>
			: X extends { $set: infer A } | { $addFields: infer A }
			? ApplySet<D, V, A>
			: X extends { $lookup: infer L }
				? ApplyLookup<Schema, D, V, L>
				: X extends { $unwind: infer U }
					? ApplyUnwind<D, U>
					: X extends { $group: infer G }
						? ApplyGroup<D, V, G>
						: D;

// `Shapes` maps the index key of each stage ('0', '1', ...) to the document type before that stage.
// The key 'output' holds the document type after the last stage.
// `ShapeLoop` does one tail-recursive step for each stage. TypeScript permits 1000 such steps, so a
// pipeline can have 998 stages.
// The cost of a step must not depend on the number of stages. Thus:
// - A step reads the stage with `S[K]` and the next key with `Next[K]`. It does not split the tuple
//   into a head and a rest, because TypeScript instantiates each element of a new tuple of stages.
// - `Keys` is the union of the index keys. The constraint `Record<Keys, unknown>` makes `S[K]` valid
//   without `keyof S`. TypeScript computes `keyof` of an object type again each time.
// - The result is a union of [key, shape] entries. A tuple that grows by one element for each step
//   makes TypeScript create a new tuple type for each length.
type IndexKeys<S> = { [K in keyof S]: K };
type NextStageKeys<S> = IndexKeys<S> extends readonly [unknown, ...infer Tail] ? [...Tail, "output"] : [];
type ShapeEntries<Schema, D, V, S> = S extends readonly unknown[]
	? number extends S["length"]
		? ["output", D]
		: IndexKeys<S>[number] extends infer Keys extends PropertyKey
			? ShapeLoop<
					Schema,
					D,
					V,
					Keys,
					Cast<S, Record<Keys, unknown>>,
					Cast<NextStageKeys<S>, Record<Keys, unknown>>,
					"0",
					never,
					D
				>
			: never
	: ["output", D];
// `Base` is the input document, or the shape that the loop sealed last.
type ShapeLoop<
	Schema,
	D,
	V,
	Keys extends PropertyKey,
	S extends Record<Keys, unknown>,
	Next extends Record<Keys, unknown>,
	K,
	Result,
	Base,
> = K extends Keys
	? ApplyStage<Schema, D, V, S[K]> extends infer Shape
		? Next[K] extends SealedStageKey
			? SealChanged<Base, Shape> extends infer Sealed
				? ShapeLoop<Schema, Sealed, V, Keys, S, Next, Next[K], Result | [K, D], Sealed>
				: never
			: ShapeLoop<Schema, Shape, V, Keys, S, Next, Next[K], Result | [K, D], Base>
		: never
	: Result | ["output", D];
// The loop seals the input shape of the stages 5, 10, 15, and so on. Thus a shape has at most 4 shapes
// behind it, and a pipeline of 5 stages or fewer does not pay for `Seal`.
type SealedStageKey = `${string}5` | `${number}0`;
type Shapes<Schema, D, V, S> =
	ShapeEntries<Schema, D, V, S> extends infer E extends [PropertyKey, unknown] ? { [X in E as X[0]]: X[1] } : never;

export type Output<Schema, D, V, S> = Cast<Shapes<Schema, D, V, S>, { output: unknown }>["output"];

// The type that the `stages` argument must have.
// For a tuple, this type is an object with one property for each index key. It is not a tuple type:
// for a tuple type, TypeScript also compares the union of all source elements with the union of all
// target elements, and the cost of that comparison grows faster than the number of stages.
// An array that is not a tuple has no shape for each stage. Each element gets the stage type for the
// input document.
export type CheckPipeline<Schema, D, V, S extends readonly unknown[]> = number extends S["length"]
	? { [K in keyof S]: StageFor<Schema, Plain<D>, V, S[K]> }
	: IndexKeys<S>[number] extends infer Keys extends PropertyKey
		? CheckStages<
				Schema,
				V,
				Keys,
				Cast<S, Record<Keys, unknown>>,
				Cast<Shapes<Schema, D, V, S>, Record<Keys, unknown>>
			>
		: never;
type CheckStages<
	Schema,
	V,
	Keys extends PropertyKey,
	S extends Record<Keys, unknown>,
	Before extends Record<Keys, unknown>,
> = {
	[K in Keys]: StageFor<Schema, Plain<Before[K]>, V, S[K]>;
};

export interface Pipeline<Out, Bson = Out> {
	collection: string;
	stages: readonly object[];
	// Type only. It carries the result document type.
	readonly output?: Out;
	// Type only. The result document type with the BSON type of each number, for the probe.
	readonly bsonTypes?: Bson;
}
// Only `output`: with `Pipeline<infer Out>`, the default of the second type parameter would also infer `Out` from `bsonTypes`.
export type ResultOf<P> = P extends { readonly output?: infer Out } ? Out : never;

// `S` occurs alone in this conditional type, so TypeScript infers `S` from the array literal.
// The condition is never true, so the argument must have the type `CheckPipeline`.
// `NoInfer` stops a second inference of `S` through `CheckPipeline`. That inference reads all members
// of the tuple of stages and gives no better result.
export type StagesArgument<Schema, D, S> = S extends never
	? S
	: NoInfer<S extends readonly unknown[] ? CheckPipeline<Schema, D, {}, S> : readonly AnyStage<Schema, Plain<D>, {}>[]>;

// Approach 1: a plain array.
// `S` has no constraint. With the constraint `readonly unknown[]`, TypeScript does not infer a tuple
// of literal types for `S`.
export function pipelineFor<Schema>() {
	return <const C extends keyof Schema & string, const S>(
		collection: C,
		stages: StagesArgument<Schema, Schema[C], S>,
	): Pipeline<Plain<Output<Schema, Schema[C], {}, S>>, Output<Schema, Schema[C], {}, S>> => ({
		collection,
		stages: stages as unknown as readonly object[],
	});
}
