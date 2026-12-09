/*!
* vue-router v5.6.1
* (c) 2026 Eduardo San Martin Morote
* @license MIT
*/
let muggle_string = require("muggle-string");
// src/volar/utils/codes.ts
function toString(codes) {
	return codes.map((code) => typeof code === "string" ? code : code[0]).join("");
}
function replaceSourceRange(codes, source, start, end, text) {
	for (let i = 0; i < codes.length; i++) {
		const code = codes[i];
		if (typeof code === "string" || code[1] !== source || start < code[2] || end > code[2] + code[0].length) continue;
		const rewrite = (0, muggle_string.createSourceRewrite)({ content: code[0] });
		rewrite.replace(start - code[2], end - code[2], text);
		const replacement = [];
		rewrite.render(0, code[0].length, (piece) => {
			replacement.push(typeof piece === "string" ? piece : [
				code[0].slice(piece.start, piece.end),
				code[1],
				code[2] + piece.start,
				code[3]
			]);
		});
		codes.splice(i, 1, ...replacement);
		return true;
	}
	return false;
}
Object.defineProperty(exports, "replaceSourceRange", {
	enumerable: true,
	get: function() {
		return replaceSourceRange;
	}
});
Object.defineProperty(exports, "toString", {
	enumerable: true,
	get: function() {
		return toString;
	}
});
