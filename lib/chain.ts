// The chain shell. `find` and the updates take the typed MQL arguments of `step-filter.ts` and `step-update.ts`. The
// stage methods of `aggregate` take the body of one native stage and check it with the pipeline
// types. Every builder returns native MQL from `toMql()`.
import type { UpdateResult } from 'mongodb';
import type { ApplyStage, Plain, StageFor } from './pipeline.ts';
import type { DocumentOf, FindResult, InsertOf, OptionsArgument } from './step-api.ts';
import type { CheckedProjection, FilterArgument, ProjectionResult, Sort } from './step-filter.ts';
import type { OptionsArgument as UpdateOptionsArgument, UpdateArgument } from './step-update.ts';
import type { BlogSchema } from '../schema.ts';

export type Method = 'find' | 'findOne' | 'aggregate' | 'updateOne' | 'updateMany';
/** What every builder has. `output` exists only in the types and holds the whole result. */
export interface Command<M extends Method = Method, Output = unknown, Mql = object> {
	readonly method: M;
	readonly output?: Output;
	toMql(): Mql;
}
export type ResultOf<B> = B extends { readonly output?: infer Output } ? Output : never;

export interface FindMql {
	collection: string;
	filter: object;
	options: Record<string, unknown>;
}
export interface UpdateMql extends FindMql {
	update: object;
}
export interface AggregateMql {
	collection: string;
	pipeline: object[];
}

type AnyCollection = { readonly $name: string; readonly $inferDocument: unknown };
type WritableCollection = AnyCollection & { readonly $inferInsert: unknown };

// ---------------------------------------------------------------------------------------------
// find and findOne

type FindOutput<M, R> = M extends 'findOne' ? R | null : R[];

// The variance annotations stop TypeScript from measuring the variance by comparing the methods
// of two instantiations.
export class FindBuilder<in out M extends 'find' | 'findOne', in out D, in out R> implements Command<M, FindOutput<M, R>, FindMql> {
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
	project<const X>(projection: X extends never ? X : NoInfer<CheckedProjection<D, X>>): FindBuilder<M, D, ProjectionResult<D, X>> {
		return this.with({ projection });
	}
	sort<const S>(sort: S extends never ? S : NoInfer<Sort<D, S>>): FindBuilder<M, D, R> {
		return this.with({ sort });
	}
	skip(skip: number): FindBuilder<M, D, R> {
		return this.with({ skip });
	}
	limit(limit: number): FindBuilder<M, D, R> {
		return this.with({ limit });
	}
	toMql(): FindMql {
		return { collection: this.collection, filter: this.filter, options: this.options };
	}
}

export function find<C extends AnyCollection, const F = {}, const O = {}>(
	collection: C,
	filter?: FilterArgument<DocumentOf<C>, F>,
	options?: OptionsArgument<DocumentOf<C>, O>,
): FindBuilder<'find', DocumentOf<C>, FindResult<DocumentOf<C>, O>> {
	return new FindBuilder('find', collection.$name, filter ?? {}, { ...options });
}

export function findOne<C extends AnyCollection, const F = {}, const O = {}>(
	collection: C,
	filter?: FilterArgument<DocumentOf<C>, F>,
	options?: OptionsArgument<DocumentOf<C>, O>,
): FindBuilder<'findOne', DocumentOf<C>, FindResult<DocumentOf<C>, O>> {
	return new FindBuilder('findOne', collection.$name, filter ?? {}, { ...options });
}

// ---------------------------------------------------------------------------------------------
// updateOne and updateMany

export interface UpdateCommand<M extends 'updateOne' | 'updateMany' = 'updateOne' | 'updateMany'> extends Command<M, UpdateResult, UpdateMql> {}

/** The builder object of an update. The parts are native MQL and are not checked here. */
export function updateCommand<M extends 'updateOne' | 'updateMany'>(method: M, collection: string, filter: object, update: object, options: object = {}): UpdateCommand<M> {
	return { method, toMql: () => ({ collection, filter, update, options: { ...options } }) };
}

export function updateOne<C extends WritableCollection, const F, const U, const O = {}>(
	collection: C,
	filter: FilterArgument<DocumentOf<C>, F>,
	update: UpdateArgument<DocumentOf<C>, InsertOf<C>, F, U, O>,
	options?: UpdateOptionsArgument<DocumentOf<C>, U, O>,
): UpdateCommand<'updateOne'> {
	return updateCommand('updateOne', collection.$name, filter, update, options);
}

export function updateMany<C extends WritableCollection, const F, const U, const O = {}>(
	collection: C,
	filter: FilterArgument<DocumentOf<C>, F>,
	update: UpdateArgument<DocumentOf<C>, InsertOf<C>, F, U, O>,
	options?: UpdateOptionsArgument<DocumentOf<C>, U, O>,
): UpdateCommand<'updateMany'> {
	return updateCommand('updateMany', collection.$name, filter, update, options);
}

// ---------------------------------------------------------------------------------------------
// aggregate

// The state of the chain is the document with the BSON type of each number, as between the stages
// of the array form. A stage body is checked on `Plain<D>`, and the result is `Plain<D>`.
// `infer` reads the body out of the stage type. An indexed access on `StageFor` stays deferred.
export type StageBody<D, Name extends string, X> = StageFor<BlogSchema, Plain<D>, {}, Record<Name, X>> extends Record<Name, infer Body> ? Body : never;
export type AfterStage<D, X> = ApplyStage<BlogSchema, D, {}, X>;
// `X extends never ? X : ...` makes TypeScript infer `X` from the argument as written. `NoInfer`
// stops a second inference through the checked type.
type BodyArgument<D, Name extends string, X> = X extends never ? X : NoInfer<StageBody<D, Name, X>>;

export class AggregateBuilder<in out D> implements Command<'aggregate', Plain<D>[], AggregateMql> {
	declare readonly output?: Plain<D>[];
	readonly method = 'aggregate';
	readonly collection: string;
	readonly pipeline: readonly object[];

	constructor(collection: string, pipeline: readonly object[] = []) {
		this.collection = collection;
		this.pipeline = pipeline;
	}

	/** Any stage object of the typed pipeline, checked like an element of the array form. `raw<T>()` passes a stage that the types do not know. */
	addStage<const X>(stage: X extends never ? X : NoInfer<StageFor<BlogSchema, Plain<D>, {}, X>>): AggregateBuilder<AfterStage<D, X>> {
		return new AggregateBuilder(this.collection, [...this.pipeline, stage as object]);
	}
	private stage(name: string, body: unknown): never {
		return new AggregateBuilder(this.collection, [...this.pipeline, { [name]: body }]) as never;
	}
	match<const X>(filter: BodyArgument<D, '$match', X>): AggregateBuilder<AfterStage<D, { $match: X }>> {
		return this.stage('$match', filter);
	}
	project<const X>(projection: BodyArgument<D, '$project', X>): AggregateBuilder<AfterStage<D, { $project: X }>> {
		return this.stage('$project', projection);
	}
	/** Changes fields that exist. A key must be an existing field or path. Use `addFields` to add a field. */
	set<const X>(fields: BodyArgument<D, '$set', X>): AggregateBuilder<AfterStage<D, { $set: X }>> {
		return this.stage('$set', fields);
	}
	/** Adds fields and changes fields that exist. A key can add a top-level field, a field below an embedded document, a field in each element of an array of documents, or a new embedded document. */
	addFields<const X>(fields: BodyArgument<D, '$addFields', X>): AggregateBuilder<AfterStage<D, { $addFields: X }>> {
		return this.stage('$addFields', fields);
	}
	lookup<const X>(lookup: BodyArgument<D, '$lookup', X>): AggregateBuilder<AfterStage<D, { $lookup: X }>> {
		return this.stage('$lookup', lookup);
	}
	unwind<const X>(path: BodyArgument<D, '$unwind', X>): AggregateBuilder<AfterStage<D, { $unwind: X }>> {
		return this.stage('$unwind', path);
	}
	group<const X>(group: BodyArgument<D, '$group', X>): AggregateBuilder<AfterStage<D, { $group: X }>> {
		return this.stage('$group', group);
	}
	sort(sort: StageBody<D, '$sort', {}>): AggregateBuilder<D> {
		return this.stage('$sort', sort);
	}
	limit(limit: number): AggregateBuilder<D> {
		return this.stage('$limit', limit);
	}
	skip(skip: number): AggregateBuilder<D> {
		return this.stage('$skip', skip);
	}
	toMql(): AggregateMql {
		return { collection: this.collection, pipeline: [...this.pipeline] };
	}
}

export function aggregate<C extends { readonly $name: keyof BlogSchema & string }>(collection: C): AggregateBuilder<BlogSchema[C['$name']]> {
	return new AggregateBuilder(collection.$name);
}
