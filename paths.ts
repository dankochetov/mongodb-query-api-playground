// Path strings with operator methods on the query, as in the chain of Mongoose:
// `find(posts).where('views').gte(100)`. `where(path)` checks the path, and the methods after it
// are the operators that fit the type at that path. The native object exists only in `toMql()`.
import type { ResultOf } from './lib/chain.ts';
import { aggregate, find, updateOne } from './lib/paths.ts';
import { raw } from './lib/pipeline.ts';
import { custom } from './lib/schema-core.ts';
import { type Post, posts } from './schema.ts';

export const filterOrRangeIn = find(posts)
	.where('status')
	.in(['published', 'archived'])
	.or(
		(query) => query.where('views').gte(100).lt(1000),
		(query) => query.where('rating').gt(4.5),
	);
export type FilterOrRangeInResult = ResultOf<typeof filterOrRangeIn>;

export const dotPath = find(posts).where('seo.title').equals('Hello');
export type DotPathResult = ResultOf<typeof dotPath>;

export const elemMatch = find(posts)
	.where('comments')
	.elemMatch((comment) => comment.where('authorId').equals(2).where('likes').gte(10));
export type ElemMatchResult = ResultOf<typeof elemMatch>;

export const findPage = find(posts)
	.where('status')
	.equals('published')
	.project({ _id: 0, title: 1, 'seo.title': 1 })
	.sort({ createdAt: -1 })
	.limit(10);
export type FindPageResult = ResultOf<typeof findPage>;

export const updateOperators = updateOne(posts)
	.where('_id')
	.equals(1)
	.set('title', 'New title')
	.set('seo.title', 'New title')
	.inc('views', 1)
	.push('tags', { $each: ['a', 'b'], $slice: -5 });
export type UpdateOperatorsResult = ResultOf<typeof updateOperators>;

export const updateArrayFilters = updateOne(posts)
	.where('_id')
	.equals(1)
	.inc('comments.$[popular].likes', 1)
	.arrayFilter('popular', (comment) => comment.where('likes').gte(10));
export type UpdateArrayFiltersResult = ResultOf<typeof updateArrayFilters>;

export const pipeline = aggregate(posts)
	.match((query) => query.where('status').equals('published'))
	.lookup({ from: 'users', localField: 'authorId', foreignField: '_id', as: 'author' })
	.unwind('$author')
	.group({ _id: '$author.name', posts: { $sum: 1 }, views: { $sum: '$views' } })
	.sort({ views: -1 });
export type PipelineResult = ResultOf<typeof pipeline>;

export const postPage = aggregate(posts)
	.match((query) => query.where('tags').equals('mongodb'))
	.sort({ createdAt: -1 })
	.limit(10)
	.lookup({ from: 'users', localField: 'authorId', foreignField: '_id', as: 'author' })
	.unwind('$author')
	.set({ comments: { $slice: [{ $sortArray: { input: '$comments', sortBy: { createdAt: -1 } } }, 3] } })
	.project({ title: 1, author: 1, comments: 1 });
export type PostPageResult = ResultOf<typeof postPage>;

export const unknownOperator = find(posts).where({ flags: custom({ $bitsAllSet: 6 }) });
export type UnknownOperatorResult = ResultOf<typeof unknownOperator>;
export const unknownOption = find(posts, {}, { ...custom({ maxTimeMS: 500 }) })
	.where('status')
	.equals('draft');
export type UnknownOptionResult = ResultOf<typeof unknownOption>;
export const unknownStage = aggregate(posts)
	.match((query) => query.where('authorId').equals(1))
	.addStage(raw<Post>({ $sample: { size: 100 } }))
	.sort({ _id: 1 });
export type UnknownStageResult = ResultOf<typeof unknownStage>;
export const unknownUpdateOperator = updateOne(posts)
	.where('_id')
	.equals(2)
	.inc('views', 1)
	.mergeUpdate({ ...custom({ $bit: { flags: { or: 4 } } }) });
export type UnknownUpdateOperatorResult = ResultOf<typeof unknownUpdateOperator>;
