// Operator functions over field references: `gte(postFields.views, 100)` returns the native
// object `{ views: { $gte: 100 } }`. `and()`, `or()` and `nor()` join conditions. An update is a
// builder with one method for each update operator.
import {
	aggregate,
	and,
	asc,
	condition,
	desc,
	elemMatch,
	eq,
	exclude,
	filtered,
	find,
	gt,
	gte,
	inArray,
	include,
	lt,
	or,
	updateOne,
} from './lib/functions.ts';
import type { ResultOf } from './lib/chain.ts';
import { raw } from './lib/pipeline.ts';
import { custom } from './lib/schema-core.ts';
import { type Post, postFields, posts, userFields, users } from './schema.ts';

export const filterOrRangeIn = find(
	posts,
	and(
		inArray(postFields.status, ['published', 'archived']),
		or(and(gte(postFields.views, 100), lt(postFields.views, 1000)), gt(postFields.rating, 4.5)),
	),
);
export type FilterOrRangeInResult = ResultOf<typeof filterOrRangeIn>;

export const dotPath = find(posts, eq(postFields.seo.title, 'Hello'));
export type DotPathResult = ResultOf<typeof dotPath>;

export const elemMatchQuery = find(
	posts,
	elemMatch(postFields.comments, (comment) => and(eq(comment.authorId, 2), gte(comment.likes, 10))),
);
export type ElemMatchQueryResult = ResultOf<typeof elemMatchQuery>;

export const findPage = find(posts, eq(postFields.status, 'published'))
	.project(exclude(postFields._id), include(postFields.title, postFields.seo.title))
	.sort(desc(postFields.createdAt))
	.limit(10);
export type FindPageResult = ResultOf<typeof findPage>;

export const updateOperators = updateOne(posts, eq(postFields._id, 1))
	.set(postFields.title, 'New title')
	.set(postFields.seo.title, 'New title')
	.inc(postFields.views, 1)
	.push(postFields.tags, { $each: ['a', 'b'], $slice: -5 });
export type UpdateOperatorsResult = ResultOf<typeof updateOperators>;

export const updateArrayFilters = updateOne(posts, eq(postFields._id, 1)).inc(
	filtered(postFields.comments, 'popular', (comment) => gte(comment.likes, 10)).likes,
	1,
);
export type UpdateArrayFiltersResult = ResultOf<typeof updateArrayFilters>;

export const pipeline = aggregate(posts)
	.match(eq(postFields.status, 'published'))
	.lookup({ from: users, localField: postFields.authorId, foreignField: userFields._id, as: 'author' })
	.unwind('$author')
	.group({ _id: '$author.name', posts: { $sum: 1 }, views: { $sum: '$views' } })
	.sort({ views: -1 });
export type PipelineResult = ResultOf<typeof pipeline>;

export const postPage = aggregate(posts)
	.match(eq(postFields.tags, 'mongodb'))
	.sort(desc(postFields.createdAt))
	.limit(10)
	.lookup({ from: users, localField: postFields.authorId, foreignField: userFields._id, as: 'author' })
	.unwind('$author')
	.set({ comments: { $slice: [{ $sortArray: { input: '$comments', sortBy: { createdAt: -1 } } }, 3] } })
	.project({ title: 1, author: 1, comments: 1 });
export type PostPageResult = ResultOf<typeof postPage>;

export const unknownOperator = find(posts, condition(postFields.flags, custom({ $bitsAllSet: 6 })));
export type UnknownOperatorResult = ResultOf<typeof unknownOperator>;
export const unknownOption = find(posts, eq(postFields.status, 'draft'), { ...custom({ maxTimeMS: 500 }) });
export type UnknownOptionResult = ResultOf<typeof unknownOption>;
export const unknownStage = aggregate(posts)
	.match(eq(postFields.authorId, 1))
	.addStage(raw<Post>({ $sample: { size: 100 } }))
	.sort(asc(postFields._id));
export type UnknownStageResult = ResultOf<typeof unknownStage>;
export const unknownUpdateOperator = updateOne(posts, eq(postFields._id, 2))
	.inc(postFields.views, 1)
	.apply(custom({ $bit: { flags: { or: 4 } } }));
export type UnknownUpdateOperatorResult = ResultOf<typeof unknownUpdateOperator>;
