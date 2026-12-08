// Typed MQL: the queries are plain MongoDB objects with strict types. The options of a find are
// the third argument, and a pipeline is an array of stages. What the types do not know goes
// through `custom()` and `raw<T>()`.
import { aggregate, find, type ResultOf, updateOne } from './lib/mql.ts';
import { raw } from './lib/pipeline.ts';
import { custom } from './lib/schema-core.ts';
import { type Post, posts } from './schema.ts';

export const filterOrRangeIn = find(posts, {
	status: { $in: ['published', 'archived'] },
	$or: [{ views: { $gte: 100, $lt: 1000 } }, { rating: { $gt: 4.5 } }],
});
export type FilterOrRangeInResult = ResultOf<typeof filterOrRangeIn>;

export const dotPath = find(posts, { 'seo.title': 'Hello' });
export type DotPathResult = ResultOf<typeof dotPath>;

export const elemMatch = find(posts, { comments: { $elemMatch: { authorId: 2, likes: { $gte: 10 } } } });
export type ElemMatchResult = ResultOf<typeof elemMatch>;

export const findPage = find(
	posts,
	{ status: 'published' },
	{ projection: { _id: 0, title: 1, 'seo.title': 1 }, sort: { createdAt: -1 }, limit: 10 },
);
export type FindPageResult = ResultOf<typeof findPage>;

export const updateOperators = updateOne(
	posts,
	{ _id: 1 },
	{
		$set: { title: 'New title', 'seo.title': 'New title' },
		$inc: { views: 1 },
		$push: { tags: { $each: ['a', 'b'], $slice: -5 } },
	},
);
export type UpdateOperatorsResult = ResultOf<typeof updateOperators>;

export const updateArrayFilters = updateOne(
	posts,
	{ _id: 1 },
	{ $inc: { 'comments.$[popular].likes': 1 } },
	{ arrayFilters: [{ 'popular.likes': { $gte: 10 } }] },
);
export type UpdateArrayFiltersResult = ResultOf<typeof updateArrayFilters>;

export const pipeline = aggregate('posts', [
	{ $match: { status: 'published' } },
	{ $lookup: { from: 'users', localField: 'authorId', foreignField: '_id', as: 'author' } },
	{ $unwind: '$author' },
	{ $group: { _id: '$author.name', posts: { $sum: 1 }, views: { $sum: '$views' } } },
	{ $sort: { views: -1 } },
]);
export type PipelineResult = ResultOf<typeof pipeline>;

// The ten newest posts with the tag 'mongodb', with the author and the three newest comments.
export const postPage = aggregate('posts', [
	{ $match: { tags: 'mongodb' } },
	{ $sort: { createdAt: -1 } },
	{ $limit: 10 },
	{ $lookup: { from: 'users', localField: 'authorId', foreignField: '_id', as: 'author' } },
	{ $unwind: '$author' },
	{ $set: { comments: { $slice: [{ $sortArray: { input: '$comments', sortBy: { createdAt: -1 } } }, 3] } } },
	{ $project: { title: 1, author: 1, comments: 1 } },
]);
export type PostPageResult = ResultOf<typeof postPage>;

// What the types do not know goes through `custom()` and `raw<T>()`.
export const unknownOperator = find(posts, { flags: custom({ $bitsAllSet: 6 }) });
export type UnknownOperatorResult = ResultOf<typeof unknownOperator>;
export const unknownOption = find(posts, { status: 'draft' }, { ...custom({ maxTimeMS: 500 }) });
export type UnknownOptionResult = ResultOf<typeof unknownOption>;
export const unknownStage = aggregate('posts', [
	{ $match: { authorId: 1 } },
	raw<Post>({ $sample: { size: 100 } }),
	{ $sort: { _id: 1 } },
]);
export type UnknownStageResult = ResultOf<typeof unknownStage>;
export const unknownUpdateOperator = updateOne(
	posts,
	{ _id: 2 },
	{ $inc: { views: 1 }, ...custom({ $bit: { flags: { or: 4 } } }) },
);
export type UnknownUpdateOperatorResult = ResultOf<typeof unknownUpdateOperator>;
