// The forms mixed in one query. Every helper returns a native MQL object, and every position that
// takes a helper result also takes the raw object. The namespace of each call shows which library
// it comes from. README.md lists the mixes that do not compile.
import * as c from './lib/chain.ts';
import * as f from './lib/functions.ts';
import * as m from './lib/methods.ts';
import * as mql from './lib/mql.ts';
import * as p from './lib/paths.ts';
import { raw } from './lib/pipeline.ts';
import { postFields, posts } from './schema.ts';

/** The native object of a helper result */
type Native<T> = T extends readonly unknown[]
	? { [I in keyof T]: Native<T[I]> }
	: T extends object
		? { [K in keyof T as K extends string ? K : never]: Native<T[K]> }
		: T;

// A raw object inside a helper call, and a helper result inside a raw object.
export const rawInsideOr = f.find(posts, f.or({ views: { $gte: 100, $lt: 1000 } }, f.gt(postFields.rating, 4.5)));
export type RawInsideOrResult = c.ResultOf<typeof rawInsideOr>;
export const helperInsideRawOr = f.find(posts, {
	$or: [f.eq(postFields.status, 'draft'), { rating: { $gt: 4.5 } }],
});
export type HelperInsideRawOrResult = c.ResultOf<typeof helperInsideRawOr>;
export const checkedRawInsideOr = f.find(
	posts,
	f.or(f.filter(posts, { views: { $gte: 100, $lt: 1000 } }), f.gt(postFields.rating, 4.5)),
);
export type CheckedRawInsideOrResult = c.ResultOf<typeof checkedRawInsideOr>;
export const rawInsideMethodsOr = m.find(
	posts,
	m.or({ views: { $gte: 100, $lt: 1000 } }, m.postFields.rating.$gt(4.5)),
);
export type RawInsideMethodsOrResult = c.ResultOf<typeof rawInsideMethodsOr>;
export const methodsInsideRawOr = m.find(posts, {
	$or: [m.postFields.status.$eq('draft'), { rating: { $gt: 4.5 } }],
});
export type MethodsInsideRawOrResult = c.ResultOf<typeof methodsInsideRawOr>;
export const checkedRawInsideMethodsOr = m.find(
	posts,
	m.or(m.filter(posts, { views: { $gte: 100, $lt: 1000 } }), m.postFields.rating.$gt(4.5)),
);
export type CheckedRawInsideMethodsOrResult = c.ResultOf<typeof checkedRawInsideMethodsOr>;

// A helper result in the typed MQL calls: the filter of `find`, the filter and the update of `updateOne`, a stage body.
export const helperInMqlFind = mql.find(posts, f.gt(postFields.rating, 4.5), {
	projection: { _id: 0, title: 1 },
	sort: { createdAt: -1 },
	limit: 10,
});
export type HelperInMqlFindResult = c.ResultOf<typeof helperInMqlFind>;
export const methodsInMqlFind = mql.find(posts, m.postFields.rating.$gt(4.5), {
	projection: { _id: 0, title: 1 },
	sort: { createdAt: -1 },
	limit: 10,
});
export type MethodsInMqlFindResult = mql.ResultOf<typeof methodsInMqlFind>;
export const helperInMqlUpdate = mql.updateOne(posts, f.eq(postFields._id, 1), {
	$inc: { views: 1 },
});
export type HelperInMqlUpdateResult = c.ResultOf<typeof helperInMqlUpdate>;
export const methodsInMqlUpdate = mql.updateOne(posts, m.postFields._id.$eq(1), m.postFields.views.$inc(1));
export type MethodsInMqlUpdateResult = c.ResultOf<typeof methodsInMqlUpdate>;
export const helperInMqlStage = mql.aggregate('posts', [
	{ $match: f.eq(postFields.status, 'published') },
	{ $group: { _id: '$authorId', views: { $sum: '$views' } } },
]);
export type HelperInMqlStageResult = c.ResultOf<typeof helperInMqlStage>;
export const methodsInMqlStage = mql.aggregate('posts', [
	{ $match: m.postFields.status.$eq('published') },
	{ $group: { _id: '$authorId', views: { $sum: '$views' } } },
]);
export type MethodsInMqlStageResult = mql.ResultOf<typeof methodsInMqlStage>;

// A helper filter with the chain methods and raw objects.
export const helperInChainFind = c
	.find(posts, f.gt(postFields.rating, 4.5))
	.project({ _id: 0, title: 1 })
	.sort({ createdAt: -1 });
export type HelperInChainFindResult = c.ResultOf<typeof helperInChainFind>;
export const methodsInChainFind = c
	.find(posts, m.postFields.rating.$gt(4.5))
	.project({ _id: 0, title: 1 })
	.sort({ createdAt: -1 });
export type MethodsInChainFindResult = c.ResultOf<typeof methodsInChainFind>;
export const helperInChainMatch = c
	.aggregate(posts)
	.match(f.eq(postFields.status, 'published'))
	.group({ _id: '$authorId', views: { $sum: '$views' } });
export type HelperInChainMatchResult = c.ResultOf<typeof helperInChainMatch>;
export const methodsInChainMatch = c
	.aggregate(posts)
	.match(m.postFields.status.$eq('published'))
	.group({ _id: '$authorId', views: { $sum: '$views' } });
export type MethodsInChainMatchResult = c.ResultOf<typeof methodsInChainMatch>;

// Functions and `$` methods in one condition: `functions.and()` with the references of the methods library, in `methods.find()`.
export const functionsAndMethods = m.find(
	posts,
	f.and(m.postFields.status.$in(['published', 'archived']), f.gt(m.postFields.rating, 4.5)),
);
export type FunctionsAndMethodsResult = c.ResultOf<typeof functionsAndMethods>;
export const functionsResultInMethodsFind = m.find(posts, f.gt(postFields.rating, 4.5));
export type FunctionsResultInMethodsFindResult = c.ResultOf<typeof functionsResultInMethodsFind>;
export const methodsResultInFunctionsFind = f.find(posts, m.postFields.rating.$gt(4.5));
export type MethodsResultInFunctionsFindResult = c.ResultOf<typeof methodsResultInFunctionsFind>;

// An update from helper parts and raw update documents.
export const combineWithRaw = m.updateOne(
	posts,
	m.postFields._id.$eq(1),
	m.combine(m.postFields.views.$inc(1), { $set: { title: 'x' } }),
);
export type CombineWithRawResult = c.ResultOf<typeof combineWithRaw>;
export const combineInMqlUpdate = mql.updateOne(
	posts,
	{ _id: 1 },
	m.combine(m.postFields.views.$inc(1), { $set: { title: 'x' } }),
);
export type CombineInMqlUpdateResult = c.ResultOf<typeof combineInMqlUpdate>;
export const builderWithRaw = f
	.updateOne(posts, f.eq(postFields._id, 1))
	.inc(postFields.views, 1)
	.apply({ $set: { title: 'x' } });
export type BuilderWithRawResult = c.ResultOf<typeof builderWithRaw>;
export const builderWithMethodsPart = f
	.updateOne(posts, f.eq(postFields._id, 1))
	.set(postFields.title, 'x')
	.apply(m.postFields.views.$inc(1));
export type BuilderWithMethodsPartResult = c.ResultOf<typeof builderWithMethodsPart>;

// The path form with raw objects and with helper results.
export const rawThenPath = p.find(posts).where({ status: 'published' }).where('views').gte(100);
export type RawThenPathResult = c.ResultOf<typeof rawThenPath>;
export const rawBranchInOr = p
	.find(posts)
	.where('views')
	.gte(100)
	.or({ rating: { $gt: 4.5 } }, (query) => query.where('status').equals('draft'));
export type RawBranchInOrResult = c.ResultOf<typeof rawBranchInOr>;
export const helperInWhere = p.find(posts).where(f.gt(postFields.rating, 4.5)).where('views').gte(100);
export type HelperInWhereResult = c.ResultOf<typeof helperInWhere>;
export const methodsInWhere = p.find(posts).where(m.postFields.rating.$gt(4.5)).where('views').gte(100);
export type MethodsInWhereResult = c.ResultOf<typeof methodsInWhere>;
export const helperBranchInOr = p
	.find(posts)
	.or(f.gt(postFields.rating, 4.5), (query) => query.where('status').equals('draft'));
export type HelperBranchInOrResult = c.ResultOf<typeof helperBranchInOr>;
export const helperAsFirstFilter = p.find(posts, f.gt(postFields.rating, 4.5)).where('views').gte(100);
export type HelperAsFirstFilterResult = c.ResultOf<typeof helperAsFirstFilter>;

// A helper result is the native object: hover `Range` and `RangeFromFunctions`. The raw object below is the same filter.
const range = m.postFields.views.$gte(100).$lt(1000);
export type Range = Native<m.NativeOf<typeof range>>;
const rangeFromFunctions = f.and(f.gte(postFields.views, 100), f.lt(postFields.views, 1000));
export type RangeFromFunctions = Native<typeof rangeFromFunctions>;
export const rangeWithHelper = m.find(posts, range);
export type RangeWithHelperResult = c.ResultOf<typeof rangeWithHelper>;
export const rangeWrittenByHand = m.find(posts, {
	views: { $gte: 100, $lt: 1000 },
});
export type RangeWrittenByHandResult = c.ResultOf<typeof rangeWrittenByHand>;
const increment = m.postFields.views.$inc(1);
export type Increment = Native<m.NativeOf<typeof increment>>;

// A pipeline that starts with helpers and continues with raw stage bodies and a raw stage.
export const helpersThenRaw = f
	.aggregate(posts)
	.match(f.eq(postFields.status, 'published'))
	.sort(f.desc(postFields.createdAt))
	.group({ _id: '$authorId', views: { $sum: '$views' } })
	// The pipeline types do not know $setWindowFields, so this stage states its result type.
	.addStage(
		raw<{ _id: number; views: number; rank: number }>({
			$setWindowFields: {
				sortBy: { views: -1 },
				output: { rank: { $rank: {} } },
			},
		}),
	)
	.sort({ rank: 1 });
export type HelpersThenRawResult = c.ResultOf<typeof helpersThenRaw>;
