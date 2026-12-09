"use strict";
var _a;
Object.defineProperty(exports, "__esModule", { value: true });
exports.createSourceRewrite = createSourceRewrite;
exports.rewritePieceText = rewritePieceText;
const piece_js_1 = require("./piece.js");
// `Symbol.for`, as a cut of another copy of the package, such as its CommonJS build, is a slice too
const sliceBrand = Symbol.for('muggle-string.slice');
// where a slice is placed, which every copy of the package that places it records there; a slice of a copy that
// records nothing, as 1.0.4 and earlier, has none, and is still a slice
const placesKey = Symbol.for('muggle-string.slice.places');
/**
 * A rewrite of the content of `source`; a render after the content changed throws. `Data` is the fields that its kept
 * pieces carry beyond their source and offsets, which the cuts and views give.
 */
function createSourceRewrite(source) {
    const rewrite = new Rewrite(source);
    return {
        ...rewrite.core,
        source,
        writer: rank => rewrite.writer(rank),
        cut: (start, end, options) => rewrite.cut(start, end, options),
        render: (start, end, sink, data) => rewrite.render(start, end, data, sink),
        unrendered: () => rewrite.cuts.filter(cut => !cut.rendered),
    };
}
/**
 * The generated text of `piece`: new text, the `text` of a range, or the content of its source that it keeps. A range
 * whose `start` and `end` are not integers with 0 <= `start` <= `end` <= the length of the content of its source
 * throws, with `text` or without. `renderWithSourceMap` and `renderWithDecodedSourceMap` take the same ranges, by the
 * same check, and the edits of a rewrite refuse the ranges that it refuses.
 */
function rewritePieceText(piece) {
    if (typeof piece === 'string') {
        return piece;
    }
    const { start, end, text } = piece;
    const { content } = piece.source;
    if (!(0, piece_js_1.isRange)(start, end, content.length)) {
        throw new RangeError(`The range ${start}..${end} is out of 0..${content.length}.`);
    }
    return text === undefined ? content.slice(start, end) : text;
}
const coreRank = 0x7fffffff;
/**
 * The edits of one writer by column, in call order, which is the order of equal keys; its rank is the same for all.
 * An edit is anchored at a side of a char, as the key `at * 4 + side`, which sorts in render order; keys are below
 * 2 ** 31, as text is shorter than 2 ** 29. `insertAfter(0)` anchors before the char -1, so it renders before all
 * text, and `insertBefore(length)` after the char `length`, so it renders after all text.
 */
class Edits {
    constructor(rank, 
    /** The writer that adds the edits. */
    writer) {
        this.rank = rank;
        this.writer = writer;
        /** The keys of the edits, as many as `code`. */
        this.keys = new Int32Array(16);
        this.code = [];
        /** Whether the edits arrived in render order. */
        this.sorted = true;
    }
    add(at, side, code) {
        let keys = this.keys;
        const size = this.code.length;
        const key = at * 4 + side;
        if (size && key < keys[size - 1]) {
            this.sorted = false;
        }
        if (size === keys.length) {
            keys = new Int32Array(size * 2);
            keys.set(this.keys);
            this.keys = keys;
        }
        keys[size] = key;
        this.code.push(code);
    }
    /** Sorts the edits, which usually arrive in order. */
    sort() {
        if (this.sorted) {
            return;
        }
        const { keys, code } = this;
        const size = code.length;
        // no key is below -4, the key of the code before all text
        const sorted = sortOrder(keys, size, 1, 4);
        const sortedKeys = new Int32Array(size);
        const sortedCode = [];
        for (let index = 0; index < size; index++) {
            sortedKeys[index] = keys[sorted[index]];
            sortedCode.push(code[sorted[index]]);
        }
        this.keys = sortedKeys;
        this.code = sortedCode;
        this.sorted = true;
    }
}
class Rewrite {
    constructor(source) {
        this.source = source;
        /** The edits of each writer, by rank. */
        this.edits = new Map();
        /** Removed ranges as flat start, end pairs; sorted and merged when frozen. */
        this.removals = new Int32Array(16);
        this.removalsSize = 0;
        /** Whether the removals arrived in order of start. */
        this.removalsSorted = true;
        /** The cuts, in call order. */
        this.cuts = [];
        /** The outermost cuts, sorted and disjoint. */
        this.roots = [];
        /** Whether the edits are sorted and compiled for the edits so far. */
        this.frozen = false;
        /** How many renders of the rewrite or its slices are running. */
        this.rendering = 0;
        /** When frozen, the keys and code of the edits of all writers, in render order. */
        this.keys = new Int32Array(0);
        this.code = [];
        this.content = source.content;
        this.core = this.createEdits(coreRank).writer;
    }
    writer(rank) {
        var _b;
        if (!Number.isInteger(rank) || rank < 0 || rank >= coreRank) {
            throw new RangeError(`The rank ${rank} is not a non-negative integer below the rank of the rewrite.`);
        }
        return ((_b = this.edits.get(rank)) !== null && _b !== void 0 ? _b : this.createEdits(rank)).writer;
    }
    createEdits(rank) {
        const writer = {
            insertBefore: (offset, code) => {
                this.check(offset, offset);
                code = this.write(code, offset, 'insertBefore', offset, offset);
                edits.add(offset, offset === this.content.length ? 2 /* Side.After */ : 0 /* Side.Before */, code);
            },
            insertAfter: (offset, code) => {
                this.check(offset, offset);
                code = this.write(code, offset - 1, 'insertAfter', offset, offset);
                edits.add(offset ? offset - 1 : -1, offset ? 2 /* Side.After */ : 0 /* Side.Before */, code);
            },
            replace: (start, end, code) => {
                this.check(start, end);
                if (start < end) {
                    edits.add(start, 1 /* Side.Slot */, this.write(code, start, 'replace', start, end));
                    this.addRemoval(start, end);
                }
                else if (code !== '') {
                    edits.add(start, 1 /* Side.Slot */, this.write(code, start, 'replace', start, end));
                }
            },
        };
        const edits = new Edits(rank, writer);
        this.edits.set(rank, edits);
        return edits;
    }
    check(start, end) {
        this.thaw();
        const { length } = this.content;
        if (!(0, piece_js_1.isRange)(start, end, length)) {
            throw new RangeError(`${start === end ? `The offset ${start}` : `The range ${start}..${end}`} is out of 0..${length}.`);
        }
    }
    /**
     * `code` as the rewrite holds it, read for the edit of `call` at `start`..`end`, with its slices placed at the char
     * `at`.
     */
    write(code, at, call, start, end) {
        code = readCode(code, call, start, end);
        const slices = slicesOf(code);
        if (!slices) {
            return code;
        }
        // the code before and after all text is at no char: no cut holds it, now or later
        if (at < 0 || at >= this.content.length) {
            return code;
        }
        const owner = this.ownerAt(at);
        const inside = owner && slices.find(slice => renders(slice, owner));
        if (inside) {
            const hint = inside !== owner
                ? ''
                : call === 'insertBefore' && start === owner.start
                    ? ` To place it before its cut, use insertAfter(${start}, code).`
                    : call === 'insertAfter' && start === owner.end
                        ? ` To place it after its cut, use insertBefore(${start}, code).`
                        : '';
            throw new Error(`${nameCall(call, start, end)}: ${nameCut(inside[placesKey])} would be placed inside itself, so it would never render.${hint}`);
        }
        // a later cut around the char renders the code there
        addRenderer(slices, () => this.ownerAt(at));
        return code;
    }
    /** The innermost cut that holds the char `at`, which renders the code of the edits at it; none out of all cuts. */
    ownerAt(at) {
        let owner;
        let children = this.roots;
        while (children) {
            let low = 0;
            let high = children.length;
            while (low < high) {
                const mid = (low + high) >>> 1;
                if (children[mid].end <= at) {
                    low = mid + 1;
                }
                else {
                    high = mid;
                }
            }
            const child = children[low];
            if (!child || child.start > at) {
                break;
            }
            owner = child;
            children = child.children;
        }
        return owner;
    }
    /**
     * The cut of `start`..`end`, inside the innermost cut that holds the range, around the cuts in the range; the cuts
     * of each level stay sorted and disjoint.
     */
    cut(start, end, options) {
        var _b, _c;
        this.thaw();
        const { length } = this.content;
        if (!(0, piece_js_1.isRange)(start, end, length)) {
            throw new RangeError(`The range ${start}..${end} is out of 0..${length}.`);
        }
        if (start === end) {
            throw new RangeError(`The cut at ${start} moves no char.`);
        }
        let placeholder;
        let data;
        /** The slices in the placeholder. */
        let slices;
        if (options) {
            let rest;
            ({ placeholder, ...rest } = options);
            if (Reflect.ownKeys(rest).length) {
                data = rest;
            }
            if (placeholder !== undefined) {
                placeholder = readCode(placeholder, 'cut', start, end);
                slices = slicesOf(placeholder);
            }
        }
        // the innermost cut that holds the range is inside any cut that holds it, so the search starts from the closest
        // such cut around the last one made: cuts usually come in order, or each inside the last
        let parent = this.cuts[this.cuts.length - 1];
        while (parent && (start < parent.start || parent.end < end)) {
            parent = parent.parent;
        }
        let siblings = parent ? (_b = parent.children) !== null && _b !== void 0 ? _b : (parent.children = []) : this.roots;
        while (true) {
            let low = siblings.length;
            // cuts usually come in order, after all of their level
            if (low && siblings[low - 1].end > start) {
                low = 0;
                let high = siblings.length;
                while (low < high) {
                    const mid = (low + high) >>> 1;
                    if (siblings[mid].end <= start) {
                        low = mid + 1;
                    }
                    else {
                        high = mid;
                    }
                }
            }
            const first = siblings[low];
            if (first && first.start <= start && end <= first.end) {
                parent = first;
                siblings = (_c = first.children) !== null && _c !== void 0 ? _c : (first.children = []);
                continue;
            }
            let last = low;
            for (; last < siblings.length && siblings[last].start < end; last++) {
                const inner = siblings[last];
                if (inner.start < start || inner.end > end) {
                    throw new RangeError(`The cut ${start}..${end} crosses ${nameCut(inner)}.`);
                }
            }
            // the cut that contains the cut renders its placeholder
            const inside = slices && parent && slices.find(slice => renders(slice, parent));
            if (inside) {
                throw new Error(`${nameCall('cut', start, end)}: ${nameCut(inside[placesKey])} would be placed inside itself by the placeholder, so it would never render.`);
            }
            const cut = new Cut(this, parent, start, end, data, placeholder);
            if (last === siblings.length && low === last) {
                siblings.push(cut);
            }
            else {
                const held = siblings.splice(low, last - low, cut);
                if (held.length) {
                    cut.children = held;
                    for (const inner of held) {
                        inner.parent = cut;
                    }
                }
            }
            if (slices) {
                // a later cut around the cut renders its placeholder
                addRenderer(slices, () => cut.parent);
            }
            this.cuts.push(cut);
            return cut;
        }
    }
    /** The view `start`..`end`. */
    render(start, end, data, sink) {
        const { length } = this.content;
        if (!(0, piece_js_1.isRange)(start, end, length)) {
            throw new RangeError(`The range ${start}..${end} is out of 0..${length}.`);
        }
        this.freeze();
        const { roots, keys, removals } = this;
        let index = 0;
        let high = roots.length;
        while (index < high) {
            const mid = (index + high) >>> 1;
            if (roots[mid].end <= start) {
                index = mid + 1;
            }
            else {
                high = mid;
            }
        }
        let pos = start;
        // a view skips the cut that it starts inside
        const first = roots[index];
        if (first && first.start < start) {
            pos = first.end < end ? first.end : end;
            index++;
        }
        let edit = 0;
        if (start) {
            high = this.code.length;
            while (edit < high) {
                const mid = (edit + high) >>> 1;
                if (keys[mid] < pos * 4) {
                    edit = mid + 1;
                }
                else {
                    high = mid;
                }
            }
        }
        let removal = 0;
        high = this.removalsSize >> 1;
        while (removal < high) {
            const mid = (removal + high) >>> 1;
            if (removals[2 * mid + 1] <= pos) {
                removal = mid + 1;
            }
            else {
                high = mid;
            }
        }
        this.rendering++;
        try {
            this.renderSpan(pos, end, edit, removal * 2, roots, index, data, sink, end === length);
        }
        finally {
            this.rendering--;
        }
    }
    /**
     * The text from `pos` to `end` with the edits in it, from the edit `edit` and the removal `removal` on, but for the
     * text of `children`, the cuts in it from `index`, sorted and disjoint: their placeholders render in their place.
     * Kept text has the fields of `data`, and `tail` renders the code after all text.
     */
    renderSpan(pos, end, edit, removal, children, index, data, sink, tail) {
        const { keys, code, removals, removalsSize, source } = this;
        const count = code.length;
        while (true) {
            const child = children === null || children === void 0 ? void 0 : children[index];
            const stop = child && child.start < end ? child.start : end;
            const last = stop * 4;
            while (true) {
                // no key is below -4, the key of the code before all text
                const key = edit < count && keys[edit] < last ? keys[edit] : -8;
                const to = key === -8 ? stop : (key >> 2) + ((key & 3) === 2 /* Side.After */ ? 1 : 0);
                while (pos < to) {
                    while (removal < removalsSize && removals[removal + 1] <= pos) {
                        removal += 2;
                    }
                    if (removal < removalsSize && removals[removal] <= pos) {
                        pos = removals[removal + 1] < to ? removals[removal + 1] : to;
                        continue;
                    }
                    const runEnd = removal < removalsSize && removals[removal] < to ? removals[removal] : to;
                    sink(data
                        ? { ...data, source, start: pos, end: runEnd }
                        : { source, start: pos, end: runEnd });
                    pos = runEnd;
                }
                if (key === -8) {
                    break;
                }
                renderCode(code[edit++], sink);
            }
            if (stop === end) {
                break;
            }
            if (child.placeholder !== undefined) {
                renderCode(child.placeholder, sink);
            }
            if (child.end > end) {
                return;
            }
            pos = child.end;
            edit = child.endEdit;
            removal = child.endRemoval;
            index++;
        }
        if (tail) {
            while (edit < count) {
                renderCode(code[edit++], sink);
            }
        }
    }
    addRemoval(start, end) {
        const size = this.removalsSize;
        if (size && start < this.removals[size - 2]) {
            this.removalsSorted = false;
        }
        if (size === this.removals.length) {
            const removals = new Int32Array(size * 2);
            removals.set(this.removals);
            this.removals = removals;
        }
        this.removals[size] = start;
        this.removals[size + 1] = end;
        this.removalsSize = size + 2;
    }
    /** Lets the edits change: a render while they change would deliver part of the text from before the change. */
    thaw() {
        if (this.rendering) {
            throw new Error('The rewrite is rendering.');
        }
        this.frozen = false;
    }
    freeze() {
        if (this.source.content !== this.content) {
            throw new Error('The content of the source changed after the rewrite was made.');
        }
        if (this.frozen) {
            return;
        }
        const writers = [...this.edits.values()].filter(edits => edits.code.length);
        for (const edits of writers) {
            edits.sort();
        }
        this.mergeRemovals();
        this.compile(writers);
        this.frozen = true;
    }
    /**
     * Merges the edits of all writers in render order, and finds where the edits and the removals of each cut start and
     * end, in one walk of the cuts in the order of their starts and ends.
     */
    compile(writers) {
        const [keys, code] = mergeEdits(writers);
        this.keys = keys;
        this.code = code;
        if (!this.cuts.length) {
            return;
        }
        const count = code.length;
        const { removals, removalsSize } = this;
        let edit = 0;
        let removal = 0;
        /** The cuts entered and not left but the innermost, `owner`, each with the index of its next child. */
        const path = [];
        const nextChild = [];
        let owner;
        let children = this.roots;
        let index = 0;
        while (true) {
            const child = children === null || children === void 0 ? void 0 : children[index];
            // enters the next child, or leaves the cut
            const at = child ? child.start : owner ? owner.end : Infinity;
            for (; edit < count && keys[edit] < at * 4; edit++)
                ;
            for (; removal < removalsSize && removals[removal + 1] <= at; removal += 2)
                ;
            if (child) {
                child.firstEdit = edit;
                child.firstRemoval = removal;
                path.push(owner);
                nextChild.push(index + 1);
                owner = child;
                children = child.children;
                index = 0;
                continue;
            }
            if (!owner) {
                break;
            }
            owner.endEdit = edit;
            owner.endRemoval = removal;
            owner = path.pop();
            index = nextChild.pop();
            children = owner ? owner.children : this.roots;
        }
    }
    mergeRemovals() {
        let removals = this.removals;
        const pairs = this.removalsSize >> 1;
        if (!this.removalsSorted) {
            const sorted = sortOrder(removals, pairs, 2, 0);
            const copy = new Int32Array(2 * pairs);
            for (let index = 0; index < pairs; index++) {
                copy[2 * index] = removals[2 * sorted[index]];
                copy[2 * index + 1] = removals[2 * sorted[index] + 1];
            }
            removals = copy;
        }
        let merged = 0;
        for (let pair = 0; pair < pairs; pair++) {
            const start = removals[2 * pair];
            const end = removals[2 * pair + 1];
            if (merged && start <= removals[merged - 1]) {
                if (end > removals[merged - 1]) {
                    removals[merged - 1] = end;
                }
            }
            else {
                removals[merged++] = start;
                removals[merged++] = end;
            }
        }
        this.removals = removals;
        this.removalsSize = merged;
        this.removalsSorted = true;
    }
}
/**
 * The indexes 0..`size` - 1 in the order of their values, `values[index * stride] + bias`, which are not negative, and
 * of the index among equal values: a radix sort by byte, which takes as long whatever the order of the values.
 */
function sortOrder(values, size, stride, bias) {
    let order = new Int32Array(size);
    for (let index = 0; index < size; index++) {
        order[index] = index;
    }
    if (size <= 16) {
        for (let index = 1; index < size; index++) {
            const value = values[index * stride];
            let at = index;
            for (; at && values[order[at - 1] * stride] > value; at--) {
                order[at] = order[at - 1];
            }
            order[at] = index;
        }
        return order;
    }
    let next = new Int32Array(size);
    const counts = new Int32Array(256);
    for (let shift = 0; shift < 32; shift += 8) {
        counts.fill(0);
        for (let index = 0; index < size; index++) {
            counts[((values[index * stride] + bias) >>> shift) & 255]++;
        }
        // a byte that all values share moves none
        if (counts[((values[0] + bias) >>> shift) & 255] === size) {
            continue;
        }
        let total = 0;
        for (let digit = 0; digit < 256; digit++) {
            const count = counts[digit];
            counts[digit] = total;
            total += count;
        }
        for (let index = 0; index < size; index++) {
            const at = order[index];
            next[counts[((values[at * stride] + bias) >>> shift) & 255]++] = at;
        }
        const swap = order;
        order = next;
        next = swap;
    }
    return order;
}
/**
 * The keys and code of all writers, in render order: at one side of one char, the code before the text goes outermost
 * (highest rank) first, and the code in the place of the char and after the text innermost first.
 */
function mergeEdits(writers) {
    if (writers.length < 2) {
        return writers.length ? [writers[0].keys, writers[0].code] : [new Int32Array(0), []];
    }
    let total = 0;
    for (const edits of writers) {
        total += edits.code.length;
    }
    const keys = new Int32Array(total);
    const merged = [];
    const next = writers.map(() => 0);
    while (true) {
        let best = -1;
        let bestKey = Infinity;
        // the first key of the other writers, up to which the best one adds its run
        let bound = Infinity;
        for (let writer = 0; writer < writers.length; writer++) {
            const { keys, code, rank } = writers[writer];
            const edit = next[writer];
            if (edit < code.length) {
                const key = keys[edit];
                if (key < bestKey || (key === bestKey && best !== -1 && ((key & 3) === 0 /* Side.Before */ ? rank > writers[best].rank : rank < writers[best].rank))) {
                    if (best !== -1) {
                        bound = bestKey;
                    }
                    best = writer;
                    bestKey = key;
                }
                else if (key < bound) {
                    bound = key;
                }
            }
        }
        if (best === -1) {
            return [keys, merged];
        }
        const edits = writers[best];
        let edit = next[best];
        // an edit at `bound` itself may lose to the other writer there: it is chosen again
        do {
            keys[merged.length] = edits.keys[edit];
            merged.push(edits.code[edit++]);
        } while (edit < edits.code.length && edits.keys[edit] < bound);
        next[best] = edit;
    }
}
/** The slices in `code` as a rewrite holds it whose places are recorded, if any. */
function slicesOf(code) {
    if (!isCodeArray(code)) {
        return isPlaced(code) ? [code] : undefined;
    }
    let slices;
    for (let index = 0; index < code.length; index++) {
        const value = code[index];
        if (isPlaced(value)) {
            (slices !== null && slices !== void 0 ? slices : (slices = [])).push(value);
        }
    }
    return slices;
}
/** Whether `code` is a slice whose places are recorded: a cut of a copy of the package that records them. */
function isPlaced(code) {
    return isSlice(code) && code[placesKey] !== undefined;
}
/** Records a place of `slices`: `renderer` gives the slice that renders the code there, or nothing when a view does. */
function addRenderer(slices, renderer) {
    var _b;
    var _c;
    for (const slice of slices) {
        ((_b = (_c = slice[placesKey]).renderers) !== null && _b !== void 0 ? _b : (_c.renderers = [])).push(renderer);
    }
}
/**
 * Whether a render of `slice` renders `owner`: it is `owner`, or it renders code that `owner` is placed in, itself or
 * through the slices placed in it. A slice placed in code that `owner` renders would then render only by its own
 * render. Code at a char renders in the innermost cut that holds the char, and a placeholder in the cut around its own.
 */
function renders(slice, owner) {
    var _b;
    if (slice === owner) {
        return true;
    }
    const seen = new Set([owner]);
    const walk = [owner];
    while (walk.length) {
        for (const renderer of (_b = walk.pop()[placesKey].renderers) !== null && _b !== void 0 ? _b : []) {
            const by = renderer();
            if (by === slice) {
                return true;
            }
            if (by && !seen.has(by)) {
                seen.add(by);
                walk.push(by);
            }
        }
    }
    return false;
}
function nameCall(call, start, end) {
    return call === 'cut'
        ? `cut(${start}, ${end}, options)`
        : call === 'replace'
            ? `replace(${start}, ${end}, code)`
            : `${call}(${start}, code)`;
}
function nameCut(cut) {
    return `the cut ${cut.start}..${cut.end}`;
}
class Cut {
    constructor(rewrite, 
    /** The cut that contains it directly, which renders its placeholder; none for a view. */
    parent, start, end, 
    /** The fields of its kept pieces; none when it has none. */
    data, placeholder) {
        this.rewrite = rewrite;
        this.parent = parent;
        this.start = start;
        this.end = end;
        this.data = data;
        this.placeholder = placeholder;
        this[_a] = true;
        /** Whether a render has rendered it: a view that reached a place of it, another slice, or its consumer. */
        this.rendered = false;
        /** When frozen, the indexes of the edits and removals of the rewrite at its start and at its end. */
        this.firstEdit = 0;
        this.firstRemoval = 0;
        this.endEdit = 0;
        this.endRemoval = 0;
        this[placesKey] = { start, end, renderers: undefined };
    }
    render(sink) {
        const { rewrite } = this;
        rewrite.freeze();
        this.rendered = true;
        rewrite.rendering++;
        try {
            const { start, end, firstEdit, firstRemoval, children, data } = this;
            rewrite.renderSpan(start, end, firstEdit, firstRemoval, children, 0, data, sink, false);
        }
        finally {
            rewrite.rendering--;
        }
    }
}
_a = sliceBrand;
/**
 * `code` as a rewrite holds it: a string, a range or a slice as it is, and an array as a flat copy of its values that
 * are not empty strings, or as its one value, or as '' when it has none. A range that `rewritePieceText` refuses
 * throws, for the call of `call` at `start`..`end` that writes it: an edit, or a cut, whose placeholder it is.
 */
function readCode(code, call, start, end) {
    if (typeof code === 'string') {
        return code;
    }
    let problem;
    if (isCodeArray(code)) {
        const flat = [];
        problem = flatten(code, flat);
        code = flat.length > 1 ? flat : flat.length ? flat[0] : '';
    }
    else {
        problem = valueProblem(code);
    }
    if (problem !== undefined) {
        throw new RangeError(`${nameCall(call, start, end)}: ${call === 'cut' ? 'the placeholder' : 'code'}${problem}.`);
    }
    return code;
}
/**
 * Adds the values of `code` and of the arrays in it that are not empty strings to `flat`, up to a range that is out of
 * its source, whose place in `code` and problem it gives.
 */
function flatten(code, flat) {
    for (let index = 0; index < code.length; index++) {
        const value = code[index];
        if (typeof value === 'string') {
            if (value) {
                flat.push(value);
            }
            continue;
        }
        const nested = isCodeArray(value);
        const problem = nested ? flatten(value, flat) : valueProblem(value);
        if (problem !== undefined) {
            return `[${index}]${problem}`;
        }
        if (!nested) {
            flat.push(value);
        }
    }
    return undefined;
}
/** The problem of `value`, a range or a slice, as code: a range that is out of its source. */
function valueProblem(value) {
    if (isSlice(value)) {
        return undefined;
    }
    const { start, end } = value;
    const { length } = value.source.content;
    return (0, piece_js_1.isRange)(start, end, length) ? undefined : `, the range ${start}..${end}, is out of 0..${length}`;
}
/** Renders code as a rewrite holds it. */
function renderCode(code, sink) {
    if (typeof code === 'string') {
        if (code) {
            sink(code);
        }
    }
    else if (isCodeArray(code)) {
        for (let index = 0; index < code.length; index++) {
            const value = code[index];
            if (isSlice(value)) {
                value.render(sink);
            }
            else {
                sink(value);
            }
        }
    }
    else if (isSlice(code)) {
        code.render(sink);
    }
    else {
        sink(code);
    }
}
function isCodeArray(code) {
    return Array.isArray(code);
}
function isSlice(code) {
    return code[sliceBrand] === true;
}
//# sourceMappingURL=sourceRewrite.js.map