// Typed MQL: `find`, `updateOne` and the array form of `aggregate`. Filters, updates and stages are
// native MQL objects.
import type { UpdateResult } from 'mongodb';
import type { Output, Plain, StagesArgument } from './pipeline.ts';
import type { DocumentOf, FindResult, InsertOf, OptionsArgument } from './step-api.ts';
import type { FilterArgument } from './step-filter.ts';
import type { OptionsArgument as UpdateOptionsArgument, UpdateArgument } from './step-update.ts';
import type { BlogSchema } from '../schema.ts';

interface Command<M extends string, Output, Mql> {
	readonly method: M;
	/** Types only: the whole result. */
	readonly output?: Output;
	toMql(): Mql;
}
export type ResultOf<B> = B extends { readonly output?: infer Output } ? Output : never;
type FindMql = { collection: string; filter: object; options: Record<string, unknown> };

type AnyCollection = { readonly $name: string; readonly $inferDocument: unknown };
type WritableCollection = AnyCollection & { readonly $inferInsert: unknown };

export function find<C extends AnyCollection, const F, const O = {}>(
	collection: C,
	filter: FilterArgument<DocumentOf<C>, F>,
	options?: OptionsArgument<DocumentOf<C>, O>,
): Command<'find', FindResult<DocumentOf<C>, O>[], FindMql> {
	return { method: 'find', toMql: () => ({ collection: collection.$name, filter, options: { ...options } }) };
}

export function updateOne<C extends WritableCollection, const F, const U, const O = {}>(
	collection: C,
	filter: FilterArgument<DocumentOf<C>, F>,
	update: UpdateArgument<DocumentOf<C>, InsertOf<C>, F, U, O>,
	options?: UpdateOptionsArgument<DocumentOf<C>, U, O>,
): Command<'updateOne', UpdateResult, FindMql & { update: object }> {
	return { method: 'updateOne', toMql: () => ({ collection: collection.$name, filter, update, options: { ...options } }) };
}

export function aggregate<const C extends keyof BlogSchema & string, const S>(
	collection: C,
	stages: StagesArgument<BlogSchema, BlogSchema[C], S>,
): Command<'aggregate', Plain<Output<BlogSchema, BlogSchema[C], {}, S>>[], { collection: string; pipeline: object[] }> {
	return { method: 'aggregate', toMql: () => ({ collection, pipeline: [...(stages as unknown as object[])] }) };
}
