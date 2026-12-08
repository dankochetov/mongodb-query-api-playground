# MongoDB query API playground

This repository holds the same MongoDB queries in four API forms, and a file that mixes the forms. Open it in an editor, change a query, and read the completion lists, the type errors and the hover types. The files are not meant to be run: they only exist for the type checker.

| Command                | What it does                                                                                |
| ---------------------- | ------------------------------------------------------------------------------------------- |
| `npm install`          | Installs TypeScript 5.9.3, TypeScript 7.0.2 (`ts7`), the `mongodb` types and the Node types |
| `npm run check`        | Type-checks every file with both compilers                                                  |
| `npm run format`       | Formats the files with oxfmt. `lib/` is left out                                            |
| `npm run format:check` | Reports the files that are not formatted                                                    |

## Files

| File           | Form                                                                                        | Example                                                                                                                  |
| -------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `mql.ts`       | Typed MQL: plain MongoDB objects, an options argument, a pipeline as an array               | `find(posts, { 'seo.title': 'Hello' })`                                                                                  |
| `functions.ts` | Operator functions over field references                                                    | `and(gte(postFields.views, 100), lt(postFields.views, 1000))`                                                            |
| `methods.ts`   | `$` methods on field references                                                             | `postFields.views.$gte(100).$lt(1000)`                                                                                   |
| `paths.ts`     | Path strings with operator methods on the query                                             | `find(posts).where('views').gte(100).lt(1000)`                                                                           |
| `mixed.ts`     | The forms mixed in one query                                                                | `methods.find(posts, functions.and(methods.postFields.status.$in([...]), functions.gt(methods.postFields.rating, 4.5)))` |
| `schema.ts`    | The collections `users` and `posts`, and the field references `userFields` and `postFields` |                                                                                                                          |
| `lib/`         | The helper code and the types. You do not need to edit it                                   |                                                                                                                          |

Each form file has the same eight queries and four examples of what the types do not know (`custom()` and `raw<T>()`). Every query has an exported type alias under it, for example `FindPageResult`. Hover over the alias to see the result type of the query.

## Things to try

1. In `mql.ts`, change `'seo.title'` to `'seo.titel'`. The error is on the key: `'seo.titel'` does not exist.
2. In `mql.ts`, in `filterOrRangeIn`, change `$gte: 100` to `$gte: '100'`. The error is "Type 'string' is not assignable to type 'number'".
3. In `methods.ts`, in `filterOrRangeIn`, change `postFields.views.$gte(100).$lt(1000)` to `postFields.views.$regex('1')`. The error is "Property '$regex' does not exist", because `views` is a number. In `paths.ts`, `query.where('views').regex('1')` gives "Property 'regex' does not exist".
4. In `functions.ts`, in `updateArrayFilters`, change `eq(postFields._id, 1)` to `eq(userFields._id, 1)`. Both collections have `_id`, so only the collection check catches it. The last line of the error has the sentence 'this part uses the fields of another scope'. In `methods.ts`, `userFields._id.$eq(1)` in the same query gives 'this helper result uses the fields of another scope'.
5. In `methods.ts`, type `postFields.views.` and read the completion list. It has `$gt`, `$gte`, `$in`, `$inc`, `$set` and the other operators for a number, and no `$regex`. `postFields.title.` has `$regex` and no `$inc`. In `functions.ts`, `postFields.` lists only the fields: the operator functions come from the import list.
6. In `paths.ts`, type `find(posts).where('seo.` and read the completion list: `seo.title` is next to the top-level fields. After `.where('views').`, the list mixes `gt` and `lt` with `sort`, `limit` and `toMql`.
7. In `schema.ts`, add `summary: string().optional(),` to `posts`. Then use it: `postFields.summary.$regex('^Intro')` in `methods.ts`, `.where('summary').regex('^Intro')` in `paths.ts`, `{ summary: { $regex: '^Intro' } }` in `mql.ts`. All three compile with no other change.
8. In `mql.ts`, in `unknownOperator`, remove `custom()`: `{ flags: { $bitsAllSet: 6 } }`. The error is "'$bitsAllSet' does not exist in type 'Operators<...>'". With `custom()` the operator passes through.
9. Use `$inc` on a string field. In `functions.ts`, `.inc(postFields.title, 1)` gives 'title is not a target of \$inc'. In `methods.ts`, `postFields.title.$inc(1)` gives "Property '$inc' does not exist". In `paths.ts`, `.inc('slug', 1)` gives an error on `'slug'` that lists the paths that `$inc` takes.
10. In `mixed.ts`, in `rawInsideOr`, change `views` to `veiws`. It compiles: a raw object inside a helper call is not checked. Make the same change in `checkedRawInsideOr`, where the raw object is wrapped in `filter(posts, ...)`. Now the error is on `veiws`.
11. In `mql.ts`, change the projection of `findPage` to `{ _id: 0, title: 1, views: 1 }`. Hover `FindPageResult`: it is now `{ title: string; views: number }[]`.
12. In `paths.ts`, delete the line `.arrayFilter('popular', ...)` of `updateArrayFilters`. There is no error on the query. Hover `UpdateArrayFiltersResult`: it is `{ 'arrayFilters has no entry for these identifiers': "popular" }`.
13. In `mql.ts`, in `postPage`, change `sortBy: { createdAt: -1 }` to `sortBy: { createdAtt: -1 }`. The error is on `createdAtt`: "'createdAtt' does not exist in type 'SortSpec<...>'. Did you mean to write 'createdAt'?". Delete the key and read the completion list inside `sortBy: { }`: it has the fields of a comment, `_id`, `authorId`, `createdAt`, `likes` and `text`. The list inside `input: ''` has the top-level fields whose value is an array, `$tags` and `$comments`, and the fields that hold a document, `$author` and `$seo`, as steps toward a path below.
14. In `mql.ts`, in `pipeline`, add the stage `{ $match: { 'author.' } }` after `{ $unwind: '$author' }` and read the completion list. It has `author._id`, `author.email`, `author.name` and `author.role` next to the top-level fields and the root operators. Then, in the `$group`, change `'$author.name'` to `'$author.'`. The list has `$author._id`, `$author.email`, `$author.name` and `$author.role` next to the top-level fields. The unfinished path `'$author.'` is an error until you choose one of them.
15. In `mql.ts`, in `postPage`, add the stage `{ $set: { postCount: 1 } }` after `{ $unwind: '$author' }`. `$set` only changes fields that exist, so the error is on the key `postCount`: "Type 'number' is not assignable to type '"'postCount' is not a field of the document. Use \$addFields to add a new field."'". Change the key to `'author.postCount'`. The error is the same, on that key. Then change `$set` to `$addFields`. It compiles, and hover `PostPageResult`: `author` has `postCount: number`. In `methods.ts`, `.set({ postCount: 1 })`, `.set({ 'author.postCount': 1 })` and `.addFields({ 'author.postCount': 1 })` after `.unwind('$author')` give the same errors and the same result.

## What mixes

All of these compile. The examples are in `mixed.ts`.

| Mix                                                                                     | Example                                                                                                                                                            |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A raw object inside `or()` of the functions and of the methods                          | `functions.or({ views: { $gte: 100, $lt: 1000 } }, functions.gt(postFields.rating, 4.5))`                                                                          |
| A helper result inside a raw `$or`                                                      | `{ $or: [functions.eq(postFields.status, 'draft'), { rating: { $gt: 4.5 } }] }`                                                                                    |
| A raw object that `filter()` checks, inside a helper call                               | `functions.or(functions.filter(posts, { views: { $gte: 100 } }), ...)`                                                                                             |
| A helper result of either library as the filter of typed MQL `find`, with raw options   | `mql.find(posts, methods.postFields.rating.$gt(4.5), { projection: ..., sort: ..., limit: 10 })`                                                                   |
| A helper result as the filter or the update of typed MQL `updateOne`                    | `mql.updateOne(posts, methods.postFields._id.$eq(1), methods.postFields.views.$inc(1))`                                                                            |
| A helper result as the `$match` body in the array form                                  | `mql.aggregate('posts', [{ $match: functions.eq(...) }, { $group: ... }])`                                                                                         |
| A helper filter with the chain methods                                                  | `chain.find(posts, functions.gt(...)).project({ ... })`, `chain.aggregate(posts).match(methods.postFields.status.$eq('published'))`                                |
| One helper result of the other library in `find`                                        | `methods.find(posts, functions.gt(postFields.rating, 4.5))`, `functions.find(posts, methods.postFields.rating.$gt(4.5))`                                           |
| Functions and `$` methods in one condition                                              | `methods.find(posts, functions.and(methods.postFields.status.$in([...]), functions.gt(methods.postFields.rating, 4.5)))`                                           |
| `combine()` with a raw update document                                                  | `methods.combine(methods.postFields.views.$inc(1), { $set: { title: 'x' } })`, also as the update of typed MQL `updateOne`                                         |
| `apply()` of the functions builder with a raw document or a methods update part         | `.apply({ $set: { title: 'x' } })`, `.apply(methods.postFields.views.$inc(1))`                                                                                     |
| The path form with a raw filter, a raw branch, or a helper result of either library     | `paths.find(posts).where({ status: 'published' }).where('views').gte(100)`, `.where(methods.postFields.rating.$gt(4.5))`, `.or(functions.gt(...), (query) => ...)` |
| A pipeline that starts with helpers and continues with raw stage bodies and a raw stage | `.match(functions.eq(...)).sort(functions.desc(...)).group({ ... }).addStage(raw<...>({ ... }))`                                                                   |

A helper result is the native object. Hover `Range` in `mixed.ts`: it is `{ views: { $gte: 100; $lt: 1000 } }`. `rangeWithHelper` and `rangeWrittenByHand` next to it are the same filter.

The collection check does not follow a helper result into the other library:

- `functions.find()` checks only the results of the functions, and `methods.find()` checks only the results of the methods. So `methods.find(posts, functions.eq(userFields._id, 1))` compiles.
- In the mixed condition above, a reference of `users` in the methods part is an error ('this helper result uses the fields of another scope'). A reference of `users` in the functions part compiles: `functions.eq(methods.userFields._id, 1)`.

## What does not mix

| Mix                                                                                            | Reason                                                                                                                                                                                                                                                              |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `functions.and()` with a methods result, in `functions.find()`, `chain.find()` or `mql.find()` | `functions.and()` copies the type-only tag of the methods result into its result type. The filter types read the tag as a field: "Types of property '[helperType]' are incompatible. Type 'undefined' is not assignable to type '{}'".                              |
| `methods.and()` with a functions result, in `methods.find()`                                   | The same with the tag of the functions: "Types of property '[scope]' are incompatible. Type 'undefined' is not assignable to type '"posts"'". This also happens when the functions result uses a methods reference: `functions.gt(methods.postFields.rating, 4.5)`. |

The one mixed condition that works uses `functions.and()`, the references `methods.postFields` for both parts, and `methods.find()`.

## Notes

- The field references are `postFields.views` and `userFields.role` here. A design that puts the references on the collection object would write `posts.views` and `users.role`.
- `lib/` holds the helper code and the types. `lib/README.md` says what each file is.
