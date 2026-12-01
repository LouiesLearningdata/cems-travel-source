/**
 * 助手回复的 Markdown 渲染。
 *
 * 安全：关闭原始 HTML（html: false），模型输出里的 <script> 等会被转义，仅渲染 Markdown 语法。
 * 链接统一新窗口打开并带 noopener/noreferrer。
 */
import MarkdownIt from 'markdown-it'

const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
  typographer: false,
})

const defaultLinkOpen =
  md.renderer.rules.link_open ??
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))

md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  tokens[idx].attrSet('target', '_blank')
  tokens[idx].attrSet('rel', 'noopener noreferrer')
  return defaultLinkOpen(tokens, idx, options, env, self)
}

/** 把 Markdown 文本渲染为 HTML（用于 v-html） */
export function renderMarkdown(text: string): string {
  if (!text) return ''
  return md.render(text)
}

// Tool results may contain private travel data. Model-generated images must not trigger
// automatic requests to arbitrary hosts (including URLs that embed that data).
const assistantMd = new MarkdownIt({ html:false, linkify:true, breaks:true }).disable('image')
assistantMd.renderer.rules.link_open = md.renderer.rules.link_open
export function renderAssistantMarkdown(text: string): string { return text ? assistantMd.render(text) : '' }
