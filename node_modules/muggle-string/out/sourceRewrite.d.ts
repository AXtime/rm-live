import type { Piece, Source } from './types.js';
declare const sliceBrand: unique symbol;
/**
 * What a range of a rewrite carries beyond its offsets: its source, and the fields of the consumer that the view or the
 * slice that renders it gives, none by default.
 */
export type RewriteOrigin<S extends Source, Data = {}> = Data & {
    source: S;
};
/**
 * Code written into a rewrite: pieces, slices, which render their cut in place, and arrays of code. Only `cut` makes a
 * slice; any other object is a piece. Code is read when it is written: a range that `rewritePieceText` refuses throws
 * there, and an array is read then, so that a later change of it changes no render; a range is passed on as the object
 * it is.
 */
export type RewriteCode<S extends Source, Data = {}> = Piece<RewriteOrigin<S, Data>> | RewriteSlice<S, Data> | readonly RewriteCode<S, Data>[];
/** The fields of the kept pieces of the cut, and its placeholder. */
export type RewriteCutOptions<S extends Source, Data = {}> = Data & {
    /** The code that takes the place of the cut in the cut that contains it. */
    placeholder?: RewriteCode<S, Data>;
};
export interface RewriteWriter<S extends Source, Data = {}> {
    /**
     * `code` right before the text that starts at `offset`; it goes wherever that text goes. At the end of the text,
     * no text starts there: the code stays after all text.
     */
    insertBefore(offset: number, code: RewriteCode<S, Data>): void;
    /**
     * `code` right after the text that ends at `offset`; it goes wherever that text goes. At 0, no text ends there: the
     * code stays before all text.
     */
    insertAfter(offset: number, code: RewriteCode<S, Data>): void;
    /**
     * The text at `start`..`end` is not rendered; `code` takes the place of its first char. An empty range removes
     * nothing, and `code` goes in the place of the char at `start`, inside the inserts there, or at the end of the text.
     */
    replace(start: number, end: number, code: RewriteCode<S, Data>): void;
}
/** What `cut` returns; no other object is a slice. */
export interface RewriteSlice<S extends Source, Data = {}> {
    readonly [sliceBrand]: true;
    /** Passes the pieces of the slice to `sink`, in order: no string is empty, and kept text is a range without `text`. */
    render(sink: (piece: Piece<RewriteOrigin<S, Data>>) => void): void;
}
/**
 * Edits of one source text by ranked writers. Inserts attach to a side of a char, removals add up, and text moves
 * only by slices, which nest or are disjoint, so edits never conflict. The rewrite is itself the outermost writer.
 * A render renders the edits made before it; an edit while a render runs throws.
 */
export interface SourceRewrite<S extends Source, Data = {}> extends RewriteWriter<S, Data> {
    /** The source that the rewrite edits, which its kept pieces carry. */
    readonly source: S;
    /**
     * The writer of `rank`, a non-negative integer. A higher rank sits outside a lower one, and the rewrite outside
     * all.
     */
    writer(rank: number): RewriteWriter<S, Data>;
    /**
     * The slice of `start`..`end` (not empty): its text, with the edits of all writers in it, renders where the slice is
     * placed, kept text with the other fields of `options`, and `placeholder` takes its place where it is cut from. Cuts are made in any
     * order: a cut inside another moves with it, of two cuts of one range the later is inside, and a cut that crosses
     * another throws. Text that is not wanted is removed by `replace`; a slice is cut to be rendered, and `unrendered`
     * tells one that has not.
     *
     * A slice renders wherever and as often as it is placed and rendered. An edit or a cut that places a slice in code
     * that only its own render renders, as in its own range, throws.
     */
    cut(start: number, end: number, ...options: {} extends RewriteCutOptions<S, Data> ? [options?: RewriteCutOptions<S, Data>] : [options: RewriteCutOptions<S, Data>]): RewriteSlice<S, Data>;
    /**
     * Passes the pieces of the text at `start`..`end`, with the edits in it, to `sink`, kept text with the fields of
     * `data`: a view, which owns no text, so views can overlap and render again. The text of a slice renders where the
     * slice is placed, and its placeholder in the view of its start. The code before all text renders in a view from 0,
     * and the code after all text in a view to the end of the text.
     */
    render(start: number, end: number, sink: (piece: Piece<RewriteOrigin<S, Data>>) => void, ...data: {} extends Data ? [data?: Data] : [data: Data]): void;
    /**
     * The slices that no render has rendered since their cut, in cut order: those placed nowhere, or only in code that
     * no render reached, and not rendered by their own `render` either. A slice that has rendered is not one of them
     * after a later edit.
     */
    unrendered(): RewriteSlice<S, Data>[];
}
/**
 * A rewrite of the content of `source`; a render after the content changed throws. `Data` is the fields that its kept
 * pieces carry beyond their source and offsets, which the cuts and views give.
 */
export declare function createSourceRewrite<S extends Source, Data extends object = {}>(source: S): SourceRewrite<S, Data>;
/**
 * The generated text of `piece`: new text, the `text` of a range, or the content of its source that it keeps. A range
 * whose `start` and `end` are not integers with 0 <= `start` <= `end` <= the length of the content of its source
 * throws, with `text` or without. `renderWithSourceMap` and `renderWithDecodedSourceMap` take the same ranges, by the
 * same check, and the edits of a rewrite refuse the ranges that it refuses.
 */
export declare function rewritePieceText(piece: Piece<{
    source: Source;
}>): string;
export {};
