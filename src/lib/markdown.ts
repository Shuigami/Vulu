/**
 * Plain text from a synopsis written in Markdown (Open Library's descriptions): emphasis, links
 * and headings lose their marks, and the list of links added under a rule goes.
 */
export const withoutMarkdown = (text: string) =>
	text
		.replace(/\r\n/g, '\n')
		.replace(/^\s*-{5,}\s*$[\s\S]*/m, '')
		.replace(/^\s*\[[^\]\n]+\]:\s*\S+.*$/gm, '')
		.replace(/\[([^\]\n]+)\](?:\([^)\s]*\)|\[[^\]\n]*\])/g, '$1')
		.replace(/(\*{1,3})(?=\S)([^*\n]+?)(?<=\S)\1/g, '$2')
		.replace(/(?<![\p{L}\p{N}_])(_{1,3})(?=\S)([^_\n]+?)(?<=\S)\1(?![\p{L}\p{N}_])/gu, '$2')
		.replace(/^(?:#{1,6}|>)[ \t]+/gm, '')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
