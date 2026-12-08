// Field references built from the runtime shape of a collection. A reference is a plain object
// with its collection name and its dot path. Its value type exists only in the types.
import type { Node } from './schema-core.ts';
import type { Leaf } from './step-filter.ts';

declare const valueType: unique symbol;
export interface FieldReference<Collection extends string = string, Path extends string = string, T = unknown> {
	readonly $collection: Collection;
	readonly $path: Path;
	/** Types only: the value at the path, as a filter sees it. */
	readonly [valueType]?: [T];
}
export type ValueOf<R> = R extends FieldReference<string, string, infer T> ? T : never;
export type PathOf<R> = R extends FieldReference<string, infer P> ? P : never;

// An array is transparent, as in a filter: `comments.likes` is the `likes` of each element.
type Inner<T> = T extends readonly (infer E)[] ? Inner<E> : T;
// A parent that can be missing or `null` makes every path below it able to be missing.
type Missing<T> = Extract<T, null | undefined> extends never ? never : undefined;

/** The references of the fields of `D`. `Extra` holds the members that `decorate` adds to each reference. */
export type References<Collection extends string, D, Extra = {}, Prefix extends string = '', Absent = never> = {
	readonly [K in keyof D & string]-?: FieldReference<Collection, `${Prefix}${K}`, Inner<D[K]> | Absent> &
		Extra &
		(Inner<NonNullable<D[K]>> extends infer V ? (V extends Leaf ? unknown : References<Collection, V, Extra, `${Prefix}${K}.`, Absent | Missing<D[K]>>) : never);
};

interface AnyCollection {
	readonly $name: string;
	readonly $shape: Record<string, Node>;
	readonly $inferDocument: unknown;
}

function build(collection: string, shape: Record<string, Node>, decorate: (reference: FieldReference) => object, prefix: string): Record<string, object> {
	const entries = Object.entries(shape).map(([key, node]) => {
		let inner = node;
		while (inner.kind === 'array') inner = inner.element!;
		const reference: FieldReference = { $collection: collection, $path: `${prefix}${key}` };
		// A union or an `anyOf` node gets no child references. No query here needs a path into one.
		const children = inner.kind === 'object' ? build(collection, inner.shape!, decorate, `${prefix}${key}.`) : {};
		return [key, { ...reference, ...decorate(reference), ...children }];
	});
	return Object.fromEntries(entries);
}

/**
 * The references of every field of a collection. `decorate` gets each reference when the tree is
 * built and returns members to add to it, for example methods that read `this`.
 */
export function refs<C extends AnyCollection, Extra extends object = {}>(collection: C, decorate?: (reference: FieldReference) => Extra): References<C['$name'], C['$inferDocument'], Extra> {
	return build(collection.$name, collection.$shape, decorate ?? (() => ({})), '') as never;
}
