// The smallest call site that the types need. It is not a design of the read or write API.
import type { UpdateResult } from 'mongodb';
import type { CheckedProjection, FilterArgument, ProjectionResult, Sort } from './step-filter.ts';
import type { OptionsArgument as UpdateOptionsArgument, UpdateArgument } from './step-update.ts';

export type DocumentOf<C> = C extends { readonly $inferDocument: infer D } ? D : never;
export type InsertOf<C> = C extends { readonly $inferInsert: infer I } ? I : never;

type ProjectionIn<O> = O extends { projection: infer X } ? X : {};
type SortIn<O> = O extends { sort: infer S } ? S : {};
export interface FindOptions<D, O> {
	projection?: CheckedProjection<D, ProjectionIn<O>>;
	sort?: Sort<D, SortIn<O>>;
	limit?: number;
	skip?: number;
}
// The same capture as for the filter. `O` keeps the literal types 0 and 1 through `const`.
export type OptionsArgument<D, O> = O extends never ? O : NoInfer<FindOptions<D, O>>;
export type FindResult<D, O> = O extends { projection: infer X } ? ProjectionResult<D, X> : D;

type AnyCollection = { readonly $inferDocument: unknown };
type WritableCollection = { readonly $inferDocument: unknown; readonly $inferInsert: unknown };

export declare function find<C extends AnyCollection, const F, const O = {}>(
	collection: C,
	filter: FilterArgument<DocumentOf<C>, F>,
	options?: OptionsArgument<DocumentOf<C>, O>,
): FindResult<DocumentOf<C>, O>[];

export declare function findOne<C extends AnyCollection, const F, const O = {}>(
	collection: C,
	filter: FilterArgument<DocumentOf<C>, F>,
	options?: OptionsArgument<DocumentOf<C>, O>,
): FindResult<DocumentOf<C>, O> | null;

export declare function updateOne<C extends WritableCollection, const F, const U, const O = {}>(
	collection: C,
	filter: FilterArgument<DocumentOf<C>, F>,
	update: UpdateArgument<DocumentOf<C>, InsertOf<C>, F, U, O>,
	options?: UpdateOptionsArgument<DocumentOf<C>, U, O>,
): Promise<UpdateResult>;

export declare function updateMany<C extends WritableCollection, const F, const U, const O = {}>(
	collection: C,
	filter: FilterArgument<DocumentOf<C>, F>,
	update: UpdateArgument<DocumentOf<C>, InsertOf<C>, F, U, O>,
	options?: UpdateOptionsArgument<DocumentOf<C>, U, O>,
): Promise<UpdateResult>;
