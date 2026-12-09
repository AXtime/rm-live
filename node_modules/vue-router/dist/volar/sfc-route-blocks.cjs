/*!
* vue-router v5.6.1
* (c) 2026 Eduardo San Martin Morote
* @license MIT
*/
const require_codes = require("../codes-NWcqG8LC.cjs");
// src/volar/entries/sfc-route-blocks.ts
const allCodeFeatures = {
	verification: true,
	completion: true,
	semantic: true,
	navigation: true,
	structure: true,
	format: true
};
const plugin = () => {
	const routeBlockIdPrefix = "route_";
	const routeBlockIdRe = new RegExp(`^${routeBlockIdPrefix}(\\d+)$`);
	return {
		version: 2.1,
		getEmbeddedCodes(_fileName, sfc) {
			const embeddedCodes = [];
			for (let i = 0; i < sfc.customBlocks.length; i++) {
				const block = sfc.customBlocks[i];
				if (block.type === "route") {
					const lang = block.lang === "txt" ? "json" : block.lang;
					embeddedCodes.push({
						id: `${routeBlockIdPrefix}${i}`,
						lang
					});
				}
			}
			return embeddedCodes;
		},
		resolveEmbeddedCode(_fileName, sfc, embeddedCode) {
			const match = embeddedCode.id.match(routeBlockIdRe);
			if (match) {
				const i = parseInt(match[1]);
				const block = sfc.customBlocks[i];
				if (!block) return;
				embeddedCode.content.push([
					block.content,
					block.name,
					0,
					allCodeFeatures
				]);
				if (embeddedCode.lang === "json") {
					const contentStr = require_codes.toString(embeddedCode.content);
					if (contentStr.trim().startsWith("{") && !contentStr.includes("$schema")) {
						const start = block.content.indexOf("{");
						require_codes.replaceSourceRange(embeddedCode.content, block.name, start, start + 1, "{\n  \"$schema\": \"https://router.vuejs.org/schemas/route.schema.json\",");
					}
				}
			}
		}
	};
};
module.exports = plugin;
