// `$` methods on field references: `postFields.views.$gte(100).$lt(1000)` returns the native
// object `{ views: { $gte: 100, $lt: 1000 } }`. The method names are the MongoDB operator names,
// and only the operators that fit the field exist. `combine()` joins update parts.
import type { ResultOf } from './lib/chain.ts';
import {
	aggregate,
	and,
	asc,
	combine,
	desc,
	exclude,
	find,
	include,
	or,
	postFields,
	updateOne,
	userFields,
} from './lib/methods.ts';
import { raw } from './lib/pipeline.ts';
import { custom } from './lib/schema-core.ts';
import { type Post, posts, users } from './schema.ts';

export const filterOrRangeIn = find(
	posts,
	and(
		postFields.status.$in(['published', 'archived']),
		or(postFields.views.$gte(100).$lt(1000), postFields.rating.$gt(4.5)),
	),
);
export type FilterOrRangeInResult = ResultOf<typeof filterOrRangeIn>;

export const dotPath = find(posts, postFields.seo.title.$eq('Hello'));
export type DotPathResult = ResultOf<typeof dotPath>;

export const elemMatch = find(
	posts,
	postFields.comments.$elemMatch((comment) => and(comment.authorId.$eq(2), comment.likes.$gte(10))),
);
export type ElemMatchResult = ResultOf<typeof elemMatch>;

export const findPage = find(posts, postFields.status.$eq('published'))
	.project(exclude(postFields._id), include(postFields.title, postFields.seo.title))
	.sort(desc(postFields.createdAt))
	.limit(10);
export type FindPageResult = ResultOf<typeof findPage>;

export const updateOperators = updateOne(
	posts,
	postFields._id.$eq(1),
	combine(
		postFields.title.$set('New title'),
		postFields.seo.title.$set('New title'),
		postFields.views.$inc(1),
		postFields.tags.$push({ $each: ['a', 'b'], $slice: -5 }),
	),
);
export type UpdateOperatorsResult = ResultOf<typeof updateOperators>;

export const updateArrayFilters = updateOne(
	posts,
	postFields._id.$eq(1),
	postFields.comments.$filtered('popular', (comment) => comment.likes.$gte(10)).likes.$inc(1),
);
export type UpdateArrayFiltersResult = ResultOf<typeof updateArrayFilters>;

export const pipeline = aggregate(posts)
	.match(postFields.status.$eq('published'))
	.lookup({ from: users, localField: postFields.authorId, foreignField: userFields._id, as: 'author' })
	.unwind('$author')
	.group({ _id: '$author.name', posts: { $sum: 1 }, views: { $sum: '$views' } })
	.sort({ views: -1 });
export type PipelineResult = ResultOf<typeof pipeline>;

export const postPage = aggregate(posts)
	.match(postFields.tags.$eq('mongodb'))
	.sort(desc(postFields.createdAt))
	.limit(10)
	.lookup({ from: users, localField: postFields.authorId, foreignField: userFields._id, as: 'author' })
	.unwind('$author')
	.set({ comments: { $slice: [{ $sortArray: { input: '$comments', sortBy: { createdAt: -1 } } }, 3] } })
	.project({ title: 1, author: 1, comments: 1 });
export type PostPageResult = ResultOf<typeof postPage>;

export const unknownOperator = find(posts, postFields.flags.$is(custom({ $bitsAllSet: 6 })));
export type UnknownOperatorResult = ResultOf<typeof unknownOperator>;
export const unknownOption = find(posts, postFields.status.$eq('draft'), { ...custom({ maxTimeMS: 500 }) });
export type UnknownOptionResult = ResultOf<typeof unknownOption>;
export const unknownStage = aggregate(posts)
	.match(postFields.authorId.$eq(1))
	.addStage(raw<Post>({ $sample: { size: 100 } }))
	.sort(asc(postFields._id));
export type UnknownStageResult = ResultOf<typeof unknownStage>;
export const unknownUpdateOperator = updateOne(
	posts,
	postFields._id.$eq(2),
	combine(postFields.views.$inc(1), custom({ $bit: { flags: { or: 4 } } })),
);
export type UnknownUpdateOperatorResult = ResultOf<typeof unknownUpdateOperator>;
