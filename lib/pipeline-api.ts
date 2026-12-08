// The smallest call site that the types need. It is not a design of the aggregate API.
import type { Field, Simplify, BsonArray, BsonObject, BsonUnion } from './schema-core.ts';
export { pipelineFor, raw, type ResultOf } from './pipeline.ts';

type AnyCollection = { readonly $name: string; readonly $inferDocument: unknown };
// The fields of a collection object. The other keys start with `$` and are not fields.
type ShapeOf<C> = { [K in keyof C as C[K] extends Field ? K : never]: C[K] };

// The document type with the BSON type of each number, from `Field['$']['bson']`. It has the same
// form as `InferDocument` of the schema API.
type BsonDocument<S> = Simplify<
	{ [K in keyof S as OptionalOf<S[K]> extends true ? never : K]: BsonValue<BsonOf<S[K]>> } & {
		[K in keyof S as OptionalOf<S[K]> extends true ? K : never]?: BsonValue<BsonOf<S[K]>>;
	}
>;
type OptionalOf<F> = F extends Field<any, any, infer Optional> ? Optional : false;
type BsonOf<F> = F extends { readonly $: { readonly bson: infer Bson } } ? Bson : never;
type BsonValue<T> =
	T extends BsonObject<infer S>
		? BsonDocument<S>
		: T extends BsonArray<infer E>
			? BsonValue<BsonOf<E>>[]
			: T extends BsonUnion<infer K extends string, infer V>
				? { [N in keyof V]: Simplify<{ [P in K]: N } & BsonDocument<V[N]>> }[keyof V]
				: T;

// The schema map of the pipeline types: the stored name of each collection, which is the first
// argument of `collection()`, to its document type with the BSON type of each number. The keys of
// the object do not count.
export type SchemaOf<Collections extends Record<string, AnyCollection>> = {
	[K in keyof Collections as Collections[K]['$name']]: BsonDocument<ShapeOf<Collections[K]>>;
};
