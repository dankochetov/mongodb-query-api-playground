// The collections of the playground. `find` and the updates read `$inferDocument` and
// `$inferInsert`. The pipeline types read `BlogSchema`, which keeps the BSON type of each number.
import { refs } from './lib/refs.ts';
import { collection } from './lib/schema-core.ts';
import { array, date, double, int, object, string } from './lib/schema-mix.ts';
import type { SchemaOf } from './lib/pipeline-api.ts';

export const users = collection('users', {
	_id: int(),
	name: string(),
	email: string(),
	role: string({ enum: ['admin', 'author', 'reader'] }),
});

export const posts = collection('posts', {
	_id: int(),
	title: string(),
	slug: string(),
	status: string({ enum: ['draft', 'published', 'archived'] }),
	authorId: int(),
	tags: array(string()),
	views: int().default(0),
	rating: double(),
	flags: int(),
	createdAt: date(),
	publishedAt: date().nullable(),
	seo: object({ title: string().optional(), image: string().optional() }).optional(),
	comments: array(object({ _id: int(), authorId: int(), text: string(), likes: int().default(0), createdAt: date() })),
});

export const collections = { users, posts };
// An interface keeps error messages short: they name `BlogSchema`, not the collection types.
export interface BlogSchema extends SchemaOf<typeof collections> {}

export const userFields = refs(users);
export const postFields = refs(posts);

export type User = typeof users.$inferDocument;
export type Post = typeof posts.$inferDocument;
export type Comment = Post['comments'][number];
