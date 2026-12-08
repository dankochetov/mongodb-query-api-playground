// The field functions. The argument of a field function holds native `$jsonSchema` keywords. A small,
// fixed set of methods holds what `$jsonSchema` cannot hold on the field itself.
import { type Decimal128, ObjectId } from 'mongodb';
import {
	type ArrayKeywords,
	type Field,
	type InferDocument,
	type InferInsert,
	type InferUnion,
	type JsonSchema,
	literalNode,
	type Node,
	normalizeKeywords,
	type NumberKeywords,
	type ObjectKeywords,
	scalarNode,
	type Shape,
	type StringKeywords,
	type CommonKeywords,
	type BsonArray,
	type BsonDouble,
	type BsonInt,
	type BsonObject,
	type BsonUnion,
} from './schema-core.ts';

/**
 * The state of a field, as a hover shows it: `'required'` or `'optional'`, and also `'nullable'` and
 * `'default'` when they apply.
 */
export type FieldState = 'required' | 'optional' | 'nullable' | 'default';
type OrNull<T, State> = 'nullable' extends State ? T | null : T;
// The builders that the methods return. A generic type cannot take a builder name as an argument,
// so each builder lists them.
interface NextBuilders {
	optional: unknown;
	nullable: unknown;
	default: unknown;
	same: unknown;
}

/** The base of every builder: a `Field` with the types of its state, and the methods that change the state. */
export interface BuilderOf<T, I, Bson, State extends FieldState, Next extends NextBuilders>
	extends Field<OrNull<T, State>, OrNull<I, State>, 'optional' extends State ? true : false, 'default' extends State ? true : false, OrNull<Bson, State>> {
	/** The field can be missing. It leaves the `required` list of its parent. */
	optional(): Next['optional'];
	/** The field can hold `null`. `null` joins its `bsonType`. */
	nullable(): Next['nullable'];
	/** The application sets this value on insert if the field is missing. MongoDB has no defaults. */
	default(value: OrNull<I, State> | (() => OrNull<I, State>)): Next['default'];
	/**
	 * The field holds the value of a field of another collection. The server does not check it.
	 * The types check that the two fields have compatible types.
	 */
	references(target: () => Field<NonNullable<T>, any>): Next['same'];
	/** Narrows the TypeScript type. The validator does not change. */
	$type<U extends OrNull<T, State>>(): TypedBuilder<U, Exclude<State, 'nullable'>>;
}

export interface StringBuilder<State extends FieldState = 'required'>
	extends BuilderOf<string, string, string, State, { optional: StringBuilder<Exclude<State, 'required'> | 'optional'>; nullable: StringBuilder<State | 'nullable'>; default: StringBuilder<State | 'default'>; same: StringBuilder<State> }> {}
export interface EnumBuilder<E extends string, State extends FieldState = 'required'>
	extends BuilderOf<E, E, E, State, { optional: EnumBuilder<E, Exclude<State, 'required'> | 'optional'>; nullable: EnumBuilder<E, State | 'nullable'>; default: EnumBuilder<E, State | 'default'>; same: EnumBuilder<E, State> }> {}
export interface IntBuilder<State extends FieldState = 'required'>
	extends BuilderOf<number, number, BsonInt, State, { optional: IntBuilder<Exclude<State, 'required'> | 'optional'>; nullable: IntBuilder<State | 'nullable'>; default: IntBuilder<State | 'default'>; same: IntBuilder<State> }> {}
export interface DoubleBuilder<State extends FieldState = 'required'>
	extends BuilderOf<number, number, BsonDouble, State, { optional: DoubleBuilder<Exclude<State, 'required'> | 'optional'>; nullable: DoubleBuilder<State | 'nullable'>; default: DoubleBuilder<State | 'default'>; same: DoubleBuilder<State> }> {}
export interface LongBuilder<State extends FieldState = 'required'>
	extends BuilderOf<bigint, bigint, bigint, State, { optional: LongBuilder<Exclude<State, 'required'> | 'optional'>; nullable: LongBuilder<State | 'nullable'>; default: LongBuilder<State | 'default'>; same: LongBuilder<State> }> {}
export interface DecimalBuilder<State extends FieldState = 'required'>
	extends BuilderOf<Decimal128, Decimal128, Decimal128, State, { optional: DecimalBuilder<Exclude<State, 'required'> | 'optional'>; nullable: DecimalBuilder<State | 'nullable'>; default: DecimalBuilder<State | 'default'>; same: DecimalBuilder<State> }> {}
export interface BoolBuilder<State extends FieldState = 'required'>
	extends BuilderOf<boolean, boolean, boolean, State, { optional: BoolBuilder<Exclude<State, 'required'> | 'optional'>; nullable: BoolBuilder<State | 'nullable'>; default: BoolBuilder<State | 'default'>; same: BoolBuilder<State> }> {}
export interface DateBuilder<State extends FieldState = 'required'>
	extends BuilderOf<Date, Date, Date, State, { optional: DateBuilder<Exclude<State, 'required'> | 'optional'>; nullable: DateBuilder<State | 'nullable'>; default: DateBuilder<State | 'default'>; same: DateBuilder<State> }> {}
export interface ObjectIdBuilder<State extends FieldState = 'required'>
	extends BuilderOf<ObjectId, ObjectId, ObjectId, State, { optional: ObjectIdBuilder<Exclude<State, 'required'> | 'optional'>; nullable: ObjectIdBuilder<State | 'nullable'>; default: ObjectIdBuilder<State | 'default'>; same: ObjectIdBuilder<State> }> {
	/** The library creates a new `ObjectId` on insert if the field is missing. Short for `.default(() => new ObjectId())`. */
	autogenerate(): ObjectIdBuilder<State | 'default'>;
}
export interface LiteralBuilder<V, State extends FieldState = 'required'>
	extends BuilderOf<V, V, V, State, { optional: LiteralBuilder<V, Exclude<State, 'required'> | 'optional'>; nullable: LiteralBuilder<V, State | 'nullable'>; default: LiteralBuilder<V, State | 'default'>; same: LiteralBuilder<V, State> }> {}
export interface ArrayBuilder<E extends Field, State extends FieldState = 'required'>
	extends BuilderOf<E['$']['type'][], E['$']['insert'][], BsonArray<E>, State, { optional: ArrayBuilder<E, Exclude<State, 'required'> | 'optional'>; nullable: ArrayBuilder<E, State | 'nullable'>; default: ArrayBuilder<E, State | 'default'>; same: ArrayBuilder<E, State> }> {}
export interface ObjectBuilder<S extends Shape, State extends FieldState = 'required'>
	extends BuilderOf<InferDocument<S>, InferInsert<S>, BsonObject<S>, State, { optional: ObjectBuilder<S, Exclude<State, 'required'> | 'optional'>; nullable: ObjectBuilder<S, State | 'nullable'>; default: ObjectBuilder<S, State | 'default'>; same: ObjectBuilder<S, State> }> {}
export interface UnionBuilder<K extends string, V extends Record<string, Shape>, State extends FieldState = 'required'>
	extends BuilderOf<InferUnion<K, V, 'document'>, InferUnion<K, V, 'insert'>, BsonUnion<K, V>, State, { optional: UnionBuilder<K, V, Exclude<State, 'required'> | 'optional'>; nullable: UnionBuilder<K, V, State | 'nullable'>; default: UnionBuilder<K, V, State | 'default'>; same: UnionBuilder<K, V, State> }> {}
export interface AnyOfBuilder<M extends Members, State extends FieldState = 'required'>
	extends BuilderOf<M[number]['$']['type'], M[number]['$']['insert'], M[number]['$']['bson'], State, { optional: AnyOfBuilder<M, Exclude<State, 'required'> | 'optional'>; nullable: AnyOfBuilder<M, State | 'nullable'>; default: AnyOfBuilder<M, State | 'default'>; same: AnyOfBuilder<M, State> }> {}
export interface OneOfBuilder<M extends Members, State extends FieldState = 'required'>
	extends BuilderOf<M[number]['$']['type'], M[number]['$']['insert'], M[number]['$']['bson'], State, { optional: OneOfBuilder<M, Exclude<State, 'required'> | 'optional'>; nullable: OneOfBuilder<M, State | 'nullable'>; default: OneOfBuilder<M, State | 'default'>; same: OneOfBuilder<M, State> }> {}
export interface AllOfBuilder<M extends Members, State extends FieldState = 'required'>
	extends BuilderOf<AllTypes<M, 'type'>, AllTypes<M, 'insert'>, AllTypes<M, 'bson'>, State, { optional: AllOfBuilder<M, Exclude<State, 'required'> | 'optional'>; nullable: AllOfBuilder<M, State | 'nullable'>; default: AllOfBuilder<M, State | 'default'>; same: AllOfBuilder<M, State> }> {}
export interface RawBuilder<T, State extends FieldState = 'required'>
	extends BuilderOf<T, T, T, State, { optional: RawBuilder<T, Exclude<State, 'required'> | 'optional'>; nullable: RawBuilder<T, State | 'nullable'>; default: RawBuilder<T, State | 'default'>; same: RawBuilder<T, State> }> {}
/** The builder after `$type<U>()`. */
export interface TypedBuilder<U, State extends FieldState = 'required'>
	extends BuilderOf<U, U, U, State, { optional: TypedBuilder<U, Exclude<State, 'required'> | 'optional'>; nullable: TypedBuilder<U, State | 'nullable'>; default: TypedBuilder<U, State | 'default'>; same: TypedBuilder<U, State> }> {}

// The return type of each field function states the builder, so `build` returns `never`.
function build(node: Node): never {
	const next = (change: Partial<Node>) => build({ ...node, ...change });
	return {
		node,
		$: undefined,
		optional: () => next({ optional: true }),
		nullable: () => next({ nullable: true }),
		default: (value: unknown) => next({ default: value }),
		references: (target: () => unknown) => next({ references: target }),
		$type: () => next({}),
	} as never;
}

// `NoInfer` stops TypeScript from reading `E` out of the place where the call stands. Without it, a
// call inside a shape gets `E = any` from the `Field<any>` that the shape expects.
export const string = <const E extends string = string>(keywords?: StringKeywords<E>): string extends E ? StringBuilder : EnumBuilder<NoInfer<E>> => build(scalarNode('string', keywords));
export const int = (keywords?: NumberKeywords): IntBuilder => build(scalarNode('int', keywords));
export const double = (keywords?: NumberKeywords): DoubleBuilder => build(scalarNode('double', keywords));
export const long = (keywords?: NumberKeywords): LongBuilder => build(scalarNode('long', keywords));
export const decimal = (keywords?: CommonKeywords): DecimalBuilder => build(scalarNode('decimal', keywords));
export const bool = (keywords?: CommonKeywords): BoolBuilder => build(scalarNode('bool', keywords));
export const date = (keywords?: CommonKeywords): DateBuilder => build(scalarNode('date', keywords));
export const objectId = (keywords?: CommonKeywords): ObjectIdBuilder => {
	const builder: ObjectIdBuilder = build(scalarNode('objectId', keywords));
	return { ...builder, autogenerate: () => builder.default(() => new ObjectId()) } as never;
};
export const literal = <const V extends string | number | boolean>(value: V): LiteralBuilder<NoInfer<V>> => build(literalNode(value));

export const array = <E extends Field>(element: E, keywords?: ArrayKeywords): ArrayBuilder<E> => build({ kind: 'array', keywords: normalizeKeywords(keywords), element: element.node });

const nodesOf = (shape: Shape) => Object.fromEntries(Object.entries(shape).map(([key, field]) => [key, field.node]));
export const object = <S extends Shape>(shape: S, keywords?: ObjectKeywords): ObjectBuilder<S> => build({ kind: 'object', keywords: normalizeKeywords(keywords), shape: nodesOf(shape) });

/** Documents that differ by the value of one key. The key gets the variant name as its only value. */
export const union = <const K extends string, V extends Record<string, Shape>>(key: K, variants: V): UnionBuilder<K, V> =>
	build({
		kind: 'union',
		keywords: {},
		discriminator: key,
		variants: Object.fromEntries(Object.entries(variants).map(([name, shape]) => [name, nodesOf(shape)])),
	});

// The three combining keywords of `$jsonSchema`. Each function writes the keyword of its name.
type Members = readonly [Field, ...Field[]];
// The intersection goes member by member. A union of the member types would lose every member
// next to an `unknown` member, such as a raw fragment with no type.
type AllTypes<M, Key extends 'type' | 'insert' | 'bson'> = M extends readonly [infer Head extends Field, ...infer Rest] ? Head['$'][Key] & AllTypes<Rest, Key> : unknown;
const combine = (keyword: 'anyOf' | 'oneOf' | 'allOf', members: Members): Node => ({ kind: 'combined', keywords: {}, combine: keyword, members: members.map((member) => member.node) });
/** The value matches at least one member. The type is the union of the member types. */
export const anyOf = <const M extends Members>(...members: M): AnyOfBuilder<M> => build(combine('anyOf', members));
/** The value matches exactly one member. A value that matches two members is rejected. The type is the union of the member types. */
export const oneOf = <const M extends Members>(...members: M): OneOfBuilder<M> => build(combine('oneOf', members));
/** The value matches every member. The type is the intersection of the member types. */
export const allOf = <const M extends Members>(...members: M): AllOfBuilder<M> => build(combine('allOf', members));

/** A field from a raw `$jsonSchema` fragment. The TypeScript type is the type argument. */
export const raw = <T = unknown>(schema: JsonSchema): RawBuilder<T> => build({ kind: 'scalar', keywords: schema });
