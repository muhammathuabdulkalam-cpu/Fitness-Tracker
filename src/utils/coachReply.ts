const strongEmphasis = /(?<![\p{L}\p{M}\p{N}])(\*{2,3}|_{2,3}|~~)(?=\S)([^\r\n]*?\S)\1(?![\p{L}\p{M}\p{N}])/gu;
const emphasis = /(?<![\p{L}\p{M}\p{N}])([*_])(?=\S)([^\r\n]*?\S)\1(?![\p{L}\p{M}\p{N}])/gu;

export function formatCoachReply(reply: string): string {
  return reply
    .replace(/^[ \t]*(?:`{3,}|~{3,}).*$/gm, '')
    .replace(/^[ \t]*(?:-{3,}|\*{3,}|_{3,})[ \t]*$/gm, '')
    .replace(/^[ \t]*(?:#{1,6}|[-+*>])[ \t]+/gm, '')
    .replace(/!?\[([^\]\r\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1 ($2)')
    .replace(/`+([^`\r\n]+)`+/g, '$1')
    .replace(strongEmphasis, '$2')
    .replace(emphasis, '$2')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
